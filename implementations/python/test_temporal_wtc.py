from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from shutil import which
import subprocess
from tempfile import TemporaryDirectory
import unittest

from temporal_wtc import Authority, AuthorityPin, Policies, Zone, export_wtc, materialize_gap, resolve_wtc


class WtcOperationTests(unittest.TestCase):
    def setUp(self):
        self.calls = []
        self.pin = AuthorityPin("test:authority", "fixed", "12" * 32)
        self.rules = Zone(timezone(timedelta(hours=11)), "Etc/Target")
        self.authority = Authority(self.pin, date(2025, 1, 1), date(2026, 1, 1), self.lookup)

    def lookup(self, name):
        self.calls.append(name)
        return self.rules if name == "Etc/Test" else None

    def resolve(self, claim, policies=Policies()):
        return resolve_wtc(claim, self.authority, policies)

    def test_civil_coverage_and_exact_fraction_preserve_the_authored_claim(self):
        source = "2025-01-01T00:30:00.000000007-00:00&Etc/Test"
        result = self.resolve(source).as_dict()
        self.assertEqual(result["claim"], source)
        self.assertEqual(result["offsetAgreement"], "unknown")
        self.assertEqual(result["selected"], {"instant": "2024-12-31T13:30:00.000000007Z", "offset": "+11:00", "origin": "zoneCandidate"})
        self.assertEqual(result["canonicalZone"], "Etc/Target")
        self.assertEqual(result["authoredZone"], "Etc/Test")

    def test_utc_coverage_uses_the_intrinsic_date_before_zone_lookup(self):
        source = "2024-12-31T13:30:00Z&Etc/Test"
        result = self.resolve(source).as_dict()
        self.assertEqual(result["intrinsicInstant"], "2024-12-31T13:30:00Z")
        self.assertEqual(result["diagnostic"], "authority_outside_coverage")
        self.assertEqual(self.calls, [])

    def test_resolved_utc_export_round_trips_with_the_projected_offset(self):
        source = "2025-04-06T02:30:00.123456789Z&Etc/Test"
        prior = self.resolve(source)
        exported = export_wtc(prior, "resolved-wtc")
        self.assertEqual(exported["value"], "2025-04-06T13:30:00.123456789+11:00&Etc/Test")
        self.assertEqual(exported["envelope"]["authoredClaim"], source)
        self.assertEqual(self.resolve(exported["value"]).as_dict()["selected"]["instant"],
                         prior.as_dict()["selected"]["instant"])
        self.assertEqual(export_wtc(prior, "resolved-wtc", maximum_digits=8)["diagnostic"],
                         "target_precision_loss")

    def test_conflict_refusal_precedes_overlap_and_record_keeps_intrinsic(self):
        source = "2025-04-06T02:30:00+10:00&Etc/Test"
        result = self.resolve(source, Policies(overlap="earlier")).as_dict()
        self.assertEqual(result["zoneMapping"]["cardinality"], "one")
        self.assertEqual(result["disposition"], "rejected")
        self.assertEqual(result["diagnostic"], "offset_zone_conflict")
        self.assertEqual(result["intrinsicInstant"], "2025-04-05T16:30:00Z")

    def test_zero_cardinality_alone_cannot_materialize_a_gap(self):
        prior = {"claim": "2016-12-30T23:59:60Z", "authorityAssessment": "contradicted",
                 "zoneMapping": {"cardinality": "zero", "candidates": []}}
        self.assertEqual(materialize_gap(prior, "nextValid", 2, self.authority)["diagnostic"],
                         "confirmed_zone_gap_required")
        self.assertEqual(self.calls, [])

    def test_output_mutation_cannot_relabel_the_saved_assessment(self):
        source = "2025-04-06T02:30:00&Etc/Test"
        prior = self.resolve(source)
        prior.as_dict()["authority"]["release"] = "changed"
        exported = export_wtc(prior, "drop-offset")
        self.assertEqual(exported["losses"], [])
        self.assertEqual(exported["envelope"]["authority"]["release"], "fixed")
    def test_reserved_contexts_are_never_resolved_as_zones(self):
        authority = Authority(self.pin, date(2025, 1, 1), date(2026, 1, 1),
                              lambda name: self.calls.append(name) or self.rules)
        for name in ("UTC", "local", "+/Named/Place", "-37.8/144.96"):
            with self.subTest(context=name):
                result = resolve_wtc(f"2025-04-06T02:30:00Z&{name}", authority).as_dict()
                self.assertEqual(result["intrinsicInstant"], "2025-04-06T02:30:00Z")
                self.assertEqual(result["diagnostic"], "context_not_named_zone")
                self.assertIsNone(result["projection"])
        self.assertEqual(self.calls, [])
        result = resolve_wtc("2025-04-06T02:30:00Z&Etc/UTC", authority).as_dict()
        self.assertEqual(result["disposition"], "selected")

    def test_out_of_range_local_projection_keeps_a_valid_utc_instant(self):
        authority = Authority(self.pin, date(1, 1, 1), date(2, 1, 1),
                              lambda _: Zone(timezone(timedelta(hours=-12))))
        result = resolve_wtc("0001-01-01T00:30:00Z&Etc/GMT+12", authority).as_dict()
        self.assertEqual(result["profileStatus"], "admitted")
        self.assertEqual(result["authorityAssessment"], "confirmed")
        self.assertEqual(result["selected"], {"instant": "0001-01-01T00:30:00Z", "offset": "+00:00", "origin": "intrinsic"})
        self.assertEqual(result["diagnostic"], "target_year_out_of_range")
        self.assertIsNone(result["projection"])
        self.assertEqual(result["authority"], self.pin.as_dict())

    def test_rejects_invalid_core_context_spelling_before_authority(self):
        authority = Authority(self.pin, date(2025, 1, 1), date(2026, 1, 1),
                              lambda name: self.calls.append(name) or self.rules)
        for name in ("Local", "LOCAL", "Europe//Brussels", "Europe/*Brussels*/", "/Europe", "Europe/"):
            with self.subTest(context=name):
                result = resolve_wtc(f"2025-04-06T02:30:00&{name}", authority).as_dict()
                self.assertEqual(result["profileStatus"], "rejected")
                self.assertEqual(result["diagnostic"], "malformed_wtc")
        self.assertEqual(self.calls, [])
        for name in ("Europe/Belgium/Brussels", "Etc/GMT+1", "Example.Zone"):
            with self.subTest(context=name):
                result = resolve_wtc(f"2025-04-06T02:30:00&{name}", authority).as_dict()
                self.assertEqual(result["disposition"], "selected")


    @unittest.skipUnless(which("zic"), "requires zic to build a synthetic TZif")
    def test_gap_shift_applies_overlap_policy_at_the_boundary(self):
        with TemporaryDirectory() as scratch:
            directory = Path(scratch)
            source = directory / "source"
            source.write_text(
                "Zone Test/Adjacent 0 - ZZZ 2025 Jan 1 00:00u\n"
                "                   2:00 - TST 2025 Jan 1 01:00u\n"
                "                   1:00 - TST\n"
            )
            subprocess.run(["zic", "-d", scratch, str(source)], check=True, capture_output=True)
            zone = Zone.from_tzif((directory / "Test/Adjacent").read_bytes())
        authority = Authority(self.pin, date(2025, 1, 1), date(2026, 1, 1), lambda _: zone)
        claim = "2025-01-01T01:00:00&Test/Adjacent"
        preserve = resolve_wtc(claim, authority)
        self.assertEqual(preserve.as_dict()["zoneMapping"]["cardinality"], "zero")
        self.assertEqual(materialize_gap(preserve, "nextValid", 0, authority)["diagnostic"],
                         "ambiguous_gap_boundary")
        for policy, offset in (("earlier", "+02:00"), ("later", "+01:00")):
            with self.subTest(policy=policy):
                assessment = resolve_wtc(claim, authority, Policies(overlap=policy))
                self.assertEqual(materialize_gap(assessment, "nextValid", 0, authority)["value"],
                                 f"2025-01-01T02:00:00{offset}&Test/Adjacent")

    def test_utc_evidence_respects_fractional_half_open_bounds(self):
        cutoff = datetime(2025, 1, 1, 12, microsecond=900000, tzinfo=timezone.utc)
        for edge, expected in (("evidence_from", ["unresolved", "selected"]),
                               ("evidence_until", ["selected", "unresolved"])):
            zone = Zone(timezone.utc, **{edge: cutoff})
            authority = Authority(self.pin, date(2025, 1, 1), date(2026, 1, 1), lambda _: zone)
            actual = [resolve_wtc(f"2025-01-01T12:00:00.{digits}Z&Etc/Test", authority)
                      .as_dict()["disposition"] for digits in ("899999999", "900000000")]
            self.assertEqual(actual, expected, edge)

    @unittest.skipUnless(which("zic"), "requires zic to build a synthetic TZif")
    def test_next_valid_uses_nearest_boundary_after_adjacent_transitions(self):
        with TemporaryDirectory() as scratch:
            directory = Path(scratch)
            source = directory / "source"
            source.write_text(
                "Zone Test/Adjacent 0 - ZZZ 2025 Jan 1 00:00u\n"
                "                   2:00 - TST 2025 Jan 1 00:30u\n"
                "                   1:00 - TST\n"
            )
            subprocess.run(["zic", "-d", scratch, str(source)], check=True, capture_output=True)
            zone = Zone.from_tzif((directory / "Test/Adjacent").read_bytes())
        authority = Authority(self.pin, date(2025, 1, 1), date(2026, 1, 1), lambda _: zone)
        prior = resolve_wtc("2025-01-01T01:00:00&Test/Adjacent", authority)
        self.assertEqual(prior.as_dict()["zoneMapping"]["cardinality"], "zero")
        self.assertEqual(materialize_gap(prior, "nextValid", 0, authority)["value"],
                         "2025-01-01T01:30:00+01:00&Test/Adjacent")
