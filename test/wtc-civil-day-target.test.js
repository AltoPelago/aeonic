import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, mkdirSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { BINDING, PROFILE, CAPABILITY, LIMITS } from '@altopelago/aeonic/temporal-wtc-civil-day';

const read = path => JSON.parse(readFileSync(path, 'utf8'));
const hash = path => createHash('sha256').update(readFileSync(path)).digest('hex');
const claim = read('conformance/wtc-civil-day-claims.json');

test('civil-day 0.1 binds the reviewed sources, owning resources and distinct CI targets', () => {
  const frozen = claim.frozen_artifacts;
  assert.equal(claim.binding, BINDING);
  assert.equal(claim.profile, PROFILE);
  assert.deepEqual(claim.capabilities, [CAPABILITY]);
  assert.equal(claim.target, 'aeonic-temporal-wtc-civil-day-cts-v1-snapshot-0.1');
  assert.equal(frozen.snapshot_id, claim.target);
  assert.equal(claim.stable_conformance_claim, true);
  assert.equal(claim.mutable_target.conformance.stable, false);
  assert.equal(frozen.manifest_sha256, 'bc8bb611e110970a13e3a568d8e99ef54a9697057eac0241f6ce7fd5cfe07bae');
  assert.deepEqual(claim.resource_limits, LIMITS);
  assert.deepEqual(read('resources/wtc/wtc-civil-day-resource-defaults.json'), LIMITS);
  for (const key of ['schema', 'defaults']) {
    assert.equal(hash('resources/wtc/' + frozen[key].path.split('/').pop()), frozen[key].sha256);
  }
  for (const [file, digest] of Object.entries(claim.implementation_files_sha256)) {
    assert.equal(hash(file), digest, file);
  }
  const ci = readFileSync('.github/workflows/temporal-wtc.yml', 'utf8').split('civil-day-snapshot-and-next:')[1];
  for (const rev of [claim.specification_commit, claim.cts_commit]) assert.ok(ci.includes(rev));
  assert.ok(readFileSync('scripts/run-wtc-civil-day-cts.py', 'utf8').includes(frozen.runner_sha256));
  for (const suffix of ['', ':python']) {
    const scripts = read('package.json').scripts;
    const name = 'cts:wtc:civil-day' + suffix;
    assert.ok(!scripts[name].includes('--next'));
    assert.equal(scripts[name + ':next'], scripts[name] + ' --next');
  }
});

test('only complete frozen shift executions support the source-bound claim', () => {
  assert.equal(Object.keys(claim.report_sha256).length, 16);
  for (const name of ['node20', 'node24', 'python39', 'python314']) {
    const { reports, qualification } = claim.implementations[name];
    assert.equal(qualification.report, reports['snapshot-0.1-shift']);
    for (const target of ['snapshot-0.1', 'next-0.2']) {
      const frozen = target === 'snapshot-0.1';
      const meta = frozen ? claim.frozen_artifacts : claim.mutable_target;
      for (const mode of ['shift', 'integration']) {
        const key = target + '-' + mode;
        const file = reports[key];
        assert.equal(file, 'results/wtc-civil-day-' + name + '-' + key + '.json');
        assert.equal(hash('conformance/' + file), claim.report_sha256[file]);
        const r = read('conformance/' + file);
        assert.equal(r.manifest_sha256, meta.manifest_sha256);
        assert.equal(r.snapshot_id, meta.snapshot_id);
        assert.equal(r.specification_revision, meta.specification_revision);
        assert.equal(r.target, meta.target);
        assert.equal(r.mode, mode);
        assert.equal(r.status, 'passed');
        assert.deepEqual(r.failures, []);
        assert.equal(r.completed, mode === 'shift' ? 113 : 4);
        assert.equal(r.programs, r.completed);
        assert.equal(r.executions, mode === 'shift' ? 119 : 8);
        assert.equal(r.attempts, r.executions);
        assert.equal(r.complete_passing_execution, true);
        assert.equal(r.frozen_artifact_execution, frozen);
        for (const field of ['semantic_execution', 'provider_execution_verified', 'stable_conformance_claim']) {
          assert.equal(r[field], false);
        }
      }
    }
  }
});

test('a mutable-only dispatcher cannot stand in for frozen execution', () => {
  const folder = mkdtempSync(join(tmpdir(), 'civil day '));
  try {
    mkdirSync(join(folder, 'runners'));
    writeFileSync(join(folder, 'runners/run_aeonic_temporal_wtc_civil_day.py'),
      'import sys\nprint(sys.argv[1:])\n');
    const call = flags => spawnSync(process.env.PYTHON || 'python3', [
      resolve('scripts/run-wtc-civil-day-cts.py'), '--provider', 'python', ...flags
    ], { cwd: tmpdir(), encoding: 'utf8', env: { ...process.env, AEONIC_CTS_ROOT: folder } });
    const frozen = call([]);
    assert.equal(frozen.status, 2);
    assert.match(frozen.stderr, /pinned civil-day snapshot runner/);
    const next = call(['--next', '--integration']);
    assert.equal(next.status, 0, next.stderr);
    for (const flag of ['--next', '--integration', '--resolver', 'tzdata2025b.tar.gz']) {
      assert.ok(next.stdout.includes(flag));
    }
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});
