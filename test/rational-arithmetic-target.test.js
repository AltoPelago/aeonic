import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

test('rational driver locates authority roots and binds the SUT cwd independently of the caller', () => {
  const repository = resolve('.');
  const folder = mkdtempSync(join(tmpdir(), 'aeonic-rational-target-'));
  try {
    mkdirSync(join(folder, 'runners'));
    writeFileSync(join(folder, 'runners/run_aeonic_rational_arithmetic.py'),
      'import argparse,json\np=argparse.ArgumentParser()\n' +
      'for key in ["manifest","specs-root","cwd","sut"]: p.add_argument("--"+key)\n' +
      'print(json.dumps(vars(p.parse_args())))\n');
    const run = args => spawnSync(process.env.PYTHON || 'python3', [join(repository, 'scripts/run-rational-arithmetic-cts.py'), ...args], {
      cwd: tmpdir(), encoding: 'utf8', env: { ...process.env, AEONIC_CTS_ROOT: folder, AEONIC_SPECS_ROOT: 'env-specs' },
    });
    const defaults = run(['--sut', 'my-adapter']);
    assert.equal(defaults.status, 0, defaults.stderr);
    assert.deepEqual(JSON.parse(defaults.stdout), {
      manifest: join(folder, 'cts/aeonic-rational-arithmetic/v1/aeonic-rational-arithmetic-cts.v1.snapshot-0.2.json'),
      specs_root: 'env-specs', cwd: repository, sut: 'my-adapter',
    });
    const next = run(['--next', '--sut', 'my-adapter']);
    assert.equal(next.status, 0, next.stderr);
    assert.equal(JSON.parse(next.stdout).manifest, join(folder, 'cts/aeonic-rational-arithmetic/v1/aeonic-rational-arithmetic-cts.v1.next.json'));
    const explicit = run(['--cts-root', folder, '--specs-root', 'explicit-specs', '--manifest', 'explicit.json', '--cwd', 'other']);
    assert.equal(explicit.status, 0, explicit.stderr);
    assert.equal(JSON.parse(explicit.stdout).manifest, 'explicit.json');
    assert.equal(JSON.parse(explicit.stdout).specs_root, 'explicit-specs');
    assert.equal(JSON.parse(explicit.stdout).cwd, 'other');
  } finally { rmSync(folder, { recursive: true, force: true }); }
});
