import json
from pathlib import Path
import unittest
from list_operations import (
    ListContext,
    list_operation as run,
    evaluate_list_text,
    evaluate_list,
    BINDING,
)


def seq(*x):
    return dict(category="list", elements=list(x))


def num(v):
    return dict(category="finiteNumber", value=v)


class ListOperations(unittest.TestCase):
    def test_lexical(self):
        path = Path(__file__).resolve().parents[2] / "test/list-values.json"
        for group, rows in json.loads(path.read_text("utf-8")).items():
            for category, value in rows:
                x = dict(category=category, value=value)
                if category == "reference":
                    x["kind"] = "clone"
                r = run("at", [seq(num("0"), x), num("0")])
                self.assertEqual(
                    r["outcome"], "value" if group == "yes" else "diagnostic", value
                )
                if group == "no":
                    self.assertEqual(r["reason"], "invalid_operand")

    def test_independent_occurrences(self):
        x = dict(
            num("1_000"), metadata=dict(datatype="custom<list<decimal>, radix[2]>")
        )
        a, b = run("concat", [seq(x), seq(x)])["value"]["elements"]
        a["metadata"]["datatype"] = "new"
        self.assertEqual(b, x)
        self.assertNotEqual(x, a)
        attr = dict(
            key="ref",
            value=dict(category="reference", kind="pointer", value="~>items[0]"),
        )
        nested = dict(seq(x), metadata=dict(attributes=[attr]))
        self.assertTrue(
            run("at", [seq(nested), num("-1")])["metadata"]["referencesPresent"]
        )
        self.assertFalse(run("reverse", [nested])["metadata"]["referencesPresent"])

    def test_limits(self):
        x = seq(num("1.0"), num("2"))
        r = dict(binding=BINDING, operation="reverse", input=dict(operands=[x]))
        ctx = ListContext(resource_limits={"listWork": 0})
        self.assertEqual(ctx.evaluate(r)["stage"], "work")
        self.assertEqual(ctx.evaluate(r, resource_limits={"listWork": 3})["work"], "3")
        self.assertEqual(
            run("at", [x, num("0.0_0")], resource_limits={"numericBytes": 4})["reason"],
            "resource_limit",
        )
        self.assertEqual(
            run("slice", [x, num("-1e999999"), num("1e999999")])["work"], "3"
        )
        self.assertRaises(TypeError, ListContext, resource_limits={"listWork": False})

    def test_admission(self):
        self.assertEqual(
            evaluate_list_text('{"a":true,"a":false}')["reason"], "invalid_request"
        )
        x = seq()
        for _ in range(20):
            x = seq(x, x)
        self.assertEqual(run("length", [x])["reason"], "resource_limit")
        a = []
        a.append(a)
        self.assertEqual(evaluate_list(a)["reason"], "invalid_request")
