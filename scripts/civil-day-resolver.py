"""Integration-only projection using the existing Python Sun-dial resolver."""
from datetime import date
import json
from pathlib import Path
import runpy
import sys
from tempfile import TemporaryDirectory

helpers = runpy.run_path(str(Path(__file__).with_name("run-wtc-zone-resolution-cts.py")))
from temporal_wtc import Authority, AuthorityPin, resolve_wtc, offset_seconds

digest = "11810413345fc7805017e27ea9fa4885fd74cd61b2911711ad038f5d28d71474"
envelope = json.load(sys.stdin)
fixture, policy = envelope["fixture"], envelope["policy"]
pin = dict(provider="iana:tzdb", release="2025b", sha256=digest,
           coverage={"from": "2025-01-01", "untilExclusive": "2026-01-01"})
if (envelope["lane"] != "aeonic-temporal-wtc-civil-day-integration" or fixture["operation"] != "resolve"
        or policy != dict(profile="aeon.wtc.zone-resolution.v1", authority=pin, clockInterpretation="directUTC",
                          conflictAuthority="reject", disambiguation="preserve", gapPolicy="preserveClaim")):
    raise ValueError("Unsupported integration policy")
archive = Path(sys.argv[1]).resolve()
helpers["pinned"](archive, digest)
with TemporaryDirectory() as tmp:
    lookup = helpers["compile_zones"](archive, "2025b", Path(tmp) / "tz")
    authority = Authority(AuthorityPin(pin["provider"], pin["release"], digest),
                          date(2025, 1, 1), date(2026, 1, 1), lookup)
    assessment = resolve_wtc(fixture["claim"]["text"], authority).as_dict()


def project(candidate):
    if candidate is None:
        return None
    instant = candidate["instant"][:-1]
    if "." in instant:
        instant = instant.rstrip("0").rstrip(".")
    return dict(instant=instant + "Z", offsetSeconds=str(offset_seconds(candidate["offset"])))


mapping = assessment["zoneMapping"]
result = dict(claim=dict(datatype="wtc", text=assessment["claim"]), cardinality=mapping["cardinality"],
              candidates=list(map(project, mapping["candidates"])), selected=project(assessment["selected"]),
              disposition=assessment["disposition"])
print(json.dumps(dict(ok=True, warnings=[], errors=[], result=result)))
