export const LANES = Object.freeze({
  temporal: { title: 'Civil dates', status: 'Working · mutable', profile: 'aeonic.operations.temporal.civil-date.v1', operations: ['shift', 'step', 'materialize', 'equal', 'compare', 'relate'] },
  comparison: { title: 'Comparison', status: 'Snapshot 0.1', profile: 'aeonic.operations.comparison.baseline.v1', operations: ['compare', 'equal'] },
  finite: { title: 'Finite arithmetic', status: 'Snapshot 0.1', profile: 'aeonic.operations.arithmetic.exact.v1', operations: ['add', 'subtract', 'multiply', 'materialize'] },
  rational: { title: 'Rational & rounding', status: 'Snapshot 0.2', profile: 'aeonic.operations.arithmetic.rational.v1', operations: ['add', 'subtract', 'multiply', 'divide', 'quantize', 'materialize'] },
});
export const ROUNDING_MODES = ['half-even', 'half-away-from-zero', 'half-toward-zero', 'toward-zero', 'away-from-zero', 'floor', 'ceiling'];
export const UNARY = new Set(['quantize', 'materialize', 'shift', 'step']);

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
  return { temporal, history: fields.history, ...(fields.originGranularity ? { originGranularity: fields.originGranularity } : {}) };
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
export function buildRequest(lane, fields) {
  const operation = fields.operation;
  const input = { context: { profile: LANES[lane].profile } };
  if (lane === 'temporal') {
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
    if (lane === 'temporal') strings.push(value.category === 'civilDateSet' ? value.ranges : value.value, value.originGranularity ?? '');
    else if (value.category.startsWith('exact')) strings.push(value.coefficient, value.exponent,
      ...(value.category === 'exactRational' ? [value.denominator] : []));
    else strings.push(value.value);
    if (lane !== 'comparison') strings.push(value.history);
  }
  if (fields.operation === 'quantize') strings.push(fields.incrementCoefficient, fields.incrementExponent, fields.rounding);
  if (lane === 'temporal') strings.push(fields.unit ?? '', fields.count ?? '', fields.granularity ?? '');
  else if (fields.operation === 'materialize') strings.push(fields.family, fields.zeroSign);
  const reject = () => { throw new RangeError('Playground request exceeds the request budget.'); };
  let lowerBound = 0;
  for (const value of strings) { lowerBound += value.length; if (lowerBound > maxBytes) reject(); }
  if (lane === 'temporal') for (const value of UNARY.has(fields.operation) ? [fields.left] : [fields.left, fields.right]) {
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
  const text = JSON.stringify(buildRequest(lane, fields), null, 2);
  if (text.length > maxBytes || new TextEncoder().encode(text).length > maxBytes) reject();
  return text;
}
export function fieldsForOperand(value, comparison = false) {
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

export function displayTemporal(temporal) {
  if (temporal.category === 'civilDate') return temporal.value;
  return temporal.ranges.slice(0, 4).map(r => r.start === r.end ? r.start : r.start + ' … ' + r.end).join(' ∪ ')
    + (temporal.ranges.length > 4 ? ` … (${temporal.ranges.length} ranges)` : '');
}
