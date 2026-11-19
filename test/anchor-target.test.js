import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdirSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { TEMPORAL_CIVIL_ANCHOR_LIMITS } from '@altopelago/aeonic/temporal-civil-anchor';
import { LANES } from '../tools/playground/model.mjs';

const read = file => JSON.parse(readFileSync(file, 'utf8'));
test('anchoring snapshot claim pins complete genuine reports separately from next and capacity', () => {
  const claim = read('conformance/anchor-claims.json');
  assert.equal(claim.target, 'aeonic-temporal-civil-anchor-cts-v1-snapshot-0.1');
  assert.equal(claim.specification_snapshot_id, 'aeonic-temporal-civil-anchor-specs-v1-snapshot-0.1');
  assert.equal(claim.stable_conformance_claim, true);
  assert.equal(claim.target_status, 'immutable-local');
  assert.deepEqual(claim.capabilities, ['Aeonic.Operations.Temporal.CivilAnchor']);
  assert.deepEqual(claim.resource_limits, TEMPORAL_CIVIL_ANCHOR_LIMITS);
  assert.equal(LANES.anchor.status, 'Snapshot 0.1');
  for (const [file, hash] of Object.entries(claim.implementation_files_sha256)) {
    assert.equal(createHash('sha256').update(readFileSync(file)).digest('hex'), hash, file);
  }
  for (const impl of Object.values(claim.implementations)) {
    for (const [key, frozen] of [['report', true], ['mutable_report', false]]) {
      const report = read('conformance/' + impl[key]);
      assert.equal(report.status, 'passed');
      assert.equal(report.stable_conformance_claim, frozen);
      assert.equal(report.target, frozen ? claim.target : claim.mutable_target.target);
      assert.equal(report.target_status, frozen ? 'immutable-local' : 'mutable-working');
      assert.equal(report.semantic_execution, true);
      assert.equal(report.complete_passing_execution, true);
      assert.equal(report.operation_cases, 234);
      assert.equal(report.sut_executions, 234); assert.equal(report.assertions, 234);
      assert.equal(report.capability, claim.capabilities[0]);
      assert.deepEqual(report.failures, []);
      assert.deepEqual(report.resource_limits, claim.resource_limits);
      assert.deepEqual(report.helper_hashes, claim.helper_sha256);
      for (const [field, hash] of Object.entries(frozen ? claim.artifact_sha256 : claim.mutable_target.artifact_sha256)) assert.equal(report[field], hash, field);
    }
    const capacity = read('conformance/' + impl.capacity_report);
    assert.equal(capacity.status, 'passed'); assert.equal(capacity.checks, 26);
    assert.equal(capacity.stable_conformance_claim, false);
    assert.deepEqual(capacity.defaults, claim.resource_limits);
    assert.equal(capacity.calibrator_sha256, claim.calibrator_sha256);
  }
  assert.equal(read('conformance/anchor-working.json').stable_conformance_claim, false);
});

test('anchoring driver selects frozen by default and forwards explicit next, roots and provider arguments', () => {
  const repository = resolve('.'), folder = mkdtempSync(join(tmpdir(), 'aeonic-anchor-driver-'));
  try {
    const stub = 'import argparse,json\np=argparse.ArgumentParser()\nfor k in ["manifest","specs-root","cwd","sut"]:p.add_argument("--"+k)\nprint(json.dumps(vars(p.parse_args())))\n';
    for (const name of ['env', 'explicit']) {
      mkdirSync(join(folder, name, 'runners'), { recursive: true });
      writeFileSync(join(folder, name, 'runners/run_aeonic_temporal_civil_anchor.py'), stub);
    }
    const invoke = (args, env = {}) => {
      const result = spawnSync(process.env.PYTHON || 'python3', [join(repository, 'scripts/run-temporal-civil-anchor-cts.py'), ...args], {
        cwd: tmpdir(), encoding: 'utf8', env: { ...process.env, AEONIC_CTS_ROOT: join(folder, 'env'), AEONIC_SPECS_ROOT: 'legacy', AEONIC_ANCHOR_SPECS_ROOT: 'anchor', ...env },
      });
      assert.equal(result.status, 0, result.stderr); return JSON.parse(result.stdout);
    };
    assert.deepEqual(invoke(['--sut', 'adapter --literal "x y"']), {
      manifest: join(folder, 'env/cts/aeonic-temporal-civil-anchor/v1/aeonic-temporal-civil-anchor-cts.v1.snapshot-0.1.json'), specs_root: 'anchor', cwd: repository, sut: 'adapter --literal "x y"',
    });
    assert.match(invoke(['--next']).manifest, /\.next\.json$/u);
    const explicit = invoke(['--cts-root', join(folder, 'explicit'), '--specs-root', 'explicit-specs', '--cwd', 'provider']);
    assert.equal(explicit.manifest, join(folder, 'explicit/cts/aeonic-temporal-civil-anchor/v1/aeonic-temporal-civil-anchor-cts.v1.snapshot-0.1.json'));
    assert.equal(explicit.specs_root, 'explicit-specs'); assert.equal(explicit.cwd, 'provider');
    assert.equal(invoke([], { AEONIC_ANCHOR_SPECS_ROOT: undefined }).specs_root, 'legacy');
    assert.equal(invoke(['--manifest', 'selected.json']).manifest, 'selected.json');
  } finally { rmSync(folder, { recursive: true, force: true }); }
});
