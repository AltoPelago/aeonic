import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

test('independent Python rational arithmetic API and ingress regressions', () => {
  const result = spawnSync(process.env.PYTHON || 'python3',
    ['-m', 'unittest', 'discover', '-s', 'implementations/python', '-p', 'test_rational_arithmetic.py'],
    { encoding: 'utf8', timeout: 60000 });
  assert.equal(result.status, 0, result.stdout + result.stderr);
});
