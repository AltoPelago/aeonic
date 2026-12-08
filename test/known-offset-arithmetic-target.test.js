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

test('offset arithmetic working evidence binds current source and genuine provider reports without a stable claim', () => {
  assert.equal(typeof evaluateKnownOffsetArithmetic, 'function');
  const record = read('conformance/known-offset-arithmetic-working.json');
  assert.equal(record.target_status, 'mutable-working'); assert.equal(record.stable_conformance_claim, false);
  assert.equal(record.target, 'aeonic-temporal-known-offset-arithmetic-cts-v1-snapshot-0.1');
  assert.equal(LANES.offsetArithmetic.status, 'Working target');
  assert.deepEqual(record.resource_limits, TEMPORAL_KNOWN_OFFSET_ARITHMETIC_LIMITS);
  assert.deepEqual(record.capabilities, ['Aeonic.Operations.Temporal.KnownOffset.Arithmetic']);
  for (const [file, hash] of Object.entries(record.implementation_files_sha256)) assert.equal(sha(file), hash, file);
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

test('offset arithmetic driver selects mutable next and forwards explicit or environment roots', () => {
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
      manifest: join(folder, 'env/cts/aeonic-temporal-known-offset-arithmetic/v1/aeonic-temporal-known-offset-arithmetic-cts.v1.next.json'), specs_root: 'arithmetic', cwd: repository, sut: 'adapter --literal "x y"', capability_set: 'arithmetic',
    });
    const explicit = invoke(['--cts-root', join(folder, 'explicit'), '--specs-root', 'chosen', '--cwd', 'provider']);
    assert.match(explicit.manifest, /explicit.*\.next\.json$/u); assert.equal(explicit.specs_root, 'chosen'); assert.equal(explicit.cwd, 'provider');
    assert.equal(invoke([], { AEONIC_KNOWN_OFFSET_ARITHMETIC_SPECS_ROOT: undefined }).specs_root, 'legacy');
    assert.equal(invoke(['--manifest', 'chosen.json']).manifest, 'chosen.json');
  } finally { rmSync(folder, { recursive: true, force: true }); }
});
