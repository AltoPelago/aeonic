import { LANES, ROUNDING_MODES, UNARY, composerRequestText, composerOutputPolicyText, fieldsForOperand, reusableValue, stableJson, displayNumber, displayTemporal, describeRequest } from './model.mjs';
import { EXAMPLES } from './examples.mjs';
import { parseStrictJson, exceedsJsonDepth } from '../../src/json.js';

const $ = id => document.getElementById(id);
const state = { lane: 'comparison', mode: 'compose', jsonDirty: false, outputDirty: false, serial: 0, running: false, controller: null, value: null, runs: [] };
const categories = { knownOffsetDateTime: 'AEON known-offset date-time', knownOffsetDateTimeSet: 'Exact known-offset points and intervals', civilClock: 'AEON clock', civilClockSet: 'Exact clock points and intervals', civilDateTime: 'AEON date-time', civilDateTimeSet: 'Exact points and intervals', civilDate: 'AEON date', civilDateSet: 'Exact date ranges', finiteNumber: 'Number', string: 'String', boolean: 'Boolean', symbol: 'Symbol', exactNumber: 'Derived decimal', exactRational: 'Derived rational' };
const operands = {};
for (const key of ['left', 'right']) {
  const node = $('operand-template').content.cloneNode(true);
  $(`${key}-operand`).append(node);
  operands[key] = $(`${key}-operand`).querySelector('fieldset');
  operands[key].querySelector('.reuse').addEventListener('click', () => reuse(key));
}
for (const mode of ROUNDING_MODES) $('rounding').add(new Option(mode, mode));

function operandFields(key) {
  const box = operands[key], fields = {};
  for (const element of box.querySelectorAll('[name]')) fields[element.name] = element.value;
  if (fields.category === 'boolean') fields.value = fields.boolean;
  return fields;
}
function setOperand(key, fields) {
  for (const element of operands[key].querySelectorAll('[name]')) {
    if (Object.hasOwn(fields, element.name)) element.value = fields[element.name];
  }
  if (fields.category === 'boolean') operands[key].querySelector('[name=boolean]').value = fields.value;
}
function formFields() {
  return { operation: $('operation').value, destinationOffset: $('destination-offset').value, left: operandFields('left'), right: operandFields('right'),
    symbolMode: $('symbol-mode').value, order: $('symbol-order').value, incrementCoefficient: $('increment-coefficient').value,
    incrementExponent: $('increment-exponent').value, rounding: $('rounding').value, family: $('family').value, zeroSign: $('zero-sign').value,
    outputQuantize: $('output-quantize').checked, unit: $('temporal-unit').value, count: $('temporal-count').value, granularity: $('temporal-granularity').value, clockForm: $('datetime-clock-form').value,
    amountCategory: $('amount-category').value, amountValue: $('amount-value').value, amountCoefficient: $('amount-coefficient').value, amountExponent: $('amount-exponent').value, amountHistory: $('amount-history').value };
}
function composedText() { return composerRequestText(state.lane, formFields()); }
function requestText() { return state.mode === 'json' ? $('request-json').value : composedText(); }
function combined() { return ['finite', 'rational'].includes(state.lane) && $('result-mode').value === 'materialized'; }
function outputText() { return state.mode === 'json' ? $('output-policy-json').value : composerOutputPolicyText(formFields()); }
function updateDescription(composed) {
  const text = state.mode === 'json' ? $('request-json').value : composed;
  const bounded = (value, bytes, depth) => typeof value === 'string' && value.length <= bytes
    && new TextEncoder().encode(value).length <= bytes && !exceedsJsonDepth(value, depth);
  if (!bounded(text, 262144, 32)) {
    $('operation-description').textContent = 'The current request is incomplete or exceeds the preview text/depth allowance.';
    return;
  }
  try {
    let output;
    if (combined()) {
      const value = outputText();
      if (!bounded(value, 16384, 8)) throw new RangeError('Output policy preview allowance');
      output = parseStrictJson(value);
    }
    $('operation-description').textContent = describeRequest(state.lane, parseStrictJson(text), output);
  } catch {
    $('operation-description').textContent = 'Request or output-policy JSON is incomplete or invalid. Complete it to describe the current operation.';
  }
}
function updateForm() {
  const known = ['offsetMaterialization', 'offset', 'offsetArithmetic'].includes(state.lane), unary = UNARY.has($('operation').value), clock = state.lane === 'clock', anchoring = state.lane === 'anchor', datetime = state.lane === 'datetime' || known, temporal = ['offsetMaterialization', 'temporal', 'datetime', 'clock'].includes(state.lane);
  $('right-operand').hidden = unary;
  for (const key of ['left', 'right']) {
    const box = operands[key], category = box.querySelector('[name=category]').value, derived = category.startsWith('exact');
    const clockOperand = clock || anchoring && key === 'right';
    box.querySelector('legend').textContent = anchoring ? key === 'left' ? 'Anchor date' : 'Clock' : key === 'left' ? unary ? 'Value' : 'Left operand' : 'Right operand';
    box.querySelector('[data-field=value]').hidden = derived || category === 'boolean' || ['knownOffsetDateTimeSet', 'civilDateSet', 'civilDateTimeSet', 'civilClockSet'].includes(category);
    box.querySelector('[data-field=boolean]').hidden = category !== 'boolean';
    box.querySelector('[data-field=derived]').hidden = !derived;
    box.querySelector('[data-field=denominator]').hidden = category !== 'exactRational';
    box.querySelector('[data-field=ranges]').hidden = category !== 'civilDateSet';
    box.querySelector('[data-field=origin]').hidden = !(state.lane === 'temporal' || anchoring && key === 'left');
    box.querySelector('[data-field=pieces]').hidden = !['knownOffsetDateTimeSet', 'civilDateTimeSet', 'civilClockSet'].includes(category);
    box.querySelector('[data-field=known-frame]').hidden = !known || category !== 'knownOffsetDateTimeSet';
    box.querySelector('[data-field=datetime-origin]').hidden = !(datetime || clockOperand);
    box.querySelector('[data-field=datetime-date-origin]').hidden = !datetime;
    box.querySelector('[data-field=datetime-history]').hidden = !datetime;
    for (const name of ['originDateGranularity', 'originClockForm']) {
      const select = box.querySelector(`[name=${name}]`), selected = select.value, infer = select.querySelector('option[value=""]');
      if (['knownOffsetDateTimeSet', 'civilDateTimeSet', 'civilClockSet'].includes(category)) { infer?.remove(); select.value = selected || 'undeclared'; }
      else if (!infer) { select.prepend(new Option(clockOperand ? 'Infer from authored clock' : 'Infer from authored date-time', '')); select.value = selected; }
    }
    const clockInfer = box.querySelector('[name=originClockForm] option[value=""]');
    if (clockInfer) clockInfer.textContent = clockOperand ? 'Infer from authored clock' : 'Infer from authored date-time';
    const origin = box.querySelector('[name=originGranularity]'), selectedOrigin = origin.value;
    const infer = origin.querySelector('option[value=""]');
    if (category === 'civilDateSet') {
      infer?.remove();
      origin.value = selectedOrigin || 'undeclared';
    } else if (!infer) {
      origin.prepend(new Option('Infer from authored date', ''));
      origin.value = selectedOrigin;
    }
    box.querySelector('.history-label').textContent = (temporal && !clock || anchoring && key === 'left') ? 'Prior clamping' : 'Prior approximation';
    box.querySelector('[data-field=history]').hidden = ['comparison', 'datetime', 'offsetMaterialization', 'offset', 'offsetArithmetic'].includes(state.lane);
    box.querySelector('.reuse').hidden = state.lane === 'comparison' || anchoring;
    box.querySelector('.reuse').disabled = !state.value || state.running || state.lane === 'offsetArithmetic' && !state.value.temporal;
  }
  $('offset-options').hidden = !known || $('operation').value !== 'convert';
  $('symbol-options').hidden = state.lane !== 'comparison';
  $('order-field').hidden = $('symbol-mode').value !== 'declared-order';
  $('result-mode-field').hidden = !['finite', 'rational'].includes(state.lane);
  $('output-quantize-field').hidden = !combined() || state.lane !== 'rational' || state.mode !== 'compose';
  $('quantize-options').hidden = $('operation').value !== 'quantize' && !(combined() && $('output-quantize').checked);
  $('materialize-options').hidden = temporal || ($('operation').value !== 'materialize' && !combined());
  $('temporal-policy-title').textContent = state.lane === 'offsetMaterialization' ? 'Output form' : clock ? 'Clock form' : 'Calendar policy';
  $('temporal-policy-note').textContent = state.lane === 'offsetMaterialization' ? 'Select date and clock forms. The complete extent must match exactly; offset conversion is separate.' : clock ? 'Stepping requires one exact complete clock form. Materialization also requires its start on day 0; day displacement is never discarded.' : 'Shifts act on every possible date. Stepping and materialization require exactly one complete selected period.';
  $('temporal-options').hidden = !temporal || !unary || $('operation').value === 'shiftClock';
  $('clock-shift-options').hidden = !(datetime || clock) || $('operation').value !== 'shiftClock';
  $('amount-value-field').hidden = $('amount-category').value !== 'finiteNumber';
  $('amount-derived-fields').hidden = $('amount-category').value !== 'exactNumber';
  $('datetime-clock-form-field').hidden = !(datetime || clock) || !['step', 'materialize'].includes($('operation').value);
  $('temporal-unit-field').hidden = $('operation').value !== 'shift';
  $('temporal-count-field').hidden = !['shift', 'step'].includes($('operation').value);
  $('temporal-granularity-field').hidden = clock || $('operation').value === 'shift';
  $('generated-output-policy').hidden = !combined(); $('output-policy-editor').hidden = !combined();
  let composed;
  try { composed = composedText(); $('generated-request').textContent = composed; }
  catch (error) { $('generated-request').textContent = error.message; }
  try { $('output-policy-preview').textContent = composerOutputPolicyText(formFields()); }
  catch (error) { $('output-policy-preview').textContent = error.message; }
  updateDescription(composed);
  $('composer-form').hidden = state.mode !== 'compose'; $('json-input').hidden = state.mode !== 'json';
  $('compose-mode').setAttribute('aria-pressed', String(state.mode === 'compose'));
  $('json-mode').setAttribute('aria-pressed', String(state.mode === 'json'));
  $('chain-actions').hidden = !state.value || state.running;
  $('materialize-result').hidden = anchoring || known && !state.value?.temporal;
  $('convert-result').hidden = !known || !state.value?.temporal;
  $('anchor-result').hidden = !['clock', 'temporal'].includes(state.lane);
  $('datetime-result').hidden = !anchoring;
  $('quantize-result').hidden = state.lane !== 'rational';
  $('clock-shift-result').hidden = !(datetime || clock) || known && !state.value?.temporal;
  $('clock-shift-result').textContent = known ? 'Shift coordinate result' : 'Shift clock result';
  $('offset-amount-result').hidden = state.lane !== 'offsetArithmetic' || !state.value?.number;
  $('offset-number-result').hidden = state.lane !== 'offsetArithmetic' || !state.value?.number;
  $('shift-result').hidden = !temporal || clock || known; $('step-result').hidden = !temporal || known;
}
function setBusy(busy) {
  state.running = busy; $('run').disabled = busy; $('cancel').hidden = !busy;
  document.querySelector('.result-panel').setAttribute('aria-busy', String(busy)); updateForm();
}
function clearResults(message = 'Run an operation to see its value or diagnostic.') {
  state.value = null; state.runs = [];
  $('results').replaceChildren(); $('raw-result').hidden = true; $('executed-request').hidden = true;
  $('agreement').hidden = true; $('result-state').textContent = message; $('result-state').dataset.stale = 'false';
}
function edited() {
  if (state.running) {
    state.controller?.abort(); state.serial++; setBusy(false);
    $('result-state').textContent = 'Inputs changed. Run the operation again.';
  }
  $('run-state').textContent = 'Ready · inputs changed';
  if (state.runs.length) { $('result-state').textContent = 'Previous run · inputs have changed.'; $('result-state').dataset.stale = 'true'; }
  updateForm();
}
function chooseMode(mode) {
  if (mode === 'json' && !state.jsonDirty) {
    try { $('request-json').value = composedText(); }
    catch (error) { $('run-state').textContent = error.message; return; }
  }
  if (mode === 'json' && !state.outputDirty) {
    try { $('output-policy-json').value = composerOutputPolicyText(formFields()); }
    catch (error) { $('run-state').textContent = error.message; return; }
  }
  state.mode = mode; edited();
}
function reuse(key, operation) {
  if (!state.value || state.running) return;
  const saved = structuredClone(state.value);
  state.mode = 'compose';
  if (operation) $('operation').value = operation;
  setOperand(key, fieldsForOperand(saved)); edited();
  operands[key].querySelector('[name=category]').focus();
}
function loadExample(example) {
  state.controller?.abort(); state.serial++; state.lane = example.lane; state.mode = 'compose'; state.jsonDirty = false; state.outputDirty = false;
  $('result-mode').value = example.output ? 'materialized' : 'exact'; $('output-quantize').checked = Boolean(example.output?.quantize);
  clearResults();
  for (const button of document.querySelectorAll('[data-lane]')) button.setAttribute('aria-pressed', String(button.dataset.lane === state.lane));
  $('lane-status').textContent = LANES[state.lane].status; $('lane-status').dataset.working = String(LANES[state.lane].status.startsWith('Working'));
  $('profile').textContent = LANES[state.lane].profile;
  $('operation').replaceChildren(...LANES[state.lane].operations.map(value => new Option(value[0].toUpperCase() + value.slice(1), value)));
  const allowed = ['offsetMaterialization', 'offset', 'offsetArithmetic'].includes(state.lane) ? ['knownOffsetDateTime', 'knownOffsetDateTimeSet'] : state.lane === 'clock' ? ['civilClock', 'civilClockSet'] : state.lane === 'datetime' ? ['civilDateTime', 'civilDateTimeSet'] : state.lane === 'temporal' ? ['civilDate', 'civilDateSet'] : state.lane === 'comparison' ? ['finiteNumber', 'string', 'boolean', 'symbol']
    : state.lane === 'finite' ? ['finiteNumber', 'exactNumber'] : ['finiteNumber', 'exactNumber', 'exactRational'];
  for (const key of ['left', 'right']) {
    operands[key].querySelector('[name=category]').replaceChildren(...(state.lane === 'anchor' ? key === 'left' ? ['civilDate', 'civilDateSet'] : ['civilClock', 'civilClockSet'] : allowed).map(value => new Option(categories[value], value)));
    operands[key].querySelector('[name=history]').replaceChildren(new Option('None declared', 'none-declared'), new Option('Declared', (state.lane === 'temporal' || state.lane === 'anchor' && key === 'left') ? 'clamping-declared' : 'approximation-declared'));
    setOperand(key, { category: ['offsetMaterialization', 'offset', 'offsetArithmetic'].includes(state.lane) ? 'knownOffsetDateTime' : state.lane === 'clock' ? 'civilClock' : state.lane === 'datetime' ? 'civilDateTime' : state.lane === 'temporal' ? 'civilDate' : 'finiteNumber', value: ['offsetMaterialization', 'offset', 'offsetArithmetic'].includes(state.lane) ? '2024-03-01T09:30+01:00' : state.lane === 'clock' ? '23:30:00' : state.lane === 'datetime' ? '2024-02T09:30' : state.lane === 'temporal' ? '2024-02' : '3', coefficient: '1', exponent: '0', denominator: '3', history: 'none-declared', ranges: '', originGranularity: '', pieces: '[]', offset: 'Z', originalOffset: 'undeclared', originDateGranularity: '', originClockForm: '', clampingHistory: 'none-declared', approximationHistory: 'none-declared' });
  }
  const { operation, input } = example.request, policy = input.policy ?? {};
  $('operation').value = operation;
  $('destination-offset').value = policy.destinationOffset ?? 'Z';
  setOperand('left', fieldsForOperand(state.lane === 'anchor' ? input.anchor : UNARY.has(operation) ? input.value : input.left, state.lane === 'comparison'));
  if (state.lane === 'anchor') setOperand('right', fieldsForOperand(input.clock));
  if (input.right) setOperand('right', fieldsForOperand(input.right, state.lane === 'comparison'));
  $('temporal-unit').value = policy.unit ?? 'month'; $('temporal-count').value = policy.count ?? '1'; $('temporal-granularity').value = policy.dateGranularity ?? policy.granularity ?? 'month';
  $('datetime-clock-form').value = policy.clockForm ?? 'minute';
  const amount = fieldsForOperand(input.amount ?? { number: { category: 'finiteNumber', value: '0.2' }, history: 'none-declared' });
  for (const [id, field] of [['amount-category', 'category'], ['amount-value', 'value'], ['amount-coefficient', 'coefficient'], ['amount-exponent', 'exponent'], ['amount-history', 'history']]) $(id).value = amount[field];
  $('aside-note-title').textContent = ['offsetMaterialization', 'offset', 'offsetArithmetic', 'temporal', 'datetime', 'clock', 'anchor'].includes(state.lane) ? 'Precise possibilities' : 'Two stages';
  $('aside-note-text').textContent = state.lane === 'offsetMaterialization' ? 'Choose explicit date and clock forms. Materialization preserves exact coverage and the current offset spelling, including Z versus +00:00.' : state.lane === 'offsetArithmetic' ? 'Shift exact sets in their current frame. Differences require two singleton coordinates and return an exact Number bundle. Coordinate seconds do not assert physical elapsed time.' : state.lane === 'offset' ? 'Convert exact coordinate sets between known offsets. This ordinary 24-hour coordinate model preserves authored claims without verifying physical UTC alignment.' : state.lane === 'anchor' ? 'Choose one exact calendar day. It becomes clock day 0, preserving carry and borrow across dates. No timezone is assigned.' : state.lane === 'clock' ? 'Day 0 is a calculation origin. Exact points and intervals retain signed day displacement through midnight and repeated operations.' : state.lane === 'datetime' ? 'Exact points and intervals preserve excluded boundaries and gaps. Calendar shifts and period stepping have distinct meanings. This capability follows civil date-time snapshot 0.1.' : state.lane === 'temporal' ? 'A date-wise shift retains its exact ranges. Stepping moves a complete period. Reuse the full bundle to keep the distinction.' : 'Calculate an exact value first. Choose an AEON Number representation when you materialize it.';
  $('result-note-text').textContent = state.lane === 'offsetMaterialization' ? 'The literal and complete bundle are returned together. Reuse the bundle to retain origins, histories and the original offset claim. Saving only the literal loses that metadata.' : state.lane === 'offsetArithmetic' ? 'Reuse the full temporal bundle to retain origins, histories and offsets. A difference Number keeps approximation history; the separate operand provenance remains in its response metadata.' : state.lane === 'offset' ? 'Reuse the full framed bundle to preserve exact endpoints, origins, histories and the original offset claim. Missing/unknown offsets, leap seconds and temporal contexts require separate capabilities.' : state.lane === 'anchor' ? 'Continue as a civil date-time with the complete result bundle to preserve exact endpoints, date and clock origins, clamping history and approximation history.' : state.lane === 'clock' ? 'Reuse the full bundle to retain relative days, origin and approximation history. Materialization requires exact coverage starting on day 0. This working target assigns no calendar date or timezone.' : state.lane === 'datetime' ? 'Keep the full point/interval bundle for chaining, including both origins and both histories. A containing display does not widen coverage. This profile performs no timezone resolution.' : state.lane === 'temporal' ? 'Keep the complete range bundle for chaining. A containing-period display does not widen its dates. Bare date text drops origin and clamping history.' : 'History travels with a successful value bundle. Saving only its Number representation discards that metadata.';
  $('symbol-mode').value = policy.symbols?.mode ?? 'string-profile';
  $('symbol-order').value = policy.symbols?.declaration?.order.map(value => value.value).join('\n') ?? 'low\nmedium\nhigh';
  const rounding = example.output?.quantize ?? policy;
  $('increment-coefficient').value = rounding.increment?.coefficient ?? '1'; $('increment-exponent').value = rounding.increment?.exponent ?? '-2';
  $('rounding').value = rounding.rounding ?? 'half-even'; $('family').value = example.output?.family ?? policy.family ?? 'decimal'; $('zero-sign').value = example.output?.zeroSign ?? policy.zeroSign ?? 'positive';
  $('example-description').textContent = example.description;
  $('example-title').textContent = example.title;
  $('example-list').replaceChildren(...EXAMPLES.filter(item => item.lane === state.lane).map(item => {
    const button = document.createElement('button'); button.type = 'button'; button.className = 'example-button'; button.textContent = item.title;
    button.setAttribute('aria-pressed', String(item.id === example.id));
    const operation = document.createElement('span'); operation.textContent = item.request.operation; button.append(operation);
    button.addEventListener('click', () => loadExample(item)); return button;
  }));
  setBusy(false); $('request-json').value = composedText(); $('output-policy-json').value = composerOutputPolicyText(formFields()); $('run-state').textContent = 'Ready';
}

function element(tag, text, className) {
  const node = document.createElement(tag); node.textContent = text; if (className) node.className = className; return node;
}
function facts(rows) {
  const node = document.createElement('dl'); node.className = 'facts';
  for (const [label, value] of rows) node.append(element('dt', label), element('dd', value));
  return node;
}
function renderRun(run) {
  const box = document.createElement('article'); box.className = 'run-result';
  box.append(element('h3', run.runtime === 'python' ? 'Python' : 'JavaScript', 'runtime-name'));
  if (run.status !== 'completed') {
    box.dataset.outcome = 'error'; box.append(element('p', run.error, 'result-value'), element('p', 'Playground execution error. No operation value is available.', 'result-kind'));
    return box;
  }
  const result = run.result; box.dataset.outcome = result.outcome;
  if (result.outcome === 'diagnostic') {
    box.append(element('p', result.reason, 'result-value'), element('p', 'Diagnostic · no value produced', 'result-kind'),
      facts([...(result.step ? [['Failed step', result.step]] : []), ['Validation stage', String(result.context.stage)], ['Path', result.context.path ?? 'Operation root / no specific path']]));
  } else {
    const temporal = result.value.temporal;
    const number = state.lane === 'comparison' || (['offset', 'temporal', 'datetime', 'clock'].includes(state.lane) && !temporal) ? result.value : result.value.number;
    const display = result.literal ?? (temporal ? displayTemporal(temporal) : displayNumber(number));
    box.append(element('p', display.length > 300 ? display.slice(0, 300) + '…' : display, 'result-value'),
      element('p', result.literal ? 'Materialized AEON known-offset date-time · exact extent' : state.lane === 'offsetArithmetic' && number ? 'Exact signed coordinate seconds' : { symbol: 'Symbolic comparison outcome', finiteNumber: 'Materialized AEON Number', exactNumber: 'Exact derived decimal', exactRational: 'Exact derived rational · no fraction literal introduced' }[number?.category] ?? (temporal?.category === 'knownOffsetDateTimeSet' ? 'Exact derived known-offset set' : temporal?.category === 'civilClock' ? 'Materialized AEON clock · day 0 exact extent' : temporal?.category === 'civilClockSet' ? 'Exact derived clock set · relative days retained' : temporal?.category === 'civilDateTime' ? 'Materialized AEON date-time · exact extent' : temporal?.category === 'civilDateTimeSet' ? 'Exact derived date-time set' : temporal?.category === 'civilDate' ? 'Materialized AEON date · exact extent' : 'Exact derived date set'), 'result-kind'));
    const rows = [];
    if (result.metadata?.evaluation) rows.push(['Current operation', result.metadata.evaluation]);
    for (const step of result.metadata?.steps ?? []) rows.push([step.step, step.metadata.evaluation]);
    if (typeof result.value.history === 'object') { rows.push(['Clamping history', result.value.history.clamping], ['Approximation history', result.value.history.approximation]); }
    else if (result.value.history) rows.push([state.lane === 'temporal' ? 'Clamping history' : 'Approximation history', result.value.history]);
    if (result.value.originGranularity) rows.push(['Origin granularity', result.value.originGranularity]);
    for (const [key, label] of [['originDateGranularity', 'Origin date granularity'], ['originClockForm', 'Origin clock form']]) if (result.value[key]) rows.push([label, result.value[key]]);
    if (result.metadata?.clamping) rows.push(['Current clamping', result.metadata.clamping]);
    if (result.metadata?.operandHistory) for (const side of ['left', 'right']) {
      const history = result.metadata.operandHistory[side], label = side === 'left' ? 'Left' : 'Right';
      if (typeof history === 'object') rows.push([label + ' clamping history', history.clamping], [label + ' approximation history', history.approximation]);
      else rows.push([label + ' history', history]);
      const origin = result.metadata?.operandOrigin?.[side];
      if (typeof origin === 'string') rows.push([label + ' clock origin', origin]);
      else if (origin) rows.push([label + ' date origin', origin.dateGranularity], [label + ' clock origin', origin.clockForm]);
    }
    if (rows.length) box.append(facts(rows));
    if (result.metadata?.operandOffset) box.append(facts([['Left current offset', result.metadata.operandOffset.left], ['Right current offset', result.metadata.operandOffset.right]]));
    if (result.metadata?.operandOriginalOffset) box.append(facts([['Left original offset', result.metadata.operandOriginalOffset.left], ['Right original offset', result.metadata.operandOriginalOffset.right]]));
    if (result.value?.temporal?.category === 'knownOffsetDateTimeSet') box.append(facts([['Current frame', result.value.temporal.offset], ['Original offset claim', result.value.originalOffset]]));
    const policy = document.createElement('details'); policy.append(element('summary', result.metadata?.steps ? 'Step policies & evaluation' : 'Effective policy'),
      element('pre', JSON.stringify(result.metadata?.steps ?? result.metadata?.effectivePolicy, null, 2))); box.append(policy);
  }
  return box;
}
async function run() {
  state.controller?.abort(); const serial = ++state.serial;
  let text, outputPolicyText;
  try {
    text = requestText();
    if (text.length > 262144 || new TextEncoder().encode(text).length > 262144) throw new RangeError('Playground logical request exceeds 256 KiB.');
    if (combined()) {
      outputPolicyText = outputText();
      if (outputPolicyText.length > 16384 || new TextEncoder().encode(outputPolicyText).length > 16384) throw new RangeError('Playground output policy exceeds 16 KiB.');
      if (new TextEncoder().encode(text).length + new TextEncoder().encode(outputPolicyText).length > 262144) throw new RangeError('Playground logical request exceeds 256 KiB.');
    }
  } catch (error) { clearResults(error.message); setBusy(false); $('run-state').textContent = 'Playground input limit'; return; }
  state.controller = new AbortController(); clearResults('Running the selected implementation…'); setBusy(true); $('run-state').textContent = 'Running…';
  try {
    const response = await fetch('/api/evaluate', { method: 'POST', headers: { 'content-type': 'application/json' }, signal: state.controller.signal,
      body: JSON.stringify({ lane: state.lane, runtime: $('runtime').value, requestText: text,
        ...(outputPolicyText === undefined ? {} : { outputPolicyText }) }) });
    const data = await response.json();
    if (serial !== state.serial) return;
    if (!response.ok) throw new Error(data.error || 'Playground request failed.');
    state.runs = data.runs; state.value = reusableValue(data.runs, state.lane);
    $('results').replaceChildren(...data.runs.map(renderRun));
    $('response-json').textContent = JSON.stringify(data, null, 2); $('raw-result').hidden = false;
    $('executed-request-json').textContent = outputPolicyText === undefined ? text
      : JSON.stringify({ requestText: text, outputPolicyText }, null, 2); $('executed-request').hidden = false;
    $('result-state').textContent = data.runs.some(item => item.status !== 'completed') ? 'An implementation did not complete.' : 'Completed · values and diagnostics come directly from the API.';
    if (data.runs.length === 2) {
      const complete = data.runs.every(item => item.status === 'completed');
      const same = complete && stableJson(data.runs[0].result) === stableJson(data.runs[1].result);
      $('agreement').hidden = false; $('agreement').dataset.match = String(same);
      $('agreement').textContent = !complete ? 'Run incomplete' : same ? 'Responses match' : 'Responses differ';
    }
    $('run-state').textContent = 'Completed';
  } catch (error) {
    if (serial !== state.serial) return;
    clearResults(error.name === 'AbortError' ? 'Run cancelled. No value retained.' : error.message);
    $('run-state').textContent = error.name === 'AbortError' ? 'Cancelled' : 'Playground error';
  } finally { if (serial === state.serial) setBusy(false); }
}
async function copy(text) {
  try { await navigator.clipboard.writeText(text); $('run-state').textContent = 'Copied'; }
  catch { $('run-state').textContent = 'Clipboard unavailable. Select and copy the text.'; }
}
$('composer-form').addEventListener('submit', event => { event.preventDefault(); void run(); });
$('composer-form').addEventListener('input', edited);
$('request-json').addEventListener('input', () => { state.jsonDirty = true; edited(); });
$('output-policy-json').addEventListener('input', () => { state.outputDirty = true; edited(); });
$('result-mode').addEventListener('input', edited); $('output-quantize').addEventListener('input', edited);
$('compose-mode').addEventListener('click', () => chooseMode('compose')); $('json-mode').addEventListener('click', () => chooseMode('json'));
$('run').addEventListener('click', run); $('cancel').addEventListener('click', () => state.controller?.abort());
$('runtime').addEventListener('change', () => { edited(); clearResults('Implementation changed. Run the operation again.'); updateForm(); });
$('clock-shift-result').addEventListener('click', () => {
  if (['offset', 'offsetMaterialization'].includes(state.lane) && state.value?.temporal) { const saved = structuredClone(state.value); loadExample(EXAMPLES.find(e => e.lane === 'offsetArithmetic')); setOperand('left', fieldsForOperand(saved)); edited(); }
  else reuse('left', 'shiftClock');
});
$('shift-result').addEventListener('click', () => reuse('left', 'shift')); $('step-result').addEventListener('click', () => reuse('left', 'step'));
$('anchor-result').addEventListener('click', () => {
  if (!state.value || state.running) return;
  const saved = structuredClone(state.value), key = state.lane === 'clock' ? 'right' : 'left';
  loadExample(EXAMPLES.find(e => e.lane === 'anchor')); setOperand(key, fieldsForOperand(saved)); edited();
});
$('datetime-result').addEventListener('click', () => {
  if (!state.value || state.running) return;
  const saved = structuredClone(state.value); loadExample(EXAMPLES.find(e => e.lane === 'datetime'));
  $('operation').value = 'shiftClock'; $('amount-value').value = '0'; $('amount-category').value = 'finiteNumber';
  setOperand('left', fieldsForOperand(saved)); edited();
});
$('convert-result').addEventListener('click', () => {
  if (['offsetArithmetic', 'offsetMaterialization'].includes(state.lane) && state.value?.temporal) { const saved = structuredClone(state.value); loadExample(EXAMPLES.find(e => e.lane === 'offset')); setOperand('left', fieldsForOperand(saved)); edited(); }
  else reuse('left', 'convert');
});
$('offset-amount-result').addEventListener('click', () => {
  if (state.running || state.lane !== 'offsetArithmetic' || !state.value?.number) return;
  const saved = fieldsForOperand(state.value); state.mode = 'compose'; $('operation').value = 'shiftClock';
  for (const [id, field] of [['amount-category', 'category'], ['amount-value', 'value'], ['amount-coefficient', 'coefficient'], ['amount-exponent', 'exponent'], ['amount-history', 'history']]) $(id).value = saved[field];
  edited();
});
$('offset-number-result').addEventListener('click', () => {
  if (state.running || state.lane !== 'offsetArithmetic' || !state.value?.number) return;
  const saved = structuredClone(state.value); loadExample(EXAMPLES.find(e => e.lane === 'finite')); setOperand('left', fieldsForOperand(saved)); edited();
});
$('materialize-result').addEventListener('click', () => {
  if (['offset', 'offsetArithmetic'].includes(state.lane) && state.value?.temporal) {
    const saved = structuredClone(state.value); loadExample(EXAMPLES.find(e => e.lane === 'offsetMaterialization'));
    setOperand('left', fieldsForOperand(saved)); edited();
  } else reuse('left', 'materialize');
}); $('quantize-result').addEventListener('click', () => reuse('left', 'quantize'));
$('copy-request').addEventListener('click', () => copy(requestText())); $('copy-result').addEventListener('click', () => copy($('response-json').textContent));
$('copy-output-policy').addEventListener('click', () => copy(outputText()));
for (const button of document.querySelectorAll('[data-lane]')) button.addEventListener('click', () => loadExample(EXAMPLES.find(example => example.lane === button.dataset.lane)));
document.addEventListener('keydown', event => { if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') { event.preventDefault(); if (!state.running) void run(); } });
loadExample(EXAMPLES.find(e => e.lane === 'comparison'));
for (const control of document.querySelectorAll('textarea,input')) control.maxLength = 262144;
$('output-policy-json').maxLength = 16384;
fetch('/api/info').then(async response => {
  if (!response.ok) throw new Error();
  const info = await response.json();
  for (const option of $('runtime').options) if (option.value !== 'javascript') option.disabled = !info.python.available;
  $('runtime-info').textContent = `${info.javascript} · ${info.python.available ? info.python.version : info.python.message}`;
  $('budget-info').textContent = `Playground: 256 KiB requests · ${info.limits.timeoutMs / 1000}s per implementation · implementation limits unchanged.`;
}).catch(() => { $('runtime-info').textContent = 'Runtime information unavailable. Try running JavaScript or reload the page.'; });
