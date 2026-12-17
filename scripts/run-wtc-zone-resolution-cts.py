#!/usr/bin/env python3
"""Replay the draft shared WTC target using the Aeonic Python operation."""
import argparse
from collections import Counter
from dataclasses import replace
from datetime import date, datetime, timezone
from hashlib import sha256
import json
from pathlib import Path
import re
import subprocess
import sys
import tarfile
from tempfile import TemporaryDirectory
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "implementations/python"))
from temporal_wtc import (  # noqa: E402
    Authority, AuthorityPin, Policies, Zone, assess_leap_fixture,
    export_wtc, materialize_gap, observe_gp, resolve_wtc,
)

CTS_REVISION = "0b923809b1f61b31835a747262655fe489f10ca9"
SUN_DIAL_CTS_REVISION = "68ef90318c79524c63202223ea4d2f1652a92381"
SUN_DIAL_MANIFEST_HASH = "3a39503736f587be4a7cf22a2fcaa8dc15298321b59c92730cb6cc93cd75a0ea"
MANIFEST_HASH = "94d01e14eae34eb58102a25b2404d362aaeb234f3cc4afe69260cb281edd454f"
REGIONS = ("africa", "antarctica", "asia", "australasia", "europe", "northamerica",
           "southamerica", "etcetera", "backward")
ZONE_NAME = re.compile(r"[A-Za-z0-9_+.-]+(?:/[A-Za-z0-9_+.-]+)*")


def demand(condition, message):
    if not condition:
        raise ValueError(message)


def pinned(path, digest):
    blob = path.read_bytes()
    demand(sha256(blob).hexdigest() == digest, f"Fixture hash mismatch: {path.name}")
    return blob


def compile_zones(archive, release, destination):
    destination.mkdir()
    compiled = destination / "zoneinfo"
    links = {}
    with tarfile.open(archive, "r:gz") as bundle:
        for name in (*REGIONS, "version"):
            item = bundle.getmember(name)
            demand(item.isfile(), f"Expected regular tzdb source entry: {name}")
            with bundle.extractfile(item) as source:
                raw = source.read()
            if name == "version":
                demand(raw.decode().strip() == release, "Archive release mismatch")
            else:
                for line in raw.decode().splitlines():
                    columns = line.partition("#")[0].split()
                    if columns and columns[0] == "Link":
                        links[columns[2]] = columns[1]
                (destination / name).write_bytes(raw)
    subprocess.run(["zic", "-d", str(compiled), *REGIONS], cwd=destination, check=True,
                   stdout=subprocess.DEVNULL)
    cache = {}

    def lookup(name):
        if not ZONE_NAME.fullmatch(name) or any(part in (".", "..") for part in name.split("/")):
            return None
        if name not in cache:
            filename = (compiled / name).resolve()
            if not filename.is_relative_to(compiled.resolve()) or not filename.is_file():
                return None
            with filename.open("rb") as raw:
                cache[name] = Zone(ZoneInfo.from_file(raw, key=name), links.get(name))
        return cache[name]

    return lookup


def load_fixture(cts_root, scratch, sun_dial=False):
    root = cts_root / "cts/wtc-zone-resolution/v1"
    name, digest = (("wtc-zone-resolution-cts.v1.sun-dial.next.json", SUN_DIAL_MANIFEST_HASH)
                    if sun_dial else ("wtc-zone-resolution-cts.v1.next.json", MANIFEST_HASH))
    manifest = json.loads(pinned(root / name, digest))
    entry, = manifest["suites"]
    suite_bytes = pinned(root / entry["file"], entry["content_sha256"])
    suite = json.loads(suite_bytes)
    assets = {entry["id"]: entry for entry in manifest["assets"]}
    authorities = {}
    for release, pin in suite["authorityInputs"].items():
        asset = assets[release]
        demand(asset["content_sha256"] == pin["sha256"] and pin["release"] == release,
               f"Mismatched authority pin: {release}")
        archive = root / asset["file"]
        pinned(archive, pin["sha256"])
        identity = AuthorityPin(pin["id"], release, pin["sha256"])
        authorities[release] = (identity, compile_zones(archive, release, scratch / release))
    leap_asset = assets.get("ietf:leap-seconds.list@2017-01-01-fixture")
    leap = json.loads(pinned(root / leap_asset["file"], leap_asset["content_sha256"])) if leap_asset else None
    return suite, authorities, leap, entry["content_sha256"]


def transport_cases(tests, aeon_typescript, gp_schema):
    vectors = [case for case in tests if case["operation"] == "transport"]
    result = subprocess.run(
        ["node", str(ROOT / "scripts/wtc-transport-cts.mjs"), str(aeon_typescript), str(gp_schema)],
        input=json.dumps(vectors), capture_output=True, text=True, check=True,
    )
    value = json.loads(result.stdout)
    demand(set(value["results"]) == {case["id"] for case in vectors}, "Transport coverage mismatch")
    root = aeon_typescript.resolve()
    included = {".js", ".mjs", ".cjs", ".json", ".wasm"}
    files = sorted(
        file for package in (root / "packages").iterdir()
        if package.is_dir() and not package.is_symlink()
        for file in (package / "dist").rglob("*")
        if file.is_file() and not file.is_symlink() and file.suffix in included
    )
    digest = sha256()
    for file in files:
        artifact = [file.relative_to(root).as_posix(), sha256(file.read_bytes()).hexdigest()]
        digest.update((json.dumps(artifact, ensure_ascii=False, separators=(",", ":")) + "\n").encode())
    value["transport"]["workspaceDist"] = {"sha256": digest.hexdigest(), "files": len(files)}
    return value["results"], value["transport"]


def claim_facts(value):
    body, _, name = value.partition("&")
    offset = re.search(r"(Z|[+-][0-9]{2}:[0-9]{2})$", body)
    return {"authoredOffset": offset[1] if offset else None, "authoredZone": name or None}


def run_case(case, suite, authorities, leap, transported):
    operation, request = case["operation"], case["input"]
    source = request.get("claim")
    lookups = 0
    default = suite["defaults"]
    overrides = request.get("trustedOverrides", {})
    policy = Policies(
        conflict=overrides.get("conflictAuthority", default["conflictAuthority"]),
        overlap=overrides.get("disambiguation", default["disambiguation"]),
        gap=overrides.get("gapPolicy", default["gapPolicy"]),
        clock=request.get("clockInterpretation", default["clockInterpretation"]),
    )

    def authority_for(release, coverage=None):
        if release not in authorities:
            return None
        pin, lookup = authorities[release]
        coverage = coverage or request.get("authorityCoverage", default["authorityCoverage"])

        def counted(name):
            nonlocal lookups
            lookups += 1
            zone = lookup(name)
            evidence = request.get("authorityEvidence")
            if zone is not None and evidence == "withholdPreTransitionInterval":
                cutoff = datetime(2025, 4, 5, 16, tzinfo=timezone.utc)
                post_transition = cutoff.astimezone(zone.rules).utcoffset()
                demand(post_transition and post_transition.total_seconds() == 36000,
                       "Expected Melbourne post-transition offset")
                zone = replace(zone, rules=timezone(post_transition), evidence_from=cutoff,
                               evidence_until=datetime(2025, 4, 7, tzinfo=timezone.utc))
            elif evidence is not None and evidence != "withholdPreTransitionInterval":
                raise ValueError(f"Unsupported authority evidence mode: {evidence}")
            return zone

        return Authority(pin, date.fromisoformat(coverage["from"]),
                         date.fromisoformat(coverage["untilExclusive"])
                         if coverage["untilExclusive"] is not None else None,
                         counted)

    release = request.get("authority", default["authority"])
    authority = authority_for(release)

    def resolve(value, selected):
        resolution = resolve_wtc(value, selected, policy)
        observed = resolution.as_dict()
        demand(observed["claim"] == value, "Source claim changed")
        if observed["authorityAssessment"] != "unresolved":
            demand(selected and observed["authority"] == selected.pin.as_dict(), "Wrong authority provenance")
        return resolution

    if operation == "resolve":
        observed = (observe_gp(source) if request.get("invoke") is False
                    else resolve(source, authority).as_dict())
        demand(observed["claim"] == source, "Source claim changed")
        return dict(observed, authorityLookups=lookups)
    if operation == "materialize":
        if "sourceProfile" in request:
            prior = assess_leap_fixture(source, leap)
            demand(prior["authority"] == request["sourceAuthority"] and
                   prior["authorityAssessment"] == "contradicted" and
                   prior["zoneMapping"] == {"cardinality": "zero", "candidates": []},
                   "Leap fixture did not produce an authority-contradicted zero mapping")
        else:
            prior = resolve(source, authority)
        materialization_authority = authority_for(request.get("materializationAuthority", release),
                                                  request.get("materializationAuthorityCoverage"))
        demand(request.get("allowReassessment", False) is False, "Only bound assessments are supported")
        before = json.loads(json.dumps(prior)) if isinstance(prior, dict) else prior.as_dict()
        observed = materialize_gap(prior, request["gapPolicy"], request.get("targetFractionDigits"),
                                   materialization_authority)
        after = prior if isinstance(prior, dict) else prior.as_dict()
        observed["assessmentUnchanged"] = before == after
        demand(observed["claim"] == source, "Materialization changed the source claim")
        provenance_required = "resultAuthority" in case["expected"] or observed.get("authority") is not None
        if provenance_required:
            demand(authority and observed.get("authority") == authority.pin.as_dict(),
                   "Materialization lost or changed the assessed authority")
        return observed
    if operation == "compare-authorities":
        results = []
        for item in request["authorities"]:
            observed = resolve(source, authority_for(item)).as_dict()
            results.append({"release": observed["authority"]["release"], "selected": observed["selected"]})
        return dict(results=results, interpretationMismatch=len({json.dumps(r["selected"], sort_keys=True)
                                                                  for r in results}) > 1)
    if operation == "compare-zones":
        def offsets(reading):
            return [resolve(f"{reading}&{name}", authority).as_dict()["selected"]["offset"] for name in request["zones"]]

        winter = offsets(request["winter"])
        summer = offsets(request["summer"])
        same_offset = len(set(winter)) == 1
        equivalent = False if not same_offset or len(set(summer)) > 1 else None
        return dict(winterOffsets=winter, summerOffsets=summer, sameOffsetAtSample=same_offset, equivalent=equivalent)
    if operation == "transport":
        observed = transported[case["id"]]
        demand("failure" not in observed, observed.get("failure", "Transport failed"))
        return observed
    if operation == "export":
        result = export_wtc(resolve(source, authority), request["target"], allow_lossy=request["allowLossyExport"],
                            maximum_digits=request.get("targetFractionDigits"))
        demand(result["claim"] == source, "Export changed the source claim")
        if "outbound" not in result:
            return result
        outbound = json.loads(json.dumps(result["outbound"]))
        envelope = json.loads(json.dumps(result["envelope"]))
        demand(envelope["authoredClaim"] == source and envelope["authority"] == authority.pin.as_dict(),
               "Source envelope lost the original claim or authority")
        return dict(result, value=outbound["value"], retainedInEnvelope=list(envelope),
                    targetFacts=dict(claim_facts(outbound["value"]), authority=outbound.get("authority")))
    raise ValueError(f"Unsupported operation: {operation}")


def project_assertions(expected, observed, path):
    """Return exactly the checked result projection, with missing values rejected."""
    if isinstance(expected, dict):
        demand(isinstance(observed, dict), f"{path}: expected object")
        projected = {}
        for key, value in expected.items():
            demand(key in observed, f"{path}.{key}: missing")
            projected[key] = project_assertions(value, observed[key], f"{path}.{key}")
        return projected
    if isinstance(expected, list):
        demand(isinstance(observed, list) and len(expected) == len(observed), f"{path}: wrong array length")
        return [project_assertions(a, b, f"{path}[{i}]") for i, (a, b) in enumerate(zip(expected, observed))]
    demand(type(observed) is type(expected) and observed == expected,
           f"{path}: expected {expected!r}, got {observed!r}")
    return observed


def compare_tonics(path, report):
    peer_bytes = path.read_bytes()
    peer = json.loads(peer_bytes)
    demand(peer["ctsCommit"] == report["ctsCommit"] and peer["authorities"] == report["authorities"],
           "Tonics CTS or authority pins differ")
    peer_transport = peer.get("transportArtifacts")
    own_transport = report["transport"]
    if own_transport is None:
        demand(peer_transport is None and peer["suiteSha256"] == report["suiteSha256"],
               "Tonics suite or transport selection differs")
        demand(all("observed" in row for row in peer["results"] if row["status"] == "pass"),
               "Sun-dial parity requires checked observations for every peer pass")
    else:
        demand(peer_transport and peer["gpSchemaSha256"] == own_transport["gpSchemaSha256"] and
               peer_transport["checkoutHead"] == own_transport["checkoutHead"] and
               peer_transport["workspaceDist"] == own_transport["workspaceDist"],
               "Tonics GP schema or AEON transport build differs")
    ours = {row["id"]: row for row in report["results"]}
    theirs = {row["id"]: row for row in peer["results"]}
    demand(len(theirs) == len(peer["results"]) and ours.keys() == theirs.keys(), "Tonics case selection differs")
    peer_passes = [row for row in theirs.values() if row["status"] == "pass"]
    captures = sum("observed" in row for row in peer_passes)
    mode = "verdicts" if not captures else "asserted-fields" if captures == len(peer_passes) else "partial-asserted-fields"
    differences = []
    observed_compared = 0
    for case_id, own in ours.items():
        other = theirs[case_id]
        if other["status"] != own["status"]:
            differences.append({"id": case_id, "detail": "verdict differs"})
        elif captures and own["status"] == "pass":
            try:
                peer_values = other.get("observed")
                demand(isinstance(peer_values, dict), f"{case_id}: missing peer observation")
                observed_compared += 1
                project_assertions(own["observed"], peer_values, case_id)
            except ValueError as error:
                differences.append({"id": case_id, "detail": str(error)})
    return dict(tonicsRevision=peer["implementationRevision"], tonicsDirty=peer["dirty"], mode=mode,
                compared=len(ours), observedCompared=observed_compared, differences=differences,
                peerReportSha256=sha256(peer_bytes).hexdigest())


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cts-root", required=True, type=Path)
    parser.add_argument("--aeon-typescript", type=Path)
    parser.add_argument("--gp-schema", type=Path)
    parser.add_argument("--sun-dial", action="store_true", help="Replay the separate Sun-dial boundary suite")
    parser.add_argument("--tonics-report", type=Path)
    args = parser.parse_args()
    with TemporaryDirectory(prefix="aeonic-wtc-cts-") as temp:
        suite, authorities, leap, suite_digest = load_fixture(args.cts_root, Path(temp), args.sun_dial)
        tests = suite["tests"]
        demand(len({case["id"] for case in tests}) == len(tests), "Duplicate case ID")
        if args.sun_dial:
            demand(args.aeon_typescript is None and args.gp_schema is None, "Sun-dial has no transport cases")
            transported, transport = {}, None
        else:
            demand(args.aeon_typescript and args.gp_schema, "The WTC transport suite requires both transport inputs")
            transported, transport = transport_cases(tests, args.aeon_typescript, args.gp_schema)
        results = []
        for case in tests:
            try:
                actual = run_case(case, suite, authorities, leap, transported)
                observed = project_assertions(case["expected"], actual, case["id"])
                if ((case["operation"] == "resolve" and actual.get("authorityAssessment") != "unresolved")
                        or (case["operation"] == "materialize" and "resultAuthority" in case["expected"])):
                    observed["authority"] = actual["authority"]
                results.append(dict(id=case["id"], status="pass", observed=observed))
            except (ValueError, KeyError) as error:
                results.append(dict(id=case["id"], status="fail", detail=str(error)))

    counts = Counter(row["status"] for row in results)
    def git(*args):
        return subprocess.check_output(["git", "-C", str(ROOT), *args], text=True).strip()

    report = dict(ctsCommit=SUN_DIAL_CTS_REVISION if args.sun_dial else CTS_REVISION, suiteSha256=suite_digest, implementation="aeonic-python-zoneinfo",
                  implementationRevision=git("rev-parse", "HEAD"), dirty=bool(git("status", "--porcelain")),
                  authorities=[pin.as_dict() for pin, _ in authorities.values()], transport=transport,
                  python=sys.version.split()[0], counts={k: counts[k] for k in ("pass", "fail")}, results=results)
    if args.tonics_report:
        report["comparison"] = compare_tonics(args.tonics_report, report)
    print(json.dumps(report, indent=2))
    return int(bool(counts["fail"] or report.get("comparison", {}).get("differences")))


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (OSError, ValueError, subprocess.SubprocessError, tarfile.TarError) as error:
        print(f"WTC CTS failed: {error}", file=sys.stderr)
        if getattr(error, "stderr", None):
            print(error.stderr, file=sys.stderr)
        sys.exit(1)
