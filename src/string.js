import { types } from 'node:util';
import { admit, exceeded, record, shape } from './string-admission.js';

export const BINDING = 'aeonic.operations.string.v1';
export const PROFILE = 'aeon.string.scalar.v1';
export const CAPABILITY = 'StringOperations';
export const LIMITS = Object.freeze({
  rawInputBytes: 65536,
  logicalRequestBytes: 65536,
  depth: 32,
  nodes: 8192,
  textBytes: 65536,
  numericBytes: 4096,
  inputScalars: 32768,
  outputScalars: 32768,
  concatOperands: 256,
  stringWork: 65536,
  resultBytes: 262144,
});

const arity = {
  concat: [2, Infinity],
  length: [1, 1],
  charAt: [2, 2],
  slice: [2, 3],
  contains: [2, 2],
  trim: [1, 1],
};
const space = /[\x09-\x0d\x20\x85\xa0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]/u;
const decimal = /^([+-]?)((?:0|[1-9][0-9]*)(?:\.[0-9]+)?|\.[0-9]+)(?:[eE]([+-]?[0-9]+))?$/;
const histories = ['none-declared', 'approximation-declared'];
const own = Object.hasOwn;
const scalarCount = (s) => {
  let n = 0;
  for (const ch of s) n++;
  return n;
};

function settings(value, keys) {
  if (
    !record(value) ||
    types.isProxy(value) ||
    ![Object.prototype, null].includes(Object.getPrototypeOf(value))
  )
    throw new TypeError('Expected settings object');
  const copy = Object.create(null);
  for (const key of Reflect.ownKeys(value)) {
    const d = Object.getOwnPropertyDescriptor(value, key);
    if (!keys.includes(key) || !d.enumerable || !own(d, 'value') || d.value === undefined)
      throw new TypeError('Invalid setting');
    copy[key] = d.value;
  }
  return copy;
}
function limits(base, overrides = {}) {
  const result = { ...base };
  for (const [k, n] of Object.entries(settings(overrides, Object.keys(base)))) {
    if (!Number.isInteger(n) || n < 0 || n > 2147483647) throw new TypeError('Invalid string limit');
    result[k] = n;
  }
  return Object.freeze(result);
}

// Only indices within the maximum possible input length need their exact
// magnitude. Keep integrality exact even for exponents with thousands of digits.
function position(sign, mantissa, exponent) {
  const dot = mantissa.indexOf('.');
  const digits = mantissa.replace('.', '').replace(/^0+/, '');
  if (!digits) return 0;
  let end = digits.length;
  while (digits[end - 1] === '0') end--;
  // Saturate only beyond every possible mantissa length. All arithmetic
  // below then stays in the exactly representable small integer range.
  let shift = 0;
  for (const digit of exponent) {
    if (digit === '-' || digit === '+') continue;
    shift = shift * 10 + digit.charCodeAt(0) - 48;
    if (shift > mantissa.length + 10) break;
  }
  const power =
    (exponent[0] === '-' ? -shift : shift) - (dot < 0 ? 0 : mantissa.length - dot - 1) + digits.length - end;
  if (power < 0) return null;
  const magnitude = end + power > 10 ? 10000000000 : Number(digits.slice(0, end)) * 10 ** power;
  return sign === '-' ? -magnitude : magnitude;
}

function coprime(a, b) {
  while (b !== 0n) [a, b] = [b, a % b];
  return a === 1n;
}
function operand(x, index, budget) {
  const bad = () => {
    throw 'invalid_operand';
  };
  if (!record(x)) bad();
  if (own(x, 'category')) {
    if (typeof x.category !== 'string' || !x.category) bad();
    if (x.category === 'string') {
      if (!shape(x, ['category', 'value']) || typeof x.value !== 'string') bad();
      if (index) throw 'incompatible_operand';
      if ((budget.inputScalars -= scalarCount(x.value)) < 0) throw exceeded;
      return x.value;
    }
    if (x.category === 'boolean' && (!shape(x, ['category', 'value']) || typeof x.value !== 'boolean')) bad();
    if (['exactNumber', 'exactRational'].includes(x.category)) bad();
    if (x.category !== 'finiteNumber') throw 'incompatible_operand';
  } else {
    if (
      !record(x.number) ||
      !(
        (shape(x, ['number', 'history']) && histories.includes(x.history)) ||
        (shape(x, ['number']) && x.number.category === 'finiteNumber')
      )
    )
      bad();
    x = x.number;
  }
  let parts;
  if (x.category === 'finiteNumber') {
    if (!shape(x, ['category', 'value']) || typeof x.value !== 'string') bad();
    const match = decimal.exec(x.value);
    if (!match) bad();
    budget.numericBytes -= x.value.length;
    parts = [match[1], match[2], match[3] ?? '0'];
  } else {
    const rational = x.category === 'exactRational';
    const keys = ['category', 'coefficient', 'exponent'];
    if (rational) keys.push('denominator');
    const { coefficient: c, exponent: e, denominator: d } = x;
    if (
      (!rational && x.category !== 'exactNumber') ||
      !shape(x, keys) ||
      typeof c !== 'string' ||
      typeof e !== 'string' ||
      !/^(?:0|-?[1-9][0-9]*)$/.test(e) ||
      !((c === '0' && !rational && e === '0') || /^-?[1-9](?:[0-9]*[1-9])?$/.test(c)) ||
      (rational && (typeof d !== 'string' || !/^(?:[379]|[1-9][0-9]*[1379])$/.test(d)))
    )
      bad();
    budget.numericBytes -= c.length + e.length + (rational ? d.length : 0);
    if (budget.numericBytes < 0) throw exceeded;
    if (rational && !coprime(BigInt(c.replace('-', '')), BigInt(d))) bad();
    if (!rational) parts = [c[0], c.replace('-', ''), e];
  }
  if (budget.numericBytes < 0) throw exceeded;
  if (!index) throw 'incompatible_operand';
  const n = parts ? position(...parts) : null;
  if (n === null) throw 'invalid_index';
  return n;
}

function run(request, raw, profile, available, limit) {
  let work = '0';
  const fail = (stage, reason = 'resource_limit') => ({ outcome: 'diagnostic', stage, reason, work });
  let r;
  try {
    r = admit(request, limit, raw);
  } catch (e) {
    return fail('admission', e === exceeded ? 'resource_limit' : 'invalid_request');
  }
  const keys = ['binding', 'operation', 'input'];
  if (!shape(r, keys) && !shape(r, [...keys, 'policy'])) return fail('shape', 'invalid_request');
  const { operation: op, input } = r;
  if (r.binding !== BINDING) return fail('shape', 'unsupported_binding');
  if (typeof op !== 'string' || !own(arity, op)) return fail('shape', 'unsupported_operation');
  if (!available) return fail('shape', 'unsupported_capability');
  const args = input?.operands;
  const [min, max] = arity[op];
  if (!shape(input, ['operands']) || !Array.isArray(args) || args.length < min || args.length > max)
    return fail('shape', 'invalid_request');
  const p = own(r, 'policy') ? r.policy : Object.create(null);
  if (
    !record(p) ||
    Object.keys(p).some((k) => k !== 'profile' && !(k === 'mode' && op === 'trim')) ||
    (own(p, 'profile') && typeof p.profile !== 'string')
  )
    return fail('policy', 'invalid_policy');
  if ((p.profile ?? profile) !== PROFILE) return fail('policy', 'unsupported_profile');
  const mode = own(p, 'mode') ? p.mode : 'both';
  if (!['start', 'end', 'both'].includes(mode)) return fail('policy', 'invalid_policy');
  if (op === 'concat' && args.length > limit.concatOperands) return fail('operand');
  const budget = { ...limit };
  let values;
  try {
    values = args.map((a, i) => operand(a, i > 0 && (op === 'slice' || op === 'charAt'), budget));
  } catch (e) {
    if (e === exceeded) return fail('operand');
    if (typeof e === 'string') return fail('operand', e);
    throw e;
  }
  const total = limit.inputScalars - budget.inputScalars;
  if (total + 1 > limit.stringWork) return fail('work');
  work = String(total + 1);
  const [s, a, b] = values;
  let category = 'string',
    value;
  switch (op) {
    case 'length':
      category = 'finiteNumber';
      value = String(total);
      break;
    case 'contains':
      category = 'boolean';
      value = s.includes(a);
      break;
    case 'charAt':
      value = Array.from(s).at(a);
      if (value === undefined) return fail('bounds', 'index_out_of_range');
      break;
    case 'slice':
      value = Array.from(s).slice(a, b).join('');
      break;
    case 'concat':
      if (total > limit.outputScalars) return fail('output');
      value = values.join('');
      break;
    case 'trim': {
      let start = 0,
        end = s.length;
      if (mode !== 'end') while (start < end && space.test(s[start])) start++;
      if (mode !== 'start') while (end > start && space.test(s[end - 1])) end--;
      value = s.slice(start, end);
      break;
    }
  }
  if (category === 'string' && scalarCount(value) > limit.outputScalars) return fail('output');
  const result = { outcome: 'value', operation: op, value: { category, value }, work };
  return Buffer.byteLength(JSON.stringify(result)) > limit.resultBytes ? fail('output') : result;
}

export function createStringContext(options = {}) {
  const {
    profile = PROFILE,
    capabilities = [CAPABILITY],
    resourceLimits,
  } = settings(options, ['profile', 'capabilities', 'resourceLimits']);
  if (
    typeof profile !== 'string' ||
    types.isProxy(capabilities) ||
    !Array.isArray(capabilities) ||
    capabilities.length > 1 ||
    (capabilities.length && Object.getOwnPropertyDescriptor(capabilities, '0')?.value !== CAPABILITY)
  )
    throw new TypeError('Invalid string context');
  const available = capabilities.length === 1;
  const base = limits(LIMITS, resourceLimits);
  function evaluate(request, raw, options = {}) {
    const overrides = settings(options, ['resourceLimits']);
    return run(request, raw, profile, available, limits(base, overrides.resourceLimits));
  }
  return Object.freeze({
    evaluate: (request, options) => evaluate(request, false, options),
    evaluateText: (text, options) => evaluate(text, true, options),
  });
}
export function evaluateString(request, options) {
  return createStringContext(options).evaluate(request);
}
export function evaluateStringText(text, options) {
  return createStringContext(options).evaluateText(text);
}
export function stringOperation(operation, operands, policy, options) {
  const request = { binding: BINDING, operation, input: { operands } };
  if (policy !== undefined) request.policy = policy;
  return evaluateString(request, options);
}
