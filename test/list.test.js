import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  BINDING,
  createListContext,
  evaluateList,
  evaluateListText,
  listOperation as run,
} from '@altopelago/aeonic/list';
import { evaluateJavaScript, evaluatePython } from '../scripts/playground-evaluator.mjs';
const list = (...elements) => ({ category: 'list', elements });
const num = (value) => ({ category: 'finiteNumber', value });
const request = (operand) => ({ binding: BINDING, operation: 'reverse', input: { operands: [operand] } });
const lex = JSON.parse(readFileSync(new URL('list-values.json', import.meta.url)));
test('lexical families including unused branches and escaped scalars', () => {
  for (const [group, rows] of Object.entries(lex))
    for (const [category, value] of rows) {
      const x = { category, value };
      if (category === 'reference') x.kind = 'clone';
      const r = run('at', [list(num('1'), x), num('0')]);
      assert.equal(r.outcome, group === 'yes' ? 'value' : 'diagnostic', value);
      if (group === 'no') assert.equal(r.reason, 'invalid_operand');
    }
});
test('list operations detach all occurrences and preserve only returned metadata', () => {
  const x = { ...num('1_000'), metadata: { datatype: 'custom<list<decimal>, radix[2]>' } };
  const result = run('concat', [list(x), list(x)]);
  result.value.elements[0].metadata.datatype = 'new';
  assert.deepEqual(result.value.elements[1], x);
  assert.equal(x.metadata.datatype, 'custom<list<decimal>, radix[2]>');
  const nested = {
    ...list(x),
    metadata: {
      attributes: [{ key: 'link', value: { category: 'reference', kind: 'clone', value: '~items[0]' } }],
    },
  };
  assert.equal(run('at', [list(nested), num('-1')]).metadata.referencesPresent, true);
  assert.equal(run('reverse', [nested]).metadata.referencesPresent, false);
});
test('bounds, work and output guards are independent', () => {
  const v = list(num('-0'), num('1.0'));
  const ctx = createListContext({ resourceLimits: { listWork: 0 } });
  assert.equal(ctx.evaluate(request(v)).stage, 'work');
  const r = ctx.evaluate(request(v), { resourceLimits: { listWork: 3 } });
  const bytes = Buffer.byteLength(JSON.stringify(r));
  assert.deepEqual(run('reverse', [v], {}, { resourceLimits: { resultBytes: bytes - 1 } }), {
    outcome: 'diagnostic',
    stage: 'output',
    reason: 'resource_limit',
    work: '3',
  });
  assert.equal(run('slice', [v, num('-1e999999'), num('1e999999')]).work, '3');
  assert.equal(
    run('at', [v, num('0.0_0')], {}, { resourceLimits: { numericBytes: 4 } }).reason,
    'resource_limit',
  );
  assert.equal(run('length', [v], {}, { capabilities: [] }).reason, 'unsupported_capability');
  assert.throws(() => createListContext({ resourceLimits: { listWork: false } }), TypeError);
});
test('admission bounds graph visits without invoking getters', () => {
  let x = list();
  for (let n = 0; n < 20; n++) x = list(x, x);
  assert.equal(evaluateList(request(x)).reason, 'resource_limit');
  let reads = 0;
  const y = {
    get category() {
      reads++;
      return 'list';
    },
  };
  assert.equal(evaluateList(request(y)).reason, 'invalid_request');
  assert.equal(reads, 0);
  assert.equal(evaluateListText('{"a":true,"a":false}').reason, 'invalid_request');
  const a = [];
  a.push(a);
  assert.equal(evaluateList(a).reason, 'invalid_request');
});
test('both playground workers run the list API', async () => {
  const q = JSON.stringify(request(list(num('2'), num('1'))));
  const expected = evaluateListText(q);
  for (const r of [await evaluateJavaScript('list', q), await evaluatePython('list', q, 'python3')])
    assert.deepEqual(r.result, expected);
});
test('datatype grammar and numeric operand precedence', () => {
  const reverse = (datatype) => run('reverse', [list({ ...num('1'), metadata: { datatype } })]);
  for (const t of ['string<number>', 'custom<int32<n>>', 'list<string<number>>'])
    assert.equal(reverse(t).reason, 'invalid_operand');
  for (const t of ['string', 'custom<number>', 'list</* note */number>'])
    assert.equal(reverse(t).outcome, 'value');
  const limited = (operand) => run('length', [operand], {}, { resourceLimits: { numericBytes: 0 } });
  for (const operand of [num('1'), { number: num('1') }])
    assert.equal(limited(operand).reason, 'resource_limit');
  assert.equal(limited(list(num('1'))).outcome, 'value');
});
