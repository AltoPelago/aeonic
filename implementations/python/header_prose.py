"""Typed operation views for the revised target. No implicit construction."""
from aeonic import evaluate_comparison as _compare
from string_operations import evaluate_string as _string, LIMITS
from prose import established_prose


def _text_view(operand):
    if type(operand) is not dict or operand.get("category") != "prose":
        return operand
    return {**operand, "category": "string" if established_prose(operand.get("value")) else ""}


def evaluate_comparison(request, **options):
    result = _compare(request, **options)
    for side in ("left", "right"):
        context = result.get("context", {})
        if (result.get("reason") != "invalid_operand" or context.get("stage") != 4
                or context.get("path") != f"/input/{side}/category"):
            continue
        operand = request["input"][side]
        if operand.get("category") != "prose":
            return result
        mapped = {**operand, "category": "string"}
        data = {**request["input"], side: mapped}
        # Check the admitted operand in isolation before inspecting layout.
        probe = {**data, "right": {"category": "boolean", "value": False}} if side == "left" else data
        result = _compare({**request, "input": probe}, **options)
        if result.get("context", {}).get("stage", 5) <= 4:
            return result
        if not established_prose(mapped["value"]):
            return _compare({**request, "input": {**data, side: {**mapped, "value": None}}}, **options)
        request = {**request, "input": data}
        if side == "left":
            result = _compare(request, **options)
    return result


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
