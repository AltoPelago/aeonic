"""Run Aeonic materialization providers against frozen 0.1 or explicit working next."""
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
RUNNER_SHA256 = "1eafd67994b2378e0dccae2ff6d84a4e76df1474bd686daa9554ea61d8aeb92a"


def main():
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument("--cts-root", type=Path,
                        default=Path(os.environ.get("AEONIC_CTS_ROOT", FAMILY / "aeonite-cts")))
    parser.add_argument("--specs-root", type=Path,
                        default=Path(os.environ.get("AEONIC_SPECS_ROOT", FAMILY / "aeonite-specs")))
    parser.add_argument("--provider", choices=("javascript", "python"), required=True)
    parser.add_argument("--integration", action="store_true", help="Run the separate elapsed shift chains")
    parser.add_argument("--next", action="store_true", help="Select working 0.2 instead of frozen 0.1")
    args = parser.parse_args()
    runner = args.cts_root / "runners/run_aeonic_temporal_wtc_elapsed_materialization.py"
    if not runner.is_file() or hashlib.sha256(runner.read_bytes()).hexdigest() != RUNNER_SHA256:
        parser.error("Expected the pinned materialization snapshot runner. Check --cts-root.")
    sut = ("node scripts/elapsed-materialization-cts.mjs" if args.provider == "javascript"
           else shlex.join([sys.executable, "scripts/elapsed-materialization-cts.py"]))
    command = [sys.executable, str(runner), "--specs-root", str(args.specs_root),
               "--cwd", str(ROOT), "--sut", sut]
    if args.integration:
        command.append("--integration")
    if args.next:
        command.append("--next")
    return subprocess.call(command)


if __name__ == "__main__":
    sys.exit(main())
