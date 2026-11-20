import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { evaluateCivilAnchor as evaluateAeonicCivilAnchor, evaluateCivilAnchorText as evaluateAeonicCivilAnchorText } from '@altopelago/aeonic/temporal-civil-anchor';
const profile = 'aeonic.operations.temporal.civil-anchor.v1';
const request = () => ({ operation: 'anchor', input: {
  anchor: { temporal: { category: 'civilDate', value: '2024-02-28' } },
  clock: { temporal: { category: 'civilClock', value: '09:30:00' } }, context: { profile },
} });

test('trusted anchoring capabilities reject sparse lists in both public APIs', () => {
  const inherited = Array(1); Object.setPrototypeOf(inherited, Object.assign(Object.create(Array.prototype), { 0: 'anchoring' }));
  for (const capabilities of [Array(1), ['anchoring', ,], [, 'anchoring'], inherited, [], ['anchoring', 'anchoring'], [undefined], ['other']]) {
    assert.throws(() => evaluateAeonicCivilAnchor(request(), { capabilities }), TypeError);
    assert.throws(() => evaluateAeonicCivilAnchorText(JSON.stringify(request()), { capabilities }), TypeError);
  }
  assert.equal(evaluateAeonicCivilAnchor(request(), { capabilities: ['anchoring'] }).outcome, 'value');
  assert.equal(evaluateAeonicCivilAnchorText(JSON.stringify(request()), { capabilities: ['anchoring'] }).outcome, 'value');
});

test('long zero-prefix fractions have bounded runtime and retain exact coordinates', () => {
  // Interpreted regex execution exposes suffix rescanning instead of relying on
  // JIT optimizations. This bounds the complete public API path, not a helper.
  const script = `
    import assert from 'node:assert/strict';
    import { evaluateCivilAnchor as native, evaluateCivilAnchorText as text } from '@altopelago/aeonic/temporal-civil-anchor';
    const fraction = '0'.repeat(65536) + '1';
    const limits = { maxRequestBytes: 262144, maxTemporalCharacters: 65550, maxFractionDigits: 65540 };
    const request = clock => ({ operation: 'anchor', input: { anchor: { temporal: { category: 'civilDate', value: '2024-02-28' } }, clock, context: { profile: '${profile}' } } });
    const authored = { temporal: { category: 'civilClock', value: '09:30:00.' + fraction } };
    for (const evaluate of [q => native(q, { resourceLimits: limits }), q => text(JSON.stringify(q), { resourceLimits: limits })]) {
      assert.equal(evaluate(request(authored)).value.temporal.pieces[0].at, '2024-02-28T09:30:00.' + fraction);
      assert.equal(evaluate(request({ temporal: { category: 'civilClock', value: '09:30:00.' + fraction + '000' } })).value.temporal.pieces[0].at, '2024-02-28T09:30:00.' + fraction);
      const derived = { temporal: { category: 'civilClockSet', pieces: [{ kind: 'point', at: { day: '0', time: '09:30:00.' + fraction } }] }, originClockForm: 'second', history: 'none-declared' };
      assert.equal(evaluate(request(derived)).value.temporal.pieces[0].at, '2024-02-28T09:30:00.' + fraction);
      derived.temporal.pieces[0].at.time += '0';
      assert.equal(evaluate(request(derived)).reason, 'invalid_operand');
    }
    console.log('exact fractions preserved');
  `;
  const result = spawnSync(process.execPath, ['--regexp-interpret-all', '--input-type=module', '-e', script], { encoding: 'utf8', timeout: 10000 });
  assert.equal(result.status, 0, result.error?.message ?? result.stderr);
  assert.match(result.stdout, /exact fractions preserved/);
});
