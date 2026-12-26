import { inspect } from './list-values.js';
import { types } from 'node:util';
import { admit, exceeded, record, shape } from './string-admission.js';

export const BINDING = 'aeonic.operations.list.v1';
export const PROFILE = 'aeon.list.v1';
export const CAPABILITY = 'ListOperations';
export const LIMITS = Object.freeze({
  rawInputBytes: 65536,
  logicalRequestBytes: 65536,
  depth: 32,
  nodes: 8192,
  textBytes: 65536,
  numericBytes: 4096,
  inputElements: 1024,
  outputElements: 1024,
  concatOperands: 256,
  listWork: 65536,
  resultBytes: 262144,
});

const arity = {
  concat: [2, Infinity],
  length: [1, 1],
  at: [2, 2],
  slice: [2, 3],
  reverse: [1, 1],
};
const decimal = /^([+-]?)((?:0|[1-9][0-9]*)(?:\.[0-9]+)?|\.[0-9]+)(?:[eE]([+-]?[0-9]+))?$/;
const histories = ['none-declared', 'approximation-declared'];
const own = Object.hasOwn;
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
    if (!Number.isInteger(n) || n < 0 || n > 2147483647) throw new TypeError('Invalid list limit');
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

// Validate the whole operand before family selection. As in String 0.1,
// only a bounded magnitude is needed after proving exact integrality.
function operand(x, index, budget, revised) {
  const bad = () => {
    throw 'invalid_operand';
  };
  if (!record(x)) bad();
  const bundled = !own(x, 'category');
  if (bundled) {
    if (
      !record(x.number) ||
      !(
        (shape(x, ['number', 'history']) && histories.includes(x.history)) ||
        (shape(x, ['number']) && x.number.category === 'finiteNumber')
      )
    )
      bad();
    x = x.number;
    if (!['finiteNumber', 'exactNumber', 'exactRational'].includes(x.category)) bad();
  }
  if (!bundled || x.category === 'finiteNumber') {
    const { duplicate } = inspect(x, revised);
    if (x.category === 'finiteNumber') {
      budget.numericBytes -= x.value.length;
      if (budget.numericBytes < 0) throw exceeded;
    }
    if (duplicate) throw 'duplicate_identity';
    if (!index) {
      if (x.category !== 'list') throw 'incompatible_operand';
      if ((budget.inputElements -= x.elements.length) < 0) throw exceeded;
      return x.elements;
    }
    if (x.category !== 'finiteNumber') throw 'incompatible_operand';
    const [, sign, mantissa, exp = '0'] = decimal.exec(x.value.replaceAll('_', ''));
    const n = position(sign, mantissa, exp);
    if (n === null) throw 'invalid_index';
    return n;
  }
  let parts;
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
  if (!index) throw 'incompatible_operand';
  const n = parts ? position(...parts) : null;
  if (n === null) throw 'invalid_index';
  return n;
}

// Admission has already made each occurrence independent. Normalize the
// public prototype and count compact JSON without recursive serialization.
function outputBytes(root) {
  const stack = [root];
  let bytes = 0;
  while (stack.length) {
    const v = stack.pop();
    if (!v || typeof v !== 'object') {
      bytes += Buffer.byteLength(JSON.stringify(v));
      continue;
    }
    const array = Array.isArray(v);
    if (!array) Object.setPrototypeOf(v, Object.prototype);
    const keys = Object.keys(v);
    bytes += 2 + Math.max(keys.length - 1, 0);
    for (const k of keys) {
      if (!array) bytes += Buffer.byteLength(JSON.stringify(k)) + 1;
      stack.push(v[k]);
    }
  }
  return bytes;
}
function run(request, raw, profile, available, limit, revised) {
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
    Object.keys(p).some((k) => k !== 'profile' && k !== 'referencePolicy') ||
    (own(p, 'profile') && typeof p.profile !== 'string')
  )
    return fail('policy', 'invalid_policy');
  if ((p.profile ?? profile) !== PROFILE) return fail('policy', 'unsupported_profile');

  if (own(p, 'referencePolicy') && p.referencePolicy !== 'preservePath')
    return fail('policy', 'invalid_policy');
  if (op === 'concat' && args.length > limit.concatOperands) return fail('operand');
  const budget = { ...limit };
  let values;
  try {
    values = args.map((a, i) => operand(a, i > 0 && (op === 'slice' || op === 'at'), budget, revised));
  } catch (e) {
    if (e === exceeded) return fail('operand');
    if (typeof e === 'string') return fail('operand', e);
    throw e;
  }

  const [items, a, b] = values;
  const n = items.length;
  const clamp = (i) => Math.min(n, Math.max(0, i < 0 ? n + i : i));
  const start = op === 'slice' ? clamp(a) : 0;
  const end = op === 'slice' && b !== undefined ? clamp(b) : n;
  const count =
    op === 'slice'
      ? Math.max(0, end - start)
      : op === 'reverse' || op === 'concat'
        ? limit.inputElements - budget.inputElements
        : 0;
  if (count + 1 > limit.listWork) return fail('work');
  work = String(count + 1);
  let value;
  if (op === 'length') value = { category: 'finiteNumber', value: String(n) };
  else if (op === 'at') {
    value = items.at(a);
    if (value === undefined) return fail('bounds', 'index_out_of_range');
  } else {
    const elements =
      op === 'reverse' ? items.slice().reverse() : op === 'concat' ? values.flat(1) : items.slice(start, end);
    value = { category: 'list', elements };
  }
  const { duplicate, referencesPresent } = inspect(value, revised);
  if (duplicate) return fail('identity', 'duplicate_identity');
  if (value.category === 'list' && value.elements.length > limit.outputElements) return fail('output');
  const result = { outcome: 'value', operation: op, value, metadata: { referencesPresent }, work };
  return outputBytes(result) > limit.resultBytes ? fail('output') : result;
}
export function createListContext(options = {}) {
  const {
    profile = PROFILE,
    capabilities = [CAPABILITY],
    resourceLimits, target,
  } = settings(options, ['profile', 'capabilities', 'resourceLimits', 'target']);
  if (target !== undefined && target !== 'header-prose') throw new TypeError('Unknown target');
  if (
    typeof profile !== 'string' ||
    types.isProxy(capabilities) ||
    !Array.isArray(capabilities) ||
    capabilities.length > 1 ||
    (capabilities.length && Object.getOwnPropertyDescriptor(capabilities, '0')?.value !== CAPABILITY)
  )
    throw new TypeError('Invalid list context');
  const available = capabilities.length === 1;
  const base = limits(LIMITS, resourceLimits);
  function evaluate(request, raw, options = {}) {
    const overrides = settings(options, ['resourceLimits']);
    return run(request, raw, profile, available, limits(base, overrides.resourceLimits), target === 'header-prose');
  }
  return Object.freeze({
    evaluate: (request, options) => evaluate(request, false, options),
    evaluateText: (text, options) => evaluate(text, true, options),
  });
}
export function evaluateList(request, options) {
  return createListContext(options).evaluate(request);
}
export function evaluateListText(text, options) {
  return createListContext(options).evaluateText(text);
}
export function listOperation(operation, operands, policy, options) {
  const request = { binding: BINDING, operation, input: { operands } };
  if (policy !== undefined) request.policy = policy;
  return evaluateList(request, options);
}
