"""Explicit mutable WTC target; no stable qualification is inferred."""
import argparse
import os
from pathlib import Path
import subprocess
import sys
repository=Path(__file__).resolve().parents[1]
parser=argparse.ArgumentParser(add_help=False,allow_abbrev=False)
parser.add_argument('--cts-root',type=Path,default=Path(os.environ.get('AEONIC_CTS_ROOT',repository.parents[2]/'aeonite-org/aeonite-cts')))
parser.add_argument('--specs-root',type=Path,default=Path(os.environ.get('AEONIC_WTC_SPECS_ROOT',os.environ.get('AEONIC_SPECS_ROOT',repository.parents[2]/'aeonite-org/aeonite-specs'))))
selection,forwarded=parser.parse_known_args()
command=[sys.executable,str(selection.cts_root/'runners/run_aeonic_temporal_wtc.py'),'--manifest',str(selection.cts_root/'cts/aeonic-temporal-wtc/v1/aeonic-temporal-wtc-cts.v1.next.json'),'--specs-root',str(selection.specs_root),'--cwd',str(repository),*forwarded]
sys.exit(subprocess.call(command))
