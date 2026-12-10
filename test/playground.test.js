import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { request as httpRequest } from 'node:http';
import { createPlaygroundServer } from '../scripts/playground.mjs';
import { evaluateJavaScript, evaluatePython, PLAYGROUND_LIMITS, pythonStatus } from '../scripts/playground-evaluator.mjs';
import { EXAMPLES } from '../tools/playground/examples.mjs';
import { reusableValue, buildRequest, composerRequestText, composerOutputPolicyText, fieldsForOperand, stableJson, describeRequest } from '../tools/playground/model.mjs';
import { parseOutputPolicyText } from '../scripts/playground-output-policy.mjs';

const python = process.env.PYTHON || 'python3';
const third = EXAMPLES.find(item => item.id === 'one-third');
const expectedDiagnostics = { 'offset-materialize-mismatch': 'unrepresentable_result', 'offset-arithmetic-nonsingleton': 'incompatible_operand', 'offset-arithmetic-domain': 'unrepresentable_result', 'offset-unknown': 'unsupported_domain', 'offset-context': 'unsupported_domain', 'offset-domain': 'unrepresentable_result', 'anchor-period-rejected': 'incompatible_operand', 'mixed-domains': 'incompatible_comparison', 'integer-rejection': 'unrepresentable_result',
  'workspace-guard': 'resource_limit', 'division-zero': 'division_by_zero', 'rational-output': 'unrepresentable_result', 'date-partial-output': 'unrepresentable_result', 'datetime-partial-output': 'unrepresentable_result', 'clock-output-carry': 'unrepresentable_result' };

test('all playground examples execute real JavaScript and Python APIs consistently', async () => {
  assert.equal((await pythonStatus(python)).available, true);
  for (const example of EXAMPLES) {
    const text = JSON.stringify(example.request);
    const options = example.output ? { outputPolicyText: JSON.stringify(example.output) } : {};
    const js = await evaluateJavaScript(example.lane, text, options), py = await evaluatePython(example.lane, text, python, options);
    assert.equal(js.status, 'completed', example.id + ': ' + js.error); assert.equal(py.status, 'completed', example.id + ': ' + py.error);
    assert.equal(stableJson(js.result), stableJson(py.result), example.id);
    if (expectedDiagnostics[example.id]) {
      assert.equal(js.result.reason, expectedDiagnostics[example.id]); assert.ok(!Object.hasOwn(js.result, 'value'));
    } else assert.equal(js.result.outcome, 'value', example.id);
    if (example.output) {
      assert.equal(js.result.value.number.value, example.id === 'combined-sum' ? '0.3' : '0.33');
      assert.equal(js.result.metadata.steps.at(-1).step, 'materialization');
    }
  }
});

test('chaining preserves returned history and refuses failures or differing runtime responses', async () => {
  const first = await evaluateJavaScript('rational', JSON.stringify(third.request));
  const value = reusableValue([first], 'rational');
  assert.deepEqual(value.number, { category: 'exactRational', coefficient: '1', exponent: '0', denominator: '3' });
  const request = buildRequest('rational', { operation: 'quantize', left: fieldsForOperand(value),
    incrementCoefficient: '1', incrementExponent: '-2', rounding: 'half-even' });
  const rounded = await evaluateJavaScript('rational', JSON.stringify(request));
  assert.equal(rounded.result.value.history, 'approximation-declared');
  const next = buildRequest('rational', { operation: 'multiply', left: fieldsForOperand(reusableValue([rounded], 'rational')),
    right: { category: 'finiteNumber', value: '3', history: 'none-declared' } });
  const product = await evaluateJavaScript('rational', JSON.stringify(next));
  assert.equal(product.result.value.number.coefficient, '99'); assert.equal(product.result.value.history, 'approximation-declared');
  assert.equal(product.result.metadata.evaluation, 'exact-for-operands');
  assert.equal(reusableValue([first], 'finite'), null); assert.equal(reusableValue([first], 'comparison'), null);
  assert.equal(reusableValue([first, { status: 'error' }], 'rational'), null);
  assert.equal(reusableValue([{ status: 'completed', result: { outcome: 'diagnostic', reason: 'division_by_zero' } }], 'rational'), null);
  const changed = structuredClone(first); changed.result.value.history = 'approximation-declared';
  assert.equal(reusableValue([first, changed], 'rational'), null);
  value.number.coefficient = '999'; assert.equal(first.result.value.number.coefficient, '1');
});

test('composer preserves text identities and declared order, including invalid entries for API validation', () => {
  const r = buildRequest('comparison', { operation: 'compare', left: { category: 'symbol', value: ' low ' },
    right: { category: 'string', value: 'low' }, symbolMode: 'declared-order', order: ' low \n\nlow' });
  assert.equal(r.input.left.value, ' low '); assert.equal(r.input.right.category, 'string');
  assert.deepEqual(r.input.policy.symbols.declaration.order.map(x => x.value), [' low ', '', 'low']);
});

test('composer guards declaration preparation and escaped/multibyte preview size', () => {
  const fields = { operation: 'compare', left: { category: 'symbol', value: 'low' }, right: { category: 'symbol', value: 'high' },
    symbolMode: 'declared-order', order: 'low\nhigh' };
  assert.doesNotThrow(() => composerRequestText('comparison', fields, 1024));
  const original = String.prototype.split; let splits = 0;
  try {
    String.prototype.split = function(...args) { splits++; return original.apply(this, args); };
    for (const count of [50, 100]) assert.throws(() => composerRequestText('comparison', { ...fields, order: '\n'.repeat(count) }, 1024), RangeError);
    assert.equal(splits, 0);
  } finally { String.prototype.split = original; }
  for (const value of ['\u0000'.repeat(300), '😀'.repeat(200)]) {
    assert.throws(() => composerRequestText('comparison', { ...fields, symbolMode: 'string-profile', left: { category: 'string', value } }, 1024), RangeError);
  }
});

test('pre-cancelled executions return playground errors without values', async () => {
  const controller = new AbortController(); controller.abort();
  for (const pending of [evaluateJavaScript('rational', JSON.stringify(third.request), { signal: controller.signal }),
    evaluatePython('rational', JSON.stringify(third.request), python, { signal: controller.signal })]) {
    const result = await pending; assert.equal(result.status, 'error'); assert.match(result.error, /cancelled/u); assert.equal(result.result, undefined);
  }
});

test('combined policy preparation bounds escaping and rejects standalone wrapper injection', () => {
  assert.deepEqual(parseOutputPolicyText('{"family":"decimal"}'), { family: 'decimal' });
  for (const text of ['{"family":"decimal"}} , "extra": {"request":{}}', '{"family":"decimal"} {}', '{"family":"decimal","family":"integer"}', '{"family":"\ud800"}']) {
    assert.throws(() => parseOutputPolicyText(text));
  }
  for (const family of ['\u0000'.repeat(300), '😀'.repeat(300)]) {
    assert.throws(() => composerOutputPolicyText({ family, zeroSign: 'positive', outputQuantize: false }, 1024), RangeError);
  }
});

test('bounded process transport terminates timeout and oversized-output fixtures', { skip: process.platform === 'win32' || /\s/u.test(process.execPath) }, async t => {
  const folder = mkdtempSync(join(tmpdir(), 'aeonic-playground-child-')); t.after(() => rmSync(folder, { recursive: true, force: true }));
  for (const [name, source, pattern] of [
    ['timeout', 'setInterval(() => {}, 1000);', /timed out/u],
    ['large', "process.stdout.write('x'.repeat(1048577)); setInterval(() => {}, 1000);", /exceeds/u],
  ]) {
    const file = join(folder, name); writeFileSync(file, '#!' + process.execPath + '\n' + source, { mode: 0o700 });
    const result = await evaluatePython('rational', '{}', file, { timeoutMs: name === 'timeout' ? 150 : 2000 });
    assert.equal(result.status, 'error'); assert.match(result.error, pattern); assert.equal(result.result, undefined);
  }
});

async function serverFor(t, options) {
  const server = createPlaygroundServer(options);
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  t.after(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }));
  return `http://127.0.0.1:${server.address().port}`;
}
const post = (base, body, headers = {}) => fetch(base + '/api/evaluate', {
  method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body),
});

test('local server aliases load one asset set and expose only allowlisted files', async t => {
  const base = await serverFor(t, { python });
  const helper = await fetch(base + '/src/json.js');
  assert.equal(helper.status, 200); assert.match(helper.headers.get('content-type'), /text\/javascript/u);
  assert.match(await helper.text(), /export function parseStrictJson/u);
  for (const path of ['/', '/tools/playground/', '/tools/playground/index.html']) {
    const response = await fetch(base + path), html = await response.text(); assert.equal(response.status, 200);
    assert.match(response.headers.get('content-security-policy'), /frame-ancestors 'none'/u);
    for (const [, asset] of html.matchAll(/(?:src|href)="(\/tools\/playground\/[^"]+)"/gu)) assert.equal((await fetch(base + asset)).status, 200, asset);
    assert.equal((await fetch(base + path, { method: 'HEAD' })).status, 200);
  }
  for (const path of ['/package.json', '/.git/config', '/src/index.js', '/implementations/python/aeonic.py', '/tools/playground/%2e%2e%2fpackage.json']) {
    assert.equal((await fetch(base + path)).status, 404, path);
  }
  // fetch may replace a caller-supplied Host. Use raw HTTP to exercise the wire boundary.
  const rejectedHost = await new Promise((resolve, reject) => {
    const req = httpRequest(base + '/', { headers: { host: 'rebinding.invalid' } }, response => {
      response.resume(); response.on('end', () => resolve(response.statusCode));
    }); req.on('error', reject); req.end();
  });
  assert.equal(rejectedHost, 403);
});

test('HTTP ingress separates transport guards from verbatim logical diagnostics', async t => {
  const base = await serverFor(t, { python });
  const body = { lane: 'rational', runtime: 'both', requestText: JSON.stringify(third.request) };
  const ok = await post(base, body); assert.equal(ok.status, 200);
  const data = await ok.json(); assert.equal(data.runs.length, 2); assert.ok(reusableValue(data.runs, 'rational'));
  const logical = await post(base, { ...body, requestText: '{"operation":"add","operation":"divide","input":{}}' });
  for (const run of (await logical.json()).runs) assert.deepEqual(run.result, { outcome: 'diagnostic', reason: 'invalid_operand', context: { stage: 2, path: null } });
  assert.equal((await post(base, body, { origin: 'https://untrusted.invalid' })).status, 403);
  assert.equal((await post(base, body, { origin: 'null' })).status, 403);
  assert.equal((await post(base, body, { 'sec-fetch-site': 'cross-site' })).status, 403);
  assert.equal((await post(base, body, { 'content-type': 'text/plain' })).status, 415);
  assert.equal((await post(base, '{"lane":"finite","lane":"rational"}')).status, 400);
  assert.equal((await post(base, { ...body, requestText: {} })).status, 400);
  assert.equal((await post(base, { ...body, requestText: ' '.repeat(PLAYGROUND_LIMITS.maxRequestBytes + 1) })).status, 413);
  assert.equal((await post(base, ' '.repeat(PLAYGROUND_LIMITS.maxTransportBytes + 1))).status, 413);
  const wrongCapability = await post(base, { ...body, lane: 'finite' });
  for (const run of (await wrongCapability.json()).runs) assert.equal(run.result.reason, 'unsupported_operation');
});

test('Python unavailability leaves JavaScript usable without a silent fallback', async t => {
  const base = await serverFor(t, { python: '/missing-aeonic-python' });
  const info = await (await fetch(base + '/api/info')).json(); assert.equal(info.python.available, false);
  const body = { lane: 'rational', runtime: 'python', requestText: JSON.stringify(third.request) };
  assert.equal((await post(base, body)).status, 503);
  const js = await post(base, { ...body, runtime: 'javascript' }); assert.equal(js.status, 200);
  assert.equal((await js.json()).runs[0].result.outcome, 'value');
});

test('combined HTTP execution preserves stages and rejects malformed/oversized output configuration', async t => {
  const base = await serverFor(t, { python });
  const body = { lane: 'rational', runtime: 'both', requestText: JSON.stringify(third.request), outputPolicyText: '{"family":"decimal"}' };
  const response = await post(base, body); assert.equal(response.status, 200);
  for (const run of (await response.json()).runs) {
    assert.equal(run.result.reason, 'unrepresentable_result'); assert.equal(run.result.step, 'materialization');
    assert.equal(Object.hasOwn(run.result, 'value'), false);
  }
  const rounded = await post(base, { ...body, outputPolicyText: JSON.stringify(EXAMPLES.find(x => x.id === 'combined-third').output) });
  for (const run of (await rounded.json()).runs) {
    assert.equal(run.result.value.number.value, '0.33'); assert.equal(run.result.value.history, 'approximation-declared');
    assert.deepEqual(run.result.metadata.steps.map(s => s.metadata.evaluation), ['exact-for-operands', 'rounded-for-operands', 'exact-for-operands']);
  }
  assert.equal((await post(base, { ...body, lane: 'comparison' })).status, 400);
  assert.equal((await post(base, { ...body, outputPolicyText: null })).status, 400);
  assert.equal((await post(base, { ...body, outputPolicyText: ' '.repeat(16385) })).status, 413);
  assert.equal((await post(base, { ...body, outputPolicyText: '['.repeat(9) + '0' + ']'.repeat(9) })).status, 413);
  assert.equal((await post(base, { ...body, requestText: ' '.repeat(PLAYGROUND_LIMITS.maxRequestBytes - 1) })).status, 413);
  const invalid = await post(base, { ...body, outputPolicyText: '{"family":"integer","family":"decimal"}' });
  for (const run of (await invalid.json()).runs) { assert.equal(run.status, 'error'); assert.equal(run.result, undefined); }
  for (const token of ['1e400', '-0', '1e-400', '1.0000000000000001']) {
    const outputPolicyText = '{"family":"decimal","quantize":{"increment":{"category":"exactNumber","coefficient":' + token + ',"exponent":"0"},"rounding":"half-even"}}';
    const numeric = await post(base, { ...body, outputPolicyText });
    const runs = (await numeric.json()).runs;
    assert.ok(runs.every(run => run.status === 'completed'));
    assert.equal(stableJson(runs[0].result), stableJson(runs[1].result));
    assert.equal(runs[0].result.reason, 'invalid_policy'); assert.equal(runs[0].result.step, 'quantization');
  }
});

test('slow request bodies occupy bounded slots before evaluator work begins', async t => {
  const base = await serverFor(t, { python });
  const held = [];
  t.after(() => { for (const req of held) req.destroy(); });
  for (let index = 0; index < 2; index++) {
    const req = httpRequest(base + '/api/evaluate', { method: 'POST', headers: { 'content-type': 'application/json' } });
    req.on('error', () => {}); held.push(req);
    await new Promise(resolve => { req.once('socket', socket => socket.once('connect', () => { req.write('{'); resolve(); })); });
  }
  const response = await post(base, { lane: 'rational', runtime: 'javascript', requestText: JSON.stringify(third.request) });
  assert.equal(response.status, 429); assert.match((await response.json()).error, /already active/u);
});


test('temporal composer reuse carries exact ranges, origin and clamping history', async () => {
  const first = await evaluateJavaScript('temporal', JSON.stringify(EXAMPLES.find(e => e.id === 'date-month-shift').request));
  const returned = reusableValue([first], 'temporal');
  const fields = { operation: 'shift', left: fieldsForOperand(returned), unit: 'day', count: '1', granularity: 'month' };
  const text = composerRequestText('temporal', fields);
  const next = await evaluateJavaScript('temporal', text);
  assert.deepEqual(next.result.value.temporal.ranges, [{ start: '2024-03-02', end: '2024-03-30' }]);
  assert.equal(next.result.value.originGranularity, 'month');
  const clamped = await evaluateJavaScript('temporal', JSON.stringify(EXAMPLES.find(e => e.id === 'date-clamping').request));
  fields.left = fieldsForOperand(reusableValue([clamped], 'temporal'));
  const carried = await evaluateJavaScript('temporal', composerRequestText('temporal', fields));
  assert.equal(carried.result.value.history, 'clamping-declared');
  assert.equal(carried.result.metadata.clamping, 'not-applied');
  const symbol = await evaluateJavaScript('temporal', JSON.stringify(EXAMPLES.find(e => e.id === 'date-containment').request));
  assert.equal(reusableValue([symbol], 'temporal'), null);
  const mismatch = structuredClone(first); mismatch.result.value.originGranularity = 'undeclared';
  assert.equal(reusableValue([first, mismatch], 'temporal'), null);
});

test('temporal range preparation rejects two oversized row counts before split', () => {
  const original = String.prototype.split; let splits = 0;
  const fields = { operation: 'shift', left: { category: 'civilDateSet', history: 'none-declared', originGranularity: 'undeclared' }, unit: 'day', count: '1' };
  try {
    String.prototype.split = function(...args) { splits++; return original.apply(this, args); };
    for (const n of [50, 100]) assert.throws(() => composerRequestText('temporal', { ...fields, left: { ...fields.left, ranges: '\n'.repeat(n) } }, 1024), RangeError);
    assert.equal(splits, 0);
  } finally { String.prototype.split = original; }
  const parsed = buildRequest('temporal', { ...fields, left: { ...fields.left, ranges: '2024-03-01 / 2024-03-02\n' } });
  assert.equal(parsed.input.value.temporal.ranges.length, 2); // Blank entries stay visible to validation.
});

test('temporal HTTP runs both implementations and rejects numerical convenience policy', async t => {
  const base = await serverFor(t, { python });
  const body = { lane: 'temporal', runtime: 'both', requestText: JSON.stringify(EXAMPLES.find(e => e.id === 'date-month-shift').request) };
  const response = await post(base, body); assert.equal(response.status, 200);
  const data = await response.json(); assert.equal(data.runs.length, 2);
  assert.equal(stableJson(data.runs[0].result), stableJson(data.runs[1].result));
  assert.deepEqual(data.runs[0].result.value.temporal.ranges, [{ start: '2024-03-01', end: '2024-03-29' }]);
  assert.equal((await post(base, { ...body, outputPolicyText: '{"family":"decimal"}' })).status, 400);
});

test('range composer defaults to undeclared origin while preserving explicit and reused origins', async () => {
  const fields = { operation: 'relate', left: { category: 'civilDate', value: '2024-', history: 'none-declared', originGranularity: '' },
    right: { category: 'civilDateSet', ranges: '2025-01-29 / 2025-03-29', history: 'none-declared', originGranularity: '' } };
  const request = buildRequest('temporal', fields);
  assert.equal(request.input.right.originGranularity, 'undeclared');
  assert.equal(Object.hasOwn(request.input.left, 'originGranularity'), false);
  for (const origin of ['day', 'month', 'year', 'undeclared']) {
    const explicit = buildRequest('temporal', { ...fields, right: { ...fields.right, originGranularity: origin } });
    assert.equal(explicit.input.right.originGranularity, origin);
    const reused = fieldsForOperand(explicit.input.right);
    assert.equal(buildRequest('temporal', { ...fields, right: reused }).input.right.originGranularity, origin);
  }
  for (const run of [evaluateJavaScript('temporal', JSON.stringify(request)), evaluatePython('temporal', JSON.stringify(request), python)]) {
    const actual = await run; assert.equal(actual.status, 'completed');
    assert.equal(actual.result.value.value, 'disjoint');
  }
  // The composer default does not repair malformed verbatim JSON requests.
  delete request.input.right.originGranularity;
  const invalid = await evaluateJavaScript('temporal', JSON.stringify(request));
  assert.equal(invalid.result.reason, 'invalid_operand');
  assert.equal(invalid.result.context.path, '/input/right/originGranularity');
});

test('current descriptions follow edited operands and operations without predicting outcomes', () => {
  const request = structuredClone(EXAMPLES.find(e => e.id === 'date-containment').request);
  request.input.right.temporal.value = '2024-02-29';
  const relation = describeRequest('temporal', request);
  assert.match(relation, /Relate 2024- to 2024-02-29/u);
  assert.doesNotMatch(relation, /January|2024-01-01|does not compare equal|contains 2024/u);
  request.operation = 'compare';
  assert.match(describeRequest('temporal', request), /chronologically.*indeterminate/u);
  request.operation = 'equal';
  assert.match(describeRequest('temporal', request), /same civil dates/u);
  assert.equal(EXAMPLES.find(e => e.id === 'date-containment').request.input.right.temporal.value, '2024-01-01');
});

test('descriptions follow temporal/combined output policy and retain distinct operand types', () => {
  const shift = structuredClone(EXAMPLES.find(e => e.id === 'date-month-shift').request);
  shift.input.policy = { unit: 'eoy', count: '-2' };
  assert.match(describeRequest('temporal', shift), /-2 end-relative year.*year-end/u);
  const sum = EXAMPLES.find(e => e.id === 'combined-sum').request;
  assert.match(describeRequest('finite', sum, { family: 'integer' }), /materialize in the integer family/u);
  const third = EXAMPLES.find(e => e.id === 'combined-third');
  assert.match(describeRequest('rational', third.request, third.output), /quantize.*half-even.*materialize.*decimal/u);
  const mixed = describeRequest('comparison', EXAMPLES.find(e => e.id === 'mixed-domains').request);
  assert.match(mixed, /number 1.*string "1"/u);
  for (const example of EXAMPLES) {
    const description = describeRequest(example.lane, example.request, example.output);
    assert.doesNotMatch(description, /undefined|\[object Object\]|Complete the operation/u, example.id);
  }
});

test('description labels remain bounded for large text and disconnected date sets', () => {
  const left = { temporal: { category: 'civilDateSet', ranges: new Array(50000) }, history: 'clamping-declared' };
  let reads = 0;
  for (let i = 0; i < left.temporal.ranges.length; i++) Object.defineProperty(left.temporal.ranges, i, {
    get() { reads++; return { start: '2024-03-01', end: '2024-03-02' }; },
  });
  const text = describeRequest('temporal', { operation: 'relate', input: { left, right: { temporal: { category: 'civilDate', value: '😀'.repeat(100000) } } } });
  assert.equal(reads, 2); assert.ok(text.length < 600); assert.match(text, /50000 ranges/u);
  assert.equal(describeRequest('temporal', { operation: 'missing' }), 'Complete the operation and operands to describe the current request.');
});

test('date-time composer chains actual windows with both origins and histories', async () => {
  const example=EXAMPLES.find(e=>e.id==='datetime-month-shift');
  const first=await evaluateJavaScript('datetime',JSON.stringify(example.request));
  const saved=reusableValue([first],'datetime');
  const fields={operation:'shiftClock',left:fieldsForOperand(saved),amountCategory:'exactNumber',amountCoefficient:'5',amountExponent:'-1',amountHistory:'approximation-declared'};
  const request=buildRequest('datetime',fields);
  assert.equal(request.input.value.temporal.pieces.length,29);
  assert.equal(request.input.value.originDateGranularity,'month');
  assert.equal(request.input.value.originClockForm,'minute');
  const text=composerRequestText('datetime',fields);
  const js=await evaluateJavaScript('datetime',text),py=await evaluatePython('datetime',text,python);
  assert.equal(stableJson(js.result),stableJson(py.result));
  assert.equal(js.result.value.temporal.pieces[0].start,'2024-03-01T09:30:00.5');
  assert.equal(js.result.value.history.approximation,'approximation-declared');
  assert.equal(js.result.value.originClockForm,'minute');
  assert.match(describeRequest('datetime',request),/civil-coordinate seconds/u);
  const symbol=await evaluateJavaScript('datetime',JSON.stringify(EXAMPLES.find(e=>e.id==='datetime-open-boundary').request));
  assert.equal(reusableValue([symbol],'datetime'),null);
  const incomplete={...fields,left:{category:'civilDateTimeSet',pieces:'[]'}};
  assert.deepEqual(buildRequest('datetime',incomplete).input.value,{temporal:{category:'civilDateTimeSet',pieces:[]},originDateGranularity:'undeclared',originClockForm:'undeclared',history:{clamping:'none-declared',approximation:'none-declared'}});
  for(const pieces of ['['.repeat(33)+'0'+']'.repeat(33),' '.repeat(262145)]) assert.throws(()=>composerRequestText('datetime',{...fields,left:{...fields.left,pieces}}),RangeError);
  assert.throws(()=>composerRequestText('datetime',{...fields,left:{...fields.left,pieces:'[{"kind":"point","kind":"interval"}]'}}),SyntaxError);
});

test('date-time HTTP dispatch preserves independent capabilities and exact response bundles',async t=>{
  const base=await serverFor(t,{python});
  const body={lane:'datetime',runtime:'both',requestText:JSON.stringify(EXAMPLES.find(e=>e.id==='datetime-clock-carry').request)};
  const response=await post(base,body);assert.equal(response.status,200);
  const data=await response.json();assert.equal(data.runs.length,2);
  assert.equal(stableJson(data.runs[0].result),stableJson(data.runs[1].result));
  assert.equal(data.runs[0].result.value.temporal.pieces[0].at,'2024-03-02T00:00:00.1');
  assert.equal((await post(base,{...body,outputPolicyText:'{"family":"decimal"}'})).status,400);
});

test('clock composer and reuse preserve days, single history and undeclared derived origin', async () => {
  const example=EXAMPLES.find(e=>e.id==='clock-midnight');
  const run=await evaluateJavaScript('clock',JSON.stringify(example.request));
  const value=reusableValue([run],'clock');assert.equal(value.temporal.pieces[0].at.day,'1');
  const fields=fieldsForOperand(value);assert.equal(fields.originClockForm,'second');assert.equal(fields.history,'none-declared');
  const next=buildRequest('clock',{operation:'shiftClock',left:fields,amountValue:'-7200'});
  assert.ok(!Object.hasOwn(next.input.value,'originDateGranularity'));
  assert.equal((await evaluateJavaScript('clock',JSON.stringify(next))).result.value.temporal.pieces[0].at.day,'0');
  const undeclared=buildRequest('clock',{operation:'equal',left:{...fields,originClockForm:''},right:{category:'civilClock',value:'01:30:00'}});
  assert.equal(undeclared.input.left.originClockForm,'undeclared');
  assert.equal(reusableValue([{status:'completed',result:{outcome:'value',value:{category:'symbol',value:'equal'}}}],'clock'),null);
  assert.match(describeRequest('clock',example.request),/relative-day carry/u);
  assert.match(describeRequest('clock',next),/day 1/u);
});

test('clock HTTP dispatch calls both real APIs and rejects numerical output policies', async t => {
  const base=await serverFor(t,{python});
  const q=EXAMPLES.find(e=>e.id==='clock-minute').request;
  const response=await post(base,{lane:'clock',runtime:'both',requestText:JSON.stringify(q)});
  assert.equal(response.status,200);const body=await response.json();assert.equal(body.runs.length,2);
  assert.deepEqual(body.runs[0].result,body.runs[1].result);assert.equal(body.runs[0].result.value.temporal.pieces[0].end.day,'1');
  assert.equal((await post(base,{lane:'clock',runtime:'both',requestText:JSON.stringify(q),outputPolicyText:'{"family":"decimal"}'})).status,400);
});

test('anchoring composer and actual cross-lane chain retain complete histories and profiles', async () => {
  const example=EXAMPLES.find(e=>e.id==='anchor-metadata');
  const fields={operation:'anchor',left:fieldsForOperand(example.request.input.anchor),right:fieldsForOperand(example.request.input.clock)};
  const q=buildRequest('anchor',fields);assert.deepEqual(q,example.request);
  assert.match(describeRequest('anchor',q),/2024-02-28/u);assert.match(describeRequest('anchor',q),/day 1/u);
  const run=await evaluateJavaScript('anchor',JSON.stringify(q)),value=reusableValue([run],'anchor');
  const next=buildRequest('datetime',{operation:'shiftClock',left:fieldsForOperand(value),amountValue:'0'});
  assert.equal(next.input.context.profile,'aeonic.operations.temporal.civil-datetime.v1');assert.deepEqual(next.input.value,value);
  const evaluated=await evaluateJavaScript('datetime',JSON.stringify(next));assert.deepEqual(evaluated.result.value.history,value.history);
  assert.equal(evaluated.result.value.temporal.pieces[0].at,'2024-02-29T01:30:00');
  const undeclared=buildRequest('anchor',{...fields,right:{...fields.right,originClockForm:''}});
  assert.equal(undeclared.input.clock.originClockForm,'undeclared');
});

test('anchoring HTTP runs both implementations with its own profile and rejects output policies', async t => {
  const base=await serverFor(t,{python}),q=EXAMPLES.find(e=>e.id==='anchor-leap-carry').request;
  const response=await post(base,{lane:'anchor',runtime:'both',requestText:JSON.stringify(q)});
  assert.equal(response.status,200);const body=await response.json();assert.equal(body.runs.length,2);
  assert.deepEqual(body.runs[0].result,body.runs[1].result);assert.equal(body.runs[0].result.value.temporal.pieces[0].at,'2024-02-29T01:30:00');
  assert.equal((await post(base,{lane:'anchor',runtime:'both',requestText:JSON.stringify(q),outputPolicyText:'{"family":"decimal"}'})).status,400);
});

test('known-offset composer chains retain the full frame, histories and original claim without indentation expansion', async () => {
  const pieces = Array.from({ length: 320 }, (_, i) => {
    const start = 9 * 3600 + i * 120, at = n => `2024-03-01T${String(Math.floor(n / 3600)).padStart(2, '0')}:${String(Math.floor(n / 60) % 60).padStart(2, '0')}:00`;
    return { kind: 'interval', start: at(start), end: at(start + 60), includeStart: true, includeEnd: false };
  });
  const bundle = { temporal: { category: 'knownOffsetDateTimeSet', offset: 'Z', pieces }, originalOffset: '+01:00',
    originDateGranularity: 'month', originClockForm: 'minute', history: { clamping: 'clamping-declared', approximation: 'approximation-declared' } };
  const fields = { operation: 'convert', left: fieldsForOperand(bundle), destinationOffset: '+02:00' };
  const text = composerRequestText('offset', fields);
  assert.ok(Buffer.byteLength(text) < 65536); assert.ok(Buffer.byteLength(JSON.stringify(JSON.parse(text), null, 2)) > 65536);
  for (const evaluate of [r => evaluateJavaScript('offset', r), r => evaluatePython('offset', r, python)]) {
    const result = await evaluate(text); assert.equal(result.status, 'completed', result.error); assert.equal(result.result.outcome, 'value');
    const value = reusableValue([result], 'offset'); assert.equal(value.temporal.pieces.length, 320); assert.equal(value.originalOffset, '+01:00');
    assert.deepEqual(value.history, bundle.history); assert.equal(value.originDateGranularity, 'month');
    const next = await evaluate(composerRequestText('offset', { operation: 'convert', left: fieldsForOperand(value), destinationOffset: 'Z' }));
    assert.deepEqual(next.result.value.temporal, bundle.temporal); assert.equal(next.result.value.originalOffset, '+01:00');
  }
});

test('known-offset descriptions track the selected frame and relation operands', () => {
  const base = EXAMPLES.find(e => e.id === 'offset-convert').request;
  const next = structuredClone(base); next.input.policy.destinationOffset = '-05:00';
  assert.match(describeRequest('offset', next), /-05:00/); assert.doesNotMatch(describeRequest('offset', next), /\+02:00/);
  const relation = EXAMPLES.find(e => e.id === 'offset-cross-equal').request;
  assert.match(describeRequest('offset', relation), /09:00:00Z/);
});

test('known-offset sizing ignores hidden frame and destination fields but budgets active controls', () => {
  const hidden = 'x'.repeat(262145);
  const left = fieldsForOperand({ temporal: { category: 'knownOffsetDateTime', value: '2024-03-01T09:30Z' } });
  const right = structuredClone(left);
  for (const operation of ['convert', 'equal', 'compare', 'relate']) {
    const clean = { operation, left, right, destinationOffset: '+01:00' };
    const expected = composerRequestText('offset', clean), limit = Buffer.byteLength(expected);
    const retained = { ...clean, left: { ...left, offset: hidden, originalOffset: hidden, pieces: hidden }, right: { ...right, offset: hidden, originalOffset: hidden, pieces: hidden } };
    if (operation !== 'convert') retained.destinationOffset = hidden;
    assert.equal(composerRequestText('offset', retained, limit), expected);
  }
  assert.throws(() => composerRequestText('offset', { operation: 'convert', left, destinationOffset: hidden }), RangeError);
  const derived = fieldsForOperand({ temporal: { category: 'knownOffsetDateTimeSet', offset: 'Z', pieces: [] } });
  for (const field of ['offset', 'originalOffset', 'pieces']) {
    assert.throws(() => composerRequestText('offset', { operation: 'convert', left: { ...derived, [field]: hidden } }), RangeError);
  }
});

test('known-offset HTTP dispatch uses both real APIs and rejects Number output policies', async t => {
  const base = await serverFor(t, { python }), q = EXAMPLES.find(e => e.id === 'offset-convert').request;
  const response = await post(base, { lane: 'offset', runtime: 'both', requestText: JSON.stringify(q) });
  assert.equal(response.status, 200); const body = await response.json(); assert.deepEqual(body.runs[0].result, body.runs[1].result);
  assert.equal(body.runs[0].result.value.temporal.offset, '+02:00'); assert.equal(body.runs[0].result.value.originalOffset, '+01:00');
  assert.equal((await post(base, { lane: 'offset', runtime: 'both', requestText: JSON.stringify(q), outputPolicyText: '{"family":"decimal"}' })).status, 400);
});

test('offset arithmetic composer preserves bundles and reuses differences as exact amounts', async () => {
  const sample = EXAMPLES.find(e => e.id === 'offset-arithmetic-difference');
  const difference = await evaluateJavaScript('offsetArithmetic', JSON.stringify(sample.request));
  assert.equal(difference.result.value.number.coefficient, '125');
  const value = reusableValue([difference], 'offsetArithmetic');
  const q = { operation: 'shiftClock', left: fieldsForOperand(sample.request.input.right),
    amountCategory: value.number.category, amountCoefficient: value.number.coefficient,
    amountExponent: value.number.exponent, amountHistory: value.history };
  const composed = composerRequestText('offsetArithmetic', q);
  assert.deepEqual(JSON.parse(composed).input.amount, value);
  for (const evaluate of [text => evaluateJavaScript('offsetArithmetic', text), text => evaluatePython('offsetArithmetic', text, python)]) {
    const result = await evaluate(composed); assert.equal(result.status, 'completed');
    assert.equal(result.result.value.temporal.pieces[0].at, '2024-03-01T09:00:00.125');
    assert.equal(result.result.value.temporal.offset, 'Z');
  }
});

test('offset arithmetic sizing ignores hidden controls and retains compact wide bundles', () => {
  const hidden = 'x'.repeat(262145), value = fieldsForOperand({ temporal: { category: 'knownOffsetDateTime', value: '2024-03-01T09:00:00Z' } });
  const clean = { operation: 'shiftClock', left: value, amountCategory: 'finiteNumber', amountValue: '0.2' };
  const expected = composerRequestText('offsetArithmetic', clean);
  assert.equal(composerRequestText('offsetArithmetic', { ...clean, destinationOffset: hidden,
    left: { ...value, offset: hidden, originalOffset: hidden, pieces: hidden }, right: { value: hidden }, amountCoefficient: hidden, amountExponent: hidden }, Buffer.byteLength(expected)), expected);
  const pieces = Array.from({ length: 320 }, (_, i) => ({ kind: 'interval', start: `2024-03-01T${String(i / 3600 | 0).padStart(2, '0')}:${String(i / 60 % 60 | 0).padStart(2, '0')}:${String(i % 60).padStart(2, '0')}.1`, end: `2024-03-01T${String(i / 3600 | 0).padStart(2, '0')}:${String(i / 60 % 60 | 0).padStart(2, '0')}:${String(i % 60).padStart(2, '0')}.2`, includeStart: true, includeEnd: false }));
  const bundle = { temporal: { category: 'knownOffsetDateTimeSet', offset: '+01:00', pieces }, originalOffset: 'Z', originDateGranularity: 'undeclared', originClockForm: 'minute', history: { clamping: 'clamping-declared', approximation: 'none-declared' } };
  const wide = composerRequestText('offsetArithmetic', { ...clean, left: fieldsForOperand(bundle) });
  assert.ok(Buffer.byteLength(wide) < 65536); assert.equal(JSON.parse(wide).input.value.temporal.pieces.length, 320);
  assert.ok(Buffer.byteLength(JSON.stringify(JSON.parse(wide), null, 2)) > 65536);
});

test('offset arithmetic descriptions follow current inputs and real HTTP dispatch rejects output policies', async t => {
  const base = await serverFor(t, { python }), q = structuredClone(EXAMPLES.find(e => e.id === 'offset-arithmetic-shift').request);
  q.input.amount.number.value = '-2.5';
  assert.match(describeRequest('offsetArithmetic', q), /-2\.5/);
  assert.match(describeRequest('offsetArithmetic', q), /current offset frame/);
  assert.match(describeRequest('offsetArithmetic', q), /2024-03-01T23:59:59\.9\+01:00/u);
  const response = await post(base, { lane: 'offsetArithmetic', runtime: 'both', requestText: JSON.stringify(q) });
  assert.equal(response.status, 200); const data = await response.json();
  assert.deepEqual(data.runs[0].result, data.runs[1].result); assert.equal(data.runs[0].result.value.temporal.offset, '+01:00');
  assert.equal((await post(base, { lane: 'offsetArithmetic', runtime: 'both', requestText: JSON.stringify(q), outputPolicyText: '{"family":"decimal"}' })).status, 400);
});

test('offset materialization uses exact bundles on both HTTP providers and preserves them for continuations', async t => {
  const base = await serverFor(t, { python });
  const example = EXAMPLES.find(e => e.id === 'offset-materialize-fraction');
  const response = await post(base, { lane: 'offsetMaterialization', runtime: 'both', requestText: JSON.stringify(example.request) });
  assert.equal(response.status, 200);
  const runs = (await response.json()).runs, saved = reusableValue(runs, 'offsetMaterialization');
  assert.equal(runs[0].result.literal, '2024-03-01T09:30:00.1+00:00');
  assert.equal(saved.originalOffset, '+00:00'); assert.equal(saved.history.approximation, 'approximation-declared');
  const fields = { operation: 'materialize', left: fieldsForOperand(saved), granularity: 'day', clockForm: 'second' };
  const compact = composerRequestText('offsetMaterialization', fields);
  assert.deepEqual(JSON.parse(compact).input.value, saved);
  assert.equal(compact.includes('\n'), false);
  assert.match(describeRequest('offsetMaterialization', JSON.parse(compact)), /day date and second clock/);
  const oversizedHidden = { ...fields, destinationOffset: 'x'.repeat(262145), family: 'x'.repeat(262145), right: { value: 'x'.repeat(262145) } };
  assert.equal(composerRequestText('offsetMaterialization', oversizedHidden), compact);
  const next = await post(base, { lane: 'offsetMaterialization', runtime: 'both', requestText: compact });
  assert.deepEqual((await next.json()).runs.map(r => r.result), runs.map(r => r.result));
  assert.equal((await post(base, { lane: 'offsetMaterialization', runtime: 'both', requestText: compact, outputPolicyText: '{}' })).status, 400);
});
