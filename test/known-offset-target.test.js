import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdirSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { evaluateKnownOffset, TEMPORAL_KNOWN_OFFSET_LIMITS } from '@altopelago/aeonic/temporal-known-offset';
import { LANES } from '../tools/playground/model.mjs';
const read = file => JSON.parse(readFileSync(file, 'utf8'));

test('known-offset evidence stays mutable and covers both complete independent capabilities', () => {
  assert.equal(typeof evaluateKnownOffset, 'function');
  const record = read('conformance/known-offset-working.json');
  assert.equal(record.stable_conformance_claim, false);
  assert.equal(record.target_status, 'mutable-working');
  assert.equal(LANES.offset.status, 'Working target');
  assert.deepEqual(record.resource_limits, TEMPORAL_KNOWN_OFFSET_LIMITS);
  for (const [file, hash] of Object.entries(record.implementation_files_sha256)) {
    assert.equal(createHash('sha256').update(readFileSync(file)).digest('hex'), hash, file);
  }
  for (const impl of Object.values(record.implementations)) {
    for (const [cap, file] of Object.entries(impl.reports)) {
      const r = read('conformance/' + file);
      assert.equal(r.status, 'passed'); assert.equal(r.stable_conformance_claim, false);
      assert.equal(r.target_status, 'mutable-working'); assert.equal(r.semantic_execution, true);
      assert.equal(r.complete_passing_execution, true); assert.deepEqual(r.failures, []);
      assert.equal(r.sut_executions, { all: 274, conversion: 147, relations: 135 }[cap]);
      assert.deepEqual(r.capabilities, cap === 'all' ? ['conversion', 'relations'] : [cap]);
      for (const [key, hash] of Object.entries(record.artifact_sha256)) assert.equal(r[key], hash, key);
      assert.deepEqual(r.helper_hashes, record.helper_sha256);
    }
    const c = read('conformance/' + impl.capacity_report);
    assert.equal(c.status, 'passed'); assert.equal(c.checks, 19); assert.equal(c.covered_dimensions.length, 9);
    assert.equal(c.stable_conformance_claim, false); assert.deepEqual(c.defaults, TEMPORAL_KNOWN_OFFSET_LIMITS);
    assert.equal(c.calibrator_sha256, record.calibrator_sha256);
  }
});

test('known-offset driver selects the owning mutable runner and forwards roots, capability and provider arguments', () => {
  const repository = resolve('.'), folder = mkdtempSync(join(tmpdir(), 'aeonic-offset-driver-'));
  try {
    const stub = 'import argparse,json\np=argparse.ArgumentParser()\nfor k in ["manifest","specs-root","cwd","sut","capability-set"]:p.add_argument("--"+k)\nprint(json.dumps(vars(p.parse_args())))\n';
    for (const name of ['env', 'explicit']) {
      mkdirSync(join(folder, name, 'runners'), { recursive: true });
      writeFileSync(join(folder, name, 'runners/run_aeonic_temporal_known_offset.py'), stub);
    }
    const invoke = (args, env = {}) => {
      const r = spawnSync(process.env.PYTHON || 'python3', [join(repository, 'scripts/run-temporal-known-offset-cts.py'), ...args], {
        cwd: tmpdir(), encoding: 'utf8', env: { ...process.env, AEONIC_CTS_ROOT: join(folder, 'env'), AEONIC_SPECS_ROOT: 'legacy', AEONIC_KNOWN_OFFSET_SPECS_ROOT: 'offset', ...env },
      });
      assert.equal(r.status, 0, r.stderr); return JSON.parse(r.stdout);
    };
    assert.deepEqual(invoke(['--sut', 'adapter --literal "x y"', '--capability-set', 'conversion']), {
      manifest: join(folder, 'env/cts/aeonic-temporal-known-offset/v1/aeonic-temporal-known-offset-cts.v1.next.json'), specs_root: 'offset', cwd: repository, sut: 'adapter --literal "x y"', capability_set: 'conversion',
    });
    assert.match(invoke(['--next']).manifest, /\.next\.json$/u);
    const explicit = invoke(['--cts-root', join(folder, 'explicit'), '--specs-root', 'selected-specs', '--cwd', 'provider']);
    assert.equal(explicit.manifest, join(folder, 'explicit/cts/aeonic-temporal-known-offset/v1/aeonic-temporal-known-offset-cts.v1.next.json'));
    assert.equal(explicit.specs_root, 'selected-specs'); assert.equal(explicit.cwd, 'provider');
    assert.equal(invoke([], { AEONIC_KNOWN_OFFSET_SPECS_ROOT: undefined }).specs_root, 'legacy');
    assert.equal(invoke(['--manifest', 'selected.json']).manifest, 'selected.json');
  } finally { rmSync(folder, { recursive: true, force: true }); }
});
