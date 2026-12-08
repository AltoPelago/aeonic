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

test('known-offset snapshot qualification binds genuine sources and raw reports separately from next/capacity', () => {
  assert.equal(typeof evaluateKnownOffset, 'function');
  const record = read('conformance/known-offset-claims.json');
  assert.equal(record.target, 'aeonic-temporal-known-offset-cts-v1-snapshot-0.1');
  assert.equal(record.specification_snapshot_id, 'aeonic-temporal-known-offset-specs-v1-snapshot-0.1');
  assert.equal(record.stable_conformance_claim, true);
  assert.equal(record.target_status, 'immutable-local');
  assert.equal(LANES.offset.status, 'Snapshot 0.1');
  assert.deepEqual(record.resource_limits, TEMPORAL_KNOWN_OFFSET_LIMITS);
  for (const [file, hash] of Object.entries(record.implementation_files_sha256)) {
    assert.equal(createHash('sha256').update(readFileSync(file)).digest('hex'), hash, file);
  }
  const report = file => {
    const bytes = readFileSync('conformance/' + file);
    assert.equal(createHash('sha256').update(bytes).digest('hex'), record.report_sha256[file], file);
    return JSON.parse(bytes);
  };
  for (const impl of Object.values(record.implementations)) {
    assert.equal(impl.qualification.basis, 'source-inspected-and-controlled-provider-execution');
    assert.equal(impl.qualification.stable_conformance_claim, true);
    assert.equal(impl.qualification.source_fingerprints, 'implementation_files_sha256');
    assert.deepEqual(impl.qualification.report_sha256, Object.fromEntries(Object.values(impl.reports).map(file => [file, record.report_sha256[file]])));
    for (const [cap, file] of Object.entries(impl.reports)) {
      const r = report(file);
      assert.equal(r.status, 'passed'); assert.deepEqual(r.failures, []);
      // Raw transport evidence cannot independently establish genuine computation.
      assert.equal(r.stable_conformance_claim, false); assert.equal(r.semantic_execution, false);
      assert.equal(r.provider_execution_verified, false); assert.equal(r.protocol_execution, true);
      assert.equal(r.target_status, 'immutable-local'); assert.equal(r.target, record.target);
      assert.equal(r.complete_passing_execution, true);
      assert.equal(r.sut_executions, { all: 274, conversion: 147, relations: 135 }[cap]);
      assert.equal(r.sut_attempts, r.sut_executions);
      assert.equal(r.assertions, { all: 334, conversion: 147, relations: 195 }[cap]);
      assert.equal(r.strict_before_transitivity_assertions, cap === 'conversion' ? 0 : 2);
      assert.deepEqual(r.capabilities, cap === 'all' ? ['conversion', 'relations'] : [cap]);
      for (const [key, hash] of Object.entries(record.artifact_sha256)) assert.equal(r[key], hash, key);
      assert.deepEqual(r.helper_hashes, record.helper_sha256); assert.deepEqual(r.resource_limits, record.resource_limits);
    }
    const next = report(impl.mutable_report);
    assert.equal(next.status, 'passed'); assert.equal(next.target, record.mutable_target.target);
    assert.equal(next.target_status, 'mutable-working'); assert.equal(next.stable_conformance_claim, false);
    assert.equal(next.semantic_execution, false); assert.equal(next.complete_passing_execution, true);
    assert.equal(next.sut_executions, 274); assert.equal(next.assertions, 334);
    for (const [key, hash] of Object.entries(record.mutable_target.artifact_sha256)) assert.equal(next[key], hash, key);
    const c = report(impl.capacity_report);
    assert.equal(c.status, 'passed'); assert.equal(c.checks, 19); assert.equal(c.covered_dimensions.length, 9);
    assert.equal(c.stable_conformance_claim, false); assert.deepEqual(c.defaults, TEMPORAL_KNOWN_OFFSET_LIMITS);
    assert.equal(c.calibrator_sha256, record.calibrator_sha256);
  }
});

test('historical known-offset working evidence retains its earlier target and source fingerprints', () => {
  const historical = read('conformance/known-offset-working.json');
  assert.equal(historical.stable_conformance_claim, false);
  assert.equal(historical.target_status, 'mutable-working');
  // Pin the historical engine bytes; later native fixes must not rewrite history.
  assert.equal(historical.implementation_files_sha256['src/temporal-known-offset.js'], '8b1a95cca0bfbc64bfb8c3248963cd17dc007167458c6504bbdaf0ea5c52ba72');
  assert.equal(historical.implementation_files_sha256['implementations/python/temporal_known_offset.py'], '92ca6cd878f233a1dd2edf7f28ed1b4ee281404155a4fd0f3d037869b9701d0a');
  for (const impl of Object.values(historical.implementations)) {
    for (const file of Object.values(impl.reports)) {
      const r = read('conformance/' + file);
      assert.equal(r.status, 'passed'); assert.equal(r.target_status, 'mutable-working');
      assert.equal(r.stable_conformance_claim, false);
      assert.equal(r.manifest_sha256, historical.artifact_sha256.manifest_sha256);
    }
  }
});

test('known-offset driver defaults to frozen, selects explicit next and forwards roots, capability and provider arguments', () => {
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
      manifest: join(folder, 'env/cts/aeonic-temporal-known-offset/v1/aeonic-temporal-known-offset-cts.v1.snapshot-0.1.json'), specs_root: 'offset', cwd: repository, sut: 'adapter --literal "x y"', capability_set: 'conversion',
    });
    assert.match(invoke(['--next']).manifest, /\.next\.json$/u);
    const explicit = invoke(['--cts-root', join(folder, 'explicit'), '--specs-root', 'selected-specs', '--cwd', 'provider']);
    assert.equal(explicit.manifest, join(folder, 'explicit/cts/aeonic-temporal-known-offset/v1/aeonic-temporal-known-offset-cts.v1.snapshot-0.1.json'));
    assert.equal(explicit.specs_root, 'selected-specs'); assert.equal(explicit.cwd, 'provider');
    assert.equal(invoke([], { AEONIC_KNOWN_OFFSET_SPECS_ROOT: undefined }).specs_root, 'legacy');
    assert.equal(invoke(['--manifest', 'selected.json']).manifest, 'selected.json');
  } finally { rmSync(folder, { recursive: true, force: true }); }
});
