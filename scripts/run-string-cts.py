"""Run a string provider against frozen 0.1 or explicit working 0.2."""

import argparse
import hashlib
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
    parser.add_argument(
        "--next", action="store_true", help="Use working 0.2 instead of frozen 0.1"
    )
    args = parser.parse_args()
    runner = args.cts_root.resolve() / "runners/run_aeonic_string.py"
    # The earlier working-only runner also accepted the default command.
    # Check the reviewed runner before starting a frozen execution.
    if not runner.is_file():
        parser.error(f"Missing string CTS runner at {runner}")
    if not args.next and hashlib.sha256(runner.read_bytes()).hexdigest() != (
        "b2eccb4996ffd77c0435cd33c0ada0189243dc722ce52adc1f89c5d03f5df081"
    ):
        parser.error(
            "Frozen string runner mismatch. Use the CTS revision in .github/workflows/string.yml"
        )
    sut = (
        "node scripts/string-cts.mjs"
        if args.provider == "javascript"
        else shlex.join([sys.executable, "implementations/python/string_operations.py"])
    )
    return subprocess.call(
        [
            sys.executable,
            str(runner),
            *(["--next"] if args.next else []),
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
