import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

test('arithmetic wrapper pins snapshot 0.1 while allowing an explicit target override', () => {
  const folder = mkdtempSync(join(tmpdir(), 'aeonic-target-'));
  try {
    mkdirSync(join(folder, 'runners'));
    // A deliberately different runner default catches accidental reliance on
    // whichever default a future sibling CTS checkout happens to select.
    writeFileSync(join(folder, 'runners/run_aeonic_arithmetic.py'),
      'import argparse\np=argparse.ArgumentParser()\np.add_argument("--manifest",default="future-default")\np.add_argument("--specs-root")\np.add_argument("--cwd")\nprint(p.parse_args().manifest)\n');
    const run = (args) => spawnSync('python3', ['scripts/run-arithmetic-cts.py', ...args], {
      encoding: 'utf8', env: { ...process.env, AEONIC_CTS_ROOT: folder },
    });
    const defaultRun = run([]);
    assert.equal(defaultRun.status, 0, defaultRun.stderr);
    assert.equal(defaultRun.stdout.trim(), join(folder, 'cts/aeonic-arithmetic/v1/aeonic-arithmetic-cts.v1.snapshot-0.1.json'));
    const nextRun = run(['--next']);
    assert.equal(nextRun.status, 0, nextRun.stderr);
    assert.equal(nextRun.stdout.trim(), join(folder, 'cts/aeonic-arithmetic/v1/aeonic-arithmetic-cts.v1.next.json'));
    const override = run(['--next', '--manifest', 'explicit-next.json']);
    assert.equal(override.status, 0, override.stderr);
    assert.equal(override.stdout.trim(), 'explicit-next.json');
  } finally { rmSync(folder, { recursive: true, force: true }); }
});
