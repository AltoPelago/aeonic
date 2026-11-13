"""Independent exact rational/quantization implementation; Python 3.9+.

The finite profile and its entry points remain in arithmetic.py. This capability
requires an explicit rational profile and accepts JSON-compatible native values.
"""
from decimal import Decimal, InvalidOperation
import json
from math import gcd
import re
import sys
from types import MappingProxyType

from aeonic import OperationFailure, RawNumber, closed, identifier, pointer, scalar, stop, text_depth
from arithmetic import integer, required, spelling
from rational_json import strict_json

RATIONAL_ARITHMETIC_PROFILE = "aeonic.operations.arithmetic.rational.v1"
PROFILE = RATIONAL_ARITHMETIC_PROFILE
RATIONAL_ARITHMETIC_LIMITS = MappingProxyType(dict(
    maxRequestBytes=16384, maxRequestDepth=32, maxNumericCharacters=1024,
    maxCoefficientDigits=512, maxDenominatorDigits=512, maxExponentMagnitude=1000000,
    maxWorkspaceDigits=4096, maxOutputCharacters=1024))
NONE, MARKED = "none-declared", "approximation-declared"
MODES = frozenset(("half-even", "half-away-from-zero", "half-toward-zero",
                   "toward-zero", "away-from-zero", "floor", "ceiling"))
DEFERRED = frozenset(("string", "boolean", "symbol", "positiveInfinity", "negativeInfinity", "nan",
                      "explicitNull", "explicitAbsence", "toggle", "hex", "radix", "encoding",
                      "separator", "sansaAddress", "referenceForm", "temporal", "container"))
NUMBER = re.compile(r"[+-]?(?:(?:0|[1-9][0-9]*)(?:\.[0-9]+)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?", re.ASCII)
COEFFICIENT = re.compile(r"(?:0|-?[1-9](?:[0-9]*[1-9])?)", re.ASCII)
EXPONENT = re.compile(r"(?:0|-?[1-9][0-9]*)", re.ASCII)
DENOMINATOR = re.compile(r"[1-9][0-9]*", re.ASCII)
_MISSING = object()


def configured(resource_limits):
    supplied = {} if resource_limits is _MISSING else resource_limits
    if not isinstance(supplied, dict):
        raise TypeError("resourceLimits must be an object")
    result = dict(RATIONAL_ARITHMETIC_LIMITS)
    for key, value in supplied.items():
        if key not in result:
            raise TypeError("Unknown resource limit")
        if isinstance(value, RawNumber):
            try:
                exact = Decimal(0) if re.fullmatch(r"-?0(?:\.0+)?(?:[eE][+-]?[0-9]+)?", value.spelling) else Decimal(value.spelling)
                if not 0 <= exact <= 9007199254740991 or exact != exact.to_integral_value():
                    raise TypeError("Invalid resource limit")
                value = int(exact)
            except InvalidOperation as error:
                raise TypeError("Invalid resource limit") from error
        if type(value) is not int or not 0 <= value <= 9007199254740991:
            raise TypeError("Invalid resource limit")
        result[key] = value
    return result


def bounded_exponent(text, limits, stage, path):
    # Full grammar has already passed. Do not parse an unbounded exponent integer.
    magnitude = text.lstrip("+-").lstrip("0") or "0"
    bound = str(limits["maxExponentMagnitude"])
    if (len(magnitude), magnitude) > (len(bound), bound):
        stop("resource_limit", stage, path)
    value = int(magnitude)
    return -value if text.startswith("-") else value


def string_bounds(c, e, limits, stage, path):
    if len(c.lstrip("-")) > limits["maxCoefficientDigits"]:
        stop("resource_limit", stage, path)
    if abs(e) > limits["maxExponentMagnitude"]:
        stop("resource_limit", stage, path)


def result_bounds(value, limits):
    c, e, d = value
    if len(spelling(abs(c))) > limits["maxCoefficientDigits"]:
        stop("resource_limit", 6, None)
    if abs(e) > limits["maxExponentMagnitude"]:
        stop("resource_limit", 6, None)
    if d != 1 and len(spelling(d)) > limits["maxDenominatorDigits"]:
        stop("resource_limit", 6, None)
    return value


def strip(c, e, d=1):
    if c == 0:
        return 0, 0, 1
    source = spelling(c)
    trimmed = source.rstrip("0")
    return integer(trimmed), e + len(source) - len(trimmed), d


def authored(value, limits, path):
    if not isinstance(value, str):
        stop("invalid_operand", 4, path)
    if len(value) > limits["maxNumericCharacters"]:
        stop("resource_limit", 4, path)
    if not NUMBER.fullmatch(value):
        stop("invalid_operand", 4, path)
    parts = value.lower().split("e")
    mantissa = parts[0]
    e = bounded_exponent(parts[1] if len(parts) == 2 else "0", limits, 4, path)
    pieces = mantissa.lstrip("+-").split(".")
    fraction = pieces[1] if len(pieces) == 2 else ""
    c = (pieces[0] + fraction).lstrip("0") or "0"
    if c == "0":
        e = 0
    else:
        trimmed = c.rstrip("0")
        e += len(c) - len(trimmed) - len(fraction)
        c = ("-" if mantissa.startswith("-") else "") + trimmed
    string_bounds(c, e, limits, 4, path)
    return integer(c), e, 1


def derived(number, limits, path, increment=False):
    stage, reason = (3, "invalid_policy") if increment else (4, "invalid_operand")
    rational = not increment and number["category"] == "exactRational"
    fields = ["coefficient", "exponent", "denominator"] if rational else ["coefficient", "exponent"]
    required(number, fields, path, reason, stage)
    closed(number, {"category", *fields}, path, reason, stage)
    for key in fields:
        if not isinstance(number[key], str):
            stop(reason, stage, path + "/" + key)
    if sum(len(number[key]) for key in fields) > limits["maxNumericCharacters"]:
        stop("resource_limit", stage, path + "/coefficient")
    c = number["coefficient"]
    if len(c[1:] if c.startswith("-") else c) > limits["maxCoefficientDigits"]:
        stop("resource_limit", stage, path + "/coefficient")
    if (not COEFFICIENT.fullmatch(c) or (rational and c == "0")
            or (increment and (c == "0" or c.startswith("-")))):
        stop(reason, stage, path + "/coefficient")
    if not EXPONENT.fullmatch(number["exponent"]):
        stop(reason, stage, path + "/exponent")
    e = bounded_exponent(number["exponent"], limits, stage, path + "/exponent")
    if c == "0" and e != 0:
        stop(reason, stage, path + "/exponent")
    d = 1
    if rational:
        text = number["denominator"]
        if len(text) > limits["maxDenominatorDigits"]:
            stop("resource_limit", stage, path + "/denominator")
        if not DENOMINATOR.fullmatch(text):
            stop(reason, stage, path + "/denominator")
        d = integer(text)
        if d <= 1 or d % 2 == 0 or d % 5 == 0:
            stop(reason, stage, path + "/denominator")
    coefficient = integer(c)
    if rational and gcd(abs(coefficient), d) != 1:
        stop(reason, stage, path + "/denominator")
    return coefficient, e, d


def operand(bundle, limits, path):
    if not isinstance(bundle, dict):
        stop("invalid_operand", 4, path)
    required(bundle, ["number"], path, "invalid_operand", 4)
    number = bundle["number"]
    at = path + "/number"
    if not isinstance(number, dict):
        stop("invalid_operand", 4, at)
    category = number.get("category")
    if not isinstance(category, str) or category not in {"finiteNumber", "exactNumber", "exactRational"} | DEFERRED:
        stop("invalid_operand", 4, at + "/category")
    if category in {"exactNumber", "exactRational"}:
        required(bundle, ["history"], path, "invalid_operand", 4)
    closed(bundle, {"number", "history"}, path, "invalid_operand", 4)
    history = bundle.get("history", NONE)
    if history not in (NONE, MARKED):
        stop("invalid_operand", 4, path + "/history")
    if category in DEFERRED:
        return None, history
    if category == "finiteNumber":
        required(number, ["value"], at, "invalid_operand", 4)
        closed(number, {"category", "value"}, at, "invalid_operand", 4)
        return authored(number["value"], limits, at + "/value"), history
    return derived(number, limits, at), history


def selection(data, operation, limits):
    unary = operation in ("quantize", "materialize")
    for key in ("context", "policy"):
        path = "/input/" + key
        if key not in data:
            if key == "policy" and unary:
                stop("invalid_policy", 3, path)
            continue
        value = data[key]
        if not isinstance(value, dict):
            stop("invalid_policy", 3, path)
        fields = {"profile"}
        if key == "policy" and unary:
            required(value, ["increment", "rounding"] if operation == "quantize" else ["family"], path, "invalid_policy", 3)
            fields |= {"increment", "rounding"} if operation == "quantize" else {"family", "zeroSign"}
        closed(value, fields, path)
    for key in ("context", "policy"):
        if "profile" in data.get(key, {}) and not identifier(data[key]["profile"]):
            stop("invalid_policy", 3, "/input/" + key + "/profile")
    policy, context = data.get("policy", {}), data.get("context", {})
    increment = None
    if operation == "quantize":
        at = "/input/policy/increment"
        value = policy["increment"]
        if not isinstance(value, dict):
            stop("invalid_policy", 3, at)
        required(value, ["category"], at, "invalid_policy", 3)
        if value["category"] != "exactNumber":
            stop("invalid_policy", 3, at + "/category")
        increment = derived(value, limits, at, True)
        if not isinstance(policy["rounding"], str) or policy["rounding"] not in MODES:
            stop("invalid_policy", 3, "/input/policy/rounding")
    elif operation == "materialize":
        if policy["family"] not in ("integer", "decimal", "exponent"):
            stop("invalid_policy", 3, "/input/policy/family")
        if "zeroSign" in policy and policy["zeroSign"] not in ("positive", "negative"):
            stop("invalid_policy", 3, "/input/policy/zeroSign")
    owner = "policy" if "profile" in policy else "context" if "profile" in context else None
    profile = data[owner]["profile"] if owner else "aeonic.operations.arithmetic.exact.v1"
    if profile != PROFILE:
        stop("unsupported_profile", 3, "/input/" + owner + "/profile" if owner else None)
    effective = dict(profile=PROFILE)
    if operation == "quantize":
        effective.update(increment=descriptor(increment), rounding=policy["rounding"])
    if operation == "materialize":
        effective.update(family=policy["family"], zeroSign=policy.get("zeroSign", "positive"))
    return effective, increment


def width(n):
    return len(spelling(abs(n)))


def workspace(required_width, limits):
    if required_width > limits["maxWorkspaceDigits"]:
        stop("resource_limit", 6, None)


def multiply(a, b, limits):
    cl, el, dl = a
    cr, er, dr = b
    if cl == 0 or cr == 0:
        return 0, 0, 1
    sign = -1 if (cl < 0) != (cr < 0) else 1
    g1, g2 = gcd(abs(cl), dr), gcd(abs(cr), dl)
    aa, bb, cc, dd = abs(cl)//g1, abs(cr)//g2, dl//g2, dr//g1
    workspace(max(width(aa)+width(bb), width(cc)+width(dd)), limits)
    return strip(sign*aa*bb, el+er, cc*dd)


def divide(a, b, limits):
    cl, el, dl = a
    cr, er, dr = b
    if cr == 0:
        stop("division_by_zero", 6, "/input/right/number")
    if cl == 0:
        return 0, 0, 1
    sign = -1 if (cl < 0) != (cr < 0) else 1
    g1, g2 = gcd(abs(cl), abs(cr)), gcd(dr, dl)
    aa, bb, cc, dd = abs(cl)//g1, dr//g2, abs(cr)//g1, dl//g2
    twos = fives = 0
    while cc % 2 == 0:
        cc //= 2
        twos += 1
    while cc % 5 == 0:
        cc //= 5
        fives += 1
    t = max(twos, fives)
    p2, p5 = t-twos, t-fives
    extra = (302*p2//1000+1 if p2 else 0) + (699*p5//1000+1 if p5 else 0)
    workspace(max(width(aa)+width(bb)+extra, width(cc)+width(dd)), limits)
    return sign*aa*bb*2**p2*5**p5, el-er-t, cc*dd


def add(a, b, subtract, limits):
    cl, el, dl = a
    cr, er, dr = b
    if subtract:
        cr = -cr
    if cl == 0:
        return cr, er, dr
    if cr == 0:
        return a
    if (cl, el, dl) == (-cr, er, dr):
        return 0, 0, 1
    g = gcd(dl, dr)
    sl, sr, e = dr//g, dl//g, min(el, er)
    xl, xr = width(cl)+width(sl)+el-e, width(cr)+width(sr)+er-e
    workspace(max(max(xl, xr)+1, width(dl)+width(sl)), limits)
    n, d = cl*sl*10**(el-e) + cr*sr*10**(er-e), dl*sl
    g = gcd(abs(n), d)
    return strip(n//g, e, d//g)


def compare_scaled(a, ea, b, eb):
    left, right = spelling(a), spelling(b)
    wl, wr = len(left)+ea, len(right)+eb
    if wl != wr:
        return -1 if wl < wr else 1
    for i in range(max(len(left), len(right))):
        x = left[i] if i < len(left) else "0"
        y = right[i] if i < len(right) else "0"
        if x != y:
            return -1 if x < y else 1
    return 0


def rounding_up(mode, sign, half, whole=0):
    if mode == "toward-zero":
        return False
    if mode == "away-from-zero":
        return True
    if mode == "floor":
        return sign < 0
    if mode == "ceiling":
        return sign > 0
    return half > 0 or (half == 0 and (mode == "half-away-from-zero" or (mode == "half-even" and whole % 2)))


def quantize(value, increment, mode, limits):
    c, e, d = value
    if c == 0:
        return 0, 0, 1
    sign = -1 if c < 0 else 1
    cq, eq, dq = divide((abs(c), e, d), increment, limits)
    if dq == 1 and eq >= 0:
        return value
    if compare_scaled(cq, eq, dq, 0) < 0:
        workspace(max(width(cq)+1, width(dq)), limits)
        half = compare_scaled(2*cq, eq, dq, 0)
        return (sign*increment[0], increment[1], 1) if rounding_up(mode, sign, half) else (0, 0, 1)
    workspace(max(width(cq)+max(eq, 0), width(dq)+max(-eq, 0)), limits)
    n, denominator = cq*10**max(eq, 0), dq*10**max(-eq, 0)
    k, remainder = divmod(n, denominator)
    complement = denominator-remainder
    half = (remainder > complement) - (remainder < complement)
    if remainder and rounding_up(mode, sign, half, k):
        k += 1
    if k == 0:
        return 0, 0, 1
    workspace(width(k)+width(increment[0]), limits)
    return strip(sign*k*increment[0], increment[1])


def descriptor(value):
    c, e, d = value
    result = dict(category="exactNumber" if d == 1 else "exactRational",
                  coefficient=spelling(c), exponent=spelling(e))
    if d != 1:
        result["denominator"] = spelling(d)
    return result


def render(value, policy, limits):
    c, e, d = value
    if d != 1 or (policy["family"] == "integer" and c != 0 and e < 0):
        stop("unrepresentable_result", 7, None)
    a = spelling(abs(c))
    sign = "-" if c < 0 or (c == 0 and policy["zeroSign"] == "negative") else ""
    w, point = len(a), len(a)+e
    scientific = e+w-1
    family = policy["family"]
    if family == "integer":
        length = w+e
    elif family == "exponent":
        length = w+(1 if w > 1 else 0)+1+len(spelling(scientific))
    else:
        length = w+e+2 if e >= 0 else w+1 if point > 0 else 2-point+w
    if length+len(sign) > limits["maxOutputCharacters"]:
        stop("resource_limit", 7, None)
    if family == "exponent":
        return sign+a[0]+("."+a[1:] if w > 1 else "")+"e"+spelling(scientific)
    if family == "integer":
        return sign+a+"0"*e
    if e >= 0:
        return sign+a+"0"*e+".0"
    if point > 0:
        return sign+a[:point]+"."+a[point:]
    return sign+"0."+"0"*(-point)+a


def evaluate(request, limits):
    if not isinstance(request, dict):
        stop("invalid_operand", 2, None)
    required(request, ["operation", "input"], "", "invalid_operand", 2)
    if not identifier(request["operation"]):
        stop("invalid_operand", 2, "/operation")
    data, operation = request["input"], request["operation"]
    if not isinstance(data, dict):
        stop("invalid_operand", 2, "/input")
    closed(request, {"operation", "input"}, "", "invalid_operand", 2)
    closed(data, {"left", "right", "value", "context", "policy"}, "/input", "invalid_operand", 2)
    if operation not in ("add", "subtract", "multiply", "divide", "quantize", "materialize"):
        stop("unsupported_operation", 2, "/operation")
    keys = ["value"] if operation in ("quantize", "materialize") else ["left", "right"]
    required(data, keys, "/input", "invalid_operand", 2)
    closed(data, {*keys, "context", "policy"}, "/input", "invalid_operand", 2)
    policy, increment = selection(data, operation, limits)
    operands = [operand(data[key], limits, "/input/"+key) for key in keys]
    for key, (value, history) in zip(keys, operands):
        if value is None:
            stop("unsupported_domain", 5, "/input/"+key+"/number/category")
    history = MARKED if any(h == MARKED for v, h in operands) else NONE
    evaluation = "exact-for-operands"
    if operation == "materialize":
        number = dict(category="finiteNumber", value=render(operands[0][0], policy, limits))
    else:
        a = operands[0][0]
        if operation == "quantize":
            result = quantize(a, increment, policy["rounding"], limits)
        else:
            b = operands[1][0]
            result = (multiply(a, b, limits) if operation == "multiply" else divide(a, b, limits)
                      if operation == "divide" else add(a, b, operation == "subtract", limits))
        result_bounds(result, limits)
        if operation == "quantize" and result != a:
            history, evaluation = MARKED, "rounded-for-operands"
        number = descriptor(result)
    return dict(outcome="value", value=dict(number=number, history=history),
                metadata=dict(evaluation=evaluation, effectivePolicy=policy))


def quote(text):
    encoded = json.dumps(text, ensure_ascii=False, allow_nan=False)
    return "".join("\\u%04x" % ord(c) if 0xD800 <= ord(c) <= 0xDFFF else c for c in encoded)


def structured_text(value, limits):
    # Lazy frames avoid making an expanded graph/fanout copy before byte guards.
    active, pieces = set(), []
    pending = [("value", value, 1)]
    count = 0
    def append(text):
        nonlocal count
        count += len(text.encode("utf-8"))
        if count > limits["maxRequestBytes"]:
            stop("resource_limit", 1, None)
        pieces.append(text)
    while pending:
        kind, item, depth = pending.pop()
        if kind == "frame":
            container, entries, first = item
            try:
                key, child = next(entries)
            except StopIteration:
                append("}" if isinstance(container, dict) else "]")
                active.remove(id(container))
                continue
            if not first:
                append(",")
            if isinstance(container, dict):
                if not isinstance(key, str):
                    raise TypeError("JSON object keys must be text")
                if len(key) > limits["maxRequestBytes"]:
                    stop("resource_limit", 1, None)
                append(quote(key)); append(":")
            pending.extend([("frame", (container, entries, False), depth), ("value", child, depth+1)])
        elif isinstance(item, (dict, list)):
            if depth > limits["maxRequestDepth"]:
                stop("resource_limit", 1, None)
            if id(item) in active:
                stop("invalid_operand", 2, None)
            append("{" if isinstance(item, dict) else "[")
            active.add(id(item))
            entries = iter(item.items()) if isinstance(item, dict) else enumerate(item)
            pending.append(("frame", (item, entries, True), depth))
        else:
            if isinstance(item, str):
                if len(item) > limits["maxRequestBytes"]:
                    stop("resource_limit", 1, None)
                text = quote(item)
            elif isinstance(item, RawNumber):
                if len(item.spelling) > limits["maxRequestBytes"]:
                    stop("resource_limit", 1, None)
                text = item.spelling
            elif type(item) is int:
                if item.bit_length() > 4*limits["maxRequestBytes"]:
                    stop("resource_limit", 1, None)
                text = spelling(item)
            elif item is None or type(item) in (bool, float):
                text = json.dumps(item, ensure_ascii=True, allow_nan=False)
            else:
                raise TypeError("Structured ingress requires JSON values")
            append(text)
    return "".join(pieces)


def evaluate_rational_arithmetic_text(value, resource_limits=_MISSING):
    if not scalar(value):
        raise TypeError("requestText must be Unicode scalar text")
    limits = configured(resource_limits)
    try:
        if (len(value) > limits["maxRequestBytes"] or len(value.encode("utf-8")) > limits["maxRequestBytes"]
                or text_depth(value, limits["maxRequestDepth"])):
            stop("resource_limit", 1, None)
        try:
            request = strict_json(value)
        except ValueError:
            stop("invalid_operand", 2, None)
        return evaluate(request, limits)
    except OperationFailure as error:
        return error.result


def evaluate_rational_arithmetic(value, resource_limits=_MISSING):
    limits = configured(resource_limits)
    try:
        return evaluate_rational_arithmetic_text(structured_text(value, limits), resource_limits)
    except OperationFailure as error:
        return error.result


evaluate_rational_arithmetic_structured_json = evaluate_rational_arithmetic


def main():
    if len(sys.argv) != 1:
        raise ValueError("Unknown adapter argument")
    envelope = strict_json(sys.stdin.buffer.read().decode("utf-8"))
    if (not isinstance(envelope, dict) or not {"lane", "case_id", "fixture", "policy"} <= set(envelope)
            or envelope["lane"] != "aeonic-rational-arithmetic" or not identifier(envelope["case_id"])):
        raise ValueError("Malformed CTS envelope")
    fixture, policy = envelope["fixture"], envelope["policy"]
    if not isinstance(fixture, dict) or set(fixture) not in ({"request"}, {"requestText"}):
        raise ValueError("Invalid fixture binding")
    if not isinstance(policy, dict) or not set(policy) <= {"resourceLimits"}:
        raise ValueError("Invalid harness policy")
    supplied = policy.get("resourceLimits", _MISSING)
    configured(supplied)  # Binding errors remain outside operation-result handling.
    result = (evaluate_rational_arithmetic(fixture["request"], supplied) if "request" in fixture
              else evaluate_rational_arithmetic_text(fixture["requestText"], supplied))
    ok = result["outcome"] == "value"
    errors = [] if ok else [dict(code=result["reason"], path=None, span=None, phase=None)]
    print(json.dumps(dict(ok=ok, errors=errors, warnings=[], result=result), ensure_ascii=True))


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        print("CTS harness failure: " + str(error), file=sys.stderr)
        sys.exit(1)
