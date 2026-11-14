"""Locate the mutable civil-date CTS. No immutable temporal target exists yet."""
import argparse
import os
from pathlib import Path
import subprocess
import sys

repository = Path(__file__).resolve().parents[1]
workspace = repository.parents[1]
parser = argparse.ArgumentParser(add_help=False, allow_abbrev=False)
parser.add_argument('--cts-root', type=Path, default=Path(os.environ.get('AEONIC_CTS_ROOT', workspace/'aeonite-org/aeonite-cts')))
parser.add_argument('--specs-root', type=Path, default=Path(os.environ.get('AEONIC_TEMPORAL_SPECS_ROOT', os.environ.get('AEONIC_SPECS_ROOT', workspace/'aeonite-org/aeonite-specs'))))
selection, forwarded = parser.parse_known_args()
command = [sys.executable, str(selection.cts_root/'runners/run_aeonic_temporal_civil_date.py'),
           '--specs-root', str(selection.specs_root), '--cwd', str(repository), *forwarded]
sys.exit(subprocess.call(command))
