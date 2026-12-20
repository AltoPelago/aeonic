import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { parseStrictJson } from '../src/json.js';

// The shift has no provider argument. Fail closed if it reaches a resolver
// module, or tries to fall back to the host timezone in this fresh process.
const counter = new Int32Array(new SharedArrayBuffer(4));
register(new URL('./civil-day-observer.mjs', import.meta.url), { data: counter });
function unexpected() {
  Atomics.add(counter, 0, 1);
  throw new Error('Unexpected host clock access');
}
globalThis.Date = new Proxy(Date, { apply: unexpected, construct: unexpected, get: unexpected });
Intl.DateTimeFormat = unexpected;
const { createCivilDayContext, LIMITS } = await import('../src/temporal-wtc-civil-day.js');
const { lane, fixture, policy } = parseStrictJson(readFileSync(0, 'utf8'));
const limits = policy.resourceLimits;
if (
  lane !== 'aeonic-temporal-wtc-civil-day' ||
  !limits ||
  !Object.keys(LIMITS).every((k) => Object.hasOwn(limits, k)) ||
  Object.hasOwn(fixture, 'request') === Object.hasOwn(fixture, 'requestText')
) {
  throw new TypeError('Invalid civil-day harness input');
}
const ctx = createCivilDayContext(fixture.context);
const result = Object.hasOwn(fixture, 'request')
  ? ctx.shiftCivilDay(fixture.request, limits)
  : ctx.shiftCivilDayText(fixture.requestText, limits);
const ok = result.outcome === 'derived';
const errors = ok ? [] : [{ code: result.reason, path: null, span: null, phase: null }];
console.log(
  JSON.stringify({
    ok,
    warnings: [],
    errors,
    result: { result, authorityLookups: Atomics.load(counter, 0) },
  }),
);
