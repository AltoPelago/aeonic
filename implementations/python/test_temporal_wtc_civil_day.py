import unittest
from unittest.mock import patch

from temporal_wtc_civil_day import shift_wtc_civil_day


class WtcCivilDayTests(unittest.TestCase):
    def test_preserves_source_and_target_wall_clock_at_offset_change(self):
        claim = {"datatype": "wtc", "text": "2025-10-04T09:00:00.250+10:00&Australia/Melbourne"}
        with patch("temporal_wtc.resolve_wtc", side_effect=AssertionError("unexpected resolver call")):
            result = shift_wtc_civil_day(claim, "1")
        self.assertEqual(result["claim"], claim)
        self.assertEqual(result["derivedClaim"]["text"], "2025-10-05T09:00:00.250&Australia/Melbourne")
        self.assertEqual(result["offsetDisposition"], "knownOffsetOmitted")
        result["claim"]["text"] = "changed"
        self.assertEqual(claim["text"], "2025-10-04T09:00:00.250+10:00&Australia/Melbourne")

    def test_exact_zero_and_backward_leap_day(self):
        text = "2024-03-01T02:30:00.000-00:00&US/Eastern"
        claim = {"datatype": "wtc", "text": text}
        self.assertEqual(shift_wtc_civil_day(claim, "0")["derivedClaim"], claim)
        shifted = shift_wtc_civil_day(claim, "-1")
        self.assertEqual(shifted["offsetDisposition"], "unknownPreserved")
        self.assertEqual(shifted["derivedClaim"]["text"], "2024-02-29T02:30:00.000-00:00&US/Eastern")

    def test_scope_and_boundary_refusals_keep_original(self):
        for source, count, expected in (
            ("2025-01-01T12:00:00&UTC", "1", "unsupported_temporal_context"),
            ("2025-01-01T12:00:00Z&Etc/UTC", "1", "unsupported_temporal_anchor"),
            ("2025-01-01T12:00&Etc/UTC", "1", "incomplete_civil_fields"),
            ("2025-01T12:00:00&Etc/UTC", "1", "incomplete_civil_fields"),
            ("2025-T12:00:00&Etc/UTC", "1", "incomplete_civil_fields"),
            ("2025-13T12:00:00&Etc/UTC", "1", "malformed_wtc"),
            ("2025-01T25:00:00&Etc/UTC", "1", "malformed_wtc"),
            ("2025-01T25:00&Etc/UTC", "1", "malformed_wtc"),
            ("2025-01T09:90&Etc/UTC", "1", "malformed_wtc"),
            ("2025-01T09:00+24:00&Etc/UTC", "1", "malformed_wtc"),
            ("2025-01-01T09:&Etc/UTC", "1", "incomplete_civil_fields"),
            ("2025-01T09:&Etc/UTC", "1", "incomplete_civil_fields"),
            ("2025-01-01T09:+10:00&Etc/UTC", "1", "incomplete_civil_fields"),
            ("2025-01-01T09&Example/T09:", "1", "malformed_wtc"),
            ("2025-01T09&Example/T09:", "1", "malformed_wtc"),
            ("2025-01-01T09&Example/T09", "1", "incomplete_civil_fields"),
            ("0001-01-01T00:00:00&Etc/UTC", "-1", "target_year_out_of_range"),
            ("9999-12-31T00:00:00&Etc/UTC", "1", "target_year_out_of_range"),
            ("2025-01-01T12:00:00&Etc/UTC", "-0", "invalid_policy"),
            ("2025-01-01T12:00:00&Etc/UTC", "1" * 33, "resource_limit"),
        ):
            with self.subTest(source=source, count=count):
                claim = {"datatype": "wtc", "text": source}
                result = shift_wtc_civil_day(claim, count)
                self.assertEqual(result["diagnostic"], expected)
                self.assertEqual(result["claim"], claim)
                self.assertIsNone(result["derivedClaim"])


    def test_string_subclass_keys_are_rejected_before_comparison(self):
        class Lookalike(str):
            __hash__ = str.__hash__

            def __eq__(self, other):
                raise AssertionError("claim keys must be checked before comparison")

        claim = {Lookalike("datatype"): "wtc", "text": "2025-01-15T09:00:00&Etc/UTC"}
        self.assertEqual(shift_wtc_civil_day(claim, "1")["diagnostic"], "invalid_operand")
