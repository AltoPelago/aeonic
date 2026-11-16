import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdirSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { evaluateCivilDateTime, TEMPORAL_CIVIL_DATETIME_LIMITS } from '@altopelago/aeonic/temporal-civil-datetime';

test('date-time frozen claim pins current implementation and all complete capability reports',()=>{
  assert.equal(typeof evaluateCivilDateTime,'function');
  const claim=JSON.parse(readFileSync('conformance/datetime-claims.json','utf8'));
  assert.equal(claim.stable_conformance_claim,true);assert.equal(claim.target_status,'immutable-local');
  assert.equal(claim.specification_snapshot_id,'aeonic-temporal-civil-datetime-specs-v1-snapshot-0.1');
  assert.deepEqual(claim.resource_limits,TEMPORAL_CIVIL_DATETIME_LIMITS);
  for(const [file,hash] of Object.entries(claim.implementation_files_sha256)) assert.equal(createHash('sha256').update(readFileSync(file)).digest('hex'),hash,file);
  for(const impl of Object.values(claim.implementations)) {
    for(const [cap,path] of Object.entries(impl.reports)) {
      const r=JSON.parse(readFileSync('conformance/'+path,'utf8'));assert.equal(r.status,'passed');assert.equal(r.stable_conformance_claim,true);assert.equal(r.semantic_execution,true);assert.deepEqual(r.failures,[]);
      assert.deepEqual(r.capabilities,cap==='all'?['arithmetic','relations']:[cap]);
      assert.equal(r.sut_executions,{all:355,relations:229,arithmetic:124}[cap]);
      for(const [k,v] of Object.entries(claim.artifact_sha256)) assert.equal(r[k],v,k);
      assert.deepEqual(r.helper_hashes,claim.helper_sha256);
    }
    const r=JSON.parse(readFileSync('conformance/'+impl.capacity_report,'utf8'));assert.equal(r.status,'passed');assert.equal(r.checks,32);
  }
});

test('date-time STDIO separates malformed trusted options from logical diagnostics',()=>{
  const request={operation:'shiftClock',input:{context:{profile:'aeonic.operations.temporal.civil-datetime.v1'},value:{temporal:{category:'civilDateTime',value:'2024-03-01T09:30'}},amount:{number:{category:'finiteNumber',value:'0'}}}};
  for(const [executable,args] of [[process.execPath,['scripts/temporal-civil-datetime-cts-adapter.mjs']],[process.env.PYTHON||'python3',['implementations/python/temporal_civil_datetime.py']]]) {
    const envelope={lane:'aeonic-temporal-civil-datetime',case_id:'binding',fixture:{request},policy:{}};
    const run=input=>spawnSync(executable,args,{input:typeof input==='string'?input:JSON.stringify(input),encoding:'utf8',timeout:10000});
    assert.equal(run(envelope).status,0);
    for(const resourceLimits of [null,[],{unknown:1},{maxWork:null},{maxWork:true}]) {
      const result=run({...envelope,policy:{resourceLimits}});assert.notEqual(result.status,0);assert.equal(result.stdout,'');assert.match(result.stderr,/harness failure/iu);
    }
    for(const token of ['1.00000000000000001','1e-400']) {
      const result=run(JSON.stringify({...envelope,policy:{resourceLimits:{maxRequestBytes:'TOKEN'}}}).replace('"TOKEN"',token));assert.notEqual(result.status,0);assert.equal(result.stdout,'');
    }
    const restricted=spawnSync(executable,[...args,'--capability-set','relations'],{input:JSON.stringify(envelope),encoding:'utf8',timeout:10000});
    assert.equal(restricted.status,0);assert.equal(JSON.parse(restricted.stdout).result.reason,'unsupported_operation');
    const raw=JSON.stringify({operation:'equal',input:{context:request.input.context,left:{temporal:{category:'container',payload:0}},right:request.input.value}}).replace('"payload":0','"payload":-0');
    const result=run('{"lane":"aeonic-temporal-civil-datetime","case_id":"raw","fixture":{"request":'+raw+'},"policy":{"resourceLimits":{"maxRequestBytes":'+(Buffer.byteLength(raw)-1)+'}}}');
    assert.equal(result.status,0);assert.equal(JSON.parse(result.stdout).result.context.stage,1);
  }
});


test('date-time driver defaults to frozen and preserves explicit next, roots and provider cwd',()=>{
  const repository=resolve('.'),folder=mkdtempSync(join(tmpdir(),'aeonic-datetime-driver-'));
  try {
    const stub='import argparse,json\np=argparse.ArgumentParser()\nfor k in ["manifest","specs-root","cwd","sut","capability-set"]:p.add_argument("--"+k)\nprint(json.dumps(vars(p.parse_args())))\n';
    for(const name of ['env','explicit']) {mkdirSync(join(folder,name,'runners'),{recursive:true});writeFileSync(join(folder,name,'runners/run_aeonic_temporal_civil_datetime.py'),stub);}
    const invoke=(args,env={})=>spawnSync(process.env.PYTHON||'python3',[join(repository,'scripts/run-temporal-civil-datetime-cts.py'),...args],{cwd:tmpdir(),encoding:'utf8',env:{...process.env,AEONIC_CTS_ROOT:join(folder,'env'),AEONIC_SPECS_ROOT:'legacy',AEONIC_DATETIME_SPECS_ROOT:'datetime',...env}});
    const inherited=invoke(['--sut','adapter --literal "x y"','--capability-set','relations']);assert.equal(inherited.status,0,inherited.stderr);
    assert.deepEqual(JSON.parse(inherited.stdout),{manifest:join(folder,'env/cts/aeonic-temporal-civil-datetime/v1/aeonic-temporal-civil-datetime-cts.v1.snapshot-0.1.json'),specs_root:'datetime',cwd:repository,sut:'adapter --literal "x y"',capability_set:'relations'});
    const next=invoke(['--next']);assert.equal(next.status,0,next.stderr);assert.match(JSON.parse(next.stdout).manifest,/\.next\.json$/u);
    const explicit=invoke(['--cts-root',join(folder,'explicit'),'--specs-root','explicit-specs','--cwd','provider']);assert.equal(explicit.status,0,explicit.stderr);
    assert.equal(JSON.parse(explicit.stdout).manifest,join(folder,'explicit/cts/aeonic-temporal-civil-datetime/v1/aeonic-temporal-civil-datetime-cts.v1.snapshot-0.1.json'));
    assert.equal(JSON.parse(explicit.stdout).specs_root,'explicit-specs');assert.equal(JSON.parse(explicit.stdout).cwd,'provider');
    const fallback=invoke([],{AEONIC_DATETIME_SPECS_ROOT:undefined});assert.equal(fallback.status,0,fallback.stderr);assert.equal(JSON.parse(fallback.stdout).specs_root,'legacy');
    const override=invoke(['--manifest','explicit.json']);assert.equal(override.status,0,override.stderr);assert.equal(JSON.parse(override.stdout).manifest,'explicit.json');
  } finally {rmSync(folder,{recursive:true,force:true});}
});
