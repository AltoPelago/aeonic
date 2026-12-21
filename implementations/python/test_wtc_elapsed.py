import unittest
from wtc_elapsed import ROOT, PROFILE, create_elapsed_context
from wtc_authority import create_wtc_transition_authority


def amount(v):
    return dict(number=dict(category="finiteNumber", value=v))


class ElapsedTests(unittest.TestCase):
    def setUp(self):
        data = ROOT / "resources/wtc"
        self.ctx = create_elapsed_context(
            mapping=(data / "demo-elapsed.json").read_bytes(),
            pin=dict(
                authority="demo:synthetic",
                release="1",
                sha256="51531c0dffb541c6980109a418fc0203c52daf38d010464e0eca5d3d6ce6bf6d",
            ),
            profile=PROFILE,
            authority=create_wtc_transition_authority(
                artifact=(data / "demo-authority.json").read_bytes(),
                expected_digest="b59138db9ab45dab1e0d666fec85085c9a2a5b5242b363ecf9771f16d85ec017",
            ),
        )
        self.source = dict(datatype="wtc", text="2024-06-30T23:59:59Z&Etc/UTC")

    def test_chain(self):
        out = self.ctx.shift_elapsed(self.source, amount("1.00000000001"))
        record = out.result["value"]
        self.assertEqual(record["current"]["leap"], "inserted")
        self.assertEqual(record["current"]["fraction"], "00000000001")
        self.assertEqual(
            self.ctx.shift_elapsed(record, amount("0")).result["reason"],
            "untrusted_provenance",
        )
        diff = self.ctx.difference_elapsed(
            record, self.source, handles={"left": out.handle}
        )
        self.assertEqual(diff.result["value"]["number"]["coefficient"], "100000000001")
        record["history"] = "approximation-declared"
        self.assertEqual(
            self.ctx.shift_elapsed(
                record, amount("0"), handles={"source": out.handle}
            ).result["reason"],
            "untrusted_provenance",
        )

    def test_guards(self):
        self.assertEqual(
            self.ctx.shift_elapsed(self.source, amount("1e1000000")).result["stage"],
            "coverage",
        )
        self.assertEqual(
            self.ctx.evaluate('{"a":true,"a":false}', text=True).result["reason"],
            "invalid_request",
        )
        self.assertRaises(
            TypeError,
            self.ctx.shift_elapsed,
            self.source,
            amount("0"),
            resource_limits={"depth": -1},
        )
