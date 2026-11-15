import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { evaluateTemporal, TEMPORAL_CIVIL_DATE_LIMITS } from '@altopelago/aeonic/temporal-civil-date';

test('temporal driver honors independent root overrides and provider cwd', () => {
  const repository = resolve('.'), folder = mkdtempSync(join(tmpdir(), 'aeonic-temporal-driver-'));
  try {
    mkdirSync(join(folder, 'runners'));
    writeFileSync(join(folder, 'runners/run_aeonic_temporal_civil_date.py'),
      'import argparse,json\np=argparse.ArgumentParser()\n' +
      'for key in ["manifest","specs-root","cwd","sut","capability-set"]:p.add_argument("--"+key)\n' +
      'print(json.dumps(vars(p.parse_args())))\n');
    const run = args => spawnSync(process.env.PYTHON || 'python3', [join(repository, 'scripts/run-temporal-civil-date-cts.py'), ...args], {
      cwd: tmpdir(), encoding: 'utf8', env: { ...process.env, AEONIC_CTS_ROOT: folder, AEONIC_SPECS_ROOT: 'legacy', AEONIC_TEMPORAL_SPECS_ROOT: 'temporal' },
    });
    const inherited = run(['--sut', 'adapter', '--capability-set', 'relations']);
    assert.equal(inherited.status, 0, inherited.stderr);
    assert.deepEqual(JSON.parse(inherited.stdout), { manifest: join(folder, 'cts/aeonic-temporal-civil-date/v1/aeonic-temporal-civil-date-cts.v1.snapshot-0.1.json'), specs_root: 'temporal', cwd: repository, sut: 'adapter', capability_set: 'relations' });
    const next = run(['--next']);
    assert.equal(next.status, 0, next.stderr);
    assert.equal(JSON.parse(next.stdout).manifest, join(folder, 'cts/aeonic-temporal-civil-date/v1/aeonic-temporal-civil-date-cts.v1.next.json'));
    const explicit = run(['--cts-root', folder, '--specs-root', 'explicit', '--manifest', 'explicit.json', '--cwd', 'other']);
    assert.equal(explicit.status, 0, explicit.stderr);
    assert.equal(JSON.parse(explicit.stdout).manifest, 'explicit.json');
    assert.equal(JSON.parse(explicit.stdout).specs_root, 'explicit');
    assert.equal(JSON.parse(explicit.stdout).cwd, 'other');
  } finally { rmSync(folder, { recursive: true, force: true }); }
});

test('temporal frozen claim pins current implementation and all independent capability reports', () => {
  assert.equal(typeof evaluateTemporal, 'function');
  const claim = JSON.parse(readFileSync('conformance/temporal-claims.json', 'utf8'));
  assert.equal(claim.stable_conformance_claim, true);
  assert.equal(claim.target_status, 'immutable-local');
  assert.equal(claim.specification_snapshot_id, 'aeonic-temporal-civil-date-specs-v1-snapshot-0.1');
  assert.deepEqual(claim.resource_limits, TEMPORAL_CIVIL_DATE_LIMITS);
  for (const [file, expected] of Object.entries(claim.implementation_files_sha256)) {
    assert.equal(createHash('sha256').update(readFileSync(file)).digest('hex'), expected, file);
  }
  for (const implementation of Object.values(claim.implementations)) {
    for (const [selection, path] of Object.entries(implementation.reports)) {
      const report = JSON.parse(readFileSync('conformance/' + path, 'utf8'));
      assert.equal(report.status, 'passed'); assert.equal(report.semantic_execution, true); assert.equal(report.stable_conformance_claim, true);
      assert.deepEqual(report.failures, []);
      assert.deepEqual(report.capabilities, selection === 'all' ? ['calendar', 'relations'] : [selection]);
      assert.equal(report.sut_executions, { all: 296, relations: 171, calendar: 125 }[selection]);
      for (const [key, value] of Object.entries(claim.artifact_sha256)) assert.equal(report[key], value, key);
      assert.deepEqual(report.helper_hashes, claim.helper_sha256);
    }
    const capacity = JSON.parse(readFileSync('conformance/' + implementation.capacity_report, 'utf8'));
    assert.equal(capacity.status, 'passed'); assert.equal(capacity.checks, 18);
  }
});

test('both temporal STDIO adapters reject malformed trusted limits and retain safe controls', () => {
  const fixture = { request: { operation: 'equal', input: {
    left: { temporal: { category: 'civilDate', value: '2024-03' } },
    right: { temporal: { category: 'civilDate', value: '2024-03' } }, context: { profile: 'aeonic.operations.temporal.civil-date.v1' },
  } } };
  for (const [executable, args] of [[process.execPath, ['scripts/temporal-civil-date-cts-adapter.mjs']], [process.env.PYTHON || 'python3', ['implementations/python/temporal_civil_date.py']]]) {
    const run = resourceLimits => spawnSync(executable, args, { input: JSON.stringify({ lane: 'aeonic-temporal-civil-date', case_id: 'binding', fixture, policy: { resourceLimits } }), encoding: 'utf8', timeout: 10000 });
    assert.equal(run({}).status, 0);
    for (const value of [null, [], { maxResultBytes: null }, { unknown: 1 }]) {
      const bad = run(value); assert.notEqual(bad.status, 0); assert.match(bad.stderr, /harness failure/iu); assert.equal(bad.stdout, '');
    }
    const raw = JSON.stringify({ lane: 'aeonic-temporal-civil-date', case_id: 'binding', fixture, policy: { resourceLimits: { maxRequestBytes: 'TOKEN' } } });
    for (const token of ['1.00000000000000001', '1e-400']) {
      const bad = spawnSync(executable, args, { input: raw.replace('"TOKEN"', token), encoding: 'utf8', timeout: 10000 });
      assert.notEqual(bad.status, 0); assert.equal(bad.stdout, '');
    }
  }
});
