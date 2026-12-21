"""Loopback playground programs using real prior Python handles, without fixture trust."""
from pathlib import Path
import sys
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'implementations/python'))
from wtc_binding import *
from wtc_elapsed import create_elapsed_context, create_elapsed_materialization_context
from aeonic import text_depth
from wtc_civil_day import shift_civil_day_text

def run_wtc_playground_program(text):
 if type(text) is not str or len(text)>262144 or len(text.encode('utf-8'))>262144:raise ValueError('Playground program exceeds its byte allowance')
 if text_depth(text,8):raise ValueError('Playground program exceeds its depth allowance')
 program=strict_json(text)
 if type(program) is not dict or set(program)!={'steps'} or type(program['steps']) is not list or not 1<=len(program['steps'])<=8:raise ValueError('Use one through eight operation steps')
 context=authority=elapsed=materializer=None;actual=[];steps=[]
 store=create_wtc_trust_store()
 def setup():
  nonlocal authority
  authority=create_wtc_transition_authority(artifact=(ROOT/'resources/wtc/demo-authority.json').read_bytes(),expected_digest='b59138db9ab45dab1e0d666fec85085c9a2a5b5242b363ecf9771f16d85ec017')
  return create_wtc_context(authority=authority)
 for step in program['steps']:
  if type(step) is not dict or set(step)-{'requestText','source','civilDay','elapsed','materializeElapsed'} or type(step.get('requestText')) is not str:raise ValueError('Invalid playground operation')
  options={};source=step.get('source')
  if 'civilDay' in step:
   if 'elapsed' in step or 'materializeElapsed' in step or step['civilDay'] is not True or source is not None:
    raise ValueError('Invalid shift step')
   actual.append(None)
   steps.append(dict(result=shift_civil_day_text(step['requestText']),state=None,trace=[]))
   continue
  if context is None:context=setup()
  if 'materializeElapsed' in step:
   if step['materializeElapsed'] is not True or 'elapsed' in step:raise ValueError('Invalid materialization step')
   if materializer is None:
    mapping=dict(profile='aeon.utc-tai.v1',version='1',authority='demo:synthetic',release='1',epoch='1970-01-01T00:00:00 TAI',sha256='51531c0dffb541c6980109a418fc0203c52daf38d010464e0eca5d3d6ce6bf6d')
    materializer=create_elapsed_materialization_context(trust_store=store,allow=[dict(timezoneAuthority=context.authority,mappingAuthority=mapping)])
   if source is not None:
    if type(source) is not int or not 0<=source<len(actual) or not getattr(actual[source],'handle',None):raise ValueError('Choose an elapsed instant')
    options['handles']=dict(instant=actual[source].handle)
   out=materializer.evaluate(step['requestText'],text=True,**options)
   actual.append(out)
   steps.append(dict(result=out.result,state=None,trace=[]))
   continue
  if 'elapsed' in step:
   if step['elapsed'] is not True:raise ValueError('Invalid elapsed step')
   if elapsed is None:
    elapsed=create_elapsed_context(trust_store=store,authority=authority,mapping=(ROOT/'resources/wtc/demo-elapsed.json').read_bytes(),pin=dict(authority='demo:synthetic',release='1',sha256='51531c0dffb541c6980109a418fc0203c52daf38d010464e0eca5d3d6ce6bf6d'))
   if source is not None:
    if type(source) is not int or not 0<=source<len(actual) or not getattr(actual[source],'handle',None):raise ValueError('Choose a previous shift result')
    options['handles']=dict(source=actual[source].handle,left=actual[source].handle)
   out=elapsed.evaluate(step['requestText'],text=True,**options)
   actual.append(out)
   steps.append(dict(result=out.result,state=None,trace=[]))
   continue
  if source is not None:
   if type(source) is not int or not 0<=source<len(actual) or not hasattr(actual[source],'state'):raise ValueError('Select an earlier returned state')
   previous=actual[source];options=dict(assessment_handle=previous.assessment_handle,materialization_handle=previous.materialization_handle,receipt=previous.receipt)
  out=context.evaluate_text(step['requestText'],**options);actual.append(out);steps.append(dict(result=out.result,state=out.state,trace=list(out.trace)))
 return dict(outcome='wtc-program',authority=context.authority if context else None,authorityKind='synthetic' if context else None,steps=steps)

if __name__=='__main__':
 try:
  raw=sys.stdin.buffer.read(2097153)
  if len(raw)>2097152:raise ValueError('Playground transport too large')
  envelope=strict_json(raw.decode('utf-8'));result=run_wtc_playground_program(envelope['fixture']['requestText']);print(json.dumps(dict(result=result),ensure_ascii=False,separators=(',',':')))
 except Exception as error:print(str(error),file=sys.stderr);sys.exit(1)
