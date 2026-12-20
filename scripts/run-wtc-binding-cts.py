"""Select frozen WTC snapshot0.1 by default; next and custom targets are explicit."""
import argparse
import os
from pathlib import Path
import subprocess
import sys
repository=Path(__file__).resolve().parents[1]
parser=argparse.ArgumentParser(add_help=False,allow_abbrev=False)
parser.add_argument('--cts-root',type=Path,default=Path(os.environ.get('AEONIC_CTS_ROOT',repository.parents[2]/'aeonite-org/aeonite-cts')))
parser.add_argument('--specs-root',type=Path,default=Path(os.environ.get('AEONIC_WTC_SPECS_ROOT',os.environ.get('AEONIC_SPECS_ROOT',repository.parents[2]/'aeonite-org/aeonite-specs'))))
target=parser.add_mutually_exclusive_group();target.add_argument('--next',action='store_true');target.add_argument('--manifest',type=Path)
selection,forwarded=parser.parse_known_args()
manifest=selection.manifest or selection.cts_root/('cts/aeonic-temporal-wtc/v1/aeonic-temporal-wtc-cts.v1.'+('next' if selection.next else 'snapshot-0.1')+'.json')
command=[sys.executable,str(selection.cts_root/'runners/run_aeonic_temporal_wtc.py'),'--manifest',str(manifest),'--specs-root',str(selection.specs_root),'--cwd',str(repository),*forwarded]
sys.exit(subprocess.call(command))
