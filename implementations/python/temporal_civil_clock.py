"""Independent exact standalone civil-clock sets using rational civil coordinates; Python 3.9+."""
from decimal import Decimal, InvalidOperation
from fractions import Fraction
import json
import re
import sys
from types import MappingProxyType

from aeonic import OperationFailure, RawNumber, closed, identifier, pointer, scalar, stop, text_depth
from arithmetic import integer, required, spelling
from rational_arithmetic import structured_text
from rational_json import strict_json

TEMPORAL_CIVIL_CLOCK_PROFILE = 'aeonic.operations.temporal.civil-clock.v1'
TEMPORAL_CIVIL_CLOCK_LIMITS = MappingProxyType(dict(maxRequestBytes=65536, maxRequestDepth=32,
    maxTemporalCharacters=1024, maxInputPieces=512, maxIntermediatePieces=4096, maxOutputPieces=512,
    maxWork=16384, maxFractionDigits=256, maxRelativeDayDigits=256, maxCountCharacters=32, maxNumericCharacters=4096,
    maxCoefficientDigits=1024, maxExponentMagnitude=1000000, maxWorkspaceDigits=4096,
    maxOutputCharacters=1024, maxResultBytes=131072))
OPERATIONS = dict(relations=('equal','compare','relate'), arithmetic=('shiftClock','step','materialize'))
TAGS = frozenset(('civilClock','civilClockSet','civilDateTime','civilDateTimeSet','civilDate','civilDateSet','finiteNumber','exactNumber','exactRational',
    'string','boolean','symbol','positiveInfinity','negativeInfinity','nan','explicitNull','explicitAbsence','toggle',
    'hex','radix','encoding','separator','sansaAddress','referenceForm','temporal','container'))
CLOCKS = ('hour','minute','second')
NONE, APPROX = 'none-declared','approximation-declared'
WIDTH = dict(hour=3600, minute=60, second=1)
_MISSING = object()
AUTH = re.compile(r'([0-9]{2}):(?:([0-9]{2})(?::([0-9]{2})(?:\.([0-9]+))?)?)?')
COORD = re.compile(r'([0-9]{2}):([0-9]{2}):([0-9]{2})(?:\.([0-9]+))?')

def configured(supplied, capabilities):
    supplied = {} if supplied is _MISSING else supplied
    if not isinstance(supplied, dict):
        raise TypeError("resourceLimits must be an object")
    limits = dict(TEMPORAL_CIVIL_CLOCK_LIMITS)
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


def form(text, limits, path, authored=False):
    if not isinstance(text,str):stop('invalid_operand',4,path)
    if len(text)>limits['maxTemporalCharacters']:stop('resource_limit',4,path)
    m=(AUTH if authored else COORD).fullmatch(text)
    if m is None:stop('invalid_operand',4,path)
    hh,mm,ss,f=m.groups();f=f or ''
    if len(f)>limits['maxFractionDigits']:stop('resource_limit',4,path)
    if not authored and f.endswith('0'):stop('invalid_operand',4,path)
    if int(hh)>23 or int(mm or '0')>59 or int(ss or '0')>59:stop('invalid_operand',4,path)
    return dict(whole=int(hh)*3600+int(mm or '0')*60+int(ss or '0'),fraction=f.rstrip('0'),clock='second' if ss is not None else 'minute' if mm is not None else 'hour')


def clock_coordinate(f):
    return Fraction(f['whole'])+(Fraction(integer(f['fraction']),10**len(f['fraction'])) if f['fraction'] else 0)


def coordinate(v,limits,path):
    if not isinstance(v,dict):stop('invalid_operand',4,path)
    required(v,['day','time'],path,'invalid_operand',4);closed(v,['day','time'],path,'invalid_operand',4)
    day=v['day']
    if not isinstance(day,str):stop('invalid_operand',4,path+'/day')
    if len(day[1:] if day.startswith('-') else day)>limits['maxRelativeDayDigits']:stop('resource_limit',4,path+'/day')
    if re.fullmatch(r'0|-?[1-9][0-9]*',day) is None:stop('invalid_operand',4,path+'/day')
    f=form(v['time'],limits,path+'/time')
    return integer(day)*86400+clock_coordinate(f)


def operand(v,limits,path):
    if not isinstance(v,dict):stop('invalid_operand',4,path)
    required(v,['temporal'],path,'invalid_operand',4);td=v['temporal'];at=path+'/temporal'
    if not isinstance(td,dict):stop('invalid_operand',4,at)
    if not isinstance(td.get('category'),str) or td['category'] not in TAGS:stop('invalid_operand',4,at+'/category')
    if td['category']=='civilClockSet':required(v,['originClockForm','history'],path,'invalid_operand',4)
    closed(v,['temporal','originClockForm','history'],path,'invalid_operand',4)
    h=v.get('history',NONE)
    if h not in (NONE,APPROX):stop('invalid_operand',4,path+'/history')
    if 'originClockForm' in v and v['originClockForm'] not in CLOCKS+('undeclared',):stop('invalid_operand',4,path+'/originClockForm')
    if td['category'] not in ('civilClock','civilClockSet'):return dict(deferred=True)
    f=None
    if td['category']=='civilClock':
        required(td,['value'],at,'invalid_operand',4);closed(td,['category','value'],at,'invalid_operand',4)
        f=form(td['value'],limits,at+'/value',True)
        if limits['maxRelativeDayDigits']<1 or limits['maxInputPieces']<1:stop('resource_limit',4,at)
        lo=clock_coordinate(f);width=0 if f['clock']=='second' else WIDTH[f['clock']];spans=[(lo,lo+width,True,not width)]
    else:
        required(td,['pieces'],at,'invalid_operand',4);closed(td,['category','pieces'],at,'invalid_operand',4);raw=td['pieces']
        if not isinstance(raw,list) or not raw:stop('invalid_operand',4,at+'/pieces')
        if len(raw)>limits['maxInputPieces']:stop('resource_limit',4,at+'/pieces')
        spans=[]
        for i,p in enumerate(raw):
            where=at+'/pieces/'+str(i)
            if not isinstance(p,dict):stop('invalid_operand',4,where)
            required(p,['kind'],where,'invalid_operand',4)
            if p['kind'] not in ('point','interval'):stop('invalid_operand',4,where+'/kind')
            keys=['at'] if p['kind']=='point' else ['start','end','includeStart','includeEnd']
            required(p,keys,where,'invalid_operand',4);closed(p,['kind']+keys,where,'invalid_operand',4)
            lp=where+('/at' if p['kind']=='point' else '/start');lo=coordinate(p['at'] if p['kind']=='point' else p['start'],limits,lp)
            if p['kind']=='point':q=(lo,lo,True,True)
            else:
                hi=coordinate(p['end'],limits,where+'/end')
                for key in ['includeStart','includeEnd']:
                    if type(p[key]) is not bool:stop('invalid_operand',4,where+'/'+key)
                if lo>=hi:stop('invalid_operand',4,where+'/end')
                q=(lo,hi,p['includeStart'],p['includeEnd'])
            if spans and (spans[-1][1]>q[0] or spans[-1][1]==q[0] and (spans[-1][3] or q[2])):stop('invalid_operand',4,lp)
            spans.append(q)
    return dict(pieces=spans,history=h,origin=v.get('originClockForm',f['clock'] if f else 'undeclared'))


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
        e=bounded_exponent(x,limits,at+'/exponent')
        if len(c.lstrip('-'))>limits['maxCoefficientDigits']:stop('resource_limit',4,at+'/coefficient')
    return dict(c=c,e=e,history=h)


def selection(data,op,limits):
    extras=['clockForm','count'] if op=='step' else ['clockForm'] if op=='materialize' else []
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
    if op in ('step','materialize'):
        for key,allowed in [('clockForm',CLOCKS)]:
            if p[key] not in allowed:stop('invalid_policy',3,'/input/policy/'+key)
    if op=='step':
        if not isinstance(p['count'],str):stop('invalid_policy',3,'/input/policy/count')
        if len(p['count'])>limits['maxCountCharacters']:stop('resource_limit',3,'/input/policy/count')
        if re.fullmatch(r'0|-?[1-9][0-9]*',p['count'],re.ASCII) is None:stop('invalid_policy',3,'/input/policy/count')
    owner='policy' if 'profile' in p else 'context' if 'profile' in data.get('context',{}) else None
    if owner is None:stop('invalid_policy',3,'/input/policy/profile')
    if data[owner]['profile']!=TEMPORAL_CIVIL_CLOCK_PROFILE:stop('unsupported_profile',3,'/input/'+owner+'/profile')
    return dict(profile=TEMPORAL_CIVIL_CLOCK_PROFILE,**{k:p[k] for k in extras})


def guard(n,cap):
    if n>cap:stop('resource_limit',6,None)


def empty(p):return p[0]>p[1] or p[0]==p[1] and not(p[2] and p[3])


def intersection(a,b):
    lo=max(a[0],b[0]);hi=min(a[1],b[1])
    return lo,hi,(a[2] if lo==a[0] else True) and (b[2] if lo==b[0] else True),(a[3] if hi==a[1] else True) and (b[3] if hi==b[1] else True)


def subset(a,b):
    j=0
    for lo,hi,il,ih in a:
        while j<len(b) and (b[j][1]<lo or b[j][1]==lo and (lo<hi or not b[j][3])):j+=1
        if j==len(b):return False
        x,y,ix,iy=b[j]
        if x>lo or y<hi or x==lo and il and not ix or y==hi and ih and not iy:return False
    return True


def label(a,b,op):
    equal=a==b
    if op=='equal':return 'equal' if equal else 'notEqual'
    def before(x,y):return x[-1][1]<y[0][0] or x[-1][1]==y[0][0] and not(x[-1][3] and y[0][2])
    if op=='compare':return 'equal' if equal else 'before' if before(a,b) else 'after' if before(b,a) else 'indeterminate'
    if equal:return 'equal'
    if subset(a,b):return 'containedBy'
    if subset(b,a):return 'contains'
    i=j=0
    while i<len(a) and j<len(b):
        if not empty(intersection(a[i],b[j])):return 'overlaps'
        x,y=a[i][1],b[j][1]
        if x<=y:i+=1
        if x>=y:j+=1
    return 'disjoint'


def factors(denominator):
    twos=(denominator & -denominator).bit_length()-1;denominator>>=twos;fives=0
    while denominator%5==0:denominator//=5;fives+=1
    if denominator!=1:raise RuntimeError('Nonfinite internal coordinate')
    return twos,fives


def precision(x):return max(factors(x.denominator))


def dimensions(spans):
    return max(len(spelling(abs(x//86400))) for part in spans for x in part[:2]),max(precision(x) for part in spans for x in part[:2])


def clock_image(spans,amount,limits):
    D,p=dimensions(spans);c,e=amount['c'],amount['e']
    if c!='0':
        q=max(p,max(0,-e));A=len(c.lstrip('-'))+e+q
        guard(max(D+5+q,A)+1,limits['maxWorkspaceDigits']);guard(q,limits['maxFractionDigits'])
    guard(len(spans),limits['maxWork']);guard(len(spans),limits['maxIntermediatePieces'])
    if c=='0':return spans
    value=integer(c);delta=Fraction(value*10**e) if e>=0 else Fraction(value,10**(-e))
    return [(lo+delta,hi+delta,il,ih) for lo,hi,il,ih in spans]


def reference(spans,clock):
    x=spans[0][0]
    if clock=='second':return (x,x,True,True)
    u=WIDTH[clock];lo=(x//u)*u
    return (Fraction(lo),Fraction(lo+u),True,False)


def stepped(source,spans,p,limits):
    if p['count']=='0':return [source]
    D,q=dimensions(spans);u=WIDTH[p['clockForm']]
    guard(max(D+5+q,len(p['count'].lstrip('-'))+len(str(u))+q)+1,limits['maxWorkspaceDigits'])
    delta=integer(p['count'])*u;lo,hi,il,ih=source
    return [(lo+delta,hi+delta,il,ih)]


class PlannedText:
    def __init__(self,length,render):self.length,self.render=length,render


def coordinate_plan(x,limits):
    day=x//86400;day_text=spelling(day)
    if len(day_text.lstrip('-'))>limits['maxRelativeDayDigits']:stop('resource_limit',7,None)
    whole=x.numerator//x.denominator;t=whole-day*86400;q=precision(x)
    def render():
        text='%02d:%02d:%02d'%(t//3600,t//60%60,t%60);frac=x-whole
        if frac:
            a,b=factors(frac.denominator);text+='.'+spelling(frac.numerator*2**(q-a)*5**(q-b)).zfill(q)
        return text
    return dict(day=day_text,time=PlannedText(8+(q+1 if q else 0),render))


def descriptor(spans,limits):
    return dict(category='civilClockSet',pieces=[dict(kind='point',at=coordinate_plan(a,limits)) if a==b else dict(kind='interval',start=coordinate_plan(a,limits),end=coordinate_plan(b,limits),includeStart=il,includeEnd=ih) for a,b,il,ih in spans])


def material_plan(source,clock,limits):
    t=coordinate_plan(source[0],limits)['time'];length=3 if clock=='hour' else 5 if clock=='minute' else t.length
    return PlannedText(length,lambda:t.render()[:2]+':' if clock=='hour' else t.render()[:5] if clock=='minute' else t.render())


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


def evaluate(request,limits,available):
    if not isinstance(request,dict):stop('invalid_operand',2,None)
    required(request,['operation','input'],'','invalid_operand',2)
    if not identifier(request['operation']):stop('invalid_operand',2,'/operation')
    if not isinstance(request['input'],dict):stop('invalid_operand',2,'/input')
    closed(request,['operation','input'],'','invalid_operand',2);op=request['operation'];data=request['input']
    closed(data,['left','right','value','amount','context','policy'],'/input','invalid_operand',2)
    if op not in available:stop('unsupported_operation',2,'/operation')
    binary=op in OPERATIONS['relations'];keys=['left','right'] if binary else ['value','amount'] if op=='shiftClock' else ['value']
    required(data,keys,'/input','invalid_operand',2);closed(data,keys+['context','policy'],'/input','invalid_operand',2)
    p=selection(data,op,limits);values=[amount(data[k],limits,'/input/amount') if k=='amount' else operand(data[k],limits,'/input/'+k) for k in keys]
    for k,v in zip(keys,values):
        if v.get('deferred'):stop('unsupported_domain',5,'/input/'+k+('/number/category' if k=='amount' else '/temporal/category'))
    a=values[0];b=values[1] if len(values)>1 else None
    if binary:
        guard(len(a['pieces'])+len(b['pieces']),limits['maxWork']);td=dict(category='symbol',value=label(a['pieces'],b['pieces'],op))
    else:
        if op=='shiftClock':spans=clock_image(a['pieces'],b,limits)
        else:
            guard(len(a['pieces'])+1,limits['maxWork']);guard(1,limits['maxIntermediatePieces'])
            source=reference(a['pieces'],p['clockForm']);matches=a['pieces']==[source]
            if not matches or op=='materialize' and source[0]//86400!=0:stop('incompatible_operand' if op=='step' else 'unrepresentable_result',6 if op=='step' else 7,'/input/value/temporal' if op=='step' else None)
            if op=='step':
                guard(len(a['pieces'])+2,limits['maxWork']);guard(2,limits['maxIntermediatePieces']);spans=stepped(source,a['pieces'],p,limits)
            else:spans=[source]
        td=descriptor(spans,limits)
        if len(spans)>limits['maxOutputPieces']:stop('resource_limit',7,None)
        if op=='materialize':
            text=material_plan(spans[0],p['clockForm'],limits)
            if text.length>limits['maxOutputCharacters']:stop('resource_limit',7,None)
            td=dict(category='civilClock',value=text)
    meta=dict(evaluation='exact-for-policy',effectivePolicy=p)
    if binary:
        value=td;meta['operandHistory']=dict(left=a['history'],right=b['history']);meta['operandOrigin']=dict(left=a['origin'],right=b['origin'])
    else:value=dict(temporal=td,originClockForm=a['origin'],history=APPROX if op=='shiftClock' and b['history']==APPROX else a['history'])
    return finish(dict(outcome='value',value=value,metadata=meta),limits)


def evaluate_civil_clock_text(text, resource_limits=_MISSING, capabilities=("relations", "arithmetic")):
    limits, available = configured(resource_limits, capabilities)
    if not isinstance(text, str):
        raise TypeError("requestText must be text")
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


def evaluate_civil_clock(request, resource_limits=_MISSING, capabilities=("relations", "arithmetic")):
    limits, _ = configured(resource_limits, capabilities)
    try:
        return evaluate_civil_clock_text(structured_text(request, limits), resource_limits, capabilities)
    except OperationFailure as error:
        return error.result


evaluate_civil_clock_structured_json = evaluate_civil_clock


def main():
    args = sys.argv[1:]
    choice = args[1] if len(args) == 2 and args[0] == "--capability-set" else "all" if not args else None
    if choice not in ("all", "relations", "arithmetic"):
        raise ValueError("Use --capability-set all|relations|arithmetic")
    capabilities = ("relations", "arithmetic") if choice == "all" else (choice,)
    envelope = strict_json(sys.stdin.buffer.read().decode("utf-8"))
    if (not isinstance(envelope, dict) or not {"lane", "case_id", "fixture", "policy"} <= set(envelope)
            or envelope["lane"] != "aeonic-temporal-civil-clock" or not identifier(envelope["case_id"])):
        raise ValueError("Malformed CTS envelope")
    fixture, policy = envelope["fixture"], envelope["policy"]
    if not isinstance(fixture, dict) or set(fixture) not in ({"request"}, {"requestText"}):
        raise ValueError("Invalid fixture binding")
    if not isinstance(policy, dict) or not set(policy) <= {"resourceLimits"}:
        raise ValueError("Invalid harness policy")
    supplied = policy.get("resourceLimits", _MISSING)
    configured(supplied, capabilities)
    result = (evaluate_civil_clock(fixture["request"], supplied, capabilities) if "request" in fixture
              else evaluate_civil_clock_text(fixture["requestText"], supplied, capabilities))
    ok = result["outcome"] == "value"
    print(json.dumps(dict(ok=ok, errors=[] if ok else [dict(code=result["reason"], path=None, span=None, phase=None)], warnings=[], result=result), ensure_ascii=True))


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        print("CTS harness failure: "+str(error), file=sys.stderr)
        sys.exit(1)
