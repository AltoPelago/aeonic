import { parseStrictJson } from './json.js';
import { createHash } from 'node:crypto';
import { BINDING, PROFILE, LIMITS, admit, matches, object, freeze, clone, same, coordinate, coordinateText, END, nanos, namedZone } from './wtc-data.js';

const authorities=new WeakMap(),stores=new WeakMap();
export function createWtcTrustStore(){const trusted=new Set();const store=Object.freeze({grant(producer){if(!producer||typeof producer!=='object')throw new TypeError('Opaque producer required');trusted.add(producer);},revoke(producer){trusted.delete(producer);},recognizes(producer){return trusted.has(producer);}});stores.set(store,trusted);return store;}
export const isTrustStore=x=>stores.has(x);
const integer=x=>typeof x==='string'&&/^(0|-?[1-9][0-9]*)$/.test(x);
export function validPin(pin){return matches('authority',pin)&&pin.provider.length>0&&pin.release.length>0&&validCoverage(pin.coverage);}
export function validCoverage(c){return object(c)&&Object.keys(c).length===2&&typeof c.from==='string'&&typeof c.untilExclusive==='string'&&datePoint(c.from)!==null&&datePoint(c.untilExclusive)!==null&&datePoint(c.from)<datePoint(c.untilExclusive);}
export function datePoint(t){return t==='10000-01-01'?END:/^\d{4}-\d{2}-\d{2}$/.test(t)?coordinate(t+'T00:00:00'):null;}
export const covers=(pin,p)=>p!==null&&datePoint(pin.coverage.from)<=p&&p<datePoint(pin.coverage.untilExclusive);
function provisionOptions(x,keys){if(!object(x)||Reflect.ownKeys(x).some(k=>typeof k!=='string'||!keys.includes(k)))throw new TypeError('Invalid authority provisioning settings');}

/** Explicit provisioning: hash caller-supplied artifact bytes against a trusted digest. */
export function createWtcTransitionAuthority(options){
 provisionOptions(options,['artifact','expectedDigest','maxArtifactBytes','maxTransitions','maxZones','maxOffsetCharacters']);
 const {artifact,expectedDigest,maxArtifactBytes=1048576,maxTransitions=8192,maxZones=4096,maxOffsetCharacters=64}=options;
 for(const n of [maxArtifactBytes,maxTransitions,maxZones,maxOffsetCharacters])if(!Number.isSafeInteger(n)||n<0)throw new TypeError('Invalid provisioning capacity');
 if(!(typeof artifact==='string'||Buffer.isBuffer(artifact)||artifact instanceof Uint8Array)||typeof expectedDigest!=='string'||!/^[0-9a-f]{64}$/.test(expectedDigest))throw new TypeError('Artifact bytes and trusted expected digest required');
 if(typeof artifact==='string'&&artifact.length>maxArtifactBytes||typeof artifact!=='string'&&artifact.byteLength>maxArtifactBytes)throw new RangeError('Authority artifact capacity exceeded');
 const raw=Buffer.from(artifact);if(raw.length>maxArtifactBytes)throw new RangeError('Authority artifact capacity exceeded');
 if(createHash('sha256').update(raw).digest('hex')!==expectedDigest)throw new TypeError('Authority digest verification failed');
 let table;try{table=parseStrictJson(new TextDecoder('utf-8',{fatal:true}).decode(raw));table=admit(table,{...LIMITS,logicalRequestBytes:maxArtifactBytes,nodes:Math.max(8192,maxTransitions*8+maxZones*4),textBytes:maxArtifactBytes,depth:32});}catch{throw new TypeError('Invalid authority table');}
 provisionOptions(table,['kind','profile','provider','release','coverage','zones']);
 if(!['synthetic','transition-table'].includes(table.kind)||table.profile!==PROFILE||!object(table.zones)||Object.keys(table.zones).length>maxZones)throw new TypeError('Unsupported authority table');
 const pin={provider:table.provider,release:table.release,sha256:expectedDigest,coverage:table.coverage};if(!validPin(pin))throw new TypeError('Invalid authority pin');
 let count=0;const zones=new Map(),aliases=Object.create(null);
 for(const [name,z] of Object.entries(table.zones)){
  if(!namedZone(name)||!name||!object(z))throw new TypeError('Invalid zone index');
  if(Object.hasOwn(z,'link')){provisionOptions(z,['link']);if(typeof z.link!=='string')throw new TypeError('Invalid alias');continue;}
  provisionOptions(z,['initialOffsetSeconds','transitions']);if(!integer(z.initialOffsetSeconds)||z.initialOffsetSeconds.length>maxOffsetCharacters||!Array.isArray(z.transitions))throw new TypeError('Invalid transition index');
  let previous=null;const transitions=[];
  for(const t of z.transitions){provisionOptions(t,['instant','offsetSeconds']);if(++count>maxTransitions)throw new RangeError('Transition capacity exceeded');const at=coordinate(t.instant);if(at===null||coordinateText(at,true)!==t.instant||!integer(t.offsetSeconds)||t.offsetSeconds.length>maxOffsetCharacters||previous!==null&&at<=previous)throw new TypeError('Invalid transition');transitions.push({at,offset:t.offsetSeconds});previous=at;}
  zones.set(name,{initial:z.initialOffsetSeconds,transitions});
 }
 for(const name of Object.keys(table.zones)){let current=name;const seen=new Set();while(Object.hasOwn(table.zones[current]??{},'link')){if(seen.has(current))throw new TypeError('Alias cycle');seen.add(current);current=table.zones[current].link;}if(!zones.has(current))throw new TypeError('Alias target missing');if(current!==name){aliases[name]=current;zones.set(name,zones.get(current));}}
 const zoneNames=Object.keys(table.zones),cache=new Map();
 function query(r){
  const z=zones.get(r.zone);if(!z)return {kind:r.kind,status:'zone_unavailable'};
  const p=coordinate(r.local??r.instant);if(!covers(pin,p))return {kind:r.kind,status:'authority_outside_coverage'};
  const segments=[];let start=null,off=z.initial;for(const t of z.transitions){segments.push({start,end:t.at,offset:off});start=t.at;off=t.offset;}segments.push({start,end:null,offset:off});
  if(r.kind==='projection'){let o=z.initial;for(const t of z.transitions){if(p<t.at)break;o=t.offset;}const local=coordinateText(p+BigInt(o)*nanos);return local===null?{kind:'projection',status:'target_year_out_of_range'}:{kind:'projection',status:'ok',projection:{local,offsetSeconds:o,zone:r.zone}};}
  if(r.kind==='mapping'){
   const all=[];for(const s of segments){const at=p-BigInt(s.offset)*nanos;if((s.start===null||s.start<=at)&&(s.end===null||at<s.end))all.push({at,offset:s.offset});}all.sort((a,b)=>a.at<b.at?-1:a.at>b.at?1:0);
   const candidates=[],omittedOffsets=[];for(const x of all){const instant=coordinateText(x.at,true);if(instant)candidates.push({instant,offsetSeconds:x.offset});else omittedOffsets.push(x.offset);}
   return {kind:'mapping',status:'ok',mapping:{cardinality:all.length===0?'zero':all.length===1?'one':'many',candidates,omittedOutOfRange:String(omittedOffsets.length)},omittedOffsets};
  }
  let previous=z.initial;for(const t of z.transitions){const from=t.at+BigInt(previous)*nanos,to=t.at+BigInt(t.offset)*nanos;previous=t.offset;if(from<=p&&p<to){const a=coordinateText(from),b=coordinateText(to);if(a&&b)return {kind:'gapBounds',status:'ok',start:a,end:b};return {kind:'gapBounds',status:'target_year_out_of_range'};}}
  return {kind:'gapBounds',status:'authority_outside_coverage'};
 }
 const handle=Object.freeze({pin:freeze(clone(pin)),kind:table.kind});authorities.set(handle,{pin:freeze(clone(pin)),query,zones:new Set(zoneNames),aliases:freeze(aliases),execution:'sync',identity:handle,wholeSeconds:[...new Set(zones.values())].every(z=>z.transitions.every(t=>t.at%nanos===0n)),cache});return handle;
}

/** Register a trusted external logical-query adapter after explicit provisioning verification. */
export function registerWtcAuthority(options){
 provisionOptions(options,['pin','query','verify','zones','aliases','execution','identity']);
 const {pin,query,verify,zones,aliases={},execution='sync',identity}=options;
 if(!validPin(pin)||typeof query!=='function'||typeof verify!=='function'||!Array.isArray(zones)||zones.some(z=>typeof z!=='string'||!z)||new Set(zones).size!==zones.length||!['sync','async'].includes(execution)||typeof identity!=='string'||!identity)throw new TypeError('Invalid trusted provider registration');
 let clean;try{clean=admit(aliases,LIMITS);}catch{throw new TypeError('Invalid canonical zone index');}if(!object(clean)||Object.entries(clean).some(([a,b])=>!zones.includes(a)||typeof b!=='string'||!zones.includes(b)))throw new TypeError('Invalid canonical zone index');
 const snapshot=freeze(admit(pin,LIMITS));if(verify(clone(snapshot))!==true)throw new TypeError('Authority provisioning not verified');
 const handle=Object.freeze({pin:snapshot,kind:'external'});authorities.set(handle,{pin:handle.pin,query,zones:new Set(zones),aliases:freeze(clean),execution,identity,cache:new Map()});return handle;
}
export const authorityState=x=>authorities.get(x);
