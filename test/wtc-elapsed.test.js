import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { once } from 'node:events';
import { createElapsedContext, PROFILE } from '@altopelago/aeonic/temporal-wtc-elapsed';
import { createWtcTransitionAuthority } from '../src/temporal-wtc.js';
import { createPlaygroundServer } from '../scripts/playground.mjs';
const read = (file) => readFileSync(new URL('../resources/wtc/' + file + '.json', import.meta.url));
const options = {
  mapping: read('demo-elapsed'),
  pin: {
    authority: 'demo:synthetic',
    release: '1',
    sha256: '51531c0dffb541c6980109a418fc0203c52daf38d010464e0eca5d3d6ce6bf6d',
  },
  profile: PROFILE,
  authority: createWtcTransitionAuthority({
    artifact: read('demo-authority'),
    expectedDigest: 'b59138db9ab45dab1e0d666fec85085c9a2a5b5242b363ecf9771f16d85ec017',
  }),
};
const ctx = createElapsedContext(options),
  claim = (text) => ({ datatype: 'wtc', text }),
  amount = (value) => ({ number: { category: 'finiteNumber', value } });
const last = claim('2024-06-30T23:59:59Z&Etc/UTC'),
  midnight = claim('2024-07-01T00:00:00Z&Etc/UTC');
test('exact insertion, reuse and direct difference amount', () => {
  const { result, handle } = ctx.shiftElapsed(last, amount('1.00000000001'));
  assert.equal(result.value.current.leap, 'inserted');
  assert.equal(result.value.current.fraction, '00000000001');
  assert.equal(ctx.shiftElapsed(result.value, amount('0')).result.reason, 'untrusted_provenance');
  const diff = ctx.differenceElapsed(midnight, result.value, {}, { handles: { right: handle } }).result;
  assert.deepEqual(diff.value.number, {
    category: 'exactNumber',
    coefficient: '99999999999',
    exponent: '-11',
  });
  assert.equal(
    ctx.shiftElapsed(result.value, diff.value, {}, { handles: { source: handle } }).result.value.current.utc,
    '2024-07-01T00:00:00Z',
  );
});
test('closed configuration and operand boundary', () => {
  assert.throws(() => createElapsedContext({ ...options, pin: undefined }));
  assert.throws(() =>
    createElapsedContext({ ...options, mapping: options.mapping.toString().replace('37', '37.0') }),
  );
  let reads = 0;
  const source = {
    datatype: 'wtc',
    get text() {
      reads++;
      throw Error();
    },
  };
  assert.equal(ctx.shiftElapsed(source, amount('1')).result.reason, 'invalid_request');
  assert.equal(reads, 0);
  assert.equal(ctx.evaluateText('{"a":true,"a":false}').result.reason, 'invalid_request');
  const rejected = ctx.shiftElapsed(last, amount('1e1000000')).result;
  assert.equal(rejected.stage, 'coverage');
  assert.equal(rejected.work.mapping, '2');
});
test('loopback engines agree on DST, both leap signs, and native continuation', async (t) => {
  const server = createPlaygroundServer({ python: process.env.AEONIC_TEST_PYTHON ?? 'python3' });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const steps = [];
  async function evaluate(input, source = null) {
    steps.push({
      elapsed: true,
      source,
      requestText: JSON.stringify({
        binding: 'aeonic.operations.temporal.wtc-elapsed.v1',
        operation: input.left ? 'differenceElapsed' : 'shiftElapsed',
        input,
        policy: { profile: PROFILE },
      }),
    });
    const response = await fetch('http://127.0.0.1:' + server.address().port + '/api/evaluate', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ lane: 'wtc', runtime: 'both', requestText: JSON.stringify({ steps }) }),
    });
    const { runs } = await response.json();
    for (const row of runs) assert.equal(row.status, 'completed', row.error);
    assert.deepEqual(runs[0].result, runs[1].result);
    return runs[0].result.steps.at(-1).result;
  }
  const leap = await evaluate({ source: last, duration: amount('1') });
  assert.equal(leap.value.current.leap, 'inserted');
  const next = await evaluate({ source: leap.value, duration: amount('1') }, 0);
  assert.equal(next.value.current.utc, '2024-07-01T00:00:00Z');
  assert.equal(next.work.authority, '1');
  const day = await evaluate({
    left: claim('2024-03-31T12:00:00&Test/Shift'),
    right: claim('2024-03-30T12:00:00&Test/Shift'),
  });
  assert.equal(day.value.number.coefficient, '828');
  assert.equal(day.value.number.exponent, '2');
  const deleted = await evaluate({ source: claim('2024-11-30T23:59:58Z&Etc/UTC'), duration: amount('1') });
  assert.equal(deleted.value.current.utc, '2024-12-01T00:00:00Z');
});

import {
  createWtcContext,
  createWtcTrustStore,
  registerWtcAuthority,
  WTC_BINDING,
  WTC_PROFILE,
} from '../src/temporal-wtc.js';
test('authorized gap retains settled reference conflict and maps only the boundary', () => {
  const trustStore = createWtcTrustStore();
  const w = createWtcContext({ authority: options.authority, trustStore });
  const base = { binding: WTC_BINDING, profile: WTC_PROFILE };
  const a = w.evaluate({
    ...base,
    operation: 'resolve',
    input: { claim: claim('2024-03-31T02:30:00+03:00&Test/Shift') },
    policies: { conflictAuthority: 'reference' },
  });
  const gap = { action: 'nextValid', fractionScale: '0' };
  const g = w.evaluate(
    { ...base, operation: 'materializeGap', input: { assessment: a.result.assessment }, outputPolicy: gap },
    { assessmentHandle: a.assessmentHandle },
  );
  const { outcome, work, ...m } = g.result;
  for (const conflictAuthority of ['temporal', 'reference', 'reject']) {
    const resolver = createElapsedContext({ ...options, trustStore, policies: { conflictAuthority } });
    for (const out of [
      resolver.shiftElapsed(
        { record: 'materialization.v1', ...m },
        amount('0'),
        {},
        { handles: { source: g.materializationHandle } },
      ),
      resolver.shiftElapsed(
        a.result.assessment,
        amount('0'),
        { source: { gap } },
        { handles: { source: a.assessmentHandle } },
      ),
    ]) {
      assert.equal(out.result.value.current.utc, '2024-03-31T01:00:00Z');
      assert.equal(out.result.value.gapAdjusted, true);
      assert.equal(out.result.value.resolution.conflictAuthority, 'reference');
      assert.equal(out.result.work.mapping, '3');
    }
  }
});
test('malformed providers and inconsistent evidence cannot produce trusted state', () => {
  const auth = registerWtcAuthority({
    pin: options.authority.pin,
    verify: () => true,
    identity: 'external',
    zones: ['Etc/UTC'],
    query: () => null,
  });
  const r = ctx.shiftElapsed(last, amount('0'), {}, { resolvers: { source: auth } });
  assert.equal(r.result.reason, 'invalid_provider_response');
  assert.equal(r.result.work.authority, '1');
  let calls = 0;
  const v = createElapsedContext({
    ...options,
    verify: () => {
      calls++;
      return { verified: true };
    },
  });
  const x = ctx.shiftElapsed(last, amount('0')).result.value;
  assert.equal(v.shiftElapsed({ ...x, gapAdjusted: true }, amount('0')).result.reason, 'invalid_operand');
  assert.equal(
    v.shiftElapsed(
      x,
      amount('0'),
      {},
      { evidence: '\0'.repeat(2048), resourceLimits: { verificationInputBytes: 3000 } },
    ).result.reason,
    'resource_limit',
  );
  assert.equal(calls, 0);
  assert.ok(v.shiftElapsed(x, amount('0')).handle);
  assert.equal(calls, 1);
});
test('required fields and numeric limits precede extras and deferred rational domain', () => {
  for (const out of [ctx.evaluate(null), ctx.evaluateText('null')]) assert.equal(out.result.stage, 'shape');
  assert.equal(ctx.evaluateText('{').result.stage, 'admission');
  const source = { ...claim('2024-01-01T00:00:00.1Z&Etc/UTC'), extra: true };
  assert.equal(
    ctx.shiftElapsed(source, amount('0'), {}, { resourceLimits: { fractionDigits: 0 } }).result.reason,
    'resource_limit',
  );
  const rational = {
    number: { category: 'exactRational', coefficient: '11', exponent: '10', denominator: '3' },
    history: 'none-declared',
  };
  for (const key of ['numericCharacters', 'coefficientDigits', 'exponentDigits', 'exponentMagnitude']) {
    assert.equal(
      ctx.shiftElapsed(last, rational, {}, { resourceLimits: { [key]: 1 } }).result.reason,
      'resource_limit',
    );
  }
  assert.equal(ctx.shiftElapsed(last, rational).result.reason, 'unsupported_domain');
  assert.throws(() => createElapsedContext({ ...options, mapping: '"' + String.raw`\"`.repeat(512) }));
});
test('portable origin must agree with its assessment before verification', () => {
  let calls = 0;
  const v = createElapsedContext({
    ...options,
    verify: () => {
      calls++;
      return { verified: true };
    },
  });
  const { left, right } = ctx.differenceElapsed(last, midnight).result.metadata;
  for (const input of [
    { ...left, original: right.original },
    { ...left, original: right.original, current: right.original },
  ]) {
    const out = v.shiftElapsed(input, amount('0'));
    assert.equal(out.result.reason, 'invalid_operand');
    assert.equal(out.handle, null);
  }
  assert.equal(calls, 0);
  assert.ok(v.shiftElapsed(left, amount('0')).handle);
  for (const x of [left, left.assessment]) {
    const out = v.shiftElapsed(
      { ...x, extra: true },
      amount('0'),
      {},
      { resourceLimits: { assessmentBytes: 1 } },
    );
    assert.equal(out.result.reason, 'resource_limit');
  }
  for (const duration of [
    { ...amount('12'), extra: true },
    { number: { ...amount('12').number, extra: true } },
  ]) {
    assert.equal(
      ctx.shiftElapsed(last, duration, {}, { resourceLimits: { numericCharacters: 1 } }).result.reason,
      'resource_limit',
    );
    assert.equal(ctx.shiftElapsed(last, duration).result.reason, 'invalid_operand');
  }
});

test('reject contradictory gap and overlap summaries and charge nested fields in order', () => {
  const v = createElapsedContext({ ...options, verify: () => ({ verified: true }) });
  for (const [text, choices] of [
    [
      '2024-03-31T02:30:00&Test/Shift',
      ['nextValid', 'previousValid'].map((action) => ({ gap: { action, fractionScale: '2' } })),
    ],
    ['2024-10-27T02:30:00&Test/Shift', ['earlier', 'later'].map((disambiguation) => ({ disambiguation }))],
  ]) {
    const [first, second] = choices.map(
      (left) => ctx.differenceElapsed(claim(text), last, { left }).result.metadata.left,
    );
    for (const [a, b] of [
      [first, second],
      [second, first],
    ]) {
      assert.ok(v.shiftElapsed(a, amount('0')).handle);
      const swapped = v.shiftElapsed({ ...a, original: b.original, current: b.original }, amount('0'));
      assert.equal(swapped.result.reason, 'invalid_operand');
      assert.equal(swapped.result.work.verification, '0');
    }
  }
  const x = ctx.shiftElapsed(claim('2024-06-30T23:59:59.1Z&Etc/UTC'), amount('12')).result.value;
  for (const resourceLimits of [{ fractionDigits: 0 }, { numericCharacters: 1 }]) {
    const out = v.shiftElapsed(
      { ...x, lastShift: { ...x.lastShift, extra: true } },
      amount('0'),
      {},
      { resourceLimits },
    );
    assert.equal(out.result.reason, 'resource_limit');
  }
});
