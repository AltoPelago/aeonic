import { types } from 'node:util';
import { Buffer } from 'node:buffer';
import { URL, URLSearchParams } from 'node:url';
import { parseClaim, namedZone, coordinateText, nanos } from './wtc-data.js';

export const BINDING = 'aeonic.operations.temporal.wtc-civil-day.v1';
export const PROFILE = 'aeon.wtc.civil-day.v1';
export const CAPABILITY = 'Aeonic.Operations.Temporal.WTC.CivilDayShift';
export const LIMITS = Object.freeze({
  rawInputBytes: 65536,
  logicalRequestBytes: 65536,
  depth: 32,
  nodes: 8192,
  textBytes: 65536,
  countDigits: 7,
  calendarWork: 1,
  resultBytes: 262144,
  rawOutputBytes: 262144,
});

const invalid = Symbol('invalid_request');
const exceeded = Symbol('resource_limit');
const record = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const shape = (x, keys) =>
  record(x) && Object.keys(x).length === keys.length && keys.every((k) => Object.hasOwn(x, k));

// Internal slots survive replacement of the prototype. Use native brand
// checks only. Symbol.toStringTag and host property reads can run user code.
const special = [
  types.isArgumentsObject,
  types.isAnyArrayBuffer,
  types.isArrayBufferView,
  types.isBoxedPrimitive,
  types.isDate,
  types.isExternal,
  types.isGeneratorObject,
  types.isMap,
  types.isMapIterator,
  types.isModuleNamespaceObject,
  types.isNativeError,
  types.isPromise,
  types.isRegExp,
  types.isSet,
  types.isSetIterator,
  types.isWeakMap,
  types.isWeakSet,
];

function plain(value) {
  if (types.isProxy(value) || special.some((check) => check(value))) return false;
  const proto = Object.getPrototypeOf(value);
  if (!proto || types.isProxy(proto)) return proto === null && !Array.isArray(value);
  const ctor = Object.getOwnPropertyDescriptor(proto, 'constructor')?.value;
  const expected = Array.isArray(value) ? Array : Object;
  return (
    typeof ctor === 'function' &&
    !types.isProxy(ctor) &&
    Object.getOwnPropertyDescriptor(ctor, 'prototype')?.value === proto &&
    Function.prototype.toString.call(ctor) === Function.prototype.toString.call(expected)
  );
}

// Decode before logical admission. Use ordered entries even for integer-like
// member names. A numeric token remains an opaque prohibited scalar.
function decode(raw, limit) {
  if (typeof raw === 'string') {
    if (raw.length > limit || Buffer.byteLength(raw) > limit) throw exceeded;
    // Reject isolated literal halves before unescaping can combine them.
    if (/[\ud800-\udfff]/u.test(raw)) throw invalid;
  } else {
    if (!types.isUint8Array(raw)) throw invalid;
    const byteLength = Object.getOwnPropertyDescriptor(
      Object.getPrototypeOf(Uint8Array.prototype),
      'byteLength',
    ).get;
    if (byteLength.call(raw) > limit) throw exceeded;
    raw = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(raw);
  }
  const tokens =
    /[ \t\r\n]*(?:"(?:[^"\\\u0000-\u001f]|\\(?:["\\/bfnrt]|u[\da-fA-F]{4}))*"|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null|[{}[\],:])/y;
  let pos = 0;
  function next() {
    tokens.lastIndex = pos;
    const match = tokens.exec(raw);
    if (!match) throw invalid;
    pos = tokens.lastIndex;
    return match[0].trimStart();
  }
  function string(token) {
    if (token[0] !== '"') throw invalid;
    const value = JSON.parse(token);
    if (/[\ud800-\udfff]/u.test(value)) throw invalid;
    return value;
  }
  const stack = [];
  function value(token) {
    if (token === '{' || token === '[') {
      const container = token === '{' ? new Map() : [];
      stack.push(container);
      return container;
    }
    if (token[0] === '"') return string(token);
    if (token === 'true' || token === 'false' || token === 'null') return JSON.parse(token);
    if (/^[-0-9]/.test(token)) return invalid;
    throw invalid;
  }
  const root = value(next());
  while (stack.length) {
    const parent = stack.at(-1);
    const array = Array.isArray(parent);
    let token = next();
    if (token === (array ? ']' : '}')) {
      stack.pop();
      continue;
    }
    if (array ? parent.length : parent.size) {
      if (token !== ',') throw invalid;
      token = next();
    }
    if (array) parent.push(value(token));
    else {
      const key = string(token);
      if (parent.has(key) || next() !== ':') throw invalid;
      parent.set(key, value(next()));
    }
  }
  if (/[^ \t\r\n]/.test(raw.slice(pos))) throw invalid;
  return root;
}

// Node 20 can clone these two built-ins as ordinary records after their
// prototypes are stripped. Check private slots with the built-in accessors
// directly, without reading any caller-supplied protocol or size property.
const urlBrands = [
  Object.getOwnPropertyDescriptor(URL.prototype, 'protocol').get,
  Object.getOwnPropertyDescriptor(URLSearchParams.prototype, 'size').get,
];
function hasUrlBrand(value) {
  for (const read of urlBrands) {
    try {
      read.call(value);
      return true;
    } catch (error) {
      if (!(error instanceof TypeError)) throw error;
    }
  }
  return false;
}

function* members(obj, decoded) {
  if (decoded) {
    yield* obj.entries();
    return;
  }
  if (!plain(obj)) throw invalid;
  const array = Array.isArray(obj);
  let count = 0;
  if (array) {
    for (; count < obj.length; count++) yield [count, Object.getOwnPropertyDescriptor(obj, count)];
  }
  // Avoid creating a full key array before the first child has spent a
  // node. Only audit hidden keys after admitting the enumerable surface.
  for (const key in obj) {
    if (!Object.hasOwn(obj, key)) continue;
    if (array) {
      if (!/^(0|[1-9][0-9]*)$/.test(key) || Number(key) >= count) throw invalid;
    } else {
      count++;
      yield [key, Object.getOwnPropertyDescriptor(obj, key)];
    }
  }
  if (Reflect.ownKeys(obj).length !== count + (array ? 1 : 0)) throw invalid;
  if (!array && hasUrlBrand(obj)) throw invalid;
}

// Only pending siblings and active ancestors are retained. Each shared
// occurrence spends nodes before its children can be visited.
function admit(root, limits, decoded) {
  let bytes = limits.logicalRequestBytes,
    text = limits.textBytes,
    nodes = limits.nodes;
  function spend(n) {
    if ((bytes -= n) < 0) throw exceeded;
  }
  function string(s) {
    spend(2);
    for (const ch of s) {
      const cp = ch.codePointAt(0);
      if (cp >= 0xd800 && cp <= 0xdfff) throw invalid;
      const size = Buffer.byteLength(ch);
      if ((text -= size) < 0) throw exceeded;
      spend(ch === '"' || ch === '\\' ? 2 : cp < 32 ? ([8, 9, 10, 12, 13].includes(cp) ? 2 : 6) : size);
    }
  }
  const active = new Set(),
    stack = [];
  function enter(v) {
    if (typeof v === 'string') string(v);
    else if (v === null || typeof v === 'boolean') spend(v === false ? 5 : 4);
    else {
      if (typeof v !== 'object' || types.isProxy(v)) throw invalid;
      if (stack.length >= limits.depth) throw exceeded;
      if (active.has(v)) throw invalid;
      spend(2);
      active.add(v);
      if (stack.length) stack.at(-1).nested = true;
      const out = decoded ? (Array.isArray(v) ? [] : Object.create(null)) : null;
      stack.push({ v, out, iterator: members(v, decoded), first: true });
      return out;
    }
    return v;
  }
  if (--nodes < 0) throw exceeded;
  const result = enter(root);
  while (stack.length) {
    const frame = stack.at(-1),
      step = frame.iterator.next();
    if (step.done) {
      // A scalar-only record can be checked now, before a later sibling
      // exhausts a guard or a deep ancestor reaches the native clone stack.
      // Never clone a subtree until all of its descriptors have passed.
      if (!decoded && !frame.nested && !Array.isArray(frame.v)) {
        const snapshot = structuredClone(frame.v);
        if (Object.getPrototypeOf(snapshot) !== Object.prototype) throw invalid;
      }
      active.delete(frame.v);
      stack.pop();
      continue;
    }
    const [key, item] = step.value;
    if (!frame.first) spend(1);
    frame.first = false;
    if (typeof key === 'string') {
      string(key);
      spend(1);
    }
    if (--nodes < 0) throw exceeded;
    if (!decoded && (!item?.enumerable || !Object.hasOwn(item, 'value'))) throw invalid;
    const child = enter(decoded ? item : item.value);
    if (decoded) frame.out[key] = child;
  }
  // Only after every descriptor and budget check, snapshot native data.
  // The platform also rejects non-cloneable internal slots (e.g. WeakRef
  // or an iterator disguised as a record) without consuming the iterator.
  if (decoded) return result;
  try {
    const snapshot = structuredClone(root);
    // Some host instances can be cloned but lose ordinary fields and
    // recover a built-in prototype. Reject them even in nested positions.
    const pending = [snapshot];
    while (pending.length) {
      const value = pending.pop();
      if (value === null || typeof value !== 'object') continue;
      if (!Array.isArray(value) && Object.getPrototypeOf(value) !== Object.prototype) throw invalid;
      for (const key of Object.keys(value)) pending.push(value[key]);
    }
    return snapshot;
  } catch (error) {
    // A raised depth limit can admit plain graphs beyond the host clone
    // stack. Keep the already checked input for synchronous shape checks.
    if (error instanceof RangeError) return root;
    throw error;
  }
}

function evaluate(input, raw, limits, profile, available) {
  let claim,
    calendar = '0';
  function fail(reason, stage, location) {
    const result = { outcome: 'diagnostic', reason, stage, location, work: { calendar } };
    if (claim && Buffer.byteLength(JSON.stringify({ ...result, claim })) <= 4096) result.claim = claim;
    return result;
  }
  let req;
  try {
    req = admit(raw ? decode(input, limits.rawInputBytes) : input, limits, raw);
  } catch (error) {
    return fail(error === exceeded ? 'resource_limit' : 'invalid_request', 'admission', 'root');
  }
  const badShape = (reason) => fail(reason, 'shape', 'root');
  if (!shape(req, ['binding', 'operation', 'input', 'policy'])) return badShape('invalid_request');
  if (req.binding !== BINDING) return badShape('unsupported_binding');
  if (req.operation !== 'shiftCivilDay') return badShape('unsupported_operation');
  if (!available) return badShape('unsupported_capability');
  if (!shape(req.input, ['claim'])) return badShape('invalid_request');
  const policy = req.policy,
    badPolicy = (reason) => fail(reason, 'policy', 'policy');
  if (!record(policy) || Object.keys(policy).some((k) => k !== 'count' && k !== 'profile'))
    return badPolicy('invalid_policy');
  const selected = Object.hasOwn(policy, 'profile') ? policy.profile : profile;
  if (typeof selected !== 'string') return badPolicy('invalid_policy');
  if (selected !== PROFILE) return badPolicy('unsupported_profile');
  if (!Object.hasOwn(policy, 'count')) return badPolicy('invalid_policy');
  const count = policy.count;
  if (typeof count !== 'string' || !/^(?:0|-?[1-9]\d*)$/.test(count)) return badPolicy('invalid_policy');
  const digits = count.length - Number(count[0] === '-');
  if (digits > limits.countDigits) return badPolicy('resource_limit');

  const source = req.input.claim,
    reject = (reason) => fail(reason, 'input', 'claim');
  if (!shape(source, ['datatype', 'text']) || source.datatype !== 'wtc' || typeof source.text !== 'string')
    return reject('invalid_operand');
  const parsed = parseClaim(source.text);
  // The shared reader also recognizes reduced clocks. Reject a seconds
  // field without minutes and any normalization inside the authored zone.
  if (
    !parsed ||
    (parsed.second && !parsed.minute) ||
    parsed.zone !== source.text.slice(source.text.indexOf('&') + 1)
  )
    return reject('malformed_wtc');
  if (parsed.second === '60') return reject('unsupported_second');
  if (parsed.fraction.length > 9) return reject('unsupported_fraction_precision');
  if (parsed.date.length !== 10 || !parsed.second) return reject('incomplete_civil_fields');
  if (parsed.anchor === 'Z') return reject('unsupported_temporal_anchor');
  if (!namedZone(parsed.zone)) return reject('unsupported_temporal_context');
  claim = { datatype: 'wtc', text: source.text };
  if (!limits.calendarWork) return fail('resource_limit', 'calendar', 'work');
  calendar = '1';
  const target = digits <= 7 && coordinateText(parsed.position + BigInt(count) * 86400n * nanos);
  if (!target) return fail('target_year_out_of_range', 'calendar', 'target');
  const offsetDisposition =
    count === '0'
      ? 'preserved'
      : !parsed.anchor
        ? 'absent'
        : parsed.anchor === '-00:00'
          ? 'unknownPreserved'
          : 'knownOffsetOmitted';
  const end = source.text.indexOf('&') - (offsetDisposition === 'knownOffsetOmitted' ? 6 : 0);
  const text = target.slice(0, 10) + source.text.slice(10, end) + '&' + parsed.zone;
  const result = {
    outcome: 'derived',
    operation: req.operation,
    count,
    claim,
    derivedClaim: { datatype: 'wtc', text },
    offsetDisposition,
    work: { calendar },
  };
  return Buffer.byteLength(JSON.stringify(result)) > Math.min(limits.resultBytes, limits.rawOutputBytes)
    ? fail('resource_limit', 'output', 'result')
    : result;
}

function settings(base, overrides) {
  if (!record(overrides) || !plain(overrides)) throw new TypeError('Expected resource limits');
  const out = { ...base };
  for (const key of Reflect.ownKeys(overrides)) {
    const n = Object.getOwnPropertyDescriptor(overrides, key).value;
    if (!Object.hasOwn(base, key) || !Number.isInteger(n) || n < 0 || n > 2147483647)
      throw new TypeError('Invalid resource limit');
    out[key] = n;
  }
  return out;
}

export function createCivilDayContext(options = {}) {
  const config = {};
  if (!record(options) || !plain(options)) throw new TypeError('Expected context settings');
  for (const key of Reflect.ownKeys(options)) {
    const value = Object.getOwnPropertyDescriptor(options, key).value;
    if (!['profile', 'capabilities', 'resourceLimits'].includes(key) || value === undefined)
      throw new TypeError('Invalid context setting');
    config[key] = value;
  }
  const { profile, capabilities = [CAPABILITY], resourceLimits = {} } = config;
  if (profile !== undefined && profile !== PROFILE) throw new TypeError('Invalid profile');
  if (
    !Array.isArray(capabilities) ||
    !plain(capabilities) ||
    capabilities.length > 1 ||
    (capabilities.length && Object.getOwnPropertyDescriptor(capabilities, 0)?.value !== CAPABILITY)
  )
    throw new TypeError('Invalid capabilities');
  const available = capabilities.length === 1;
  const limits = settings(LIMITS, resourceLimits);
  return Object.freeze({
    shiftCivilDay: (request, overrides = {}) =>
      evaluate(request, false, settings(limits, overrides), profile, available),
    shiftCivilDayText: (text, overrides = {}) =>
      evaluate(text, true, settings(limits, overrides), profile, available),
  });
}
export const { shiftCivilDay, shiftCivilDayText } = createCivilDayContext();

export function admitElapsed(input, limits, raw) {
  try {
    return admit(raw ? decode(input, limits.rawInputBytes) : input, limits, raw);
  } catch (error) {
    return error === exceeded ? undefined : invalid;
  }
}
