import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { evaluateComparison, evaluateComparisonText, parseStrictJson } from '../src/index.js';

const symbol = (value) => ({ category: 'symbol', value });
const number = (value) => ({ category: 'finiteNumber', value });
const request = (left, right) => ({ operation: 'compare', input: { left, right } });

test('logical operand representations survive exact comparison unchanged', () => {
  const input = request(number('1.0'), number('1e0'));
  const before = structuredClone(input);
  assert.equal(evaluateComparison(input).value.value, 'equal');
  assert.deepEqual(input, before);
});

test('a returned named declaration can be edited without changing caller context', () => {
  const input = request(symbol('low'), symbol('high'));
  input.input.context = { declarations: [{ id: 'temperature', version: '1', order: [symbol('low'), symbol('high')] }] };
  input.input.policy = { symbols: { mode: 'declared-order', declaration: { reference: { id: 'temperature', version: '1' } } } };
  const before = structuredClone(input);
  const result = evaluateComparison(input);
  result.metadata.effectivePolicy.symbols.order.reverse();
  result.metadata.effectivePolicy.symbols.reference.id = 'changed';
  assert.deepEqual(input, before);
  assert.equal(evaluateComparison(input).value.value, 'less');
});

test('native binary floats do not become exact logical numeric operands', () => {
  const result = evaluateComparison(request(number(0.1), number('0.1')));
  assert.equal(result.reason, 'invalid_operand');
  assert.ok(!Object.hasOwn(result, 'value'));
});

test('trusted configuration errors remain API errors', () => {
  assert.throws(() => evaluateComparison(request(number('1'), number('2')), {
    resourceLimits: { maxNumericCharacters: true },
  }), TypeError);
});

test('duplicate decoded JSON keys are rejected, including inside opaque payloads', () => {
  assert.throws(() => parseStrictJson('{"profile":1,"\\u0070rofile":2}'), SyntaxError);
  const result = evaluateComparisonText('{"operation":"compare","input":{"left":{"category":"container","value":{"a":1,"a":2}},"right":{"category":"finiteNumber","value":"1"}}}');
  assert.deepEqual(result, { outcome: 'diagnostic', reason: 'invalid_operand', context: { stage: 2, path: null } });
});

test('quoted punctuation and escaped quotes do not become structure or duplicate keys', () => {
  const value = { a: '{"same":1,"same":2}', b: ['a"b', { a: 3 }] };
  assert.deepEqual(parseStrictJson(JSON.stringify(value)), value);
});

test('deep structured fixtures reach admission without recursive outer decoder failure', () => {
  const deep = '['.repeat(10000) + '0' + ']'.repeat(10000);
  const text = '{"lane":"aeonic-operations","case_id":"deep","fixture":{"request":{"operation":"compare","input":{"left":{"category":"container","value":' + deep + '},"right":{"category":"finiteNumber","value":"1"}}}},"policy":{}}';
  const completed = spawnSync(process.execPath, ['scripts/cts-adapter.mjs'], { input: text, encoding: 'utf8' });
  assert.equal(completed.status, 0, completed.stderr);
  assert.equal(JSON.parse(completed.stdout).result.reason, 'resource_limit');
});

test('invalid fixture bindings fail the harness rather than inventing an operation result', () => {
  for (const fixture of [{}, { request: {}, requestText: '{}' }, { requestText: 42 }, { requestText: '\uD800' }]) {
    const completed = spawnSync(process.execPath, ['scripts/cts-adapter.mjs'], {
      input: JSON.stringify({ lane: 'aeonic-operations', case_id: 'invalid-fixture', fixture, policy: {} }), encoding: 'utf8',
    });
    assert.equal(completed.status, 1);
    assert.equal(completed.stdout, '');
  }
});

test('exact comparisons agree with an independent bounded integer arithmetic oracle', () => {
  let state = 0x12345678;
  const next = () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state; };
  for (let i = 0; i < 2000; i += 1) {
    const a = BigInt(next()) * BigInt(next()) * (next() % 2 ? -1n : 1n);
    const b = BigInt(next()) * BigInt(next()) * (next() % 2 ? -1n : 1n);
    const x = next() % 41 - 20; const y = next() % 41 - 20;
    const left = a * 10n ** BigInt(x + 20); const right = b * 10n ** BigInt(y + 20);
    const expected = left < right ? 'less' : left > right ? 'greater' : 'equal';
    assert.equal(evaluateComparison(request(number(`${a}e${x}`), number(`${b}e${y}`))).value.value, expected);
  }
});
