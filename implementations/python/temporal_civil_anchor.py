"""Exact single-day civil anchoring; Python 3.9+, no host timezone or epoch.

Relative days/fractions remain text until admitted calendar conversion.
"""
from decimal import Decimal, InvalidOperation
from datetime import date
import calendar
import json
import re
import sys
from types import MappingProxyType

from aeonic import OperationFailure, RawNumber, closed, identifier, scalar, stop, text_depth
from arithmetic import required
from rational_arithmetic import structured_text
from rational_json import strict_json

TEMPORAL_CIVIL_ANCHOR_PROFILE = 'aeonic.operations.temporal.civil-anchor.v1'
TEMPORAL_CIVIL_ANCHOR_LIMITS = MappingProxyType(dict(maxRequestBytes=65536, maxRequestDepth=32,
    maxTemporalCharacters=1024, maxInputRanges=128, maxInputPieces=512, maxRelativeDayDigits=256,
    maxFractionDigits=256, maxWork=16384, maxIntermediatePieces=4096, maxOutputPieces=512, maxResultBytes=131072))
OPERATIONS = dict(anchoring=('anchor',))
TAGS = frozenset(('civilClock','civilClockSet','civilDateTime','civilDateTimeSet','civilDate','civilDateSet','finiteNumber','exactNumber','exactRational',
    'string','boolean','symbol','positiveInfinity','negativeInfinity','nan','explicitNull','explicitAbsence','toggle',
    'hex','radix','encoding','separator','sansaAddress','referenceForm','temporal','container'))
CLOCKS = ('hour','minute','second')
NONE, APPROX = 'none-declared','approximation-declared'
WIDTH = dict(hour=3600, minute=60, second=0)
GRAINS = ("day", "month", "year")
MARKED = "clamping-declared"
LAST = date.max.toordinal()
_MISSING = object()
AUTH = re.compile(r'([0-9]{2}):(?:([0-9]{2})(?::([0-9]{2})(?:\.([0-9]+))?)?)?')
COORD = re.compile(r'([0-9]{2}):([0-9]{2}):([0-9]{2})(?:\.([0-9]+))?')

def configured(supplied, capabilities):
    supplied = {} if supplied is _MISSING else supplied
    if not isinstance(supplied, dict):
        raise TypeError("resourceLimits must be an object")
    limits = dict(TEMPORAL_CIVIL_ANCHOR_LIMITS)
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


def month_length(y, m):
    return calendar.monthrange(y, m)[1]


def year_start(y):
    # y=10000 is useful for the final inclusive period endpoint.
    n = y - 1
    return 365*n + n//4 - n//100 + n//400 + 1


def literal(text, path, limits, full=False):
    if not isinstance(text,str): stop("invalid_operand",4,path)
    if len(text)>limits["maxTemporalCharacters"]: stop("resource_limit",4,path)
    pattern = r"[0-9]{4}-[0-9]{2}-[0-9]{2}" if full else r"(?:[0-9]{4}-|[0-9]{4}-[0-9]{2}|[0-9]{4}-[0-9]{2}-[0-9]{2})"
    if not isinstance(text, str) or not re.fullmatch(pattern, text):
        stop("invalid_operand", 4, path)
    grain = "year" if len(text) == 5 else "month" if len(text) == 7 else "day"
    try:
        y, m, d = int(text[:4]), int(text[5:7]) if len(text) > 5 else 1, int(text[8:]) if len(text) > 7 else 1
        start = date(y, m, d).toordinal()
    except ValueError:
        stop("invalid_operand", 4, path)
    end = year_start(y+1)-1 if grain == "year" else date(y, m, month_length(y, m)).toordinal() if grain == "month" else start
    return [(start, end)], grain


def date_operand(value, limits, path):
    if not isinstance(value, dict):
        stop("invalid_operand", 4, path)
    required(value, ["temporal"], path, "invalid_operand", 4)
    t, at = value["temporal"], path+"/temporal"
    if not isinstance(t, dict):
        stop("invalid_operand", 4, at)
    category = t.get("category")
    if not isinstance(category, str) or category not in TAGS:
        stop("invalid_operand", 4, at+"/category")
    if category == "civilDateSet":
        required(value, ["originGranularity", "history"], path, "invalid_operand", 4)
    closed(value, ["temporal", "originGranularity", "history"], path, "invalid_operand", 4)
    history = value.get("history", NONE)
    if history not in (NONE, MARKED):
        stop("invalid_operand", 4, path+"/history")
    if "originGranularity" in value and value["originGranularity"] not in (*GRAINS, "undeclared"):
        stop("invalid_operand", 4, path+"/originGranularity")
    if category not in ("civilDate", "civilDateSet"):
        return dict(deferred=True)
    if category == "civilDate":
        required(t, ["value"], at, "invalid_operand", 4)
        closed(t, ["category", "value"], at, "invalid_operand", 4)
        if limits["maxInputRanges"] < 1:
            stop("resource_limit", 4, at)
        ranges, grain = literal(t["value"], at+"/value", limits)
        return dict(ranges=ranges, origin=value.get("originGranularity", grain), history=history)
    required(t, ["ranges"], at, "invalid_operand", 4)
    closed(t, ["category", "ranges"], at, "invalid_operand", 4)
    if not isinstance(t["ranges"], list) or not t["ranges"]:
        stop("invalid_operand", 4, at+"/ranges")
    if len(t["ranges"]) > limits["maxInputRanges"]:
        stop("resource_limit", 4, at+"/ranges")
    ranges = []
    for i, r in enumerate(t["ranges"]):
        p = at+"/ranges/"+str(i)
        if not isinstance(r, dict):
            stop("invalid_operand", 4, p)
        required(r, ["start", "end"], p, "invalid_operand", 4)
        closed(r, ["start", "end"], p, "invalid_operand", 4)
        start = literal(r["start"], p+"/start", limits, True)[0][0][0]
        end = literal(r["end"], p+"/end", limits, True)[0][0][0]
        if start > end:
            stop("invalid_operand", 4, p+"/end")
        if ranges and start <= ranges[-1][1]+1:
            stop("invalid_operand", 4, p+"/start")
        ranges.append((start, end))
    return dict(ranges=ranges, origin=value["originGranularity"], history=history)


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


def coordinate(v,limits,path):
    if not isinstance(v,dict):stop('invalid_operand',4,path)
    required(v,['day','time'],path,'invalid_operand',4);closed(v,['day','time'],path,'invalid_operand',4)
    day=v['day']
    if not isinstance(day,str):stop('invalid_operand',4,path+'/day')
    if len(day[1:] if day.startswith('-') else day)>limits['maxRelativeDayDigits']:stop('resource_limit',4,path+'/day')
    if re.fullmatch(r'0|-?[1-9][0-9]*',day) is None:stop('invalid_operand',4,path+'/day')
    f=form(v['time'],limits,path+'/time')
    return (day,f['whole'],f['fraction'])


def clock_operand(v,limits,path):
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
        lo=('0',f['whole'],f['fraction']); width=WIDTH[f['clock']]; hi=(str((f['whole']+width)//86400),(f['whole']+width)%86400,'') if width else lo; spans=[(lo,hi,True,not width)]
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
                if compare(lo,hi)>=0:stop('invalid_operand',4,where+'/end')
                q=(lo,hi,p['includeStart'],p['includeEnd'])
            if spans and (compare(spans[-1][1],q[0])>0 or compare(spans[-1][1],q[0])==0 and (spans[-1][3] or q[2])):stop('invalid_operand',4,lp)
            spans.append(q)
    return dict(pieces=spans,history=h,origin=v.get('originClockForm',f['clock'] if f else 'undeclared'))


def selection(data):
    for key in ('context','policy'):
        if key not in data: continue
        if not isinstance(data[key],dict):stop('invalid_policy',3,'/input/'+key)
        closed(data[key],['profile'],'/input/'+key,'invalid_policy',3)
    for key in ('context','policy'):
        if 'profile' in data.get(key,{}) and not identifier(data[key]['profile']):stop('invalid_policy',3,'/input/'+key+'/profile')
    owner='policy' if 'profile' in data.get('policy',{}) else 'context' if 'profile' in data.get('context',{}) else None
    if owner is None:stop('invalid_policy',3,'/input/policy/profile')
    if data[owner]['profile']!=TEMPORAL_CIVIL_ANCHOR_PROFILE:stop('unsupported_profile',3,'/input/'+owner+'/profile')
    return dict(profile=TEMPORAL_CIVIL_ANCHOR_PROFILE)


def signed_compare(a,b):
    an,bn=a.startswith('-'),b.startswith('-')
    if an!=bn:return -1 if an else 1
    x,y=a.lstrip('-'),b.lstrip('-')
    order=((len(x),x)>(len(y),y))-((len(x),x)<(len(y),y))
    return -order if an else order


def compare(a,b):
    return signed_compare(a[0],b[0]) or ((a[1],a[2])>(b[1],b[2]))-((a[1],a[2])<(b[1],b[2]))


class PlannedText:
    def __init__(self,length,render):self.length,self.render=length,render


def target(c,anchor,excluded_end=False):
    relative,seconds,fraction=c
    if signed_compare(relative,str(1-anchor))<0 or signed_compare(relative,str(LAST+1-anchor))>0:stop('unrepresentable_result',7,None)
    n=anchor+int(relative) # Seven digits at most, after the lexical domain guard.
    if n==LAST+1 and not(excluded_end and seconds==0 and not fraction):stop('unrepresentable_result',7,None)
    return n


def coordinate_plan(c,anchor,excluded_end=False):
    n=target(c,anchor,excluded_end)
    if n==LAST+1:return dict(boundary='endOfDomain')
    _,seconds,fraction=c
    def render():
        d=date.fromordinal(n)
        return ('%04d-%02d-%02dT%02d:%02d:%02d'%(d.year,d.month,d.day,seconds//3600,seconds//60%60,seconds%60))+('.'+fraction if fraction else '')
    return PlannedText(19+(len(fraction)+1 if fraction else 0),render)


def evaluate(request,limits,available):
    if not isinstance(request,dict):stop('invalid_operand',2,None)
    required(request,['operation','input'],'','invalid_operand',2)
    closed(request,['operation','input'],'','invalid_operand',2)
    if not isinstance(request['input'],dict):stop('invalid_operand',2,'/input')
    data=request['input'];closed(data,['anchor','clock','context','policy'],'/input','invalid_operand',2)
    if not identifier(request['operation']):stop('invalid_operand',2,'/operation')
    if request['operation'] not in available:stop('unsupported_operation',2,'/operation')
    required(data,['anchor','clock'],'/input','invalid_operand',2)
    policy=selection(data)
    a=date_operand(data['anchor'],limits,'/input/anchor');c=clock_operand(data['clock'],limits,'/input/clock')
    if a.get('deferred'):stop('unsupported_domain',5,'/input/anchor/temporal/category')
    if c.get('deferred'):stop('unsupported_domain',5,'/input/clock/temporal/category')
    if len(a['ranges'])+len(c['pieces'])>limits['maxWork'] or len(c['pieces'])>limits['maxIntermediatePieces']:stop('resource_limit',6,None)
    if len(a['ranges'])!=1 or a['ranges'][0][0]!=a['ranges'][0][1]:stop('incompatible_operand',6,'/input/anchor/temporal')
    anchor=a['ranges'][0][0]
    for lo,hi,il,ih in c['pieces']:
        target(lo,anchor);target(hi,anchor,compare(lo,hi)!=0 and not ih)
    if len(c['pieces'])>limits['maxOutputPieces']:stop('resource_limit',7,None)
    pieces=[dict(kind='point',at=coordinate_plan(lo,anchor)) if compare(lo,hi)==0 else dict(kind='interval',start=coordinate_plan(lo,anchor),end=coordinate_plan(hi,anchor,not ih),includeStart=il,includeEnd=ih) for lo,hi,il,ih in c['pieces']]
    return finish(dict(outcome='value',value=dict(temporal=dict(category='civilDateTimeSet',pieces=pieces),originDateGranularity=a['origin'],originClockForm=c['origin'],history=dict(clamping=a['history'],approximation=c['history'])),metadata=dict(evaluation='exact-for-policy',clamping='not-applied',effectivePolicy=policy)),limits)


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


def evaluate_civil_anchor_text(text, resource_limits=_MISSING, capabilities=("anchoring",)):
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


def evaluate_civil_anchor(request, resource_limits=_MISSING, capabilities=("anchoring",)):
    limits, _ = configured(resource_limits, capabilities)
    try:
        return evaluate_civil_anchor_text(structured_text(request, limits), resource_limits, capabilities)
    except OperationFailure as error:
        return error.result


evaluate_civil_anchor_structured_json = evaluate_civil_anchor


def main():
    if len(sys.argv)!=1:raise ValueError('No adapter options are supported')
    capabilities=('anchoring',)
    envelope = strict_json(sys.stdin.buffer.read().decode("utf-8"))
    if (not isinstance(envelope, dict) or not {"lane", "case_id", "fixture", "policy"} <= set(envelope)
            or envelope["lane"] != "aeonic-temporal-civil-anchor" or not identifier(envelope["case_id"])):
        raise ValueError("Malformed CTS envelope")
    fixture, policy = envelope["fixture"], envelope["policy"]
    if not isinstance(fixture, dict) or set(fixture) not in ({"request"}, {"requestText"}):
        raise ValueError("Invalid fixture binding")
    if not isinstance(policy, dict) or not set(policy) <= {"resourceLimits"}:
        raise ValueError("Invalid harness policy")
    supplied = policy.get("resourceLimits", _MISSING)
    configured(supplied, capabilities)
    result = (evaluate_civil_anchor(fixture["request"], supplied, capabilities) if "request" in fixture
              else evaluate_civil_anchor_text(fixture["requestText"], supplied, capabilities))
    ok = result["outcome"] == "value"
    print(json.dumps(dict(ok=ok, errors=[] if ok else [dict(code=result["reason"], path=None, span=None, phase=None)], warnings=[], result=result), ensure_ascii=True))


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        print("CTS harness failure: "+str(error), file=sys.stderr)
        sys.exit(1)
