import test from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { evaluateKnownOffsetMaterialization as evaluate, evaluateKnownOffsetMaterializationText as text, TEMPORAL_KNOWN_OFFSET_MATERIALIZATION_PROFILE as profile } from '@altopelago/aeonic/temporal-known-offset-materialization';
import { evaluateKnownOffset as convert, TEMPORAL_KNOWN_OFFSET_PROFILE as conversionProfile } from '../src/temporal-known-offset.js';
import { RationalJsonNumber } from '../src/rational-json.js';
const authored = value => ({ temporal: { category: 'knownOffsetDateTime', value } });
const request = value => ({ operation: 'materialize', input: { value, policy: { profile, dateGranularity: 'day', clockForm: 'second' } } });
const source = authored('2024-03-01T09:30:00.1000+00:00');
const code = (result, reason, stage, path = null) => assert.deepEqual(result, { outcome: 'diagnostic', reason, context: { stage, path } });

test('materialized bundles chain through conversion and keep source claims and histories', () => {
  const input = { ...source, history: { clamping: 'clamping-declared', approximation: 'approximation-declared' }, originDateGranularity: 'year', originClockForm: 'hour' };
  const first = evaluate(request(input));
  assert.equal(first.literal, '2024-03-01T09:30:00.1+00:00');
  const converted = convert({ operation: 'convert', input: { value: first.value, policy: { profile: conversionProfile, destinationOffset: 'Z' } } });
  const second = evaluate(request(converted.value)), again = evaluate(request(second.value));
  assert.equal(second.literal, '2024-03-01T09:30:00.1Z');
  assert.deepEqual(second, again); assert.equal(second.value.originalOffset, '+00:00');
  assert.deepEqual(second.value.history, input.history); assert.equal(second.value.originClockForm, 'hour');
  assert.equal(input.temporal.value, '2024-03-01T09:30:00.1000+00:00');
});

test('native ingress rejects host hooks, proxies, subclasses and sparse data without executing them', () => {
  let effects = 0;
  const getter = { get input() { effects++; return {}; } };
  const fn = () => {}; Object.defineProperty(fn, 'toJSON', { get() { effects++; return () => request(source); } });
  const proxy = new Proxy({}, { getPrototypeOf() { effects++; throw Error('trap'); } });
  class SubArray extends Array {}
  const raw = Object.create(RationalJsonNumber.prototype); Object.defineProperty(raw, 'text', { get() { effects++; return '-0'; } });
  for (const value of [getter, fn, proxy, new SubArray(), raw, [undefined], Array(1), 1n, new Date()]) assert.throws(() => evaluate(value), TypeError);
  assert.equal(effects, 0);
});

test('ordinary cross-realm arrays, null-prototype records and exact raw tokens retain admission behavior', () => {
  const derived = evaluate(request(source)).value;
  const foreign = runInNewContext('[]'); foreign.push(...derived.temporal.pieces); derived.temporal.pieces = foreign;
  assert.equal(evaluate(request(derived)).outcome, 'value');
  assert.equal(evaluate(Object.assign(Object.create(null), request(source))).outcome, 'value');
  const logical = request({ temporal: { category: 'container', n: new RationalJsonNumber('-0') } });
  const raw = JSON.stringify(logical).replace('{"text":"-0"}', '-0'), bytes = Buffer.byteLength(raw);
  code(evaluate(logical, { resourceLimits: { maxRequestBytes: bytes } }), 'unsupported_domain', 5, '/input/value/temporal/category');
  code(evaluate(logical, { resourceLimits: { maxRequestBytes: bytes - 1 } }), 'resource_limit', 1);
  code(text('{"operation":"materialize","operation":"materialize","input":{}}'), 'invalid_operand', 2);
});

test('trusted materialization options are closed and require a dense singleton capability list', () => {
  for (const options of [{ resourceLimits: null }, { resourceLimits: { maxOutputCharacters: true } }, { resourceLimits: { typo: 1 } },
    { capabilities: [] }, { capabilities: Array(1) }, { capabilities: ['materialization', 'materialization'] }, { capabilities: undefined }]) assert.throws(() => evaluate(request(source), options), TypeError);
  assert.equal(evaluate(request(source), { capabilities: ['materialization'] }).outcome, 'value');
});

test('shared native graphs and wide records hit byte admission before unbounded expansion', () => {
  let dag = {}; for (let i = 0; i < 24; i++) dag = { a: dag, b: dag };
  code(evaluate(request({ temporal: { category: 'container', dag } })), 'resource_limit', 1);
  const cycle = {}; cycle.self = cycle; code(evaluate(cycle), 'invalid_operand', 2);
  const wide = Object.fromEntries(Array.from({ length: 10000 }, (_, i) => ['k' + i, 0]));
  code(evaluate(wide, { resourceLimits: { maxRequestBytes: 7 } }), 'resource_limit', 1);
});
