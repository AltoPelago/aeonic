from copy import deepcopy
import importlib.util
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

runner_path = Path(__file__).resolve().parents[2] / "scripts/run-wtc-zone-resolution-cts.py"
spec = importlib.util.spec_from_file_location("wtc_capsule", runner_path)
runner = importlib.util.module_from_spec(spec)
spec.loader.exec_module(runner)


class PeerComparisonTests(unittest.TestCase):
    def setUp(self):
        results = [dict(id=name, status="pass", observed={"offset": "+11:00"}) for name in ("a", "b", "c")]
        stamp = {"checkoutHead": "build-tree", "workspaceDist": {"sha256": "artifact"}}
        self.own = dict(ctsCommit="cts", authorities=[], results=results,
                        transport=dict(stamp, gpSchemaSha256="schema"))
        self.peer = dict(ctsCommit="cts", authorities=[], results=deepcopy(results), gpSchemaSha256="schema",
                         transportArtifacts=stamp, dirty=False, implementationRevision="peer")

    def compare(self):
        with TemporaryDirectory() as directory:
            path = Path(directory) / "tonics.json"
            path.write_text(json.dumps(self.peer))
            return runner.compare_tonics(path, self.own)

    def test_peer_verdict_only_report_remains_supported(self):
        for row in self.peer["results"]:
            del row["observed"]
        self.assertEqual(self.compare()["mode"], "verdicts")
        self.assertEqual(self.compare()["differences"], [])

    def test_failed_peer_case_does_not_hide_an_independent_value_difference(self):
        self.peer["results"][0]["observed"]["offset"] = "+10:00"
        self.peer["results"][1] = {"id": "b", "status": "fail"}
        compared = self.compare()
        self.assertEqual(compared["mode"], "asserted-fields")
        self.assertEqual(compared["observedCompared"], 2)
        self.assertEqual([row["id"] for row in compared["differences"]], ["a", "b"])

    def test_partial_capture_reports_both_wrong_and_missing_observations(self):
        self.peer["results"][0]["observed"]["offset"] = "+10:00"
        del self.peer["results"][1]["observed"]
        compared = self.compare()
        self.assertEqual(compared["mode"], "partial-asserted-fields")
        self.assertEqual([row["id"] for row in compared["differences"]], ["a", "b"])
