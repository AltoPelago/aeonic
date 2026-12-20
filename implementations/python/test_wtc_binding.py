import asyncio
import unittest
from wtc_binding import *

ARTIFACT=(ROOT/'resources/wtc/demo-authority.json').read_bytes()
DIGEST='b59138db9ab45dab1e0d666fec85085c9a2a5b5242b363ecf9771f16d85ec017'
def authority():return create_wtc_transition_authority(artifact=ARTIFACT,expected_digest=DIGEST)
def resolve(text='2024-01-01T10:00:00&Test/Constant'):return dict(binding=BINDING,profile=PROFILE,operation='resolve',input=dict(claim=dict(datatype='wtc',text=text)))
def exporting(a):return dict(binding=BINDING,profile=PROFILE,operation='export',input=dict(assessment=a),outputPolicy=dict(mode='preserve',spelling='preserve',fractionScale='authored'))

class WtcBinding(unittest.TestCase):
 def test_native_trust_and_immutable_records(self):
  c=create_wtc_context(authority=authority());r=c.evaluate(resolve());self.assertEqual(c.evaluate(exporting(r.result['assessment'])).result['reason'],'assessment_context_mismatch');self.assertEqual(c.evaluate(exporting(r.result['assessment']),assessment_handle=r.assessment_handle).result['outcome'],'value');record=r.result;record['assessment']['claim']['text']='changed';self.assertNotEqual(r.result,record)
  with self.assertRaises(Exception):r.assessment_handle=None
 def test_compatible_contexts_and_revocation(self):
  a=authority();store=create_wtc_trust_store();c=create_wtc_context(authority=a,trust_store=store);r=c.evaluate(resolve());other=create_wtc_context(authority=a,trust_store=store);self.assertEqual(other.evaluate(exporting(r.result['assessment']),assessment_handle=r.assessment_handle).result['outcome'],'value');store.revoke(c.producer);self.assertEqual(other.evaluate(exporting(r.result['assessment']),assessment_handle=r.assessment_handle).result['reason'],'assessment_context_mismatch')
 def test_changed_coverage_requires_permission(self):
  a=authority();store=create_wtc_trust_store();c=create_wtc_context(authority=a,trust_store=store);r=c.evaluate(resolve());d=create_wtc_context(authority=a,trust_store=store,coverage={'from':'2024-01-01','untilExclusive':'2025-01-01'});self.assertEqual(d.evaluate(exporting(r.result['assessment']),assessment_handle=r.assessment_handle).result['reason'],'assessment_context_mismatch');out=d.evaluate(exporting(r.result['assessment']),assessment_handle=r.assessment_handle,allow_reassess=True);self.assertEqual(out.result['outcome'],'value');self.assertEqual(out.result['work']['authority'],'1');self.assertEqual(r.result['assessment']['authority']['coverage']['from'],'0001-01-01')
 def test_host_scalar_hooks_never_run(self):
  calls=[]
  class Hostile(str):
   def __str__(self):calls.append('str');raise AssertionError('hook')
  c=create_wtc_context()
  for x in [Hostile('x'),{'x':Hostile('x')},(None,None),1.0,object()]:self.assertEqual(c.evaluate(x).result['reason'],'invalid_request')
  self.assertEqual(calls,[])
 def test_graph_summary_uses_small_logical_budget(self):
  c=create_wtc_context()
  for depth in [12,24]:
   graph=None
   for _ in range(depth):graph=[graph,graph]
   self.assertEqual(c.evaluate(graph,resource_limits=dict(nodes=31)).result['reason'],'resource_limit')
 def test_null_reason_rules(self):
  c=create_wtc_context(authority=authority());a=c.evaluate(resolve('2024-03-31T02:30:00&Test/Shift'))
  for reason in ['none','notSet','notApplicable','tombstone',' \t\n','null','undefined','zone_gap','é']:
   request=dict(binding=BINDING,profile=PROFILE,operation='materializeGap',input=dict(assessment=a.result['assessment']),outputPolicy=dict(action='null',nullType='datetime',reason=reason));r=c.evaluate(request,assessment_handle=a.assessment_handle).result
   if reason in ['none','notSet','notApplicable','tombstone',' \t\n']:self.assertEqual(r['reason'],'invalid_policy')
   else:self.assertEqual(r['target']['reason'],reason)
 def test_wrong_authority_refuses_even_trusted_verifier(self):
  c=create_wtc_context(authority=authority());r=c.evaluate(resolve());record=r.result['assessment'];record['authority']['release']='other';calls=[];d=create_wtc_context(authority=authority(),verify_assessment=lambda r:(calls.append(r) or dict(accepted=True,evidence='')));self.assertEqual(d.evaluate(exporting(record)).result['reason'],'assessment_context_mismatch');self.assertEqual(calls,[])
 def external(self,query,execution='sync'):
  pin=dict(provider='external',release='1',sha256=DIGEST,coverage={'from':'0001-01-01','untilExclusive':'10000-01-01'});return register_wtc_authority(pin=pin,query=query,verify=lambda p:True,zones=['Test/Constant'],identity='test',execution=execution)
 def test_malformed_callback_results_fail_without_handles(self):
  def query(r):return dict(kind='mapping',status='ok',mapping=dict(cardinality='one',candidates=[dict(instant='2024-01-01T09:00:00.000Z',offsetSeconds='3600')],omittedOutOfRange='0'),omittedOffsets=[])
  r=create_wtc_context(authority=self.external(query)).evaluate(resolve());self.assertEqual(r.result['reason'],'malformed_adapter_output');self.assertIsNone(r.assessment_handle)
 def test_callback_exception_and_stop_precedence(self):
  def query(r):raise RuntimeError('secret detail')
  c=create_wtc_context(authority=self.external(query));r=c.evaluate(resolve());self.assertEqual(r.result['reason'],'callback_failure');self.assertNotIn('secret',str(r.result));self.assertEqual(c.evaluate(resolve(),cancelled=lambda phase:phase=='afterQuery').result['reason'],'cancelled')
 def test_async_binding(self):
  calls=[]
  async def query(r):calls.append(r);await asyncio.sleep(0);return dict(kind='mapping',status='ok',mapping=dict(cardinality='one',candidates=[dict(instant='2024-01-01T09:00:00Z',offsetSeconds='3600')],omittedOutOfRange='0'),omittedOffsets=[])
  c=create_wtc_context(authority=self.external(query,'async'))
  with self.assertRaises(TypeError):c.evaluate(resolve())
  self.assertEqual(calls,[]);r=asyncio.run(c.evaluate_async(resolve()));self.assertEqual(r.result['work']['authority'],'1');self.assertEqual(len(calls),1)
 def test_publication_rechecks_producer(self):
  store=create_wtc_trust_store();c=create_wtc_context(authority=authority(),trust_store=store)
  def cancel(phase):
   if phase=='beforePublish':store.revoke(c.producer)
   return False
  r=c.evaluate(resolve(),cancelled=cancel);self.assertEqual(r.result['reason'],'assessment_context_mismatch');self.assertIsNone(r.assessment_handle)
 def test_native_and_raw_number_boundaries(self):
  c=create_wtc_context(authority=authority())
  for text in ['{"a":1,"a":2}',json.dumps(dict(resolve(),bad=1)),bytes([255])]:self.assertEqual(c.evaluate_text(text).result['reason'],'invalid_request')
  self.assertEqual(c.evaluate(resolve('2024-01-01T10:00:00&Test/Constant\n')).result['reason'],'invalid_operand')
 def test_configuration_is_closed(self):
  for resource_limits in [None,dict(nodes=True),dict(nodes=-1),dict(typo=1)]:
   with self.assertRaises(TypeError):create_wtc_context(resource_limits=resource_limits)
  with self.assertRaises(TypeError):create_wtc_context(capacity=dict(depth=10000))
  with self.assertRaises(TypeError):create_wtc_context().evaluate(resolve(),resource_limits=None)
 def test_core_hour_ticks_and_reserved_local(self):
  c=create_wtc_context(authority=authority())
  for text in ['2024-01-01T09:&Test/Constant','2024-01-01T09:Z&Test/Constant']:
   r=c.evaluate(resolve(text));self.assertEqual(r.result['outcome'],'assessment');self.assertEqual(r.result['assessment']['profileStatus'],'rejected');self.assertEqual(r.trace,());self.assertEqual(r.result['assessment']['claim']['text'],text)
  for zone in ['Local','LOCAL']:self.assertEqual(c.evaluate(resolve('2024-01-01T09:00:00&'+zone)).result['reason'],'invalid_operand')
 def test_digest_and_large_integer_are_exact(self):
  with self.assertRaises(TypeError):create_wtc_transition_authority(artifact=ARTIFACT,expected_digest='0'*64)
  n=integer_value('1'+'0'*5000);self.assertEqual(n,10**5000)

if __name__=='__main__':unittest.main()


class WtcQaRegressions(unittest.TestCase):
 def test_reassessment_does_not_authorize_materialized_target(self):
  c=create_wtc_context(authority=authority());a=c.evaluate(resolve('2024-03-31T02:30:00&Test/Shift'));m=c.evaluate(dict(binding=BINDING,profile=PROFILE,operation='materializeGap',input=dict(assessment=a.result['assessment']),outputPolicy=dict(action='nextValid',fractionScale='0')),assessment_handle=a.assessment_handle)
  record=dict(record='materialization.v1',**{k:m.result[k] for k in ['assessment','target','outputPolicy','transformations','losses']});request=dict(binding=BINDING,profile=PROFILE,operation='export',input=dict(materialization=record),outputPolicy=dict(mode='resolved-wtc',spelling='canonical',fractionScale='minimal'))
  self.assertEqual(c.evaluate(request,materialization_handle=m.materialization_handle).result['outcome'],'value')
  for context in [c,create_wtc_context(authority=authority(),coverage={'from':'2024-01-01','untilExclusive':'2025-01-01'})]:
   for text in ['2024-03-31T03:00:00+02:00&Test/Shift','2030-01-01T12:00:00+02:00&Test/Shift']:
    record['target']['text']=text;out=context.evaluate(request,assessment_handle=a.assessment_handle,allow_reassess=True);self.assertEqual(out.result['reason'],'assessment_context_mismatch');self.assertIsNone(out.assessment_handle);self.assertEqual(out.result['work']['authority'],'1')
 def test_verification_evidence_guard_precedes_serialization(self):
  seed=create_wtc_context().evaluate(resolve());calls=[];c=create_wtc_context(verify_assessment=lambda r:(calls.append(1) or dict(accepted=True,evidence='')));original=json.dumps;sizes=[]
  def observing(value,*args,**kwargs):
   if type(value) is dict and value.get('kind')=='assessment' and len(value.get('evidence',''))>=1024:sizes.append(len(value['evidence']))
   return original(value,*args,**kwargs)
  json.dumps=observing
  try:
   for n in [1024,2048]:
    out=c.evaluate(exporting(seed.result['assessment']),evidence='x'*n,resource_limits=dict(verificationInputBytes=1024));self.assertEqual(out.result['reason'],'resource_limit');self.assertEqual(out.result['location'],'verificationInput');self.assertEqual(out.result['work']['verification'],'0')
  finally:json.dumps=original
  self.assertEqual(sizes,[]);self.assertEqual(calls,[]);self.assertEqual(c.evaluate(exporting(seed.result['assessment']),resource_limits=dict(verificationInputBytes=1024)).result['outcome'],'value');self.assertEqual(calls,[1])
  for value in [None,True,False,'é😀\n\u0001"\\',[],{'a':['x',None,False],'b':{'c':''}}]:
   n=logical_bytes(value);self.assertEqual(bounded_bytes(value,n,'trust','verificationInput'),n)
   with self.assertRaises(Failure):bounded_bytes(value,n-1,'trust','verificationInput')


class WtcUnavailableStatuses(unittest.TestCase):
 def test_gap_query_unavailability_is_closed_and_preserves_status(self):
  seed=create_wtc_context(authority=authority()).evaluate(resolve('2024-03-31T02:30:00&Test/Shift'))
  for phase in ['gapBounds','mapping']:
   for status in ['authority_unavailable','zone_unavailable','authority_outside_coverage','target_year_out_of_range']:
    calls=[]
    def query(r):
     calls.append(r['kind'])
     return dict(kind=r['kind'],status='ok',start='2024-03-31T02:00:00',end='2024-03-31T03:00:00') if r['kind']=='gapBounds' and phase=='mapping' else dict(kind=r['kind'],status=status)
    a=register_wtc_authority(pin=create_wtc_context(authority=authority()).authority,zones=['Test/Shift'],identity='statuses',verify=lambda p:True,query=query);c=create_wtc_context(authority=a,verify_assessment=lambda r:dict(accepted=True,evidence=''));out=c.evaluate(dict(binding=BINDING,profile=PROFILE,operation='materializeGap',input=dict(assessment=seed.result['assessment']),outputPolicy=dict(action='nextValid',fractionScale='0')))
    self.assertEqual(out.result['reason'],status);self.assertEqual(out.result['stage'],'output');self.assertTrue(matches('failure',out.result));self.assertIsNone(out.assessment_handle);self.assertEqual(out.result['work']['authority'],'2' if phase=='mapping' else '1');self.assertEqual(calls,['gapBounds','mapping'] if phase=='mapping' else ['gapBounds'])
 def test_mapping_domain_refusal_does_not_invent_candidates(self):
  a=register_wtc_authority(pin=create_wtc_context(authority=authority()).authority,zones=['Test/Constant'],identity='mapping-domain',verify=lambda p:True,query=lambda r:dict(kind=r['kind'],status='target_year_out_of_range'));out=create_wtc_context(authority=a).evaluate(resolve());a=out.result['assessment'];self.assertEqual(a['disposition'],'rejected');self.assertEqual(a['zoneMapping']['cardinality'],'unresolved');self.assertEqual(a['diagnostics'],[dict(reason='target_year_out_of_range',scope='selection')]);self.assertTrue(matches('assessment',a))
