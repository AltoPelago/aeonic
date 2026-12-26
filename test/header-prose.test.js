import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateComparison, evaluateString } from '../src/header-prose.js';
import { evaluateList } from '../src/list.js';
import { establishedProse } from '../src/prose.js';

test('prose establishes text, a string operation never assigns a prose category', () => {
  const left = Object.freeze({ category: 'prose', value: 'first\n second' });
  const right = { category: 'string', value: left.value };
  const comparison = evaluateComparison({ operation: 'compare', input: { left, right } });
  assert.equal(comparison.value.value, 'equal');
  const request = { binding: 'aeonic.operations.string.v1', operation: 'concat',
    input: { operands: [left, { category: 'string', value: '\n' }] } };
  const bytes = Buffer.byteLength(JSON.stringify(request));
  assert.deepEqual(evaluateString(request, { resourceLimits: { logicalRequestBytes: bytes } }).value,
    { category: 'string', value: left.value + '\n' });
  assert.equal(evaluateString(request, { resourceLimits: { logicalRequestBytes: bytes - 1 } }).reason, 'resource_limit');
  assert.equal(left.category, 'prose');
});

test('an invalid nested occurrence is not repaired, even if not selected', () => {
  const request = { binding: 'aeonic.operations.list.v1', operation: 'at', input: { operands: [
    { category: 'list', elements: [{ category: 'string', value: 'a' }, { category: 'prose', value: ' a' }] },
    { category: 'finiteNumber', value: '0' },
  ] } };
  assert.equal(evaluateList(request, { target: 'header-prose' }).reason, 'invalid_operand');
  for (const text of ['', 'a ', ' a\n\tb', 'x\n\ny', '😀']) assert.ok(establishedProse(text));
  for (const text of ['\r', '\na', ' a\n b', 'a\n \nb', 'a\n']) assert.ok(!establishedProse(text));
});

test('comparison checks reached limits and the left operand first', () => {
  const left = { category: 'prose', value: 'a\na\n' };
  const right = { category: 'prose', value: ' x' };
  const compare = (a, b) => evaluateComparison({ operation: 'compare', input: { left: a, right: b } },
    { resourceLimits: { maxStringScalars: 1 } });
  assert.equal(compare(left, right).reason, 'resource_limit');
  assert.equal(compare({ category: 'boolean', value: 0 }, right).context.path, '/input/left/value');
  assert.equal(compare({ category: 'prose', value: '😀' }, left).context.path, '/input/right/value');
  assert.equal(compare({ category: 'prose', value: '😀' }, { category: 'string', value: '😀' }).value.value, 'equal');
});

test('invalid prose at the exact admitted shape does not cost a synthetic value field', () => {
  for (const operand of [{ category: 'prose' }, { category: 'prose', value: ' ' }]) {
    const request = { binding: 'aeonic.operations.string.v1', operation: 'length', input: { operands: [operand] } };
    const bytes = Buffer.byteLength(JSON.stringify(request));
    const resourceLimits = { logicalRequestBytes: bytes, nodes: 'value' in operand ? 8 : 7 };
    assert.equal(evaluateString(request, { resourceLimits }).reason, 'invalid_operand');
    assert.equal(evaluateString(request, { resourceLimits: { logicalRequestBytes: bytes - 1 } }).reason, 'resource_limit');
  }
});
