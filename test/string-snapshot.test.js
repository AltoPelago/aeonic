import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BINDING, PROFILE, CAPABILITY, LIMITS } from '@altopelago/aeonic/string';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = (path) => readFileSync(join(root, path));
const json = (path) => JSON.parse(read(path));
const hash = (path) => createHash('sha256').update(read(path)).digest('hex');
const claim = json('conformance/string-claims.json');

test('string qualification binds the native engines, adapters, frozen resources and workflow', () => {
  assert.equal(claim.stable_conformance_claim, true);
  assert.equal(claim.target, 'aeonic-string-cts-v1-snapshot-0.1');
  assert.equal(claim.specification_snapshot_id, 'aeonic-string-specs-v1-snapshot-0.1');
  assert.equal(claim.profile, PROFILE);
  assert.equal(claim.binding, BINDING);
  assert.deepEqual(claim.capabilities, [CAPABILITY]);
  assert.deepEqual(claim.resource_limits, LIMITS);
  assert.deepEqual(json('resources/string/string-resource-defaults.json'), LIMITS);
  assert.equal(
    json('resources/string/string-contract.schema.json').$id,
    'urn:aeonic-operations:string-contract:v1:snapshot-0.1',
  );
  for (const [name, sha] of Object.entries(claim.implementation_files_sha256))
    assert.equal(hash(name), sha, name);
  for (const name of [
    'src/string.js',
    'src/string-admission.js',
    'scripts/string-cts.mjs',
    'scripts/run-string-cts.py',
    'implementations/python/string_operations.py',
    '.github/workflows/string.yml',
  ])
    assert.ok(Object.hasOwn(claim.implementation_files_sha256, name), name);
  for (const key of ['schema', 'defaults']) {
    const pin = claim.owning_resources[key];
    assert.ok(pin.path.startsWith('resources/aeonic-operations/v1/snapshots/0.1/'));
    assert.equal(hash('resources/string/' + pin.path.split('/').at(-1)), pin.sha256);
  }
  const workflow = read('.github/workflows/string.yml').toString();
  for (const revision of [claim.specification_commit, claim.cts_commit])
    assert.ok(workflow.includes('ref: ' + revision));
  assert.ok(read('scripts/run-string-cts.py').toString().includes(claim.runner_sha256));
});

test('four genuine provider captures separate frozen execution from working and provider claims', () => {
  const expected = [];
  for (const runtime of ['node20', 'node24', 'python39', 'python314']) {
    for (const frozen of [true, false]) {
      const file = 'results/string/' + runtime + (frozen ? '-snapshot-0.1.json' : '-next-0.2.json');
      expected.push(file);
      const path = 'conformance/' + file;
      assert.equal(hash(path), claim.report_sha256[file], file);
      const report = json(path);
      assert.equal(report.target, frozen ? 'aeonic-string-v1-snapshot-0.1' : 'aeonic-string-v1-next');
      assert.equal(report.snapshot_id, frozen ? claim.target : 'aeonic-string-cts-v1-snapshot-0.2');
      assert.equal(report.manifest_sha256, frozen ? claim.manifest_sha256 : claim.working.manifest_sha256);
      assert.equal(report.specification_revision, claim.specification_revision);
      assert.equal(report.cases, 181);
      assert.equal(report.executions, 181);
      assert.equal(report.artifact_validation, true);
      assert.equal(report.complete_passing_execution, true);
      assert.equal(report.frozen_artifact_execution, frozen);
      assert.equal(report.stable_conformance_claim, false);
    }
  }
  assert.deepEqual(Object.keys(claim.report_sha256).sort(), expected.sort());
});

test('old working-only runners cannot silently handle frozen requests and explicit next reaches the runner', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'string target '));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, 'runners'));
  writeFileSync(
    join(dir, 'runners', 'run_aeonic_string.py'),
    'import sys,json,shlex\nprint(json.dumps(sys.argv[1:]))\n',
  );
  const run = (provider, ...args) =>
    spawnSync(
      'python3',
      [
        join(root, 'scripts/run-string-cts.py'),
        '--provider',
        provider,
        '--cts-root',
        dir,
        '--specs-root',
        dir,
        ...args,
      ],
      { cwd: dir, encoding: 'utf8' },
    );
  for (const provider of ['javascript', 'python']) {
    const rejected = run(provider);
    assert.equal(rejected.status, 2);
    assert.match(rejected.stderr, /Frozen string runner mismatch/);
    assert.equal(rejected.stdout, '');
    const working = run(provider, '--next');
    assert.equal(working.status, 0, working.stderr);
    const args = JSON.parse(working.stdout);
    assert.equal(args[0], '--next');
    assert.match(
      args[args.indexOf('--sut') + 1],
      provider === 'python' ? /string_operations\.py$/ : /string-cts\.mjs$/,
    );
    assert.equal(
      args[args.indexOf('--cwd') + 1],
      fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, ''),
    );
  }
});
