import { parseStrictJson, exceedsJsonDepth } from '../../src/json.js';
export const LANES = Object.freeze({
  offsetMaterialization: { title: 'Offset materialization', status: 'Working target', profile: 'aeonic.operations.temporal.known-offset-materialization.v1', operations: ['materialize'] },
  offsetArithmetic: { title: 'Offset arithmetic', status: 'Snapshot 0.1', profile: 'aeonic.operations.temporal.known-offset-arithmetic.v1', operations: ['shiftClock', 'difference'] },
  offset: { title: 'Known offsets', status: 'Snapshot 0.1', profile: 'aeonic.operations.temporal.known-offset.v1', operations: ['convert', 'equal', 'compare', 'relate'] },
  anchor: { title: 'Date anchoring', status: 'Snapshot 0.1', profile: 'aeonic.operations.temporal.civil-anchor.v1', operations: ['anchor'] },
  clock: { title: 'Civil clocks', status: 'Working target', profile: 'aeonic.operations.temporal.civil-clock.v1', operations: ['shiftClock', 'step', 'materialize', 'equal', 'compare', 'relate'] },
  datetime: { title: 'Civil date-times', status: 'Snapshot 0.1', profile: 'aeonic.operations.temporal.civil-datetime.v1', operations: ['shift', 'shiftClock', 'step', 'materialize', 'equal', 'compare', 'relate'] },
  temporal: { title: 'Civil dates', status: 'Snapshot 0.1', profile: 'aeonic.operations.temporal.civil-date.v1', operations: ['shift', 'step', 'materialize', 'equal', 'compare', 'relate'] },
  comparison: { title: 'Comparison', status: 'Snapshot 0.1', profile: 'aeonic.operations.comparison.baseline.v1', operations: ['compare', 'equal'] },
  finite: { title: 'Finite arithmetic', status: 'Snapshot 0.1', profile: 'aeonic.operations.arithmetic.exact.v1', operations: ['add', 'subtract', 'multiply', 'materialize'] },
  rational: { title: 'Rational & rounding', status: 'Snapshot 0.2', profile: 'aeonic.operations.arithmetic.rational.v1', operations: ['add', 'subtract', 'multiply', 'divide', 'quantize', 'materialize'] },
});
export const ROUNDING_MODES = ['half-even', 'half-away-from-zero', 'half-toward-zero', 'toward-zero', 'away-from-zero', 'floor', 'ceiling'];
export const UNARY = new Set(['convert', 'quantize', 'materialize', 'shift', 'step', 'shiftClock']);

export function descriptor(fields) {
  if (fields.category === 'exactNumber' || fields.category === 'exactRational') {
    return { category: fields.category, coefficient: fields.coefficient, exponent: fields.exponent,
      ...(fields.category === 'exactRational' ? { denominator: fields.denominator } : {}) };
  }
  return { category: fields.category, value: fields.category === 'boolean'
    ? fields.value === 'true' ? true : fields.value === 'false' ? false : fields.value : fields.value };
}
export function temporalBundle(fields) {
  const temporal = fields.category === 'civilDate' ? { category: 'civilDate', value: fields.value }
    : { category: 'civilDateSet', ranges: fields.ranges === '' ? [] : fields.ranges.split('\n').map(line => {
      const pair = line.split(' / '); return { start: pair[0], end: pair.length === 2 ? pair[1] : '' };
    }) };
  const originGranularity = fields.originGranularity || (fields.category === 'civilDateSet' ? 'undeclared' : undefined);
  return { temporal, history: fields.history, ...(originGranularity ? { originGranularity } : {}) };
}
export function clockBundle(fields) {
  const derived = fields.category === 'civilClockSet', text = fields.pieces ?? '[]';
  if (derived && (typeof text !== 'string' || text.length > 262144 || exceedsJsonDepth(text, 32))) throw new RangeError('Point/interval JSON exceeds its text/depth allowance.');
  const originClockForm = fields.originClockForm || (derived ? 'undeclared' : undefined);
  return { temporal: derived ? { category: fields.category, pieces: parseStrictJson(text) } : { category: fields.category, value: fields.value },
    ...(originClockForm ? { originClockForm } : {}), history: fields.history ?? 'none-declared' };
}
export function datetimeBundle(fields) {
  const derived = fields.category === 'civilDateTimeSet';
  const text = fields.pieces ?? '[]';
  if (derived && (typeof text !== 'string' || text.length > 262144 || exceedsJsonDepth(text, 32))) throw new RangeError('Point/interval JSON exceeds its text/depth allowance.');
  const temporal = derived ? { category: fields.category, pieces: parseStrictJson(text) } : { category: fields.category, value: fields.value };
  const dateOrigin = fields.originDateGranularity || (derived ? 'undeclared' : undefined);
  const clockOrigin = fields.originClockForm || (derived ? 'undeclared' : undefined);
  return { temporal, ...(dateOrigin ? { originDateGranularity: dateOrigin } : {}), ...(clockOrigin ? { originClockForm: clockOrigin } : {}),
    history: { clamping: fields.clampingHistory ?? 'none-declared', approximation: fields.approximationHistory ?? 'none-declared' } };
}
export function bundle(fields) { return { number: descriptor(fields), history: fields.history }; }
export function outputPolicy(fields) {
  return { family: fields.family, zeroSign: fields.zeroSign, ...(fields.outputQuantize ? {
    quantize: { increment: { category: 'exactNumber', coefficient: fields.incrementCoefficient,
      exponent: fields.incrementExponent }, rounding: fields.rounding },
  } : {}) };
}
export function composerOutputPolicyText(fields, maxBytes = 16384) {
  const values = [fields.family, fields.zeroSign, ...(fields.outputQuantize
    ? [fields.incrementCoefficient, fields.incrementExponent, fields.rounding] : [])];
  const reject = () => { throw new RangeError('Playground output policy exceeds its text allowance.'); };
  if (values.reduce((sum, value) => sum + value.length, 0) > maxBytes) reject();
  const text = JSON.stringify(outputPolicy(fields), null, 2);
  if (text.length > maxBytes || new TextEncoder().encode(text).length > maxBytes) reject();
  return text;
}
export function knownOffsetBundle(fields) {
  const derived = fields.category === 'knownOffsetDateTimeSet';
  const value = datetimeBundle({ ...fields, category: derived ? 'civilDateTimeSet' : 'civilDateTime' });
  value.temporal.category = fields.category;
  if (derived) { value.temporal.offset = fields.offset ?? 'Z'; value.originalOffset = fields.originalOffset ?? 'undeclared'; }
  return value;
}
export function buildRequest(lane, fields) {
  const operation = fields.operation;
  const input = { context: { profile: LANES[lane].profile } };
  if (lane === 'offsetMaterialization') {
    input.value = knownOffsetBundle(fields.left); input.policy = { dateGranularity: fields.granularity, clockForm: fields.clockForm };
  } else if (lane === 'offsetArithmetic') {
    if (operation === 'shiftClock') { input.value = knownOffsetBundle(fields.left); input.amount = bundle({ category: fields.amountCategory ?? 'finiteNumber', value: fields.amountValue ?? '0.2', coefficient: fields.amountCoefficient ?? '2', exponent: fields.amountExponent ?? '-1', history: fields.amountHistory ?? 'none-declared' }); }
    else { input.left = knownOffsetBundle(fields.left); input.right = knownOffsetBundle(fields.right); }
  } else if (lane === 'offset') {
    if (operation === 'convert') { input.value = knownOffsetBundle(fields.left); input.policy = { destinationOffset: fields.destinationOffset ?? 'Z' }; }
    else { input.left = knownOffsetBundle(fields.left); input.right = knownOffsetBundle(fields.right); }
  } else if (lane === 'anchor') {
    input.anchor = temporalBundle(fields.left); input.clock = clockBundle(fields.right);
  } else if (lane === 'clock') {
    if (UNARY.has(operation)) input.value = clockBundle(fields.left);
    else { input.left = clockBundle(fields.left); input.right = clockBundle(fields.right); }
    if (operation === 'shiftClock') input.amount = bundle({ category: fields.amountCategory ?? 'finiteNumber', value: fields.amountValue ?? '0.2', coefficient: fields.amountCoefficient ?? '2', exponent: fields.amountExponent ?? '-1', history: fields.amountHistory ?? 'none-declared' });
    if (operation === 'step') input.policy = { clockForm: fields.clockForm, count: fields.count };
    if (operation === 'materialize') input.policy = { clockForm: fields.clockForm };
  } else if (lane === 'datetime') {
    if (UNARY.has(operation)) input.value = datetimeBundle(fields.left);
    else { input.left = datetimeBundle(fields.left); input.right = datetimeBundle(fields.right); }
    if (operation === 'shiftClock') input.amount = bundle({ category: fields.amountCategory ?? 'finiteNumber', value: fields.amountValue ?? '0.2', coefficient: fields.amountCoefficient ?? '2', exponent: fields.amountExponent ?? '-1', history: fields.amountHistory ?? 'none-declared' });
    if (operation === 'shift') input.policy = { unit: fields.unit, count: fields.count };
    if (operation === 'step') input.policy = { dateGranularity: fields.granularity, clockForm: fields.clockForm, count: fields.count };
    if (operation === 'materialize') input.policy = { dateGranularity: fields.granularity, clockForm: fields.clockForm };
  } else if (lane === 'temporal') {
    if (UNARY.has(operation)) input.value = temporalBundle(fields.left);
    else { input.left = temporalBundle(fields.left); input.right = temporalBundle(fields.right); }
    if (operation === 'shift') input.policy = { unit: fields.unit, count: fields.count };
    if (operation === 'step') input.policy = { granularity: fields.granularity, count: fields.count };
    if (operation === 'materialize') input.policy = { granularity: fields.granularity };
  } else if (lane === 'comparison') {
    input.left = descriptor(fields.left); input.right = descriptor(fields.right);
    if (fields.symbolMode === 'declared-order') input.policy = { symbols: { mode: 'declared-order', declaration: {
      order: fields.order === '' ? [] : fields.order.split('\n').map(value => ({ category: 'symbol', value })),
    } } };
  } else {
    if (UNARY.has(operation)) input.value = bundle(fields.left);
    else { input.left = bundle(fields.left); input.right = bundle(fields.right); }
    if (operation === 'quantize') input.policy = { increment: { category: 'exactNumber', coefficient: fields.incrementCoefficient,
      exponent: fields.incrementExponent }, rounding: fields.rounding };
    if (operation === 'materialize') input.policy = { family: fields.family, zeroSign: fields.zeroSign };
  }
  return { operation, input };
}
export function composerRequestText(lane, fields, maxBytes = 262144) {
  const strings = [LANES[lane].profile, fields.operation];
  for (const value of UNARY.has(fields.operation) ? [fields.left] : [fields.left, fields.right]) {
    strings.push(value.category);
    if (['offsetMaterialization', 'offset', 'offsetArithmetic'].includes(lane)) {
      if (value.category === 'knownOffsetDateTimeSet') strings.push(value.pieces ?? '[]', value.offset ?? 'Z', value.originalOffset ?? 'undeclared');
      else strings.push(value.value);
      strings.push(value.originDateGranularity ?? '', value.originClockForm ?? '', value.clampingHistory ?? 'none-declared', value.approximationHistory ?? 'none-declared');
    }
    else if (lane === 'anchor') {
      if (value === fields.left) strings.push(value.category === 'civilDateSet' ? value.ranges ?? '' : value.value, value.originGranularity ?? '', value.history ?? 'none-declared');
      else strings.push(value.category === 'civilClockSet' ? value.pieces ?? '[]' : value.value, value.originClockForm ?? '', value.history ?? 'none-declared');
    } else if (lane === 'clock') strings.push(value.category === 'civilClockSet' ? value.pieces ?? '[]' : value.value, value.originClockForm ?? '', value.history ?? 'none-declared');
    else if (lane === 'datetime') strings.push(value.category === 'civilDateTimeSet' ? value.pieces ?? '[]' : value.value, value.originDateGranularity ?? '', value.originClockForm ?? '', value.clampingHistory ?? 'none-declared', value.approximationHistory ?? 'none-declared');
    else if (lane === 'temporal') strings.push(value.category === 'civilDateSet' ? value.ranges : value.value, value.originGranularity ?? '');
    else if (value.category.startsWith('exact')) strings.push(value.coefficient, value.exponent,
      ...(value.category === 'exactRational' ? [value.denominator] : []));
    else strings.push(value.value);
    if (!['offsetMaterialization', 'offset', 'offsetArithmetic', 'comparison', 'datetime', 'clock', 'anchor'].includes(lane)) strings.push(value.history);
  }
  if (lane === 'offset' && fields.operation === 'convert') strings.push(fields.destinationOffset ?? 'Z');
  if (fields.operation === 'quantize') strings.push(fields.incrementCoefficient, fields.incrementExponent, fields.rounding);
  if (lane === 'offsetMaterialization') strings.push(fields.granularity, fields.clockForm);
  if (['temporal', 'datetime', 'clock'].includes(lane)) strings.push(fields.unit ?? '', fields.count ?? '', fields.granularity ?? '', fields.clockForm ?? '');
  if (['offsetArithmetic', 'datetime', 'clock'].includes(lane) && fields.operation === 'shiftClock') {
    strings.push(fields.amountCategory ?? 'finiteNumber', fields.amountHistory ?? 'none-declared');
    if ((fields.amountCategory ?? 'finiteNumber') === 'finiteNumber') strings.push(fields.amountValue ?? '0.2');
    else strings.push(fields.amountCoefficient ?? '2', fields.amountExponent ?? '-1');
  }
  else if (!['offsetMaterialization', 'temporal', 'datetime', 'clock'].includes(lane) && fields.operation === 'materialize') strings.push(fields.family, fields.zeroSign);
  const reject = () => { throw new RangeError('Playground request exceeds the request budget.'); };
  let lowerBound = 0;
  for (const value of strings) { lowerBound += value.length; if (lowerBound > maxBytes) reject(); }
  if (['temporal', 'anchor'].includes(lane)) for (const value of UNARY.has(fields.operation) ? [fields.left] : [fields.left, fields.right]) {
    if (value.category !== 'civilDateSet' || !value.ranges) continue;
    lowerBound += 20; if (lowerBound > maxBytes) reject();
    for (const ch of value.ranges) if (ch === '\n' && (lowerBound += 20) > maxBytes) reject();
  }
  if (lane === 'comparison' && fields.symbolMode === 'declared-order') {
    lowerBound += fields.order.length + (fields.order ? 24 : 0);
    if (lowerBound > maxBytes) reject();
    // Each symbol object costs more than 24 JSON characters, before its value.
    // Reject excessive rows before split/map can allocate the declaration graph.
    for (const character of fields.order) if (character === '\n' && (lowerBound += 24) > maxBytes) reject();
  }
  const text = JSON.stringify(buildRequest(lane, fields), null, ['offsetMaterialization', 'offset', 'offsetArithmetic'].includes(lane) ? 0 : 2);
  if (text.length > maxBytes || new TextEncoder().encode(text).length > maxBytes) reject();
  return text;
}
export function fieldsForOperand(value, comparison = false) {
  if (['knownOffsetDateTime', 'knownOffsetDateTimeSet'].includes(value.temporal?.category)) return {
    category: value.temporal.category, value: value.temporal.value ?? '', pieces: JSON.stringify(value.temporal.pieces ?? []),
    offset: value.temporal.offset ?? 'Z', originalOffset: value.originalOffset ?? 'undeclared',
    originDateGranularity: value.originDateGranularity ?? (value.temporal.category === 'knownOffsetDateTimeSet' ? 'undeclared' : ''),
    originClockForm: value.originClockForm ?? (value.temporal.category === 'knownOffsetDateTimeSet' ? 'undeclared' : ''),
    clampingHistory: value.history?.clamping ?? 'none-declared', approximationHistory: value.history?.approximation ?? 'none-declared',
  };
  if (['civilClock', 'civilClockSet'].includes(value.temporal?.category)) return { category: value.temporal.category, value: value.temporal.value ?? '', pieces: JSON.stringify(value.temporal.pieces ?? [], null, 2), originClockForm: value.originClockForm ?? (value.temporal.category === 'civilClockSet' ? 'undeclared' : ''), history: value.history ?? 'none-declared' };
  if (['civilDateTime', 'civilDateTimeSet'].includes(value.temporal?.category)) return {
    category: value.temporal.category, value: value.temporal.value ?? '', pieces: JSON.stringify(value.temporal.pieces ?? [], null, 2),
    originDateGranularity: value.originDateGranularity ?? (value.temporal.category === 'civilDateTimeSet' ? 'undeclared' : ''),
    originClockForm: value.originClockForm ?? (value.temporal.category === 'civilDateTimeSet' ? 'undeclared' : ''),
    clampingHistory: value.history?.clamping ?? 'none-declared', approximationHistory: value.history?.approximation ?? 'none-declared',
  };
  if (value.temporal) return { category: value.temporal.category, value: value.temporal.value ?? '',
    ranges: value.temporal.ranges?.map(r => r.start + ' / ' + r.end).join('\n') ?? '',
    history: value.history ?? 'none-declared', originGranularity: value.originGranularity ?? '' };
  const number = comparison ? value : value.number;
  return { category: number.category, value: String(number.value ?? ''), coefficient: number.coefficient ?? '1',
    exponent: number.exponent ?? '0', denominator: number.denominator ?? '3', history: value.history ?? 'none-declared' };
}
export function stableJson(value) {
  if (Array.isArray(value)) return '[' + value.map(stableJson).join(',') + ']';
  if (value && typeof value === 'object') return '{' + Object.keys(value).sort()
    .map(key => JSON.stringify(key) + ':' + stableJson(value[key])).join(',') + '}';
  return JSON.stringify(value);
}
export function reusableValue(runs, lane) {
  if (lane === 'comparison' || runs.length === 0 || runs.some(run => run.status !== 'completed' || run.result?.outcome !== 'value')) return null;
  if (runs.some(run => stableJson(run.result) !== stableJson(runs[0].result))) return null;
  const value = runs[0].result.value;
  if (lane === 'offsetArithmetic') return value?.temporal?.category === 'knownOffsetDateTimeSet' || value?.number?.category === 'exactNumber' ? structuredClone(value) : null;
  if (['offsetMaterialization', 'offset'].includes(lane)) return ['knownOffsetDateTime', 'knownOffsetDateTimeSet'].includes(value?.temporal?.category) ? structuredClone(value) : null;
  if (lane === 'clock') return ['civilClock', 'civilClockSet'].includes(value?.temporal?.category) ? structuredClone(value) : null;
  if (lane === 'anchor') return value?.temporal?.category === 'civilDateTimeSet' ? structuredClone(value) : null;
  if (lane === 'datetime') return ['civilDateTime', 'civilDateTimeSet'].includes(value?.temporal?.category) ? structuredClone(value) : null;
  if (lane === 'temporal') return value?.temporal ? structuredClone(value) : null;
  if (!value?.number || (lane === 'finite' && value.number.category === 'exactRational')) return null;
  return structuredClone(value);
}
export function displayNumber(number) {
  if (number.category === 'symbol') return '|' + number.value + '|';
  if (number.category === 'finiteNumber') return number.value;
  const numerator = number.exponent === '0' ? number.coefficient : `${number.coefficient} × 10^${number.exponent}`;
  return number.category === 'exactRational' ? `(${numerator}) / ${number.denominator}` : numerator;
}

const clockCoordinate = c => `day ${c.day.startsWith('-') || c.day === '0' ? c.day : '+' + c.day} · ${c.time}`;
export function displayTemporal(temporal) {
  if (temporal.category === 'knownOffsetDateTimeSet') return displayTemporal({ ...temporal, category: 'civilDateTimeSet' }) + ' @ ' + temporal.offset;
  if (temporal.category === 'knownOffsetDateTime') return temporal.value;
  if (temporal.category === 'civilClockSet') return temporal.pieces.slice(0, 4).map(p => p.kind === 'point' ? clockCoordinate(p.at) : `${p.includeStart ? '[' : '('}${clockCoordinate(p.start)}, ${clockCoordinate(p.end)}${p.includeEnd ? ']' : ')'}`).join(' ∪ ') + (temporal.pieces.length > 4 ? ` … (${temporal.pieces.length} exact pieces)` : '');
  if (['civilDate', 'civilDateTime', 'civilClock'].includes(temporal.category)) return temporal.value;
  if (temporal.category === 'civilDateTimeSet') return temporal.pieces.slice(0, 4).map(p => p.kind === 'point' ? p.at
    : `${p.includeStart ? '[' : '('}${p.start}, ${typeof p.end === 'object' ? 'end of domain' : p.end}${p.includeEnd ? ']' : ')'}`).join(' ∪ ')
      + (temporal.pieces.length > 4 ? ` … (${temporal.pieces.length} exact pieces)` : '');
  return temporal.ranges.slice(0, 4).map(r => r.start === r.end ? r.start : r.start + ' … ' + r.end).join(' ∪ ')
    + (temporal.ranges.length > 4 ? ` … (${temporal.ranges.length} ranges)` : '');
}

// Describe the requested calculation, without evaluating it or predicting a
// result. Bound each label and visit only two ranges even for large drafts.
function brief(value, fallback = 'unspecified', maximum = 80) {
  if (typeof value !== 'string' || !value.length) return fallback;
  let result = '', count = 0;
  for (const character of value) {
    if (count++ === maximum) return result + '…';
    result += character;
  }
  return result;
}
function operandDescription(lane, operand, fallback) {
  const value = lane === 'comparison' ? operand : ['offsetMaterialization', 'offset', 'offsetArithmetic', 'temporal', 'datetime', 'clock', 'anchor'].includes(lane) ? operand?.temporal : operand?.number;
  if (!value || typeof value !== 'object') return fallback;
  switch (value.category) {
    case 'knownOffsetDateTime':
    case 'civilClock':
    case 'civilDateTime':
    case 'civilDate': return brief(value.value, fallback);
    case 'civilClockSet': {
      if (!Array.isArray(value.pieces)) return 'clock set';
      const at = c => `day ${brief(c?.day, '?', 24)} ${brief(c?.time, '?', 32)}`;
      const labels = value.pieces.slice(0, 2).map(p => p?.kind === 'point' ? at(p.at) : `${p?.includeStart ? '[' : '('}${at(p?.start)}, ${at(p?.end)}${p?.includeEnd ? ']' : ')'}`);
      return `exact clock set [${labels.join('; ')}${value.pieces.length > 2 ? '; …' : ''}] (${value.pieces.length} pieces)`;
    }
    case 'knownOffsetDateTimeSet':
    case 'civilDateTimeSet': {
      if (!Array.isArray(value.pieces)) return 'date-time set';
      const labels = value.pieces.slice(0, 2).map(p => p?.kind === 'point' ? brief(p.at, 'point') : `${p?.includeStart ? '[' : '('}${brief(p?.start, 'start')}, ${typeof p?.end === 'object' ? 'end of domain' : brief(p?.end, 'end')}${p?.includeEnd ? ']' : ')'}`);
      return `exact date-time set [${labels.join('; ')}${value.pieces.length > 2 ? '; …' : ''}] (${value.pieces.length} pieces)${value.category === 'knownOffsetDateTimeSet' ? ' @ ' + brief(value.offset) : ''}`;
    }
    case 'civilDateSet': {
      if (!Array.isArray(value.ranges)) return 'date-set operand';
      const labels = value.ranges.slice(0, 2).map(range => range?.start === range?.end && typeof range?.start === 'string'
        ? brief(range.start) : `${brief(range?.start, 'start')}–${brief(range?.end, 'end')}`);
      return `date set [${labels.join('; ')}${value.ranges.length > 2 ? '; …' : ''}] (${value.ranges.length} ranges)`;
    }
    case 'finiteNumber': return `number ${brief(value.value, 'operand')}`;
    case 'string': return `string ${JSON.stringify(brief(value.value, ''))}`;
    case 'symbol': return `symbol ${JSON.stringify(brief(value.value, ''))}`;
    case 'boolean': return typeof value.value === 'boolean' ? String(value.value) : 'Boolean operand';
    case 'exactNumber':
    case 'exactRational': return `${brief(value.coefficient, 'coefficient')} × 10^${brief(value.exponent, 'exponent')}`
      + (value.category === 'exactRational' ? ` / ${brief(value.denominator, 'denominator')}` : '');
    default: return fallback;
  }
}
function incrementDescription(value) {
  return value?.category === 'exactNumber'
    ? `${brief(value.coefficient, 'coefficient')} × 10^${brief(value.exponent, 'exponent')}` : 'the selected increment';
}
export function describeRequest(lane, request, outputPolicy) {
  const operation = request?.operation, input = request?.input;
  if (!LANES[lane]?.operations?.includes(operation) || !input || typeof input !== 'object' || Array.isArray(input)) {
    return 'Complete the operation and operands to describe the current request.';
  }
  const policy = input.policy ?? {};
  const left = operandDescription(lane, lane === 'anchor' ? input.anchor : UNARY.has(operation) ? input.value : input.left, 'the left operand');
  const right = operandDescription(lane, lane === 'anchor' ? input.clock : input.right, 'the right operand');
  let text;
  if (lane === 'anchor') {
    text = `Anchor ${right} to ${left}. Day 0 uses the anchor date; relative-day carry, exact boundaries and histories are retained.`;
  } else if (lane === 'clock') {
    const clock = brief(policy.clockForm, 'selected clock form');
    if (operation === 'shiftClock') text = `Shift ${left} by ${operandDescription('finite', input.amount, 'the amount')} civil-coordinate seconds exactly, retaining relative-day carry across midnight.`;
    else if (operation === 'step') text = `Step ${left} by ${brief(policy.count, 'selected count')} complete ${clock} form(s). Exact coverage is required; relative days are retained.`;
    else if (operation === 'materialize') text = `Materialize ${left} as one exact ${clock} clock form beginning on day 0. A nonzero relative day cannot be discarded.`;
    else if (operation === 'equal') text = `Test exact set equality between ${left} and ${right}, including relative days. Origin and history remain separate.`;
    else if (operation === 'compare') text = `Compare ${left} and ${right} on the relative-day axis. Overlapping or interleaved sets can return |indeterminate|.`;
    else text = `Relate ${left} to ${right} as exact relative-day sets, preserving gaps and endpoint inclusion.`;
  } else if (lane === 'offsetMaterialization') {
    text = `Materialize ${left} using ${brief(policy.dateGranularity, 'selected date form')} date and ${brief(policy.clockForm, 'selected clock form')} clock forms. Require an exact extent match and preserve the current offset spelling. Conversion is separate.`;
  } else if (lane === 'offsetArithmetic') {
    text = operation === 'shiftClock' ? `Shift ${left} by ${operandDescription('finite', input.amount, 'the amount')} coordinate seconds, preserving its current offset frame. Conversion is separate.`
      : `Subtract ${right} from ${left} after accounting for both offsets. Each operand must cover one coordinate; return exact signed coordinate seconds.`;
  } else if (lane === 'offset') {
    if (operation === 'convert') text = `Convert ${left} to offset ${brief(policy.destinationOffset, 'the selected frame')}, preserving exact coverage, histories and the original offset claim.`;
    else if (operation === 'equal') text = `Test exact coordinate-set equality between ${left} and ${right} after accounting for offsets. Representations and histories remain separate.`;
    else if (operation === 'compare') text = `Compare ${left} and ${right} across their offset frames. Overlapping or interleaved sets can return |indeterminate|.`;
    else text = `Relate ${left} to ${right} as exact coordinate sets after accounting for offsets, including gaps and endpoint membership.`;
  } else if (lane === 'datetime') {
    const count = brief(policy.count, 'selected count'), grain = brief(policy.dateGranularity, 'selected date period'), clock = brief(policy.clockForm, 'selected clock form');
    if (operation === 'shiftClock') text = `Shift ${left} by ${operandDescription('finite', input.amount, 'the amount')} civil-coordinate seconds exactly. This does not assert elapsed time on a timezone timeline.`;
    else if (operation === 'shift') text = `Shift each possible date-time in ${left} by ${count} ${brief(policy.unit, 'calendar unit')}(s), preserving exact clock coordinates. Calendar clamping is explicit.`;
    else if (operation === 'step') text = `Step ${left} by ${count} complete ${grain} period(s), retaining the ${clock} clock constraint. Exact complete-form coverage is required.`;
    else if (operation === 'materialize') text = `Materialize ${left} using ${grain} date and ${clock} clock forms. The entire exact extent must match; gaps are never filled.`;
    else if (operation === 'compare') text = `Compare the complete exact sets ${left} and ${right} chronologically, respecting excluded endpoints. Interleaved or overlapping sets can return |indeterminate|.`;
    else if (operation === 'equal') text = `Test exact covered-set equality between ${left} and ${right}. Origins and histories remain separate.`;
    else text = `Relate ${left} to ${right}: equality, strict containment, overlap or disjointness, with endpoint membership preserved.`;
  } else if (lane === 'temporal') {
    const count = brief(policy.count, 'the selected count'), grain = brief(policy.granularity, 'selected period');
    if (operation === 'relate') text = `Relate ${left} to ${right} as exact date sets. Reports equality, containment, overlap or disjointness.`;
    else if (operation === 'equal') text = `Test whether ${left} and ${right} cover the same civil dates. Representation and declared history do not determine date-set equality.`;
    else if (operation === 'compare') text = `Compare ${left} with ${right} chronologically. Overlapping or interleaved date sets can produce |indeterminate|.`;
    else if (operation === 'materialize') text = `Materialize ${left} as one complete ${grain}. Exact coverage is required; a containing period is not a substitute.`;
    else if (operation === 'step') text = `Step ${left} by ${count} ${grain} period(s). The input must cover one complete selected period; stepping produces the complete target period.`;
    else {
      const units = { day: 'calendar day(s)', month: 'calendar month(s)', year: 'calendar year(s)', eom: 'end-relative month(s) (EOM)', eoy: 'end-relative year(s) (EOY)' };
      const unit = typeof policy.unit === 'string' && Object.hasOwn(units, policy.unit) ? units[policy.unit] : 'selected unit(s)';
      const rule = policy.unit === 'eom' ? 'Preserve distance from month-end, clamping at the period start when needed.'
        : policy.unit === 'eoy' ? 'Preserve distance from year-end, clamping at the period start when needed.'
          : 'Apply the rule to every possible date; a direct multi-unit shift clamps once.';
      text = `Shift ${left} by ${count} ${unit}. ${rule}`;
    }
  } else if (lane === 'comparison') {
    const method = policy.symbols?.mode === 'declared-order' ? 'the declared symbol order' : 'the configured comparison policy';
    text = operation === 'equal' ? `Test equality between ${left} and ${right} using ${method}.`
      : `Compare ${left} with ${right} using ${method}.`;
  } else {
    if (operation === 'add') text = `Add ${left} and ${right} exactly.`;
    else if (operation === 'subtract') text = `Subtract ${right} from ${left} exactly.`;
    else if (operation === 'multiply') text = `Multiply ${left} by ${right} exactly.`;
    else if (operation === 'divide') text = `Divide ${left} by ${right}, retaining an exact derived result when successful.`;
    else if (operation === 'quantize') text = `Quantize ${left} to multiples of ${incrementDescription(policy.increment)} using ${brief(policy.rounding, 'the selected rounding mode')}.`;
    else text = `Materialize ${left} as an AEON Number in the ${brief(policy.family, 'selected')} family. Exact representation is required.`;
    if (outputPolicy !== undefined) {
      if (outputPolicy?.quantize) text += ` Then quantize to multiples of ${incrementDescription(outputPolicy.quantize.increment)} using ${brief(outputPolicy.quantize.rounding, 'the selected rounding mode')}.`;
      text += ` Then materialize in the ${brief(outputPolicy?.family, 'selected')} family.`;
    }
  }
  const operands = lane === 'anchor' ? [input.anchor, input.clock] : UNARY.has(operation) ? [input.value] : [input.left, input.right];
  if (operands.some(value => value?.history === 'clamping-declared')) text += ' Declared clamping history is retained.';
  if (operands.some(value => value?.history === 'approximation-declared')) text += ' Declared approximation history is retained.';
  const zeroSign = outputPolicy?.zeroSign ?? (operation === 'materialize' && lane !== 'temporal' ? policy.zeroSign : undefined);
  if (zeroSign === 'negative') text += ' Use negative zero when the exact output value is zero.';
  return text;
}
