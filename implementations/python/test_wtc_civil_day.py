import json
import unittest
from pathlib import Path

from wtc_civil_day import BINDING, PROFILE, CivilDayContext, shift_civil_day, shift_civil_day_text

SOURCE = "2024-02-28T02:30:00.2500+00:00&US/Eastern"


def request(text=SOURCE, count="1"):
    return dict(binding=BINDING, operation="shiftCivilDay", input=dict(claim=dict(datatype="wtc", text=text)),
                policy=dict(profile=PROFILE, count=count))


class CivilDayBindingTests(unittest.TestCase):
    def test_frozen_limits(self):
        from wtc_civil_day import LIMITS
        defaults = Path(__file__).resolve().parents[2] / "resources/wtc/wtc-civil-day-resource-defaults.json"
        self.assertEqual(dict(LIMITS), json.loads(defaults.read_text(encoding="utf-8")))

    def test_chain(self):
        req = request()
        out = shift_civil_day(req)
        self.assertEqual(out["derivedClaim"]["text"], "2024-02-29T02:30:00.2500&US/Eastern")
        self.assertEqual(shift_civil_day_text(json.dumps(req).encode()), out)
        back = shift_civil_day(request(out["derivedClaim"]["text"], "-1"))
        self.assertEqual(back["derivedClaim"]["text"], SOURCE.replace("+00:00", ""))
        self.assertEqual(shift_civil_day(request(count="0"))["derivedClaim"]["text"], SOURCE)
        req["input"]["claim"]["text"] = "changed"
        self.assertEqual(out["claim"]["text"], SOURCE)

    def test_context(self):
        limits = dict(calendarWork=0)
        ctx = CivilDayContext(profile=PROFILE, resource_limits=limits)
        limits["calendarWork"] = 1
        req = request()
        del req["policy"]["profile"]
        self.assertEqual(shift_civil_day(req)["reason"], "invalid_policy")
        self.assertEqual(ctx.shift_civil_day(req, limits)["outcome"], "derived")
        self.assertEqual(ctx.shift_civil_day(req)["work"]["calendar"], "0")
        req["policy"]["profile"] = "other"
        self.assertEqual(ctx.shift_civil_day(req)["reason"], "unsupported_profile")
        for bad in (None, dict(nodes=False), dict(countDigits=2**31), dict(authorityWork=0)):
            with self.assertRaises(TypeError):
                ctx.shift_civil_day(req, bad)
        self.assertEqual(shift_civil_day(request(count="9"*5000), dict(countDigits=5000))["reason"],
                         "target_year_out_of_range")

    def test_no_hooks_or_unbounded_traversal(self):
        class Trap(str):
            def encode(self, *args):
                raise AssertionError

        class Container(dict):
            def items(self):
                raise AssertionError

        cycle = []
        cycle.append(cycle)
        for value in (cycle, request(Trap(SOURCE)), Container(), {"x": 1}, "\ud800"):
            self.assertEqual(shift_civil_day(value)["reason"], "invalid_request")
        graph = {}
        for _ in range(28):
            graph = [graph, graph]
        self.assertEqual(shift_civil_day(graph)["reason"], "resource_limit")

    def test_decoding_before_guards(self):
        for text in ("[0,]", r'{"a":1,"\u0061":2}', r'"\ud800"', "\ufeff{}", b"\xff", "["*5000):
            self.assertEqual(shift_civil_day_text(text, dict(nodes=0))["reason"], "invalid_request")
        for text in ("1e99999", "9"*5000):
            self.assertEqual(shift_civil_day_text(text, dict(nodes=0))["reason"], "resource_limit")
            self.assertEqual(shift_civil_day_text(text)["reason"], "invalid_request")
        self.assertEqual(shift_civil_day_text("["*5000 + "]"*5000)["reason"], "resource_limit")

    def test_fraction_and_context_spelling(self):
        for text in ("2025-05-01T12:30.1&UTC/Test", "2025-05-01T12:60.0&X",
                     "2025-05-01T12:30:00&T12:Z", "2025-05-01T12:30:00&Zone/T12:Z"):
            req = request(text, "0")
            for out in (shift_civil_day(req), shift_civil_day_text(json.dumps(req))):
                self.assertEqual(out["reason"], "malformed_wtc")
                self.assertEqual(out["work"]["calendar"], "0")
                self.assertNotIn("derivedClaim", out)
        valid = "2025-05-01T12:30:00.1&T12Z"
        self.assertEqual(shift_civil_day(request(valid, "0"))["derivedClaim"]["text"], valid)
        self.assertEqual(shift_civil_day(request("2025-05-01T12:&Etc/UTC"))["reason"], "incomplete_civil_fields")
