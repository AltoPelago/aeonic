import unittest
from wtc_elapsed import ROOT, PROFILE, create_elapsed_context
from wtc_authority import create_wtc_transition_authority


def amount(v):
    return dict(number=dict(category="finiteNumber", value=v))


class ElapsedTests(unittest.TestCase):
    def setUp(self):
        data = ROOT / "resources/wtc"
        self.options = dict(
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
        self.ctx = create_elapsed_context(**self.options)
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

    def test_retained_reference(self):
        import wtc_binding as w

        store = w.create_wtc_trust_store()
        resolver = w.create_wtc_context(
            authority=self.options["authority"], trust_store=store
        )
        base = dict(binding=w.BINDING, profile=w.PROFILE)
        a = resolver.evaluate(
            dict(
                **base,
                operation="resolve",
                input=dict(
                    claim=dict(
                        datatype="wtc", text="2024-03-31T02:30:00+03:00&Test/Shift"
                    )
                ),
                policies=dict(conflictAuthority="reference")
            )
        )
        gap = dict(action="nextValid", fractionScale="0")
        g = resolver.evaluate(
            dict(
                **base,
                operation="materializeGap",
                input=dict(assessment=a.result["assessment"]),
                outputPolicy=gap
            ),
            assessment_handle=a.assessment_handle,
        )
        for mode in ("temporal", "reject", "reference"):
            ctx = create_elapsed_context(
                **self.options, trust_store=store, policies=dict(conflictAuthority=mode)
            )
            for out in (
                ctx.shift_elapsed(
                    w.material_record(g.result),
                    amount("0"),
                    handles=dict(source=g.materialization_handle),
                ),
                ctx.shift_elapsed(
                    a.result["assessment"],
                    amount("0"),
                    policy=dict(source=dict(gap=gap)),
                    handles=dict(source=a.assessment_handle),
                ),
            ):
                self.assertEqual(
                    out.result["value"]["current"]["utc"], "2024-03-31T01:00:00Z"
                )
                self.assertTrue(out.result["value"]["gapAdjusted"])
                self.assertEqual(out.result["work"]["mapping"], "3")

    def test_precedence(self):
        ctx = create_elapsed_context(
            **self.options, verify=lambda _: dict(verified=True)
        )
        record = ctx.shift_elapsed(self.source, amount("0")).result["value"]
        self.assertEqual(
            ctx.shift_elapsed(dict(record, gapAdjusted=True), amount("0")).result[
                "reason"
            ],
            "invalid_operand",
        )
        self.assertEqual(
            ctx.shift_elapsed(
                record,
                amount("0"),
                evidence="\0" * 2048,
                resource_limits=dict(verificationInputBytes=3000),
            ).result["work"]["verification"],
            "0",
        )
        self.assertEqual(ctx.evaluate(None).result["stage"], "shape")
        source = dict(datatype="wtc", text="2024-01-01T00:00:00.1Z&Etc/UTC", extra=True)
        self.assertEqual(
            ctx.shift_elapsed(
                source, amount("0"), resource_limits=dict(fractionDigits=0)
            ).result["reason"],
            "resource_limit",
        )
        rational = dict(
            number=dict(
                category="exactRational",
                coefficient="11",
                exponent="10",
                denominator="3",
            ),
            history="none-declared",
        )
        self.assertEqual(
            ctx.shift_elapsed(
                self.source, rational, resource_limits=dict(coefficientDigits=1)
            ).result["reason"],
            "resource_limit",
        )

    def test_origin_and_mixed_failures(self):
        v = create_elapsed_context(**self.options, verify=lambda _: dict(verified=True))
        right = dict(datatype="wtc", text="2024-07-01T00:00:00Z&Etc/UTC")
        sides = v.difference_elapsed(self.source, right).result["metadata"]
        left = sides["left"]
        later = sides["right"]["original"]
        bad = dict(left, original=later, current=later)
        out = v.shift_elapsed(bad, amount("0"))
        self.assertIsNone(out.handle)
        self.assertEqual(out.result["reason"], "invalid_operand")
        self.assertEqual(out.result["work"]["verification"], "0")
        self.assertIsNotNone(v.shift_elapsed(left, amount("0")).handle)
        for x in (left, left["assessment"]):
            out = v.shift_elapsed(
                dict(x, extra=True),
                amount("0"),
                resource_limits=dict(assessmentBytes=1),
            )
            self.assertEqual(out.result["reason"], "resource_limit")
        for b in (
            dict(amount("12"), extra=True),
            dict(number=dict(amount("12")["number"], extra=True)),
        ):
            self.assertEqual(
                v.shift_elapsed(
                    self.source, b, resource_limits=dict(numericCharacters=1)
                ).result["reason"],
                "resource_limit",
            )
            self.assertEqual(
                v.shift_elapsed(self.source, b).result["reason"], "invalid_operand"
            )

    def test_occurrence_consistency(self):
        ctx = create_elapsed_context(
            **self.options, verify=lambda _: dict(verified=True)
        )
        for text, choices in [
            (
                "2024-03-31T02:30:00&Test/Shift",
                [
                    dict(gap=dict(action=a, fractionScale="2"))
                    for a in ("nextValid", "previousValid")
                ],
            ),
            (
                "2024-10-27T02:30:00&Test/Shift",
                [dict(disambiguation=m) for m in ("earlier", "later")],
            ),
        ]:
            first, second = [
                ctx.difference_elapsed(
                    dict(self.source, text=text), self.source, policy=dict(left=p)
                ).result["metadata"]["left"]
                for p in choices
            ]
            for a, b in [(first, second), (second, first)]:
                self.assertIsNotNone(ctx.shift_elapsed(a, amount("0")).handle)
                out = ctx.shift_elapsed(
                    dict(a, original=b["original"], current=b["original"]), amount("0")
                )
                self.assertEqual(out.result["reason"], "invalid_operand")
                self.assertEqual(out.result["work"]["verification"], "0")
        record = ctx.shift_elapsed(
            dict(self.source, text="2024-06-30T23:59:59.1Z&Etc/UTC"), amount("12")
        ).result["value"]
        record["lastShift"]["extra"] = True
        for budget in [dict(fractionDigits=0), dict(numericCharacters=1)]:
            self.assertEqual(
                ctx.shift_elapsed(record, amount("0"), resource_limits=budget).result[
                    "reason"
                ],
                "resource_limit",
            )


class ElapsedSnapshotTests(unittest.TestCase):
    def test_frozen_profile_and_limits(self):
        import json
        import wtc_elapsed

        claim = json.loads((ROOT / "conformance/wtc-elapsed-claims.json").read_bytes())
        self.assertEqual(claim["binding"], wtc_elapsed.BINDING)
        self.assertEqual(claim["profile"], PROFILE)
        self.assertEqual(claim["capabilities"], [wtc_elapsed.CAPABILITY])
        self.assertEqual(claim["resource_limits"]["operation"], dict(wtc_elapsed.LIMITS))
        for key in ("authority", "contract"):
            schema = wtc_elapsed.load(key + ".schema")
            self.assertTrue(schema["$id"].endswith(":snapshot-0.1"))
