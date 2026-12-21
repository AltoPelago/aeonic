import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, mkdirSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { BINDING, PROFILE, CAPABILITY, LIMITS } from '@altopelago/aeonic/temporal-wtc-elapsed';

const read = path => JSON.parse(readFileSync(path, 'utf8'));
const hash = path => createHash('sha256').update(readFileSync(path)).digest('hex');
const claim = read('conformance/wtc-elapsed-claims.json');
const frozen = claim.frozen_artifacts;
const working = claim.mutable_target;

test('elapsed qualification binds both engines to frozen resources and the pinned workflow', () => {
  assert.equal(claim.target, 'aeonic-temporal-wtc-elapsed-cts-v1-snapshot-0.1');
  assert.equal(claim.specification_snapshot_id, 'aeonic-temporal-wtc-elapsed-specs-v1-snapshot-0.1');
  assert.equal(claim.specification_snapshot_id, frozen.spec_snapshot_id);
  assert.equal(claim.target, frozen.snapshot_id);
  assert.equal(claim.stable_conformance_claim, true);
  assert.equal(frozen.conformance.stable, true);
  assert.equal(working.conformance.stable, false);
  assert.equal(working.snapshot_id, 'aeonic-temporal-wtc-elapsed-cts-v1-snapshot-0.2');
  assert.equal(frozen.manifest_sha256, '9011bf88954fb42bacb9f196c0aa9915efa233aaf8e925228da60b8a64e3094b');
  assert.equal(claim.binding, BINDING);
  assert.equal(claim.profile, PROFILE);
  assert.deepEqual(claim.capabilities, [CAPABILITY]);
  for (const meta of [frozen, working]) {
    assert.deepEqual([meta.binding, meta.profile, meta.capability], [BINDING, PROFILE, CAPABILITY]);
  }
  assert.deepEqual(claim.resource_limits.operation, LIMITS);
  assert.deepEqual(read('resources/wtc/wtc-elapsed-resource-defaults.json'), claim.resource_limits);
  for (const key of ['schema', 'authority', 'defaults']) {
    const name = frozen[key].path.split('/').pop();
    assert.equal(hash('resources/wtc/' + name), frozen[key].sha256);
    if (key !== 'defaults') {
      assert.match(read('resources/wtc/' + name).$id, /:snapshot-0\.1$/);
    }
  }
  for (const path of ['src/temporal-wtc-elapsed.js', 'implementations/python/wtc_elapsed.py',
    'scripts/elapsed-cts.mjs', 'scripts/elapsed-cts.py', 'scripts/run-wtc-elapsed-cts.py']) {
    assert.ok(Object.hasOwn(claim.implementation_files_sha256, path), path);
  }
  for (const [file, digest] of Object.entries(claim.implementation_files_sha256)) {
    assert.equal(hash(file), digest, file);
  }
  const ci = readFileSync('.github/workflows/elapsed.yml', 'utf8');
  for (const pin of [claim.specification_commit, claim.cts_commit]) assert.ok(ci.includes('ref: ' + pin));
  assert.ok(readFileSync('scripts/run-wtc-elapsed-cts.py', 'utf8').includes(frozen.runner_sha256));
  const scripts = read('package.json').scripts;
  for (const [suffix, provider] of [['', 'javascript'], [':python', 'python']]) {
    const name = 'cts:wtc:elapsed' + suffix;
    assert.equal(scripts[name], 'python3 scripts/run-wtc-elapsed-cts.py --provider ' + provider);
    assert.equal(scripts[name + ':next'], scripts[name] + ' --next');
  }
});

test('only the complete frozen executions qualify, independently of protocol playback', () => {
  assert.equal(Object.keys(claim.report_sha256).length, 8);
  for (const runtime of ['node20', 'node24', 'python39', 'python314']) {
    const { reports, qualification } = claim.implementations[runtime];
    assert.equal(qualification.report, reports['snapshot-0.1']);
    assert.equal(qualification.stable_conformance_claim, true);
    for (const [key, meta] of [['snapshot-0.1', frozen], ['next-0.2', working]]) {
      const path = 'results/wtc-elapsed-' + runtime + '-' + key + '.json';
      assert.equal(reports[key], path);
      assert.equal(hash('conformance/' + path), claim.report_sha256[path]);
      const r = read('conformance/' + path);
      for (const field of ['target', 'snapshot_id', 'manifest_sha256', 'specification_revision']) {
        assert.equal(r[field], meta[field]);
      }
      assert.equal(r.status, 'passed');
      assert.deepEqual(r.failures, []);
      for (const field of ['programs', 'attempts', 'executions', 'completed']) assert.equal(r[field], 177);
      assert.equal(r.observations, 183);
      assert.equal(r.protocol_execution, true);
      assert.equal(r.complete_passing_execution, true);
      assert.equal(r.frozen_artifact_execution, meta === frozen);
      for (const field of ['semantic_execution', 'provider_execution_verified', 'stable_conformance_claim']) {
        assert.equal(r[field], false);
      }
    }
  }
});

test('elapsed rejects an unpinned controller before invoking either target', () => {
  const dir = mkdtempSync(join(tmpdir(), 'elapsed runner '));
  try {
    mkdirSync(join(dir, 'runners'));
    writeFileSync(join(dir, 'runners/run_aeonic_temporal_wtc_elapsed.py'), 'print("invoked")');
    for (const flags of [[], ['--next']]) {
      const result = spawnSync('python3', ['scripts/run-wtc-elapsed-cts.py', '--cts-root', dir,
        '--provider', 'javascript', ...flags], { encoding: 'utf8' });
      assert.equal(result.status, 2);
      assert.match(result.stderr, /pinned elapsed snapshot runner/);
      assert.equal(result.stdout, '');
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
