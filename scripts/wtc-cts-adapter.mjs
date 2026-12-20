#!/usr/bin/env node
import binding from './wtc-cts-schema.mjs';
import { readFileSync } from 'node:fs';
import { createContext, runInContext } from 'node:vm';
import { createWtcTransitionAuthority, createWtcContext, createWtcTrustStore } from '../src/temporal-wtc.js';
import { parseStrictJson } from '../src/json.js';
import { clone, same, valid, BINDING, PROFILE } from '../src/wtc-data.js';

const NONE={assessment:'none',materialization:'none',receipt:'none'};
export function runWtcProgram(envelope){
 if(!valid(binding,envelope))throw new TypeError('Malformed WTC transport envelope');
 if(envelope.lane!=='aeonic-temporal-wtc'||!Array.isArray(envelope.fixture?.steps))throw new TypeError('Invalid WTC harness envelope');
 const authority=createWtcTransitionAuthority({artifact:readFileSync(new URL('../resources/wtc/demo-authority.json',import.meta.url)),expectedDigest:'b59138db9ab45dab1e0d666fec85085c9a2a5b5242b363ecf9771f16d85ec017'});
 const trustStore=createWtcTrustStore(),earlier=[],observations=[];
 const contextOptions={authority,trustStore};
 for(const step of envelope.fixture.steps){let out;
  try{
   const request=Object.hasOwn(step,'request')?clone(step.request):step.requestText;
   const current=typeof request==='string'?null:request,opts={...(Object.hasOwn(envelope.policy,'resourceLimits')?{resourceLimits:envelope.policy.resourceLimits}:{}),...(step.allowReassess!==undefined?{allowReassess:step.allowReassess}:{})};
   const cfg={...contextOptions,...(step.cache?{cache:true}:{}),capabilities:envelope.policy.capabilities??['resolution','materialization','export'],...(step.assessmentSourceAvailable===false?{assessmentSourceAvailable:false}:{})};
   if(step.contextState==='authority')cfg.authority=null;
   if(step.contextState==='coverage')cfg.coverage={from:'2025-01-01',untilExclusive:'2026-01-01'};
   if(step.contextState==='changedPin')cfg.coverage={from:'2024-01-01',untilExclusive:'2025-01-01'};
   const verifier=()=>step.trust==='verifyThrows'?(()=>{throw new Error('fixture');})():step.trust==='verifyMalformed'?{wrong:true}:{accepted:step.trust!=='verifyRefuses',evidence:''};
   if(['verifyBoth','verifyAssessment','verifyRefuses','verifyMalformed','verifyThrows'].includes(step.trust))cfg.verifyAssessment=verifier;
   if(step.trust==='verifyBoth')cfg.verifyReceipt=verifier;
   const context=createWtcContext(cfg);
   if(step.cache&&current)context.evaluate(current); 
   if(current&&step.trust&&['recognized','missingReceipt'].includes(step.trust)){
    const a=current.input?.assessment??current.input?.materialization?.assessment;
    if(a){
     const seed=createWtcContext({...contextOptions,verifyAssessment:()=>({accepted:true,evidence:''})});
     const imported=seed.evaluate({binding:BINDING,profile:PROFILE,operation:'export',input:{assessment:a},outputPolicy:{mode:'preserve',spelling:'preserve',fractionScale:'authored'}});
     opts.assessmentHandle=imported.assessmentHandle;
     if(current.input?.materialization&&imported.assessmentHandle){const material=current.input.materialization;const made=seed.evaluate({binding:BINDING,profile:PROFILE,operation:'materializeGap',input:{assessment:a},outputPolicy:material.outputPolicy},{assessmentHandle:imported.assessmentHandle});
      if(made.result.outcome==='value'&&same(made.result.target,material.target)){opts.materializationHandle=made.materializationHandle;if(step.trust!=='missingReceipt')opts.receipt=made.receipt;}
     }
    }
   }
   for(const [key,index] of Object.entries(step.use??{})){
    const previous=earlier[Number(index)];if(!previous)throw new TypeError('Invalid native continuation');
    if(key==='assessmentFrom'){current.input.assessment=clone(previous.result.assessment);opts.assessmentHandle=previous.assessmentHandle;}
    if(key==='materializationFrom'){current.input={materialization:{record:'materialization.v1',...Object.fromEntries(['assessment','target','outputPolicy','transformations','losses'].map(k=>[k,clone(previous.result[k])]))}};opts.assessmentHandle=previous.assessmentHandle;opts.materializationHandle=previous.materializationHandle;}
    if(key==='receiptFrom')opts.receipt=previous.receipt;
   }
   if(step.controls){opts.cancelled=phase=>phase===step.controls.cancelAt;opts.now=phase=>phase===step.controls.deadlineAt?10:0;opts.deadline=10;}
   let native=current;
   if(step.nativeRecipe==='accessor'){native={};Object.defineProperty(native,'binding',{enumerable:true,get(){throw new Error('Accessor invoked');}});}
   if(step.nativeRecipe==='sparseArray')native=Array(2);
   if(step.nativeRecipe==='cycle'){native={};native.self=native;}
   if(step.nativeRecipe==='scalarSubclass')native=new String('unsupported');
   if(step.nativeRecipe==='crossRealmLosses')native.permittedLosses=runInContext('[]',createContext({}));
   if(step.nativeRecipe?.startsWith('sharedDAG')){native=null;for(let i=0;i<Number(step.nativeRecipe.slice(9));i++)native=[native,native];}
   out=typeof request==='string'?context.evaluateText(request,opts):context.evaluate(native,opts);
   earlier.push(out);observations.push({result:out.result,native:out.state,trace:out.trace});
  }catch(error){if(!(error instanceof TypeError))throw error;earlier.push(null);observations.push({hostError:'configuration',native:NONE,trace:[]});}
 }
 const errors=observations.filter(x=>x.hostError||x.result.outcome==='failure').map(x=>({code:x.hostError?'host_configuration_error':x.result.reason,path:null,span:null,phase:null}));return {ok:errors.length===0,warnings:[],errors,result:observations};
}
if(process.argv[1]===new URL(import.meta.url).pathname){try{const chunks=[];let size=0;for await(const chunk of process.stdin){size+=chunk.length;if(size>2097152)throw new Error('Harness input too large');chunks.push(chunk);}const input=parseStrictJson(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)));console.log(JSON.stringify(runWtcProgram(input)));}catch(e){console.error('WTC harness failure: '+e.message);process.exitCode=1;}}
