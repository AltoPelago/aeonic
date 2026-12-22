import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, mkdirSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  MATERIALIZATION_BINDING, MATERIALIZATION_PROFILE, MATERIALIZATION_CAPABILITY, MATERIALIZATION_LIMITS,
} from '@altopelago/aeonic/temporal-wtc-elapsed';

const read = path => JSON.parse(readFileSync(path, 'utf8'));
const hash = path => createHash('sha256').update(readFileSync(path)).digest('hex');
const claim = read('conformance/wtc-elapsed-materialization-claims.json');
const frozen = claim.frozen_artifacts;
const working = claim.mutable_target;
const lane = 'aeonic-temporal-wtc-elapsed-materialization';
const wrapper = 'scripts/run-wtc-elapsed-materialization-cts.py';
const workflow = '.github/workflows/elapsed-materialization.yml';

test('elapsed materialization pins the capability, source files and snapshot resources', () => {
  assert.equal(claim.target, lane + '-cts-v1-snapshot-0.1');
  assert.equal(claim.target_status, 'immutable-local');
  assert.equal(claim.target, frozen.snapshot_id);
  assert.equal(claim.specification_snapshot_id, lane + '-specs-v1-snapshot-0.1');
  assert.equal(frozen.spec_snapshot_id, claim.specification_snapshot_id);
  assert.equal(frozen.target, lane + '-v1-snapshot-0.1');
  assert.equal(frozen.manifest_sha256, '621a38bd997d6814e5a19c4a02aaac4b79dffa0f48c2e4a31c56794760843214');
  assert.equal(working.snapshot_id, lane + '-cts-v1-snapshot-0.2');
  assert.equal(working.target, lane + '-v1-next');
  assert.equal(frozen.conformance.stable, true);
  assert.equal(working.conformance.stable, false);
  assert.deepEqual(claim.capabilities, [MATERIALIZATION_CAPABILITY]);
  assert.equal(claim.stable_conformance_claim, true);
  for (const meta of [claim, frozen, working]) {
    assert.equal(meta.binding, MATERIALIZATION_BINDING);
    assert.equal(meta.profile, MATERIALIZATION_PROFILE);
  }
  for (const meta of [frozen, working]) assert.equal(meta.capability, MATERIALIZATION_CAPABILITY);
  assert.deepEqual(claim.resource_limits.operation, MATERIALIZATION_LIMITS);
  assert.deepEqual(read('resources/wtc/wtc-elapsed-materialization-resource-defaults.json'), claim.resource_limits);
  for (const key of ['schema', 'defaults', 'elapsed', 'elapsed_defaults']) {
    const pin = frozen.resources[key];
    assert.ok(pin.path.startsWith('resources/aeonic-operations/v1/snapshots/0.1/'));
    const file = 'resources/wtc/' + pin.path.split('/').pop();
    assert.equal(hash(file), pin.sha256);
    if (key === 'schema') assert.match(read(file).$id, /:snapshot-0[.]1$/);
  }
  for (const path of [workflow, wrapper, 'src/temporal-wtc-elapsed.js', 'implementations/python/wtc_elapsed.py',
    'scripts/elapsed-materialization-cts.mjs', 'scripts/elapsed-materialization-cts.py',
    'scripts/elapsed-cts.mjs', 'scripts/elapsed-cts.py']) {
    assert.ok(Object.hasOwn(claim.implementation_files_sha256, path), path);
  }
  for (const [path, digest] of Object.entries(claim.implementation_files_sha256)) {
    assert.equal(hash(path), digest, path);
  }
});

test('both provider commands keep integration and mutable selection independent', () => {
  const ci = readFileSync(workflow, 'utf8');
  for (const pin of [claim.specification_commit, claim.cts_commit]) assert.ok(ci.includes('ref: ' + pin));
  assert.ok(readFileSync(wrapper, 'utf8').includes(frozen.runner_sha256));
  assert.equal(working.runner_sha256, frozen.runner_sha256);
  const scripts = read('package.json').scripts;
  for (const [suffix, provider] of [['', 'javascript'], [':python', 'python']]) {
    for (const integration of [false, true]) {
      const name = 'cts:wtc:elapsed:materialize' + suffix + (integration ? ':integration' : '');
      const command = 'python3 ' + wrapper + ' --provider ' + provider + (integration ? ' --integration' : '');
      for (const next of [false, true]) {
        const key = name + (next ? ':next' : '');
        assert.equal(scripts[key], command + (next ? ' --next' : ''));
        assert.ok(ci.split('\n').some(line => line.trim() === 'npm run ' + key), key);
      }
    }
  }
});

test('only standalone frozen reports support the source-bound materialization claim', () => {
  assert.equal(Object.keys(claim.report_sha256).length, 16);
  for (const runtime of ['node20', 'node24', 'python39', 'python314']) {
    const { reports, qualification } = claim.implementations[runtime];
    assert.equal(qualification.report, reports['snapshot-0.1'].standalone);
    assert.equal(qualification.stable_conformance_claim, true);
    for (const [key, meta] of [['snapshot-0.1', frozen], ['next-0.2', working]]) {
      for (const [surface, count, observations] of [['standalone', 121, 127], ['integration', 2, 6]]) {
        const path = ['results/wtc-elapsed-materialization', runtime, key, surface].join('-') + '.json';
        assert.equal(reports[key][surface], path);
        assert.equal(hash('conformance/' + path), claim.report_sha256[path]);
        const report = read('conformance/' + path);
        for (const field of ['target', 'snapshot_id', 'manifest_sha256', 'specification_revision']) {
          assert.equal(report[field], meta[field]);
        }
        assert.equal(report.surface, surface);
        assert.equal(report.status, 'passed');
        assert.deepEqual(report.failures, []);
        for (const field of ['programs', 'attempts', 'executions', 'completed']) assert.equal(report[field], count);
        assert.equal(report.observations, observations);
        assert.equal(report.protocol_execution, true);
        assert.equal(report.complete_passing_execution, true);
        assert.equal(report.frozen_artifact_execution, meta === frozen);
        for (const field of ['semantic_execution', 'provider_execution_verified', 'stable_conformance_claim']) {
          assert.equal(report[field], false);
        }
      }
    }
  }
});

test('materialization rejects a stale dispatcher before any provider launch', () => {
  const dir = mkdtempSync(join(tmpdir(), 'materialization runner '));
  try {
    mkdirSync(join(dir, 'runners'));
    writeFileSync(join(dir, 'runners/run_aeonic_temporal_wtc_elapsed_materialization.py'), 'print("invoked")');
    for (const flags of [[], ['--next'], ['--integration'], ['--integration', '--next']]) {
      const result = spawnSync('python3', [wrapper, '--cts-root', dir, '--provider', 'javascript', ...flags],
        { encoding: 'utf8' });
      assert.equal(result.status, 2);
      assert.match(result.stderr, /pinned materialization snapshot runner/);
      assert.equal(result.stdout, '');
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
