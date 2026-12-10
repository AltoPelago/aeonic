"""Probe materialization guard thresholds without deriving expectations from provider answers."""
import argparse
import copy
from datetime import date,timedelta
import hashlib
import itertools
import json
from pathlib import Path
import shlex
import subprocess

PROFILE='aeonic.operations.temporal.known-offset-materialization.v1'
DEFAULTS=dict(maxRequestBytes=65536,maxRequestDepth=32,maxTemporalCharacters=1024,maxInputPieces=1024,maxIntermediatePieces=1024,maxOutputPieces=1024,maxWork=2048,maxFractionDigits=256,maxOutputCharacters=1024,maxResultBytes=262144)
def compact(x):return json.dumps(x,separators=(',',':'),ensure_ascii=False)
def authored(t):return dict(temporal=dict(category='knownOffsetDateTime',value=t))
def request(v=None,grain='day',clock='second'):
    return dict(operation='materialize',input=dict(value=v if v is not None else authored('2024-03-01T09:30:00Z'),policy=dict(profile=PROFILE,dateGranularity=grain,clockForm=clock)))
def bundle(pieces,frame='Z'):
    return dict(temporal=dict(category='knownOffsetDateTimeSet',offset=frame,pieces=pieces),originDateGranularity='undeclared',originClockForm='undeclared',history=dict(clamping='none-declared',approximation='none-declared'),originalOffset='undeclared')
def points(n):return bundle([dict(kind='point',at='2024-01-01T%02d:%02d:%02d'%(i//3600,i//60%60,i%60)) for i in range(n)])
def result_model(fraction,frame,origindate,originclock,clamping,approximation):
    # Independent month/second expected envelope, used solely to size this guard probe.
    time='09:30:00.'+fraction
    value=bundle([dict(kind='point',at='2024-03-%02dT%s'%(d,time)) for d in range(1,32)],frame)
    value.update(originDateGranularity=origindate,originClockForm=originclock,history=dict(clamping=clamping,approximation=approximation),originalOffset=frame)
    return dict(outcome='value',value=value,literal='2024-03T'+time+frame,metadata=dict(evaluation='exact-for-policy',clamping='not-applied',effectivePolicy=dict(profile=PROFILE,dateGranularity='month',clockForm='second')))

class JsonNumber:
    """Preserve response number tokens without host float rounding or expansion."""
    def __init__(self,text):self.text=text
    def __repr__(self):return 'JsonNumber('+self.text+')'

def stage_equals(value,expected):
    if type(value) is not JsonNumber or value.text.startswith('-'):return False
    mantissa,separator,exponent=value.text.lower().partition('e')
    whole,dot,fraction=mantissa.partition('.')
    digits=(whole+fraction).lstrip('0');coefficient=digits.rstrip('0')
    if coefficient!=str(expected):return False
    required=len(fraction)-(len(digits)-len(coefficient))
    exponent=exponent if separator else '0';negative=exponent.startswith('-')
    exponent=exponent.lstrip('+-').lstrip('0') or '0'
    if negative and exponent!='0':exponent='-'+exponent
    return exponent==str(required)

def main():
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--sut',required=True);parser.add_argument('--report',type=Path);args=parser.parse_args();cases=[]
    def run(identity,dimension,logical,expected,companions=None,raw=False,kind='default-threshold',expected_path=None):
        limits=companions or {}
        if kind=='default-threshold':assert dimension not in limits
        env=dict(lane='aeonic-temporal-known-offset-materialization',case_id=identity,fixture={'requestText' if raw else 'request':logical},policy=dict(resourceLimits=limits))
        process=subprocess.run(shlex.split(args.sut),input=compact(env),text=True,capture_output=True,timeout=30)
        if process.returncode:raise AssertionError(identity+': '+process.stderr[:400])
        output=json.loads(process.stdout,parse_int=JsonNumber,parse_float=JsonNumber);result=output['result'];is_value=result['outcome']=='value'
        assert is_value==(expected=='value'),(identity,result,expected)
        assert type(output['ok']) is bool and output['ok']==is_value and output['warnings']==[]
        assert output['errors']==([] if is_value else [dict(code=result['reason'],path=None,span=None,phase=None)])
        if not is_value:
            reason,stage=expected.rsplit(':',1)
            assert result['outcome']=='diagnostic' and result['reason']==reason
            assert set(result['context'])=={'stage','path'}
            assert stage_equals(result['context']['stage'],int(stage)) and result['context']['path']==expected_path
            assert set(result)-{'message'}=={'outcome','reason','context'}
            if 'message' in result:
                assert isinstance(result['message'],str) and all(not 0xD800<=ord(c)<=0xDFFF for c in result['message'])
        cases.append(dict(id=identity,dimension=dimension,kind=kind,expected=expected,companion_limits=limits,request_sha256=hashlib.sha256((logical if raw else compact(logical)).encode()).hexdigest()))
        return result
    raw=compact(request())
    for n,expected in [(65536,'value'),(65537,'resource_limit:1')]:run('request-bytes-'+str(n),'maxRequestBytes',raw+' '*(n-len(raw)),expected,raw=True)
    for depth,expected in [(32,'unsupported_domain:5'),(33,'resource_limit:1')]:
        v=0
        for _ in range(depth-4):v=[v]
        run('depth-'+str(depth),'maxRequestDepth',request(dict(temporal=dict(category='container',payload=v))),expected,expected_path='/input/value/temporal/category' if depth==32 else None)
    prefix='2024-03-01T09:30Z&'
    for n,expected in [(1024,'unsupported_domain:5'),(1025,'resource_limit:4')]:run('temporal-text-'+str(n),'maxTemporalCharacters',request(authored(prefix+'a'*(n-len(prefix)))),expected,expected_path='/input/value/temporal/category' if n==1024 else '/input/value/temporal/value')
    for n,expected in [(1024,'unrepresentable_result:7'),(1025,'resource_limit:4')]:run('input-pieces-'+str(n),'maxInputPieces',request(points(n)),expected,expected_path='/input/value/temporal/pieces' if n==1025 else None)
    for n,expected in [(1682,'unrepresentable_result:7'),(1683,'resource_limit:6')]:run('work-'+str(n+366),'maxWork',request(points(n),'year'),expected,dict(maxRequestBytes=262144,maxInputPieces=2048))
    for n,expected in [(256,'value'),(257,'resource_limit:4')]:run('fraction-'+str(n),'maxFractionDigits',request(authored('2024-03-01T09:30:00.'+'1'*n+'Z')),expected,expected_path='/input/value/temporal/value' if n==257 else None)
    for size,expected in [(1024,'value'),(1025,'resource_limit:7')]:
        n=size-26;v=bundle([dict(kind='point',at='2024-03-01T09:30:00.'+'1'*n)],'+00:00')
        run('literal-characters-'+str(size),'maxOutputCharacters',request(v),expected,dict(maxFractionDigits=2048))
    for target,expected in [(262144,'value'),(262145,'resource_limit:7')]:
        found=None
        options=itertools.product(['Z','+00:00','+01:00'],['year','month','day','undeclared'],['hour','minute','second','undeclared'],['none-declared','clamping-declared'],['none-declared','approximation-declared'])
        for frame,od,oc,ch,ah in options:
            base=len(compact(result_model('1',frame,od,oc,ch,ah)).encode())
            if (target-base)%32==0:
                n=1+(target-base)//32;found=(frame,od,oc,ch,ah,n);break
        assert found is not None
        frame,od,oc,ch,ah,n=found
        expected_envelope=result_model('1'*n,frame,od,oc,ch,ah);assert len(compact(expected_envelope).encode())==target
        v=authored('2024-03T09:30:00.'+'1'*n+frame);v.update(originDateGranularity=od,originClockForm=oc,history=dict(clamping=ch,approximation=ah))
        actual=run('result-bytes-'+str(target),'maxResultBytes',request(v,'month'),expected,dict(maxFractionDigits=16384,maxTemporalCharacters=16384,maxOutputCharacters=16384))
        if expected=='value':assert actual==expected_envelope
    # Complete forms have at most 366 canonical pieces in this profile. These
    # two default thresholds cannot be reached by a representable result.
    year=request(authored('2024-T09:30Z'),'year','minute')
    for dimension in ['maxIntermediatePieces','maxOutputPieces']:
        run(dimension+'-default-structural-maximum',dimension,year,'value',kind='structural-maximum-control')
        run(dimension+'-selected-366',dimension,year,'value',{dimension:366},kind='selected-threshold')
        run(dimension+'-selected-365',dimension,year,'resource_limit:'+('6' if dimension=='maxIntermediatePieces' else '7'),{dimension:365},kind='selected-threshold')
    record=dict(status='passed',stable_conformance_claim=False,profile=PROFILE,defaults=DEFAULTS,checks=len(cases),covered_dimensions=sorted({c['dimension'] for c in cases}),default_threshold_dimensions=sorted({c['dimension'] for c in cases if c['kind']=='default-threshold'}),nonbinding_default_dimensions=['maxIntermediatePieces','maxOutputPieces'],structural_maximum_form_pieces=366,cases=cases,calibrator_sha256=hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),limits=['Independent per-dimension guard probes; companion limits are recorded. No combined-capacity, native heap, transport, process, disk or chain-budget guarantee.','Intermediate/output default 1024 cannot be reached by an exactly materializable form (maximum 366). Selected 365/366 guards are tested separately.'])
    if args.report:args.report.parent.mkdir(parents=True,exist_ok=True);args.report.write_text(json.dumps(record,indent=2)+'\n')
    print(compact(dict(status='passed',checks=len(cases),covered_dimensions=record['covered_dimensions'])))
if __name__=='__main__':main()
