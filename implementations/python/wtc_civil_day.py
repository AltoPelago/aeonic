"""Portable WTC civil-day working binding. No resolver or host timezone."""
import json
import re
from dataclasses import dataclass
from types import MappingProxyType

from wtc_data import DAY, coordinate_text, named_zone, parse_claim

BINDING = "aeonic.operations.temporal.wtc-civil-day.v1"
PROFILE = "aeon.wtc.civil-day.v1"
CAPABILITY = "Aeonic.Operations.Temporal.WTC.CivilDayShift"
LIMITS = MappingProxyType(dict(rawInputBytes=65536, logicalRequestBytes=65536, depth=32,
                               nodes=8192, textBytes=65536, countDigits=7, calendarWork=1,
                               resultBytes=262144, rawOutputBytes=262144))
_MISSING = object()
_SPACE = re.compile(r"[ \r\n\t]*")


class _Exceeded(Exception):
    pass


def _decode(raw, limit):
    """Parse iteratively so malformed deep syntax still precedes logical depth."""
    if type(raw) is bytes:
        if len(raw) > limit:
            raise _Exceeded
        raw = raw.decode("utf-8")
    elif type(raw) is str:
        if len(raw) > limit or len(raw.encode("utf-8")) > limit:
            raise _Exceeded
    else:
        raise ValueError

    def prohibited(_):
        raise ValueError

    scanner = json.JSONDecoder(parse_int=lambda _: _MISSING, parse_float=lambda _: _MISSING,
                               parse_constant=prohibited)
    stack = []
    pos = 0

    def peek():
        nonlocal pos
        pos = _SPACE.match(raw, pos).end()
        return raw[pos:pos+1]

    def value():
        nonlocal pos
        token = peek()
        if token in ("[", "{"):
            result = [] if token == "[" else {}
            stack.append(result)
            pos += 1
        else:
            result, pos = scanner.raw_decode(raw, pos)
            if type(result) is str:
                result.encode("utf-8")
        return result

    root = value()
    while stack:
        parent = stack[-1]
        array = type(parent) is list
        token = peek()
        if token == ("]" if array else "}"):
            stack.pop()
            pos += 1
            continue
        if parent:
            if token != ",":
                raise ValueError
            pos += 1
        if array:
            parent.append(value())
        else:
            if peek() != '"':
                raise ValueError
            key = value()
            if key in parent or peek() != ":":
                raise ValueError
            pos += 1
            parent[key] = value()
    if peek():
        raise ValueError
    return root


def _admit(root, limits):
    remaining = limits["logicalRequestBytes"]
    text = limits["textBytes"]
    nodes = limits["nodes"]
    stack, active = [], set()

    def spend(n):
        nonlocal remaining
        remaining -= n
        if remaining < 0:
            raise _Exceeded

    def string(s):
        nonlocal text
        spend(2)
        for ch in s:
            size = len(ch.encode("utf-8"))
            text -= size
            if text < 0:
                raise _Exceeded
            if ch in '"\\\b\f\n\r\t':
                size = 2
            elif ord(ch) < 32:
                size = 6
            spend(size)

    def enter(v):
        nonlocal nodes
        nodes -= 1
        if nodes < 0:
            raise _Exceeded
        if type(v) is str:
            string(v)
        elif v is None or type(v) is bool:
            spend(5 if v is False else 4)
        elif type(v) is list or type(v) is dict:
            if len(stack) >= limits["depth"]:
                raise _Exceeded
            if id(v) in active:
                raise ValueError
            spend(2)
            active.add(id(v))
            items = enumerate(v) if type(v) is list else v.items()
            stack.append((v, enumerate(items)))
        else:
            raise ValueError

    enter(root)
    while stack:
        parent, items = stack[-1]
        row = next(items, None)
        if row is None:
            active.remove(id(parent))
            stack.pop()
            continue
        index, (key, child) = row
        if index:
            spend(1)
        if type(parent) is dict:
            if type(key) is not str:
                raise ValueError
            string(key)
            spend(1)
        enter(child)


def _settings(base, overrides):
    result = dict(base)
    if overrides is not _MISSING:
        if type(overrides) is not dict:
            raise TypeError("Expected resource limits")
        for key, n in overrides.items():
            if type(key) is not str or key not in base or type(n) is not int or not 0 <= n <= 2147483647:
                raise TypeError("Invalid resource limit")
            result[key] = n
    return MappingProxyType(result)


def _size(obj):
    return len(json.dumps(obj, ensure_ascii=False, separators=(",", ":")).encode("utf-8"))


def _evaluate(request, raw, limits, profile, available):
    claim, calendar = None, "0"

    def fail(reason, stage="input", location="claim"):
        result = dict(outcome="diagnostic", reason=reason, stage=stage, location=location,
                      work=dict(calendar=calendar))
        if claim and _size(dict(result, claim=claim)) <= 4096:
            result["claim"] = claim
        return result

    try:
        if raw:
            request = _decode(request, limits["rawInputBytes"])
        _admit(request, limits)
    except _Exceeded:
        return fail("resource_limit", "admission", "root")
    except ValueError:
        return fail("invalid_request", "admission", "root")

    if type(request) is not dict or request.keys() != {"binding", "operation", "input", "policy"}:
        return fail("invalid_request", "shape", "root")
    if request["binding"] != BINDING:
        return fail("unsupported_binding", "shape", "root")
    if request["operation"] != "shiftCivilDay":
        return fail("unsupported_operation", "shape", "root")
    if not available:
        return fail("unsupported_capability", "shape", "root")
    value = request["input"]
    if type(value) is not dict or value.keys() != {"claim"}:
        return fail("invalid_request", "shape", "root")

    policy = request["policy"]
    if type(policy) is not dict or policy.keys() - {"count", "profile"}:
        return fail("invalid_policy", "policy", "policy")
    selected = policy.get("profile", profile)
    if type(selected) is not str:
        return fail("invalid_policy", "policy", "policy")
    if selected != PROFILE:
        return fail("unsupported_profile", "policy", "policy")
    count = policy.get("count")
    if type(count) is not str or not re.fullmatch(r"0|-?[1-9][0-9]*", count):
        return fail("invalid_policy", "policy", "policy")
    digits = len(count) - count.startswith("-")
    if digits > limits["countDigits"]:
        return fail("resource_limit", "policy", "policy")

    source = value["claim"]
    if (type(source) is not dict or source.keys() != {"datatype", "text"}
            or source["datatype"] != "wtc" or type(source["text"]) is not str):
        return fail("invalid_operand")
    text = source["text"]
    parsed = parse_claim(text)
    # Reduced-clock recognition cannot supply seconds without minutes
    # or repair a clock-like substring inside the authored context.
    if (not parsed or (parsed["second"] and not parsed["minute"])
            or parsed["zone"] != text.partition("&")[2]):
        return fail("malformed_wtc")
    if parsed["second"] == "60":
        return fail("unsupported_second")
    if len(parsed["fraction"]) > 9:
        return fail("unsupported_fraction_precision")
    if len(parsed["date"]) != 10 or not parsed["second"]:
        return fail("incomplete_civil_fields")
    anchor, zone = parsed["anchor"], parsed["zone"]
    if anchor == "Z":
        return fail("unsupported_temporal_anchor")
    if not named_zone(zone):
        return fail("unsupported_temporal_context")
    claim = source.copy()
    if not limits["calendarWork"]:
        return fail("resource_limit", "calendar", "work")
    calendar = "1"
    target = digits <= 7 and coordinate_text(parsed["position"] + int(count) * DAY)
    if not target:
        return fail("target_year_out_of_range", "calendar", "target")
    disposition = ("preserved" if count == "0" else "absent" if not anchor else
                   "unknownPreserved" if anchor == "-00:00" else "knownOffsetOmitted")
    end = text.index("&") - (6 if disposition == "knownOffsetOmitted" else 0)
    derived = target[:10] + text[10:end] + "&" + zone
    result = dict(outcome="derived", operation="shiftCivilDay", count=count, claim=claim,
                  derivedClaim=dict(datatype="wtc", text=derived), offsetDisposition=disposition,
                  work=dict(calendar=calendar))
    if _size(result) > min(limits["resultBytes"], limits["rawOutputBytes"]):
        return fail("resource_limit", "output", "result")
    return result


@dataclass(frozen=True, init=False)
class CivilDayContext:
    profile: object
    available: bool
    limits: object

    def __init__(self, *, profile=_MISSING, capabilities=_MISSING, resource_limits=_MISSING):
        if profile is not _MISSING and (type(profile) is not str or profile != PROFILE):
            raise TypeError("Invalid profile")
        if capabilities is not _MISSING and (
                type(capabilities) is not list or len(capabilities) > 1 or
                any(type(c) is not str or c != CAPABILITY for c in capabilities)):
            raise TypeError("Invalid capabilities")
        object.__setattr__(self, "profile", profile)
        object.__setattr__(self, "available", capabilities is _MISSING or bool(capabilities))
        object.__setattr__(self, "limits", _settings(LIMITS, resource_limits))

    def shift_civil_day(self, request, overrides=_MISSING):
        return _evaluate(request, False, _settings(self.limits, overrides), self.profile, self.available)

    def shift_civil_day_text(self, text, overrides=_MISSING):
        return _evaluate(text, True, _settings(self.limits, overrides), self.profile, self.available)


_default = CivilDayContext()
shift_civil_day = _default.shift_civil_day
shift_civil_day_text = _default.shift_civil_day_text
