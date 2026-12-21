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
