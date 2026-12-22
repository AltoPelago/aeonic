import { types } from 'node:util';
import { Buffer } from 'node:buffer';
import { URL, URLSearchParams } from 'node:url';

// Adapted from civil-day admission. The string contract checks aggregate
// bytes AFTER traversal, including malformed scalar and node checks.
const invalid = Symbol('invalid_request');
export const exceeded = Symbol('resource_limit');
export const record = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
export const shape = (x, keys) =>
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

// Some internal slots vanish during cloning, and a very deep sibling
// can exceed the host clone stack. Check these brands per node using
// intrinsic readers, without looking up methods on caller-owned values.
const brandReaders = [
  Object.getOwnPropertyDescriptor(AbortController.prototype, 'signal').get,
  WeakRef.prototype.deref,
  Intl.Collator.prototype.resolvedOptions,
  Object.getOwnPropertyDescriptor(URL.prototype, 'protocol').get,
  Object.getOwnPropertyDescriptor(URLSearchParams.prototype, 'size').get,
];
function hasHostBrand(value) {
  for (const read of brandReaders) {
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
  if (!array && hasHostBrand(obj)) throw invalid;
}

// Only pending siblings and active ancestors are retained. Each shared
// occurrence spends nodes before its children can be visited.
export function admit(root, limits, decoded) {
  if (decoded) root = decode(root, limits.rawInputBytes);
  let bytes = limits.logicalRequestBytes,
    text = limits.textBytes,
    nodes = limits.nodes;
  function spend(n) {
    bytes -= n;
  }
  const sizes = new Map();
  function string(s) {
    const cached = sizes.get(s);
    if (cached) {
      text -= cached.text;
      spend(cached.bytes);
      return;
    }
    const startText = text,
      startBytes = bytes;
    spend(2);
    for (const ch of s) {
      const cp = ch.codePointAt(0);
      if (cp >= 0xd800 && cp <= 0xdfff) throw invalid;
      const size = Buffer.byteLength(ch);
      text -= size;
      spend(ch === '"' || ch === '\\' ? 2 : cp < 32 ? ([8, 9, 10, 12, 13].includes(cp) ? 2 : 6) : size);
    }
    sizes.set(s, { text: startText - text, bytes: startBytes - bytes });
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

      const out = Array.isArray(v) ? [] : Object.create(null);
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
    if (Array.isArray(frame.out)) frame.out.push(child);
    else frame.out[key] = child;
  }
  if (bytes < 0 || text < 0) throw exceeded;
  // Non-cloneable internal slots (including WeakRef and Intl.Collator)
  // can survive prototype replacement. Only ask the platform to check
  // after rejecting accessors, proxies and oversized native graphs.
  if (!decoded && root && typeof root === 'object') {
    try {
      const pending = [structuredClone(root)];
      const seen = new Set();
      while (pending.length) {
        const node = pending.pop();
        if (seen.has(node)) continue;
        seen.add(node);
        if (!Array.isArray(node) && Object.getPrototypeOf(node) !== Object.prototype) throw invalid;
        for (const child of Object.values(node)) {
          if (child && typeof child === 'object') pending.push(child);
        }
      }
    } catch (error) {
      // Raised depth limits may exceed the platform clone stack. The
      // descriptor-only traversal above remains the source of the data.
      if (!(error instanceof RangeError)) throw invalid;
    }
  }
  return result;
}
