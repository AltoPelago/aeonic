import json
import unittest
from string_operations import (
    BINDING,
    StringContext,
    evaluate_string,
    evaluate_string_text,
    string_operation as run,
)


def s(value):
    return dict(category="string", value=value)


def n(value):
    return dict(category="finiteNumber", value=value)


req = dict(binding=BINDING, operation="length", input=dict(operands=[s("😀e\u0301")]))


class Strings(unittest.TestCase):
    def test_scalars(self):
        self.assertEqual(evaluate_string(req)["value"], n("3"))
        self.assertEqual(
            run("charAt", [s("😀e\u0301"), n("-1.00")])["value"], s("\u0301")
        )
        self.assertEqual(
            run("slice", [s("A😀B"), n("10e-1"), n("-1")])["value"], s("😀")
        )
        self.assertEqual(run("concat", [s("e"), s("\u0301")])["value"], s("e\u0301"))
        self.assertFalse(run("contains", [s("e\u0301"), s("é")])["value"]["value"])
        self.assertTrue(run("contains", [s(""), s("")])["value"]["value"])
        self.assertEqual(run("trim", [s("\x85\ufeff \u3000")])["value"], s("\ufeff"))
        self.assertEqual(run("trim", [s(" a ")], dict(mode="end"))["value"], s(" a"))

    def test_positions(self):
        huge = "9" * 4500

        def at(index):
            return run(
                "charAt", [s("AB"), index], resource_limits=dict(numericBytes=5000)
            )

        self.assertEqual(at(n("1e" + huge))["reason"], "index_out_of_range")
        self.assertEqual(at(n("1e-" + huge))["reason"], "invalid_index")
        num = dict(category="exactNumber", coefficient="-1", exponent="0")
        bundle = dict(number=num, history="approximation-declared")
        self.assertEqual(at(bundle)["value"], s("B"))
        num.update(category="exactRational", denominator=huge)
        self.assertEqual(at(bundle)["reason"], "invalid_index")
        num["coefficient"] = "3"
        self.assertEqual(at(bundle)["reason"], "invalid_operand")
        self.assertEqual(
            run("concat", [s("A"), n("1")])["reason"], "incompatible_operand"
        )

    def test_guards(self):
        self.assertEqual(evaluate_string_text(json.dumps(req)), evaluate_string(req))
        for t in ['{"a":false,"a":true}', r'"\ud800"', "[" * 80 + "]" * 80]:
            self.assertEqual(evaluate_string_text(t)["stage"], "admission")
        shared = s("😀")
        self.assertEqual(
            run("concat", [shared, shared], resource_limits=dict(inputScalars=1))[
                "stage"
            ],
            "operand",
        )
        self.assertEqual(
            run("charAt", [shared, n("5")], resource_limits=dict(stringWork=1))["work"],
            "0",
        )
        self.assertEqual(
            run("length", [shared], resource_limits=dict(resultBytes=0))["work"], "2"
        )
        ctx = StringContext(resource_limits=dict(stringWork=0))
        self.assertEqual(ctx.evaluate(req)["stage"], "work")
        self.assertEqual(
            ctx.evaluate(req, resource_limits=dict(stringWork=4))["outcome"], "value"
        )
        self.assertEqual(
            evaluate_string(req, capabilities=[])["reason"], "unsupported_capability"
        )
        for invalid in [None, dict(depth=True), dict(nodes=-1)]:
            with self.assertRaises(TypeError):
                StringContext(resource_limits=invalid)

    def test_native(self):
        class Other(str):
            def encode(self, *args):
                raise AssertionError

        cycle = []
        cycle.append(cycle)
        for bad in [cycle, Other("test"), {1: "a"}]:
            self.assertEqual(evaluate_string(bad)["reason"], "invalid_request")

    def test_omitted_policy_at_exact_request_limit(self):
        args = [s("é" * 32709)]
        self.assertEqual(run("length", args)["value"], n("32709"))
        self.assertEqual(run("length", args, {})["reason"], "resource_limit")


class Snapshot(unittest.TestCase):
    def test_frozen_defaults_and_identity(self):
        from pathlib import Path
        from string_operations import CAPABILITY, PROFILE, LIMITS

        root = Path(__file__).resolve().parents[2]
        defaults = root / "resources/string/string-resource-defaults.json"
        self.assertEqual(json.loads(defaults.read_bytes()), LIMITS)
        self.assertEqual(PROFILE, "aeon.string.scalar.v1")
        self.assertEqual(CAPABILITY, "StringOperations")
        self.assertEqual(BINDING, "aeonic.operations.string.v1")
