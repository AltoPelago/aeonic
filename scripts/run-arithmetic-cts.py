"""Locate the owning CTS runner without coupling tests to one worktree layout."""
import argparse
import os
from pathlib import Path
import subprocess
import sys

repository = Path(__file__).resolve().parents[1]
workspace = repository.parents[1]
cts = Path(os.environ.get('AEONIC_CTS_ROOT', workspace / 'aeonite-org/aeonite-cts'))
specs = Path(os.environ.get('AEONIC_SPECS_ROOT', workspace / 'aeonite-org/aeonite-specs'))
selector = argparse.ArgumentParser(add_help=False, allow_abbrev=False)
selector.add_argument('--next', action='store_true')
selection, forwarded = selector.parse_known_args()
target = 'next' if selection.next else 'snapshot-0.1'
command = [sys.executable, str(cts / 'runners/run_aeonic_arithmetic.py'),
           '--specs-root', str(specs), '--cwd', str(repository),
           '--manifest', str(cts / ('cts/aeonic-arithmetic/v1/aeonic-arithmetic-cts.v1.' + target + '.json')),
           *forwarded]
sys.exit(subprocess.call(command))
