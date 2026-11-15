"""Exact ISO civil-date set operations; independent Python 3.9+ implementation."""
import calendar
from datetime import date
from decimal import Decimal, InvalidOperation
import json
import re
import sys
from types import MappingProxyType

from aeonic import OperationFailure, RawNumber, closed, identifier, scalar, stop, text_depth
from arithmetic import required
from rational_arithmetic import structured_text
from rational_json import strict_json

TEMPORAL_CIVIL_DATE_PROFILE = "aeonic.operations.temporal.civil-date.v1"
TEMPORAL_CIVIL_DATE_LIMITS = MappingProxyType(dict(maxRequestBytes=16384, maxRequestDepth=32,
    maxInputRanges=128, maxCountCharacters=32, maxOutputRanges=128, maxCalendarWork=4096,
    maxOutputCharacters=10, maxResultBytes=16384))
OPERATIONS = dict(relations=("equal", "compare", "relate"), calendar=("shift", "step", "materialize"))
DEFERRED = frozenset(("finiteNumber", "exactNumber", "exactRational", "string", "boolean", "symbol",
    "positiveInfinity", "negativeInfinity", "nan", "explicitNull", "explicitAbsence", "toggle", "hex", "radix",
    "encoding", "separator", "sansaAddress", "referenceForm", "temporal", "container"))
GRAINS = ("day", "month", "year")
NONE, MARKED = "none-declared", "clamping-declared"
LAST = date.max.toordinal()
_MISSING = object()


def configured(supplied, capabilities):
    supplied = {} if supplied is _MISSING else supplied
    if not isinstance(supplied, dict):
        raise TypeError("resourceLimits must be an object")
    limits = dict(TEMPORAL_CIVIL_DATE_LIMITS)
    for key, value in supplied.items():
        if key not in limits:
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
        limits[key] = value
    if (not isinstance(capabilities, (tuple, list)) or not capabilities
            or any(not isinstance(k, str) or k not in OPERATIONS for k in capabilities)
            or len(set(capabilities)) != len(capabilities)):
        raise TypeError("Invalid trusted capabilities")
    return limits, {op for key in capabilities for op in OPERATIONS[key]}


def month_length(y, m):
    return calendar.monthrange(y, m)[1]


def year_start(y):
    # y=10000 is useful for the final inclusive period endpoint.
    n = y - 1
    return 365*n + n//4 - n//100 + n//400 + 1


def month_index(d):
    return 12*(d.year-1) + d.month-1


def month_at(n):
    y, m = divmod(n, 12)
    return y+1, m+1


def literal(text, path, full=False):
    pattern = r"[0-9]{4}-[0-9]{2}-[0-9]{2}" if full else r"(?:[0-9]{4}-|[0-9]{4}-[0-9]{2}|[0-9]{4}-[0-9]{2}-[0-9]{2})"
    if not isinstance(text, str) or not re.fullmatch(pattern, text):
        stop("invalid_operand", 4, path)
    grain = "year" if len(text) == 5 else "month" if len(text) == 7 else "day"
    try:
        y, m, d = int(text[:4]), int(text[5:7]) if len(text) > 5 else 1, int(text[8:]) if len(text) > 7 else 1
        start = date(y, m, d).toordinal()
    except ValueError:
        stop("invalid_operand", 4, path)
    end = year_start(y+1)-1 if grain == "year" else date(y, m, month_length(y, m)).toordinal() if grain == "month" else start
    return [(start, end)], grain


def operand(value, limits, path):
    if not isinstance(value, dict):
        stop("invalid_operand", 4, path)
    required(value, ["temporal"], path, "invalid_operand", 4)
    t, at = value["temporal"], path+"/temporal"
    if not isinstance(t, dict):
        stop("invalid_operand", 4, at)
    category = t.get("category")
    if not isinstance(category, str) or category not in {"civilDate", "civilDateSet"} | DEFERRED:
        stop("invalid_operand", 4, at+"/category")
    if category == "civilDateSet":
        required(value, ["originGranularity", "history"], path, "invalid_operand", 4)
    closed(value, ["temporal", "originGranularity", "history"], path, "invalid_operand", 4)
    history = value.get("history", NONE)
    if history not in (NONE, MARKED):
        stop("invalid_operand", 4, path+"/history")
    if "originGranularity" in value and value["originGranularity"] not in (*GRAINS, "undeclared"):
        stop("invalid_operand", 4, path+"/originGranularity")
    if category in DEFERRED:
        return dict(deferred=True)
    if category == "civilDate":
        required(t, ["value"], at, "invalid_operand", 4)
        closed(t, ["category", "value"], at, "invalid_operand", 4)
        if limits["maxInputRanges"] < 1:
            stop("resource_limit", 4, at)
        ranges, grain = literal(t["value"], at+"/value")
        return dict(ranges=ranges, origin=value.get("originGranularity", grain), history=history)
    required(t, ["ranges"], at, "invalid_operand", 4)
    closed(t, ["category", "ranges"], at, "invalid_operand", 4)
    if not isinstance(t["ranges"], list) or not t["ranges"]:
        stop("invalid_operand", 4, at+"/ranges")
    if len(t["ranges"]) > limits["maxInputRanges"]:
        stop("resource_limit", 4, at+"/ranges")
    ranges = []
    for i, r in enumerate(t["ranges"]):
        p = at+"/ranges/"+str(i)
        if not isinstance(r, dict):
            stop("invalid_operand", 4, p)
        required(r, ["start", "end"], p, "invalid_operand", 4)
        closed(r, ["start", "end"], p, "invalid_operand", 4)
        start = literal(r["start"], p+"/start", True)[0][0][0]
        end = literal(r["end"], p+"/end", True)[0][0][0]
        if start > end:
            stop("invalid_operand", 4, p+"/end")
        if ranges and start <= ranges[-1][1]+1:
            stop("invalid_operand", 4, p+"/start")
        ranges.append((start, end))
    return dict(ranges=ranges, origin=value["originGranularity"], history=history)


def selection(data, op, limits):
    extras = ["unit", "count"] if op == "shift" else ["granularity", "count"] if op == "step" else ["granularity"] if op == "materialize" else []
    for key in ("context", "policy"):
        path = "/input/"+key
        if key not in data:
            if key == "policy" and extras:
                stop("invalid_policy", 3, path)
            continue
        if not isinstance(data[key], dict):
            stop("invalid_policy", 3, path)
        if key == "policy":
            required(data[key], extras, path, "invalid_policy", 3)
        closed(data[key], ["profile"]+(extras if key == "policy" else []), path)
    for key in ("context", "policy"):
        if "profile" in data.get(key, {}) and not identifier(data[key]["profile"]):
            stop("invalid_policy", 3, "/input/"+key+"/profile")
    p = data.get("policy", {})
    if op == "shift" and p["unit"] not in ("day", "month", "year", "eom", "eoy"):
        stop("invalid_policy", 3, "/input/policy/unit")
    if op in ("step", "materialize") and p["granularity"] not in GRAINS:
        stop("invalid_policy", 3, "/input/policy/granularity")
    if op in ("shift", "step"):
        if not isinstance(p["count"], str):
            stop("invalid_policy", 3, "/input/policy/count")
        if len(p["count"]) > limits["maxCountCharacters"]:
            stop("resource_limit", 3, "/input/policy/count")
        if not re.fullmatch(r"(?:0|-?[1-9][0-9]*)", p["count"]):
            stop("invalid_policy", 3, "/input/policy/count")
    owner = "policy" if "profile" in p else "context" if "profile" in data.get("context", {}) else None
    if owner is None or data[owner]["profile"] != TEMPORAL_CIVIL_DATE_PROFILE:
        stop("unsupported_profile", 3, "/input/"+owner+"/profile" if owner else None)
    return dict(profile=TEMPORAL_CIVIL_DATE_PROFILE, **{key:p[key] for key in extras})


def count_value(text, unit):
    magnitude = text.lstrip("-")
    bound = str(LAST if unit == "day" else 119988 if unit in ("month", "eom") else 9999)
    if (len(magnitude), magnitude) > (len(bound), bound):
        stop("unrepresentable_result", 6, None)
    return int(text)  # At most seven digits, after lexical domain guard.


def period(ranges, grain):
    if len(ranges) != 1:
        return False
    a, b = ranges[0]
    d = date.fromordinal(a)
    return (a == b if grain == "day" else d.day == 1 and b == date(d.year, d.month, month_length(d.year, d.month)).toordinal()
            if grain == "month" else a == year_start(d.year) and b == year_start(d.year+1)-1)


def domain(ranges, unit, count):
    first, last = ranges[0][0], ranges[-1][1]
    if unit == "day":
        a, b, lo, hi = first+count, last+count, 1, LAST
    elif unit == "eoy":
        a, b, lo, hi = date.fromordinal(first).year+count, date.fromordinal(last).year+count, 1, 9999
    else:
        n = count*12 if unit == "year" else count
        a, b, lo, hi = month_index(date.fromordinal(first))+n, month_index(date.fromordinal(last))+n, 0, 119987
    if a < lo or b > hi:
        stop("unrepresentable_result", 6, None)


def work(ranges, op, unit, count, limits, right=None):
    total = 1 if op in ("step", "materialize") else len(ranges)+len(right) if right is not None else 0
    if op == "shift":
        for a, b in ranges:
            total += (1 if count == 0 or unit == "day" else date.fromordinal(b).year-date.fromordinal(a).year+1
                      if unit == "eoy" else month_index(date.fromordinal(b))-month_index(date.fromordinal(a))+1)
            if total > limits["maxCalendarWork"]:
                stop("resource_limit", 6, None)
    if total > limits["maxCalendarWork"]:
        stop("resource_limit", 6, None)


def append(ranges, a, b, limits):
    if ranges and a <= ranges[-1][1]+1:
        ranges[-1] = (ranges[-1][0], max(b, ranges[-1][1]))
    else:
        if len(ranges) >= limits["maxOutputRanges"]:
            stop("resource_limit", 6, None)
        ranges.append((a, b))


def image(ranges, unit, count, limits):
    result, clamped = [], False
    for start, end in ranges:
        if unit == "day" or count == 0:
            delta = count if unit == "day" else 0
            append(result, start+delta, end+delta, limits)
            continue
        a = start
        while a <= end:
            source = date.fromordinal(a)
            if unit == "eoy":
                b = min(end, year_start(source.year+1)-1)
                target = source.year+count
                offset = int(calendar.isleap(target))-int(calendar.isleap(source.year))
                first, last = a-year_start(source.year)+1+offset, b-year_start(source.year)+1+offset
                clamped |= first < 1
                append(result, year_start(target)+max(1, first)-1, year_start(target)+max(1, last)-1, limits)
            else:
                source_length = month_length(source.year, source.month)
                b = min(end, date(source.year, source.month, source_length).toordinal())
                y, m = month_at(month_index(source)+(12*count if unit == "year" else count))
                length = month_length(y, m)
                first, last, offset = source.day, date.fromordinal(b).day, length-source_length
                clamped |= first+offset < 1 if unit == "eom" else last > length
                def mapped(d):
                    return max(1, d+offset) if unit == "eom" else min(d, length)
                append(result, date(y, m, mapped(first)).toordinal(), date(y, m, mapped(last)).toordinal(), limits)
            a = b+1
    return result, bool(clamped)


def subset(a, b):
    j = 0
    for start, end in a:
        while j < len(b) and b[j][1] < start:
            j += 1
        if j == len(b) or b[j][0] > start or b[j][1] < end:
            return False
    return True


def labels(a, b, op):
    ab, ba = subset(a, b), subset(b, a)
    same = ab and ba
    if op == "equal":
        return "equal" if same else "notEqual"
    if op == "compare":
        return "equal" if same else "before" if a[-1][1] < b[0][0] else "after" if b[-1][1] < a[0][0] else "indeterminate"
    if same or ab or ba:
        return "equal" if same else "containedBy" if ab else "contains"
    i, j = 0, 0
    while i < len(a) and j < len(b):
        if a[i][1] < b[j][0]:
            i += 1
        elif b[j][1] < a[i][0]:
            j += 1
        else:
            return "overlaps"
    return "disjoint"


def result_size(value, allowance):
    total, stack = 0, [value]
    while stack:
        v = stack.pop()
        if isinstance(v, str):
            total += len(v)+2  # Successful strings are bounded ASCII without escapes.
        elif isinstance(v, list):
            total += 2+max(0, len(v)-1)
            stack.extend(v)
        else:
            total += 2+max(0, len(v)-1)
            for key, child in v.items():
                total += len(key)+3
                stack.append(child)
        if total > allowance:
            stop("resource_limit", 7, None)


def evaluate(request, limits, available):
    if not isinstance(request, dict):
        stop("invalid_operand", 2, None)
    required(request, ["operation", "input"], "", "invalid_operand", 2)
    if not identifier(request["operation"]):
        stop("invalid_operand", 2, "/operation")
    if not isinstance(request["input"], dict):
        stop("invalid_operand", 2, "/input")
    closed(request, ["operation", "input"], "", "invalid_operand", 2)
    op, data = request["operation"], request["input"]
    closed(data, ["left", "right", "value", "context", "policy"], "/input", "invalid_operand", 2)
    if op not in available:
        stop("unsupported_operation", 2, "/operation")
    binary = op in OPERATIONS["relations"]
    keys = ["left", "right"] if binary else ["value"]
    required(data, keys, "/input", "invalid_operand", 2)
    closed(data, keys+["context", "policy"], "/input", "invalid_operand", 2)
    policy = selection(data, op, limits)
    values = [operand(data[key], limits, "/input/"+key) for key in keys]
    for i, v in enumerate(values):
        if v.get("deferred"):
            stop("unsupported_domain", 5, "/input/"+keys[i]+"/temporal/category")
    a, clamped = values[0], False
    if binary:
        b = values[1]
        work(a["ranges"], op, None, 0, limits, b["ranges"])
        value = dict(category="symbol", value=labels(a["ranges"], b["ranges"], op))
    else:
        if op == "step" and not period(a["ranges"], policy["granularity"]):
            stop("incompatible_operand", 6, "/input/value/temporal")
        unit = policy["unit"] if op == "shift" else policy["granularity"]
        count = 0 if op == "materialize" else count_value(policy["count"], unit)
        if op != "materialize":
            domain(a["ranges"], unit, count)
        work(a["ranges"], op, unit, count, limits)
        if op == "materialize":
            if not period(a["ranges"], policy["granularity"]):
                stop("unrepresentable_result", 7, None)
            text = date.fromordinal(a["ranges"][0][0]).isoformat()
            rendered = text if unit == "day" else text[:7] if unit == "month" else text[:5]
            if len(rendered) > limits["maxOutputCharacters"]:
                stop("resource_limit", 7, None)
            value = dict(temporal=dict(category="civilDate", value=rendered), originGranularity=a["origin"], history=a["history"])
        else:
            if op == "step":
                start = a["ranges"][0][0]
                d = date.fromordinal(start)
                ranges = []
                if unit == "day":
                    append(ranges, start+count, start+count, limits)
                elif unit == "year":
                    append(ranges, year_start(d.year+count), year_start(d.year+count+1)-1, limits)
                else:
                    y, m = month_at(month_index(d)+count)
                    append(ranges, date(y, m, 1).toordinal(), date(y, m, month_length(y, m)).toordinal(), limits)
            else:
                ranges, clamped = image(a["ranges"], unit, count, limits)
            value = dict(temporal=dict(category="civilDateSet", ranges=[dict(start=date.fromordinal(start).isoformat(), end=date.fromordinal(end).isoformat()) for start, end in ranges]), originGranularity=a["origin"], history=MARKED if clamped else a["history"])
    metadata = dict(evaluation="exact-for-policy", clamping="applied" if clamped else "not-applied", effectivePolicy=policy)
    if binary:
        metadata["operandHistory"] = dict(left=a["history"], right=b["history"])
    result = dict(outcome="value", value=value, metadata=metadata)
    result_size(result, limits["maxResultBytes"])
    return result


def evaluate_temporal_text(text, resource_limits=_MISSING, capabilities=("relations", "calendar")):
    limits, available = configured(resource_limits, capabilities)
    if not isinstance(text, str):
        raise TypeError("requestText must be text")
    try:
        if not scalar(text):
            stop("invalid_operand", 1, None)
        if len(text) > limits["maxRequestBytes"] or len(text.encode("utf-8")) > limits["maxRequestBytes"] or text_depth(text, limits["maxRequestDepth"]):
            stop("resource_limit", 1, None)
        try:
            request = strict_json(text)
        except ValueError:
            stop("invalid_operand", 2, None)
        return evaluate(request, limits, available)
    except OperationFailure as error:
        return error.result


def evaluate_temporal(request, resource_limits=_MISSING, capabilities=("relations", "calendar")):
    limits, _ = configured(resource_limits, capabilities)
    try:
        return evaluate_temporal_text(structured_text(request, limits), resource_limits, capabilities)
    except OperationFailure as error:
        return error.result


evaluate_temporal_structured_json = evaluate_temporal


def main():
    args = sys.argv[1:]
    choice = args[1] if len(args) == 2 and args[0] == "--capability-set" else "all" if not args else None
    if choice not in ("all", "relations", "calendar"):
        raise ValueError("Use --capability-set all|relations|calendar")
    capabilities = ("relations", "calendar") if choice == "all" else (choice,)
    envelope = strict_json(sys.stdin.buffer.read().decode("utf-8"))
    if (not isinstance(envelope, dict) or not {"lane", "case_id", "fixture", "policy"} <= set(envelope)
            or envelope["lane"] != "aeonic-temporal-civil-date" or not identifier(envelope["case_id"])):
        raise ValueError("Malformed CTS envelope")
    fixture, policy = envelope["fixture"], envelope["policy"]
    if not isinstance(fixture, dict) or set(fixture) not in ({"request"}, {"requestText"}):
        raise ValueError("Invalid fixture binding")
    if not isinstance(policy, dict) or not set(policy) <= {"resourceLimits"}:
        raise ValueError("Invalid harness policy")
    supplied = policy.get("resourceLimits", _MISSING)
    configured(supplied, capabilities)
    result = (evaluate_temporal(fixture["request"], supplied, capabilities) if "request" in fixture
              else evaluate_temporal_text(fixture["requestText"], supplied, capabilities))
    ok = result["outcome"] == "value"
    print(json.dumps(dict(ok=ok, errors=[] if ok else [dict(code=result["reason"], path=None, span=None, phase=None)], warnings=[], result=result), ensure_ascii=True))


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        print("CTS harness failure: "+str(error), file=sys.stderr)
        sys.exit(1)
