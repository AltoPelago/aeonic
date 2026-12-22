"""Run a string provider against the mutable working lane."""

import argparse
import os
from pathlib import Path
import shlex
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
FAMILY = ROOT.parent.parent.parent / "aeonite-org"


def main():
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument(
        "--cts-root",
        type=Path,
        default=Path(os.environ.get("AEONIC_CTS_ROOT", FAMILY / "aeonite-cts")),
    )
    parser.add_argument(
        "--specs-root",
        type=Path,
        default=Path(os.environ.get("AEONIC_SPECS_ROOT", FAMILY / "aeonite-specs")),
    )
    parser.add_argument("--provider", choices=("javascript", "python"), required=True)
    args = parser.parse_args()
    runner = args.cts_root.resolve() / "runners/run_aeonic_string.py"
    sut = (
        "node scripts/string-cts.mjs"
        if args.provider == "javascript"
        else shlex.join([sys.executable, "implementations/python/string_operations.py"])
    )
    return subprocess.call(
        [
            sys.executable,
            str(runner),
            "--specs-root",
            str(args.specs_root.resolve()),
            "--sut",
            sut,
            "--cwd",
            str(ROOT),
        ]
    )


if __name__ == "__main__":
    sys.exit(main())
