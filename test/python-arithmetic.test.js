import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
test('independent Python arithmetic API regressions', () => {
  const result = spawnSync('python3', ['implementations/python/test_arithmetic.py'], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stdout + result.stderr);
});
