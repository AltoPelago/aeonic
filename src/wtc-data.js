import schema from './wtc-schema.js';
import { parseStrictJson } from './json.js';

export const BINDING = 'aeonic.operations.temporal.wtc.v1';
export const PROFILE = 'aeon.wtc.zone-resolution.v1';
export const LIMITS = Object.freeze({rawInputBytes:65536,logicalRequestBytes:65536,depth:32,nodes:8192,textBytes:65536,assessmentBytes:65536,candidatesPerQuery:256,candidatesTotal:512,authorityResponseBytes:65536,authorityResponseBytesTotal:131072,authorityWork:8,verificationWork:2,verificationInputBytes:65536,verificationInputBytesTotal:131072,verificationResponseBytes:65536,verificationResponseBytesTotal:131072,resultBytes:262144,rawOutputBytes:262144});
export const object = x => x !== null && typeof x === 'object' && !Array.isArray(x);
export const same = (a,b) => {
  if (a===b) return true;
  if (!a || !b || typeof a!==typeof b || typeof a!=='object' || Array.isArray(a)!==Array.isArray(b)) return false;
  const ak=Object.keys(a),bk=Object.keys(b);return ak.length===bk.length&&ak.every(k=>Object.hasOwn(b,k)&&same(a[k],b[k]));
};
export function freeze(x) {if(x&&typeof x==='object'&&!Object.isFrozen(x)){for(const v of Object.values(x))freeze(v);Object.freeze(x);}return x;}
export const clone = x => structuredClone(x);
export class Failure extends Error {constructor(reason,stage,location){super(reason);Object.assign(this,{reason,stage,location});}}
export function fail(reason,stage,location){throw new Failure(reason,stage,location);}
export function check(ok,reason='invalid_operand',stage='input',location='assessment'){if(!ok)fail(reason,stage,location);}

// Validate only the closed vocabulary present in the pinned owning schema.
export function validate(s,x,root=schema) {
  const valid=(s,x)=>validate(s,x,root);
  if(s.$ref)return valid(root.$defs[s.$ref.split('/').at(-1)],x);
  if(s.not&&valid(s.not,x))return false;
  if(s.oneOf&&s.oneOf.filter(t=>valid(t,x)).length!==1)return false;
  if(s.required&&object(x)&&!s.required.every(k=>Object.hasOwn(x,k)))return false;
  if(Object.hasOwn(s,'const')&&!same(s.const,x))return false;
  if(s.enum&&!s.enum.some(t=>same(t,x)))return false;
  if(s.type==='object')return object(x)&&(s.required??[]).every(k=>Object.hasOwn(x,k))&&Object.keys(x).every(k=>Object.hasOwn(s.properties??{},k)?valid(s.properties[k],x[k]):s.additionalProperties!==false);
  if(s.type==='array')return Array.isArray(x)&&(!s.minItems||x.length>=s.minItems)&&x.every(v=>valid(s.items,v))&&(!s.uniqueItems||new Set(x.map(v=>JSON.stringify(v))).size===x.length);
  if(s.type==='string')return typeof x==='string'&&(!s.minLength||[...x].length>=s.minLength)&&(!s.pattern||new RegExp(s.pattern,'u').test(x));
  if(s.type==='null')return x===null;
  if(s.type==='boolean')return typeof x==='boolean';
  if(s.type==='integer')return Number.isSafeInteger(x)&&x>=s.minimum&&x<=s.maximum;
  return true;
}
export const valid=(s,x)=>validate(s,x);
export const matches = (name,x) => valid(schema.$defs[name],x);
export const definition = name => schema.$defs[name];
export const bytes = x => Buffer.byteLength(JSON.stringify(x));
// The verifier wrapper contains only already-admitted records and exact strings.
// Count its compact encoding incrementally before allocating an escaped copy.
export function boundedBytes(value,limit,stage,location){
 let size=0;
 const add=n=>{size+=n;if(size>limit)fail('resource_limit',stage,location);};
 const string=s=>{add(2);for(const ch of s){const cp=ch.codePointAt(0);if(cp>=0xd800&&cp<=0xdfff)fail('invalid_operand',stage,location);add(ch==='"'||ch==='\\'?2:cp<32?([8,9,10,12,13].includes(cp)?2:6):Buffer.byteLength(ch));}};
 const walk=x=>{if(typeof x==='string')string(x);else if(x===null||typeof x==='boolean')add(x===null?4:x?4:5);else {add(2);let first=true;for(const key of Object.keys(x)){if(!first)add(1);first=false;if(!Array.isArray(x)){string(key);add(1);}walk(x[key]);}}};
 walk(value);return size;
}


// Descriptors avoid invoking getters or serialization hooks. Memoized size summaries
// count shared occurrences without expanding their logical tree before admission.
export function admit(input,limits,stage='admission',location='root',bad='invalid_request',byteLimit=limits.logicalRequestBytes) {
  const memo=new WeakMap(),active=new WeakSet();
  const stop=()=>fail('resource_limit',stage,location),invalid=()=>fail(bad,stage,location);
  function string(s){let b=2,t=0;for(const ch of s){const cp=ch.codePointAt(0);if(cp>=0xd800&&cp<=0xdfff)invalid();const n=Buffer.byteLength(ch);t+=n;b+=ch==='"'||ch==='\\'?2:cp<32?([8,9,10,12,13].includes(cp)?2:6):n;if(b>byteLimit||t>limits.textBytes)stop();}return {b,t};}
  function walk(v,level){
    const type=typeof v;
    if(type==='string'){const z=string(v);return {v,b:z.b,t:z.t,n:1,h:0};}
    if(v===null||type==='boolean')return {v,b:v===null?4:v?4:5,t:0,n:1,h:0};
    if(type!=='object')invalid();
    if(level>limits.depth)stop();if(active.has(v))invalid();
    if(memo.has(v)){const z=memo.get(v);if(level+z.h-1>limits.depth)stop();return z;}
    const arr=Array.isArray(v),proto=Object.getPrototypeOf(v);
    if(arr){const c=Object.getOwnPropertyDescriptor(proto??{},'constructor');if(!c||typeof c.value!=='function'||Function.prototype.toString.call(c.value)!==Function.prototype.toString.call(Array)||Object.getOwnPropertyDescriptor(c.value,'prototype')?.value!==proto)invalid();}
    else if(proto!==null){const c=Object.getOwnPropertyDescriptor(proto,'constructor');if(Object.getPrototypeOf(proto)!==null||!c||typeof c.value!=='function'||Function.prototype.toString.call(c.value)!==Function.prototype.toString.call(Object)||Object.getOwnPropertyDescriptor(c.value,'prototype')?.value!==proto)invalid();}
    active.add(v);const out=arr?[]:Object.create(null);let b=2,n=1,t=0,h=1,count=0;
    if(arr&&v.length>limits.nodes)stop();
    const consume=(key,desc)=>{
      if(!desc||!Object.hasOwn(desc,'value'))invalid();
      const keySize=arr?{b:0,t:0}:string(key);b+=keySize.b+(arr?0:1)+(count?1:0);t+=keySize.t;
      if(b>byteLimit||n>=limits.nodes||t>limits.textBytes)stop();
      const z=walk(desc.value,level+1);b+=z.b;n+=z.n;t+=z.t;h=Math.max(h,1+z.h);
      if(b>byteLimit||n>limits.nodes||t>limits.textBytes)stop();
      if(arr)out.push(z.v);else Object.defineProperty(out,key,{value:z.v,enumerable:true,writable:true,configurable:true});count++;
    };
    if(arr){for(let i=0;i<v.length;i++)consume(String(i),Object.getOwnPropertyDescriptor(v,String(i)));}
    else {for(const key in v){if(Object.hasOwn(v,key))consume(key,Object.getOwnPropertyDescriptor(v,key));}}
    // Inspect non-enumerable/symbol members only after the bounded enumerable pass.
    // The host's own-key enumeration allocation is distinct from logical graph expansion.
    for(const key of Reflect.ownKeys(v)){if(typeof key==='symbol')invalid();if(arr&&key==='length')continue;const d=Object.getOwnPropertyDescriptor(v,key);if(!d.enumerable||arr&&!/^(0|[1-9][0-9]*)$/.test(key))invalid();}
    active.delete(v);const z={v:out,b,n,t,h};memo.set(v,z);return z;
  }
  if(limits.nodes<1)stop();const result=walk(input,1);if(result.b>byteLimit||result.n>limits.nodes||result.t>limits.textBytes||result.h>limits.depth)stop();return result.v;
}
export function readText(text,limits){
  if(typeof text!=='string'&&!Buffer.isBuffer(text))fail('invalid_request','admission','root');
  if(typeof text==='string'){let n=0;for(const c of text){const cp=c.codePointAt(0);if(cp>=0xd800&&cp<=0xdfff)fail('invalid_request','admission','root');n+=Buffer.byteLength(c);if(n>limits.rawInputBytes)fail('resource_limit','admission','root');}}
  else if(text.length>limits.rawInputBytes)fail('resource_limit','admission','root');
  let decoded;try{decoded=typeof text==='string'?text:new TextDecoder('utf-8',{fatal:true}).decode(text);}catch{fail('invalid_request','admission','root');}
  // Bound parser stack before invoking the duplicate-aware JSON decoder.
  let depth=0,quote=false,escape=false;for(const c of decoded){if(quote){if(escape)escape=false;else if(c==='\\')escape=true;else if(c==='"')quote=false;}else if(c==='"')quote=true;else if(c==='['||c==='{'){if(++depth>limits.depth)fail('resource_limit','admission','root');}else if(c===']'||c==='}')depth--;}
  try{return parseStrictJson(decoded);}catch{fail('invalid_request','admission','root');}
}

const NS=1000000000n,DAY=86400n*NS;
const leap=y=>y%4===0&&(y%100!==0||y%400===0);
const ml=(y,m)=>m===2?leap(y)?29:28:[4,6,9,11].includes(m)?30:31;
const ys=y=>365*(y-1)+Math.floor((y-1)/4)-Math.floor((y-1)/100)+Math.floor((y-1)/400);
export const END=BigInt(ys(10000))*DAY;
export function coordinate(text){
 const m=/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?Z?$/.exec(text);
 if(!m)return null;const [y,mo,d,hh,mm,ss]=m.slice(1,7).map(Number);if(y<1||mo<1||mo>12||d<1||d>ml(y,mo)||hh>23||mm>59||ss>59||(m[7]?.length??0)>9)return null;
 let day=ys(y)+d-1;for(let k=1;k<mo;k++)day+=ml(y,k);return BigInt(day)*DAY+BigInt(hh*3600+mm*60+ss)*NS+BigInt((m[7]??'').padEnd(9,'0'));
}
export function coordinateText(n,utc=false){if(n<0n||n>=END)return null;const day=Number(n/DAY);let lo=1,hi=9999;while(lo<hi){const mid=Math.ceil((lo+hi)/2);if(ys(mid)<=day)lo=mid;else hi=mid-1;}let m=1,d=day-ys(lo)+1;while(d>ml(lo,m)){d-=ml(lo,m);m++;}const s=n%DAY,sec=s/NS,f=String(s%NS).padStart(9,'0').replace(/0+$/,'');return `${String(lo).padStart(4,'0')}-${String(m).padStart(2,'0')}-${String(d).padStart(2,'0')}T${String(sec/3600n).padStart(2,'0')}:${String(sec/60n%60n).padStart(2,'0')}:${String(sec%60n).padStart(2,'0')}${f?'.'+f:''}${utc?'Z':''}`;}
export function offset(text){if(text==='Z')return 0n;return BigInt((text[0]==='-'?-1:1)*(Number(text.slice(1,3))*3600+Number(text.slice(4,6))*60));}
export function suffix(seconds){const n=BigInt(seconds);if(n%60n||n<=-86400n||n>=86400n)return null;const a=n<0n?-n:n;return `${n<0n?'-':'+'}${String(a/3600n).padStart(2,'0')}:${String(a/60n%60n).padStart(2,'0')}`;}
export const shift=(local,seconds)=>coordinate(local)-BigInt(seconds)*NS;
export const nanos=NS;
const trimFraction=s=>{let end=s.length;while(end&&s.charCodeAt(end-1)===48)end--;return s.slice(0,end);};
export function parseClaim(text){
 if(typeof text!=='string')return null;
 const authored=text;text=text.replace(/T([0-9]{2}):(?=Z|[+-][0-9]{2}:[0-9]{2}|&)/u,'T$1');
 const m=/^(\d{4}-(?:\d{2}(?:-\d{2})?)?)T(\d{2})(?::(\d{2}))?(?::(\d{2})(?:\.([0-9]+))?)?(Z|[+-]\d{2}:\d{2})?&([A-Za-z0-9_+.-]+(?:\/[A-Za-z0-9_+.-]+)*)$/.exec(text);
 if(!m||m[0]!==text)return null;const [,date,hour,minute,second,fraction='',anchor,zone]=m;if(Number(hour)>23||minute!==undefined&&Number(minute)>59||second!==undefined&&Number(second)>60)return null;
 if(anchor&&anchor!=='Z'&&(Number(anchor.slice(1,3))>23||Number(anchor.slice(4,6))>59))return null;
 if(zone.toLowerCase()==='local'&&zone!=='local')return null;
 const full=date.length===10,day=full?date:date.length===7?date+'-01':date+'01-01';const probe=coordinate(day+'T'+hour+':'+(minute??'00')+':'+(second==='60'?'59':second??'00'));if(probe===null)return null;
 const canonical=day+'T'+hour+':'+(minute??'00')+':'+(second==='60'?'59':second??'00')+(trimFraction(fraction)?'.'+trimFraction(fraction):'');
 return {text:authored,date,hour,minute,second,fraction,anchor,zone,local:canonical,position:coordinate(canonical),rejection:!full||minute===undefined||second===undefined||fraction.length>9?'unsupported_civil_precision':second==='60'?'unsupported_second':null};
}
export const namedZone = zone => !['local','UTC','TAI','UT1','TT','GPS'].includes(zone)&&!zone.startsWith('+/')&&!/^[+-]?[0-9]+(?:\.[0-9]+)?\/[+-]?[0-9]+(?:\.[0-9]+)?(?:\/[+-]?[0-9]+(?:\.[0-9]+)?)?$/.test(zone);
