import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const string = value => ({ category: 'string', value });
const number = value => ({ category: 'finiteNumber', value });

for (const [engine, command, args] of [
  ['JavaScript', process.execPath, ['scripts/header-prose-cts.mjs']],
  ['Python', process.env.PYTHON || 'python3', ['-B', 'implementations/python/header_prose_cts.py']],
]) {
  function run(lane, operation, fixture, reject = false) {
    const identity = { protocol: 'cts.protocol.v2', case_id: 'probe', capability: lane + '.' + operation };
    const proc = spawnSync(command, args, {
      cwd: root, input: JSON.stringify({ ...identity, lane, operation, fixture }), encoding: 'utf8', timeout: 10000,
    });
    assert.ifError(proc.error);
    if (reject) {
      assert.notEqual(proc.status, 0);
      return;
    }
    assert.equal(proc.status, 0, proc.stderr);
    const { result, ...envelope } = JSON.parse(proc.stdout);
    assert.deepEqual(envelope, { ...identity, ok: true, errors: [], warnings: [] });
    return result;
  }

  test(engine + ' comparison preserves pair order and checks run bounds', () => {
    const lane = 'aeonic-comparison';
    const rows = run(lane, 'order-table', { values: [number('2'), number('10')], policy: {} });
    assert.deepEqual(rows.map(r => r.value.value),
      ['equal', 'equal', 'less', 'notEqual', 'greater', 'notEqual', 'equal', 'equal']);
    const request = { operation: 'compare', input: { left: { category: 'string' }, right: string('aa') } };
    const build = n => ({ request, runs: { left: [['a', n]] } });
    assert.equal(run(lane, 'capacity', build(2)).value.value, 'equal');
    run(lane, 'capacity', build(65538), true);
    run(lane, 'capacity', { requestText: '{}', padding: -1 }, true);
  });

  test(engine + ' list law steps use previous results and reject forward dependencies', () => {
    const seq = { category: 'list', elements: [string('a'), string('b')] };
    const steps = [
      { operation: 'reverse', operands: [seq] },
      { operation: 'at', operands: [{ step: 0 }, number('0')] },
    ];
    assert.deepEqual(run('aeonic-list', 'list-laws', { steps })[1].value, string('b'));
    steps[1].operands[0].step = 1;
    run('aeonic-list', 'list-laws', { steps }, true);
  });
}
