"""Locate the owning CTS runner without coupling tests to one worktree layout."""
import os
from pathlib import Path
import subprocess
import sys

repository = Path(__file__).resolve().parents[1]
workspace = repository.parents[1]
cts = Path(os.environ.get('AEONIC_CTS_ROOT', workspace / 'aeonite-org/aeonite-cts'))
specs = Path(os.environ.get('AEONIC_SPECS_ROOT', workspace / 'aeonite-org/aeonite-specs'))
command = [sys.executable, str(cts / 'runners/run_aeonic_arithmetic.py'),
           '--specs-root', str(specs), '--cwd', str(repository),
           '--manifest', str(cts / 'cts/aeonic-arithmetic/v1/aeonic-arithmetic-cts.v1.snapshot-0.1.json'),
           *sys.argv[1:]]
sys.exit(subprocess.call(command))
