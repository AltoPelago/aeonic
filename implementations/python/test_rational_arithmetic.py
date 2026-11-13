from decimal import getcontext, localcontext
import json
from pathlib import Path
import subprocess
import sys
import unittest

from arithmetic import evaluate_arithmetic
from rational_arithmetic import (RATIONAL_ARITHMETIC_PROFILE as PROFILE,
                                evaluate_rational_arithmetic as evaluate,
                                evaluate_rational_arithmetic_text as evaluate_text)


def authored(value, history=None):
    out = dict(number=dict(category="finiteNumber", value=value))
    if history is not None:
        out["history"] = history
    return out


def exact(c, e="0", d=None, history="none-declared"):
    out = dict(category="exactNumber" if d is None else "exactRational", coefficient=c, exponent=e)
    if d is not None:
        out["denominator"] = d
    return dict(number=out, history=history)


def request(operation, left, right=None, policy=None):
    data = dict(value=left) if operation in ("quantize", "materialize") else dict(left=left, right=right)
    data["context"] = dict(profile=PROFILE)
    if policy is not None:
        data["policy"] = policy
    return dict(operation=operation, input=data)


def grid(c, e="0", mode="half-even"):
    return dict(increment=exact(c, e)["number"], rounding=mode)


class RationalArithmeticTests(unittest.TestCase):
    def test_default_stays_finite_and_new_profile_is_explicit(self):
        value = request("divide", authored("1"), authored("3"))
        del value["input"]["context"]
        self.assertEqual(evaluate(value)["reason"], "unsupported_profile")
        self.assertEqual(evaluate_arithmetic(value)["reason"], "unsupported_operation")
        self.assertEqual(evaluate_arithmetic(dict(operation="add", input=dict(left=authored("1"), right=authored("2"))))["value"], exact("3"))
        old = evaluate_arithmetic(dict(operation="materialize", input=dict(value=exact("125", "-3"), policy=dict(family="exponent"))))
        self.assertEqual(old["value"]["number"]["value"], "125e-3")
        new = evaluate(request("materialize", exact("125", "-3"), policy=dict(family="exponent")))
        self.assertEqual(new["value"]["number"]["value"], "1.25e-1")

    def test_independent_integer_calculation_chains_without_decimal_context(self):
        with localcontext() as context:
            context.prec = 2
            third = evaluate(request("divide", authored("1"), authored("3")))["value"]
            self.assertEqual(third, exact("1", d="3"))
            self.assertEqual(evaluate(request("multiply", third, authored("3")))["value"], exact("1"))
            self.assertEqual(evaluate(request("add", third, exact("5", "-1", "3")))["value"], exact("5", "-1"))
            self.assertEqual(evaluate(request("divide", authored("1"), third))["value"], exact("3"))
            self.assertEqual(context.prec, 2)

    def test_signed_rounding_and_non_decimal_grid_parity(self):
        results = {"half-even": "-12", "half-away-from-zero": "-13", "half-toward-zero": "-12",
                   "toward-zero": "-12", "away-from-zero": "-13", "floor": "-13", "ceiling": "-12"}
        for mode, c in results.items():
            with self.subTest(mode=mode):
                value = evaluate(request("quantize", authored("-1.25"), policy=grid("1", "-1", mode)))
                self.assertEqual(value["value"]["number"], exact(c, "-1")["number"])
        for text, c in [("0.125", "1"), ("0.175", "2")]:
            self.assertEqual(evaluate(request("quantize", authored(text), policy=grid("5", "-2")))["value"]["number"],
                             exact(c, "-1")["number"])

    def test_current_rounding_and_prior_history_are_distinct(self):
        third = exact("1", d="3")
        r = evaluate(request("quantize", third, policy=grid("1", "-2")))
        self.assertEqual(r["value"], exact("33", "-2", history="approximation-declared"))
        self.assertEqual(r["metadata"]["evaluation"], "rounded-for-operands")
        later = evaluate(request("multiply", r["value"], authored("3")))
        self.assertEqual(later["value"], exact("99", "-2", history="approximation-declared"))
        self.assertEqual(later["metadata"]["evaluation"], "exact-for-operands")
        again = evaluate(request("quantize", later["value"], policy=grid("1", "-2")))
        self.assertEqual(again["value"], later["value"])
        self.assertEqual(again["metadata"]["evaluation"], "exact-for-operands")

    def test_portable_shortcuts_keep_large_exponents_compact(self):
        limits = dict(maxWorkspaceDigits=2)
        million = exact("1", "1000000")
        self.assertEqual(evaluate(request("quantize", million, policy=grid("1", "-1")), limits)["value"], million)
        self.assertEqual(evaluate(request("quantize", authored("1"), policy=grid("1", "1000000")), limits)["value"],
                         exact("0", history="approximation-declared"))
        self.assertEqual(evaluate(request("multiply", exact("1", d="999"), authored("999")), limits)["value"], exact("1"))
        self.assertEqual(evaluate(request("multiply", exact("1", d="999"), authored("999")), dict(maxWorkspaceDigits=1))["reason"],
                         "resource_limit")
        self.assertEqual(evaluate(request("quantize", authored("1"), policy=grid("3")), dict(maxDenominatorDigits=0))["value"],
                         exact("0", history="approximation-declared"))

    def test_authored_admission_and_derived_canonicality(self):
        self.assertEqual(evaluate(request("add", authored("1.0"), authored("0")), dict(maxCoefficientDigits=1))["value"], exact("1"))
        r = evaluate(request("add", authored("0e100"), authored("0")), dict(maxExponentMagnitude=2))
        self.assertEqual(r["context"], dict(stage=4, path="/input/left/number/value"))
        self.assertEqual(r["reason"], "resource_limit")
        for bad in [exact("2", "0", "6"), exact("10", "-1", "3"), exact("1", "0", "2")]:
            self.assertEqual(evaluate(request("add", bad, authored("0")))["reason"], "invalid_operand")

    def test_large_coefficients_do_not_change_global_integer_limits(self):
        before = sys.get_int_max_str_digits() if hasattr(sys, "get_int_max_str_digits") else None
        c = "1"*5000
        r = evaluate(request("add", exact(c), authored("0")),
                     dict(maxNumericCharacters=6000, maxCoefficientDigits=5000, maxOutputCharacters=0))
        self.assertEqual(r["value"], exact(c))
        after = sys.get_int_max_str_digits() if hasattr(sys, "get_int_max_str_digits") else None
        self.assertEqual(after, before)

    def test_materialization_errors_never_yield_values(self):
        r = evaluate(request("materialize", exact("1", d="3"), policy=dict(family="decimal")), dict(maxOutputCharacters=0))
        self.assertEqual(r["reason"], "unrepresentable_result")
        self.assertNotIn("value", r)
        zero = evaluate(request("materialize", exact("0"), policy=dict(family="decimal", zeroSign="negative")))
        self.assertEqual(zero["value"]["number"]["value"], "-0.0")

    def test_strict_json_native_cycles_and_shared_graph_byte_guard(self):
        self.assertEqual(evaluate_text('{"operation":"add","operation":"divide","input":{}}')["context"]["stage"], 2)
        cycle = {}; cycle["self"] = cycle
        self.assertEqual(evaluate(cycle)["reason"], "invalid_operand")
        graph = {"value": "x"}
        for unused in range(20):
            graph = dict(a=graph, b=graph)
        self.assertEqual(evaluate(graph, dict(maxRequestBytes=128))["reason"], "resource_limit")
        self.assertEqual(evaluate(cycle, dict(maxRequestDepth=0))["reason"], "resource_limit")
        for unsupported in [(graph,), {"opaque": (graph,)}, {"opaque": object()}]:
            with self.assertRaises(TypeError):
                evaluate(unsupported)

    def test_trusted_limits_and_stdio_fail_as_harness_errors(self):
        req = request("add", authored("1"), authored("2"))
        for limits in [None, [], dict(maxDenominatorDigits=True), dict(maxDenominatorDigits=-1)]:
            with self.assertRaises(TypeError):
                evaluate(req, limits)
        adapter = Path(__file__).with_name("rational_arithmetic.py")
        fixture = json.dumps(dict(request=req))
        for literal in ["null", '{"maxDenominatorDigits":true}', '{"maxDenominatorDigits":1.0000000000000001}']:
            text = '{"lane":"aeonic-rational-arithmetic","case_id":"bad","fixture":' + fixture + ',"policy":{"resourceLimits":' + literal + '}}'
            child = subprocess.run([sys.executable, str(adapter)], input=text, text=True, capture_output=True, timeout=10)
            self.assertNotEqual(child.returncode, 0)
            self.assertEqual(child.stdout, "")

    def test_stdio_preserves_signed_zero_and_other_numeric_token_bytes(self):
        adapter = Path(__file__).with_name("rational_arithmetic.py")
        def run(logical, limit, text=False):
            fixture = json.dumps(dict(requestText=logical)) if text else '{"request":' + logical + '}'
            envelope = ('{"lane":"aeonic-rational-arithmetic","case_id":"tokens","fixture":' + fixture
                        + ',"policy":{"resourceLimits":{"maxRequestBytes":' + str(limit) + '}}}')
            child = subprocess.run([sys.executable, str(adapter)], input=envelope, text=True,
                                   capture_output=True, timeout=10)
            self.assertEqual(child.returncode, 0, child.stderr)
            return json.loads(child.stdout)["result"]
        template = json.dumps(request("add", dict(number=dict(category="container", value="TOKEN")), authored("0")),
                              separators=(",", ":"))
        tokens = ["-0", "0", "-0.0", "-0e0", "1e400", "1e-400", "1.0000000000000001",
                  "[" + ",".join(["-0"]*100) + "]", "[" + ",".join(["-0"]*200) + "]"]
        for token in tokens:
            logical = template.replace('"TOKEN"', token)
            size = len(logical.encode("utf-8"))
            if token == "-0":
                self.assertEqual(size, 207)
            for text in (False, True):
                with self.subTest(token=token[:24], text=text):
                    self.assertEqual(run(logical, size-1, text),
                                     dict(outcome="diagnostic", reason="resource_limit", context=dict(stage=1, path=None)))
                    self.assertEqual(run(logical, size, text)["reason"], "unsupported_domain")
        # Iterative envelope admission must still reach logical depth rejection,
        # even beyond the host JSON decoder's recursive container limit.
        deep = template.replace('"TOKEN"', "["*1500 + "-0" + "]"*1500)
        self.assertEqual(run(deep, 16384),
                         dict(outcome="diagnostic", reason="resource_limit", context=dict(stage=1, path=None)))


if __name__ == "__main__":
    unittest.main()
