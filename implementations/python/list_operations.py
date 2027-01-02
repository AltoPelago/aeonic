"""ListOperations v1 snapshot 0.1. No document or reference resolution."""

from types import MappingProxyType
from dataclasses import dataclass
import json
import sys
from rational_json import strict_json
from list_values import inspect_value, bad
from string_operations import (
    _admit,
    _settings,
    _operand as numeric_operand,
    _Exceeded,
    _Operand,
    _MISSING,
)

BINDING = "aeonic.operations.list.v1"
PROFILE = "aeon.list.v1"
CAPABILITY = "ListOperations"
LIMITS = MappingProxyType(
    dict(
        rawInputBytes=65536,
        logicalRequestBytes=65536,
        depth=32,
        nodes=8192,
        textBytes=65536,
        numericBytes=4096,
        inputElements=1024,
        outputElements=1024,
        concatOperands=256,
        listWork=65536,
        resultBytes=262144,
    )
)
_ARITY = {
    "concat": (2, float("inf")),
    "length": (1, 1),
    "at": (2, 2),
    "slice": (2, 3),
    "reverse": (1, 1),
}


def _operand(x, index, budget, revised=False):
    if type(x) is not dict:
        bad()
    if "category" not in x:
        if type(x.get("number")) is not dict:
            bad()
        if x["number"].get("category") in ("exactNumber", "exactRational"):
            return numeric_operand(x, index, budget)
        if (
            x["number"].get("category") != "finiteNumber"
            or x.keys() - {"number", "history"}
            or x.get("history", "none-declared")
            not in ("none-declared", "approximation-declared")
        ):
            bad()
        x = x["number"]
    duplicate, _ = inspect_value(x, revised)
    if x["category"] == "finiteNumber":
        budget["numericBytes"] -= len(x["value"])
        if budget["numericBytes"] < 0:
            raise _Exceeded
    if duplicate:
        raise _Operand("duplicate_identity")
    if not index:
        if x["category"] != "list":
            raise _Operand("incompatible_operand")
        budget["inputElements"] -= len(x["elements"])
        if budget["inputElements"] < 0:
            raise _Exceeded
        return x["elements"]
    if x["category"] != "finiteNumber":
        raise _Operand("incompatible_operand")
    digits = x["value"].replace("_", "")
    return numeric_operand(
        dict(category="finiteNumber", value=digits), True, {"numericBytes": len(digits)}
    )


def _copy(value):
    # A shared mutable subtree must behave as separate logical occurrences.
    root = {}
    stack = [(value, root)]
    while stack:
        src, dest = stack.pop()
        for k, v in (src.items() if type(src) is dict else enumerate(src)):
            if type(v) in (dict, list):
                dest[k] = {} if type(v) is dict else [None] * len(v)
                stack.append((v, dest[k]))
            else:
                dest[k] = v
    return root


def _run(r, raw, profile, available, limit, revised):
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
        or p.keys() - {"referencePolicy", "profile"}
        or type(p.get("profile", profile)) is not str
    ):
        return fail("policy", "invalid_policy")
    if p.get("profile", profile) != PROFILE:
        return fail("policy", "unsupported_profile")

    if p.get("referencePolicy", "preservePath") != "preservePath":
        return fail("policy", "invalid_policy")
    if op == "concat" and len(args) > limit["concatOperands"]:
        return fail("operand")
    budget = dict(limit)
    try:
        values = [
            _operand(x, i > 0 and op in ("at", "slice"), budget, revised)
            for i, x in enumerate(args)
        ]
    except _Exceeded:
        return fail("operand")
    except _Operand as error:
        return fail("operand", str(error))
    items = values[0]
    n = len(items)
    count = 0
    if op == "slice":
        start, end, _ = (
            slice(*values[1:]).indices(n)
            if len(values) == 3
            else slice(values[1], None).indices(n)
        )
        count = max(0, end - start)
    elif op in ("reverse", "concat"):
        count = limit["inputElements"] - budget["inputElements"]
    if count + 1 > limit["listWork"]:
        return fail("work")
    work = str(count + 1)
    if op == "length":
        value = dict(category="finiteNumber", value=str(n))
    elif op == "at":
        if not -n <= values[1] < n:
            return fail("bounds", "index_out_of_range")
        value = items[values[1]]
    else:
        if op == "slice":
            elements = items[start:end]
        elif op == "concat":
            elements = [item for row in values for item in row]
        else:
            elements = items[::-1]
        value = dict(category="list", elements=elements)
    duplicate, refs = inspect_value(value, revised)
    if duplicate:
        return fail("identity", "duplicate_identity")
    if value["category"] == "list" and len(value["elements"]) > limit["outputElements"]:
        return fail("output")
    result = dict(
        outcome="value",
        operation=op,
        value=value,
        metadata=dict(referencesPresent=refs),
        work=work,
    )
    # Reuse the iterative compact-byte meter. Input-only caps do not apply here.
    cap = limit["resultBytes"]
    try:
        _admit(
            result, dict(logicalRequestBytes=cap, depth=cap, nodes=cap, textBytes=cap)
        )
    except _Exceeded:
        return fail("output")
    return _copy(result)


@dataclass(frozen=True, init=False)
class ListContext:
    profile: str
    available: bool
    limits: MappingProxyType
    revised: bool

    def __init__(
        self, *, profile=PROFILE, capabilities=(CAPABILITY,), resource_limits=_MISSING, target=None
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
            raise TypeError("Invalid list context")
        if target not in (None, "header-prose"):
            raise TypeError("Unknown target")
        object.__setattr__(self, "revised", target == "header-prose")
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
            self.revised,
        )

    def evaluate_text(self, text, *, resource_limits=_MISSING):
        return _run(
            text,
            True,
            self.profile,
            self.available,
            _settings(self.limits, resource_limits),
            self.revised,
        )


def evaluate_list(request, **options):
    return ListContext(**options).evaluate(request)


def evaluate_list_text(text, **options):
    return ListContext(**options).evaluate_text(text)


def list_operation(operation, operands, policy=_MISSING, **options):
    req = dict(binding=BINDING, operation=operation, input=dict(operands=operands))
    if policy is not _MISSING:
        req["policy"] = policy
    return evaluate_list(req, **options)


def _main():
    from decimal import Decimal
    from aeonic import RawNumber

    env = strict_json(sys.stdin.buffer.read().decode("utf-8"))
    f = env["fixture"]
    context = f.get("context", {})
    limits = env["policy"]["resourceLimits"]
    if (
        env["lane"] != "aeonic-list"
        or type(env["case_id"]) is not str
        or not env["case_id"]
        or ("request" in f) == ("requestText" in f)
        or ("requestText" in f and type(f["requestText"]) is not str)
        or type(context) is not dict
        or context.keys() - {"profile", "capabilities"}
        or type(limits) is not dict
        or limits.keys() != LIMITS.keys()
    ):
        raise ValueError("Invalid list fixture")
    for k, v in limits.items():
        if type(v) is not RawNumber:
            raise ValueError("Expected integer")
        n = Decimal(v.spelling)
        if not 0 <= n <= 2147483647 or n != int(n):
            raise ValueError("Invalid limit")
        limits[k] = int(n)
    ctx = ListContext(**context, resource_limits=limits)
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
