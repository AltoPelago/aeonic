"""Exact finite arithmetic; independent Python integer implementation, Python 3.9+."""
from decimal import Decimal, InvalidOperation
import json
import re
import sys

from aeonic import (OperationFailure, RawNumber, closed, encode_json, identifier,
                    object_admission, pointer, scalar, stop, strict_json, text_depth)

PROFILE = "aeonic.operations.arithmetic.exact.v1"
LIMITS = dict(maxRequestBytes=4194304, maxRequestDepth=32, maxNumericCharacters=65536,
              maxCoefficientDigits=65536, maxExponentMagnitude=1000000,
              maxWorkspaceDigits=131072, maxOutputCharacters=65536)
HISTORY = ("none-declared", "approximation-declared")
DEFERRED = {"string", "boolean", "symbol", "positiveInfinity", "negativeInfinity", "nan",
            "explicitNull", "explicitAbsence", "toggle", "hex", "radix", "encoding",
            "separator", "sansaAddress", "referenceForm", "temporal", "container"}
NUMBER = re.compile(r"[+-]?(?:(?:0|[1-9][0-9]*)(?:\.[0-9]+)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?", re.ASCII)
COEFFICIENT = re.compile(r"(?:0|-?[1-9](?:[0-9]*[1-9])?)", re.ASCII)
EXPONENT = re.compile(r"(?:0|-?[1-9][0-9]*)", re.ASCII)
_MISSING = object()


def configured(resource_limits):
    supplied = {} if resource_limits is _MISSING else resource_limits
    if not isinstance(supplied, dict):
        raise TypeError("resourceLimits must be an object")
    result = dict(LIMITS)
    for key, value in supplied.items():
        if isinstance(value, RawNumber):
            try:
                exact = Decimal(0) if re.fullmatch(r"-?0(?:\.0+)?(?:[eE][+-]?[0-9]+)?", value.spelling) else Decimal(value.spelling)
                if not 0 <= exact <= 9007199254740991 or exact != exact.to_integral_value():
                    raise TypeError("Invalid resource limit")
                value = int(exact)
            except InvalidOperation as error:
                raise TypeError("Invalid resource limit") from error
        if key not in LIMITS or type(value) is not int or not 0 <= value <= 9007199254740991:
            raise TypeError("Invalid resource limit")
        result[key] = value
    return result


def required(value, fields, path, reason, stage):
    for key in fields:
        if key not in value:
            stop(reason, stage, pointer(path, key))


def integer(text):
    """Chunked parsing avoids Python's process-global int-string conversion limit."""
    negative = text.startswith("-")
    text = text.lstrip("+-")
    value = 0
    for i in range(0, len(text), 9):
        part = text[i:i + 9]
        value = value * 10 ** len(part) + int(part)
    return -value if negative else value


def spelling(value):
    negative = value < 0
    value = abs(value)
    parts = []
    while value:
        value, part = divmod(value, 10 ** 500)
        parts.append(str(part) if not value else str(part).zfill(500))
    return ("-" if negative else "") + ("".join(reversed(parts)) if parts else "0")


def normalize(coefficient, exponent):
    if coefficient in {"0", "-0"}:
        return "0", 0
    trimmed = coefficient.rstrip("0")
    return trimmed, exponent + len(coefficient) - len(trimmed)


def bounds(coefficient, exponent, limits, stage, path):
    if (len(coefficient.lstrip("-")) > limits["maxCoefficientDigits"] or
            abs(exponent) > limits["maxExponentMagnitude"]):
        stop("resource_limit", stage, path)


def selection(data, materialize):
    for key in ["context", "policy"]:
        path = "/input/" + key
        if key not in data:
            if materialize and key == "policy":
                stop("invalid_policy", 3, path)
            continue
        value = data[key]
        if not isinstance(value, dict):
            stop("invalid_policy", 3, path)
        if materialize and key == "policy":
            required(value, ["family"], path, "invalid_policy", 3)
        closed(value, {"profile", "family", "zeroSign"} if materialize and key == "policy" else {"profile"}, path)
    for key in ["context", "policy"]:
        if key not in data:
            continue
        value = data[key]; path = "/input/" + key
        if "profile" in value and not identifier(value["profile"]):
            stop("invalid_policy", 3, path + "/profile")
        if materialize and key == "policy":
            if value["family"] not in ["integer", "decimal", "exponent"]:
                stop("invalid_policy", 3, path + "/family")
            if "zeroSign" in value and value["zeroSign"] not in ["positive", "negative"]:
                stop("invalid_policy", 3, path + "/zeroSign")
    context, policy = data.get("context", {}), data.get("policy", {})
    owner = "policy" if "profile" in policy else "context" if "profile" in context else None
    if owner and data[owner]["profile"] != PROFILE:
        stop("unsupported_profile", 3, "/input/" + owner + "/profile")
    result = dict(profile=PROFILE)
    if materialize:
        result.update(family=policy["family"], zeroSign=policy.get("zeroSign", "positive"))
    return result


def operand(bundle, path, limits):
    if not isinstance(bundle, dict):
        stop("invalid_operand", 4, path)
    required(bundle, ["number"], path, "invalid_operand", 4)
    number = bundle["number"]; at = path + "/number"
    if not isinstance(number, dict):
        stop("invalid_operand", 4, at)
    category = number.get("category")
    if not isinstance(category, str) or category not in {"finiteNumber", "exactNumber"} | DEFERRED:
        stop("invalid_operand", 4, at + "/category")
    if category == "exactNumber":
        required(bundle, ["history"], path, "invalid_operand", 4)
    closed(bundle, {"number", "history"}, path, "invalid_operand", 4)
    history = bundle.get("history", HISTORY[0])
    if history not in HISTORY:
        stop("invalid_operand", 4, path + "/history")
    if category in DEFERRED:
        return dict(deferred=True, history=history)
    fields = ["value"] if category == "finiteNumber" else ["coefficient", "exponent"]
    required(number, fields, at, "invalid_operand", 4)
    closed(number, {"category", *fields}, at, "invalid_operand", 4)
    count = 0
    for key in fields:
        value = number[key]; p = at + "/" + key
        if not isinstance(value, str):
            stop("invalid_operand", 4, p)
        count += len(value)
        if count > limits["maxNumericCharacters"]:
            stop("resource_limit", 4, p)
        pattern = NUMBER if key == "value" else COEFFICIENT if key == "coefficient" else EXPONENT
        if not pattern.fullmatch(value):
            stop("invalid_operand", 4, p)
    if category == "exactNumber":
        c, e = number["coefficient"], integer(number["exponent"])
        if c == "0" and e != 0:
            stop("invalid_operand", 4, at + "/exponent")
        if len(c.lstrip("-")) > limits["maxCoefficientDigits"]:
            stop("resource_limit", 4, at + "/coefficient")
        if abs(e) > limits["maxExponentMagnitude"]:
            stop("resource_limit", 4, at + "/exponent")
    else:
        parts = number["value"].lower().split("e")
        mantissa = parts[0]; e = integer(parts[1]) if len(parts) == 2 else 0
        p = at + "/value"
        if abs(e) > limits["maxExponentMagnitude"]:
            stop("resource_limit", 4, p)
        pieces = mantissa.lstrip("+-").split(".")
        fraction = pieces[1] if len(pieces) == 2 else ""
        digits = (pieces[0] + fraction).lstrip("0") or "0"
        c, e = normalize(("-" if mantissa.startswith("-") and digits != "0" else "") + digits, e - len(fraction))
        bounds(c, e, limits, 4, p)
    return dict(c=c, e=e, history=history)


def calculate(operation, a, b, limits):
    x, y = integer(a["c"]), integer(b["c"])
    if operation == "multiply" and (x == 0 or y == 0):
        c, e = "0", 0
    elif operation != "multiply" and x == 0:
        c, e = spelling(-y if operation == "subtract" else y), b["e"]
    elif operation != "multiply" and y == 0:
        c, e = a["c"], a["e"]
    elif operation != "multiply" and a["e"] == b["e"] and x == (y if operation == "subtract" else -y):
        c, e = "0", 0
    elif operation == "multiply":
        if len(a["c"].lstrip("-")) + len(b["c"].lstrip("-")) > limits["maxWorkspaceDigits"]:
            stop("resource_limit", 6, None)
        c, e = normalize(spelling(x * y), a["e"] + b["e"])
    else:
        e = min(a["e"], b["e"])
        if any(len(v["c"].lstrip("-")) + v["e"] - e > limits["maxWorkspaceDigits"] for v in [a, b]):
            stop("resource_limit", 6, None)
        left, right = x * 10 ** (a["e"] - e), y * 10 ** (b["e"] - e)
        c, e = normalize(spelling(left + right if operation == "add" else left - right), e)
    bounds(c, e, limits, 6, None)
    return dict(category="exactNumber", coefficient=c, exponent=spelling(e))


def render(a, policy, limits):
    c, e = a["c"], a["e"]
    family = policy["family"]
    if family == "integer" and c != "0" and e < 0:
        stop("unrepresentable_result", 7, None)
    sign = "-" if c.startswith("-") or (c == "0" and policy["zeroSign"] == "negative") else ""
    digits = c.lstrip("-"); width = len(digits); point = width + e
    length = (width + 1 + len(spelling(e)) if family == "exponent" else width + e if family == "integer"
              else width + e + 2 if e >= 0 else width + 1 if point > 0 else 2 - point + width)
    if length + len(sign) > limits["maxOutputCharacters"]:
        stop("resource_limit", 7, None)
    if family == "exponent":
        return sign + digits + "e" + spelling(e)
    if family == "integer":
        return sign + digits + "0" * e
    if e >= 0:
        return sign + digits + "0" * e + ".0"
    if point > 0:
        return sign + digits[:point] + "." + digits[point:]
    return sign + "0." + "0" * (-point) + digits


def evaluate(request, limits):
    if not isinstance(request, dict):
        stop("invalid_operand", 2, None)
    required(request, ["operation", "input"], "", "invalid_operand", 2)
    if not identifier(request["operation"]):
        stop("invalid_operand", 2, "/operation")
    data = request["input"]
    if not isinstance(data, dict):
        stop("invalid_operand", 2, "/input")
    closed(request, {"operation", "input"}, "", "invalid_operand", 2)
    closed(data, {"left", "right", "value", "context", "policy"}, "/input", "invalid_operand", 2)
    operation = request["operation"]
    if operation not in ["add", "subtract", "multiply", "materialize"]:
        stop("unsupported_operation", 2, "/operation")
    materialize = operation == "materialize"; keys = ["value"] if materialize else ["left", "right"]
    required(data, keys, "/input", "invalid_operand", 2)
    closed(data, {*keys, "context", "policy"}, "/input", "invalid_operand", 2)
    policy = selection(data, materialize)
    operands = [operand(data[k], "/input/" + k, limits) for k in keys]
    for key, value in zip(keys, operands):
        if value.get("deferred"):
            stop("unsupported_domain", 5, "/input/" + key + "/number/category")
    history = HISTORY[1] if any(v["history"] == HISTORY[1] for v in operands) else HISTORY[0]
    number = (dict(category="finiteNumber", value=render(operands[0], policy, limits)) if materialize
              else calculate(operation, *operands, limits))
    return dict(outcome="value", value=dict(number=number, history=history),
                metadata=dict(evaluation="exact-for-operands", effectivePolicy=policy))


def evaluate_arithmetic(value, resource_limits=_MISSING):
    limits = configured(resource_limits)
    try:
        object_admission(value, limits["maxRequestDepth"])
        return evaluate(value, limits)
    except OperationFailure as error:
        return error.result


def evaluate_arithmetic_text(value, resource_limits=_MISSING):
    if not scalar(value):
        raise TypeError("requestText must be Unicode scalar text")
    limits = configured(resource_limits)
    try:
        if len(value.encode("utf-8")) > limits["maxRequestBytes"] or text_depth(value, limits["maxRequestDepth"]):
            stop("resource_limit", 1, None)
        try:
            logical = strict_json(value)
        except ValueError:
            stop("invalid_operand", 2, None)
        return evaluate(logical, limits)
    except OperationFailure as error:
        return error.result


def main():
    if len(sys.argv) != 1:
        raise ValueError("Unknown adapter argument")
    envelope = strict_json(sys.stdin.buffer.read().decode("utf-8"))
    if (not isinstance(envelope, dict) or not {"lane", "case_id", "fixture", "policy"} <= set(envelope)
            or envelope["lane"] != "aeonic-arithmetic" or not identifier(envelope["case_id"])):
        raise ValueError("Malformed CTS envelope")
    fixture, policy = envelope["fixture"], envelope["policy"]
    if not isinstance(fixture, dict) or set(fixture) not in [{"request"}, {"requestText"}]:
        raise ValueError("Invalid fixture binding")
    if not isinstance(policy, dict) or not set(policy) <= {"resourceLimits"}:
        raise ValueError("Invalid harness policy")
    supplied = policy.get("resourceLimits", _MISSING)
    limits = configured(supplied)
    try:
        if "request" in fixture:
            object_admission(fixture["request"], limits["maxRequestDepth"])
        text = encode_json(fixture["request"]) if "request" in fixture else fixture["requestText"]
        result = evaluate_arithmetic_text(text, supplied)
    except OperationFailure as error:
        result = error.result
    ok = result["outcome"] == "value"
    errors = [] if ok else [dict(code=result["reason"], path=None, span=None, phase=None)]
    print(json.dumps(dict(ok=ok, errors=errors, warnings=[], result=result), ensure_ascii=True))


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        print("CTS harness failure: " + str(error), file=sys.stderr)
        sys.exit(1)
