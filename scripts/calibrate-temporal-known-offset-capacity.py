"""Probe known-offset default thresholds, relaxing only documented companion guards."""
import argparse
import hashlib
import json
from pathlib import Path
import shlex
import subprocess

PROFILE='aeonic.operations.temporal.known-offset.v1'
DEFAULTS=dict(maxRequestBytes=65536,maxRequestDepth=32,maxTemporalCharacters=1024,maxInputPieces=1024,
    maxIntermediatePieces=1024,maxOutputPieces=1024,maxWork=2048,maxFractionDigits=256,maxResultBytes=262144)

def authored(text):return dict(temporal=dict(category='knownOffsetDateTime',value=text))
def request(value):return dict(operation='convert',input=dict(value=value,policy=dict(profile=PROFILE,destinationOffset='Z')))
def points(n):
    return dict(temporal=dict(category='knownOffsetDateTimeSet',offset='Z',pieces=[dict(kind='point',at='2024-03-01T%02d:%02d:%02d'%(i//3600,i//60%60,i%60)) for i in range(n)]),
        originDateGranularity='undeclared',originClockForm='undeclared',history=dict(clamping='none-declared',approximation='none-declared'),originalOffset='undeclared')

def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--sut',required=True);p.add_argument('--report',type=Path);a=p.parse_args();cases=[]
    def run(identity,dimension,logical,expected,companions=None,raw=False):
        companions=companions or {};assert dimension not in companions
        fixture={'requestText' if raw else 'request':logical}
        envelope=dict(lane='aeonic-temporal-known-offset',case_id=identity,fixture=fixture,policy=dict(resourceLimits=companions))
        response=subprocess.run(shlex.split(a.sut),input=json.dumps(envelope,ensure_ascii=True,separators=(',',':')),text=True,capture_output=True,timeout=20)
        if response.returncode:raise AssertionError(identity+': '+response.stderr[:400])
        output=json.loads(response.stdout);r=output['result']
        actual='value' if r['outcome']=='value' else r['reason']+':'+str(r['context']['stage'])
        if actual!=expected:raise AssertionError(identity+': '+actual+' != '+expected)
        if output['ok']!=(r['outcome']=='value') or output['warnings']!=[]:raise AssertionError('Protocol mismatch')
        cases.append(dict(id=identity,dimension=dimension,expected=expected,companion_limits=companions))
        return r
    small=request(authored('2024-03-01T09:00:00Z'));encoded=json.dumps(small,separators=(',',':'))
    for n,expected in ((65536,'value'),(65537,'resource_limit:1')):run('raw-bytes-'+str(n),'maxRequestBytes',encoded+' '*(n-len(encoded)),expected,raw=True)
    for depth,expected in ((32,'unsupported_domain:5'),(33,'resource_limit:1')):
        payload=0
        for _ in range(depth-4):payload=[payload]
        run('root-depth-'+str(depth),'maxRequestDepth',request(dict(temporal=dict(category='container',payload=payload))),expected)
    prefix='2024-03-01T09:00:00Z&'
    for n,expected in ((1024,'unsupported_domain:5'),(1025,'resource_limit:4')):run('temporal-text-'+str(n),'maxTemporalCharacters',request(authored(prefix+'a'*(n-len(prefix)))),expected)
    for n,expected in ((256,'value'),(257,'resource_limit:4')):run('fraction-'+str(n),'maxFractionDigits',request(authored('2024-03-01T09:00:00.'+'1'*n+'Z')),expected)
    for n,expected in ((1024,'value'),(1025,'resource_limit:4')):run('input-pieces-'+str(n),'maxInputPieces',request(points(n)),expected)
    for n,expected in ((1024,'value'),(1025,'resource_limit:6')):run('candidates-'+str(n),'maxIntermediatePieces',request(points(n)),expected,dict(maxInputPieces=2048,maxRequestBytes=262144,maxOutputPieces=2048))
    for n,expected in ((1024,'value'),(1025,'resource_limit:7')):run('output-pieces-'+str(n),'maxOutputPieces',request(points(n)),expected,dict(maxInputPieces=2048,maxRequestBytes=262144,maxIntermediatePieces=2048))
    for n,expected in ((2048,'value'),(2049,'resource_limit:6')):
        logical=dict(operation='compare',input=dict(left=points(1024),right=points(n-1024),context=dict(profile=PROFILE)))
        run('work-'+str(n),'maxWork',logical,expected,dict(maxInputPieces=4096,maxRequestBytes=524288))
    base=run('result-sizing-control','maxResultBytes',request(authored('2024-03-01T09:00:00.1Z')),'value')
    size=len(json.dumps(base,separators=(',',':')).encode());zeros=262144-size
    for extra,expected in ((0,'value'),(1,'resource_limit:7')):
        logical=request(authored('2024-03-01T09:00:00.'+'0'*(zeros+extra)+'1Z'))
        value=run('result-bytes-'+str(262144+extra),'maxResultBytes',logical,expected,dict(maxRequestBytes=1048576,maxTemporalCharacters=1048576,maxFractionDigits=1048576))
        if not extra:assert len(json.dumps(value,separators=(',',':')).encode())==262144
    record=dict(status='passed',stable_conformance_claim=False,profile=PROFILE,defaults=DEFAULTS,checks=len(cases),covered_dimensions=sorted({c['dimension'] for c in cases}),cases=cases,
        calibrator_sha256=hashlib.sha256(Path(__file__).read_bytes()).hexdigest())
    if a.report:a.report.parent.mkdir(parents=True,exist_ok=True);a.report.write_text(json.dumps(record,indent=2)+'\n')
    print(json.dumps(dict(status=record['status'],checks=record['checks'],covered_dimensions=record['covered_dimensions'])))

if __name__=='__main__':main()
