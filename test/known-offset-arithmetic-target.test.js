import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdirSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { evaluateKnownOffsetArithmetic, TEMPORAL_KNOWN_OFFSET_ARITHMETIC_LIMITS } from '@altopelago/aeonic/temporal-known-offset-arithmetic';
import { LANES } from '../tools/playground/model.mjs';
const read = file => JSON.parse(readFileSync(file, 'utf8'));
const sha = file => createHash('sha256').update(readFileSync(file)).digest('hex');

test('historical offset arithmetic working evidence retains original mutable identity and reports', () => {
  assert.equal(typeof evaluateKnownOffsetArithmetic, 'function');
  const record = read('conformance/known-offset-arithmetic-working.json');
  assert.equal(sha('conformance/known-offset-arithmetic-working.json'), '1bbcf90e69306c57ddc2abbadc52f35df25d3b4b55e8e3579a1e5eb18e82a404');
  assert.equal(record.target_status, 'mutable-working'); assert.equal(record.stable_conformance_claim, false);
  assert.equal(record.target, 'aeonic-temporal-known-offset-arithmetic-cts-v1-snapshot-0.1');
  assert.deepEqual(record.resource_limits, TEMPORAL_KNOWN_OFFSET_ARITHMETIC_LIMITS);
  assert.deepEqual(record.capabilities, ['Aeonic.Operations.Temporal.KnownOffset.Arithmetic']);
  assert.equal(record.implementation_files_sha256['src/temporal-known-offset-arithmetic.js'], '2f4dec70a12e79a26f00d5806331239d07d33d7b022ff796a08e80ceb0fcb8ec');
  assert.equal(record.implementation_files_sha256['implementations/python/temporal_known_offset_arithmetic.py'], 'b94f9013b3ea80313768618ccfa4e53f9ca40a51614d1d3fb5e8f38625b043cf');
  for (const [file, hash] of Object.entries(record.report_sha256)) assert.equal(sha('conformance/' + file), hash, file);
  for (const impl of Object.values(record.implementations)) {
    assert.equal(impl.verification, 'author-executed-current-provider');
    const r = read('conformance/' + impl.report);
    assert.equal(r.status, 'passed'); assert.deepEqual(r.failures, []);
    assert.equal(r.target, record.target); assert.equal(r.target_status, 'mutable-working');
    assert.equal(r.stable_conformance_claim, false); assert.equal(r.semantic_execution, false);
    assert.equal(r.provider_execution_verified, false); assert.equal(r.protocol_execution, true);
    assert.equal(r.complete_passing_execution, true); assert.deepEqual(r.capabilities, ['arithmetic']);
    assert.equal(r.operation_cases, 303); assert.equal(r.chains, 4); assert.equal(r.law_groups, 1);
    assert.equal(r.sut_executions, 328); assert.equal(r.sut_attempts, 328); assert.equal(r.assertions, 412);
    assert.equal(r.arithmetic_law_assertions, 64);
    for (const [key, hash] of Object.entries(record.artifact_sha256)) assert.equal(r[key], hash, key);
    assert.deepEqual(r.helper_hashes, record.helper_sha256); assert.deepEqual(r.resource_limits, record.resource_limits);
    const c = read('conformance/' + impl.capacity_report);
    assert.equal(c.status, 'passed'); assert.equal(c.stable_conformance_claim, false);
    assert.equal(c.checks, 29); assert.equal(c.covered_dimensions.length, 13);
    assert.deepEqual(c.defaults, record.resource_limits); assert.equal(c.calibrator_sha256, record.calibrator_sha256);
    for (const [lane, path] of Object.entries(impl.predecessor_reports)) {
      const previous = read('conformance/' + path);
      assert.equal(previous.status, 'passed', lane); assert.deepEqual(previous.failures, []);
      assert.equal(previous.target_status, 'immutable-local', lane);
    }
  }
});

test('offset arithmetic driver defaults to frozen, selects explicit next and forwards roots and arguments', () => {
  const repository = resolve('.'), folder = mkdtempSync(join(tmpdir(), 'aeonic-offset-arithmetic-driver-'));
  try {
    const stub = 'import argparse,json\np=argparse.ArgumentParser()\nfor k in ["manifest","specs-root","cwd","sut","capability-set"]:p.add_argument("--"+k)\nprint(json.dumps(vars(p.parse_args())))\n';
    for (const name of ['env', 'explicit']) {
      mkdirSync(join(folder, name, 'runners'), { recursive: true });
      writeFileSync(join(folder, name, 'runners/run_aeonic_temporal_known_offset_arithmetic.py'), stub);
    }
    const invoke = (args, env = {}) => {
      const r = spawnSync(process.env.PYTHON || 'python3', [join(repository, 'scripts/run-temporal-known-offset-arithmetic-cts.py'), ...args], {
        cwd: tmpdir(), encoding: 'utf8', env: { ...process.env, AEONIC_CTS_ROOT: join(folder, 'env'), AEONIC_SPECS_ROOT: 'legacy', AEONIC_KNOWN_OFFSET_ARITHMETIC_SPECS_ROOT: 'arithmetic', ...env },
      });
      assert.equal(r.status, 0, r.stderr); return JSON.parse(r.stdout);
    };
    assert.deepEqual(invoke(['--sut', 'adapter --literal "x y"', '--capability-set', 'arithmetic']), {
      manifest: join(folder, 'env/cts/aeonic-temporal-known-offset-arithmetic/v1/aeonic-temporal-known-offset-arithmetic-cts.v1.snapshot-0.1.json'), specs_root: 'arithmetic', cwd: repository, sut: 'adapter --literal "x y"', capability_set: 'arithmetic',
    });
    assert.match(invoke(['--next']).manifest, /\.next\.json$/u);
    const explicit = invoke(['--cts-root', join(folder, 'explicit'), '--specs-root', 'chosen', '--cwd', 'provider']);
    assert.match(explicit.manifest, /explicit.*\.snapshot-0\.1\.json$/u); assert.equal(explicit.specs_root, 'chosen'); assert.equal(explicit.cwd, 'provider');
    assert.equal(invoke([], { AEONIC_KNOWN_OFFSET_ARITHMETIC_SPECS_ROOT: undefined }).specs_root, 'legacy');
    assert.equal(invoke(['--manifest', 'chosen.json']).manifest, 'chosen.json');
  } finally { rmSync(folder, { recursive: true, force: true }); }
});

test('offset arithmetic snapshot qualification binds sources and complete raw reports separately from next and capacity', () => {
  const record = read('conformance/known-offset-arithmetic-claims.json');
  assert.equal(record.target, 'aeonic-temporal-known-offset-arithmetic-cts-v1-snapshot-0.1');
  assert.equal(record.specification_snapshot_id, 'aeonic-temporal-known-offset-arithmetic-specs-v1-snapshot-0.1');
  assert.equal(record.target_status, 'immutable-local'); assert.equal(record.stable_conformance_claim, true);
  assert.equal(LANES.offsetArithmetic.status, 'Snapshot 0.1');
  assert.deepEqual(record.resource_limits, TEMPORAL_KNOWN_OFFSET_ARITHMETIC_LIMITS);
  assert.deepEqual(record.capabilities, ['Aeonic.Operations.Temporal.KnownOffset.Arithmetic']);
  for (const [file, hash] of Object.entries(record.implementation_files_sha256)) assert.equal(sha(file), hash, file);
  for (const [file, hash] of Object.entries(record.report_sha256)) assert.equal(sha('conformance/' + file), hash, file);
  const report = file => {
    assert.equal(sha('conformance/' + file), record.report_sha256[file], file);
    return read('conformance/' + file);
  };
  for (const impl of Object.values(record.implementations)) {
    assert.equal(impl.qualification.basis, 'reviewed-source-and-controlled-provider-execution');
    assert.equal(impl.qualification.stable_conformance_claim, true);
    assert.equal(impl.qualification.semantic_execution, true);
    assert.equal(impl.qualification.source_fingerprints, 'implementation_files_sha256');
    assert.deepEqual(impl.qualification.report_sha256, Object.fromEntries(Object.values(impl.reports).map(file => [file, record.report_sha256[file]])));
    for (const [cap, file] of Object.entries(impl.reports)) {
      assert.ok(['all', 'arithmetic'].includes(cap));
      const r = report(file);
      assert.equal(r.target, record.target); assert.equal(r.target_status, 'immutable-local');
      assert.equal(r.status, 'passed'); assert.deepEqual(r.failures, []);
      assert.equal(r.operation_cases, 303); assert.equal(r.chains, 4); assert.equal(r.law_groups, 1);
      assert.equal(r.sut_executions, 328); assert.equal(r.sut_attempts, 328);
      assert.equal(r.assertions, 412); assert.equal(r.arithmetic_law_assertions, 64);
      assert.equal(r.complete_passing_execution, true); assert.equal(r.protocol_execution, true);
      assert.equal(r.stable_conformance_claim, false); assert.equal(r.semantic_execution, false);
      assert.equal(r.provider_execution_verified, false); assert.deepEqual(r.capabilities, ['arithmetic']);
      for (const [key, hash] of Object.entries(record.artifact_sha256)) assert.equal(r[key], hash, key);
      assert.deepEqual(r.helper_hashes, record.helper_sha256); assert.deepEqual(r.resource_limits, record.resource_limits);
    }
    const next = report(impl.mutable_report);
    assert.equal(next.status, 'passed'); assert.deepEqual(next.failures, []);
    assert.equal(next.target, record.mutable_target.target); assert.equal(next.target_status, 'mutable-working');
    assert.equal(next.stable_conformance_claim, false); assert.equal(next.semantic_execution, false);
    assert.equal(next.provider_execution_verified, false); assert.equal(next.complete_passing_execution, true);
    assert.equal(next.sut_executions, 328); assert.equal(next.assertions, 412); assert.equal(next.arithmetic_law_assertions, 64);
    for (const [key, hash] of Object.entries(record.mutable_target.artifact_sha256)) assert.equal(next[key], hash, key);
    assert.deepEqual(next.helper_hashes, record.helper_sha256); assert.deepEqual(next.resource_limits, record.resource_limits);
    const capacity = report(impl.capacity_report);
    assert.equal(capacity.status, 'passed'); assert.equal(capacity.stable_conformance_claim, false);
    assert.equal(capacity.checks, 29); assert.equal(capacity.covered_dimensions.length, 13);
    assert.deepEqual(capacity.defaults, record.resource_limits); assert.equal(capacity.calibrator_sha256, record.calibrator_sha256);
  }
  const pkg = read('package.json');
  for (const name of ['cts:known-offset-arithmetic', 'cts:known-offset-arithmetic:python']) {
    assert.ok(!pkg.scripts[name].includes('--next'));
    assert.ok(pkg.scripts[name + ':next'].includes('--next'));
  }
});
