import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BINDING, PROFILE, CAPABILITY, LIMITS } from '@altopelago/aeonic/list';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = (path) => readFileSync(join(root, path));
const json = (path) => JSON.parse(read(path));
const hash = (path) => createHash('sha256').update(read(path)).digest('hex');
const claim = json('conformance/list-claims.json');

test('list qualification binds the native engines, adapters, frozen resources and workflow', () => {
  assert.equal(claim.stable_conformance_claim, true);
  assert.equal(claim.target, 'aeonic-list-cts-v1-snapshot-0.1');
  assert.equal(claim.specification_snapshot_id, 'aeonic-list-specs-v1-snapshot-0.1');
  assert.deepEqual(
    claim.suites.map(({ id }) => id),
    [
      'operations',
      'indexing',
      'representation',
      'structures',
      'identities',
      'references',
      'diagnostics',
      'resources',
    ],
  );
  assert.equal(claim.working.stable_conformance_claim, false);
  assert.equal(claim.profile, PROFILE);
  assert.equal(claim.binding, BINDING);
  assert.deepEqual(claim.capabilities, [CAPABILITY]);
  assert.deepEqual(claim.resource_limits, LIMITS);
  assert.deepEqual(json('resources/list/list-resource-defaults.json'), LIMITS);
  assert.equal(
    json('resources/list/list-contract.schema.json').$id,
    'urn:aeonic-operations:list-contract:v1:snapshot-0.1',
  );
  for (const [name, sha] of Object.entries(claim.implementation_files_sha256))
    assert.equal(hash(name), sha, name);
  for (const name of [
    'src/list.js',
    'src/list-values.js',
    'resources/list/lexical.json',
    'implementations/python/list_values.py',
    'implementations/python/string_operations.py',
    'src/string-admission.js',
    'scripts/list-cts.mjs',
    'scripts/run-list-cts.py',
    'implementations/python/list_operations.py',
    '.github/workflows/list.yml',
  ])
    assert.ok(Object.hasOwn(claim.implementation_files_sha256, name), name);
  for (const key of ['schema', 'defaults']) {
    const pin = claim.owning_resources[key];
    assert.ok(pin.path.startsWith('resources/aeonic-operations/v1/snapshots/0.1/'));
    assert.equal(hash('resources/list/' + pin.path.split('/').at(-1)), pin.sha256);
  }
  const workflow = read('.github/workflows/list.yml').toString();
  for (const revision of [claim.specification_commit, claim.cts_commit])
    assert.ok(workflow.includes('ref: ' + revision));
  assert.ok(read('scripts/run-list-cts.py').toString().includes(claim.runner_sha256));
});

test('four genuine provider captures separate frozen execution from working and provider claims', () => {
  const expected = [];
  for (const runtime of ['node20', 'node24', 'python39', 'python314']) {
    for (const frozen of [true, false]) {
      const file = 'results/list/' + runtime + (frozen ? '-snapshot-0.1.json' : '-next-0.2.json');
      expected.push(file);
      const path = 'conformance/' + file;
      assert.equal(hash(path), claim.report_sha256[file], file);
      const report = json(path);
      assert.equal(report.target, frozen ? 'aeonic-list-v1-snapshot-0.1' : 'aeonic-list-v1-next');
      assert.equal(report.snapshot_id, frozen ? claim.target : 'aeonic-list-cts-v1-snapshot-0.2');
      assert.equal(report.manifest_sha256, frozen ? claim.manifest_sha256 : claim.working.manifest_sha256);
      assert.equal(report.specification_revision, claim.specification_revision);
      assert.equal(report.cases, 129);
      assert.equal(report.executions, 139);
      assert.equal(report.law_assertions, 4);
      assert.equal(report.artifact_validation, true);
      assert.equal(report.complete_passing_execution, true);
      assert.equal(report.frozen_artifact_execution, frozen);
      assert.equal(report.stable_conformance_claim, false);
    }
  }
  assert.deepEqual(Object.keys(claim.report_sha256).sort(), expected.sort());
});

test('old working-only runners cannot silently handle frozen requests and explicit next reaches the runner', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'list target '));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, 'runners'));
  writeFileSync(
    join(dir, 'runners', 'run_aeonic_list.py'),
    'import sys,json,shlex\nprint(json.dumps(sys.argv[1:]))\n',
  );
  const run = (provider, ...args) =>
    spawnSync(
      'python3',
      [
        join(root, 'scripts/run-list-cts.py'),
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
    assert.match(rejected.stderr, /Frozen list runner mismatch/);
    assert.equal(rejected.stdout, '');
    const working = run(provider, '--next');
    assert.equal(working.status, 0, working.stderr);
    const args = JSON.parse(working.stdout);
    assert.equal(args[0], '--next');
    assert.match(
      args[args.indexOf('--sut') + 1],
      provider === 'python' ? /list_operations\.py$/ : /list-cts\.mjs$/,
    );
    assert.equal(args[args.indexOf('--cwd') + 1], resolve(root));
  }
});

test('the source, schema, limits and eight suite hashes reconstruct the pinned manifest', () => {
  const meta = {
    lane: 'aeonic-list',
    sut_protocol: 'cts.protocol.v1',
    binding: BINDING,
    profile: PROFILE,
    capability: CAPABILITY,
    target: 'aeonic-list-v1-snapshot-0.1',
    snapshot_id: claim.target,
    conformance: { surface: 'frozen-snapshot', stable: true },
    specification_revision: claim.specification_revision,
    ...claim.owning_resources,
    spec_snapshot_id: claim.specification_snapshot_id,
  };
  const bytes = JSON.stringify({ meta, suites: claim.suites }, null, 2) + '\n';
  assert.equal(createHash('sha256').update(bytes).digest('hex'), claim.manifest_sha256);
});
