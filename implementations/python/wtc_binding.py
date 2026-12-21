"""Portable Sun-dial binding, with explicit trusted state and per-invocation budgets."""
from dataclasses import dataclass
from types import MappingProxyType
from weakref import WeakKeyDictionary
from time import monotonic
import inspect
from wtc_data import *
from wtc_authority import (Token,TrustStore,registry_get,authority_state,create_wtc_trust_store,
 create_wtc_transition_authority,register_wtc_authority,valid_pin,valid_coverage,covers,date_point,option_object)

_CONTEXTS=WeakKeyDictionary();_ASSESSMENTS=WeakKeyDictionary();_MATERIALS=WeakKeyDictionary();_RECEIPTS=WeakKeyDictionary()
OPS=dict(resolve='resolution',materializeGap='materialization',export='export')
SCOPES=['claim','authority','mapping','selection','projection','materialization','export']
NONE=dict(assessment='none',materialization='none',receipt='none')
def frozen(x):
 if type(x) is dict:return MappingProxyType({k:frozen(v) for k,v in x.items()})
 if type(x) is list:return tuple(frozen(v) for v in x)
 return x

def thaw(x):
 if type(x) is MappingProxyType:return {k:thaw(v) for k,v in x.items()}
 if type(x) is tuple:return [thaw(v) for v in x]
 return x

@dataclass(frozen=True)
class NativeResult:
 _record:object
 assessment_handle:object=None
 materialization_handle:object=None
 receipt:object=None
 _state:object=None
 trace:tuple=()
 @property
 def result(self):return thaw(self._record)
 @property
 def state(self):return thaw(self._state)

def wrap(result,ah=None,mh=None,rh=None,state=None,trace=()):return NativeResult(frozen(deepcopy(result)),ah,mh,rh,frozen(dict(NONE if state is None else state)),tuple(trace))
def seal(registry,data):
 handle=Token();registry[handle]=data;return handle

def material_record(result):return dict(record='materialization.v1',**{k:deepcopy(result[k]) for k in ['assessment','target','outputPolicy','transformations','losses']})
def limits(base,override,capacity):
 option_object(override,list(LIMITS));out=dict(base)
 for k,v in override.items():
  if type(v) is not int or not 0<=v<=2147483647 or v>capacity[k]:raise TypeError('Unsupported resource capacity: '+k)
  out[k]=v
 if any(v>capacity[k] for k,v in out.items()):raise TypeError('Defaults exceed declared capacity')
 return out

def closed(x,required,allowed,reason,stage,location):
 check(type(x) is dict,reason,stage,location)
 for k in required:check(k in x,reason,stage,location)
 for k in sorted(x):check(k in allowed,reason,stage,location)

class WtcContext:
 __slots__=('__weakref__',)
 def __setattr__(self,name,value):raise TypeError('Immutable WTC context')
 @property
 def producer(self):return _CONTEXTS[self]['producer']
 @property
 def authority(self):return deepcopy(_CONTEXTS[self]['pin'])
 @property
 def capabilities(self):return tuple(_CONTEXTS[self]['capabilities'])
 @property
 def resource_limits(self):return dict(_CONTEXTS[self]['limits'])
 def evaluate(self,request,**options):return evaluate_wtc(request,self,**options)
 def evaluate_text(self,text,**options):return evaluate_wtc_text(text,self,**options)
 async def evaluate_async(self,request,**options):return await evaluate_wtc_async(request,self,**options)

def create_wtc_context(**options):
 option_object(options,['authority','coverage','capabilities','resource_limits','capacity','policies','clock_interpretation','trust_store','verify_assessment','verify_receipt','verification_execution','cache','assessment_source_available'])
 authority=authority_state(options.get('authority'))
 if options.get('authority') is not None and authority is None:raise TypeError('Verified authority handle required')
 ceiling={k:2147483647 for k in LIMITS};ceiling['depth']=256
 capacity=limits(LIMITS,options.get('capacity',{}),ceiling);selected=limits(LIMITS,options.get('resource_limits',{}),capacity)
 try:capabilities=admit(options.get('capabilities',['resolution','materialization','export']),LIMITS)
 except Failure:raise TypeError('Invalid capabilities') from None
 if type(capabilities) is not list or not capabilities or any(c not in OPS.values() for c in capabilities) or len(set(capabilities))!=len(capabilities):raise TypeError('Invalid capabilities')
 supplied=options.get('policies',{});option_object(supplied,['conflictAuthority','disambiguation','gapPolicy'])
 policies=dict(conflictAuthority='reject',disambiguation='preserve',gapPolicy='preserveClaim',**{})
 policies.update(supplied)
 if not matches('policies',policies):raise TypeError('Invalid assessment defaults')
 clock=options.get('clock_interpretation','directUTC')
 if type(clock) is not str or not clock:raise TypeError('Invalid clock interpretation')
 pin=deepcopy(authority['pin']) if authority else None
 if 'coverage' in options:
  c=options['coverage']
  if pin is None or not valid_coverage(c) or date_point(c['from'])<date_point(pin['coverage']['from']) or date_point(c['untilExclusive'])>date_point(pin['coverage']['untilExclusive']):raise TypeError('Coverage must be inside verified authority scope')
  pin['coverage']=deepcopy(c)
 trust=options.get('trust_store')
 if trust is None and 'trust_store' not in options:trust=create_wtc_trust_store()
 if type(trust) is not TrustStore:raise TypeError('Invalid trust store')
 producer=Token();trust.grant(producer)
 for key in ['verify_assessment','verify_receipt']:
  if key in options and not callable(options[key]):raise TypeError('Invalid trusted verifier')
 execution=options.get('verification_execution','sync')
 if execution not in ('sync','async'):raise TypeError('Invalid verifier execution style')
 for k in ['cache','assessment_source_available']:
  if k in options and type(options[k]) is not bool:raise TypeError('Invalid context controls')
 semantic=dict(binding=BINDING,profile=PROFILE,authority=pin,provider=authority['identity'] if authority else None,policies=deepcopy(policies),clock=clock)
 context=WtcContext();_CONTEXTS[context]=dict(authority=authority,pin=pin,capabilities=set(capabilities),limits=selected,capacity=capacity,policies=policies,clock=clock,trust=trust,producer=producer,semantic=semantic,verify_assessment=options.get('verify_assessment'),verify_receipt=options.get('verify_receipt'),verification_execution=execution,cache={} if options.get('cache') else None,assessment_source_available=options.get('assessment_source_available',True));return context

def prepared(context,options,asynchronous=False):
 if type(context) is not WtcContext or context not in _CONTEXTS:raise TypeError('WTC context required')
 ctx=_CONTEXTS[context];option_object(options,['resource_limits','assessment_handle','materialization_handle','receipt','evidence','receipt_evidence','allow_reassess','cancelled','deadline','now'])
 lim=limits(ctx['limits'],options.get('resource_limits',{}),ctx['capacity'])
 if 'allow_reassess' in options and type(options['allow_reassess']) is not bool:raise TypeError('Invalid reassessment permission')
 for k in ['evidence','receipt_evidence']:
  if k in options and type(options[k]) is not str:raise TypeError('Evidence must be text')
 for k in ['cancelled','now']:
  if k in options and not callable(options[k]):raise TypeError('Invalid host stop control')
 if 'deadline' in options and (type(options['deadline']) not in (int,float) or not float('-inf')<options['deadline']<float('inf')):raise TypeError('Invalid host deadline')
 if not asynchronous and (ctx['authority'] and ctx['authority']['execution']=='async' or ctx['verification_execution']=='async'):raise TypeError('This context requires asynchronous evaluation')
 return ctx,lim,options

def validate_claim(value):
 check(matches('claim',value),'invalid_operand','input','claim');c=parse_claim(value['text']);check(c is not None,'invalid_operand','input','claim');return c

def validate_assessment(a,stage='input',location='assessment',reason='invalid_operand'):
 def ok(v):check(v,reason,stage,location)
 ok(matches('assessment',a));c=parse_claim(a['claim']['text']);ok(c is not None)
 if a['authority'] is not None:ok(valid_pin(a['authority']))
 if a['profileStatus']=='admitted':ok(c['rejection'] is None and a['clockInterpretation']=='directUTC')
 else:ok(a['disposition']=='rejected' and a['authorityAssessment']=='unresolved' and a['authority'] is None)
 intrinsic=coordinate_text(c['position']-offset(c['anchor'])*NS,True) if c['anchor'] not in (None,'-00:00') and c['position'] is not None else None
 ok(a['intrinsicInstant']==intrinsic or a['profileStatus']=='rejected' and a['intrinsicInstant'] is None)
 disposition='absent' if a['intrinsicInstant'] is None else 'disregardedByReference' if a['effectivePolicies']['conflictAuthority']=='reference' and a['offsetAgreement']=='nonmatching' else 'retained';ok(a['intrinsicDisposition']==disposition)
 ok((a['disposition']=='selected')==(a['selected'] is not None));ok(a['zoneMapping'] is not None or c['anchor']=='Z')
 if c['anchor']=='Z':ok(a['offsetAgreement']=='notApplicable' and a['zoneMapping'] is None)
 elif c['anchor'] is None:ok(a['offsetAgreement']=='absent')
 elif c['anchor']=='-00:00':ok(a['offsetAgreement']=='unknown')
 if a['authorityAssessment']!='unresolved':ok(a['authority'] is not None)
 if a['authorityAssessment']=='contradicted':ok(a['offsetAgreement']=='nonmatching')
 if a['canonicalZone'] is not None:ok(a['authority'] is not None and bool(a['canonicalZone']))
 m=a['zoneMapping']
 if m:
  total=len(m['candidates'])+integer_value(m['omittedOutOfRange']);ok(total==0 if m['cardinality']=='unresolved' else m['cardinality']==('zero' if total==0 else 'one' if total==1 else 'many'));previous=None
  for k in m['candidates']:
   at=coordinate(k['instant']);ok(at is not None and coordinate_text(at,True)==k['instant'] and c['position']==at+integer_value(k['offsetSeconds'])*NS and (previous is None or previous<at));previous=at
 s=a['selected']
 if s:
  at=coordinate(s['instant']);ok(at is not None and coordinate_text(at,True)==s['instant'])
  if s['origin']=='zoneCandidate':ok(m is not None and dict(instant=s['instant'],offsetSeconds=s['offsetSeconds']) in m['candidates'])
  else:ok(s['instant']==a['intrinsicInstant'] and c['anchor'] not in (None,'-00:00') and integer_value(s['offsetSeconds'])==offset(c['anchor']))
 p=a['projection']
 if p:
  at=coordinate(p['local']);ok(s is not None and at is not None and coordinate_text(at)==p['local'] and p['zone']==c['zone'] and at==coordinate(s['instant'])+integer_value(p['offsetSeconds'])*NS)
 last=(-1,'')
 for d in a['diagnostics']:
  key=SCOPES.index(d['scope']),d['reason'];ok(key>last);last=key
 return c

def valid_null_reason(r):return type(r) is str and bool(r) and re.fullmatch(r'[\x09-\x0d\x20]*',r) is None and r not in ['none','notSet','notApplicable','tombstone']
def confirmed_gap(a):
 return a['profileStatus']=='admitted' and a['zoneMapping'] and a['zoneMapping']['cardinality']=='zero' and a['authority'] is not None and a['authorityAssessment']!='unresolved' and (a['authorityAssessment']=='confirmed' or a['intrinsicDisposition']=='disregardedByReference')

def validate_materialization(m):
 check(matches('materialization',m),'invalid_operand','input','assessment');validate_assessment(m['assessment']);check(m['target']['authority']==m['assessment']['authority'],'invalid_operand','input','assessment');p,t=m['outputPolicy'],m['target'];c=parse_claim(m['assessment']['claim']['text'])
 if t['kind']=='typedNull':check(p['action']=='null' and t['of']==p['nullType'] and t['reason']==p['reason'] and valid_null_reason(t['reason']) and m['transformations']==['typedNull'],'invalid_operand','input','receipt')
 else:
  check(p['action'] not in ('null','reject') and not m['losses'],'invalid_operand','input','assessment')
  if p['action']=='preserveClaim':check(t['datatype']=='wtc' and t['text']==c['text'] and not m['transformations'],'invalid_operand','input','assessment')
  else:check(t['datatype']=='wtc' and parse_claim(t['text']) is not None and parse_claim(t['text'])['zone']==c['zone'] and m['transformations']==[p['action']],'invalid_operand','input','assessment')

def request_shape(r,ctx):
 closed(r,['binding','profile','operation','input'],['binding','profile','operation','input','policies','outputPolicy','permittedLosses'],'invalid_request','shape','root')
 check(r['binding']==BINDING,'unsupported_binding','shape','root');check(type(r['operation']) is str and r['operation'] in OPS,'unsupported_operation','shape','root');op=r['operation'];check(OPS[op] in ctx['capabilities'],'unsupported_capability','shape','root')
 check(type(r['input']) is dict and ('outputPolicy' not in r or type(r['outputPolicy']) is dict),'invalid_request','shape','root');check(op=='resolve' or 'outputPolicy' in r,'invalid_request','shape','root')
 check('outputPolicy' not in r and 'permittedLosses' not in r if op=='resolve' else 'policies' not in r,'invalid_request','shape','root');check(op=='export' or 'permittedLosses' not in r,'invalid_request','shape','root');check(r['profile']==PROFILE,'unsupported_profile','policy','policy')
 if 'policies' in r:check(matches('policyOverrides',r['policies']),'invalid_policy','policy','policy')
 if op!='resolve':
  selector='gapRequest' if op=='materializeGap' else 'exportRequest';check(valid(SCHEMA['$defs'][selector]['properties']['outputPolicy'],r['outputPolicy']),'invalid_policy','policy','policy')
 if op=='export':check(matches('losses',r.get('permittedLosses',[])),'invalid_policy','policy','policy')
 if r.get('outputPolicy',{}).get('action')=='null':check(valid_null_reason(r['outputPolicy']['reason']),'invalid_policy','policy','policy')
 if op=='resolve':closed(r['input'],['claim'],['claim'],'invalid_operand','input','claim');return dict(claim=validate_claim(r['input']['claim']))
 if op=='materializeGap':closed(r['input'],['assessment'],['assessment'],'invalid_operand','input','assessment');validate_assessment(r['input']['assessment']);return dict(assessment=r['input']['assessment'],material=None)
 closed(r['input'],[],['assessment','materialization'],'invalid_operand','input','assessment');check(len(r['input'])==1,'invalid_operand','input','assessment')
 if 'materialization' in r['input']:m=r['input']['materialization'];validate_materialization(m);return dict(assessment=m['assessment'],material=m)
 validate_assessment(r['input']['assessment']);return dict(assessment=r['input']['assessment'],material=None)

class Invocation:
 def __init__(self,settings):
  self.ctx,self.lim,self.options=settings;self.work=dict(authority=0,verification=0,providerCallbacks=0,verifierCallbacks=0);self.trace=[];self.total_response=0;self.total_candidates=0;self.verification_input=0;self.verification_response=0;self.used=[];self.stop_reason=None;self.last_time=None;self.orders={}
 def counts(self):return {k:str(v) for k,v in self.work.items()}
 def resource(self,ok,stage,location):check(ok,'resource_limit',stage,location)
 def stop(self,phase,stage=None):
  stage=stage or ('publication' if phase=='beforePublish' else 'query')
  if self.stop_reason:fail(self.stop_reason,stage,'controls')
  try:cancelled=self.options.get('cancelled',lambda phase:False)(phase) is True;now=self.options.get('now',lambda phase:monotonic()*1000)(phase)
  except Exception:fail('callback_failure',stage,'controls')
  if type(now) not in (int,float) or not float('-inf')<now<float('inf') or self.last_time is not None and now<self.last_time:fail('callback_failure',stage,'controls')
  self.last_time=now
  if cancelled:self.stop_reason='cancelled'
  elif 'deadline' in self.options and now>=self.options['deadline']:self.stop_reason='deadline_exceeded'
  if self.stop_reason:fail(self.stop_reason,stage,'controls')
 def phase(self,n,kind='authority'):self.resource(self.work[kind]+n<=self.lim[kind+'Work'],'query' if kind=='authority' else 'trust','policy')
 def query(self,kind,c,position):
  self.stop('beforeQuery');self.phase(1);self.work['authority']+=1;self.trace.append(dict(mapping='mapLocal',projection='projectInstant',gapBounds='gapBounds')[kind]);request=dict(kind=kind,zone=c['zone'],authority=deepcopy(self.ctx['pin']));request['instant' if kind=='projection' else 'local']=coordinate_text(position,kind=='projection');key=json.dumps(request,sort_keys=True);cache=self.ctx['cache']
  if cache is not None and key in cache:response=deepcopy(cache[key])
  else:
   self.work['providerCallbacks']+=1;observation=yield self.ctx['authority']['query'],request;self.stop('afterQuery')
   if not observation[0]:fail('callback_failure','query','authorityResponse')
   response=observation[1]
  self.stop('afterQuery')
  remaining=min(self.lim['authorityResponseBytes'],self.lim['authorityResponseBytesTotal']-self.total_response)
  response=admit(response,self.lim,'query','authorityResponse','malformed_adapter_output',remaining)
  self.total_response+=logical_bytes(response);self.resource(self.total_response<=self.lim['authorityResponseBytesTotal'],'query','authorityResponse')
  mapping=response.get('mapping') if type(response) is dict else None
  if type(mapping) is dict and type(mapping.get('candidates')) is list and type(mapping.get('omittedOutOfRange')) is str and re.fullmatch('0|[1-9][0-9]*',mapping['omittedOutOfRange']):
   count=len(mapping['candidates'])+integer_value(mapping['omittedOutOfRange']);self.total_candidates+=count;self.resource(count<=self.lim['candidatesPerQuery'] and self.total_candidates<=self.lim['candidatesTotal'],'query','authorityResponse')
  check(matches('providerResponse',response) and response['kind']==kind,'malformed_adapter_output','query','authorityResponse')
  if response['status']=='ok':self.validate_response(response,c,position)
  if cache is not None and key not in cache:cache[key]=deepcopy(response)
  return response
 def validate_response(self,r,c,position):
  def ok(v):check(v,'malformed_adapter_output','query','authorityResponse')
  if r['kind']=='projection':
   p=r['projection'];at=coordinate(p['local']);ok(at is not None and coordinate_text(at)==p['local'] and p['zone']==c['zone'] and at==position+integer_value(p['offsetSeconds'])*NS);return
  if r['kind']=='gapBounds':
   start,end=coordinate(r['start']),coordinate(r['end']);ok(start is not None and end is not None and coordinate_text(start)==r['start'] and coordinate_text(end)==r['end'] and start<=position<end);return
  m=r['mapping'];ok(len(r['omittedOffsets'])==integer_value(m['omittedOutOfRange']));previous=None;all_positions=[]
  for k in m['candidates']:
   at=coordinate(k['instant']);ok(at is not None and coordinate_text(at,True)==k['instant'] and at+integer_value(k['offsetSeconds'])*NS==position and (previous is None or previous<at));all_positions.append(dict(at=at,offset=k['offsetSeconds'],candidate=k));previous=at
  previous=None
  for o in r['omittedOffsets']:
   at=position-integer_value(o)*NS;ok((at<0 or at>=END) and (previous is None or previous<at));all_positions.append(dict(at=at,offset=o,candidate=None));previous=at
  all_positions.sort(key=lambda p:p['at']);ok(all(i==0 or all_positions[i-1]['at']<p['at'] for i,p in enumerate(all_positions)));ok(m['cardinality']==('zero' if not all_positions else 'one' if len(all_positions)==1 else 'many'));self.orders[id(r)]=all_positions
 def sorted(self,a):a['diagnostics'].sort(key=lambda d:(SCOPES.index(d['scope']),d['reason']));return a
 def resolve(self,claim,policies):
  c=validate_claim(claim);known=c['anchor'] not in (None,'-00:00');intrinsic=coordinate_text(c['position']-offset(c['anchor'])*NS,True) if known and c['position'] is not None else None
  a=dict(record='assessment.v1',claim=deepcopy(claim),profile=PROFILE,profileStatus='admitted',authorityAssessment='unresolved',authority=None,canonicalZone=None,zoneMapping=None if c['anchor']=='Z' else dict(cardinality='unresolved',candidates=[],omittedOutOfRange='0'),offsetAgreement='notApplicable' if c['anchor']=='Z' else 'absent' if c['anchor'] is None else 'unknown' if c['anchor']=='-00:00' else None,disposition='unresolved',intrinsicInstant=intrinsic,selected=None,projection=None,effectivePolicies=deepcopy(policies),intrinsicDisposition='absent' if intrinsic is None else 'retained',diagnostics=[],clockInterpretation=self.ctx['clock'])
  def diag(reason,scope):
   d=dict(reason=reason,scope=scope)
   if d not in a['diagnostics']:a['diagnostics'].append(d)
  rejection=c['rejection'] or ('unsupported_clock_realization' if self.ctx['clock']!='directUTC' else None)
  if rejection:a.update(profileStatus='rejected',disposition='rejected',intrinsicInstant=None,intrinsicDisposition='absent');diag(rejection,'claim');return a
  overflow=known and intrinsic is None
  if overflow:a['disposition']='rejected';diag('target_year_out_of_range','selection')
  if not named_zone(c['zone']):diag('context_not_named_zone','authority');return self.sorted(a)
  if self.ctx['authority'] is None:diag('authority_unavailable','authority');return self.sorted(a)
  if not covers(self.ctx['pin'],coordinate(intrinsic) if c['anchor']=='Z' else c['position']):diag('authority_outside_coverage','authority');return self.sorted(a)
  if c['zone'] not in self.ctx['authority']['zones']:diag('zone_unavailable','authority');return self.sorted(a)
  r=yield from self.query('projection' if c['anchor']=='Z' else 'mapping',c,coordinate(intrinsic) if c['anchor']=='Z' else c['position'])
  if r['status'] not in ('ok','target_year_out_of_range'):diag(r['status'],'authority');return self.sorted(a)
  a.update(authority=deepcopy(self.ctx['pin']),authorityAssessment='confirmed',canonicalZone=self.ctx['authority']['aliases'].get(c['zone']))
  if c['anchor']=='Z':
   a.update(disposition='selected',selected=dict(instant=intrinsic,offsetSeconds='0',origin='intrinsic'))
   if r['status']=='ok':a['projection']=r['projection']
   else:diag(r['status'],'projection')
   return self.sorted(a)
  if r['status']=='target_year_out_of_range':a['disposition']='rejected';diag(r['status'],'selection');return self.sorted(a)
  a['zoneMapping']=r['mapping'];all_positions=self.orders[id(r)];chosen=None
  if known:
   chosen=next((k for k in all_positions if integer_value(k['offset'])==offset(c['anchor'])),None);a['offsetAgreement']='matching' if chosen else 'nonmatching'
   if not chosen:a['authorityAssessment']='contradicted'
   if overflow:return self.sorted(a)
   if not chosen:
    decision=policies['conflictAuthority']
    if decision=='reject':a['disposition']='rejected';diag('offset_zone_conflict','selection');return self.sorted(a)
    if decision=='preserve':a['disposition']='preserved';return a
    if decision=='temporal':
     a.update(disposition='selected',selected=dict(instant=intrinsic,offsetSeconds=str(offset(c['anchor'])),origin='intrinsic'))
     if covers(self.ctx['pin'],coordinate(intrinsic)):
      p=yield from self.query('projection',c,coordinate(intrinsic))
      if p['status']=='ok':a['projection']=p['projection']
      else:diag(p['status'],'projection')
     else:diag('authority_outside_coverage','projection')
     return self.sorted(a)
    a['intrinsicDisposition']='disregardedByReference'
  if chosen is None:
   if not all_positions:a['disposition']='preserved';return a
   if len(all_positions)>1 and policies['disambiguation'] in ('preserve','reject'):a['disposition']='rejected' if policies['disambiguation']=='reject' else 'preserved';return a
   chosen=all_positions[-1] if policies['disambiguation']=='later' else all_positions[0]
  if chosen['candidate'] is None:a['disposition']='rejected';diag('target_year_out_of_range','selection');return self.sorted(a)
  a.update(disposition='selected',selected=dict(chosen['candidate'],origin='zoneCandidate'));return self.sorted(a)
 def recognized(self,registry,handle,record):
  state=registry_get(registry,handle)
  return state if state and self.ctx['trust'].recognizes(state['producer']) and state['record']==record and state['semantic']==self.ctx['semantic'] else None
 def verify(self,record,kind):
  inp=dict(kind=kind,record=record,evidence=self.options.get('evidence','')) if kind=='assessment' else dict(kind=kind,materialization=record,evidence=self.options.get('receipt_evidence',''));size=bounded_bytes(inp,min(self.lim['verificationInputBytes'],self.lim['verificationInputBytesTotal']-self.verification_input),'trust','verificationInput');self.verification_input+=size;self.stop('beforeQuery','trust');self.work['verification']+=1;self.work['verifierCallbacks']+=1;self.trace.append('verifyAssessment' if kind=='assessment' else 'verifyReceipt');observation=yield self.ctx['verify_assessment' if kind=='assessment' else 'verify_receipt'],deepcopy(inp);self.stop('afterQuery','trust')
  if not observation[0]:fail('callback_failure','trust','verificationResponse')
  r=admit(observation[1],self.lim,'trust','verificationResponse','malformed_adapter_output',self.lim['verificationResponseBytes']);self.verification_response+=logical_bytes(r);self.resource(self.verification_response<=self.lim['verificationResponseBytesTotal'],'trust','verificationResponse');check(matches('verificationResponse',r),'malformed_adapter_output','trust','verificationResponse');return r['accepted']
 def consume(self,inp):
  a,m=inp['assessment'],inp['material'];ah,mh,rh=(self.options.get(k) for k in ('assessment_handle','materialization_handle','receipt'));ma=self.recognized(_MATERIALS,mh,m) if m else None;aa=self.recognized(_ASSESSMENTS,ah,a) or (self.recognized(_ASSESSMENTS,ma['assessment_handle'],a) if ma else None);receipt=self.recognized(_RECEIPTS,rh,m) if m and m['target']['kind']=='typedNull' else None;new_assessment=not aa;reevaluate=False
  self.used.extend(s for s in [aa,ma,receipt] if s)
  record_mismatch=a['authority'] is not None and a['authority']!=self.ctx['pin'] or a['clockInterpretation']!=self.ctx['clock']
  mismatch=record_mismatch or (registry_get(_ASSESSMENTS,ah) is not None and not aa) or (registry_get(_MATERIALS,mh) is not None and not ma)
  if (not aa or m and not ma) and mismatch and self.options.get('allow_reassess') and self.ctx['assessment_source_available'] and self.ctx['authority']:
   a=yield from self.resolve(a['claim'],self.ctx['policies']);new_assessment=True;reevaluate=True;ah=mh=rh=receipt=None
  else:
   if record_mismatch:fail('assessment_context_mismatch','trust','assessment')
   need_a=not aa or m and not ma;need_r=m and m['target']['kind']=='typedNull' and not receipt
   if need_a and not self.ctx['verify_assessment']:
    if self.options.get('allow_reassess') and self.ctx['assessment_source_available'] and self.ctx['authority']:a=yield from self.resolve(a['claim'],self.ctx['policies']);new_assessment=True;reevaluate=True;ah=mh=rh=receipt=None
    else:fail('assessment_context_mismatch','trust','assessment')
   else:
    if need_r and not self.ctx['verify_receipt']:fail('materialization_authorization_required','trust','receipt')
    self.phase(integer_value(bool(need_a))+integer_value(bool(need_r)),'verification')
    if need_a:accepted=yield from self.verify(m or a,'assessment');check(accepted,'assessment_context_mismatch','trust','assessment');new_assessment=True
    if need_r:accepted=yield from self.verify(m,'receipt');check(accepted,'materialization_authorization_required','trust','receipt');receipt=dict(verified=True)
  if reevaluate and m:
   if m['target']['kind']=='typedNull':fail('materialization_authorization_required','trust','receipt')
   fail('assessment_context_mismatch','trust','assessment')
  self.resource(logical_bytes(a)<=self.lim['assessmentBytes'],'eligibility','assessment');return dict(a=a,m=m,ah=None if new_assessment else ah or ma['assessment_handle'],new_assessment=new_assessment,mh=mh if ma else None,rh=None if receipt and receipt.get('verified') else rh,receipt_verified=bool(receipt and receipt.get('verified')))
 def target(self,a,text=None,datatype='wtc'):return dict(kind='temporal',datatype=datatype,text=a['claim']['text'] if text is None else text,authority=deepcopy(a['authority']))
 def resolved_text(self,local,seconds,zone,scale):
  s=suffix(seconds);check(s is not None,'target_offset_precision_loss','output','target');whole,_,fraction=local.partition('.')
  if scale=='minimal':return local+s+'&'+zone
  n=integer_value(scale);check(all(x=='0' for x in fraction[n:]),'target_precision_loss','output','target');f=fraction[:n].ljust(n,'0');return whole+('.'+f if n else '')+s+'&'+zone
 def gap(self,a,p):
  check(confirmed_gap(a),'confirmed_zone_gap_required','output','target')
  if p['action']=='reject':fail('zone_gap','output','target')
  if p['action']=='preserveClaim':return dict(target=self.target(a),transformations=[])
  if p['action']=='null':return dict(target=dict(kind='typedNull',datatype='null',of=p['nullType'],reason=p['reason'],authority=deepcopy(a['authority'])),transformations=['typedNull'])
  self.phase(2);c=parse_claim(a['claim']['text']);g=yield from self.query('gapBounds',c,c['position']);check(g['status']=='ok',g['status'],'output','target');quantum=10**(9-integer_value(p['fractionScale']));at=(coordinate(g['start'])-1)//quantum*quantum if p['action']=='previousValid' else (coordinate(g['end'])+quantum-1)//quantum*quantum;check(0<=at<END,'target_year_out_of_range','output','target');check(covers(self.ctx['pin'],at),'authority_outside_coverage','output','target');r=yield from self.query('mapping',c,at);check(r['status']=='ok',r['status'],'output','target');all_positions=self.orders[id(r)];check(bool(all_positions),'ambiguous_gap_boundary','output','target');policy=a['effectivePolicies']['disambiguation'];check(len(all_positions)==1 or policy in ('earlier','later'),'ambiguous_gap_boundary','output','target');chosen=all_positions[-1] if policy=='later' else all_positions[0];check(chosen['candidate'] is not None,'target_year_out_of_range','output','target');return dict(target=self.target(a,self.resolved_text(coordinate_text(at),chosen['offset'],c['zone'],p['fractionScale'])),transformations=[p['action']])
 def export_value(self,a,m,p,allowed):
  check(a['profileStatus']=='admitted','unresolved_export','output','target');c=parse_claim(a['claim']['text']);is_null=bool(m and m['target']['kind']=='typedNull');check((p['mode']=='preserve-null')==is_null,'invalid_policy','policy','policy')
  if is_null:return dict(target=deepcopy(m['target']),transformations=deepcopy(m['transformations']),losses=[])
  losses=[];text=c['text'];datatype='wtc';authority=deepcopy(a['authority'])
  if p['mode']=='resolved-wtc':
   local=seconds=None
   if m and m['target']['kind']=='temporal' and m['outputPolicy']['action']!='preserveClaim':prior=parse_claim(m['target']['text']);local=prior['local'];seconds=str(offset(prior['anchor']))
   elif a['projection']:local=a['projection']['local'];seconds=a['projection']['offsetSeconds']
   elif a['selected'] and (a['selected']['origin']=='zoneCandidate' or a['offsetAgreement']=='matching'):local=c['local'];seconds=a['selected']['offsetSeconds']
   check(local is not None,'unresolved_export','output','target');text=self.resolved_text(local,seconds,c['zone'],p['fractionScale'])
   if c['anchor'] is not None and (offset(c['anchor'])!=integer_value(seconds) or c['anchor']=='-00:00'):losses.append('authoredOffset')
  elif p['mode']=='omit-offset':
   if c['anchor'] is not None:text=text[:text.index('&')-len(c['anchor'])]+'&'+c['zone'];losses.append('authoredOffset')
  elif p['mode']=='omit-zone':text=text.split('&')[0];datatype='datetime';losses.append('authoredZone')
  elif p['mode']=='omit-provenance':
   if authority is not None:losses.append('authorityProvenance')
   authority=None
  check(all(x in allowed for x in losses),'loss_not_authorized','output','policy');return dict(target=dict(kind='temporal',datatype=datatype,text=text,authority=authority),transformations=deepcopy(m['transformations']) if m else [],losses=losses)
 def run(self,request):
  r=admit(request,self.lim);inp=request_shape(r,self.ctx);ah=mh=rh=None;state=dict(NONE)
  if r['operation']=='resolve':
   policies=dict(self.ctx['policies']);policies.update(r.get('policies',{}));a=yield from self.resolve(r['input']['claim'],policies);state['assessment']='new';result=dict(outcome='assessment',assessment=a,work=self.counts())
  else:
   prior=yield from self.consume(inp);a=prior['a'];ah=prior['ah'];state['assessment']='new' if prior['new_assessment'] else 'reused'
   if r['operation']=='materializeGap':
    v=yield from self.gap(a,r['outputPolicy']);result=dict(outcome='value',assessment=a,**v,outputPolicy=r['outputPolicy'],losses=[],work=self.counts());state['materialization']='new'
    if v['target']['kind']=='typedNull':state['receipt']='new'
   else:
    v=self.export_value(a,prior['m'],r['outputPolicy'],r.get('permittedLosses',[]));result=dict(outcome='value',assessment=a,**v,outputPolicy=r['outputPolicy'],work=self.counts())
    if v['target']['kind']=='typedNull':state['materialization']='reused';state['receipt']='new' if prior['receipt_verified'] else 'reused';mh=prior['mh'];rh=prior['rh']
  size=logical_bytes(result);self.resource(size<=self.lim['resultBytes'] and size<=self.lim['rawOutputBytes'],'output','target');self.stop('beforePublish')
  for s in self.used:check(self.ctx['trust'].recognizes(s['producer']),'assessment_context_mismatch','trust','assessment')
  if ah is None or state['materialization']=='new' or state['receipt']=='new':check(self.ctx['trust'].recognizes(self.ctx['producer']),'assessment_context_mismatch','trust','assessment')
  if ah is None:ah=seal(_ASSESSMENTS,dict(record=deepcopy(result['assessment']),semantic=self.ctx['semantic'],producer=self.ctx['producer']))
  if state['materialization']!='none' and mh is None:mh=seal(_MATERIALS,dict(record=material_record(result),semantic=self.ctx['semantic'],producer=self.ctx['producer'],assessment_handle=ah))
  if state['receipt']!='none' and rh is None:rh=seal(_RECEIPTS,dict(record=material_record(result),semantic=self.ctx['semantic'],producer=self.ctx['producer'],assessment_handle=ah))
  return wrap(result,ah,mh,rh,state,self.trace)
 def failure(self,e):return wrap(dict(outcome='failure',reason=e.reason,stage=e.stage,location=e.location,work=self.counts()),trace=self.trace)

def driver(settings,request,text=False):
 op=Invocation(settings)
 try:
  value=read_text(request,op.lim) if text else request;generator=op.run(value);effect=next(generator)
  while True:
   try:
    response=effect[0](effect[1])
    if inspect.isawaitable(response):
     if inspect.iscoroutine(response):response.close()
     raise TypeError('Async callback in sync registration')
    observation=True,response
   except Exception:observation=False,None
   effect=generator.send(observation)
 except StopIteration as done:return done.value
 except Failure as error:return op.failure(error)

def evaluate_wtc(request,context,**options):return driver(prepared(context,options),request)
def evaluate_wtc_text(text,context,**options):return driver(prepared(context,options),text,True)
async def async_driver(settings,request,text=False):
 op=Invocation(settings)
 try:
  value=read_text(request,op.lim) if text else request;generator=op.run(value);effect=next(generator)
  while True:
   try:
    response=effect[0](effect[1])
    if inspect.isawaitable(response):response=await response
    observation=True,response
   except Exception:observation=False,None
   effect=generator.send(observation)
 except StopIteration as done:return done.value
 except Failure as error:return op.failure(error)
async def evaluate_wtc_async(request,context,**options):return await async_driver(prepared(context,options,True),request)
async def evaluate_wtc_text_async(text,context,**options):return await async_driver(prepared(context,options,True),text,True)
