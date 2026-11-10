"""Independent standard-library Python adapter for the working comparison contract.

Run this file as a CTS SUT; --without-declared-order disables that capability.
The logical API and exact comparator do not invoke the JavaScript implementation.
"""

import copy
from decimal import Decimal, InvalidOperation
import json
import re
import sys

BASELINE = "aeonic.operations.comparison.baseline.v1"
CODEPOINT = "aeonic.operations.string.codepoint.v1"
DECLARED = "aeonic.operations.symbol.declared-order.v1"
LIMITS = dict(maxRequestBytes=4194304, maxRequestDepth=32, maxNumericCharacters=65536,
              maxStringScalars=65536, maxSymbolScalars=65536,
              maxDeclarations=64, maxDeclaredSymbols=1024)
DOMAINS = {"finiteNumber", "string", "boolean", "symbol"}
DEFERRED = {"positiveInfinity", "negativeInfinity", "nan", "explicitNull", "explicitAbsence",
            "toggle", "hex", "radix", "encoding", "separator", "sansaAddress", "referenceForm",
            "temporal", "container"}
NUMBER = re.compile(r"[+-]?(?:(?:0|[1-9][0-9]*)(?:\.[0-9]+)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?")


class OperationFailure(Exception):
    def __init__(self, reason, stage, path):
        self.result = {"outcome": "diagnostic", "reason": reason, "context": {"stage": stage, "path": path}}


def stop(reason, stage, path):
    raise OperationFailure(reason, stage, path)


def scalar(value):
    return isinstance(value, str) and not any(0xD800 <= ord(c) <= 0xDFFF for c in value)


def identifier(value):
    return scalar(value) and bool(value)


def pointer(path, key):
    if not scalar(str(key)):
        return None
    return path + "/" + str(key).replace("~", "~0").replace("/", "~1")


def closed(value, fields, path, reason="invalid_policy", stage=3):
    for key in sorted(value):
        if key not in fields:
            stop(reason, stage, pointer(path, key))


def text(value, path, stage, limit, nonempty=False):
    reason = "invalid_policy" if stage == 3 else "invalid_operand"
    if not isinstance(value, str):
        stop(reason, stage, path)
    for count, character in enumerate(value, 1):
        if 0xD800 <= ord(character) <= 0xDFFF:
            stop(reason, stage, path)
        if count > limit:
            stop("resource_limit", stage, path)
    if nonempty and not value:
        stop(reason, stage, path)


def order(value, path, limits):
    if not isinstance(value, list) or not value:
        stop("invalid_policy", 3, path)
    if len(value) > limits["maxDeclaredSymbols"]:
        stop("resource_limit", 3, path)
    seen = set()
    for i, entry in enumerate(value):
        at = pointer(path, i)
        if not isinstance(entry, dict) or entry.get("category") != "symbol":
            stop("invalid_policy", 3, pointer(at, "category"))
        closed(entry, {"category", "value"}, at)
        text(entry.get("value"), pointer(at, "value"), 3, limits["maxSymbolScalars"], True)
        if entry["value"] in seen:
            stop("invalid_policy", 3, at)
        seen.add(entry["value"])


def reference(value, path):
    if not isinstance(value, dict):
        stop("invalid_policy", 3, path)
    closed(value, {"id", "version"}, path)
    for key in ["id", "version"]:
        if not identifier(value.get(key)):
            stop("invalid_policy", 3, pointer(path, key))


def config(value, path, context, limits):
    if not isinstance(value, dict):
        stop("invalid_policy", 3, path)
    closed(value, {"profile", "strings", "symbols"} | ({"declarations"} if context else set()), path)
    if "profile" in value and not identifier(value["profile"]):
        stop("invalid_policy", 3, pointer(path, "profile"))
    if "strings" in value:
        at = pointer(path, "strings"); selection = value["strings"]
        if not isinstance(selection, dict):
            stop("invalid_policy", 3, at)
        closed(selection, {"profile"}, at)
        if not identifier(selection.get("profile")):
            stop("invalid_policy", 3, pointer(at, "profile"))
    if "symbols" in value:
        at = pointer(path, "symbols"); selection = value["symbols"]
        if not isinstance(selection, dict):
            stop("invalid_policy", 3, at)
        closed(selection, {"mode", "profile", "declaration"}, at)
        if selection.get("mode") not in ["string-profile", "declared-order"]:
            stop("invalid_policy", 3, pointer(at, "mode"))
        if selection["mode"] == "string-profile":
            if "declaration" in selection:
                stop("invalid_policy", 3, pointer(at, "declaration"))
            if not identifier(selection.get("profile")):
                stop("invalid_policy", 3, pointer(at, "profile"))
        else:
            if "profile" in selection:
                stop("invalid_policy", 3, pointer(at, "profile"))
            declaration = selection.get("declaration"); target = pointer(at, "declaration")
            if not isinstance(declaration, dict):
                stop("invalid_policy", 3, target)
            closed(declaration, {"order", "reference"}, target)
            if ("order" in declaration) == ("reference" in declaration):
                stop("invalid_policy", 3, target)
            if "order" in declaration:
                order(declaration["order"], pointer(target, "order"), limits)
            else:
                reference(declaration["reference"], pointer(target, "reference"))
    if "declarations" in value:
        registry = value["declarations"]; at = pointer(path, "declarations")
        if not isinstance(registry, list):
            stop("invalid_policy", 3, at)
        if len(registry) > limits["maxDeclarations"]:
            stop("resource_limit", 3, at)
        seen = set()
        for i, entry in enumerate(registry):
            target = pointer(at, i)
            if not isinstance(entry, dict):
                stop("invalid_policy", 3, target)
            closed(entry, {"id", "version", "order"}, target)
            for key in ["id", "version"]:
                if not identifier(entry.get(key)):
                    stop("invalid_policy", 3, pointer(target, key))
            identity = (entry["id"], entry["version"])
            if identity in seen:
                stop("invalid_policy", 3, target)
            seen.add(identity)
            order(entry.get("order"), pointer(target, "order"), limits)


def resolve(data, declared_order):
    context = data.get("context", {}); policy = data.get("policy", {})
    def select(key, default):
        if key in policy:
            return policy[key], "/input/policy/" + key
        if key in context:
            return context[key], "/input/context/" + key
        return default, None
    profile, at = select("profile", BASELINE)
    if profile != BASELINE:
        stop("unsupported_profile", 3, at)
    strings, at = select("strings", {"profile": CODEPOINT})
    if strings["profile"] != CODEPOINT:
        stop("unsupported_profile", 3, at + "/profile")
    symbols, at = select("symbols", {"mode": "string-profile", "profile": CODEPOINT})
    if symbols["mode"] == "string-profile":
        if symbols["profile"] != CODEPOINT:
            stop("unsupported_profile", 3, at + "/profile")
        symbols = copy.deepcopy(symbols)
    else:
        if not declared_order:
            stop("unsupported_profile", 3, at + "/mode")
        declaration = symbols["declaration"]
        selected = declaration
        if "reference" in declaration:
            ref = declaration["reference"]
            selected = next((entry for entry in context.get("declarations", [])
                             if entry["id"] == ref["id"] and entry["version"] == ref["version"]), None)
            if selected is None:
                stop("unsupported_profile", 3, at + "/declaration/reference")
        symbols = {"mode": "declared-order", "profile": DECLARED, "order": copy.deepcopy(selected["order"])}
        if "reference" in declaration:
            symbols["reference"] = copy.deepcopy(declaration["reference"])
    return {"profile": BASELINE, "strings": {"profile": CODEPOINT}, "symbols": symbols}


def validate_operand(value, path, limits):
    if not isinstance(value, dict):
        stop("invalid_operand", 4, path)
    category = value.get("category")
    if not isinstance(category, str) or category not in DOMAINS | DEFERRED:
        stop("invalid_operand", 4, path + "/category")
    if category in DEFERRED:
        return
    closed(value, {"category", "value"}, path, "invalid_operand", 4)
    payload = value.get("value"); at = path + "/value"
    if category == "boolean":
        if type(payload) is not bool:
            stop("invalid_operand", 4, at)
    elif category == "finiteNumber":
        if not isinstance(payload, str):
            stop("invalid_operand", 4, at)
        if len(payload) > limits["maxNumericCharacters"]:
            stop("resource_limit", 4, at)
        if not NUMBER.fullmatch(payload):
            stop("invalid_operand", 4, at)
    else:
        text(payload, at, 4, limits["maxSymbolScalars" if category == "symbol" else "maxStringScalars"], category == "symbol")


def exponent_integer(text_value):
    # Chunk conversion avoids Python's process-wide decimal-string digit limit.
    # No process-global settings are changed, even for 65,534 exponent digits.
    negative = text_value.startswith("-")
    digits = text_value.lstrip("+-")
    value = 0
    for start in range(0, len(digits), 9):
        chunk = digits[start:start + 9]
        value = value * (10 ** len(chunk)) + int(chunk)
    return -value if negative else value


def numeric_key(value):
    negative = value.startswith("-")
    mantissa, *exponent = re.split("[eE]", value.lstrip("+-"))
    whole, dot, fractional = mantissa.partition(".")
    digits = (whole + fractional).lstrip("0")
    if not digits:
        return 0, 0, "0"
    magnitude = exponent_integer(exponent[0]) if exponent else 0
    return (-1 if negative else 1), len(digits) - len(fractional) + magnitude, digits


def numeric_compare(left, right):
    a, b = numeric_key(left), numeric_key(right)
    if a[0] != b[0]:
        return -1 if a[0] < b[0] else 1
    if a[0] == 0:
        return 0
    if a[1] != b[1]:
        relation = -1 if a[1] < b[1] else 1
    else:
        width = max(len(a[2]), len(b[2]))
        x, y = a[2].ljust(width, "0"), b[2].ljust(width, "0")
        relation = (x > y) - (x < y)
    return relation * a[0]


def object_admission(value, limit):
    stack = [(value, 1, False)]; ancestors = set()
    checked_depth = {}
    while stack:
        current, depth, leaving = stack.pop()
        if not isinstance(current, (dict, list)):
            continue
        if leaving:
            ancestors.remove(id(current))
            # Retain the object too, so cached identities cannot be reused.
            checked_depth[id(current)] = (current, depth)
            continue
        if depth > limit:
            stop("resource_limit", 1, None)
        if id(current) in ancestors:
            stop("invalid_operand", 2, None)
        if checked_depth.get(id(current), (None, 0))[1] >= depth:
            continue
        ancestors.add(id(current)); stack.append((current, depth, True))
        stack.extend((entry, depth + 1, False) for entry in
                     (current.values() if isinstance(current, dict) else current))


def evaluate(value, limits, declared_order):
    if not isinstance(value, dict):
        stop("invalid_operand", 2, None)
    if not identifier(value.get("operation")):
        stop("invalid_operand", 2, "/operation")
    data = value.get("input")
    if not isinstance(data, dict):
        stop("invalid_operand", 2, "/input")
    for key in ["left", "right"]:
        if key not in data:
            stop("invalid_operand", 2, "/input/" + key)
    closed(value, {"operation", "input"}, "", "invalid_operand", 2)
    closed(data, {"left", "right", "context", "policy"}, "/input", "invalid_operand", 2)
    if value["operation"] not in ["equal", "compare"]:
        stop("unsupported_operation", 2, "/operation")
    for key in ["context", "policy"]:
        if key in data:
            config(data[key], "/input/" + key, key == "context", limits)
    effective = resolve(data, declared_order)
    for key in ["left", "right"]:
        validate_operand(data[key], "/input/" + key, limits)
    for key in ["left", "right"]:
        if data[key]["category"] not in DOMAINS:
            stop("unsupported_domain", 5, "/input/" + key + "/category")
    domain = data["left"]["category"]
    if domain != data["right"]["category"]:
        stop("incompatible_comparison", 5, "/input")
    left, right = data["left"]["value"], data["right"]["value"]
    if domain == "symbol" and effective["symbols"]["mode"] == "declared-order":
        ranks = {entry["value"]: i for i, entry in enumerate(effective["symbols"]["order"])}
        for key in ["left", "right"]:
            if data[key]["value"] not in ranks:
                stop("undeclared_symbol", 6, "/input/" + key + "/value")
        comparison = (ranks[left] > ranks[right]) - (ranks[left] < ranks[right]); method = "declared-order"
    elif domain == "finiteNumber":
        comparison = numeric_compare(left, right); method = "exact-numeric"
    else:
        comparison = (left > right) - (left < right)
        method = "boolean" if domain == "boolean" else "string-profile"
    symbol = ("equal" if comparison == 0 else "notEqual") if value["operation"] == "equal" else (
        "less" if comparison < 0 else "greater" if comparison > 0 else "equal")
    effective.update(domain=domain, comparison=method)
    return {"outcome": "value", "value": {"category": "symbol", "value": symbol},
            "metadata": {"effectivePolicy": effective}}


def configured(resource_limits, declared_order):
    supplied = {} if resource_limits is None else resource_limits
    if not isinstance(supplied, dict) or type(declared_order) is not bool:
        raise TypeError("Invalid trusted configuration")
    normalized = {}
    for name, limit in supplied.items():
        if isinstance(limit, RawNumber):
            try:
                exact = Decimal(limit.spelling)
                if not 0 <= exact <= 9007199254740991 or exact != exact.to_integral_value():
                    raise TypeError("Invalid trusted resource limit")
                limit = int(exact)
            except InvalidOperation as error:
                raise TypeError("Invalid trusted resource limit") from error
        if name not in LIMITS or type(limit) is not int or not 0 <= limit <= 9007199254740991:
            raise TypeError("Invalid trusted resource limit")
        normalized[name] = limit
    return dict(LIMITS, **normalized)


def evaluate_comparison(value, resource_limits=None, declared_order=True):
    limits = configured(resource_limits, declared_order)
    try:
        object_admission(value, limits["maxRequestDepth"])
        return evaluate(value, limits, declared_order)
    except OperationFailure as failure:
        return failure.result


class RawNumber:
    """Preserve opaque JSON numbers without float overflow or digit limits."""
    def __init__(self, spelling):
        self.spelling = spelling


def bad_constant(value):
    raise ValueError("Non-JSON constant")


def strict_json(value):
    decoder = json.JSONDecoder(parse_constant=bad_constant, parse_float=RawNumber,
                               parse_int=lambda token: int(token) if len(token) < 128 else RawNumber(token))
    offset = 0; frames = []; result = None; root_set = False
    while True:
        while offset < len(value) and value[offset] in " \r\n\t":
            offset += 1
        if not frames and root_set:
            if offset != len(value):
                raise ValueError("Trailing JSON content")
            return result
        if offset >= len(value):
            raise ValueError("Incomplete JSON")
        if frames:
            current, state, key = frames[-1]
            if state in {"first-key", "key"}:
                if state == "first-key" and value[offset] == "}":
                    frames.pop(); offset += 1; continue
                if value[offset] != '"':
                    raise ValueError("JSON object key required")
                key, offset = decoder.raw_decode(value, offset)
                if key in current:
                    raise ValueError("Duplicate JSON member")
                frames[-1][1:] = ["colon", key]
                continue
            if state == "colon":
                if value[offset] != ":":
                    raise ValueError("JSON colon required")
                frames[-1][1] = "value"; offset += 1; continue
            if state == "comma":
                ending = "}" if isinstance(current, dict) else "]"
                if value[offset] == ending:
                    frames.pop(); offset += 1; continue
                if value[offset] != ",":
                    raise ValueError("JSON comma required")
                frames[-1][1] = "key" if isinstance(current, dict) else "value"
                offset += 1; continue
            if state == "first-value" and value[offset] == "]":
                frames.pop(); offset += 1; continue
        char = value[offset]
        container = char in "[{"
        if container:
            item = {} if char == "{" else []; offset += 1
        else:
            item, offset = decoder.raw_decode(value, offset)
            if isinstance(item, (dict, list)):
                raise ValueError("Unexpected JSON container")
        if frames:
            current, state, key = frames[-1]
            if isinstance(current, dict):
                current[key] = item
            else:
                current.append(item)
            frames[-1][1] = "comma"
        else:
            result = item; root_set = True
        if container:
            frames.append([item, "first-key" if isinstance(item, dict) else "first-value", None])


def encode_json(value):
    # Iterative encoding preserves raw numeric spelling and handles deep fixtures.
    pending = [(False, value)]; pieces = []
    while pending:
        literal, current = pending.pop()
        if literal:
            pieces.append(current)
        elif isinstance(current, RawNumber):
            pieces.append(current.spelling)
        elif isinstance(current, (dict, list)):
            is_object = isinstance(current, dict)
            pieces.append("{" if is_object else "[")
            pending.append((True, "}" if is_object else "]"))
            entries = list(current.items()) if is_object else list(enumerate(current))
            for i in range(len(entries) - 1, -1, -1):
                key, item = entries[i]
                pending.append((False, item))
                if is_object:
                    pending.append((True, ":"))
                    pending.append((True, json.dumps(key, ensure_ascii=True)))
                if i:
                    pending.append((True, ","))
        else:
            pieces.append(json.dumps(current, ensure_ascii=True, allow_nan=False))
    return "".join(pieces)


def text_depth(value, limit):
    depth = 0; quoted = False; escaped = False
    for char in value:
        if quoted:
            if escaped:
                escaped = False
            elif char == "\\":
                escaped = True
            elif char == '"':
                quoted = False
        elif char == '"':
            quoted = True
        elif char in "[{":
            depth += 1
            if depth > limit:
                return True
        elif char in "]}":
            depth -= 1
    return False


def evaluate_comparison_text(value, resource_limits=None, declared_order=True):
    if not scalar(value):
        raise TypeError("requestText must be Unicode scalar text")
    limits = configured(resource_limits, declared_order)
    try:
        if len(value.encode("utf-8")) > limits["maxRequestBytes"] or text_depth(value, limits["maxRequestDepth"]):
            stop("resource_limit", 1, None)
        try:
            logical = strict_json(value)
        except ValueError:
            stop("invalid_operand", 2, None)
        return evaluate(logical, limits, declared_order)
    except OperationFailure as failure:
        return failure.result


def main():
    if any(arg != "--without-declared-order" for arg in sys.argv[1:]):
        raise ValueError("Unknown adapter argument")
    envelope = strict_json(sys.stdin.buffer.read().decode("utf-8"))
    if (not isinstance(envelope, dict) or set(envelope) != {"lane", "case_id", "fixture", "policy"}
            or envelope["lane"] != "aeonic-operations" or not identifier(envelope["case_id"])):
        raise ValueError("Malformed CTS envelope")
    fixture, policy = envelope["fixture"], envelope["policy"]
    if not isinstance(fixture, dict) or set(fixture) not in [{"request"}, {"requestText"}]:
        raise ValueError("Invalid fixture binding")
    if not isinstance(policy, dict) or not set(policy) <= {"resourceLimits"}:
        raise ValueError("Invalid harness policy")
    if "resourceLimits" in policy and not isinstance(policy["resourceLimits"], dict):
        raise ValueError("Harness resourceLimits must be an object when supplied")
    declared_order = "--without-declared-order" not in sys.argv[1:]
    limits = configured(policy.get("resourceLimits"), declared_order)
    try:
        if "request" in fixture:
            object_admission(fixture["request"], limits["maxRequestDepth"])
        value = encode_json(fixture["request"]) if "request" in fixture else fixture["requestText"]
        result = evaluate_comparison_text(value, policy.get("resourceLimits"), declared_order)
    except OperationFailure as failure:
        result = failure.result
    ok = result["outcome"] == "value"
    errors = [] if ok else [{"code": result["reason"], "path": None, "span": None, "phase": None}]
    print(json.dumps({"ok": ok, "errors": errors, "warnings": [], "result": result}, ensure_ascii=True))


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        print("CTS harness failure: " + str(error), file=sys.stderr)
        sys.exit(1)
