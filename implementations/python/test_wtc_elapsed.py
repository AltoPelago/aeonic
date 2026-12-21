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

    def test_elapsed_table_and_raw_limits(self):
        import hashlib, json

        for suffix in ("", ".5"):
            table = json.loads(
                (ROOT / "resources/wtc/demo-authority.json").read_bytes()
            )
            table["zones"]["Etc/UTC"]["transitions"] = [
                dict(instant="2024-06-30T23:59:59" + suffix + "Z", offsetSeconds="3600")
            ]
            artifact = json.dumps(table).encode()
            authority = create_wtc_transition_authority(
                artifact=artifact, expected_digest=hashlib.sha256(artifact).hexdigest()
            )
            opts = dict(self.options, authority=authority)
            if suffix:
                self.assertRaises(TypeError, create_elapsed_context, **opts)
                self.assertRaises(
                    TypeError,
                    self.ctx.shift_elapsed,
                    self.source,
                    amount("0"),
                    resolvers={"source": authority},
                )
            else:
                self.assertIsNotNone(
                    create_elapsed_context(**opts)
                    .shift_elapsed(self.source, amount("0"))
                    .handle
                )

        class Shadow(bytes):
            def __len__(self):
                return 0

        self.assertRaises(
            TypeError,
            create_elapsed_context,
            **dict(
                self.options,
                mapping=Shadow(self.options["mapping"]),
                configuration_limits={"rawBytes": 1},
            )
        )

    def test_portable_conflict(self):
        verifier = create_elapsed_context(
            **self.options, verify=lambda req: {"verified": True}
        )
        for mode in ("reference", "temporal"):
            claim = dict(datatype="wtc", text="2024-01-10T00:00:00+01:00&Etc/UTC")
            x = self.ctx.difference_elapsed(
                claim, self.source, policy={"left": {"conflictAuthority": mode}}
            ).result["metadata"]["left"]
            self.assertIsNotNone(verifier.shift_elapsed(x, amount("0")).handle)
            for decision in ("reject", "preserve"):
                invalid = dict(
                    x, resolution=dict(x["resolution"], conflictAuthority=decision)
                )
                out = verifier.shift_elapsed(invalid, amount("0"))
                self.assertEqual(out.result.get("reason"), "invalid_operand")
                self.assertEqual(out.result["work"]["verification"], "0")

    def test_elapsed_gap_evidence(self):
        import wtc_binding as w

        resolver = w.create_wtc_context(authority=self.options["authority"])
        base = dict(binding=w.BINDING, profile=w.PROFILE)

        def resolve(mode):
            return resolver.evaluate(
                dict(
                    **base,
                    operation="resolve",
                    input=dict(
                        claim=dict(
                            datatype="wtc", text="2024-03-31T02:30:00+03:00&Test/Shift"
                        )
                    ),
                    policies=dict(conflictAuthority=mode)
                )
            )

        v = create_elapsed_context(
            **self.options, verify=lambda req: {"verified": True}
        )
        a = resolve("reference")
        for action in ("nextValid", "previousValid"):
            g = resolver.evaluate(
                dict(
                    **base,
                    operation="materializeGap",
                    input=dict(assessment=a.result["assessment"]),
                    outputPolicy=dict(action=action, fractionScale="2")
                ),
                assessment_handle=a.assessment_handle,
            )
            m = w.material_record(g.result)
            shifted = v.shift_elapsed(m, amount("0"))
            self.assertIsNotNone(shifted.handle)
            self.assertIsNotNone(
                v.shift_elapsed(
                    shifted.result["value"],
                    amount("0"),
                    handles={"source": shifted.handle},
                ).handle
            )
            bad = [
                dict(m, target=dict(m["target"], text=t))
                for t in (
                    "2024-03-31T01:00:00.00+01:00&Test/Shift",
                    "2024-03-31T03:00:00.1234567891+02:00&Test/Shift",
                    "2024-03-31T03:00:00.01+02:00&Test/Shift",
                )
            ]
            for mode in ("preserve", "reject"):
                other = resolve(mode).result["assessment"]
                for changes in (
                    {},
                    {"authorityAssessment": "confirmed"},
                    {"authorityAssessment": "confirmed", "offsetAgreement": "matching"},
                ):
                    bad.append(dict(m, assessment=dict(other, **changes)))
            for i, record in enumerate(bad):
                with self.subTest(action=action, variant=i):
                    out = v.shift_elapsed(record, amount("0"))
                    self.assertEqual(out.result.get("reason"), "invalid_operand")
                    self.assertEqual(out.result["work"]["verification"], "0")
                    self.assertIsNone(out.handle)

    def test_elapsed_tai_limits(self):
        out = self.ctx.shift_elapsed(self.source, amount("0"))
        v = create_elapsed_context(
            **self.options, verify=lambda req: {"verified": True}
        )
        x = out.result["value"]
        n = sum(len(x["current"]["tai"][k]) for k in ["coefficient", "exponent"])
        for ctx, handles in ((v, {}), (self.ctx, {"left": out.handle})):

            def call(limit):
                return ctx.difference_elapsed(
                    x,
                    self.source,
                    handles=handles,
                    resource_limits={"numericCharacters": limit},
                ).result

            self.assertEqual(call(n - 1).get("reason"), "resource_limit")
            self.assertEqual(call(n - 1)["work"]["verification"], "0")
            self.assertEqual(call(n)["outcome"], "value")

    def test_elapsed_reply_limits(self):
        x = self.ctx.shift_elapsed(self.source, amount("0")).result["value"]
        v = create_elapsed_context(
            **self.options, verify=lambda req: dict(verified=True, extra=True, tail=1)
        )
        for limit in ("verificationResponseBytes", "verificationResponseBytesTotal"):
            out = v.difference_elapsed(x, self.source, resource_limits={limit: 1})
            self.assertEqual(out.result.get("reason"), "resource_limit")
            self.assertEqual(out.result["work"]["verification"], "1")
        v = create_elapsed_context(
            **self.options, verify=lambda req: dict(verified=True)
        )
        size = len(b'{"verified":true}')
        for total in (2 * size - 1, 2 * size):
            r = v.difference_elapsed(
                x, x, resource_limits={"verificationResponseBytesTotal": total}
            ).result
            self.assertEqual(r["work"]["verification"], "2")
            self.assertEqual(
                r.get("reason", r["outcome"]),
                "value" if total == 2 * size else "resource_limit",
            )

    def test_elapsed_native_replies(self):
        import wtc_authority as w

        class Derived(dict):
            pass

        x = self.ctx.shift_elapsed(self.source, amount("0")).result["value"]
        for reply in [Derived(verified=True), dict(verified=True, extra=True)]:
            settings = dict(self.options, pin=None, verify_mapping=lambda data: reply)
            self.assertRaises(TypeError, create_elapsed_context, **settings)
            v = create_elapsed_context(**self.options, verify=lambda req: reply)
            self.assertEqual(
                v.shift_elapsed(x, amount("0")).result.get("reason"),
                "invalid_verifier_response",
            )
        for layer in ("root", "projection", "missing", "plain"):

            def query(q):
                r = dict(
                    kind=q["kind"],
                    status="ok",
                    projection=dict(
                        local=q["instant"][:-1], zone=q["zone"], offsetSeconds="0"
                    ),
                )
                if layer == "projection":
                    r["projection"] = Derived(r["projection"])
                return Derived(r) if layer == "root" else r

            auth = w.register_wtc_authority(
                pin=w.authority_state(self.options["authority"])["pin"],
                query=query,
                identity="test",
                verify=lambda *args: True,
                zones=["Test/Shift" if layer == "missing" else "Etc/UTC"],
            )
            result = self.ctx.shift_elapsed(
                self.source, amount("0"), resolvers=dict(source=auth)
            ).result
            self.assertEqual(
                result.get("reason", result["outcome"]),
                dict(plain="value", missing="zone_unavailable").get(
                    layer, "invalid_provider_response"
                ),
            )


class ElapsedSnapshotTests(unittest.TestCase):
    def test_frozen_profile_and_limits(self):
        import json
        import wtc_elapsed

        claim = json.loads((ROOT / "conformance/wtc-elapsed-claims.json").read_bytes())
        self.assertEqual(claim["binding"], wtc_elapsed.BINDING)
        self.assertEqual(claim["profile"], PROFILE)
        self.assertEqual(claim["capabilities"], [wtc_elapsed.CAPABILITY])
        self.assertEqual(
            claim["resource_limits"]["operation"], dict(wtc_elapsed.LIMITS)
        )
        for key in ("authority", "contract"):
            schema = wtc_elapsed.load(key + ".schema")
            self.assertTrue(schema["$id"].endswith(":snapshot-0.1"))
