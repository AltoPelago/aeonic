"""Exact known-offset coordinates with textual fractions; Python 3.9+."""
import calendar
from datetime import date
from decimal import Decimal, InvalidOperation
import json
import re
import sys
from types import MappingProxyType
from aeonic import OperationFailure, RawNumber, closed, identifier, scalar, stop, text_depth
from arithmetic import required, spelling, integer
from rational_json import strict_json

TEMPORAL_KNOWN_OFFSET_ARITHMETIC_PROFILE = 'aeonic.operations.temporal.known-offset-arithmetic.v1'
TEMPORAL_KNOWN_OFFSET_ARITHMETIC_LIMITS = MappingProxyType(dict(maxRequestBytes=65536,maxRequestDepth=32,
    maxTemporalCharacters=1024,maxInputPieces=1024,maxIntermediatePieces=1024,maxOutputPieces=1024,
    maxWork=2048,maxFractionDigits=256,maxNumericCharacters=4096,maxCoefficientDigits=1024,
    maxExponentMagnitude=1000000,maxWorkspaceDigits=4096,maxResultBytes=262144))
OPERATIONS = dict(arithmetic=('shiftClock','difference'))
TAGS = frozenset(('knownOffsetDateTime','knownOffsetDateTimeSet','civilClock','civilClockSet','civilDateTime','civilDateTimeSet','civilDate','civilDateSet','finiteNumber','exactNumber','exactRational',
    'string','boolean','symbol','positiveInfinity','negativeInfinity','nan','explicitNull','explicitAbsence','toggle',
    'hex','radix','encoding','separator','sansaAddress','referenceForm','temporal','container'))
GRAINS, CLOCKS = ('day','month','year'), ('hour','minute','second')
NONE, CLAMPED, APPROX = 'none-declared','clamping-declared','approximation-declared'
LAST, B = date.max.toordinal(), date.max.toordinal()*86400
_MISSING = object()
COORD = re.compile(r'([0-9]{4}-[0-9]{2}-[0-9]{2})T([0-9]{2}):([0-9]{2}):([0-9]{2})(?:\.([0-9]+))?')

def configured(supplied, capabilities):
    supplied = {} if supplied is _MISSING else supplied
    if not isinstance(supplied, dict):
        raise TypeError("resourceLimits must be an object")
    limits = dict(TEMPORAL_KNOWN_OFFSET_ARITHMETIC_LIMITS)
    for key, value in supplied.items():
        if key not in limits:
            raise TypeError("Unknown resource limit")
        if isinstance(value, RawNumber):
            try:
                exact = Decimal(0) if re.fullmatch(r"-?0(?:\.0+)?(?:[eE][+-]?[0-9]+)?", value.spelling) else Decimal(value.spelling)
                if not 0 <= exact <= 9007199254740991 or exact != exact.to_integral_value():
                    raise TypeError("Invalid resource limit")
                value = int(exact)
            except InvalidOperation as error:
                raise TypeError("Invalid resource limit") from error
        if type(value) is not int or not 0 <= value <= 9007199254740991:
            raise TypeError("Invalid resource limit")
        limits[key] = value
    if (not isinstance(capabilities, (tuple, list)) or not capabilities
            or any(not isinstance(k, str) or k not in OPERATIONS for k in capabilities)
            or len(set(capabilities)) != len(capabilities)):
        raise TypeError("Invalid trusted capabilities")
    return limits, {op for key in capabilities for op in OPERATIONS[key]}


def C(whole,fraction=''):return whole,fraction

def fields(text,limits,path):
    if not isinstance(text,str):stop('invalid_operand',4,path)
    if len(text)>limits['maxTemporalCharacters']:stop('resource_limit',4,path)
    m=COORD.fullmatch(text)
    if m is None:stop('invalid_operand',4,path)
    ds,hh,mm,ss,f=m.groups();f=f or ''
    if len(f)>limits['maxFractionDigits']:stop('resource_limit',4,path)
    if f.endswith('0'):stop('invalid_operand',4,path)
    try:
        day=date(int(ds[:4]),int(ds[5:7]),int(ds[8:10]))
        if int(hh)>23 or int(mm)>59 or int(ss)>59:raise ValueError('clock')
    except ValueError:stop('invalid_operand',4,path)
    return C((day.toordinal()-1)*86400+int(hh)*3600+int(mm)*60+int(ss),f)

def offset(text,reason='invalid_operand',stage=4,path=None,known=False):
    if not isinstance(text,str) or re.fullmatch(r'Z|[+-](?:[01][0-9]|2[0-3]):[0-5][0-9]',text) is None or known and text=='-00:00':stop(reason,stage,path)
    return 0 if text=='Z' else (-1 if text[0]=='-' else 1)*(int(text[1:3])*3600+int(text[4:])*60)

def nominal(text,limits,path):
    if not isinstance(text,str):stop('invalid_operand',4,path)
    if len(text)>limits['maxTemporalCharacters']:stop('resource_limit',4,path)
    parts=text.split('&')
    if len(parts)>2 or len(parts)==2 and re.fullmatch(r'[A-Za-z0-9/_+.\-]+',parts[1]) is None:stop('invalid_operand',4,path)
    body=parts[0];frame=None
    suffix=re.search(r'(Z|[+-][0-9]{2}:[0-9]{2})\Z',body)
    if suffix:
        frame=suffix.group();offset(frame,'invalid_operand',4,path);body=body[:suffix.start()]
    dated=re.fullmatch(r'([0-9]{4}-(?:[0-9]{2}(?:-[0-9]{2})?)?)T([0-9]{2})(?::(?:([0-9]{2})(?::([0-9]{2})(?:\.([0-9]+))?)?)?)?',body)
    bare=None if dated else re.fullmatch(r'([0-9]{2}):(?:([0-9]{2})(?::([0-9]{2})(?:\.([0-9]+))?)?)?',body)
    if dated is None and (bare is None or len(parts)>1):stop('invalid_operand',4,path)
    ds,hh,mm,ss,f=dated.groups() if dated else (None,*bare.groups());f=f or ''
    if len(f)>limits['maxFractionDigits']:stop('resource_limit',4,path)
    if int(hh)>23 or int(mm or '0')>59 or int(ss or '0')>60:stop('invalid_operand',4,path)
    start,count,grain=1,1,'undeclared'
    if ds is not None:
        grain='year' if len(ds)==5 else 'month' if len(ds)==7 else 'day'
        try:day=date(int(ds[:4]),int(ds[5:7]) if grain!='year' else 1,int(ds[8:10]) if grain=='day' else 1)
        except ValueError:stop('invalid_operand',4,path)
        start=day.toordinal();count=(366 if calendar.isleap(day.year) else 365) if grain=='year' else calendar.monthrange(day.year,day.month)[1] if grain=='month' else 1
    return dict(start=start,count=count,grain=grain,clock='second' if ss is not None else 'minute' if mm is not None else 'hour',
        whole=int(hh)*3600+int(mm or '0')*60+int(ss or '0'),fraction=f.rstrip('0'),frame=frame,
        deferred=ds is None or frame in (None,'-00:00') or ss=='60' or len(parts)>1)

def expand(f):
    width=3600 if f['clock']=='hour' else 60 if f['clock']=='minute' else 0
    out=[]
    for i in range(f['count']):
        lo=C((f['start']-1+i)*86400+f['whole'],f['fraction'])
        out.append((lo,C(lo[0]+width) if width else lo,True,not width))
    return out

def history(value,path):
    if not isinstance(value,dict):stop('invalid_operand',4,path)
    required(value,['clamping','approximation'],path,'invalid_operand',4)
    closed(value,['clamping','approximation'],path,'invalid_operand',4)
    if value['clamping'] not in (NONE,CLAMPED):stop('invalid_operand',4,path+'/clamping')
    if value['approximation'] not in (NONE,APPROX):stop('invalid_operand',4,path+'/approximation')
    return dict(value)


def operand(v,limits,path,budget):
    if not isinstance(v,dict):stop('invalid_operand',4,path)
    required(v,['temporal'],path,'invalid_operand',4);td=v['temporal'];at=path+'/temporal'
    if not isinstance(td,dict):stop('invalid_operand',4,at)
    if not isinstance(td.get('category'),str) or td['category'] not in TAGS:stop('invalid_operand',4,at+'/category')
    if td['category']=='knownOffsetDateTimeSet':required(v,['originDateGranularity','originClockForm','history','originalOffset'],path,'invalid_operand',4)
    closed(v,['temporal','originDateGranularity','originClockForm','history']+(['originalOffset'] if td['category']=='knownOffsetDateTimeSet' else [])+['clockModel','timescale'],path,'invalid_operand',4)
    h=history(v['history'],path+'/history') if 'history' in v else dict(clamping=NONE,approximation=NONE)
    for key,allowed in [('originDateGranularity',GRAINS+('undeclared',)),('originClockForm',CLOCKS+('undeclared',))]:
        if key in v and v[key] not in allowed:stop('invalid_operand',4,path+'/'+key)
    if td['category']=='knownOffsetDateTimeSet' and v['originalOffset']!='undeclared':offset(v['originalOffset'],'invalid_operand',4,path+'/originalOffset',True)
    for key in ('clockModel','timescale'):
        if key in v and not identifier(v[key]):stop('invalid_operand',4,path+'/'+key)
    deferred='clockModel' in v or 'timescale' in v
    if td['category'] not in ('knownOffsetDateTime','knownOffsetDateTimeSet'):return dict(deferred=True)
    f=None;frame=None;spans=[]
    if td['category']=='knownOffsetDateTime':
        required(td,['value'],at,'invalid_operand',4);closed(td,['category','value'],at,'invalid_operand',4)
        f=nominal(td['value'],limits,at+'/value');frame=f['frame'];deferred=deferred or f['deferred']
        if not deferred:
            if f['count']>budget[0]:stop('resource_limit',4,at)
            budget[0]-=f['count'];spans=expand(f)
    else:
        required(td,['offset','pieces'],at,'invalid_operand',4);closed(td,['category','offset','pieces'],at,'invalid_operand',4)
        offset(td['offset'],'invalid_operand',4,at+'/offset');frame=td['offset'];deferred=deferred or frame=='-00:00'
        raw=td['pieces']
        if not isinstance(raw,list) or not raw:stop('invalid_operand',4,at+'/pieces')
        if len(raw)>budget[0]:stop('resource_limit',4,at+'/pieces')
        budget[0]-=len(raw);spans=[]
        for i,p in enumerate(raw):
            where=at+'/pieces/'+str(i)
            if not isinstance(p,dict):stop('invalid_operand',4,where)
            required(p,['kind'],where,'invalid_operand',4)
            if p['kind'] not in ('point','interval'):stop('invalid_operand',4,where+'/kind')
            keys=['at'] if p['kind']=='point' else ['start','end','includeStart','includeEnd']
            required(p,keys,where,'invalid_operand',4);closed(p,['kind']+keys,where,'invalid_operand',4)
            lp=where+('/at' if p['kind']=='point' else '/start');lo=fields(p['at'] if p['kind']=='point' else p['start'],limits,lp)
            if p['kind']=='point':q=(lo,lo,True,True)
            else:
                boundary=isinstance(p['end'],dict)
                if boundary:
                    required(p['end'],['boundary'],where+'/end','invalid_operand',4);closed(p['end'],['boundary'],where+'/end','invalid_operand',4)
                    if p['end']['boundary']!='endOfDomain':stop('invalid_operand',4,where+'/end/boundary')
                    hi=C(B)
                else:hi=fields(p['end'],limits,where+'/end')
                for key in ['includeStart','includeEnd']:
                    if type(p[key]) is not bool:stop('invalid_operand',4,where+'/'+key)
                if boundary and p['includeEnd']:stop('invalid_operand',4,where+'/includeEnd')
                if lo>=hi:stop('invalid_operand',4,where+'/end')
                q=(lo,hi,p['includeStart'],p['includeEnd'])
            if spans and (spans[-1][1]>q[0] or spans[-1][1]==q[0] and (spans[-1][3] or q[2])):stop('invalid_operand',4,lp)
            spans.append(q)
    return dict(pieces=spans,deferred=deferred,frame=frame,originalOffset=frame if td['category']=='knownOffsetDateTime' else v['originalOffset'],history=h,origin=dict(dateGranularity=v.get('originDateGranularity',f['grain'] if f else 'undeclared'),clockForm=v.get('originClockForm',f['clock'] if f else 'undeclared')))



def bounded_exponent(text,limits,path):
    magnitude=text.lstrip('+-').lstrip('0') or '0';cap=str(limits['maxExponentMagnitude'])
    if (len(magnitude),magnitude)>(len(cap),cap):stop('resource_limit',4,path)
    return -int(magnitude) if text.startswith('-') else int(magnitude)


def amount(v,limits,path):
    if not isinstance(v,dict):stop('invalid_operand',4,path)
    required(v,['number'],path,'invalid_operand',4);td=v['number'];at=path+'/number'
    if not isinstance(td,dict):stop('invalid_operand',4,at)
    if not isinstance(td.get('category'),str) or td['category'] not in TAGS:stop('invalid_operand',4,at+'/category')
    if td['category']=='exactNumber':required(v,['history'],path,'invalid_operand',4)
    closed(v,['number','history'],path,'invalid_operand',4);h=v.get('history',NONE)
    if h not in (NONE,APPROX):stop('invalid_operand',4,path+'/history')
    if td['category'] not in ('finiteNumber','exactNumber'):return dict(deferred=True)
    if td['category']=='finiteNumber':
        required(td,['value'],at,'invalid_operand',4);closed(td,['category','value'],at,'invalid_operand',4);text=td['value']
        if not isinstance(text,str):stop('invalid_operand',4,at+'/value')
        if len(text)>limits['maxNumericCharacters']:stop('resource_limit',4,at+'/value')
        m=re.fullmatch(r'([+-]?)((?:0|[1-9][0-9]*)(?:\.[0-9]+)?|\.[0-9]+)(?:[eE]([+-]?[0-9]+))?',text,re.ASCII)
        if m is None:stop('invalid_operand',4,at+'/value')
        sign,mantissa,exp=m.groups();e=bounded_exponent(exp or '0',limits,at+'/value');c=mantissa.replace('.','').lstrip('0') or '0'
        if c=='0':e=0
        else:
            f=len(mantissa.split('.')[1]) if '.' in mantissa else 0;trim=c.rstrip('0');e+=len(c)-len(trim)-f;c=('-' if sign=='-' else '')+trim
        if len(c.lstrip('-'))>limits['maxCoefficientDigits'] or abs(e)>limits['maxExponentMagnitude']:stop('resource_limit',4,at+'/value')
    else:
        required(td,['coefficient','exponent'],at,'invalid_operand',4);closed(td,['category','coefficient','exponent'],at,'invalid_operand',4)
        for key in ['coefficient','exponent']:
            if not isinstance(td[key],str):stop('invalid_operand',4,at+'/'+key)
        c,x=td['coefficient'],td['exponent']
        if len(c)+len(x)>limits['maxNumericCharacters']:stop('resource_limit',4,at)
        if re.fullmatch(r'0|-?[1-9](?:[0-9]*[1-9])?',c,re.ASCII) is None:stop('invalid_operand',4,at+'/coefficient')
        if re.fullmatch(r'0|-?[1-9][0-9]*',x,re.ASCII) is None or c=='0' and x!='0':stop('invalid_operand',4,at+'/exponent')
        if len(c.lstrip('-'))>limits['maxCoefficientDigits']:stop('resource_limit',4,at+'/coefficient')
        e=bounded_exponent(x,limits,at+'/exponent')
    return dict(c=c,e=e,history=h)


def selection(data,op,limits):
    extras=[]
    for key in ['context','policy']:
        at='/input/'+key
        if key not in data:
            if key=='policy' and extras:stop('invalid_policy',3,at)
            continue
        if not isinstance(data[key],dict):stop('invalid_policy',3,at)
        if key=='policy':required(data[key],extras,at,'invalid_policy',3)
        closed(data[key],['profile']+(extras if key=='policy' else []),at,'invalid_policy',3)
    for key in ['context','policy']:
        if 'profile' in data.get(key,{}) and not identifier(data[key]['profile']):stop('invalid_policy',3,'/input/'+key+'/profile')
    p=data.get('policy',{})
    owner='policy' if 'profile' in p else 'context' if 'profile' in data.get('context',{}) else None
    if owner is None:stop('invalid_policy',3,'/input/policy/profile')
    if data[owner]['profile']!=TEMPORAL_KNOWN_OFFSET_ARITHMETIC_PROFILE:stop('unsupported_profile',3,'/input/'+owner+'/profile')
    return dict(profile=TEMPORAL_KNOWN_OFFSET_ARITHMETIC_PROFILE,**{k:p[k] for k in extras})


def guard(n,cap):
    if n>cap:stop('resource_limit',6,None)

def check_domain(spans):
    if spans[0][0]<C(0) or spans[-1][1]>C(B) or spans[-1][1]==C(B) and spans[-1][3]:stop('unrepresentable_result',6,None)

class PlannedText:
    def __init__(self,length,render):self.length,self.render=length,render

def coordinate_plan(x):
    whole,f=x
    def render():
        d=date.fromordinal(whole//86400+1);t=whole%86400
        return '%04d-%02d-%02dT%02d:%02d:%02d'%(d.year,d.month,d.day,t//3600,t//60%60,t%60)+('.'+f if f else '')
    return PlannedText(19+(len(f)+1 if f else 0),render)

def descriptor(spans):
    return dict(category='knownOffsetDateTimeSet',pieces=[dict(kind='point',at=coordinate_plan(a)) if a==b else dict(kind='interval',start=coordinate_plan(a),end=dict(boundary='endOfDomain') if b==C(B) else coordinate_plan(b),includeStart=il,includeEnd=ih) for a,b,il,ih in spans])

def finish(value,limits):
    stack=[value];size=0
    while stack:
        v=stack.pop()
        if isinstance(v,PlannedText):size+=v.length+2
        elif isinstance(v,str):size+=len(v)+2
        elif type(v) is bool:size+=4 if v else 5
        elif isinstance(v,list):size+=2+max(0,len(v)-1);stack.extend(v)
        else:
            size+=2+max(0,len(v)-1)
            for k,child in v.items():size+=len(k)+3;stack.append(child)
        if size>limits['maxResultBytes']:stop('resource_limit',7,None)
    def render(v):
        if isinstance(v,PlannedText):return v.render()
        if isinstance(v,list):return [render(x) for x in v]
        if isinstance(v,dict):return {k:render(x) for k,x in v.items()}
        return v
    return render(value)


def aligned(x,q):return x[0]*10**q+integer(x[1] or '0')*10**(q-len(x[1]))

def magnitude_exceeds_domain(a):
    c=a['c'].lstrip('-');whole=len(c)+a['e'];bound=str(B)
    if whole!=len(bound):return whole>len(bound)
    for i in range(max(len(c),len(bound))):
        x=c[i] if i<len(c) else '0';y=bound[i] if i<len(bound) else '0'
        if x!=y:return x>y
    return True

def shift_image(source,a,limits):
    if a['c']=='0':return source
    f=max(len(x[1]) for p in source for x in p[:2]);q=max(f,-a['e']);A=len(a['c'].lstrip('-'))+a['e']+q
    guard(max(12+q,A)+1,limits['maxWorkspaceDigits']);guard(q,limits['maxFractionDigits'])
    if magnitude_exceeds_domain(a):stop('unrepresentable_result',6,None)
    scale=10**q;delta=integer(a['c'])*10**(a['e']+q)
    def move(x):
        s,f=divmod(aligned(x,q)+delta,scale)
        return C(s,spelling(f).zfill(q).rstrip('0'))
    return [(move(lo),move(hi),il,ih) for lo,hi,il,ih in source]

def difference_number(a,b,limits):
    q=max(len(a['pieces'][0][0][1]),len(b['pieces'][0][0][1]))
    guard(13+q,limits['maxWorkspaceDigits']);guard(q,limits['maxFractionDigits'])
    n=aligned(a['pieces'][0][0],q)-aligned(b['pieces'][0][0],q)-(offset(a['frame'])-offset(b['frame']))*10**q
    if n:
        raw=spelling(n);c=raw.rstrip('0');e=-q+len(raw)-len(c)
    else:c,e='0',0
    if len(c.lstrip('-'))>limits['maxCoefficientDigits']:stop('resource_limit',7,None)
    if abs(e)>limits['maxExponentMagnitude']:stop('resource_limit',7,None)
    return dict(category='exactNumber',coefficient=c,exponent=str(e))

def evaluate(request,limits,available):
    if not isinstance(request,dict):stop('invalid_operand',2,None)
    required(request,['operation','input'],'','invalid_operand',2);closed(request,['operation','input'],'','invalid_operand',2)
    if not isinstance(request['input'],dict):stop('invalid_operand',2,'/input')
    op=request['operation'];data=request['input'];vocabulary=['value','amount','left','right','context','policy']
    closed(data,vocabulary,'/input','invalid_operand',2)
    if not identifier(op):stop('invalid_operand',2,'/operation')
    if op not in available:stop('unsupported_operation',2,'/operation')
    binary=op=='difference';keys=['left','right'] if binary else ['value','amount']
    required(data,keys,'/input','invalid_operand',2)
    for key in vocabulary:
        if key not in keys+['context','policy'] and key in data:stop('invalid_operand',2,'/input/'+key)
    policy=selection(data,op,limits);budget=[limits['maxInputPieces']]
    values=[amount(data[k],limits,'/input/amount') if k=='amount' else operand(data[k],limits,'/input/'+k,budget) for k in keys]
    for key,value in zip(keys,values):
        if value.get('deferred'):stop('unsupported_domain',5,'/input/'+key+('/number/category' if key=='amount' else '/temporal/category'))
    a,b=values;meta=dict(evaluation='exact-for-policy',clamping='not-applied',effectivePolicy=policy)
    guard(len(a['pieces'])+(len(b['pieces']) if binary else 0),limits['maxWork'])
    approximation=APPROX if APPROX in (a['history']['approximation'],b['history']['approximation'] if binary else b['history']) else NONE
    if binary:
        for key,value in zip(keys,values):
            if len(value['pieces'])!=1 or value['pieces'][0][0]!=value['pieces'][0][1]:stop('incompatible_operand',6,'/input/'+key+'/temporal')
        value=dict(number=difference_number(a,b,limits),history=approximation)
        meta.update(operandHistory=dict(left=a['history'],right=b['history']),operandOrigin=dict(left=a['origin'],right=b['origin']),operandOffset=dict(left=a['frame'],right=b['frame']),operandOriginalOffset=dict(left=a['originalOffset'],right=b['originalOffset']))
    else:
        guard(len(a['pieces']),limits['maxIntermediatePieces'])
        spans=shift_image(a['pieces'],b,limits);check_domain(spans)
        if len(spans)>limits['maxOutputPieces']:stop('resource_limit',7,None)
        td=descriptor(spans);td['offset']=a['frame']
        value=dict(temporal=td,originDateGranularity=a['origin']['dateGranularity'],originClockForm=a['origin']['clockForm'],history=dict(a['history'],approximation=approximation),originalOffset=a['originalOffset'])
    return finish(dict(outcome='value',value=value,metadata=meta),limits)

def native_quote(text):
    if type(text) is not str:raise TypeError('Structured ingress requires ordinary text')
    if not scalar(text):stop('invalid_operand',1,None)
    return json.dumps(text,ensure_ascii=False,allow_nan=False)

def structured_text(value, limits):
    # Lazy frames avoid making an expanded graph/fanout copy before byte guards.
    active, pieces = set(), []
    pending = [("value", value, 1)]
    count = 0
    def append(text):
        nonlocal count
        count += len(text.encode("utf-8"))
        if count > limits["maxRequestBytes"]:
            stop("resource_limit", 1, None)
        pieces.append(text)
    while pending:
        kind, item, depth = pending.pop()
        if kind == "frame":
            container, entries, first = item
            try:
                key, child = next(entries)
            except StopIteration:
                append("}" if type(container) is dict else "]")
                active.remove(id(container))
                continue
            if not first:
                append(",")
            if type(container) is dict:
                if type(key) is not str:
                    raise TypeError("JSON object keys must be ordinary text")
                if len(key) > limits["maxRequestBytes"]:
                    stop("resource_limit", 1, None)
                append(native_quote(key)); append(":")
            pending.extend([("frame", (container, entries, False), depth), ("value", child, depth+1)])
        elif type(item) is dict or type(item) is list:
            if depth > limits["maxRequestDepth"]:
                stop("resource_limit", 1, None)
            if id(item) in active:
                stop("invalid_operand", 2, None)
            append("{" if type(item) is dict else "[")
            active.add(id(item))
            entries = iter(item.items()) if type(item) is dict else enumerate(item)
            pending.append(("frame", (item, entries, True), depth))
        else:
            if type(item) is str:
                if len(item) > limits["maxRequestBytes"]:
                    stop("resource_limit", 1, None)
                text = native_quote(item)
            elif type(item) is RawNumber:
                state = vars(item)
                # Inspect the sole entry without a lookup: unvalidated keys can
                # run caller-defined equality even in an exact built-in dict.
                if type(state) is not dict or len(state) != 1:raise TypeError('Invalid logical numeric token')
                key, token = next(iter(state.items()))
                if type(key) is not str or key != 'spelling':raise TypeError('Invalid logical numeric token')
                if type(token) is not str:raise TypeError('Invalid logical numeric token')
                if len(token) > limits["maxRequestBytes"]:
                    stop("resource_limit", 1, None)
                if re.fullmatch(r'-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?',token) is None:raise TypeError('Invalid logical numeric token')
                text = token
            elif type(item) is int:
                if item.bit_length() > 4*limits["maxRequestBytes"]:
                    stop("resource_limit", 1, None)
                text = spelling(item)
            elif item is None or type(item) is bool or type(item) is float:
                text = json.dumps(item, ensure_ascii=True, allow_nan=False)
            else:
                raise TypeError("Structured ingress requires JSON values")
            append(text)
    return "".join(pieces)


def evaluate_known_offset_arithmetic_text(text, resource_limits=_MISSING, capabilities=("arithmetic",)):
    limits, available = configured(resource_limits, capabilities)
    if type(text) is not str:
        raise TypeError("requestText must be ordinary text")
    try:
        if not scalar(text):
            stop("invalid_operand", 1, None)
        if len(text) > limits["maxRequestBytes"] or len(text.encode("utf-8")) > limits["maxRequestBytes"] or text_depth(text, limits["maxRequestDepth"]):
            stop("resource_limit", 1, None)
        try:
            request = strict_json(text)
        except ValueError:
            stop("invalid_operand", 2, None)
        return evaluate(request, limits, available)
    except OperationFailure as error:
        return error.result


def evaluate_known_offset_arithmetic(request, resource_limits=_MISSING, capabilities=("arithmetic",)):
    limits, _ = configured(resource_limits, capabilities)
    try:
        return evaluate_known_offset_arithmetic_text(structured_text(request, limits), resource_limits, capabilities)
    except OperationFailure as error:
        return error.result


evaluate_known_offset_arithmetic_structured_json = evaluate_known_offset_arithmetic

def main():
    args = sys.argv[1:]
    choice = args[1] if len(args) == 2 and args[0] == "--capability-set" else "all" if not args else None
    if choice not in ("all", "arithmetic"):
        raise ValueError("Use --capability-set all|arithmetic")
    capabilities = ("arithmetic",) if choice == "all" else (choice,)
    envelope = strict_json(sys.stdin.buffer.read().decode("utf-8"))
    if (not isinstance(envelope, dict) or not {"lane", "case_id", "fixture", "policy"} <= set(envelope)
            or envelope["lane"] != "aeonic-temporal-known-offset-arithmetic" or not identifier(envelope["case_id"])):
        raise ValueError("Malformed CTS envelope")
    fixture, policy = envelope["fixture"], envelope["policy"]
    if not isinstance(fixture, dict) or set(fixture) not in ({"request"}, {"requestText"}):
        raise ValueError("Invalid fixture binding")
    if not isinstance(policy, dict) or not set(policy) <= {"resourceLimits"}:
        raise ValueError("Invalid harness policy")
    supplied = policy.get("resourceLimits", _MISSING)
    configured(supplied, capabilities)
    result = (evaluate_known_offset_arithmetic(fixture["request"], supplied, capabilities) if "request" in fixture
              else evaluate_known_offset_arithmetic_text(fixture["requestText"], supplied, capabilities))
    ok = result["outcome"] == "value"
    print(json.dumps(dict(ok=ok, errors=[] if ok else [dict(code=result["reason"], path=None, span=None, phase=None)], warnings=[], result=result), ensure_ascii=True))

if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        print("CTS harness failure: "+str(error), file=sys.stderr)
        sys.exit(1)
