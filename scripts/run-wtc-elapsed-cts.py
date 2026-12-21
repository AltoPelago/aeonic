"""Run Aeonic elapsed providers against frozen 0.1 or explicit working next."""
import argparse
import hashlib
import os
from pathlib import Path
import shlex
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
# Accept sibling checkouts and the standard AEON family workspace layout.
FAMILY = next((p / "aeonite-org" for p in ROOT.parents
               if (p / "aeonite-org" / "aeonite-cts").is_dir()), ROOT.parent)
RUNNER_SHA256 = "c7e4bf43b617b9e33ccd7678bc42cdaecc8e9cd7a95ac2821b19a93df0ec1340"


def main():
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument("--cts-root", type=Path,
                        default=Path(os.environ.get("AEONIC_CTS_ROOT", FAMILY / "aeonite-cts")))
    parser.add_argument("--specs-root", type=Path,
                        default=Path(os.environ.get("AEONIC_SPECS_ROOT", FAMILY / "aeonite-specs")))
    parser.add_argument("--provider", choices=("javascript", "python"), required=True)
    parser.add_argument("--next", action="store_true", help="Run the mutable target")
    args = parser.parse_args()
    runner = args.cts_root / "runners/run_aeonic_temporal_wtc_elapsed.py"
    # A pre-snapshot dispatcher defaults to mutable tests. Pin both selections.
    if not runner.is_file() or hashlib.sha256(runner.read_bytes()).hexdigest() != RUNNER_SHA256:
        parser.error("Expected the pinned elapsed snapshot runner. Check --cts-root.")
    sut = ("node scripts/elapsed-cts.mjs" if args.provider == "javascript"
           else shlex.join([sys.executable, "scripts/elapsed-cts.py"]))
    command = [sys.executable, str(runner), "--specs-root", str(args.specs_root),
               "--cwd", str(ROOT), "--sut", sut]
    if args.next:
        command.append("--next")
    return subprocess.call(command)


if __name__ == "__main__":
    sys.exit(main())
