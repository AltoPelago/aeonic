"""Scalar string operations, snapshot 0.1. Keeps the comparison and arithmetic bindings independent."""

from types import MappingProxyType
from dataclasses import dataclass
import json
import math
import re
import sys
from rational_json import strict_json

BINDING = "aeonic.operations.string.v1"
PROFILE = "aeon.string.scalar.v1"
CAPABILITY = "StringOperations"
LIMITS = MappingProxyType(
    dict(
        rawInputBytes=65536,
        logicalRequestBytes=65536,
        depth=32,
        nodes=8192,
        textBytes=65536,
        numericBytes=4096,
        inputScalars=32768,
        outputScalars=32768,
        concatOperands=256,
        stringWork=65536,
        resultBytes=262144,
    )
)
_MISSING = object()


class _Exceeded(Exception):
    pass


class _Operand(Exception):
    pass


# Iterative civil-day traversal with aggregate byte checks deferred until the end.
def _admit(root, limits):
    remaining = limits["logicalRequestBytes"]
    text = limits["textBytes"]
    nodes = limits["nodes"]
    stack, active = [], set()

    def spend(n):
        nonlocal remaining
        remaining -= n

    sizes = {}

    def string(s):
        nonlocal text
        cached = sizes.get(id(s))
        if cached:
            text -= cached[0]
            spend(cached[1])
            return
        start_text, start_bytes = text, remaining
        spend(2)
        for ch in s:
            size = len(ch.encode("utf-8"))
            text -= size

            if ch in '"\\\b\f\n\r\t':
                size = 2
            elif ord(ch) < 32:
                size = 6
            spend(size)
        sizes[id(s)] = (start_text - text, start_bytes - remaining)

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

    if remaining < 0 or text < 0:
        raise _Exceeded


def _settings(base, overrides):
    result = dict(base)
    if overrides is not _MISSING:
        if type(overrides) is not dict:
            raise TypeError("Expected resource limits")
        for key, n in overrides.items():
            if (
                type(key) is not str
                or key not in base
                or type(n) is not int
                or not 0 <= n <= 2147483647
            ):
                raise TypeError("Invalid resource limit")
            result[key] = n
    return MappingProxyType(result)


def _size(obj):
    return len(
        json.dumps(obj, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    )


_SPACE = "".join(
    map(
        chr,
        [
            *range(9, 14),
            32,
            133,
            160,
            5760,
            *range(8192, 8203),
            8232,
            8233,
            8239,
            8287,
            12288,
        ],
    )
)
_ARITY = {
    "concat": (2, math.inf),
    "length": (1, 1),
    "charAt": (2, 2),
    "slice": (2, 3),
    "trim": (1, 1),
    "contains": (2, 2),
}
_DECIMAL = re.compile(
    r"([+-]?)((?:0|[1-9][0-9]*)(?:\.[0-9]+)?|\.[0-9]+)(?:[eE]([+-]?[0-9]+))?"
)


def _position(sign, mantissa, exp):
    # Saturate only beyond possible input sizes, never before checking integrality.
    mag = exp.lstrip("+-").lstrip("0")
    exponent = (10**11 if len(mag) > 10 else int(mag or "0")) * (
        -1 if exp.startswith("-") else 1
    )
    whole, _, fraction = mantissa.partition(".")
    digits = (whole + fraction).lstrip("0")
    if not digits:
        return 0
    significant = digits.rstrip("0")
    power = exponent - len(fraction) + len(digits) - len(significant)
    if power < 0:
        raise _Operand("invalid_index")
    n = 10**11 if len(significant) + power > 10 else int(significant) * 10**power
    return -n if sign == "-" else n


def _integer(digits):
    # Parse bounded chunks, independent of Python's int-string digit limit.
    n = 0
    for i in range(0, len(digits), 9):
        block = digits[i : i + 9]
        n = n * 10 ** len(block) + int(block)
    return n


def _operand(x, index, budget):
    def bad():
        raise _Operand("invalid_operand")

    if type(x) is not dict:
        bad()
    if "category" in x:
        k = x["category"]
        if type(k) is not str or not k:
            bad()
        if k == "string":
            if x.keys() != {"category", "value"} or type(x["value"]) is not str:
                bad()
            if index:
                raise _Operand("incompatible_operand")
            budget["inputScalars"] -= len(x["value"])
            if budget["inputScalars"] < 0:
                raise _Exceeded
            return x["value"]
        if k == "boolean" and (
            x.keys() != {"category", "value"} or type(x["value"]) is not bool
        ):
            bad()
        if k in ("exactNumber", "exactRational"):
            bad()
        if k != "finiteNumber":
            raise _Operand("incompatible_operand")
    else:
        if type(x.get("number")) is not dict:
            bad()
        if not (
            (
                x.keys() == {"number", "history"}
                and x["history"] in ("none-declared", "approximation-declared")
            )
            or (
                x.keys() == {"number"} and x["number"].get("category") == "finiteNumber"
            )
        ):
            bad()
        x = x["number"]
    parts = None
    if x.get("category") == "finiteNumber":
        if x.keys() != {"category", "value"} or type(x["value"]) is not str:
            bad()
        match = _DECIMAL.fullmatch(x["value"])
        if not match:
            bad()
        budget["numericBytes"] -= len(x["value"])
        parts = match.groups("0")
    else:
        rational = x.get("category") == "exactRational"
        keys = {"category", "coefficient", "exponent"}
        if rational:
            keys.add("denominator")
        if (not rational and x.get("category") != "exactNumber") or x.keys() != keys:
            bad()
        c, e, d = x["coefficient"], x["exponent"], x.get("denominator", "")
        if type(c) is not str or type(e) is not str or type(d) is not str:
            bad()
        if not re.fullmatch("0|-?[1-9][0-9]*", e):
            bad()
        if not (
            (c == "0" and not rational and e == "0")
            or re.fullmatch("-?[1-9](?:[0-9]*[1-9])?", c)
        ):
            bad()
        if rational and not re.fullmatch("[379]|[1-9][0-9]*[1379]", d):
            bad()
        budget["numericBytes"] -= len(c) + len(e) + len(d)
        if budget["numericBytes"] < 0:
            raise _Exceeded
        if rational:
            if math.gcd(_integer(c.lstrip("-")), _integer(d)) != 1:
                bad()
        else:
            parts = (c[0], c.lstrip("-"), e)
    if budget["numericBytes"] < 0:
        raise _Exceeded
    if not index:
        raise _Operand("incompatible_operand")
    if parts is None:
        raise _Operand("invalid_index")
    return _position(*parts)


def _run(r, raw, profile, available, limit):
    work = "0"

    def fail(stage, reason="resource_limit"):
        return dict(outcome="diagnostic", stage=stage, reason=reason, work=work)

    try:
        if raw:
            if type(r) is not str and type(r) is not bytes:
                raise ValueError
            if len(r) > limit["rawInputBytes"]:
                raise _Exceeded
            if type(r) is bytes:
                r = r.decode("utf-8")
            elif len(r.encode()) > limit["rawInputBytes"]:
                raise _Exceeded
            r = strict_json(r)
        _admit(r, limit)
    except _Exceeded:
        return fail("admission")
    except ValueError:
        return fail("admission", "invalid_request")
    keys = {"binding", "operation", "input"}
    if type(r) is not dict or r.keys() not in (keys, keys | {"policy"}):
        return fail("shape", "invalid_request")
    op, data = r["operation"], r["input"]
    if r["binding"] != BINDING:
        return fail("shape", "unsupported_binding")
    if type(op) is not str or op not in _ARITY:
        return fail("shape", "unsupported_operation")
    if not available:
        return fail("shape", "unsupported_capability")
    if type(data) is not dict or data.keys() != {"operands"}:
        return fail("shape", "invalid_request")
    args = data["operands"]
    lo, hi = _ARITY[op]
    if type(args) is not list or not lo <= len(args) <= hi:
        return fail("shape", "invalid_request")
    p = r.get("policy", {})
    if (
        type(p) is not dict
        or p.keys() - ({"mode", "profile"} if op == "trim" else {"profile"})
        or type(p.get("profile", profile)) is not str
    ):
        return fail("policy", "invalid_policy")
    if p.get("profile", profile) != PROFILE:
        return fail("policy", "unsupported_profile")
    mode = p.get("mode", "both")
    if mode not in ("start", "end", "both"):
        return fail("policy", "invalid_policy")
    if op == "concat" and len(args) > limit["concatOperands"]:
        return fail("operand")
    budget = dict(limit)
    try:
        values = [
            _operand(a, i > 0 and op in ("charAt", "slice"), budget)
            for i, a in enumerate(args)
        ]
    except _Exceeded:
        return fail("operand")
    except _Operand as e:
        return fail("operand", str(e))
    total = limit["inputScalars"] - budget["inputScalars"]
    if total + 1 > limit["stringWork"]:
        return fail("work")
    work = str(total + 1)
    s = values[0]
    category = "string"
    if op == "length":
        category = "finiteNumber"
        value = str(total)
    elif op == "contains":
        category = "boolean"
        value = values[1] in s
    elif op == "slice":
        value = s[values[1] : values[2] if len(values) == 3 else None]
    elif op == "charAt":
        if not -len(s) <= values[1] < len(s):
            return fail("bounds", "index_out_of_range")
        value = s[values[1]]
    elif op == "concat":
        if total > limit["outputScalars"]:
            return fail("output")
        value = "".join(values)
    else:
        value = {"start": s.lstrip, "end": s.rstrip, "both": s.strip}[mode](_SPACE)
    if category == "string" and len(value) > limit["outputScalars"]:
        return fail("output")
    result = dict(
        outcome="value",
        operation=op,
        value=dict(category=category, value=value),
        work=work,
    )
    return fail("output") if _size(result) > limit["resultBytes"] else result


@dataclass(frozen=True, init=False)
class StringContext:
    profile: str
    available: bool
    limits: MappingProxyType

    def __init__(
        self, *, profile=PROFILE, capabilities=(CAPABILITY,), resource_limits=_MISSING
    ):
        if (
            type(profile) is not str
            or (type(capabilities) is not list and type(capabilities) is not tuple)
            or len(capabilities) > 1
            or (
                capabilities
                and (type(capabilities[0]) is not str or capabilities[0] != CAPABILITY)
            )
        ):
            raise TypeError("Invalid string context")
        object.__setattr__(self, "profile", profile)
        object.__setattr__(self, "available", bool(capabilities))
        object.__setattr__(self, "limits", _settings(LIMITS, resource_limits))

    def evaluate(self, request, *, resource_limits=_MISSING):
        return _run(
            request,
            False,
            self.profile,
            self.available,
            _settings(self.limits, resource_limits),
        )

    def evaluate_text(self, text, *, resource_limits=_MISSING):
        return _run(
            text,
            True,
            self.profile,
            self.available,
            _settings(self.limits, resource_limits),
        )


def evaluate_string(request, **options):
    return StringContext(**options).evaluate(request)


def evaluate_string_text(text, **options):
    return StringContext(**options).evaluate_text(text)


def string_operation(operation, operands, policy=_MISSING, **options):
    req = dict(binding=BINDING, operation=operation, input=dict(operands=operands))
    if policy is not _MISSING:
        req["policy"] = policy
    return evaluate_string(req, **options)


def _main():
    from decimal import Decimal
    from aeonic import RawNumber

    env = strict_json(sys.stdin.buffer.read().decode("utf-8"))
    f = env["fixture"]
    context = f.get("context", {})
    limits = env["policy"]["resourceLimits"]
    if (
        env["lane"] != "aeonic-string"
        or type(env["case_id"]) is not str
        or not env["case_id"]
        or ("request" in f) == ("requestText" in f)
        or ("requestText" in f and type(f["requestText"]) is not str)
        or type(context) is not dict
        or context.keys() - {"profile", "capabilities"}
        or type(limits) is not dict
        or limits.keys() != LIMITS.keys()
    ):
        raise ValueError("Invalid string fixture")
    for k, v in limits.items():
        if type(v) is not RawNumber:
            raise ValueError("Expected integer")
        n = Decimal(v.spelling)
        if not 0 <= n <= 2147483647 or n != int(n):
            raise ValueError("Invalid limit")
        limits[k] = int(n)
    ctx = StringContext(**context, resource_limits=limits)
    result = (
        ctx.evaluate(f["request"])
        if "request" in f
        else ctx.evaluate_text(f["requestText"])
    )
    ok = result["outcome"] == "value"
    print(
        json.dumps(
            dict(
                ok=ok,
                errors=(
                    []
                    if ok
                    else [dict(code=result["reason"], path=None, span=None, phase=None)]
                ),
                warnings=[],
                result=result,
            )
        )
    )


if __name__ == "__main__":
    _main()
