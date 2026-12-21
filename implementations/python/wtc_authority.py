"""Explicit WTC authority provisioning; never discovers host timezone data."""
from hashlib import sha256
from types import MappingProxyType
from weakref import WeakKeyDictionary
from wtc_data import *

class Token:
 __slots__=('__weakref__',)
 def __setattr__(self,name,value):raise TypeError('Opaque immutable token')
_AUTHORITIES=WeakKeyDictionary()
_STORES=WeakKeyDictionary()

def registry_get(registry,value):return registry.get(value) if type(value) is Token else None
class TrustStore:
 __slots__=('__weakref__',)
 def __setattr__(self,name,value):raise TypeError('Immutable trust-store identity')
 def grant(self,producer):
  if type(producer) is not Token:raise TypeError('Opaque producer required')
  _STORES[self].add(producer)
 def revoke(self,producer):_STORES[self].discard(producer)
 def recognizes(self,producer):return producer in _STORES[self]

def create_wtc_trust_store():
 store=TrustStore();_STORES[store]=set();return store

def date_point(text):return END if text=='10000-01-01' else coordinate(text+'T00:00:00') if type(text) is str and re.fullmatch(r'[0-9]{4}-[0-9]{2}-[0-9]{2}',text) else None

def valid_coverage(c):return type(c) is dict and set(c)=={'from','untilExclusive'} and date_point(c['from']) is not None and date_point(c['untilExclusive']) is not None and date_point(c['from'])<date_point(c['untilExclusive'])
def valid_pin(p):return matches('authority',p) and bool(p['provider']) and bool(p['release']) and valid_coverage(p['coverage'])
def covers(pin,p):return p is not None and date_point(pin['coverage']['from'])<=p<date_point(pin['coverage']['untilExclusive'])
def option_object(x,allowed):
 if type(x) is not dict or any(type(k) is not str or k not in allowed for k in x):raise TypeError('Invalid trusted WTC settings')

def create_wtc_transition_authority(*,artifact,expected_digest,max_artifact_bytes=1048576,max_transitions=8192,max_zones=4096,max_offset_characters=64):
 for n in [max_artifact_bytes,max_transitions,max_zones,max_offset_characters]:
  if type(n) is not int or n<0:raise TypeError('Invalid provisioning capacity')
 if type(artifact) not in (str,bytes,bytearray) or type(expected_digest) is not str or re.fullmatch('[0-9a-f]{64}',expected_digest) is None:raise TypeError('Artifact and trusted digest required')
 if len(artifact)>max_artifact_bytes:raise ValueError('Artifact capacity exceeded')
 raw=artifact.encode('utf-8') if type(artifact) is str else bytes(artifact)
 if len(raw)>max_artifact_bytes:raise ValueError('Artifact capacity exceeded')
 if sha256(raw).hexdigest()!=expected_digest:raise TypeError('Authority digest verification failed')
 try:table=admit(strict_json(raw.decode('utf-8')),dict(LIMITS,logicalRequestBytes=max_artifact_bytes,nodes=max(8192,max_transitions*8+max_zones*4),textBytes=max_artifact_bytes,depth=32))
 except (ValueError,UnicodeError,Failure):raise TypeError('Invalid authority table') from None
 option_object(table,['kind','profile','provider','release','coverage','zones'])
 if table.get('kind') not in ('synthetic','transition-table') or table.get('profile')!=PROFILE or type(table.get('zones')) is not dict or len(table['zones'])>max_zones:raise TypeError('Unsupported authority table')
 pin=dict(provider=table.get('provider'),release=table.get('release'),sha256=expected_digest,coverage=table.get('coverage'))
 if not valid_pin(pin):raise TypeError('Invalid authority pin')
 zones,aliases={},{};count=0
 def integer(x):return type(x) is str and len(x)<=max_offset_characters and re.fullmatch('0|-?[1-9][0-9]*',x) is not None
 for name,z in table['zones'].items():
  if not name or not named_zone(name) or type(z) is not dict:raise TypeError('Invalid zone index')
  if 'link' in z:
   option_object(z,['link'])
   if type(z['link']) is not str:raise TypeError('Invalid alias')
   continue
  option_object(z,['initialOffsetSeconds','transitions'])
  if not integer(z.get('initialOffsetSeconds')) or type(z.get('transitions')) is not list:raise TypeError('Invalid transition index')
  previous=None;transitions=[]
  for t in z['transitions']:
   option_object(t,['instant','offsetSeconds']);count+=1
   if count>max_transitions:raise ValueError('Transition capacity exceeded')
   at=coordinate(t.get('instant'))
   if at is None or coordinate_text(at,True)!=t['instant'] or not integer(t.get('offsetSeconds')) or previous is not None and at<=previous:raise TypeError('Invalid transition')
   transitions.append((at,t['offsetSeconds']));previous=at
  zones[name]=(z['initialOffsetSeconds'],transitions)
 for name in table['zones']:
  current=name;seen=set()
  while 'link' in table['zones'].get(current,{}):
   if current in seen:raise TypeError('Alias cycle')
   seen.add(current);current=table['zones'][current]['link']
  if current not in zones:raise TypeError('Alias target missing')
  if current!=name:aliases[name]=current;zones[name]=zones[current]
 def query(r):
  kind=r['kind'];z=zones.get(r['zone'])
  if z is None:return dict(kind=kind,status='zone_unavailable')
  p=coordinate(r.get('local',r.get('instant')))
  if not covers(pin,p):return dict(kind=kind,status='authority_outside_coverage')
  initial,transitions=z;segments=[];start=None;off=initial
  for at,n in transitions:segments.append((start,at,off));start=at;off=n
  segments.append((start,None,off))
  if kind=='projection':
   off=initial
   for at,n in transitions:
    if p<at:break
    off=n
   local=coordinate_text(p+integer_value(off)*NS)
   return dict(kind=kind,status='target_year_out_of_range') if local is None else dict(kind=kind,status='ok',projection=dict(local=local,offsetSeconds=off,zone=r['zone']))
  if kind=='mapping':
   all_positions=sorted((p-integer_value(o)*NS,o) for a,b,o in segments if (a is None or a<=p-integer_value(o)*NS) and (b is None or p-integer_value(o)*NS<b));candidates=[];omitted=[]
   for at,o in all_positions:
    instant=coordinate_text(at,True)
    if instant is None:omitted.append(o)
    else:candidates.append(dict(instant=instant,offsetSeconds=o))
   return dict(kind=kind,status='ok',mapping=dict(cardinality='zero' if not all_positions else 'one' if len(all_positions)==1 else 'many',candidates=candidates,omittedOutOfRange=str(len(omitted))),omittedOffsets=omitted)
  previous=initial
  for at,o in transitions:
   a,b=at+integer_value(previous)*NS,at+integer_value(o)*NS;previous=o
   if a<=p<b:
    lo,hi=coordinate_text(a),coordinate_text(b)
    return dict(kind=kind,status='ok',start=lo,end=hi) if lo and hi else dict(kind=kind,status='target_year_out_of_range')
  return dict(kind=kind,status='authority_outside_coverage')
 handle=Token();_AUTHORITIES[handle]=dict(pin=pin,query=query,zones=set(zones),aliases=aliases,execution='sync',whole_seconds=all(at%NS==0 for _,rows in {id(z):z for z in zones.values()}.values() for at,_ in rows),identity=('transition-table',deepcopy(pin)));return handle

def register_wtc_authority(*,pin,query,verify,zones,identity,aliases=None,execution='sync'):
 aliases={} if aliases is None else aliases
 if not valid_pin(pin) or not callable(query) or not callable(verify) or type(zones) is not list or any(type(z) is not str or not z for z in zones) or len(set(zones))!=len(zones) or execution not in ('sync','async') or type(identity) is not str or not identity:raise TypeError('Invalid provider registration')
 try:clean=admit(aliases,LIMITS)
 except Failure:raise TypeError('Invalid alias index') from None
 if type(clean) is not dict or any(a not in zones or type(b) is not str or b not in zones for a,b in clean.items()):raise TypeError('Invalid alias index')
 snapshot=deepcopy(pin)
 if verify(deepcopy(snapshot)) is not True:raise TypeError('Authority provisioning not verified')
 handle=Token();_AUTHORITIES[handle]=dict(pin=snapshot,query=query,zones=set(zones),aliases=clean,execution=execution,identity=identity);return handle

def authority_state(value):return registry_get(_AUTHORITIES,value)
