"""Typed operation views for the revised target. No implicit construction."""
from aeonic import evaluate_comparison as _compare
from string_operations import evaluate_string as _string, LIMITS
from prose import established_prose


def _text_view(operand):
    if type(operand) is not dict or operand.get("category") != "prose":
        return operand
    value = operand.get("value")
    return {**operand, "category": "string", "value": value if established_prose(value) else None}


def evaluate_comparison(request, **options):
    initial = _compare(request, **options)
    if initial.get("reason") != "invalid_operand" or initial.get("context", {}).get("stage") != 4:
        return initial
    data = request["input"]
    view = {k: _text_view(v) for k, v in data.items()}
    return _compare({**request, "input": view}, **options)


def evaluate_string(request, **options):
    initial = _string(request, **options)
    if initial.get("stage") != "operand" or initial.get("reason") != "incompatible_operand":
        return initial
    operands = request["input"]["operands"]
    view = [_text_view(x) for x in operands]
    count = sum(x is not y for x, y in zip(view, operands))
    if not count:
        return initial
    # The admitted request uses one fewer ASCII byte per mapped descriptor.
    limits = dict(options.get("resource_limits", {}))
    for key in ("logicalRequestBytes", "textBytes"):
        limits[key] = min(2147483647, limits.get(key, LIMITS[key]) + count)
    return _string({**request, "input": {"operands": view}}, **{**options, "resource_limits": limits})
