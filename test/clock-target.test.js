import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { evaluateCivilClock, TEMPORAL_CIVIL_CLOCK_LIMITS } from '@altopelago/aeonic/temporal-civil-clock';

test('clock working evidence pins current implementations and complete independent capabilities', () => {
  assert.equal(typeof evaluateCivilClock,'function');
  const claim=JSON.parse(readFileSync('conformance/clock-working.json','utf8'));
  assert.equal(claim.stable_conformance_claim,false);assert.equal(claim.target_status,'mutable-working');
  assert.deepEqual(claim.resource_limits,TEMPORAL_CIVIL_CLOCK_LIMITS);
  for(const [file,hash] of Object.entries(claim.implementation_files_sha256))assert.equal(createHash('sha256').update(readFileSync(file)).digest('hex'),hash,file);
  for(const impl of Object.values(claim.implementations)){
    for(const [cap,path] of Object.entries(impl.reports)){
      const r=JSON.parse(readFileSync('conformance/'+path,'utf8'));assert.equal(r.status,'passed');assert.equal(r.stable_conformance_claim,false);assert.equal(r.semantic_execution,true);assert.deepEqual(r.failures,[]);
      assert.deepEqual(r.capabilities,cap==='all'?['arithmetic','relations']:[cap]);
      assert.equal(r.sut_executions,{all:378,relations:261,arithmetic:116}[cap]);
      assert.equal(r.assertions,{all:420,relations:303,arithmetic:116}[cap]);
      for(const [k,v] of Object.entries(claim.artifact_sha256))assert.equal(r[k],v,k);
      assert.deepEqual(r.helper_hashes,claim.helper_sha256);
    }
    const cap=JSON.parse(readFileSync('conformance/'+impl.capacity_report,'utf8'));assert.equal(cap.status,'passed');assert.equal(cap.checks,34);
  }
});
