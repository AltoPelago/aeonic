import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { runWtcPlaygroundProgram } from '../scripts/wtc-playground-program.mjs';
import { createPlaygroundServer } from '../scripts/playground.mjs';
const B='aeonic.operations.temporal.wtc.v1',P='aeon.wtc.zone-resolution.v1';
const request={binding:B,profile:P,operation:'resolve',input:{claim:{datatype:'wtc',text:'2024-03-31T02:30:00&Test/Shift'}}};
function program(){const first={requestText:JSON.stringify(request),source:null};const a=runWtcPlaygroundProgram(JSON.stringify({steps:[first]})).steps[0].result.assessment;const second={requestText:JSON.stringify({binding:B,profile:P,operation:'materializeGap',input:{assessment:a},outputPolicy:{action:'null',nullType:'datetime',reason:'zone_gap'}}),source:0};const out=runWtcPlaygroundProgram(JSON.stringify({steps:[first,second]})).steps[1].result;const m={record:'materialization.v1',...Object.fromEntries(['assessment','target','outputPolicy','transformations','losses'].map(k=>[k,out[k]]))};const third={requestText:JSON.stringify({binding:B,profile:P,operation:'export',input:{materialization:m},outputPolicy:{mode:'preserve-null'}}),source:1};return {steps:[first,second,third]};}
test('playground chains real null authorization and refuses edited records',()=>{const p=program(),out=runWtcPlaygroundProgram(JSON.stringify(p));assert.equal(out.steps[2].result.target.kind,'typedNull');assert.equal(out.steps[2].state.receipt,'reused');assert.equal(out.steps[2].result.work.authority,'0');const edited=JSON.parse(p.steps[2].requestText);edited.input.materialization.target.reason='edited';p.steps[2].requestText=JSON.stringify(edited);assert.equal(runWtcPlaygroundProgram(JSON.stringify(p)).steps[2].result.outcome,'failure');});
test('playground does not recognize wire-declared trust recipes',()=>{const p=program();p.steps[0].trust='recognized';assert.throws(()=>runWtcPlaygroundProgram(JSON.stringify(p)),TypeError);const q=program();delete q.steps[2].source;assert.equal(runWtcPlaygroundProgram(JSON.stringify(q)).steps[2].result.reason,'assessment_context_mismatch');});
test('program limits and source references are guarded',()=>{assert.throws(()=>runWtcPlaygroundProgram(JSON.stringify({steps:Array(9).fill({requestText:'{}'})})),TypeError);assert.throws(()=>runWtcPlaygroundProgram(JSON.stringify({steps:[{requestText:'{}',source:0}]})),TypeError);});
test('loopback endpoint runs the complete program through both actual providers',async t=>{const server=createPlaygroundServer({python:process.env.AEONIC_TEST_PYTHON??'python3'});server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>new Promise(resolve=>server.close(resolve)));const base=`http://127.0.0.1:${server.address().port}`;const page=await fetch(base+'/tools/playground/wtc.html');assert.equal(page.status,200);const html=await page.text();assert.match(html,/Synthetic demonstration authority/);assert.match(html,/Use 1, 0 or -1/);const response=await fetch(base+'/api/evaluate',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({lane:'wtc',runtime:'both',requestText:JSON.stringify(program())})});assert.equal(response.status,200);const body=await response.json();assert.equal(body.runs.length,2);for(const run of body.runs){assert.equal(run.status,'completed',run.error);assert.equal(run.result.steps[2].result.target.kind,'typedNull');}assert.deepEqual(body.runs[0].result,body.runs[1].result);const denied=await fetch(base+'/api/evaluate',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({lane:'wtc',runtime:'both',requestText:JSON.stringify({steps:[{requestText:'{}',trust:'recognized'}]})})});assert.equal(denied.status,200);for(const run of (await denied.json()).runs)assert.equal(run.status,'error');});

test('civil-day programs carry only claims into a fresh assessment', async t => {
  const server=createPlaygroundServer({python:process.env.AEONIC_TEST_PYTHON??'python3'});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const shift={civilDay:true,requestText:JSON.stringify({
    binding:'aeonic.operations.temporal.wtc-civil-day.v1',operation:'shiftCivilDay',
    input:{claim:{datatype:'wtc',text:'2024-03-30T02:30:00.2500+01:00&Test/Shift'}},
    policy:{profile:'aeon.wtc.civil-day.v1',count:'1'}
  })};
  async function run(steps){
    const response=await fetch('http://127.0.0.1:'+server.address().port+'/api/evaluate',{
      method:'POST',headers:{'content-type':'application/json'},
      body:JSON.stringify({lane:'wtc',runtime:'both',requestText:JSON.stringify({steps})})
    });
    const {runs}=await response.json();
    for(const row of runs)assert.equal(row.status,'completed',row.error);
    assert.deepEqual(runs[0].result,runs[1].result);
    return runs[0].result;
  }
  const first=await run([shift]);
  assert.equal(first.authority,null);
  assert.equal(first.steps[0].state,null);
  const claim=first.steps[0].result.derivedClaim;
  assert.equal(claim.text,'2024-03-31T02:30:00.2500&Test/Shift');
  const assess={requestText:JSON.stringify({...request,input:{claim}})};
  const next=await run([shift,assess]);
  assert.deepEqual(next.steps[1].result.assessment.zoneMapping.candidates,[]);
  assert.throws(()=>runWtcPlaygroundProgram(JSON.stringify({steps:[shift,{...assess,source:0}]})),TypeError);
});
