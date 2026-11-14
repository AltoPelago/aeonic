"""Locate frozen rational CTS by default; mutable next is an explicit opt-in."""
import argparse
import os
from pathlib import Path
import subprocess
import sys

repository = Path(__file__).resolve().parents[1]
workspace = repository.parents[1]
selector = argparse.ArgumentParser(add_help=False, allow_abbrev=False)
selector.add_argument("--cts-root", type=Path, default=Path(os.environ.get("AEONIC_CTS_ROOT", workspace / "aeonite-org/aeonite-cts")))
selector.add_argument("--specs-root", type=Path, default=Path(os.environ.get("AEONIC_SPECS_ROOT", workspace / "aeonite-org/aeonite-specs")))
selector.add_argument('--next', action='store_true')
selection, forwarded = selector.parse_known_args()
target = 'next' if selection.next else 'snapshot-0.2'
runner = selection.cts_root / "runners/run_aeonic_rational_arithmetic.py"
manifest = selection.cts_root / ("cts/aeonic-rational-arithmetic/v1/aeonic-rational-arithmetic-cts.v1." + target + ".json")
command = [sys.executable, str(runner), "--specs-root", str(selection.specs_root),
           "--cwd", str(repository), "--manifest", str(manifest), *forwarded]
sys.exit(subprocess.call(command))
