import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateKnownOffset as evaluate, evaluateKnownOffsetText as text, TEMPORAL_KNOWN_OFFSET_PROFILE as profile } from '../src/temporal-known-offset.js';
import { RationalJsonNumber } from '../src/rational-json.js';
const authored = value => ({ temporal: { category: 'knownOffsetDateTime', value } });
const request = (value, destinationOffset = 'Z') => ({ operation: 'convert', input: { value, policy: { profile, destinationOffset } } });
const source = authored('2024-03-01T10:30:00.1000+01:00');
const code = (result, reason, stage, path = null) => assert.deepEqual(result, { outcome: 'diagnostic', reason, context: { stage, path } });

test('conversion chains preserve original offset, exact fractions and independent histories', () => {
  const operand = { ...source, originDateGranularity: 'year', originClockForm: 'hour', history: { clamping: 'clamping-declared', approximation: 'approximation-declared' } };
  const first = evaluate(request(operand)), second = evaluate(request(first.value, '+02:00'));
  assert.equal(second.value.temporal.pieces[0].at, '2024-03-01T11:30:00.1');
  assert.equal(second.value.originalOffset, '+01:00'); assert.equal(second.value.temporal.offset, '+02:00');
  assert.deepEqual(second.value.history, operand.history); assert.equal(second.value.originClockForm, 'hour');
  assert.equal(second.metadata.evaluation, 'exact-for-policy'); assert.equal(second.metadata.clamping, 'not-applied');
  assert.equal(source.temporal.value, '2024-03-01T10:30:00.1000+01:00');
});

test('zero frame identity and original claims remain distinct from exact set equality', () => {
  const a = evaluate(request(authored('2024-03-01T09:00:00Z'), '+00:00'));
  const b = evaluate(request(authored('2024-03-01T09:00:00+00:00'), '+00:00'));
  assert.deepEqual(a.value.temporal, b.value.temporal); assert.notEqual(a.value.originalOffset, b.value.originalOffset);
  const result = evaluate({ operation: 'equal', input: { left: a.value, right: b.value, context: { profile } } });
  assert.equal(result.value.value, 'equal'); assert.deepEqual(result.metadata.operandOriginalOffset, { left: 'Z', right: '+00:00' });
});

test('clock contexts, unknown offsets, date-less clocks, second 60 and extra claims stay deferred', () => {
  for (const v of [authored('09:30Z'), authored('2024-03-01T09:30-00:00'), authored('2024-03-01T09:30:60Z'),
    authored('2024-03-01T09:30Z&Europe/Paris'), { ...source, clockModel: 'direct' }, { ...source, timescale: 'TAI' }]) {
    code(evaluate(request(v)), 'unsupported_domain', 5, '/input/value/temporal/category');
  }
});

test('policy and operand precedence, aggregate pieces and required explicit profile fail closed', () => {
  const r = request(source); delete r.input.policy.profile; code(evaluate(r), 'invalid_policy', 3, '/input/policy/profile');
  code(evaluate(request(authored('bad'), '-00:00')), 'invalid_policy', 3, '/input/policy/destinationOffset');
  code(evaluate({ operation: 'equal', input: { left: authored('09:30Z'), right: authored('bad'), context: { profile } } }), 'invalid_operand', 4, '/input/right/temporal/value');
  code(evaluate({ operation: 'equal', input: { left: source, right: source, context: { profile } } }, { resourceLimits: { maxInputPieces: 1 } }), 'resource_limit', 4, '/input/right/temporal');
});

test('fraction admission and trimming stay exact at raised precision', () => {
  const f = '0'.repeat(12000) + '1';
  const r = evaluate(request(authored('2024-03-01T10:30:00.' + f + '+01:00')), { resourceLimits: { maxTemporalCharacters: 13000, maxFractionDigits: 13000 } });
  assert.equal(r.value.temporal.pieces[0].at, '2024-03-01T09:30:00.' + f);
  assert.equal(text(JSON.stringify(request(source)) + '\n').outcome, 'value');
  code(evaluate(request(authored('2024-03-01T09:30Z\n'))), 'invalid_operand', 4, '/input/value/temporal/value');
});

test('byte admission uses minimal UTF-8 and depth starts at one', () => {
  const r = request(source); r.input.context = { profile: 'é😀\u2028/\n' };
  const bytes = Buffer.byteLength(JSON.stringify(r));
  assert.equal(evaluate(r, { resourceLimits: { maxRequestBytes: bytes, maxRequestDepth: 4 } }).outcome, 'value');
  code(evaluate(r, { resourceLimits: { maxRequestBytes: bytes - 1 } }), 'resource_limit', 1);
  code(evaluate(r, { resourceLimits: { maxRequestDepth: 3 } }), 'resource_limit', 1);
  const raw = JSON.stringify(r).replace('é', '\\u00e9');
  code(text(raw, { resourceLimits: { maxRequestBytes: bytes } }), 'resource_limit', 1);
});

test('raw admission rejects deep bodies before decoding and duplicate keys at stage 2', () => {
  code(text('['.repeat(1051) + '0' + ']'.repeat(1051), { resourceLimits: { maxRequestDepth: 1 } }), 'resource_limit', 1);
  code(text('{"operation":"convert","operation":"compare","input":{}}'), 'invalid_operand', 2);
});

test('native admission bounds shared graphs, cycles, scalar strings and exact raw tokens', () => {
  let dag = { leaf: 'x' }; for (let i = 0; i < 24; i++) dag = { a: dag, b: dag };
  code(evaluate({ operation: 'convert', input: { value: { temporal: { category: 'container', dag } }, policy: { profile, destinationOffset: 'Z' } } }), 'resource_limit', 1);
  const cycle = {}; cycle.self = cycle; code(evaluate(cycle), 'invalid_operand', 2);
  code(evaluate(request(authored('bad\uD800'))), 'invalid_operand', 1);
  const r = request({ temporal: { category: 'container', n: new RationalJsonNumber('-0') } });
  const bytes = Buffer.byteLength(JSON.stringify(r).replace('{"text":"-0"}', '-0'));
  code(evaluate(r, { resourceLimits: { maxRequestBytes: bytes } }), 'unsupported_domain', 5, '/input/value/temporal/category');
  code(evaluate(r, { resourceLimits: { maxRequestBytes: bytes - 1 } }), 'resource_limit', 1);
});

test('trusted options reject null limits, unknown limits, sparse and duplicate capabilities', () => {
  for (const options of [{ resourceLimits: null }, { resourceLimits: { maxWork: true } }, { resourceLimits: { typo: 1 } },
    { capabilities: [] }, { capabilities: Array(1) }, { capabilities: ['conversion', 'conversion'] }, { capabilities: undefined }]) assert.throws(() => evaluate(request(source), options), TypeError);
  assert.equal(evaluate(request(source), { capabilities: ['conversion'] }).outcome, 'value');
  code(evaluate(request(source), { capabilities: ['relations'] }), 'unsupported_operation', 2, '/operation');
});

test('native host boundaries reject effectful objects without invoking getters', () => {
  let visits = 0; const value = { get input() { visits++; return {}; } };
  assert.throws(() => evaluate(value), TypeError); assert.equal(visits, 0);
  assert.throws(() => evaluate(new Proxy({}, { getPrototypeOf() { throw new Error('proxy trap'); } })), TypeError);
});
