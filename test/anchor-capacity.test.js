import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { TEMPORAL_CIVIL_ANCHOR_LIMITS } from '@altopelago/aeonic/temporal-civil-anchor';

test('anchoring default-capacity controller has passing, wrong-response and exact-boundary controls', () => {
  const run=spawnSync(process.env.PYTHON||'python3',['-B','test/anchor_capacity_checks.py'],{encoding:'utf8',timeout:30000});
  assert.equal(run.status,0,run.stderr);assert.match(run.stderr,/Ran 8 tests/u);assert.match(run.stderr,/OK/u);
});

test('default admission record retains all eleven current defaults and exact calibrator fingerprint', () => {
  const record=JSON.parse(readFileSync('conformance/anchor-default-capacities.json','utf8'));
  assert.deepEqual(record.defaults,TEMPORAL_CIVIL_ANCHOR_LIMITS);
  assert.equal(record.stable_conformance_claim,false);
  assert.equal(record.calibrator_sha256,createHash('sha256').update(readFileSync('scripts/calibrate-temporal-civil-anchor-capacity.py')).digest('hex'));
  for(const item of Object.values(record.providers)) {
    const report=JSON.parse(readFileSync('conformance/'+item.report,'utf8'));
    assert.equal(report.status,'passed');assert.equal(report.checks,26);
    assert.deepEqual(report.defaults,record.defaults);assert.equal(report.calibrator_sha256,record.calibrator_sha256);
    assert.deepEqual(report.covered_dimensions,Object.keys(record.defaults).sort());
    for(const value of report.cases)assert.ok(!Object.hasOwn(value.companion_limits,value.dimension));
  }
});
