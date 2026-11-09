import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';

const python = process.env.AEONIC_PYTHON ?? 'python3';
const run = (input) => spawnSync(python, ['implementations/python/aeonic.py'], { input, encoding: 'utf8' });

test('Python admits deep structured ingress without using a recursive JSON decoder', () => {
  const deep = '['.repeat(10000) + '0' + ']'.repeat(10000);
  const envelope = '{"lane":"aeonic-operations","case_id":"deep","fixture":{"request":{"operation":"compare","input":{"left":{"category":"container","value":' + deep + '},"right":{"category":"finiteNumber","value":"1"}}}},"policy":{}}';
  const completed = run(envelope);
  assert.equal(completed.status, 0, completed.stderr);
  assert.deepEqual(JSON.parse(completed.stdout).result, {
    outcome: 'diagnostic', reason: 'resource_limit', context: { stage: 1, path: null },
  });
});

test('Python preserves opaque JSON numbers without host float overflow or integer-string limits', () => {
  for (const number of ['1e99999999', '9'.repeat(65536)]) {
    const envelope = '{"lane":"aeonic-operations","case_id":"opaque","fixture":{"request":{"operation":"compare","input":{"left":{"category":"container","value":' + number + '},"right":{"category":"finiteNumber","value":"1"}}}},"policy":{}}';
    const completed = run(envelope);
    assert.equal(completed.status, 0, completed.stderr);
    assert.equal(JSON.parse(completed.stdout).result.reason, 'unsupported_domain');
  }
});

test('Python distinguishes invalid fixture binding from an invalid logical operand', () => {
  const envelope = (fixture) => JSON.stringify({ lane: 'aeonic-operations', case_id: 'invalid-unicode', fixture, policy: {} });
  const invalidBinding = run(envelope({ requestText: '\uD800' }));
  assert.equal(invalidBinding.status, 1);
  assert.equal(invalidBinding.stdout, '');
  const invalidOperand = run(envelope({ request: { operation: 'equal', input: {
    left: { category: 'symbol', value: '\uD800' }, right: { category: 'symbol', value: 'a' },
  } } }));
  assert.equal(invalidOperand.status, 0, invalidOperand.stderr);
  assert.deepEqual(JSON.parse(invalidOperand.stdout).result, {
    outcome: 'diagnostic', reason: 'invalid_operand', context: { stage: 4, path: '/input/left/value' },
  });
});
