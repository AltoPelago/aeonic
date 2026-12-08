import test from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { evaluateKnownOffsetArithmetic as evaluate, evaluateKnownOffsetArithmeticText as text,
  TEMPORAL_KNOWN_OFFSET_ARITHMETIC_PROFILE as profile } from '../src/temporal-known-offset-arithmetic.js';
import { evaluateArithmetic } from '../src/arithmetic.js';
import { RationalJsonNumber } from '../src/rational-json.js';
const authored = value => ({ temporal: { category: 'knownOffsetDateTime', value } });
const number = (value, history = 'none-declared') => ({ number: { category: 'finiteNumber', value }, history });
const request = (operation, a, b) => ({ operation, input: { context: { profile }, ...(operation === 'shiftClock' ? { value: a, amount: b } : { left: a, right: b }) } });
const a = authored('2024-03-01T10:00:00.125+01:00'), b = authored('2024-03-01T09:00:00Z');
const diagnostic = (r, reason, stage, path = null) => assert.deepEqual(r, { outcome: 'diagnostic', reason, context: { stage, path } });

test('difference is a reusable exact numerical bundle with separate temporal metadata', () => {
  const q = request('difference', a, b), r = evaluate(q);
  assert.deepEqual(r.value, { number: { category: 'exactNumber', coefficient: '125', exponent: '-3' }, history: 'none-declared' });
  assert.deepEqual(r.metadata.operandOffset, { left: '+01:00', right: 'Z' });
  assert.deepEqual(evaluate(request('shiftClock', b, r.value)).value.temporal.pieces, [{ kind: 'point', at: '2024-03-01T09:00:00.125' }]);
  assert.equal(evaluateArithmetic({ operation: 'multiply', input: { left: r.value, right: number('8') } }).value.number.coefficient, '1');
  assert.deepEqual(q, request('difference', a, b));
});

test('different zero frames retain identity in metadata while subtraction gives unsigned zero', () => {
  const r = evaluate(request('difference', authored('2024-03-01T10:00:00+01:00'), authored('2024-03-01T09:00:00+00:00')));
  assert.deepEqual(r.value.number, { category: 'exactNumber', coefficient: '0', exponent: '0' });
  assert.deepEqual(r.metadata.operandOriginalOffset, { left: '+01:00', right: '+00:00' });
});

test('zero shifts preserve independent origins, frame spelling and both sticky histories', () => {
  const v = { ...a, originDateGranularity: 'year', originClockForm: 'hour', history: { clamping: 'clamping-declared', approximation: 'none-declared' } };
  const r = evaluate(request('shiftClock', v, number('-0e1000000', 'approximation-declared')), { resourceLimits: { maxWorkspaceDigits: 0 } });
  assert.equal(r.value.originDateGranularity, 'year'); assert.equal(r.value.temporal.offset, '+01:00');
  assert.deepEqual(r.value.history, { clamping: 'clamping-declared', approximation: 'approximation-declared' });
  assert.equal(r.metadata.clamping, 'not-applied');
  diagnostic(evaluate(request('shiftClock', v, number('0e1000001'))), 'resource_limit', 4, '/input/amount/number/value');
});

test('complete sets retain gaps, flags and original offset through chaining', () => {
  const v = { temporal: { category: 'knownOffsetDateTimeSet', offset: '+00:00', pieces: [
    { kind: 'interval', start: '2024-03-01T09:00:00', end: '2024-03-01T10:00:00', includeStart: false, includeEnd: false },
    { kind: 'interval', start: '2024-03-01T10:00:00', end: '2024-03-01T11:00:00', includeStart: false, includeEnd: true }] },
    originDateGranularity: 'undeclared', originClockForm: 'minute', history: { clamping: 'none-declared', approximation: 'none-declared' }, originalOffset: 'Z' };
  const forward = evaluate(request('shiftClock', v, number('.125'))).value;
  const back = evaluate(request('shiftClock', forward, number('-.125'))).value;
  assert.deepEqual(back, v);
});

test('excluded upper boundary translates inward or rejects the whole out-of-domain set', () => {
  const v = authored('9999-12-31T23:59Z');
  const r = evaluate(request('shiftClock', v, number('-.125')));
  assert.equal(r.value.temporal.pieces[0].end, '9999-12-31T23:59:59.875');
  diagnostic(evaluate(request('shiftClock', v, number('.125'))), 'unrepresentable_result', 6);
  diagnostic(evaluate(request('shiftClock', authored('0001-01-01T00:00:00Z'), number('-.1'))), 'unrepresentable_result', 6);
});

test('new profile is explicit and configuration cannot select conversion or raise limits', () => {
  const q = request('shiftClock', a, number('1')); delete q.input.context;
  diagnostic(evaluate(q), 'invalid_policy', 3, '/input/policy/profile');
  q.input.policy = { profile: 'aeonic.operations.temporal.known-offset.v1' };
  diagnostic(evaluate(q), 'unsupported_profile', 3, '/input/policy/profile');
  q.operation = 'convert'; diagnostic(evaluate(q), 'unsupported_operation', 2, '/operation');
});

test('supported validation precedes deferred domains, then work precedes singleton eligibility', () => {
  const deferred = authored('2024-03-01T09:00-00:00');
  diagnostic(evaluate(request('shiftClock', deferred, number('bad'))), 'invalid_operand', 4, '/input/amount/number/value');
  const q = request('difference', authored('2024-03-01T09:00Z'), b);
  diagnostic(evaluate(q, { resourceLimits: { maxWork: 0, maxWorkspaceDigits: 0 } }), 'resource_limit', 6);
  diagnostic(evaluate(q, { resourceLimits: { maxWorkspaceDigits: 0 } }), 'incompatible_operand', 6, '/input/left/temporal');
});

test('numeric guard and known-arity field precedence follows the owning contract', () => {
  const amount = { number: { category: 'exactNumber', coefficient: '123', exponent: '999' }, history: 'none-declared' };
  diagnostic(evaluate(request('shiftClock', a, amount), { resourceLimits: { maxCoefficientDigits: 2, maxExponentMagnitude: 2 } }), 'resource_limit', 4, '/input/amount/number/coefficient');
  const q = request('difference', a, b); q.input.amount = number('1'); q.input.value = a;
  diagnostic(evaluate(q), 'invalid_operand', 2, '/input/value');
});

test('compact huge shifts deny workspace before bounds without exponent expansion', () => {
  for (const value of ['1e1000000', '1e-1000000']) diagnostic(evaluate(request('shiftClock', a, number(value))), 'resource_limit', 6);
  diagnostic(evaluate(request('shiftClock', a, number('1e1000000')), { resourceLimits: { maxWorkspaceDigits: 2000000 } }), 'unrepresentable_result', 6);
});

test('difference cancellation still pays workspace and scalar output guards', () => {
  diagnostic(evaluate(request('difference', a, a), { resourceLimits: { maxWorkspaceDigits: 15 } }), 'resource_limit', 6);
  diagnostic(evaluate(request('difference', a, b), { resourceLimits: { maxCoefficientDigits: 2 } }), 'resource_limit', 7);
  diagnostic(evaluate(request('difference', a, b), { resourceLimits: { maxExponentMagnitude: 2 } }), 'resource_limit', 7);
});

test('raised precision avoids host integer-string limits and preserves canonical digits', () => {
  const fraction = '1' + '0'.repeat(4499) + '1';
  const limits = { maxTemporalCharacters: 6000, maxFractionDigits: 5000, maxWorkspaceDigits: 6000, maxCoefficientDigits: 5000 };
  const r = evaluate(request('difference', authored('2024-03-01T00:00:00.' + fraction + 'Z'), authored('2024-03-01T00:00:00Z')), { resourceLimits: limits });
  assert.equal(r.value.number.coefficient, fraction); assert.equal(r.value.number.exponent, '-4501');
});

test('native admission rejects getters/proxies without callbacks and accepts cross-realm arrays', () => {
  let reads = 0; const bad = {}; Object.defineProperty(bad, 'operation', { enumerable: true, get() { reads++; throw Error('invoked'); } });
  assert.throws(() => evaluate(bad), TypeError); assert.equal(reads, 0);
  const proxy = new Proxy({}, { getPrototypeOf() { reads++; throw Error('invoked'); } });
  assert.throws(() => evaluate(proxy), TypeError); assert.equal(reads, 0);
  const q = request('shiftClock', a, { number: { category: 'exactRational', payload: runInNewContext('[1,2,3]') } });
  diagnostic(evaluate(q), 'unsupported_domain', 5, '/input/amount/number/category');
});

test('raw and structured ingress retain their own bytes, duplicate keys and deferred numeric spelling', () => {
  diagnostic(text('{"operation":"shiftClock","operation":"difference","input":{}}'), 'invalid_operand', 2);
  diagnostic(text('['.repeat(1500) + '0' + ']'.repeat(1500)), 'resource_limit', 1);
  const q = request('shiftClock', a, { number: { category: 'exactRational', payload: new RationalJsonNumber('-0') } });
  const raw = JSON.stringify(q).replace('{"text":"-0"}', '-0');
  diagnostic(evaluate(q, { resourceLimits: { maxRequestBytes: Buffer.byteLength(raw) - 1 } }), 'resource_limit', 1);
});

test('trusted limits and the singleton complete capability list reject malformed settings', () => {
  const q = request('shiftClock', a, number('0'));
  for (const resourceLimits of [null, [], { unknown: 1 }, { maxWork: true }, { maxWork: -1 }]) assert.throws(() => evaluate(q, { resourceLimits }), TypeError);
  for (const capabilities of [[], ['arithmetic', 'arithmetic'], Array(1), undefined, ['conversion']]) assert.throws(() => evaluate(q, { capabilities }), TypeError);
});
