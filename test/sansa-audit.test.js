import assert from 'node:assert/strict';
import test from 'node:test';
import { observeSansaComparison } from '../scripts/sansa-comparison-adapter.mjs';

test('audit preserves native diagnostics without manufacturing values or Aeonic stages', () => {
  const native = { ok: false, outcome: 'diagnostic', reason: 'mixed_categories', message: 'different domains' };
  const result = observeSansaComparison({ fixture: { request: { operation: 'equal', input: {} } } }, () => native);
  assert.equal(result.native, native);
  assert.equal(result.projected.reason, 'mixed_categories');
  assert.ok(!Object.hasOwn(result.projected, 'value'));
  assert.ok(!Object.hasOwn(result.projected, 'context'));
});

test('audit exposes unmapped policy without attesting policy metadata', () => {
  const result = observeSansaComparison({ fixture: { request: { operation: 'equal', input: { policy: { profile: 'unknown' } } } } }, () => ({ ok: true, outcome: 'value', value: true }));
  assert.deepEqual(result.unmapped, ['/input/policy']);
  assert.deepEqual(result.projected.value, { category: 'symbol', value: 'equal' });
  assert.ok(!Object.hasOwn(result.projected, 'metadata'));
});

test('adapter decoding failure is distinct from a native operation diagnostic', () => {
  const result = observeSansaComparison({ fixture: { requestText: '{' } }, () => { throw new Error('must not run'); });
  assert.equal(result.projected, null);
  assert.equal(result.adapterFailure.name, 'SyntaxError');
  assert.ok(!Object.hasOwn(result, 'native'));
});
