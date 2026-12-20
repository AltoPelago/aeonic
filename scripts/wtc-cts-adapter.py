"""CTS native programs over the public Python WTC binding, never expected replies."""
from pathlib import Path
import sys
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'implementations/python'))
from wtc_binding import *

def run_wtc_program(envelope):
 if not valid(json.loads((ROOT/'resources/wtc/cts-binding.schema.json').read_text()),envelope):raise TypeError('Malformed WTC transport envelope')
 if envelope.get('lane')!='aeonic-temporal-wtc' or type(envelope.get('fixture',{}).get('steps')) is not list:raise TypeError('Invalid WTC harness envelope')
 authority=create_wtc_transition_authority(artifact=(ROOT/'resources/wtc/demo-authority.json').read_bytes(),expected_digest='b59138db9ab45dab1e0d666fec85085c9a2a5b5242b363ecf9771f16d85ec017');trust_store=create_wtc_trust_store();earlier=[];observations=[];context_options=dict(authority=authority,trust_store=trust_store)
 for step in envelope['fixture']['steps']:
  try:
   structured='request' in step;request=deepcopy(step['request']) if structured else step['requestText'];current=request if structured else None;opts={}
   if 'resourceLimits' in envelope['policy']:opts['resource_limits']=envelope['policy']['resourceLimits']
   if 'allowReassess' in step:opts['allow_reassess']=step['allowReassess']
   cfg=dict(context_options,capabilities=envelope['policy'].get('capabilities',['resolution','materialization','export']))
   if step.get('cache'):cfg['cache']=True
   if step.get('assessmentSourceAvailable') is False:cfg['assessment_source_available']=False
   context_state=step.get('contextState')
   if context_state=='authority':cfg['authority']=None
   if context_state=='coverage':cfg['coverage']={'from':'2025-01-01','untilExclusive':'2026-01-01'}
   if context_state=='changedPin':cfg['coverage']={'from':'2024-01-01','untilExclusive':'2025-01-01'}
   trust=step.get('trust')
   def verifier(record):
    if trust=='verifyThrows':raise RuntimeError('Fixture callback exception')
    if trust=='verifyMalformed':return dict(wrong=True)
    return dict(accepted=trust!='verifyRefuses',evidence='')
   if trust in ('verifyBoth','verifyAssessment','verifyRefuses','verifyMalformed','verifyThrows'):cfg['verify_assessment']=verifier
   if trust=='verifyBoth':cfg['verify_receipt']=verifier
   context=create_wtc_context(**cfg)
   if step.get('cache') and current:context.evaluate(current)
   if current and trust in ('recognized','missingReceipt'):
    a=current.get('input',{}).get('assessment') or current.get('input',{}).get('materialization',{}).get('assessment')
    if a:
     seed=create_wtc_context(**context_options,verify_assessment=lambda record:dict(accepted=True,evidence=''))
     imported=seed.evaluate(dict(binding=BINDING,profile=PROFILE,operation='export',input=dict(assessment=a),outputPolicy=dict(mode='preserve',spelling='preserve',fractionScale='authored')));opts['assessment_handle']=imported.assessment_handle
     if current['input'].get('materialization') and imported.assessment_handle:
      m=current['input']['materialization'];made=seed.evaluate(dict(binding=BINDING,profile=PROFILE,operation='materializeGap',input=dict(assessment=a),outputPolicy=m['outputPolicy']),assessment_handle=imported.assessment_handle)
      if made.result['outcome']=='value' and made.result['target']==m['target']:
       opts['materialization_handle']=made.materialization_handle
       if trust!='missingReceipt':opts['receipt']=made.receipt
   for key,index in step.get('use',{}).items():
    previous=earlier[int(index)]
    if previous is None:raise TypeError('Unavailable native continuation')
    if key=='assessmentFrom':current['input']['assessment']=previous.result['assessment'];opts['assessment_handle']=previous.assessment_handle
    if key=='materializationFrom':current['input']=dict(materialization=material_record(previous.result));opts['assessment_handle']=previous.assessment_handle;opts['materialization_handle']=previous.materialization_handle
    if key=='receiptFrom':opts['receipt']=previous.receipt
   controls=step.get('controls')
   if controls:opts.update(cancelled=lambda phase:phase==controls.get('cancelAt'),now=lambda phase:10 if phase==controls.get('deadlineAt') else 0,deadline=10)
   native=current;recipe=step.get('nativeRecipe')
   if recipe in ('accessor','scalarSubclass'):
    class Hostile(str):
     def __str__(self):raise AssertionError('Host hook invoked')
    native=Hostile('unsupported')
   if recipe=='sparseArray':native=(None,None)
   if recipe=='cycle':native={};native['self']=native
   if recipe=='crossRealmLosses':native['permittedLosses']=[]
   if recipe and recipe.startswith('sharedDAG'):
    native=None
    for _ in range(int(recipe[9:])):native=[native,native]
   out=context.evaluate(native,**opts) if structured else context.evaluate_text(request,**opts);earlier.append(out);observations.append(dict(result=out.result,native=out.state,trace=list(out.trace)))
  except TypeError:earlier.append(None);observations.append(dict(hostError='configuration',native=dict(NONE),trace=[]))
 errors=[dict(code='host_configuration_error' if 'hostError' in o else o['result']['reason'],path=None,span=None,phase=None) for o in observations if 'hostError' in o or o['result']['outcome']=='failure'];return dict(ok=not errors,warnings=[],errors=errors,result=observations)

if __name__=='__main__':
 try:
  raw=sys.stdin.buffer.read(2097153)
  if len(raw)>2097152:raise ValueError('Harness input too large')
  print(json.dumps(run_wtc_program(strict_json(raw.decode('utf-8'))),ensure_ascii=False,separators=(',',':')))
 except Exception as error:print('WTC harness failure: '+str(error),file=sys.stderr);sys.exit(1)
