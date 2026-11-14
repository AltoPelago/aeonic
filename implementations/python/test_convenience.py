import json
import unittest

from convenience import (evaluate_arithmetic_and_materialize as finite,
                         evaluate_arithmetic_and_materialize_text as finite_text,
                         evaluate_rational_arithmetic_and_materialize as rational,
                         evaluate_rational_arithmetic_and_materialize_text as rational_text)


def request(operation, left, right, profile="aeonic.operations.arithmetic.rational.v1"):
    return dict(operation=operation, input=dict(left=dict(number=dict(category="finiteNumber", value=left)),
                right=dict(number=dict(category="finiteNumber", value=right)), context=dict(profile=profile)))


THIRD = request("divide", "1", "3")
OUTPUT = dict(family="decimal", quantize=dict(increment=dict(category="exactNumber", coefficient="1", exponent="-2"), rounding="half-even"))


class ConvenienceTests(unittest.TestCase):
    def test_finite_and_text_return_materialized_bundle(self):
        value = request("add", "0.1", "0.2", "aeonic.operations.arithmetic.exact.v1")
        before = json.dumps(value)
        result = finite(value, dict(family="decimal"))
        self.assertEqual(result["value"]["number"]["value"], "0.3")
        self.assertEqual([x["step"] for x in result["metadata"]["steps"]], ["calculation", "materialization"])
        self.assertEqual(finite_text(json.dumps(value), dict(family="decimal")), result)
        self.assertEqual(json.dumps(value), before)

    def test_explicit_quantization_and_metadata(self):
        result = rational(THIRD, OUTPUT)
        self.assertEqual(result["value"]["number"]["value"], "0.33")
        self.assertEqual(result["value"]["history"], "approximation-declared")
        self.assertEqual([x["metadata"]["evaluation"] for x in result["metadata"]["steps"]],
                         ["exact-for-operands", "rounded-for-operands", "exact-for-operands"])
        self.assertEqual(rational_text(json.dumps(THIRD), OUTPUT), result)

    def test_fail_closed_at_each_step(self):
        for result, step, reason in [
            (rational(request("divide", "1", "0"), dict(family="unknown")), "calculation", "division_by_zero"),
            (rational(THIRD, dict(family="decimal", quantize=None)), "quantization", "invalid_policy"),
            (rational(THIRD, dict(family="decimal")), "materialization", "unrepresentable_result")]:
            self.assertEqual((result["step"], result["reason"]), (step, reason))
            self.assertNotIn("value", result)
            self.assertNotIn("metadata", result)

    def test_output_is_required_and_profiles_do_not_fallback(self):
        for output in [None, [], {}]:
            with self.assertRaises(TypeError):
                rational(THIRD, output)
        self.assertEqual(finite(THIRD, dict(family="decimal"))["step"], "calculation")
        self.assertEqual(rational(THIRD, dict(family="decimal", profile="unknown"))["reason"], "unsupported_profile")

    def test_per_operation_resource_limits_and_unknown_output_fields(self):
        value = request("add", "1", "1", "aeonic.operations.arithmetic.exact.v1")
        result = finite(value, dict(family="decimal"), dict(maxNumericCharacters=1))
        self.assertEqual((result["step"], result["reason"]), ("materialization", "resource_limit"))
        self.assertEqual(finite(value, OUTPUT)["reason"], "invalid_policy")
        self.assertEqual(finite(value, dict(family="decimal", extra=1))["context"]["path"], "/input/policy/extra")

    def test_text_duplicate_keys_stay_in_calculation(self):
        result = rational_text('{"operation":"add","operation":"divide","input":{}}', dict(family="decimal"))
        self.assertEqual((result["step"], result["context"]["stage"]), ("calculation", 2))

    def test_zero_history_and_explicit_zero_sign(self):
        value = request("subtract", "1", "1")
        value["input"]["left"]["history"] = "approximation-declared"
        result = rational(value, dict(OUTPUT, zeroSign="negative"))
        self.assertEqual(result["value"]["number"]["value"], "-0.0")
        self.assertEqual(result["value"]["history"], "approximation-declared")


if __name__ == "__main__":
    unittest.main()
