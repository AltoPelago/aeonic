import { types as utilTypes } from 'node:util';
import { BINDING, PROFILE, LIMITS, object, same, freeze, clone, Failure, fail, check, matches, valid, definition, bytes, boundedBytes, admit, readText, coordinate, coordinateText, offset, suffix, shift, END, nanos, parseClaim, namedZone } from './wtc-data.js';
import { authorityState, createWtcTrustStore, isTrustStore, validPin, validCoverage, covers, datePoint } from './wtc-authority.js';
export { createWtcTransitionAuthority, registerWtcAuthority, createWtcTrustStore } from './wtc-authority.js';
export { BINDING as WTC_BINDING, PROFILE as WTC_PROFILE, LIMITS as WTC_LIMITS };
const contexts=new WeakMap(),assessments=new WeakMap(),materials=new WeakMap(),receipts=new WeakMap();
const OPS={resolve:'resolution',materializeGap:'materialization',export:'export'};
const scopes=['claim','authority','mapping','selection','projection','materialization','export'];
const scalarOrder=(a,b)=>{const x=Array.from(a),y=Array.from(b);for(let i=0;i<Math.min(x.length,y.length);i++){const d=x[i].codePointAt(0)-y[i].codePointAt(0);if(d)return d;}return x.length-y.length;};
const closed=(x,required,allowed,reason,stage,location)=>{check(object(x),reason,stage,location);for(const k of required)check(Object.hasOwn(x,k),reason,stage,location);for(const k of Object.keys(x).sort(scalarOrder))check(allowed.includes(k),reason,stage,location);};
const optionObject=(x,allowed)=>{if(!object(x)||Reflect.ownKeys(x).some(k=>typeof k!=='string'||!allowed.includes(k)))throw new TypeError('Invalid trusted WTC settings');};
function limits(base,override,capacity){optionObject(override,Object.keys(LIMITS));const out={...base};for(const [k,v] of Object.entries(override)){if(!Number.isSafeInteger(v)||v<0||v>2147483647||v>capacity[k])throw new TypeError('Unsupported resource capacity: '+k);out[k]=v;}if(Object.entries(out).some(([k,v])=>v>capacity[k]))throw new TypeError('Defaults exceed declared capacity');return out;}
const emptyState=()=>({assessment:'none',materialization:'none',receipt:'none'});
function wrap(result,handles={},state=emptyState(),trace=[]){return freeze({result,assessmentHandle:handles.assessmentHandle??null,materializationHandle:handles.materializationHandle??null,receipt:handles.receipt??null,state,trace:[...trace]});}
function seal(registry,data){const handle=Object.freeze(Object.create(null));registry.set(handle,data);return handle;}
const materialRecord=result=>({record:'materialization.v1',assessment:result.assessment,target:result.target,outputPolicy:result.outputPolicy,transformations:result.transformations,losses:result.losses});

export function createWtcContext(options={}){
 optionObject(options,['authority','coverage','capabilities','resourceLimits','capacity','policies','clockInterpretation','trustStore','verifyAssessment','verifyReceipt','verificationExecution','cache','assessmentSourceAvailable']);
 const authority=options.authority===null||options.authority===undefined?null:authorityState(options.authority);if(options.authority!=null&&!authority)throw new TypeError('Verified authority handle required');
 const ceiling=Object.fromEntries(Object.keys(LIMITS).map(k=>[k,k==='depth'?256:2147483647]));
 const capacity=limits(LIMITS,Object.hasOwn(options,'capacity')?options.capacity:LIMITS,ceiling);
 const selected=limits(LIMITS,Object.hasOwn(options,'resourceLimits')?options.resourceLimits:{},capacity);
 let capabilities;try{capabilities=admit(Object.hasOwn(options,'capabilities')?options.capabilities:['resolution','materialization','export'],LIMITS);}catch{throw new TypeError('Invalid capabilities');}if(!Array.isArray(capabilities)||!capabilities.length||capabilities.some(c=>!Object.values(OPS).includes(c))||new Set(capabilities).size!==capabilities.length)throw new TypeError('Invalid capabilities');
 if(Object.hasOwn(options,'policies')&&!object(options.policies))throw new TypeError('Invalid assessment defaults');
 const policies={conflictAuthority:'reject',disambiguation:'preserve',gapPolicy:'preserveClaim',...(options.policies??{})};if(!matches('policies',policies))throw new TypeError('Invalid assessment defaults');
 const clock=options.clockInterpretation??'directUTC';if(typeof clock!=='string'||!clock)throw new TypeError('Invalid clock interpretation');
 const pin=authority?clone(authority.pin):null;
 if(Object.hasOwn(options,'coverage')){if(!pin||!validCoverage(options.coverage)||datePoint(options.coverage.from)<datePoint(pin.coverage.from)||datePoint(options.coverage.untilExclusive)>datePoint(pin.coverage.untilExclusive))throw new TypeError('Coverage must be inside verified authority scope');pin.coverage=clone(options.coverage);}
 const trust=options.trustStore??createWtcTrustStore();if(!isTrustStore(trust))throw new TypeError('Invalid trust store');
 const producer=Object.freeze(Object.create(null));trust.grant(producer);
 for(const k of ['verifyAssessment','verifyReceipt'])if(Object.hasOwn(options,k)&&typeof options[k]!=='function')throw new TypeError('Invalid trusted verifier');
 const verificationExecution=options.verificationExecution??'sync';if(!['sync','async'].includes(verificationExecution))throw new TypeError('Invalid verifier execution style');
 if(Object.hasOwn(options,'cache')&&typeof options.cache!=='boolean'||Object.hasOwn(options,'assessmentSourceAvailable')&&typeof options.assessmentSourceAvailable!=='boolean')throw new TypeError('Invalid context controls');
 const semantic=freeze({binding:BINDING,profile:PROFILE,authority:pin,provider:authority?.identity??null,policies:clone(policies),clock});
 const context=Object.freeze({producer,capabilities:Object.freeze([...capabilities]),limits:freeze(clone(selected)),capacity:freeze(clone(capacity)),authority:pin?freeze(clone(pin)):null,
  evaluate:(request,opts={})=>evaluateWtcStructuredJson(request,context,opts),evaluateText:(text,opts={})=>evaluateWtcText(text,context,opts),evaluateAsync:(request,opts={})=>evaluateWtcAsync(request,context,opts)});
 contexts.set(context,{authority,pin:freeze(pin),capabilities:new Set(capabilities),limits:selected,capacity,policies:freeze(policies),clock,trust,producer,semantic,verifyAssessment:options.verifyAssessment,verifyReceipt:options.verifyReceipt,verificationExecution,cache:options.cache===true?new Map():null,assessmentSourceAvailable:options.assessmentSourceAvailable!==false});return context;
}
function optionsFor(context,options,async){
 const ctx=contexts.get(context);if(!ctx)throw new TypeError('WTC context required');optionObject(options,['resourceLimits','assessmentHandle','materializationHandle','receipt','evidence','receiptEvidence','allowReassess','cancelled','deadline','now']);
 const lim=limits(ctx.limits,Object.hasOwn(options,'resourceLimits')?options.resourceLimits:{},ctx.capacity);
 if(Object.hasOwn(options,'allowReassess')&&typeof options.allowReassess!=='boolean')throw new TypeError('Invalid reassessment permission');
 for(const k of ['evidence','receiptEvidence'])if(Object.hasOwn(options,k)&&typeof options[k]!=='string')throw new TypeError('Evidence must be text');
 if(Object.hasOwn(options,'cancelled')&&typeof options.cancelled!=='function'||Object.hasOwn(options,'now')&&typeof options.now!=='function'||Object.hasOwn(options,'deadline')&&(!Number.isFinite(options.deadline)||typeof options.deadline!=='number'))throw new TypeError('Invalid host stop controls');
 if(!async&&(ctx.authority?.execution==='async'||ctx.verificationExecution==='async'))throw new TypeError('This context requires asynchronous evaluation');
 return {ctx,lim,options};
}
function validateClaim(x){check(matches('claim',x),'invalid_operand','input','claim');const c=parseClaim(x.text);check(c!==null,'invalid_operand','input','claim');return c;}
function validateAssessment(a,stage='input',location='assessment',reason='invalid_operand'){
 const ok=v=>check(v,reason,stage,location);ok(matches('assessment',a));const c=parseClaim(a.claim.text);ok(c!==null);if(a.authority!==null)ok(validPin(a.authority));
 if(a.profileStatus==='admitted')ok(c.rejection===null&&a.clockInterpretation==='directUTC');
 else ok(a.disposition==='rejected'&&a.authorityAssessment==='unresolved'&&a.authority===null);
 const intrinsic=c.anchor&&!['-00:00'].includes(c.anchor)&&c.position!==null?coordinateText(c.position-offset(c.anchor)*nanos,true):null;
 ok(a.intrinsicInstant===intrinsic||a.profileStatus==='rejected'&&a.intrinsicInstant===null);
 ok(a.intrinsicDisposition===(a.intrinsicInstant===null?'absent':a.effectivePolicies.conflictAuthority==='reference'&&a.offsetAgreement==='nonmatching'?'disregardedByReference':'retained'));
 ok((a.disposition==='selected')===(a.selected!==null));ok(a.zoneMapping!==null||c.anchor==='Z');
 if(c.anchor==='Z')ok(a.offsetAgreement==='notApplicable'&&a.zoneMapping===null);else if(c.anchor===undefined)ok(a.offsetAgreement==='absent');else if(c.anchor==='-00:00')ok(a.offsetAgreement==='unknown');
 if(a.authorityAssessment!=='unresolved')ok(a.authority!==null);
 if(a.authorityAssessment==='contradicted')ok(a.offsetAgreement==='nonmatching');
 if(a.canonicalZone!==null)ok(a.authority!==null&&a.canonicalZone.length>0);
 const m=a.zoneMapping;
 if(m){const total=BigInt(m.candidates.length)+BigInt(m.omittedOutOfRange);ok(m.cardinality==='unresolved'?total===0n:m.cardinality===(total===0n?'zero':total===1n?'one':'many'));let previous=null;
  for(const k of m.candidates){const at=coordinate(k.instant);ok(at!==null&&coordinateText(at,true)===k.instant&&c.position===at+BigInt(k.offsetSeconds)*nanos&&(previous===null||previous<at));previous=at;}
 }
 if(a.selected){const s=a.selected,at=coordinate(s.instant);ok(at!==null&&coordinateText(at,true)===s.instant);if(s.origin==='zoneCandidate')ok(m!==null&&m.candidates.some(k=>same(k,{instant:s.instant,offsetSeconds:s.offsetSeconds})));else ok(s.instant===a.intrinsicInstant&&c.anchor!==undefined&&c.anchor!=='-00:00'&&BigInt(s.offsetSeconds)===offset(c.anchor));}
 if(a.projection){const p=a.projection,at=coordinate(p.local);ok(a.selected!==null&&at!==null&&coordinateText(at)===p.local&&p.zone===c.zone&&at===coordinate(a.selected.instant)+BigInt(p.offsetSeconds)*nanos);}
 let last=-1,lastReason='';for(const d of a.diagnostics){const index=scopes.indexOf(d.scope);ok(index>last||index===last&&scalarOrder(lastReason,d.reason)<0);last=index;lastReason=d.reason;}
 return c;
}
function confirmedGap(a){return a.profileStatus==='admitted'&&a.zoneMapping?.cardinality==='zero'&&a.authority!==null&&a.authorityAssessment!=='unresolved'&&(a.authorityAssessment==='confirmed'||a.intrinsicDisposition==='disregardedByReference');}
function validateMaterialization(m){
 check(matches('materialization',m),'invalid_operand','input','assessment');validateAssessment(m.assessment);
 check(same(m.target.authority,m.assessment.authority),'invalid_operand','input','assessment');
 const p=m.outputPolicy,t=m.target,c=parseClaim(m.assessment.claim.text);
 if(t.kind==='typedNull')check(p.action==='null'&&t.of===p.nullType&&t.reason===p.reason&&validNullReason(t.reason)&&same(m.transformations,['typedNull']),'invalid_operand','input','receipt');
 else {check(p.action!=='null'&&p.action!=='reject'&&m.losses.length===0,'invalid_operand','input','assessment');if(p.action==='preserveClaim')check(t.datatype==='wtc'&&t.text===c.text&&m.transformations.length===0,'invalid_operand','input','assessment');else check(t.datatype==='wtc'&&parseClaim(t.text)!==null&&parseClaim(t.text).zone===c.zone&&same(m.transformations,[p.action]),'invalid_operand','input','assessment');}
}
function validNullReason(r){return typeof r==='string'&&r.length>0&&!/^[\u0009-\u000d\u0020]*$/u.test(r)&&!['none','notSet','notApplicable','tombstone'].includes(r);}
function policiesFor(request,ctx){return {...ctx.policies,...(request.policies??{})};}
function requestShape(r,ctx){
 closed(r,['binding','profile','operation','input'],['binding','profile','operation','input','policies','outputPolicy','permittedLosses'],'invalid_request','shape','root');
 check(r.binding===BINDING,'unsupported_binding','shape','root');check(Object.hasOwn(OPS,r.operation),'unsupported_operation','shape','root');check(ctx.capabilities.has(OPS[r.operation]),'unsupported_capability','shape','root');
 check(object(r.input)&&(!Object.hasOwn(r,'outputPolicy')||object(r.outputPolicy)),'invalid_request','shape','root');
 check(r.operation==='resolve'||Object.hasOwn(r,'outputPolicy'),'invalid_request','shape','root');
 check(r.operation==='resolve'?!Object.hasOwn(r,'outputPolicy')&&!Object.hasOwn(r,'permittedLosses'):!Object.hasOwn(r,'policies'),'invalid_request','shape','root');
 check(r.operation==='export'||!Object.hasOwn(r,'permittedLosses'),'invalid_request','shape','root');
 check(r.profile===PROFILE,'unsupported_profile','policy','policy');
 if(Object.hasOwn(r,'policies'))check(matches('policyOverrides',r.policies),'invalid_policy','policy','policy');
 if(r.operation==='materializeGap')check(valid(definition('gapRequest').properties.outputPolicy,r.outputPolicy),'invalid_policy','policy','policy');
 if(r.operation==='export')check(valid(definition('exportRequest').properties.outputPolicy,r.outputPolicy)&&matches('losses',r.permittedLosses??[]),'invalid_policy','policy','policy');
 if(r.outputPolicy?.action==='null')check(validNullReason(r.outputPolicy.reason),'invalid_policy','policy','policy');
 if(r.operation==='resolve'){closed(r.input,['claim'],['claim'],'invalid_operand','input','claim');return {claim:validateClaim(r.input.claim)};}
 if(r.operation==='materializeGap'){closed(r.input,['assessment'],['assessment'],'invalid_operand','input','assessment');validateAssessment(r.input.assessment);return {assessment:r.input.assessment};}
 closed(r.input,[],['assessment','materialization'],'invalid_operand','input','assessment');check(Object.keys(r.input).length===1,'invalid_operand','input','assessment');
 const material=r.input.materialization;if(material){validateMaterialization(material);return {assessment:material.assessment,material};}validateAssessment(r.input.assessment);return {assessment:r.input.assessment};
}


class Invocation {
 constructor(prepared){Object.assign(this,prepared);this.work={authority:0,verification:0,providerCallbacks:0,verifierCallbacks:0};this.trace=[];this.totalResponse=0;this.totalCandidates=0n;this.verificationInput=0;this.verificationResponse=0;this.used=[];this.stopReason=null;this.lastTime=null;}
 counts(){return Object.fromEntries(Object.entries(this.work).map(([k,v])=>[k,String(v)]));}
 resource(ok,stage,location){check(ok,'resource_limit',stage,location);}
 stop(phase,stage=phase==='beforePublish'?'publication':'query'){
  if(this.stopReason)fail(this.stopReason,stage,'controls');
  let cancelled=false,now;try{cancelled=this.options.cancelled?.(phase)===true;now=(this.options.now??(()=>performance.now()))(phase);}catch{fail('callback_failure','publication','controls');}
  if(typeof now!=='number'||!Number.isFinite(now)||this.lastTime!==null&&now<this.lastTime)fail('callback_failure','publication','controls');this.lastTime=now;
  if(cancelled)this.stopReason='cancelled';else if(this.options.deadline!==undefined&&now>=this.options.deadline)this.stopReason='deadline_exceeded';
  if(this.stopReason)fail(this.stopReason,stage,'controls');
 }
 phase(n,kind='authority'){this.resource(this.work[kind]+n<=this.lim[kind+'Work'],kind==='authority'?'query':'trust','policy');}
 *query(kind,c,position){
  this.stop('beforeQuery');this.phase(1);this.work.authority++;this.trace.push({mapping:'mapLocal',projection:'projectInstant',gapBounds:'gapBounds'}[kind]);
  const req={kind,zone:c.zone,authority:this.ctx.pin,[kind==='projection'?'instant':'local']:coordinateText(position,kind==='projection')};
  const key=JSON.stringify(req);let response;
  if(this.ctx.cache?.has(key))response=clone(this.ctx.cache.get(key));
  else {this.work.providerCallbacks++;const observation=yield {callback:this.ctx.authority.query,request:freeze(clone(req))};this.stop('afterQuery');if(!observation.ok)fail('callback_failure','query','authorityResponse');response=observation.value;}
  this.stop('afterQuery');response=(this.admitResponse??admit)(response,this.lim,'query','authorityResponse','malformed_adapter_output',Math.min(this.lim.authorityResponseBytes,this.lim.authorityResponseBytesTotal-this.totalResponse));
  const size=bytes(response);this.totalResponse+=size;this.resource(this.totalResponse<=this.lim.authorityResponseBytesTotal,'query','authorityResponse');
  if(object(response)&&object(response.mapping)&&Array.isArray(response.mapping.candidates)&&typeof response.mapping.omittedOutOfRange==='string'&&/^(0|[1-9][0-9]*)$/.test(response.mapping.omittedOutOfRange)){const count=BigInt(response.mapping.candidates.length)+BigInt(response.mapping.omittedOutOfRange);this.totalCandidates+=count;this.resource(count<=BigInt(this.lim.candidatesPerQuery)&&this.totalCandidates<=BigInt(this.lim.candidatesTotal),'query','authorityResponse');}
  check(matches('providerResponse',response)&&response.kind===kind,'malformed_adapter_output','query','authorityResponse');
  if(response.status==='ok')this.validateResponse(response,c,position);
  if(this.ctx.cache&&!this.ctx.cache.has(key))this.ctx.cache.set(key,freeze(clone(response)));
  return response;
 }
 validateResponse(r,c,position){
  const ok=x=>check(x,'malformed_adapter_output','query','authorityResponse');
  if(r.kind==='projection'){const p=r.projection,local=coordinate(p.local);ok(local!==null&&coordinateText(local)===p.local&&p.zone===c.zone&&local===position+BigInt(p.offsetSeconds)*nanos);return;}
  if(r.kind==='gapBounds'){const start=coordinate(r.start),end=coordinate(r.end);ok(start!==null&&end!==null&&coordinateText(start)===r.start&&coordinateText(end)===r.end&&start<=position&&position<end);return;}
  const m=r.mapping;ok(BigInt(r.omittedOffsets.length)===BigInt(m.omittedOutOfRange));let previous=null;const all=[];
  for(const k of m.candidates){const at=coordinate(k.instant);ok(at!==null&&coordinateText(at,true)===k.instant&&at+BigInt(k.offsetSeconds)*nanos===position&&(previous===null||previous<at));all.push({at,offset:k.offsetSeconds,candidate:k});previous=at;}
  previous=null;for(const o of r.omittedOffsets){const at=position-BigInt(o)*nanos;ok((at<0n||at>=END)&&(previous===null||previous<at));all.push({at,offset:o,candidate:null});previous=at;}
  all.sort((a,b)=>a.at<b.at?-1:a.at>b.at?1:0);ok(all.every((v,i)=>!i||all[i-1].at<v.at));ok(m.cardinality===(all.length===0?'zero':all.length===1?'one':'many'));Object.defineProperty(r,'_all',{value:all});
 }
 *resolve(claim,policies){
  const c=validateClaim(claim),known=c.anchor!==undefined&&c.anchor!=='-00:00',intrinsic=known&&c.position!==null?coordinateText(c.position-offset(c.anchor)*nanos,true):null;
  const a={record:'assessment.v1',claim:clone(claim),profile:PROFILE,profileStatus:'admitted',authorityAssessment:'unresolved',authority:null,canonicalZone:null,zoneMapping:c.anchor==='Z'?null:{cardinality:'unresolved',candidates:[],omittedOutOfRange:'0'},offsetAgreement:c.anchor==='Z'?'notApplicable':c.anchor===undefined?'absent':c.anchor==='-00:00'?'unknown':null,disposition:'unresolved',intrinsicInstant:intrinsic,selected:null,projection:null,effectivePolicies:clone(policies),intrinsicDisposition:intrinsic===null?'absent':'retained',diagnostics:[],clockInterpretation:this.ctx.clock};
  const diag=(reason,scope)=>{if(!a.diagnostics.some(d=>d.reason===reason&&d.scope===scope))a.diagnostics.push({reason,scope});};
  const rejection=c.rejection??(this.ctx.clock!=='directUTC'?'unsupported_clock_realization':null);
  if(rejection){a.profileStatus='rejected';a.disposition='rejected';a.intrinsicInstant=null;a.intrinsicDisposition='absent';diag(rejection,'claim');return a;}
  const overflow=known&&intrinsic===null;if(overflow){a.disposition='rejected';diag('target_year_out_of_range','selection');}
  if(!namedZone(c.zone)){diag('context_not_named_zone','authority');return this.sorted(a);}
  if(!this.ctx.authority){diag('authority_unavailable','authority');return this.sorted(a);}
  if(!covers(this.ctx.pin,c.anchor==='Z'?coordinate(intrinsic):c.position)){diag('authority_outside_coverage','authority');return this.sorted(a);}
  if(!this.ctx.authority.zones.has(c.zone)){diag('zone_unavailable','authority');return this.sorted(a);}
  const r=yield* this.query(c.anchor==='Z'?'projection':'mapping',c,c.anchor==='Z'?coordinate(intrinsic):c.position);
  if(r.status!=='ok'&&r.status!=='target_year_out_of_range'){diag(r.status,'authority');return this.sorted(a);}
  a.authority=clone(this.ctx.pin);a.authorityAssessment='confirmed';a.canonicalZone=this.ctx.authority.aliases[c.zone]??null;
  if(c.anchor==='Z'){a.disposition='selected';a.selected={instant:intrinsic,offsetSeconds:'0',origin:'intrinsic'};if(r.status==='ok')a.projection=r.projection;else diag(r.status,'projection');return this.sorted(a);}
  if(r.status==='target_year_out_of_range'){a.disposition='rejected';diag(r.status,'selection');return this.sorted(a);}a.zoneMapping=r.mapping;const all=r._all;
  let chosen=null;
  if(known){chosen=all.find(k=>BigInt(k.offset)===offset(c.anchor));a.offsetAgreement=chosen?'matching':'nonmatching';if(!chosen)a.authorityAssessment='contradicted';if(overflow)return this.sorted(a);
   if(!chosen){if(policies.conflictAuthority==='reject'){a.disposition='rejected';diag('offset_zone_conflict','selection');return this.sorted(a);}if(policies.conflictAuthority==='preserve'){a.disposition='preserved';return a;}if(policies.conflictAuthority==='temporal'){a.disposition='selected';a.selected={instant:intrinsic,offsetSeconds:String(offset(c.anchor)),origin:'intrinsic'};if(covers(this.ctx.pin,coordinate(intrinsic))){const p=yield* this.query('projection',c,coordinate(intrinsic));if(p.status==='ok')a.projection=p.projection;else diag(p.status,'projection');}else diag('authority_outside_coverage','projection');return this.sorted(a);}a.intrinsicDisposition='disregardedByReference';}
  }
  if(!chosen){if(!all.length){a.disposition='preserved';return a;}if(all.length>1&&['preserve','reject'].includes(policies.disambiguation)){a.disposition=policies.disambiguation==='reject'?'rejected':'preserved';return a;}chosen=policies.disambiguation==='later'?all.at(-1):all[0];}
  if(!chosen.candidate){a.disposition='rejected';diag('target_year_out_of_range','selection');return this.sorted(a);}
  a.disposition='selected';a.selected={...chosen.candidate,origin:'zoneCandidate'};return this.sorted(a);
 }
 sorted(a){a.diagnostics.sort((a,b)=>scopes.indexOf(a.scope)-scopes.indexOf(b.scope)||scalarOrder(a.reason,b.reason));return a;}
 recognized(registry,handle,record){const state=handle&&registry.get(handle);return state&&this.ctx.trust.recognizes(state.producer)&&same(state.record,record)&&same(state.semantic,this.ctx.semantic)?state:null;}
 *verify(record,kind){
  const input=kind==='assessment'?{kind,record,evidence:this.options.evidence??''}:{kind,materialization:record,evidence:this.options.receiptEvidence??''};
  const size=boundedBytes(input,Math.min(this.lim.verificationInputBytes,this.lim.verificationInputBytesTotal-this.verificationInput),'trust','verificationInput');this.verificationInput+=size;
  this.stop('beforeQuery','trust');this.work.verification++;this.work.verifierCallbacks++;this.trace.push(kind==='assessment'?'verifyAssessment':'verifyReceipt');
  const observation=yield {callback:kind==='assessment'?this.ctx.verifyAssessment:this.ctx.verifyReceipt,request:freeze(clone(input))};this.stop('afterQuery','trust');if(!observation.ok)fail('callback_failure','trust','verificationResponse');
  const r=admit(observation.value,this.lim,'trust','verificationResponse','malformed_adapter_output',this.lim.verificationResponseBytes);this.verificationResponse+=bytes(r);this.resource(this.verificationResponse<=this.lim.verificationResponseBytesTotal,'trust','verificationResponse');check(matches('verificationResponse',r),'malformed_adapter_output','trust','verificationResponse');return r.accepted;
 }
 *consume(input){
  let a=input.assessment,m=input.material,ah=this.options.assessmentHandle,mh=this.options.materializationHandle,rh=this.options.receipt;
  const ma=m?this.recognized(materials,mh,m):null,aa=this.recognized(assessments,ah,a)??(ma&&this.recognized(assessments,ma.assessmentHandle,a));
  let receipt=m?.target.kind==='typedNull'?this.recognized(receipts,rh,m):null,newAssessment=!aa,reevaluate=false;
  if(aa)this.used.push(aa);if(ma)this.used.push(ma);if(receipt)this.used.push(receipt);
  const recordMismatch=a.authority!==null&&!same(a.authority,this.ctx.pin)||a.clockInterpretation!==this.ctx.clock;
  const mismatch=recordMismatch||(ah&&assessments.has(ah)&&!aa)||(mh&&materials.has(mh)&&!ma);
  if((!aa||m&&!ma)&&mismatch&&this.options.allowReassess&&this.ctx.assessmentSourceAvailable&&this.ctx.authority){a=yield* this.resolve(a.claim,this.ctx.policies);newAssessment=true;reevaluate=true;ah=null;mh=null;rh=null;receipt=null;}
  else {
   if(recordMismatch)fail('assessment_context_mismatch','trust','assessment');
   const needA=!aa||m&&!ma,needR=m?.target.kind==='typedNull'&&!receipt;
   if(needA&&!this.ctx.verifyAssessment){
    if(this.options.allowReassess&&this.ctx.assessmentSourceAvailable&&this.ctx.authority){a=yield* this.resolve(a.claim,this.ctx.policies);newAssessment=true;reevaluate=true;ah=null;mh=null;rh=null;receipt=null;}
    else fail('assessment_context_mismatch','trust','assessment');
   }else {
    if(needR&&!this.ctx.verifyReceipt)fail('materialization_authorization_required','trust','receipt');
    this.phase((needA?1:0)+(needR?1:0),'verification');
    if(needA){check(yield* this.verify(m??a,'assessment'),'assessment_context_mismatch','trust','assessment');newAssessment=true;}
    if(needR){check(yield* this.verify(m,'receipt'),'materialization_authorization_required','trust','receipt');receipt={verified:true};}
   }
  }
  if(reevaluate&&m){if(m.target.kind==='typedNull')fail('materialization_authorization_required','trust','receipt');fail('assessment_context_mismatch','trust','assessment');}
  this.resource(bytes(a)<=this.lim.assessmentBytes,'eligibility','assessment');
  return {a,m,ah:newAssessment?null:ah??ma?.assessmentHandle,newAssessment,mh:ma?mh:null,rh:receipt?.verified?null:rh,receiptVerified:receipt?.verified===true};
 }
 target(a,text=a.claim.text,datatype='wtc'){return {kind:'temporal',datatype,text,authority:clone(a.authority)};}
 resolvedText(local,seconds,zone,scale){const s=suffix(seconds);check(s!==null,'target_offset_precision_loss','output','target');const [whole,fraction='']=local.split('.');if(scale==='minimal')return local+s+'&'+zone;const n=Number(scale);check(fraction.slice(n).split('').every(x=>x==='0'),'target_precision_loss','output','target');const f=fraction.slice(0,n).padEnd(n,'0');return whole+(n?'.'+f:'')+s+'&'+zone;}
 *gap(a,p){
  check(confirmedGap(a),'confirmed_zone_gap_required','output','target');
  if(p.action==='reject')fail('zone_gap','output','target');if(p.action==='preserveClaim')return {target:this.target(a),transformations:[]};
  if(p.action==='null')return {target:{kind:'typedNull',datatype:'null',of:p.nullType,reason:p.reason,authority:clone(a.authority)},transformations:['typedNull']};
  this.phase(2);const c=parseClaim(a.claim.text),g=yield* this.query('gapBounds',c,c.position);check(g.status==='ok',g.status,'output','target');const quantum=10n**BigInt(9-Number(p.fractionScale));
  const at=p.action==='previousValid'?((coordinate(g.start)+quantum-1n)/quantum-1n)*quantum:(coordinate(g.end)+quantum-1n)/quantum*quantum;
  check(at>=0n&&at<END,'target_year_out_of_range','output','target');check(covers(this.ctx.pin,at),'authority_outside_coverage','output','target');const r=yield* this.query('mapping',c,at);check(r.status==='ok',r.status,'output','target');
  check(r._all.length>0,'ambiguous_gap_boundary','output','target');const policy=a.effectivePolicies.disambiguation;check(r._all.length===1||['earlier','later'].includes(policy),'ambiguous_gap_boundary','output','target');const chosen=policy==='later'?r._all.at(-1):r._all[0];check(chosen.candidate!==null,'target_year_out_of_range','output','target');
  return {target:this.target(a,this.resolvedText(coordinateText(at),chosen.offset,c.zone,p.fractionScale)),transformations:[p.action]};
 }
 exportValue(a,m,p,allowed){
  check(a.profileStatus==='admitted','unresolved_export','output','target');const c=parseClaim(a.claim.text),isNull=m?.target.kind==='typedNull';check((p.mode==='preserve-null')===!!isNull,'invalid_policy','policy','policy');
  if(isNull)return {target:clone(m.target),transformations:clone(m.transformations),losses:[]};
  const losses=[];let text=c.text,datatype='wtc',authority=clone(a.authority);
  if(p.mode==='resolved-wtc'){
   let local,seconds;if(m&&m.target.kind==='temporal'&&m.outputPolicy.action!=='preserveClaim'){const prior=parseClaim(m.target.text);local=prior.local;seconds=String(offset(prior.anchor));}
   else if(a.projection){local=a.projection.local;seconds=a.projection.offsetSeconds;}
   else if(a.selected?.origin==='zoneCandidate'){local=c.local;seconds=a.selected.offsetSeconds;}
   else if(a.selected?.origin==='intrinsic'&&a.offsetAgreement==='matching'){local=c.local;seconds=a.selected.offsetSeconds;}
   check(local!==undefined,'unresolved_export','output','target');text=this.resolvedText(local,seconds,c.zone,p.fractionScale);if(c.anchor!==undefined&&BigInt(offset(c.anchor))!==BigInt(seconds)||c.anchor==='-00:00')losses.push('authoredOffset');
  }else if(p.mode==='omit-offset'){if(c.anchor!==undefined){text=text.slice(0,text.indexOf('&')-c.anchor.length)+'&'+c.zone;losses.push('authoredOffset');}}
  else if(p.mode==='omit-zone'){text=text.split('&')[0];datatype='datetime';losses.push('authoredZone');}
  else if(p.mode==='omit-provenance'){if(authority!==null)losses.push('authorityProvenance');authority=null;}
  check(losses.every(x=>allowed.includes(x)),'loss_not_authorized','output','policy');return {target:{kind:'temporal',datatype,text,authority},transformations:m?clone(m.transformations):[],losses};
 }
 *run(request){
  const r=admit(request,this.lim),input=requestShape(r,this.ctx);let a,ah=null,mh=null,rh=null,state=emptyState(),result,prior;
  if(r.operation==='resolve'){a=yield* this.resolve(r.input.claim,policiesFor(r,this.ctx));state.assessment='new';result={outcome:'assessment',assessment:a,work:this.counts()};}
  else {prior=yield* this.consume(input);a=prior.a;ah=prior.ah;state.assessment=prior.newAssessment?'new':'reused';
   if(r.operation==='materializeGap'){const v=yield* this.gap(a,r.outputPolicy);result={outcome:'value',assessment:a,...v,outputPolicy:r.outputPolicy,losses:[],work:this.counts()};state.materialization='new';if(v.target.kind==='typedNull')state.receipt='new';}
   else {const v=this.exportValue(a,prior.m,r.outputPolicy,r.permittedLosses??[]);result={outcome:'value',assessment:a,...v,outputPolicy:r.outputPolicy,work:this.counts()};if(v.target.kind==='typedNull'){state.materialization='reused';state.receipt=prior.receiptVerified?'new':'reused';mh=prior.mh;rh=prior.rh;}}
  }
  // No opaque state enters a registry until every limit and the publication gate passes.
  const size=bytes(result);this.resource(size<=this.lim.resultBytes&&size<=this.lim.rawOutputBytes,'output','target');this.stop('beforePublish');
  for(const s of this.used)check(this.ctx.trust.recognizes(s.producer),'assessment_context_mismatch','trust','assessment');
  if(!ah||state.materialization==='new'||state.receipt==='new')check(this.ctx.trust.recognizes(this.ctx.producer),'assessment_context_mismatch','trust','assessment');
  freeze(result);if(!ah)ah=seal(assessments,{record:result.assessment,semantic:this.ctx.semantic,producer:this.ctx.producer});
  if(state.materialization!=='none'&&!mh)mh=seal(materials,{record:freeze(materialRecord(result)),semantic:this.ctx.semantic,producer:this.ctx.producer,assessmentHandle:ah});
  if(state.receipt!=='none'&&!rh)rh=seal(receipts,{record:freeze(materialRecord(result)),semantic:this.ctx.semantic,producer:this.ctx.producer,assessmentHandle:ah});
  return wrap(result,{assessmentHandle:ah,materializationHandle:mh,receipt:rh},state,this.trace);
 }
 failure(e){if(!(e instanceof Failure))throw e;return wrap({outcome:'failure',reason:e.reason,stage:e.stage,location:e.location,work:this.counts()},{},emptyState(),this.trace);}
}
function driver(prepared,request,text=false){const op=new Invocation(prepared);try{const value=text?readText(request,prepared.lim):request,g=op.run(value);let step=g.next();while(!step.done){let response;try{const v=step.value.callback(step.value.request);response={ok:true,value:v};}catch{response={ok:false};}step=g.next(response);}return step.value;}catch(e){return op.failure(e);}}
export function evaluateWtcStructuredJson(request,context,options={}){return driver(optionsFor(context,options,false),request);}
export function evaluateWtcText(text,context,options={}){return driver(optionsFor(context,options,false),text,true);}
export async function evaluateWtcAsync(request,context,options={}){const prepared=optionsFor(context,options,true),op=new Invocation(prepared);try{const g=op.run(request);let step=g.next();while(!step.done){let response;try{const v=step.value.callback(step.value.request);response={ok:true,value:utilTypes.isPromise(v)?await v:v};}catch{response={ok:false};}step=g.next(response);}return step.value;}catch(e){return op.failure(e);}}
export async function evaluateWtcTextAsync(text,context,options={}){const prepared=optionsFor(context,options,true),op=new Invocation(prepared);try{const value=readText(text,prepared.lim),g=op.run(value);let step=g.next();while(!step.done){let response;try{const v=step.value.callback(step.value.request);response={ok:true,value:utilTypes.isPromise(v)?await v:v};}catch{response={ok:false};}step=g.next(response);}return step.value;}catch(e){return op.failure(e);}}

// Internal Sun-dial primitives shared with elapsed arithmetic. Handle registries stay private.
export function elapsedEvidence(record, handle, store) {
 const state=(record.record==='assessment.v1'?assessments:materials).get(handle);
 return isTrustStore(store)&&state&&store.recognizes(state.producer)&&same(state.record,record)?state.producer:null;
}
export function validateElapsedEvidence(record) {
 if(record.record==='materialization.v1'){
   validateMaterialization(record);
   if(['previousValid','nextValid'].includes(record.outputPolicy.action))check(confirmedGap(record.assessment));
 }
 validateAssessment(record.assessment??record);
}
export function elapsedQueries(settings) {
 const run=new Invocation(settings);
 return {query:run.query.bind(run),resolve:run.resolve.bind(run),phase:run.phase.bind(run),
 stop:run.stop.bind(run),work:run.work,ctx:run.ctx};
}
