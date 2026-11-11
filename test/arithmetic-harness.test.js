import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

const number = (value) => ({ number: { category: 'finiteNumber', value } });
const envelope = () => ({ lane: 'aeonic-arithmetic', case_id: 'binding-test', fixture: {
  request: { operation: 'add', input: { left: number('1'), right: number('2') } },
}, policy: {} });
for (const [name, executable, args] of [
  ['JavaScript', 'node', ['scripts/arithmetic-cts-adapter.mjs']],
  ['Python', 'python3', ['implementations/python/arithmetic.py']],
]) {
  const run = (input) => spawnSync(executable, args, { input: JSON.stringify(input), encoding: 'utf8' });
  test(`${name} arithmetic adapter rejects invalid trusted limit containers`, () => {
    for (const resourceLimits of [null, [], 1, false, { maxCoefficientDigits: true }, { maxCoefDigits: 10 }]) {
      const input = envelope(); input.policy.resourceLimits = resourceLimits;
      const result = run(input);
      assert.notEqual(result.status, 0); assert.equal(result.stdout, ''); assert.match(result.stderr, /harness failure/i);
    }
  });
  test(`${name} arithmetic adapter distinguishes operation limits from harness errors`, () => {
    for (const policy of [{}, { resourceLimits: {} }, { resourceLimits: { maxRequestBytes: 0 } }]) {
      const input = envelope(); input.policy = policy;
      const result = run(input); assert.equal(result.status, 0, result.stderr);
      const output = JSON.parse(result.stdout);
      if (policy.resourceLimits?.maxRequestBytes === 0) {
        assert.equal(output.ok, false); assert.equal(output.result.reason, 'resource_limit');
        assert.ok(!Object.hasOwn(output.result, 'value'));
      } else assert.equal(output.result.value.number.coefficient, '3');
    }
  });
  test(`${name} arithmetic adapter rejects ambiguous fixtures and accepts transport extensions`, () => {
    const bad = envelope(); bad.fixture.requestText = '{}';
    assert.notEqual(run(bad).status, 0);
    const good = envelope(); good.vendorExtension = { format: 1 };
    assert.equal(run(good).status, 0);
  });
}
