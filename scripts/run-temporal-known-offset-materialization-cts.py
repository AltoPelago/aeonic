"""Locate frozen known-offset materialization CTS by default; mutable next is explicit."""
import argparse
import os
from pathlib import Path
import subprocess
import sys
repository=Path(__file__).resolve().parents[1]
workspace=repository.parents[1]
parser=argparse.ArgumentParser(add_help=False,allow_abbrev=False)
parser.add_argument('--cts-root',type=Path,default=Path(os.environ.get('AEONIC_CTS_ROOT',workspace/'aeonite-org/aeonite-cts')))
parser.add_argument('--specs-root',type=Path,default=Path(os.environ.get('AEONIC_KNOWN_OFFSET_MATERIALIZATION_SPECS_ROOT',os.environ.get('AEONIC_SPECS_ROOT',workspace/'aeonite-org/aeonite-specs'))))
parser.add_argument('--next',action='store_true')
selection,forwarded=parser.parse_known_args()
target='next' if selection.next else 'snapshot-0.1'
manifest=selection.cts_root/('cts/aeonic-temporal-known-offset-materialization/v1/aeonic-temporal-known-offset-materialization-cts.v1.'+target+'.json')
command=[sys.executable,str(selection.cts_root/'runners/run_aeonic_temporal_known_offset_materialization.py'),'--manifest',str(manifest),'--specs-root',str(selection.specs_root),'--cwd',str(repository),*forwarded]
sys.exit(subprocess.call(command))
