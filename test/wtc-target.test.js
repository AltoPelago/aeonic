import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdirSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import schema from '../src/wtc-schema.js';
import { WTC_LIMITS } from '@altopelago/aeonic/temporal-wtc';
const read=p=>JSON.parse(readFileSync(p,'utf8')), hash=p=>createHash('sha256').update(readFileSync(p)).digest('hex');
const partitions={all:[146,152,456],resolution:[85,85,255],materialization:[20,20,60],export:[60,60,180]};

test('historical WTC working record and reports retain their original bytes',()=>{
  const record=read('conformance/wtc-working.json');
  assert.equal(hash('conformance/wtc-working.json'),'869951bd45ead1dcd266c72211ff9fa517ad48c59cf9cb66b250dbfaf9d0170e');
  assert.equal(record.status,'mutable-working'); assert.equal(record.stable_conformance_claim,false);
  for(const [file,sha] of Object.entries(record.report_sha256)) assert.equal(hash('conformance/'+file),sha,file);
  // The archived record above binds pre-elapsed source digests. Shared modules
  // have since been requalified against both targets. Check current bytes
  // independently and continue enforcing historical identity for unchanged files.
  const current=read('conformance/wtc-claims.json').implementation_files_sha256;
  for(const file of ['src/temporal-wtc.js','src/wtc-data.js','src/wtc-authority.js','implementations/python/wtc_data.py','implementations/python/wtc_authority.py']){
    assert.notEqual(current[file],record.implementation_files_sha256[file],file);
    assert.equal(hash(file),current[file],file);
  }
  for(const file of ['implementations/python/wtc_binding.py','scripts/wtc-cts-adapter.mjs','scripts/wtc-cts-adapter.py']) assert.equal(hash(file),record.implementation_files_sha256[file],file);
});

test('frozen WTC schema, resource defaults and demo match current source-bound qualification',()=>{
  const record=read('conformance/wtc-claims.json');
  assert.deepEqual(schema,read('resources/wtc/wtc-contract.schema.json'));
  assert.equal(schema.$id,'urn:aeonic-operations:temporal:wtc:contract:v1:snapshot-0.1');
  assert.deepEqual(WTC_LIMITS,read('resources/wtc/wtc-resource-defaults.json'));
  assert.deepEqual(record.resource_limits,WTC_LIMITS);assert.equal(Object.keys(WTC_LIMITS).length,18);
  for(const [name,file] of [['schema','resources/wtc/wtc-contract.schema.json'],['defaults','resources/wtc/wtc-resource-defaults.json'],['authority','resources/wtc/demo-authority.json'],['transport','resources/wtc/cts-binding.schema.json']]) assert.equal(hash(file),record.frozen_artifacts[name].sha256,name);
});

test('WTC driver defaults to frozen, requires explicit next, and preserves root/adapter arguments',()=>{
  const repo=resolve('.'),folder=mkdtempSync(join(tmpdir(),'aeonic-wtc-driver-'));
  try{
    const stub='import argparse,json\np=argparse.ArgumentParser()\nfor k in ["manifest","specs-root","cwd","sut","capability-set"]:p.add_argument("--"+k)\nprint(json.dumps(vars(p.parse_args())))\n';
    for(const name of ['env','explicit']){mkdirSync(join(folder,name,'runners'),{recursive:true});writeFileSync(join(folder,name,'runners/run_aeonic_temporal_wtc.py'),stub);}
    const call=(args,env={})=>spawnSync(process.env.PYTHON||'python3',[join(repo,'scripts/run-wtc-binding-cts.py'),...args],{cwd:tmpdir(),encoding:'utf8',env:{...process.env,AEONIC_CTS_ROOT:join(folder,'env'),AEONIC_SPECS_ROOT:'legacy',AEONIC_WTC_SPECS_ROOT:'wtc',...env}});
    const invoke=(args,env)=>{const r=call(args,env);assert.equal(r.status,0,r.stderr);return JSON.parse(r.stdout);};
    assert.deepEqual(invoke(['--sut','adapter --literal "x y"','--capability-set','export']),{manifest:join(folder,'env/cts/aeonic-temporal-wtc/v1/aeonic-temporal-wtc-cts.v1.snapshot-0.1.json'),specs_root:'wtc',cwd:repo,sut:'adapter --literal "x y"',capability_set:'export'});
    assert.match(invoke(['--next']).manifest,/\.next\.json$/u);
    const explicit=invoke(['--cts-root',join(folder,'explicit'),'--specs-root','chosen','--cwd','provider']);
    assert.match(explicit.manifest,/explicit.*snapshot-0\.1\.json$/u);assert.equal(explicit.specs_root,'chosen');assert.equal(explicit.cwd,'provider');
    assert.equal(invoke([],{AEONIC_WTC_SPECS_ROOT:undefined}).specs_root,'legacy');
    assert.equal(invoke(['--manifest','chosen.json']).manifest,'chosen.json');
    const conflict=call(['--next','--manifest','chosen.json']);assert.equal(conflict.status,2);assert.equal(conflict.stdout,'');assert.match(conflict.stderr,/not allowed with argument/u);
  }finally{rmSync(folder,{recursive:true,force:true});}
});

test('WTC CI and package scripts pin the owning inputs and run frozen plus explicit next',()=>{
  const record=read('conformance/wtc-claims.json'), workflow=readFileSync('.github/workflows/temporal-wtc.yml','utf8'),aggregate=readFileSync('.github/workflows/conformance.yml','utf8'),pkg=read('package.json');
  assert.ok(workflow.includes(record.cts_commit));assert.ok(workflow.includes(record.specification_commit));
  assert.match(aggregate,/temporal-wtc:\r?\n\s+uses: \.\/\.github\/workflows\/temporal-wtc\.yml/u);assert.match(aggregate,/- temporal-wtc/u);
  assert.equal((workflow.match(/--capability-set "\$capability" --next/g)||[]).length,2);
  assert.equal((workflow.match(/--capability-set "\$capability"\n/g)||[]).length,2);
  for(const name of ['cts:wtc','cts:wtc:python']){assert.ok(!pkg.scripts[name].includes('--next'));assert.equal(pkg.scripts[name+':next'],pkg.scripts[name]+' --next');}
});

test('WTC qualification binds current reviewed native engines and genuine complete partitions separately from raw reports',()=>{
  const record=read('conformance/wtc-claims.json');assert.equal(record.target,'aeonic-temporal-wtc-cts-v1-snapshot-0.1');
  assert.equal(record.specification_snapshot_id,'aeonic-temporal-wtc-specs-v1-snapshot-0.1');assert.equal(record.target_status,'immutable-local');assert.equal(record.stable_conformance_claim,true);
  assert.deepEqual(record.capabilities,['Aeonic.Operations.Temporal.WTC.Resolution','Aeonic.Operations.Temporal.WTC.GapMaterialization','Aeonic.Operations.Temporal.WTC.Export']);
  for(const [file,sha] of Object.entries(record.implementation_files_sha256))assert.equal(hash(file),sha,file);
  for(const [file,sha] of Object.entries(record.report_sha256))assert.equal(hash('conformance/'+file),sha,file);
  for(const impl of Object.values(record.implementations)){
    assert.equal(impl.qualification.basis,'reviewed-source-and-controlled-provider-execution');assert.equal(impl.qualification.stable_conformance_claim,true);
    assert.equal(impl.qualification.source_fingerprints,'implementation_files_sha256');assert.equal(impl.qualification.semantic_execution,true);
    assert.deepEqual(impl.qualification.report_sha256,Object.fromEntries(Object.values(impl.reports).map(file=>[file,record.report_sha256[file]])));
    for(const [kind,reports] of [['frozen',impl.reports],['next',impl.mutable_reports]]){
      assert.deepEqual(Object.keys(reports).sort(),Object.keys(partitions).sort());
      for(const [cap,file] of Object.entries(reports)){
        const r=read('conformance/'+file),frozen=kind==='frozen',target=frozen?record.frozen_artifacts:record.mutable_target;
        assert.equal(r.target,target.target);if(frozen)assert.equal(r.snapshot_id,target.snapshot_id);assert.equal(r.manifest_sha256,target.manifest_sha256);
        assert.equal(r.status,'passed');assert.deepEqual(r.failures,[]);assert.equal(r.complete_passing_execution,true);assert.equal(r.protocol_execution,true);
        assert.equal(r.selected_programs,partitions[cap][0]);assert.equal(r.attempts,r.selected_programs);assert.equal(r.executions,r.selected_programs);
        assert.equal(r.operations,partitions[cap][1]);assert.equal(r.assertions,partitions[cap][2]);
        assert.deepEqual(r.capabilities,cap==='all'?['export','materialization','resolution']:[cap]);
        assert.equal(r.stable_conformance_claim,false);assert.equal(r.semantic_execution,false);assert.equal(r.provider_execution_verified,false);assert.equal(r.frozen_artifact_execution??false,frozen);
      }
    }
  }
});
