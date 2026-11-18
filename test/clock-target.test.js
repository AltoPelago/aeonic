import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdirSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { evaluateCivilClock, TEMPORAL_CIVIL_CLOCK_LIMITS } from '@altopelago/aeonic/temporal-civil-clock';

test('clock frozen claim pins current implementations and complete independent capabilities', () => {
  assert.equal(typeof evaluateCivilClock,'function');
  const claim=JSON.parse(readFileSync('conformance/clock-claims.json','utf8'));
  assert.equal(claim.stable_conformance_claim,true);assert.equal(claim.target_status,'immutable-local');
  assert.equal(claim.specification_snapshot_id,'aeonic-temporal-civil-clock-specs-v1-snapshot-0.1');
  assert.equal(claim.target,'aeonic-temporal-civil-clock-cts-v1-snapshot-0.1');
  assert.deepEqual(claim.resource_limits,TEMPORAL_CIVIL_CLOCK_LIMITS);
  for(const [file,hash] of Object.entries(claim.implementation_files_sha256))assert.equal(createHash('sha256').update(readFileSync(file)).digest('hex'),hash,file);
  for(const impl of Object.values(claim.implementations)){
    for(const [cap,path] of Object.entries(impl.reports)){
      const r=JSON.parse(readFileSync('conformance/'+path,'utf8'));assert.equal(r.status,'passed');assert.equal(r.stable_conformance_claim,true);assert.equal(r.semantic_execution,true);assert.deepEqual(r.failures,[]);
      assert.deepEqual(r.capabilities,cap==='all'?['arithmetic','relations']:[cap]);
      assert.equal(r.sut_executions,{all:378,relations:261,arithmetic:116}[cap]);
      assert.equal(r.assertions,{all:420,relations:303,arithmetic:116}[cap]);
      for(const [k,v] of Object.entries(claim.artifact_sha256))assert.equal(r[k],v,k);
      assert.deepEqual(r.helper_hashes,claim.helper_sha256);
      assert.equal(r.target,claim.target);assert.equal(r.target_status,claim.target_status);
      assert.deepEqual(r.resource_limits,claim.resource_limits);
    }
    const next=JSON.parse(readFileSync('conformance/'+impl.mutable_report,'utf8'));
    assert.equal(next.status,'passed');assert.equal(next.semantic_execution,true);assert.equal(next.stable_conformance_claim,false);
    assert.equal(next.target_status,'mutable-working');assert.equal(next.target,'aeonic-temporal-civil-clock-cts-v1-snapshot-0.2');
    assert.equal(next.sut_executions,378);assert.equal(next.assertions,420);assert.deepEqual(next.failures,[]);
    assert.deepEqual(next.helper_hashes,claim.helper_sha256);assert.deepEqual(next.resource_limits,claim.resource_limits);
    for(const [key,hash] of Object.entries(claim.mutable_target.artifact_sha256))assert.equal(next[key],hash,key);
    const cap=JSON.parse(readFileSync('conformance/'+impl.capacity_report,'utf8'));assert.equal(cap.status,'passed');assert.equal(cap.checks,34);
  }
});


test('clock driver defaults to frozen and preserves explicit next, roots and provider cwd',()=>{
  const repository=resolve('.'),folder=mkdtempSync(join(tmpdir(),'aeonic-clock-driver-'));
  try {
    const stub='import argparse,json\np=argparse.ArgumentParser()\nfor k in ["manifest","specs-root","cwd","sut","capability-set"]:p.add_argument("--"+k)\nprint(json.dumps(vars(p.parse_args())))\n';
    for(const name of ['env','explicit']) {mkdirSync(join(folder,name,'runners'),{recursive:true});writeFileSync(join(folder,name,'runners/run_aeonic_temporal_civil_clock.py'),stub);}
    const invoke=(args,env={})=>spawnSync(process.env.PYTHON||'python3',[join(repository,'scripts/run-temporal-civil-clock-cts.py'),...args],{cwd:tmpdir(),encoding:'utf8',env:{...process.env,AEONIC_CTS_ROOT:join(folder,'env'),AEONIC_SPECS_ROOT:'legacy',AEONIC_CLOCK_SPECS_ROOT:'clock',...env}});
    const inherited=invoke(['--sut','adapter --literal "x y"','--capability-set','relations']);assert.equal(inherited.status,0,inherited.stderr);
    assert.deepEqual(JSON.parse(inherited.stdout),{manifest:join(folder,'env/cts/aeonic-temporal-civil-clock/v1/aeonic-temporal-civil-clock-cts.v1.snapshot-0.1.json'),specs_root:'clock',cwd:repository,sut:'adapter --literal "x y"',capability_set:'relations'});
    const next=invoke(['--next']);assert.equal(next.status,0,next.stderr);assert.match(JSON.parse(next.stdout).manifest,/\.next\.json$/u);
    const explicit=invoke(['--cts-root',join(folder,'explicit'),'--specs-root','explicit-specs','--cwd','provider']);assert.equal(explicit.status,0,explicit.stderr);
    assert.equal(JSON.parse(explicit.stdout).manifest,join(folder,'explicit/cts/aeonic-temporal-civil-clock/v1/aeonic-temporal-civil-clock-cts.v1.snapshot-0.1.json'));
    assert.equal(JSON.parse(explicit.stdout).specs_root,'explicit-specs');assert.equal(JSON.parse(explicit.stdout).cwd,'provider');
    const fallback=invoke([],{AEONIC_CLOCK_SPECS_ROOT:undefined});assert.equal(fallback.status,0,fallback.stderr);assert.equal(JSON.parse(fallback.stdout).specs_root,'legacy');
    const override=invoke(['--manifest','explicit.json']);assert.equal(override.status,0,override.stderr);assert.equal(JSON.parse(override.stdout).manifest,'explicit.json');
  } finally {rmSync(folder,{recursive:true,force:true});}
});
