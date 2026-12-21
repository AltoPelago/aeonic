"""Pinned WTC data contract, exact coordinates and plain-data admission. Python 3.9+."""
from pathlib import Path
from datetime import date
from copy import deepcopy
import json
import re

ROOT=Path(__file__).resolve().parents[2]
SCHEMA=json.loads((ROOT/'resources/wtc/wtc-contract.schema.json').read_text())
LIMITS=json.loads((ROOT/'resources/wtc/wtc-resource-defaults.json').read_text())
BINDING='aeonic.operations.temporal.wtc.v1'
PROFILE='aeon.wtc.zone-resolution.v1'
NS=1_000_000_000
DAY=86400*NS
END=date.max.toordinal()*DAY
class Failure(Exception):
 def __init__(self,reason,stage,location):self.reason,self.stage,self.location=reason,stage,location

def fail(reason,stage,location):raise Failure(reason,stage,location)
def check(ok,reason='invalid_operand',stage='input',location='assessment'):
 if not ok:fail(reason,stage,location)
def object_value(x):return type(x) is dict
def same(a,b):return type(a) is type(b) and a==b

def validate(s,x,root):
 def valid(s,x):return validate(s,x,root)
 if '$ref' in s:return valid(root['$defs'][s['$ref'].split('/')[-1]],x)
 if 'not' in s and valid(s['not'],x):return False
 if 'oneOf' in s and sum(valid(t,x) for t in s['oneOf'])!=1:return False
 if 'required' in s and type(x) is dict and any(k not in x for k in s['required']):return False
 if 'const' in s and not same(s['const'],x):return False
 if 'enum' in s and not any(same(t,x) for t in s['enum']):return False
 kind=s.get('type')
 if kind=='object':return type(x) is dict and all(k in x for k in s.get('required',[])) and all(valid(s['properties'][k],v) if k in s.get('properties',{}) else s.get('additionalProperties') is not False for k,v in x.items())
 if kind=='array':return type(x) is list and len(x)>=s.get('minItems',0) and all(valid(s['items'],v) for v in x) and (not s.get('uniqueItems') or len(set(json.dumps(v,sort_keys=True) for v in x))==len(x))
 if kind=='string':return type(x) is str and len(x)>=s.get('minLength',0) and ('pattern' not in s or re.search(s['pattern'],x) is not None)
 if kind=='null':return x is None
 if kind=='boolean':return type(x) is bool
 if kind=='integer':return type(x) is int and s['minimum']<=x<=s['maximum']
 return True

def valid(s,x):return validate(s,x,SCHEMA)
def matches(name,x):return valid(SCHEMA['$defs'][name],x)
def logical_bytes(x):return len(json.dumps(x,ensure_ascii=False,separators=(',',':'),allow_nan=False).encode('utf-8'))

def bounded_bytes(value,limit,stage,location):
 # Only already-admitted records and exact evidence strings enter this wrapper.
 size=0
 def add(n):
  nonlocal size
  size+=n
  if size>limit:fail('resource_limit',stage,location)
 def string(s):
  add(2)
  for ch in s:
   cp=ord(ch)
   if 0xd800<=cp<=0xdfff:fail('invalid_operand',stage,location)
   add(2 if ch in ('"','\\') else 2 if cp in (8,9,10,12,13) else 6 if cp<32 else len(ch.encode('utf-8')))
 def walk(x):
  if type(x) is str:string(x)
  elif x is None or type(x) is bool:add(4 if x is None or x else 5)
  else:
   add(2);first=True;arr=type(x) is list
   for key,child in enumerate(x) if arr else x.items():
    if not first:add(1)
    first=False
    if not arr:string(key);add(1)
    walk(child)
 walk(value);return size


def admit(value,limits,stage='admission',location='root',bad='invalid_request',byte_limit=None):
 byte_limit=limits['logicalRequestBytes'] if byte_limit is None else byte_limit
 memo,active={},set()
 def resource():fail('resource_limit',stage,location)
 def invalid():fail(bad,stage,location)
 def string(s):
  size,text=2,0
  for ch in s:
   cp=ord(ch)
   if 0xd800<=cp<=0xdfff:invalid()
   n=len(ch.encode('utf-8'));text+=n;size+=2 if ch in ('"','\\') else 2 if cp in (8,9,10,12,13) else 6 if cp<32 else n
   if size>byte_limit or text>limits['textBytes']:resource()
  return size,text
 def walk(x,level):
  kind=type(x)
  if kind is str:
   b,t=string(x);return x,b,t,1,0
  if x is None or kind is bool:return x,4 if x is None or x else 5,0,1,0
  if kind not in (dict,list):invalid()
  if level>limits['depth']:resource()
  ident=id(x)
  if ident in active:invalid()
  if ident in memo:
   z=memo[ident]
   if level+z[4]-1>limits['depth']:resource()
   return z
  active.add(ident);arr=kind is list;out=[] if arr else {};b,n,t,h,count=2,1,0,1,0
  if arr and len(x)>limits['nodes']:resource()
  for key,child in enumerate(x) if arr else x.items():
   if not arr:
    if type(key) is not str:invalid()
    kb,kt=string(key);b+=kb+1;t+=kt
   b+=1 if count else 0
   if b>byte_limit or n>=limits['nodes'] or t>limits['textBytes']:resource()
   v,cb,ct,cn,ch=walk(child,level+1);b+=cb;t+=ct;n+=cn;h=max(h,1+ch)
   if b>byte_limit or n>limits['nodes'] or t>limits['textBytes']:resource()
   if arr:out.append(v)
   else:out[key]=v
   count+=1
  active.remove(ident);z=out,b,t,n,h;memo[ident]=z;return z
 if limits['nodes']<1:resource()
 out,b,t,n,h=walk(value,1)
 if b>byte_limit or n>limits['nodes'] or t>limits['textBytes'] or h>limits['depth']:resource()
 return out

def strict_json(text):
 def pairs(values):
  out={}
  for k,v in values:
   if k in out:raise ValueError('Duplicate member')
   out[k]=v
  return out
 return json.loads(text,object_pairs_hook=pairs,parse_constant=lambda x:(_ for _ in ()).throw(ValueError('Invalid constant')))

def read_text(text,limits):
 if type(text) not in (str,bytes,bytearray):fail('invalid_request','admission','root')
 if type(text) is str:
  count=0
  for ch in text:
   if 0xd800<=ord(ch)<=0xdfff:fail('invalid_request','admission','root')
   count+=len(ch.encode('utf-8'))
   if count>limits['rawInputBytes']:fail('resource_limit','admission','root')
 else:
  if len(text)>limits['rawInputBytes']:fail('resource_limit','admission','root')
  try:text=text.decode('utf-8','strict')
  except UnicodeError:fail('invalid_request','admission','root')
 depth=0;quoted=escape=False
 for ch in text:
  if quoted:
   if escape:escape=False
   elif ch=='\\':escape=True
   elif ch=='"':quoted=False
  elif ch=='"':quoted=True
  elif ch in '[{':
   depth+=1
   if depth>limits['depth']:fail('resource_limit','admission','root')
  elif ch in ']}':depth-=1
 try:return strict_json(text)
 except (ValueError,RecursionError):fail('invalid_request','admission','root')

def coordinate(text):
 if type(text) is not str:return None
 m=re.fullmatch(r'(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.([0-9]+))?Z?',text)
 if not m:return None
 y,mo,d,h,minute,s=map(int,m.groups()[:6]);fraction=m[7] or ''
 if h>23 or minute>59 or s>59 or len(fraction)>9:return None
 try:ordinal=date(y,mo,d).toordinal()-1
 except ValueError:return None
 return ordinal*DAY+(h*3600+minute*60+s)*NS+int(fraction.ljust(9,'0'))

def coordinate_text(n,utc=False):
 if n is None or not 0<=n<END:return None
 day,clock=divmod(n,DAY);sec,f=divmod(clock,NS);h,rem=divmod(sec,3600);minute,s=divmod(rem,60);fraction=str(f).zfill(9).rstrip('0');dt=date.fromordinal(day+1)
 return f'{dt.year:04d}-{dt.month:02d}-{dt.day:02d}T{h:02d}:{minute:02d}:{s:02d}'+('.'+fraction if fraction else '')+('Z' if utc else '')

def offset(text):return 0 if text=='Z' else (-1 if text.startswith('-') else 1)*(int(text[1:3])*3600+int(text[4:6])*60)
def suffix(seconds):
 n=int(seconds)
 if n%60 or not -86400<n<86400:return None
 h,r=divmod(abs(n),3600);return ('-' if n<0 else '+')+f'{h:02d}:{r//60:02d}'

def parse_claim(text):
 if type(text) is not str:return None
 authored=text;text=re.sub(r'T([0-9]{2}):(?=Z|[+-][0-9]{2}:[0-9]{2}|&)','T'+r'\1',text)
 m=re.fullmatch(r'([0-9]{4}-(?:[0-9]{2}(?:-[0-9]{2})?)?)T([0-9]{2})(?::([0-9]{2}))?(?::([0-9]{2})(?:\.([0-9]+))?)?(Z|[+-][0-9]{2}:[0-9]{2})?&([A-Za-z0-9_+.-]+(?:/[A-Za-z0-9_+.-]+)*)',text)
 if not m:return None
 dt,h,minute,sec,fraction,anchor,zone=m.groups();fraction=fraction or ''
 if int(h)>23 or minute is not None and int(minute)>59 or sec is not None and int(sec)>60:return None
 if anchor not in (None,'Z') and (int(anchor[1:3])>23 or int(anchor[4:6])>59):return None
 
 if zone.lower()=='local' and zone!='local':return None
 full=len(dt)==10;day=dt if full else dt+'-01' if len(dt)==7 else dt+'01-01'
 whole=day+'T'+h+':'+(minute or '00')+':'+('59' if sec=='60' else sec or '00')
 if coordinate(whole) is None:return None
 frac=fraction.rstrip('0');local=whole+('.'+frac if frac else '')
 rejection='unsupported_civil_precision' if not full or minute is None or sec is None or len(fraction)>9 else 'unsupported_second' if sec=='60' else None
 return dict(text=authored,date=dt,hour=h,minute=minute,second=sec,fraction=fraction,anchor=anchor,zone=zone,local=local,position=coordinate(local),rejection=rejection)

def named_zone(zone):return zone not in ('local','UTC','TAI','UT1','TT','GPS') and not zone.startswith('+/') and re.fullmatch(r'[+-]?[0-9]+(?:\.[0-9]+)?/[+-]?[0-9]+(?:\.[0-9]+)?(?:/[+-]?[0-9]+(?:\.[0-9]+)?)?',zone) is None


def integer_value(value):
 """Exact bounded-input conversion, independent of Python's decimal text limit."""
 if type(value) is not str or len(value)<=4000:return int(value)
 negative=value.startswith('-');digits=value[1:] if negative else value;out=0
 for i in range(0,len(digits),9):
  part=digits[i:i+9];out=out*10**len(part)+int(part)
 return -out if negative else out
