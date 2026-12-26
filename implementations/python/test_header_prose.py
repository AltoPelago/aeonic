import json
import unittest
from header_prose import evaluate_comparison, evaluate_string
from list_operations import evaluate_list


class ProseOperations(unittest.TestCase):
    def test_text_view_does_not_mutate(self):
        left = dict(category="prose", value="first\n second")
        right = dict(category="string", value=left["value"])
        comparison = evaluate_comparison(dict(operation="compare", input=dict(left=left, right=right)))
        self.assertEqual(comparison["value"]["value"], "equal")
        request = dict(binding="aeonic.operations.string.v1", operation="concat",
                       input=dict(operands=[left, dict(category="string", value="\n")]))
        size = len(json.dumps(request, separators=(",", ":")).encode())
        result = evaluate_string(request, resource_limits=dict(logicalRequestBytes=size))
        self.assertEqual(result["value"], dict(category="string", value=left["value"] + "\n"))
        self.assertEqual(evaluate_string(request, resource_limits=dict(logicalRequestBytes=size - 1))["reason"],
                         "resource_limit")
        self.assertEqual(left["category"], "prose")

    def test_invalid_unselected_occurrence(self):
        items = [dict(category="string", value="a"), dict(category="prose", value=" a")]
        operands = [dict(category="list", elements=items), dict(category="finiteNumber", value="0")]
        request = dict(binding="aeonic.operations.list.v1", operation="at", input=dict(operands=operands))
        self.assertEqual(evaluate_list(request, target="header-prose")["reason"], "invalid_operand")

    def test_order_and_admission(self):
        left = dict(category="prose", value="a\na\n")
        right = dict(category="prose", value=" x")
        request = dict(operation="compare", input=dict(left=left, right=right))
        result = evaluate_comparison(request, resource_limits=dict(maxStringScalars=1))
        self.assertEqual(result["reason"], "resource_limit")
        request["input"]["left"] = dict(category="boolean", value=0)
        self.assertEqual(evaluate_comparison(request)["context"]["path"], "/input/left/value")

    def test_invalid_shape_at_exact_limit(self):
        for operand in [dict(category="prose"), dict(category="prose", value=" ")]:
            request = dict(binding="aeonic.operations.string.v1", operation="length", input=dict(operands=[operand]))
            size = len(json.dumps(request, separators=(",", ":")).encode())
            limits = dict(logicalRequestBytes=size, nodes=8 if "value" in operand else 7)
            self.assertEqual(evaluate_string(request, resource_limits=limits)["reason"], "invalid_operand")
            limits["logicalRequestBytes"] -= 1
            self.assertEqual(evaluate_string(request, resource_limits=limits)["reason"], "resource_limit")
