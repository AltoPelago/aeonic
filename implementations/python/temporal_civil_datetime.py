"""Independent exact civil date-time sets using rational civil coordinates; Python 3.9+."""
import calendar
from datetime import date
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

TEMPORAL_CIVIL_DATETIME_PROFILE = 'aeonic.operations.temporal.civil-datetime.v1'
TEMPORAL_CIVIL_DATETIME_LIMITS = MappingProxyType(dict(maxRequestBytes=65536, maxRequestDepth=32,
    maxTemporalCharacters=1024, maxInputPieces=512, maxIntermediatePieces=4096, maxOutputPieces=512,
    maxWork=16384, maxFractionDigits=256, maxCountCharacters=32, maxNumericCharacters=4096,
    maxCoefficientDigits=1024, maxExponentMagnitude=1000000, maxWorkspaceDigits=4096,
    maxOutputCharacters=1024, maxResultBytes=131072))
OPERATIONS = dict(relations=('equal','compare','relate'), arithmetic=('shift','shiftClock','step','materialize'))
TAGS = frozenset(('civilDateTime','civilDateTimeSet','civilDate','civilDateSet','finiteNumber','exactNumber','exactRational',
    'string','boolean','symbol','positiveInfinity','negativeInfinity','nan','explicitNull','explicitAbsence','toggle',
    'hex','radix','encoding','separator','sansaAddress','referenceForm','temporal','container'))
GRAINS, CLOCKS = ('day','month','year'), ('hour','minute','second')
NONE, CLAMPED, APPROX = 'none-declared','clamping-declared','approximation-declared'
LAST, B = date.max.toordinal(), date.max.toordinal()*86400
_MISSING = object()
AUTH = re.compile(r'([0-9]{4}-(?:[0-9]{2}(?:-[0-9]{2})?)?)T([0-9]{2})(?::([0-9]{2})(?::([0-9]{2})(?:\.([0-9]+))?)?)?')
COORD = re.compile(r'([0-9]{4}-[0-9]{2}-[0-9]{2})T([0-9]{2}):([0-9]{2}):([0-9]{2})(?:\.([0-9]+))?')

def configured(supplied, capabilities):
    supplied = {} if supplied is _MISSING else supplied
    if not isinstance(supplied, dict):
        raise TypeError("resourceLimits must be an object")
    limits = dict(TEMPORAL_CIVIL_DATETIME_LIMITS)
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
    if not isinstance(text,str): stop('invalid_operand',4,path)
    if len(text)>limits['maxTemporalCharacters']: stop('resource_limit',4,path)
    match=(AUTH if authored else COORD).fullmatch(text)
    if match is None: stop('invalid_operand',4,path)
    ds,hh,mm,ss,f=match.groups(); f=f or ''
    if len(f)>limits['maxFractionDigits']: stop('resource_limit',4,path)
    if not authored and f.endswith('0'): stop('invalid_operand',4,path)
    grain='year' if len(ds)==5 else 'month' if len(ds)==7 else 'day'
    clock='second' if ss is not None else 'minute' if mm is not None else 'hour'
    try:
        start=date(int(ds[:4]),int(ds[5:7]) if grain!='year' else 1,int(ds[8:10]) if grain=='day' else 1)
        if int(hh)>23 or int(mm or '0')>59 or int(ss or '0')>59: raise ValueError('clock')
    except ValueError: stop('invalid_operand',4,path)
    count=(366 if calendar.isleap(start.year) else 365) if grain=='year' else calendar.monthrange(start.year,start.month)[1] if grain=='month' else 1
    return dict(start=start.toordinal(),count=count,grain=grain,clock=clock,whole=int(hh)*3600+int(mm or '0')*60+int(ss or '0'),fraction=f.rstrip('0'))


def clock_coordinate(f):
    return Fraction(f['whole'])+(Fraction(integer(f['fraction']),10**len(f['fraction'])) if f['fraction'] else 0)


def coordinate(text,limits,path):
    f=form(text,limits,path)
    return (f['start']-1)*86400+clock_coordinate(f)


def expand(f):
    clock=clock_coordinate(f);width=3600 if f['clock']=='hour' else 60 if f['clock']=='minute' else 0
    return [((f['start']-1+i)*86400+clock,(f['start']-1+i)*86400+clock+width,True,not width) for i in range(f['count'])]


def history(value,path):
    if not isinstance(value,dict):stop('invalid_operand',4,path)
    required(value,['clamping','approximation'],path,'invalid_operand',4)
    closed(value,['clamping','approximation'],path,'invalid_operand',4)
    if value['clamping'] not in (NONE,CLAMPED):stop('invalid_operand',4,path+'/clamping')
    if value['approximation'] not in (NONE,APPROX):stop('invalid_operand',4,path+'/approximation')
    return dict(value)


def operand(v,limits,path):
    if not isinstance(v,dict):stop('invalid_operand',4,path)
    required(v,['temporal'],path,'invalid_operand',4);td=v['temporal'];at=path+'/temporal'
    if not isinstance(td,dict):stop('invalid_operand',4,at)
    if not isinstance(td.get('category'),str) or td['category'] not in TAGS:stop('invalid_operand',4,at+'/category')
    if td['category']=='civilDateTimeSet':required(v,['originDateGranularity','originClockForm','history'],path,'invalid_operand',4)
    closed(v,['temporal','originDateGranularity','originClockForm','history'],path,'invalid_operand',4)
    h=history(v['history'],path+'/history') if 'history' in v else dict(clamping=NONE,approximation=NONE)
    for key,allowed in [('originDateGranularity',GRAINS+('undeclared',)),('originClockForm',CLOCKS+('undeclared',))]:
        if key in v and v[key] not in allowed:stop('invalid_operand',4,path+'/'+key)
    if td['category'] not in ('civilDateTime','civilDateTimeSet'):return dict(deferred=True)
    f=None
    if td['category']=='civilDateTime':
        required(td,['value'],at,'invalid_operand',4);closed(td,['category','value'],at,'invalid_operand',4)
        f=form(td['value'],limits,at+'/value',True)
        if f['count']>limits['maxInputPieces']:stop('resource_limit',4,at)
        spans=expand(f)
    else:
        required(td,['pieces'],at,'invalid_operand',4);closed(td,['category','pieces'],at,'invalid_operand',4)
        raw=td['pieces']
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
                boundary=isinstance(p['end'],dict)
                if boundary:
                    required(p['end'],['boundary'],where+'/end','invalid_operand',4);closed(p['end'],['boundary'],where+'/end','invalid_operand',4)
                    if p['end']['boundary']!='endOfDomain':stop('invalid_operand',4,where+'/end/boundary')
                    hi=Fraction(B)
                else:hi=coordinate(p['end'],limits,where+'/end')
                for key in ['includeStart','includeEnd']:
                    if type(p[key]) is not bool:stop('invalid_operand',4,where+'/'+key)
                if boundary and p['includeEnd']:stop('invalid_operand',4,where+'/includeEnd')
                if lo>=hi:stop('invalid_operand',4,where+'/end')
                q=(lo,hi,p['includeStart'],p['includeEnd'])
            if spans and (spans[-1][1]>q[0] or spans[-1][1]==q[0] and (spans[-1][3] or q[2])):stop('invalid_operand',4,lp)
            spans.append(q)
    return dict(pieces=spans,history=h,origin=dict(dateGranularity=v.get('originDateGranularity',f['grain'] if f else 'undeclared'),clockForm=v.get('originClockForm',f['clock'] if f else 'undeclared')))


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
    extras=['unit','count'] if op=='shift' else ['dateGranularity','clockForm','count'] if op=='step' else ['dateGranularity','clockForm'] if op=='materialize' else []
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
    if op=='shift' and p['unit'] not in ('day','month','year','eom','eoy'):stop('invalid_policy',3,'/input/policy/unit')
    if op in ('step','materialize'):
        for key,allowed in [('dateGranularity',GRAINS),('clockForm',CLOCKS)]:
            if p[key] not in allowed:stop('invalid_policy',3,'/input/policy/'+key)
    if op in ('shift','step'):
        if not isinstance(p['count'],str):stop('invalid_policy',3,'/input/policy/count')
        if len(p['count'])>limits['maxCountCharacters']:stop('resource_limit',3,'/input/policy/count')
        if re.fullmatch(r'0|-?[1-9][0-9]*',p['count'],re.ASCII) is None:stop('invalid_policy',3,'/input/policy/count')
    owner='policy' if 'profile' in p else 'context' if 'profile' in data.get('context',{}) else None
    if owner is None:stop('invalid_policy',3,'/input/policy/profile')
    if data[owner]['profile']!=TEMPORAL_CIVIL_DATETIME_PROFILE:stop('unsupported_profile',3,'/input/'+owner+'/profile')
    return dict(profile=TEMPORAL_CIVIL_DATETIME_PROFILE,**{k:p[k] for k in extras})


def guard(n,cap):
    if n>cap:stop('resource_limit',6,None)


def count_value(text,unit):
    magnitude=text.lstrip('-');cap=str(LAST if unit=='day' else 119988 if unit in ('month','eom') else 9999)
    if (len(magnitude),magnitude)>(len(cap),cap):stop('unrepresentable_result',6,None)
    return int(text)


def empty(p):return p[0]>p[1] or p[0]==p[1] and not(p[2] and p[3])


def intersection(a,b):
    lo=max(a[0],b[0]);hi=min(a[1],b[1])
    return lo,hi,(a[2] if lo==a[0] else True) and (b[2] if lo==b[0] else True),(a[3] if hi==a[1] else True) and (b[3] if hi==b[1] else True)


def normalize(values):
    values.sort(key=lambda p:(p[0],not p[2],-p[1],not p[3]));out=[]
    for lo,hi,il,ih in values:
        if not out or out[-1][1]<lo or out[-1][1]==lo and not(out[-1][3] or il):out.append((lo,hi,il,ih))
        else:
            a,b,ia,ib=out[-1];out[-1]=(a,max(b,hi),ia or (a==lo and il),ih if hi>b else ib or (b==hi and ih))
    return out


def day_span(p):
    first=p[0]//86400;last=p[1]//86400
    if p[1]%86400==0 and not p[3]:last-=1
    return int(first),int(last)


def check_domain(spans):
    if spans[0][0]<0 or spans[-1][1]>B or spans[-1][1]==B and spans[-1][3]:stop('unrepresentable_result',6,None)


def map_day(n,unit,count):
    d=date.fromordinal(n)
    if unit=='eoy':
        y=d.year+count
        if not 1<=y<=9999:stop('unrepresentable_result',6,None)
        k=n-date(d.year,1,1).toordinal()+int(calendar.isleap(y))-int(calendar.isleap(d.year))
        return date(y,1,1).toordinal()+max(0,k),k<0
    index=(d.year-1)*12+d.month-1+count*(12 if unit=='year' else 1)
    if not 0<=index<=119987:stop('unrepresentable_result',6,None)
    y,m=index//12+1,index%12+1;length=calendar.monthrange(y,m)[1]
    day=length-(calendar.monthrange(d.year,d.month)[1]-d.day) if unit=='eom' else min(d.day,length)
    clamp=day<1 if unit=='eom' else d.day>length
    return date(y,m,max(1,day)).toordinal(),clamp


def calendar_image(spans,p,limits):
    direct=p['count']=='0' or p['unit']=='day';work=0
    for q in spans:
        a,b=day_span(q);work+=1 if direct else b-a+1;guard(work,limits['maxWork'])
    guard(work,limits['maxIntermediatePieces']);n=count_value(p['count'],p['unit'])
    if direct:
        delta=n*86400 if p['unit']=='day' else 0;out=[(a+delta,b+delta,il,ih) for a,b,il,ih in spans];check_domain(out);return out,False
    out=[];clamped=False
    for q in spans:
        first,last=day_span(q)
        for day in range(first,last+1):
            a,b,il,ih=intersection(q,(Fraction(day*86400),Fraction((day+1)*86400),True,False))
            if empty((a,b,il,ih)):raise RuntimeError('Calendar fragment accounting mismatch')
            target,clamp=map_day(day+1,p['unit'],n);clamped|=clamp;delta=(target-1-day)*86400;out.append((a+delta,b+delta,il,ih))
    out=normalize(out);check_domain(out);return out,clamped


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


def compact_fraction(x):
    if not x:return '0',0
    a,b=factors(x.denominator);q=max(a,b);text=spelling(x.numerator*2**(q-a)*5**(q-b));trim=text.rstrip('0')
    return trim,-q+len(text)-len(trim)


def compare_decimal(a,b):
    c,e=a;d,f=b;sa=0 if c=='0' else -1 if c.startswith('-') else 1;sb=0 if d=='0' else -1 if d.startswith('-') else 1
    if sa!=sb:return -1 if sa<sb else 1
    if not sa:return 0
    c,d=c.lstrip('-'),d.lstrip('-');x,y=len(c)+e,len(d)+f
    if x!=y:return (-1 if x<y else 1)*sa
    for i in range(max(len(c),len(d))):
        x=c[i] if i<len(c) else '0';y=d[i] if i<len(d) else '0'
        if x!=y:return (-1 if x<y else 1)*sa
    return 0


def clock_image(spans,amount,limits):
    value=amount['c'],amount['e'];lower=compact_fraction(-spans[0][0]);upper=compact_fraction(B-spans[-1][1]);top=compare_decimal(value,upper)
    if compare_decimal(value,lower)<0 or top>0 or top==0 and spans[-1][3]:stop('unrepresentable_result',6,None)
    f=max(precision(x) for p in spans for x in p[:2]);a=max(0,-amount['e']);q=max(f,a)
    if amount['c']!='0':
        guard(13+q,limits['maxWorkspaceDigits']);guard(a,limits['maxFractionDigits'])
    guard(len(spans),limits['maxWork']);guard(len(spans),limits['maxIntermediatePieces'])
    if amount['c']=='0':return spans
    if a>f and a+22>limits['maxResultBytes']:stop('resource_limit',7,None)
    c=integer(amount['c']);e=amount['e'];delta=Fraction(c*10**e) if e>=0 else Fraction(c,10**(-e))
    return [(lo+delta,hi+delta,il,ih) for lo,hi,il,ih in spans]


def form_for(spans,p):
    x=spans[0][0];whole=x.numerator//x.denominator;d=date.fromordinal(whole//86400+1);grain=p['dateGranularity'];clock=p['clockForm']
    start=date(d.year,1,1) if grain=='year' else date(d.year,d.month,1) if grain=='month' else d
    count=(366 if calendar.isleap(d.year) else 365) if grain=='year' else calendar.monthrange(d.year,d.month)[1] if grain=='month' else 1
    time=whole%86400;seconds=time//3600*3600 if clock=='hour' else time//60*60 if clock=='minute' else time
    fraction=x-whole if clock=='second' else Fraction(0)
    return dict(start=start.toordinal(),count=count,grain=grain,clock=clock,seconds=Fraction(seconds)+fraction)


def expand_form(f):
    width=3600 if f['clock']=='hour' else 60 if f['clock']=='minute' else 0
    return [((f['start']-1+i)*86400+f['seconds'],(f['start']-1+i)*86400+f['seconds']+width,True,not width) for i in range(f['count'])]


def stepped(f,text):
    n=count_value(text,f['grain']);d=date.fromordinal(f['start'])
    try:
        if f['grain']=='day':start=date.fromordinal(f['start']+n)
        elif f['grain']=='year':start=date(d.year+n,1,1)
        else:
            index=(d.year-1)*12+d.month-1+n
            if not 0<=index<=119987:raise ValueError('domain')
            start=date(index//12+1,index%12+1,1)
    except (ValueError,OverflowError):stop('unrepresentable_result',6,None)
    count=(366 if calendar.isleap(start.year) else 365) if f['grain']=='year' else calendar.monthrange(start.year,start.month)[1] if f['grain']=='month' else 1
    return dict(f,start=start.toordinal(),count=count)


class PlannedText:
    def __init__(self,length,render):self.length,self.render=length,render


def coordinate_plan(x):
    q=precision(x)
    def render():
        whole=x.numerator//x.denominator;d=date.fromordinal(whole//86400+1);t=whole%86400
        text='%04d-%02d-%02dT%02d:%02d:%02d'%(d.year,d.month,d.day,t//3600,t//60%60,t%60)
        frac=x-whole
        if frac:
            a,b=factors(frac.denominator);digits=spelling(frac.numerator*2**(q-a)*5**(q-b)).zfill(q);text+='.'+digits
        return text
    return PlannedText(19+(q+1 if q else 0),render)


def descriptor(spans):
    return dict(category='civilDateTimeSet',pieces=[dict(kind='point',at=coordinate_plan(a)) if a==b else dict(kind='interval',start=coordinate_plan(a),end=dict(boundary='endOfDomain') if b==B else coordinate_plan(b),includeStart=il,includeEnd=ih) for a,b,il,ih in spans])


def material_plan(f):
    q=precision(f['seconds']);length=(5 if f['grain']=='year' else 7 if f['grain']=='month' else 10)+1+(2 if f['clock']=='hour' else 5 if f['clock']=='minute' else 8+(q+1 if q else 0))
    def render():
        ds=date.fromordinal(f['start']).isoformat();ts=coordinate_plan((f['start']-1)*86400+f['seconds']).render().split('T')[1]
        return (ds[:5] if f['grain']=='year' else ds[:7] if f['grain']=='month' else ds)+'T'+(ts[:2] if f['clock']=='hour' else ts[:5] if f['clock']=='minute' else ts)
    return PlannedText(length,render)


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
    a=values[0];b=values[1] if len(values)>1 else None;clamped=False;output_count=0
    if binary:
        guard(len(a['pieces'])+len(b['pieces']),limits['maxWork']);td=dict(category='symbol',value=label(a['pieces'],b['pieces'],op))
    elif op in ('shift','shiftClock'):
        if op=='shift':spans,clamped=calendar_image(a['pieces'],p,limits)
        else:spans=clock_image(a['pieces'],b,limits)
        output_count=len(spans);td=descriptor(spans)
    else:
        f=form_for(a['pieces'],p);P=len(a['pieces']);S=f['count'];guard(P+S,limits['maxWork']);guard(S,limits['maxIntermediatePieces'])
        matches=a['pieces']==expand_form(f)
        if not matches:stop('incompatible_operand' if op=='step' else 'unrepresentable_result',6 if op=='step' else 7,'/input/value/temporal' if op=='step' else None)
        if op=='step':
            target=stepped(f,p['count']);guard(P+S+target['count'],limits['maxWork']);guard(S+target['count'],limits['maxIntermediatePieces']);output_count=target['count'];td=descriptor(expand_form(target))
        else:
            output_count=S
            if output_count>limits['maxOutputPieces']:stop('resource_limit',7,None)
            text=material_plan(f)
            if text.length>limits['maxOutputCharacters']:stop('resource_limit',7,None)
            td=dict(category='civilDateTime',value=text)
    if output_count>limits['maxOutputPieces']:stop('resource_limit',7,None)
    meta=dict(evaluation='exact-for-policy',clamping='applied' if clamped else 'not-applied',effectivePolicy=p)
    if binary:
        value=td;meta['operandHistory']=dict(left=a['history'],right=b['history']);meta['operandOrigin']=dict(left=a['origin'],right=b['origin'])
    else:value=dict(temporal=td,originDateGranularity=a['origin']['dateGranularity'],originClockForm=a['origin']['clockForm'],history=dict(clamping=CLAMPED if clamped else a['history']['clamping'],approximation=APPROX if op=='shiftClock' and b['history']==APPROX else a['history']['approximation']))
    return finish(dict(outcome='value',value=value,metadata=meta),limits)


def evaluate_civil_datetime_text(text, resource_limits=_MISSING, capabilities=("relations", "arithmetic")):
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


def evaluate_civil_datetime(request, resource_limits=_MISSING, capabilities=("relations", "arithmetic")):
    limits, _ = configured(resource_limits, capabilities)
    try:
        return evaluate_civil_datetime_text(structured_text(request, limits), resource_limits, capabilities)
    except OperationFailure as error:
        return error.result


evaluate_civil_datetime_structured_json = evaluate_civil_datetime


def main():
    args = sys.argv[1:]
    choice = args[1] if len(args) == 2 and args[0] == "--capability-set" else "all" if not args else None
    if choice not in ("all", "relations", "arithmetic"):
        raise ValueError("Use --capability-set all|relations|arithmetic")
    capabilities = ("relations", "arithmetic") if choice == "all" else (choice,)
    envelope = strict_json(sys.stdin.buffer.read().decode("utf-8"))
    if (not isinstance(envelope, dict) or not {"lane", "case_id", "fixture", "policy"} <= set(envelope)
            or envelope["lane"] != "aeonic-temporal-civil-datetime" or not identifier(envelope["case_id"])):
        raise ValueError("Malformed CTS envelope")
    fixture, policy = envelope["fixture"], envelope["policy"]
    if not isinstance(fixture, dict) or set(fixture) not in ({"request"}, {"requestText"}):
        raise ValueError("Invalid fixture binding")
    if not isinstance(policy, dict) or not set(policy) <= {"resourceLimits"}:
        raise ValueError("Invalid harness policy")
    supplied = policy.get("resourceLimits", _MISSING)
    configured(supplied, capabilities)
    result = (evaluate_civil_datetime(fixture["request"], supplied, capabilities) if "request" in fixture
              else evaluate_civil_datetime_text(fixture["requestText"], supplied, capabilities))
    ok = result["outcome"] == "value"
    print(json.dumps(dict(ok=ok, errors=[] if ok else [dict(code=result["reason"], path=None, span=None, phase=None)], warnings=[], result=result), ensure_ascii=True))


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        print("CTS harness failure: "+str(error), file=sys.stderr)
        sys.exit(1)
