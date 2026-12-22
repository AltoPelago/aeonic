import hashlib, json
from copy import deepcopy
from wtc_authority import create_wtc_trust_store
from wtc_elapsed import (
    MATERIALIZATION_PROFILE as PROFILE_OUT,
    create_elapsed_materialization_context as create,
)
import unittest
from wtc_elapsed import ROOT, PROFILE, create_elapsed_context
from wtc_authority import create_wtc_transition_authority


def amount(v):
    return dict(number=dict(category="finiteNumber", value=v))


class MaterializationTests(unittest.TestCase):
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
        store = create_wtc_trust_store()
        self.elapsed = create_elapsed_context(**self.options, trust_store=store)
        self.source = dict(datatype="wtc", text="2024-06-30T23:59:59Z&Etc/UTC")
        out = self.elapsed.shift_elapsed(self.source, amount("1.25"))
        self.x = out.result["value"]
        self.handles = dict(instant=out.handle)
        self.base = dict(
            profile=PROFILE_OUT,
            trust_store=store,
            allow=[
                {
                    k: self.x["current"][k]
                    for k in ("mappingAuthority", "timezoneAuthority")
                }
            ],
        )
        self.local = dict(form="local-wtc", fractionScale="minimal")
        self.utc = dict(form="utc-wtc", fractionScale="4")

    def test_leap_chain(self):
        format_instant = create(**self.base).materialize_elapsed
        for policy, suffix in [(self.local, ".25+00:00"), (self.utc, ".2500Z")]:
            out = format_instant(self.x, policy=policy, handles=self.handles)
            value = out.result["value"]
            self.assertEqual(
                value["literal"]["text"], "2024-06-30T23:59:60" + suffix + "&Etc/UTC"
            )
            self.assertEqual(value["instant"], self.x)
            self.assertIs(out.handle, self.handles["instant"])
            self.assertEqual(out.result["work"]["verification"], "0")
            chain = self.elapsed.shift_elapsed(
                value["instant"], amount("0.75"), handles=dict(source=out.handle)
            )
            self.assertEqual(
                chain.result["value"]["current"]["utc"], "2024-07-01T00:00:00Z"
            )

    def test_trust(self):
        calls = []

        def verify(r):
            calls.append(r)
            return dict(verified=True)

        f = create(**self.base, verify=verify).materialize_elapsed
        for token in [None, {}, object()]:
            self.assertEqual(
                f(self.x, policy=self.local, handles=dict(instant=token)).result[
                    "reason"
                ],
                "untrusted_provenance",
            )
        self.assertFalse(calls)
        out = f(self.x, policy=self.utc)
        self.assertEqual(out.result["work"]["verification"], "1")
        out.result["value"]["instant"]["current"]["fraction"] = "2"
        self.assertEqual(
            f(self.x, policy=self.utc, handles=dict(instant=out.handle)).result[
                "outcome"
            ],
            "value",
        )
        self.assertEqual(len(calls), 1)
        self.assertEqual(
            create(**dict(self.base, allow=[]))
            .materialize_elapsed(self.x, policy=self.local, handles=self.handles)
            .result["reason"],
            "assessment_context_mismatch",
        )

    def test_limits(self):
        f = create(
            **self.base, verify=lambda _: dict(verified=True)
        ).materialize_elapsed
        for key, work in [
            ("verificationInputBytes", "0"),
            ("verificationResponseBytes", "1"),
            ("literalCharacters", "1"),
            ("resultBytes", "1"),
        ]:
            out = f(self.x, policy=self.local, resource_limits={key: 1})
            self.assertEqual(out.result["reason"], "resource_limit")
            self.assertEqual(out.result["work"]["verification"], work)
            self.assertIsNone(out.handle)
            self.assertNotIn("value", out.result)
        bad = deepcopy(self.x)
        bad["current"]["local"] = "2024-01-01T00:00:00"
        self.assertEqual(
            f(bad, policy=self.local, resource_limits=dict(assessmentBytes=1)).result[
                "reason"
            ],
            "invalid_operand",
        )

    def test_override(self):
        f = create(**dict(self.base, profile="other")).materialize_elapsed
        self.assertEqual(
            f(self.x, policy=self.local).result["reason"], "unsupported_profile"
        )
        policy = dict(self.utc, profile=PROFILE_OUT)
        self.assertEqual(
            f(self.x, policy=policy, handles=self.handles).result["outcome"], "value"
        )
        self.assertEqual(
            f(
                self.x, policy=dict(policy, fractionScale="1"), handles=self.handles
            ).result["reason"],
            "unrepresentable_result",
        )
        out = self.elapsed.shift_elapsed(self.source, amount("0.0000000001"))
        for digits, reason in [(9, "resource_limit"), (10, "unrepresentable_result")]:
            self.assertEqual(
                f(
                    out.result["value"],
                    policy=policy,
                    handles=dict(instant=out.handle),
                    resource_limits=dict(fractionDigits=digits),
                ).result["reason"],
                reason,
            )

    def test_precedence(self):
        x = self.x
        f = create(
            **self.base, verify=lambda _: dict(verified=True)
        ).materialize_elapsed
        for bad in [
            dict(
                x,
                current=dict(
                    x["current"], offsetSeconds="3600", local="2024-07-01T00:59:59"
                ),
            ),
            dict(
                x,
                current=dict(
                    x["original"],
                    tai=dict(x["original"]["tai"], coefficient="1719792037"),
                ),
            ),
            dict(
                x,
                resolution=dict(
                    x["resolution"], gap=dict(action="nextValid", fractionScale="2")
                ),
            ),
            dict(x, utcMappingReassessment=True, previousMapping=x["original"]),
            dict(x, timezoneReassessment=True, previousTimezone=x["original"]),
            dict(x, lastShift=None, current=dict(x["original"], leap="inserted")),
            dict(
                x,
                current=dict(
                    x["current"], tai=dict(x["current"]["tai"], exponent="-65537")
                ),
            ),
            dict(
                x,
                lastShift=amount("1e2147483648"),
                current=dict(x["current"], local="2024-01-01T00:00:00"),
            ),
        ]:
            out = f(bad, policy=self.local)
            self.assertEqual(out.result["reason"], "invalid_operand")
            self.assertEqual(out.result["work"]["verification"], "0")
        self.assertEqual(
            f(dict(x, lastShift=amount("1e2147483648")), policy=self.local).result[
                "reason"
            ],
            "resource_limit",
        )

    def test_raised_depth(self):
        reply = []
        for _ in range(2048):
            reply = [reply]
        limits = dict(depth=4096)
        ctx = create(
            **self.base, capacity=limits, resource_limits=limits, verify=lambda _: reply
        )
        raw = (
            '{"binding":"other","operation":"x","input":{},"policy":'
            + "[" * 2048
            + "]" * 2048
            + "}"
        )
        self.assertEqual(
            ctx.evaluate(raw, text=True).result["reason"], "unsupported_binding"
        )
        out = ctx.materialize_elapsed(self.x, policy=self.local)
        self.assertEqual(out.result["reason"], "invalid_verifier_response")
        self.assertEqual(out.result["work"]["verification"], "1")

    def test_verifier_cannot_rewrite_request(self):
        from wtc_elapsed import MATERIALIZATION_BINDING

        req = dict(
            binding=MATERIALIZATION_BINDING,
            operation="materializeElapsed",
            input=dict(instant=self.x),
            policy=self.local,
        )

        def verify(_):
            req.clear()
            return dict(verified=True)

        out = create(**self.base, verify=verify).evaluate(req)
        self.assertEqual(out.result["operation"], "materializeElapsed")
        self.assertEqual(out.result["value"]["instant"], self.x)

    def test_same_day_mapping(self):
        f = create(
            **self.base, verify=lambda _: dict(verified=True)
        ).materialize_elapsed
        current = dict(
            self.x["original"], utc="2024-06-30T23:59:58Z", local="2024-06-30T23:59:58"
        )
        for coefficient, expected in [
            ("1719792035", "value"),
            ("1719792037", "invalid_operand"),
        ]:
            record = dict(
                self.x,
                current=dict(
                    current, tai=dict(current["tai"], coefficient=coefficient)
                ),
                lastShift=amount("-1"),
            )
            out = f(record, policy=self.utc).result
            self.assertEqual(out.get("reason", out["outcome"]), expected)

    def check_trust_boundary(self, record, valid):
        pair = {
            k: record["current"][k] for k in ("mappingAuthority", "timezoneAuthority")
        }
        calls = []

        def verify(request):
            calls.append(request)
            return dict(verified=False)

        ctx = create(**dict(self.base, allow=[pair], verify=verify))
        result = ctx.materialize_elapsed(record, policy=self.utc).result
        self.assertEqual(
            result["reason"], "untrusted_provenance" if valid else "invalid_operand"
        )
        self.assertEqual(result["work"]["verification"], "1" if valid else "0")
        self.assertEqual(len(calls), int(valid))

    def test_replacement_order(self):
        x = self.x
        m, t = x["current"]["mappingAuthority"], x["current"]["timezoneAuthority"]
        other = dict(
            mappingAuthority=dict(m, release="2", sha256="1" * 64),
            timezoneAuthority=dict(t, release="2", sha256="2" * 64),
        )
        pm, pt = dict(x["current"], **other), dict(x["original"], **other)
        record = dict(
            x,
            previousMapping=pm,
            previousTimezone=pt,
            utcMappingReassessment=True,
            timezoneReassessment=True,
        )
        for valid in [
            dict(record, previousTimezone=pm),
            dict(record, previousTimezone=dict(pt, mappingAuthority=m)),
            dict(record, previousMapping=dict(pm, timezoneAuthority=t)),
        ]:
            self.check_trust_boundary(valid, True)
        self.check_trust_boundary(record, False)

    def test_projection_coverage(self):
        x = self.x
        for first, end, valid in [
            ("2024-06-30", "2024-07-01", True),
            ("2024-07-01", "2025-01-01", False),
            ("2024-01-01", "2024-06-30", False),
        ]:
            with self.subTest(first=first, end=end):
                pin = dict(
                    x["current"]["timezoneAuthority"],
                    release="2",
                    sha256="2" * 64,
                    coverage={"from": first, "untilExclusive": end},
                )
                self.check_trust_boundary(
                    dict(
                        x,
                        timezoneReassessment=True,
                        previousTimezone=x["current"],
                        current=dict(x["current"], timezoneAuthority=pin),
                    ),
                    valid,
                )

    def restricted_context(self):
        table = json.loads((ROOT / "resources/wtc/demo-authority.json").read_bytes())
        table["coverage"]["from"] = "2024-01-02"
        artifact = json.dumps(table).encode()
        digest = hashlib.sha256(artifact).hexdigest()
        authority = create_wtc_transition_authority(
            artifact=artifact, expected_digest=digest
        )
        pin = dict(
            self.x["current"]["timezoneAuthority"],
            coverage=table["coverage"],
            sha256=digest,
        )
        return (
            create_elapsed_context(
                **dict(
                    self.options,
                    authority=authority,
                    trust_store=self.base["trust_store"],
                )
            ),
            pin,
        )

    def test_local_origin_at_coverage_start(self):
        ctx, pin = self.restricted_context()
        source = dict(datatype="wtc", text="2024-01-02T00:30:00&Test/Constant")
        shifted = ctx.shift_elapsed(source, amount("3600"))
        x = shifted.result["value"]
        self.assertEqual(x["original"]["utc"], "2024-01-01T23:30:00Z")
        fmt = create(
            **dict(
                self.base, allow=[dict(self.base["allow"][0], timezoneAuthority=pin)]
            )
        )
        result = fmt.materialize_elapsed(
            x, policy=self.local, handles=dict(instant=shifted.handle)
        ).result
        self.assertEqual(
            result["value"]["literal"]["text"],
            "2024-01-02T01:30:00+01:00&Test/Constant",
        )

    def test_conflict_requires_original_mapping_coverage(self):
        ctx, pin = self.restricted_context()
        source = dict(datatype="wtc", text="2024-01-01T23:30:00-01:00&Test/Constant")
        policy = dict(source=dict(conflictAuthority="temporal"))
        self.assertEqual(
            ctx.shift_elapsed(source, amount("3600"), policy=policy).result["reason"],
            "authority_coverage_unavailable",
        )
        record = self.elapsed.shift_elapsed(
            source, amount("3600"), policy=policy
        ).result["value"]
        self.check_trust_boundary(record, True)
        changed = deepcopy(record)
        changed["assessment"]["authority"] = pin
        for name in ["original", "current"]:
            changed[name]["timezoneAuthority"] = pin
        self.check_trust_boundary(changed, False)

    def test_shift_after_reassessment(self):
        restricted, pin = self.restricted_context()
        zone = self.x["current"]["timezoneAuthority"]
        changed = dict(
            self.x["current"]["mappingAuthority"], release="2", sha256="1" * 64
        )
        for time, valid in [("00:30", False), ("01:30", True)]:
            source = dict(datatype="wtc", text=f"2024-01-02T{time}:00&Test/Constant")
            x = self.elapsed.shift_elapsed(source, amount("3600")).result["value"]
            self.check_trust_boundary(
                dict(
                    x,
                    previousTimezone=x["original"],
                    timezoneReassessment=True,
                    current=dict(x["current"], timezoneAuthority=pin),
                ),
                valid,
            )
            y = restricted.shift_elapsed(source, amount("3600")).result["value"]
            record = dict(
                y,
                previousMapping=y["original"],
                previousTimezone=dict(y["current"], timezoneAuthority=zone),
                utcMappingReassessment=True,
                timezoneReassessment=True,
                current=dict(y["current"], mappingAuthority=changed),
            )
            self.check_trust_boundary(record, valid)
            # Joint replacement can start from the actual mapped origin.
            self.check_trust_boundary(
                dict(
                    record,
                    previousTimezone=y["original"],
                    current=dict(record["current"], timezoneAuthority=zone),
                ),
                True,
            )

    def test_joint_replacement_midnight_bounds(self):
        mapping = dict(
            self.x["current"]["mappingAuthority"], release="2", sha256="1" * 64
        )
        for day, seconds, first, end, valid in [
            ("01T23:59:59", "86402", "02", "04", False),
            ("02T00:00:00", "86402", "02", "04", True),
            ("01T00:00:00", "86400", "02", "04", False),
            ("01T00:00:00", "86400", "01", "04", True),
            # A positive adjustment could place this prior instant just before midnight.
            ("03T00:00:00", "-86400", "01", "03", True),
            ("03T00:00:00", "-86401", "01", "02", False),
        ]:
            x = self.elapsed.shift_elapsed(
                dict(datatype="wtc", text=f"2024-01-{day}Z&Etc/UTC"),
                amount(seconds),
            ).result["value"]
            zone = dict(
                x["current"]["timezoneAuthority"],
                release="2",
                sha256="2" * 64,
                coverage={
                    "from": "2024-01-" + first,
                    "untilExclusive": "2024-01-" + end,
                },
            )
            # Returning to the original mapping preserves the observed last second.
            returning = seconds == "86402"
            previous = (
                dict(x["original"], mappingAuthority=mapping)
                if returning
                else x["original"]
            )
            target = x["current"]["mappingAuthority"] if returning else mapping
            record = dict(
                x,
                previousMapping=previous,
                previousTimezone=previous,
                utcMappingReassessment=True,
                timezoneReassessment=True,
                current=dict(
                    x["current"], mappingAuthority=target, timezoneAuthority=zone
                ),
            )
            self.check_trust_boundary(record, valid)
