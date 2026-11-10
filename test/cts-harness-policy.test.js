import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';

const request = { operation: 'compare', input: {
  left: { category: 'finiteNumber', value: '1' },
  right: { category: 'finiteNumber', value: '2' },
} };
const fixtures = [{ request }, { requestText: JSON.stringify(request) }];
const adapters = [
  ['JavaScript', process.execPath, ['scripts/cts-adapter.mjs']],
  ['Python', process.env.AEONIC_PYTHON ?? 'python3', ['implementations/python/aeonic.py']],
];

for (const [name, executable, args] of adapters) {
  const run = (fixture, policy, flags = []) => spawnSync(executable, [...args, ...flags], {
    input: JSON.stringify({ lane: 'aeonic-operations', case_id: 'harness-limits', fixture, policy }),
    encoding: 'utf8',
  });

  test(`${name} rejects malformed limit containers as harness errors before operation validation`, () => {
    for (const flags of [[], ['--without-declared-order']]) {
      for (const fixture of [...fixtures, { request: {} }]) {
        for (const resourceLimits of [null, [], false, 0, '', 'defaults']) {
          const completed = run(fixture, { resourceLimits }, flags);
          assert.equal(completed.status, 1, `${JSON.stringify(resourceLimits)}: ${completed.stdout}`);
          assert.equal(completed.stdout, '');
          assert.match(completed.stderr, /harness failure:/i);
        }
      }
    }
  });

  test(`${name} accepts omitted and empty limit objects`, () => {
    for (const fixture of fixtures) {
      for (const policy of [{}, { resourceLimits: {} }]) {
        const completed = run(fixture, policy);
        assert.equal(completed.status, 0, completed.stderr);
        assert.deepEqual(JSON.parse(completed.stdout).result.value, { category: 'symbol', value: 'less' });
      }
    }
  });

  test(`${name} keeps a reached valid admission limit as an operation diagnostic`, () => {
    for (const fixture of fixtures) {
      const completed = run(fixture, { resourceLimits: { maxRequestBytes: 1 } });
      assert.equal(completed.status, 0, completed.stderr);
      const output = JSON.parse(completed.stdout);
      assert.equal(output.ok, false);
      assert.deepEqual(output.result, {
        outcome: 'diagnostic', reason: 'resource_limit', context: { stage: 1, path: null },
      });
      assert.ok(!Object.hasOwn(output.result, 'value'));
    }
  });
}
