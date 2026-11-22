import { exceedsJsonDepth, parseStrictJson } from './json.js';
import { RationalJsonNumber } from './rational-json.js';
import { types as nativeTypes } from 'node:util';

export const TEMPORAL_KNOWN_OFFSET_PROFILE = 'aeonic.operations.temporal.known-offset.v1';
export const TEMPORAL_KNOWN_OFFSET_LIMITS = Object.freeze({ maxRequestBytes: 65536, maxRequestDepth: 32,
  maxTemporalCharacters: 1024, maxInputPieces: 1024, maxIntermediatePieces: 1024, maxOutputPieces: 1024,
  maxWork: 2048, maxFractionDigits: 256, maxResultBytes: 262144 });
const OPERATIONS = { conversion: ['convert'], relations: ['equal', 'compare', 'relate'] };
const TAGS = new Set(['knownOffsetDateTime', 'knownOffsetDateTimeSet', 'civilClock', 'civilClockSet', 'civilDateTime', 'civilDateTimeSet', 'civilDate', 'civilDateSet', 'finiteNumber', 'exactNumber', 'exactRational',
  'string', 'boolean', 'symbol', 'positiveInfinity', 'negativeInfinity', 'nan', 'explicitNull', 'explicitAbsence', 'toggle',
  'hex', 'radix', 'encoding', 'separator', 'sansaAddress', 'referenceForm', 'temporal', 'container']);
const GRAINS = ['day', 'month', 'year'], CLOCKS = ['hour', 'minute', 'second'];
const NONE = 'none-declared', CLAMPED = 'clamping-declared', APPROX = 'approximation-declared';
const record = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const scalar = v => typeof v === 'string' && !/[\uD800-\uDFFF]/u.test(v);
const identifier = v => scalar(v) && v.length > 0;
const pointer = (p, k) => scalar(k) ? p + '/' + k.replaceAll('~', '~0').replaceAll('/', '~1') : null;
function scalarOrder(a, b) {
  const x = a[Symbol.iterator](), y = b[Symbol.iterator]();
  for (;;) { const p = x.next(), q = y.next();
    if (p.done || q.done) return p.done === q.done ? 0 : p.done ? -1 : 1;
    if (p.value !== q.value) return p.value.codePointAt(0) - q.value.codePointAt(0);
  }
}
class Failure extends Error {
  constructor(reason, stage, path) { super(reason); this.result = { outcome: 'diagnostic', reason, context: { stage, path } }; }
}
function stop(reason, stage, path) { throw new Failure(reason, stage, path); }
function guarded(action) { try { return action(); } catch (e) { if (e instanceof Failure) return e.result; throw e; } }
function required(v, fields, path, reason, stage) {
  for (const k of fields) if (!Object.hasOwn(v, k)) stop(reason, stage, pointer(path, k));
}
function closed(v, fields, path, reason, stage) {
  for (const k of Object.keys(v).sort(scalarOrder)) if (!fields.includes(k)) stop(reason, stage, pointer(path, k));
}
function configured(options) {
  if (!record(options) || Object.keys(options).some(k => !['resourceLimits', 'capabilities'].includes(k))) throw new TypeError('Invalid trusted options');
  const supplied = Object.hasOwn(options, 'resourceLimits') ? options.resourceLimits : {};
  if (!record(supplied)) throw new TypeError('resourceLimits must be an object');
  for (const [k, v] of Object.entries(supplied)) {
    if (!Object.hasOwn(TEMPORAL_KNOWN_OFFSET_LIMITS, k) || !Number.isSafeInteger(v) || v < 0) throw new TypeError('Invalid resource limit: ' + k);
  }
  const capabilities = Object.hasOwn(options, 'capabilities') ? options.capabilities : ['conversion', 'relations'];
  if (!Array.isArray(capabilities) || !capabilities.length || capabilities.length > 2 || Array.from({ length: capabilities.length }, (_, i) => !Object.hasOwn(capabilities, i) || typeof capabilities[i] !== 'string' || !Object.hasOwn(OPERATIONS, capabilities[i])).some(Boolean) || new Set(capabilities).size !== capabilities.length) throw new TypeError('Invalid trusted capabilities');
  return { limits: { ...TEMPORAL_KNOWN_OFFSET_LIMITS, ...supplied }, available: new Set(capabilities.flatMap(k => OPERATIONS[k])) };
}

// Pure civil calendar: no host Date, timezone or floating-point epoch conversion.
const leap = y => y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0);
const monthLength = (y, m) => m === 2 ? leap(y) ? 29 : 28 : [4, 6, 9, 11].includes(m) ? 30 : 31;
const yearStart = y => 365 * (y - 1) + Math.floor((y - 1) / 4) - Math.floor((y - 1) / 100) + Math.floor((y - 1) / 400) + 1;
function ordinal(y, m, d) { let n = yearStart(y) + d - 1; for (let k = 1; k < m; k++) n += monthLength(y, k); return n; }
const LAST = yearStart(10000) - 1;
function date(n) {
  let lo = 1, hi = 9999;
  while (lo < hi) { const mid = Math.ceil((lo + hi) / 2); if (yearStart(mid) <= n) lo = mid; else hi = mid - 1; }
  let m = 1, d = n - yearStart(lo) + 1;
  while (d > monthLength(lo, m)) { d -= monthLength(lo, m); m++; }
  return { y: lo, m, d };
}
const fullText = n => { const d = date(n); return `${String(d.y).padStart(4, '0')}-${String(d.m).padStart(2, '0')}-${String(d.d).padStart(2, '0')}`; };

// Whole civil seconds are bounded integers below 2^53; fractions remain text.
const B = LAST * 86400, C = (s, f = '') => ({ s, f });
const cmp = (a, b) => a.s !== b.s ? Math.sign(a.s - b.s) : a.f === b.f ? 0 : a.f < b.f ? -1 : 1;
const same = (a, b) => cmp(a, b) === 0;
const piece = (lo, hi = lo, il = true, ih = true) => ({ lo, hi, il, ih });
const empty = p => cmp(p.lo, p.hi) > 0 || same(p.lo, p.hi) && !(p.il && p.ih);
function fields(text, path, limits) {
  if (typeof text !== 'string') stop('invalid_operand', 4, path);
  characters([text], limits.maxTemporalCharacters, path);
  const pattern = /^([0-9]{4}-[0-9]{2}-[0-9]{2})T([0-9]{2}):([0-9]{2}):([0-9]{2})(?:\.([0-9]+))?$(?![\s\S])/u;
  const m = pattern.exec(text); if (!m) stop('invalid_operand', 4, path);
  const [_, ds, hh, mm, ss, raw = ''] = m;
  if (raw.length > limits.maxFractionDigits) stop('resource_limit', 4, path);
  const f = raw;
  if (raw.endsWith('0')) stop('invalid_operand', 4, path);
  const y = Number(ds.slice(0, 4)), mo = ds.length > 5 ? Number(ds.slice(5, 7)) : 1, d = ds.length > 7 ? Number(ds.slice(8)) : 1;
  if (y < 1 || mo < 1 || mo > 12 || d < 1 || d > monthLength(y, mo) || Number(hh) > 23 || Number(mm ?? 0) > 59 || Number(ss ?? 0) > 59) stop('invalid_operand', 4, path);
  const grain = ds.length === 5 ? 'year' : ds.length === 7 ? 'month' : 'day', clock = ss !== undefined ? 'second' : mm !== undefined ? 'minute' : 'hour';
  const start = ordinal(y, mo, d), count = grain === 'year' ? (leap(y) ? 366 : 365) : grain === 'month' ? monthLength(y, mo) : 1;
  return { start, count, grain, clock, seconds: Number(hh) * 3600 + Number(mm ?? 0) * 60 + Number(ss ?? 0), f };
}
function coordinate(text, path, limits) {
  const v = fields(text, path, limits); return C((v.start - 1) * 86400 + v.seconds, v.f);
}
function expand(form) {
  const out = [], width = form.clock === 'hour' ? 3600 : form.clock === 'minute' ? 60 : 0;
  for (let i = 0; i < form.count; i++) {
    const lo = C((form.start - 1 + i) * 86400 + form.seconds, form.f);
    out.push(piece(lo, width ? C(lo.s + width) : lo, true, !width));
  }
  return out;
}
function history(v, path) {
  if (!record(v)) stop('invalid_operand', 4, path);
  required(v, ['clamping', 'approximation'], path, 'invalid_operand', 4); closed(v, ['clamping', 'approximation'], path, 'invalid_operand', 4);
  if (![NONE, CLAMPED].includes(v.clamping)) stop('invalid_operand', 4, path + '/clamping');
  if (![NONE, APPROX].includes(v.approximation)) stop('invalid_operand', 4, path + '/approximation');
  return { clamping: v.clamping, approximation: v.approximation };
}
function offset(text, reason, stage, path, known = false) {
  if (typeof text !== 'string' || !/^(?:Z|[+-](?:[01][0-9]|2[0-3]):[0-5][0-9])$(?![\s\S])/u.test(text) || known && text === '-00:00') stop(reason, stage, path);
  return text === 'Z' ? 0 : (text[0] === '-' ? -1 : 1) * (Number(text.slice(1, 3)) * 3600 + Number(text.slice(4)) * 60);
}
function nominal(text, path, limits) {
  if (typeof text !== 'string') stop('invalid_operand', 4, path);
  characters([text], limits.maxTemporalCharacters, path);
  const parts = text.split('&');
  if (parts.length > 2 || parts.length === 2 && !/^[A-Za-z0-9/_+.\-]+$(?![\s\S])/u.test(parts[1])) stop('invalid_operand', 4, path);
  let body = parts[0], frame = null;
  const suffix = /(Z|[+-][0-9]{2}:[0-9]{2})$(?![\s\S])/u.exec(body);
  if (suffix) { frame = suffix[0]; offset(frame, 'invalid_operand', 4, path); body = body.slice(0, suffix.index); }
  const dated = /^([0-9]{4}-(?:[0-9]{2}(?:-[0-9]{2})?)?)T([0-9]{2})(?::(?:([0-9]{2})(?::([0-9]{2})(?:\.([0-9]+))?)?)?)?$(?![\s\S])/u.exec(body);
  const bare = dated ? null : /^([0-9]{2}):(?:([0-9]{2})(?::([0-9]{2})(?:\.([0-9]+))?)?)?$(?![\s\S])/u.exec(body);
  if (!dated && (!bare || parts.length > 1)) stop('invalid_operand', 4, path);
  const [ds, hh, mm, ss, raw = ''] = dated ? dated.slice(1) : [null, ...bare.slice(1)];
  if (raw.length > limits.maxFractionDigits) stop('resource_limit', 4, path);
  if (Number(hh) > 23 || Number(mm ?? 0) > 59 || Number(ss ?? 0) > 60) stop('invalid_operand', 4, path);
  let start = 1, count = 1, grain = 'undeclared';
  if (ds !== null) {
    const y = Number(ds.slice(0, 4)), mo = ds.length > 5 ? Number(ds.slice(5, 7)) : 1, d = ds.length > 7 ? Number(ds.slice(8)) : 1;
    if (y < 1 || mo < 1 || mo > 12 || d < 1 || d > monthLength(y, mo)) stop('invalid_operand', 4, path);
    grain = ds.length === 5 ? 'year' : ds.length === 7 ? 'month' : 'day'; start = ordinal(y, mo, d);
    count = grain === 'year' ? (leap(y) ? 366 : 365) : grain === 'month' ? monthLength(y, mo) : 1;
  }
  let end = raw.length; while (end && raw.charCodeAt(end - 1) === 48) end--;
  return { start, count, grain, clock: ss !== undefined ? 'second' : mm !== undefined ? 'minute' : 'hour',
    seconds: Number(hh) * 3600 + Number(mm ?? 0) * 60 + Number(ss ?? 0), f: raw.slice(0, end), frame,
    deferred: ds === null || frame === null || frame === '-00:00' || Number(ss ?? 0) === 60 || parts.length > 1 };
}
function operand(v, limits, path, budget) {
  if (!record(v)) stop('invalid_operand', 4, path);
  required(v, ['temporal'], path, 'invalid_operand', 4);
  const t = v.temporal, at = path + '/temporal';
  if (!record(t)) stop('invalid_operand', 4, at);
  if (typeof t.category !== 'string' || !TAGS.has(t.category)) stop('invalid_operand', 4, at + '/category');
  if (t.category === 'knownOffsetDateTimeSet') required(v, ['originDateGranularity', 'originClockForm', 'history', 'originalOffset'], path, 'invalid_operand', 4);
  closed(v, ['temporal', 'originDateGranularity', 'originClockForm', 'history', ...(t.category === 'knownOffsetDateTimeSet' ? ['originalOffset'] : []), 'clockModel', 'timescale'], path, 'invalid_operand', 4);
  const h = Object.hasOwn(v, 'history') ? history(v.history, path + '/history') : { clamping: NONE, approximation: NONE };
  for (const [key, allowed] of [['originDateGranularity', [...GRAINS, 'undeclared']], ['originClockForm', [...CLOCKS, 'undeclared']]]) {
    if (Object.hasOwn(v, key) && !allowed.includes(v[key])) stop('invalid_operand', 4, path + '/' + key);
  }
  if (t.category === 'knownOffsetDateTimeSet' && v.originalOffset !== 'undeclared') offset(v.originalOffset, 'invalid_operand', 4, path + '/originalOffset', true);
  for (const key of ['clockModel', 'timescale']) if (Object.hasOwn(v, key) && !identifier(v[key])) stop('invalid_operand', 4, path + '/' + key);
  let deferred = Object.hasOwn(v, 'clockModel') || Object.hasOwn(v, 'timescale');
  if (!['knownOffsetDateTime', 'knownOffsetDateTimeSet'].includes(t.category)) return { deferred: true };
  let pieces = [], form, frame;
  if (t.category === 'knownOffsetDateTime') {
    required(t, ['value'], at, 'invalid_operand', 4); closed(t, ['category', 'value'], at, 'invalid_operand', 4);
    form = nominal(t.value, at + '/value', limits); frame = form.frame; deferred ||= form.deferred;
    if (!deferred) {
      if (form.count > budget.remaining) stop('resource_limit', 4, at);
      budget.remaining -= form.count; pieces = expand(form);
    }
  } else {
    required(t, ['offset', 'pieces'], at, 'invalid_operand', 4); closed(t, ['category', 'offset', 'pieces'], at, 'invalid_operand', 4);
    offset(t.offset, 'invalid_operand', 4, at + '/offset'); frame = t.offset; deferred ||= frame === '-00:00';
    if (!Array.isArray(t.pieces) || !t.pieces.length) stop('invalid_operand', 4, at + '/pieces');
    if (t.pieces.length > budget.remaining) stop('resource_limit', 4, at + '/pieces');
    budget.remaining -= t.pieces.length; pieces = [];
    for (let i = 0; i < t.pieces.length; i++) {
      const p = t.pieces[i], where = at + '/pieces/' + i;
      if (!record(p)) stop('invalid_operand', 4, where);
      required(p, ['kind'], where, 'invalid_operand', 4);
      if (!['point', 'interval'].includes(p.kind)) stop('invalid_operand', 4, where + '/kind');
      const keys = p.kind === 'point' ? ['at'] : ['start', 'end', 'includeStart', 'includeEnd'];
      required(p, keys, where, 'invalid_operand', 4); closed(p, ['kind', ...keys], where, 'invalid_operand', 4);
      const lowerPath = where + (p.kind === 'point' ? '/at' : '/start');
      const lo = coordinate(p.kind === 'point' ? p.at : p.start, lowerPath, limits); let q;
      if (p.kind === 'point') q = piece(lo);
      else {
        let hi, boundary = false;
        if (record(p.end)) {
          required(p.end, ['boundary'], where + '/end', 'invalid_operand', 4); closed(p.end, ['boundary'], where + '/end', 'invalid_operand', 4);
          if (p.end.boundary !== 'endOfDomain') stop('invalid_operand', 4, where + '/end/boundary');
          hi = C(B); boundary = true;
        } else hi = coordinate(p.end, where + '/end', limits);
        for (const key of ['includeStart', 'includeEnd']) if (typeof p[key] !== 'boolean') stop('invalid_operand', 4, where + '/' + key);
        if (boundary && p.includeEnd) stop('invalid_operand', 4, where + '/includeEnd');
        if (cmp(lo, hi) >= 0) stop('invalid_operand', 4, where + '/end');
        q = piece(lo, hi, p.includeStart, p.includeEnd);
      }
      const previous = pieces.at(-1);
      if (previous && (cmp(previous.hi, q.lo) > 0 || same(previous.hi, q.lo) && (previous.ih || q.il))) stop('invalid_operand', 4, lowerPath);
      pieces.push(q);
    }
  }
  return { pieces, deferred, frame, originalOffset: t.category === 'knownOffsetDateTime' ? frame : v.originalOffset, history: h, origin: { dateGranularity: v.originDateGranularity ?? form?.grain ?? 'undeclared', clockForm: v.originClockForm ?? form?.clock ?? 'undeclared' } };
}
function characters(values, limit, path) {
  let n = 0; for (const value of values) for (const ch of value) if (++n > limit) stop('resource_limit', 4, path);
}
function selection(input, op, limits) {
  const extras = op === 'convert' ? ['destinationOffset'] : [];
  for (const key of ['context', 'policy']) {
    const at = '/input/' + key;
    if (!Object.hasOwn(input, key)) { if (key === 'policy' && extras.length) stop('invalid_policy', 3, at); continue; }
    if (!record(input[key])) stop('invalid_policy', 3, at);
    if (key === 'policy') required(input[key], extras, at, 'invalid_policy', 3);
    closed(input[key], ['profile', ...(key === 'policy' ? extras : [])], at, 'invalid_policy', 3);
  }
  for (const key of ['context', 'policy']) if (Object.hasOwn(input[key] ?? {}, 'profile') && !identifier(input[key].profile)) stop('invalid_policy', 3, '/input/' + key + '/profile');
  const p = input.policy ?? {};
  if (op === 'convert') offset(p.destinationOffset, 'invalid_policy', 3, '/input/policy/destinationOffset', true);
  const owner = Object.hasOwn(p, 'profile') ? 'policy' : Object.hasOwn(input.context ?? {}, 'profile') ? 'context' : null;
  if (!owner) stop('invalid_policy', 3, '/input/policy/profile');
  if (input[owner].profile !== TEMPORAL_KNOWN_OFFSET_PROFILE) stop('unsupported_profile', 3, '/input/' + owner + '/profile');
  return { profile: TEMPORAL_KNOWN_OFFSET_PROFILE, ...Object.fromEntries(extras.map(k => [k, p[k]])) };
}
function guard(n, cap) { if (n > cap) stop('resource_limit', 6, null); }
function checkDomain(pieces) {
  if (cmp(pieces[0].lo, C(0)) < 0 || cmp(pieces.at(-1).hi, C(B)) > 0 || same(pieces.at(-1).hi, C(B)) && pieces.at(-1).ih) stop('unrepresentable_result', 6, null);
}
function intersection(a, b) {
  const low = cmp(a.lo, b.lo), high = cmp(a.hi, b.hi);
  return piece(low >= 0 ? a.lo : b.lo, high <= 0 ? a.hi : b.hi, low === 0 ? a.il && b.il : low > 0 ? a.il : b.il, high === 0 ? a.ih && b.ih : high < 0 ? a.ih : b.ih);
}
function contains(a, b) {
  let j = 0;
  for (const p of a) {
    while (j < b.length && (cmp(b[j].hi, p.lo) < 0 || same(b[j].hi, p.lo) && (!same(p.lo, p.hi) || !b[j].ih))) j++;
    if (j === b.length) return false;
    const q = b[j];
    if (cmp(q.lo, p.lo) > 0 || cmp(q.hi, p.hi) < 0 || same(q.lo, p.lo) && p.il && !q.il || same(q.hi, p.hi) && p.ih && !q.ih) return false;
  }
  return true;
}
const identical = (a, b) => a.length === b.length && a.every((p, i) => same(p.lo, b[i].lo) && same(p.hi, b[i].hi) && p.il === b[i].il && p.ih === b[i].ih);
function label(a, b, op) {
  const eq = identical(a, b);
  if (op === 'equal') return eq ? 'equal' : 'notEqual';
  const before = (x, y) => cmp(x.at(-1).hi, y[0].lo) < 0 || same(x.at(-1).hi, y[0].lo) && !(x.at(-1).ih && y[0].il);
  if (op === 'compare') return eq ? 'equal' : before(a, b) ? 'before' : before(b, a) ? 'after' : 'indeterminate';
  if (eq) return 'equal'; if (contains(a, b)) return 'containedBy'; if (contains(b, a)) return 'contains';
  let i = 0, j = 0;
  while (i < a.length && j < b.length) {
    if (!empty(intersection(a[i], b[j]))) return 'overlaps';
    const c = cmp(a[i].hi, b[j].hi); if (c <= 0) i++; if (c >= 0) j++;
  }
  return 'disjoint';
}
class PlannedText { constructor(length, render) { this.length = length; this.render = render; } }
function coordinatePlan(c) {
  return new PlannedText(19 + (c.f ? c.f.length + 1 : 0), () => {
    const text = fullText(Math.floor(c.s / 86400) + 1), time = c.s % 86400;
    return `${text}T${String(Math.floor(time / 3600)).padStart(2, '0')}:${String(Math.floor(time / 60) % 60).padStart(2, '0')}:${String(time % 60).padStart(2, '0')}${c.f ? '.' + c.f : ''}`;
  });
}
function descriptor(pieces) {
  return { category: 'knownOffsetDateTimeSet', pieces: pieces.map(p => same(p.lo, p.hi)
    ? { kind: 'point', at: coordinatePlan(p.lo) }
    : { kind: 'interval', start: coordinatePlan(p.lo), end: p.hi.s === B && !p.hi.f ? { boundary: 'endOfDomain' } : coordinatePlan(p.hi), includeStart: p.il, includeEnd: p.ih }) };
}
function finish(planned, limits) {
  let size = 0; const stack = [planned];
  while (stack.length) {
    const v = stack.pop();
    if (v instanceof PlannedText) size += v.length + 2;
    else if (typeof v === 'string') size += v.length + 2;
    else if (typeof v === 'boolean') size += v ? 4 : 5;
    else if (Array.isArray(v)) { size += 2 + Math.max(0, v.length - 1); for (const x of v) stack.push(x); }
    else { const keys = Object.keys(v); size += 2 + Math.max(0, keys.length - 1); for (const k of keys) { size += k.length + 3; stack.push(v[k]); } }
    if (size > limits.maxResultBytes) stop('resource_limit', 7, null);
  }
  const render = v => v instanceof PlannedText ? v.render() : Array.isArray(v) ? v.map(render) : record(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, render(x)])) : v;
  return render(planned);
}
const translate = (pieces, delta) => pieces.map(p => piece(C(p.lo.s + delta, p.lo.f), C(p.hi.s + delta, p.hi.f), p.il, p.ih));
function evaluate(request, limits, available) {
  if (!record(request)) stop('invalid_operand', 2, null);
  required(request, ['operation', 'input'], '', 'invalid_operand', 2);
  closed(request, ['operation', 'input'], '', 'invalid_operand', 2);
  if (!record(request.input)) stop('invalid_operand', 2, '/input');
  const op = request.operation, input = request.input;
  closed(input, ['left', 'right', 'value', 'context', 'policy'], '/input', 'invalid_operand', 2);
  if (!identifier(op)) stop('invalid_operand', 2, '/operation');
  if (!available.has(op)) stop('unsupported_operation', 2, '/operation');
  const binary = op !== 'convert', keys = binary ? ['left', 'right'] : ['value'];
  required(input, keys, '/input', 'invalid_operand', 2); closed(input, [...keys, 'context', 'policy'], '/input', 'invalid_operand', 2);
  const policy = selection(input, op, limits), budget = { remaining: limits.maxInputPieces };
  const values = keys.map(k => operand(input[k], limits, '/input/' + k, budget));
  for (let i = 0; i < values.length; i++) if (values[i].deferred) stop('unsupported_domain', 5, '/input/' + keys[i] + '/temporal/category');
  const [a, b] = values, metadata = { evaluation: 'exact-for-policy', clamping: 'not-applied', effectivePolicy: policy }; let value;
  guard(values.reduce((n, v) => n + v.pieces.length, 0), limits.maxWork);
  if (binary) {
    value = { category: 'symbol', value: label(translate(a.pieces, -offset(a.frame)), translate(b.pieces, -offset(b.frame)), op) };
    metadata.operandHistory = { left: a.history, right: b.history }; metadata.operandOrigin = { left: a.origin, right: b.origin };
    metadata.operandOriginalOffset = { left: a.originalOffset, right: b.originalOffset };
  } else {
    guard(a.pieces.length, limits.maxIntermediatePieces);
    const pieces = translate(a.pieces, offset(policy.destinationOffset) - offset(a.frame)); checkDomain(pieces);
    if (pieces.length > limits.maxOutputPieces) stop('resource_limit', 7, null);
    value = { temporal: { ...descriptor(pieces), offset: policy.destinationOffset }, originDateGranularity: a.origin.dateGranularity,
      originClockForm: a.origin.clockForm, history: a.history, originalOffset: a.originalOffset };
  }
  return finish({ outcome: 'value', value, metadata }, limits);
}
function structuredText(value, limits) {
  const stack = [{ value, depth: 1 }], active = new Set(), pieces = []; let bytes = 0;
  function append(text) { bytes += Buffer.byteLength(text, 'utf8'); if (bytes > limits.maxRequestBytes) stop('resource_limit', 1, null); pieces.push(text); }
  function objectKeys(item) {
    // An own member needs at least its unescaped key, two quotes, a colon and
    // one value byte. Bound our key list before copying a wide native record.
    const keys = []; let minimum = 1; // closing brace
    for (const key in item) {
      if (!Object.hasOwn(item, key)) continue;
      minimum += key.length + 4 + (keys.length ? 1 : 0);
      if (minimum > limits.maxRequestBytes - bytes) stop('resource_limit', 1, null);
      keys.push(key);
    }
    return keys;
  }
  while (stack.length) {
    const task = stack.pop();
    if (task.frame) {
      const { item, array, keys, index, depth } = task, length = array ? item.length : keys.length;
      if (index === length) { append(array ? ']' : '}'); active.delete(item); continue; }
      if (index) append(','); const key = array ? index : keys[index];
      if (!array) { if (!scalar(key)) stop('invalid_operand', 1, null); if (key.length > limits.maxRequestBytes) stop('resource_limit', 1, null); append(JSON.stringify(key)); append(':'); }
      const property = Object.getOwnPropertyDescriptor(item, key);
      if (!property || !Object.hasOwn(property, 'value')) throw new TypeError('Structured ingress requires own JSON data properties');
      stack.push({ ...task, index: index + 1 }, { value: property.value, depth: depth + 1 }); continue;
    }
    const item = task.value;
    const type = typeof item;
    if (!['object', 'string', 'boolean', 'number'].includes(type)) throw new TypeError('Structured ingress requires JSON values');
    if (item !== null && type === 'object') {
      if (nativeTypes.isProxy(item)) throw new TypeError('Structured ingress rejects proxies');
      const prototype = Object.getPrototypeOf(item);
      if (prototype === RationalJsonNumber.prototype) {
        const property = Object.getOwnPropertyDescriptor(item, 'text');
        if (!property || !Object.hasOwn(property, 'value') || typeof property.value !== 'string') throw new TypeError('Invalid logical numeric token');
        const token = property.value;
        if (token.length > limits.maxRequestBytes) stop('resource_limit', 1, null);
        if (!/^-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?$(?![\s\S])/u.test(token)) throw new TypeError('Invalid logical numeric token');
        append(token); continue;
      }
      const array = Array.isArray(item);
      // Each realm's intrinsic Array.prototype is itself an array. A normal
      // subclass prototype is not; inspect the brand without invoking hooks.
      if (array ? prototype === null || nativeTypes.isProxy(prototype) || !Array.isArray(prototype)
        : ![Object.prototype, null].includes(prototype)) throw new TypeError('Structured ingress requires plain JSON containers');
      if (task.depth > limits.maxRequestDepth) stop('resource_limit', 1, null);
      if (active.has(item)) stop('invalid_operand', 2, null);
      append(array ? '[' : '{'); active.add(item);
      stack.push({ frame: true, item, array, keys: array ? null : objectKeys(item), index: 0, depth: task.depth });
    } else {
      if (type === 'string' && !scalar(item)) stop('invalid_operand', 1, null);
      if (type === 'string' && item.length > limits.maxRequestBytes) stop('resource_limit', 1, null);
      if (type === 'number' && !Number.isFinite(item)) throw new TypeError('Structured ingress requires JSON values');
      append(JSON.stringify(item));
    }
  }
  return pieces.join('');
}
export function evaluateKnownOffsetText(text, options = {}) {
  const { limits, available } = configured(options);
  if (typeof text !== 'string') throw new TypeError('requestText must be text');
  return guarded(() => {
    if (!scalar(text)) stop('invalid_operand', 1, null);
    if (text.length > limits.maxRequestBytes || Buffer.byteLength(text) > limits.maxRequestBytes || exceedsJsonDepth(text, limits.maxRequestDepth)) stop('resource_limit', 1, null);
    let request; try { request = parseStrictJson(text); } catch (e) { if (e instanceof SyntaxError) stop('invalid_operand', 2, null); throw e; }
    return evaluate(request, limits, available);
  });
}
export function evaluateKnownOffsetStructuredJson(request, options = {}) {
  const { limits } = configured(options);
  return guarded(() => evaluateKnownOffsetText(structuredText(request, limits), options));
}
export const evaluateKnownOffset = evaluateKnownOffsetStructuredJson;
