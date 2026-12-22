import { readFileSync } from 'node:fs';
import { types } from 'node:util';
import { createHash } from 'node:crypto';
import { parseStrictJson } from './json.js';
import {
  validate,
  coordinate,
  coordinateText,
  nanos as NS,
  offset,
  freeze,
  clone,
  check,
  fail,
  Failure,
  object,
  same,
  bytes,
  boundedBytes,
  namedZone,
  parseClaim,
} from './wtc-data.js';
import {
  authorityState,
  createWtcTrustStore,
  isTrustStore,
  validPin,
  covers,
  datePoint,
} from './wtc-authority.js';
import { elapsedQueries, validateElapsedEvidence, elapsedEvidence } from './temporal-wtc.js';
import { admitElapsed } from './temporal-wtc-civil-day.js';

const load = (name) =>
  JSON.parse(
    readFileSync(new URL('../resources/wtc/wtc-elapsed-' + name + '.json', import.meta.url), 'utf8'),
  );
const schema = load('contract.schema'),
  authSchema = load('authority.schema'),
  defaults = load('resource-defaults');
const valid = (name, x) => validate(schema.$defs[name], x, schema);
export const LIMITS = freeze(defaults.operation),
  PROFILE = 'aeon.wtc.elapsed.v1',
  BINDING = 'aeonic.operations.temporal.wtc-elapsed.v1',
  CAPABILITY = 'Aeonic.Operations.Temporal.WTC.ElapsedArithmetic';
const DAY = 86400n * NS,
  EPOCH = coordinate('1970-01-01T00:00:00'),
  BASE = { conflictAuthority: 'reject', disambiguation: 'preserve', gap: { action: 'preserveClaim' } },
  handles = new WeakMap();
const history = (a, b) =>
  [a.history, b.history].includes('approximation-declared') ? 'approximation-declared' : 'none-declared';
const compatible = (auth) =>
  authorityState(auth)?.execution === 'sync' && authorityState(auth).wholeSeconds !== false;
function require(ok) {
  if (!ok) throw new TypeError('Invalid elapsed configuration');
}
function settings(x, keys) {
  require(object(x) && Reflect.ownKeys(x).every((k) => keys.includes(k)));
}
function limits(base, over = {}, capacity) {
  settings(over, Object.keys(base));
  const out = { ...base, ...over };
  for (const [k, v] of Object.entries(out))
    require(Number.isSafeInteger(v) && v >= 0 && v <= (capacity?.[k] ?? 2147483647));
  return out;
}
// Closed ASCII field names and signed 32-bit integers are the entire JCS subset.
function canonical(x) {
  return JSON.stringify(x, (_, v) =>
    object(v)
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .map((k) => [k, v[k]]),
        )
      : v,
  );
}
const viewBytes = Object.getOwnPropertyDescriptor(
  Object.getPrototypeOf(Uint8Array.prototype),
  'byteLength',
).get;

// Treat native callback responses like input records, including hidden fields,
// host brands and accessors. Only the remaining byte allowance is available.
function admitResponse(value, limits, stage, location, reason, logicalRequestBytes) {
  const response = admitElapsed(value, { ...limits, logicalRequestBytes }, false);
  check(response !== undefined, 'resource_limit', stage, location);
  check(typeof response !== 'symbol', reason, stage, location);
  return response;
}

function install(raw, pin, verify, config) {
  const l = limits(defaults.configuration, config);
  if (typeof raw === 'string') {
    require(raw.length <= l.rawBytes && Buffer.byteLength(raw) <= l.rawBytes);
  } else {
    require(types.isUint8Array(raw) && viewBytes.call(raw) <= l.rawBytes);
    raw = new TextDecoder('utf8', { fatal: true, ignoreBOM: true }).decode(raw);
  }
  // Strict decoding checks grammar. Walk once to distinguish noncanonical
  // numeric tokens while ignoring punctuation inside strings.
  const env = parseStrictJson(raw);
  for (let i = 0; i < raw.length; i++) {
    if (raw[i] === '"') {
      while (++i < raw.length && raw[i] !== '"') if (raw[i] === '\\') i++;
    } else if (raw[i] === '-' || /[0-9]/.test(raw[i])) {
      const begin = i;
      while (i + 1 < raw.length && /[0-9eE.+-]/.test(raw[i + 1])) i++;
      require(/^(?:0|-?[1-9][0-9]*)$/.test(raw.slice(begin, i + 1)));
    }
  }
  let nodes = 0,
    size = 0;
  const stack = [[env, 1]];
  while (stack.length) {
    const [x, d] = stack.pop();
    if (x && typeof x === 'object') {
      require(d <= l.depth);
      for (const k of Object.keys(x)) {
        if (!Array.isArray(x)) size += Buffer.byteLength(k);
        stack.push([x[k], d + 1]);
      }
    } else if (typeof x === 'string') {
      require(!/[\ud800-\udfff]/u.test(x));
      size += Buffer.byteLength(x);
    }
    require(++nodes <= l.nodes && size <= l.textBytes);
  }
  require(validate(authSchema, env, authSchema));
  const p = env.payload,
    data = canonical(p),
    sha256 = createHash('sha256').update(data).digest('hex');
  require(
    sha256 === env.sha256 &&
      Buffer.byteLength(data) <= l.canonicalBytes &&
      p.adjustments.length <= l.adjustments,
  );
  const start = coordinate(p.coverageStart),
    end = coordinate(p.coverageEndExclusive);
  require(start !== null && end !== null && start < end);
  const { profile, version, epoch, authority, release } = p;
  const changes = [[start, BigInt(p.initialTaiMinusUtc)]];
  for (const event of p.adjustments) {
    const at = coordinate(event.effectiveDate + 'T00:00:00'),
      off = changes.at(-1)[1] + BigInt(event.adjustment);
    require(at !== null && at > changes.at(-1)[0] && at <= end && off >= -2147483648n && off <= 2147483647n);
    changes.push([at, off]);
  }
  function midnight(day) {
    let lo = 0,
      hi = changes.length;
    while (hi - lo > 1) {
      const mid = Math.floor((hi + lo) / 2);
      if (changes[mid][0] <= day) lo = mid;
      else hi = mid;
    }
    return (day - EPOCH) / NS + changes[lo][1];
  }
  require(midnight(start) > 0n);
  if (verify === undefined) require(same(pin, { authority, release, sha256 }));
  else {
    const input = canonical(env);
    require(
      pin === undefined &&
        typeof verify === 'function' &&
        l.verificationWork &&
        Buffer.byteLength(input) <= l.verificationInputBytes,
    );
    const r = admitResponse(
      verify(input),
      LIMITS,
      'trust',
      'root',
      'invalid_verifier_response',
      Math.min(l.verificationResponseBytes, bytes({ verified: true })),
    );
    require(same(r, { verified: true }));
  }
  return { start, end, midnight, ident: { profile, version, epoch, authority, release, sha256 } };
}

function exact(c, e = 0) {
  let s = String(c),
    i = s.length;
  while (i > 0 && s[i - 1] === '0') i--;
  if (!i || s.slice(0, i) === '-') return { category: 'exactNumber', coefficient: '0', exponent: '0' };
  return { category: 'exactNumber', coefficient: s.slice(0, i), exponent: String(e + s.length - i) };
}
const mag = (n) => n.coefficient.replace(/^-/, '').length + Number(n.exponent);
function compare(a, b) {
  const sign = (n) => (n.coefficient === '0' ? 0 : n.coefficient.startsWith('-') ? -1 : 1);
  if (sign(a) !== sign(b)) return sign(a) - sign(b);
  return (
    sign(a) *
    (mag(a) - mag(b) || (a.coefficient === b.coefficient ? 0 : a.coefficient < b.coefficient ? -1 : 1))
  );
}
function parts(n) {
  const i = mag(n),
    s = n.coefficient;
  return [
    BigInt(i > 0 ? s.slice(0, i).padEnd(i, '0') : '0'),
    '0'.repeat(Math.max(-i, 0)) + s.slice(Math.max(0, i)) || '0',
  ];
}
function combine(a, b, add = false) {
  const e = Math.min(Number(a.exponent), Number(b.exponent));
  const scaled = (n) => BigInt(n.coefficient) * 10n ** BigInt(Number(n.exponent) - e);
  return exact(scaled(a) + (add ? 1n : -1n) * scaled(b), e);
}
function drive(gen) {
  let reply;
  for (;;) {
    const { done, value } = gen.next(reply);
    if (done) return value;
    try {
      const { callback, request } = value;
      reply = { ok: true, value: callback(request) };
    } catch {
      reply = { ok: false };
    }
  }
}

class Run {
  constructor(ctx, lim, options) {
    Object.assign(this, ctx.table, {
      settings: ctx,
      lim,
      options,
      stage: 'admission',
      key: 'root',
      cache: new Map(),
      vin: 0,
      vout: 0,
      used: [],
    });
    this.w = elapsedQueries({ ctx: { clock: 'directUTC' }, lim, options, admitResponse });
    this.work = this.w.work;
    this.work.mapping = 0;
  }
  counts() {
    return Object.fromEntries(Object.entries(this.work).map(([k, v]) => [k, String(v)]));
  }
  need(ok, reason = 'resource_limit') {
    check(ok, reason, this.stage, this.key);
  }
  guard(n) {
    const e = Number(n.exponent),
      l = this.lim;
    this.need(
      n.coefficient.replace(/^-/, '').length <= l.coefficientDigits &&
        n.exponent.replace(/^-/, '').length <= l.exponentDigits &&
        Math.abs(e) <= l.exponentMagnitude &&
        -e <= l.fractionDigits,
    );
    return n;
  }
  // Charge the required numeric fields before checking history or extra keys.
  amount(bundle) {
    const n = bundle?.number;
    this.need(object(n), 'invalid_operand');
    const finite = n.category === 'finiteNumber',
      rational = n.category === 'exactRational';
    const number = finite
      ? { category: n.category, value: n.value }
      : {
          category: n.category,
          coefficient: n.coefficient,
          exponent: n.exponent,
          ...(rational ? { denominator: n.denominator } : {}),
        };
    const result = this.requiredAmount({ number, history: 'none-declared' });
    this.need(
      Object.keys(n).length === Object.keys(number).length &&
        Object.keys(bundle).every((k) => k === 'number' || k === 'history') &&
        ((finite && !Object.hasOwn(bundle, 'history')) || valid('numericHistory', bundle.history)),
      'invalid_operand',
    );
    return result;
  }
  requiredAmount(b) {
    const n = b?.number,
      bad = 'invalid_operand',
      l = this.lim;
    if (n?.category === 'exactRational') {
      const { denominator, ...rest } = n;
      this.need(
        typeof denominator === 'string' &&
          /^[1-9][0-9]*$/.test(denominator) &&
          valid('duration', { ...b, number: { ...rest, category: 'exactNumber' } }) &&
          !n.coefficient.endsWith('0'),
        bad,
      );
      this.need(n.coefficient.length + n.exponent.length <= l.numericCharacters);
      this.guard(n);
      let d = BigInt(denominator),
        c = 10n * BigInt(n.coefficient);
      this.need(d > 1n, bad);
      while (c) [d, c] = [c, d % c];
      this.need(d === 1n || d === -1n, bad);
      return null;
    }
    this.need(valid('duration', b), bad);
    const finite = n.category === 'finiteNumber';
    let exp = n.exponent,
      coeff = n.coefficient,
      frac = '';
    if (finite) {
      const [base, power = ''] = n.value.toLowerCase().split('e');
      exp = power;
      const [digits, decimal = ''] = base.replace(/^[+-]/, '').split('.');
      frac = decimal;
      coeff = (base.startsWith('-') ? '-' : '') + ((digits + frac).replace(/^0+/, '') || '0');
      this.need(n.value.length <= l.numericCharacters && frac.length <= l.fractionDigits);
    } else {
      this.need(coeff === '0' ? exp === '0' : !coeff.endsWith('0'), bad);
      this.need(coeff.length + exp.length <= l.numericCharacters);
    }
    this.need(
      exp.replace(/^[+-]/, '').length <= l.exponentDigits && Math.abs(Number(exp)) <= l.exponentMagnitude,
    );
    return this.guard(finite ? exact(coeff, Number(exp) - frac.length) : n);
  }
  forward(at, inserted = false, fraction) {
    const day = at - (at % DAY);
    this.need(day >= this.start && day < this.end, 'authority_coverage_unavailable');
    const idx = (at % DAY) / NS + BigInt(inserted),
      sec = this.midnight(day) + idx;
    if ((inserted && idx !== 86400n) || sec >= this.midnight(day + DAY)) return null;
    fraction ??= String(at % NS).padStart(9, '0');
    return exact(String(sec) + fraction, -fraction.length);
  }
  mapping() {
    this.need(this.work.mapping < this.lim.mappingWork);
    this.work.mapping++;
  }
  inverse(n) {
    this.mapping();
    let lo = this.start,
      hi = this.end;
    this.need(
      compare(n, exact(this.midnight(lo))) >= 0 && compare(n, exact(this.midnight(hi))) < 0,
      'authority_coverage_unavailable',
    );
    const [seconds, fraction] = parts(n);
    while (hi - lo > DAY) {
      const mid = lo + ((hi - lo) / DAY / 2n) * DAY;
      if (this.midnight(mid) <= seconds) lo = mid;
      else hi = mid;
    }
    const i = seconds - this.midnight(lo);
    return [lo + (i === 86400n ? 86399n : i) * NS, i === 86400n, fraction];
  }
  candidates(instants) {
    this.stage = 'mapping';
    this.need(
      instants.every((v) => coordinate(v) !== null),
      'unrepresentable_result',
    );
    const ordered = [...new Set(instants.map(coordinate))].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    this.need(this.work.mapping + ordered.length <= this.lim.mappingWork);
    const out = new Map();
    for (const at of ordered) {
      this.mapping();
      out.set(coordinateText(at, true), this.forward(at));
    }
    for (const t of out.values()) if (t) this.guard(t);
    return out;
  }
  provider(kind, c, at) {
    this.need(this.w.ctx.authority, 'authority_unavailable');
    this.need(covers(this.w.ctx.pin, at), 'authority_coverage_unavailable');
    const r = drive(this.w.query(kind, c, at));
    this.need(
      r.status === 'ok',
      { zone_unavailable: 'zone_unavailable', target_year_out_of_range: 'unrepresentable_result' }[
        r.status
      ] ?? 'authority_coverage_unavailable',
    );
    this.need(this.w.ctx.authority.zones.has(c.zone), 'zone_unavailable');
    return r;
  }
  project(c, at) {
    return this.provider('projection', c, at - (at % NS)).projection.offsetSeconds;
  }
  position(c, n, at, leap, fraction, off) {
    at -= at % NS;
    const local = coordinateText(at + BigInt(off) * NS);
    this.need(local, 'unrepresentable_result');
    return {
      tai: n,
      utc: coordinateText(at, true),
      local,
      fraction,
      leap: leap ? 'inserted' : 'ordinary',
      offsetSeconds: off,
      zone: c.zone,
      timezoneAuthority: this.w.ctx.pin,
      mappingAuthority: this.ident,
    };
  }
  verify(x) {
    const handle = this.options.handles?.[this.key],
      store = this.settings.trust;
    const state = handles.get(handle);
    const producer =
      state && same(state.record, x) && store.recognizes(state.producer)
        ? state.producer
        : elapsedEvidence(x, handle, store);
    if (producer) {
      this.used.push([producer, this.key]);
      return;
    }
    const fn = this.settings.verify;
    this.need(fn, 'untrusted_provenance');
    const evidence = this.options.evidence ?? '',
      records = [{ record: x, evidence }];
    if (x.record === 'materialization.v1')
      records.unshift({ kind: 'assessment', record: x.assessment, evidence });
    else if (x.record === 'assessment.v1') records[0].kind = 'assessment';
    this.need(this.work.verification + records.length <= this.lim.verificationWork);
    for (const req of records) {
      this.w.stop('beforeQuery');
      const size = boundedBytes(
        req,
        Math.min(this.lim.verificationInputBytes, this.lim.verificationInputBytesTotal - this.vin),
        'trust',
        this.key,
      );
      this.vin += size;
      this.need(size <= this.lim.verificationInputBytes && this.vin <= this.lim.verificationInputBytesTotal);
      this.work.verification++;
      const key = canonical(req);
      let r = this.cache.get(key);
      if (r === undefined) {
        this.work.verifierCallbacks++;
        try {
          r = fn(freeze(clone(req)));
        } catch {
          this.w.stop('afterQuery');
          this.need(false, 'verifier_failure');
        }
        this.w.stop('afterQuery');
        r = admitResponse(
          r,
          this.lim,
          'trust',
          this.key,
          'invalid_verifier_response',
          Math.min(this.lim.verificationResponseBytes, this.lim.verificationResponseBytesTotal - this.vout),
        );
        if (this.settings.cache) this.cache.set(key, r);
      }
      this.need(
        object(r) && Object.keys(r).length === 1 && typeof r.verified === 'boolean',
        'invalid_verifier_response',
      );
      this.vout += bytes(r);
      this.need(this.vout <= this.lim.verificationResponseBytesTotal);
      this.need(r.verified, 'untrusted_provenance');
    }
  }

  // Walk in owning property order. Child guards precede later fields and
  // each object's extra-key check. The recursion follows the fixed schema.
  ordered(name, x) {
    const bad = 'invalid_operand';
    this.need(object(x), bad);
    const def = schema.$defs[name];
    for (const [k, field] of Object.entries(def.properties)) {
      if (!Object.hasOwn(x, k)) {
        this.need(!def.required.includes(k), bad);
        continue;
      }
      const v = x[k];
      if (k === 'assessment' || k === 'claim') this.ordered(k, v);
      else if (
        name === 'instantRecord' &&
        ['original', 'current', 'previousMapping', 'previousTimezone'].includes(k) &&
        v !== null
      )
        this.ordered('position', v);
      else if (k === 'tai') this.ordered('exactNumber', v);
      else if (k === 'lastShift' && v !== null) this.need(this.amount(v), bad);
      else this.need(validate(field, v, schema), bad);
      if (name === 'claim' && k === 'text') {
        const c = parseClaim(v.includes('&') ? v : v + '&Etc/UTC');
        this.need(c, bad);
        this.need(c.fraction.length <= this.lim.fractionDigits);
      }
      if (name === 'position' && k === 'fraction')
        this.need(v === '0' || v.length <= this.lim.fractionDigits);
    }
    if (name === 'assessment') this.need(bytes(x) <= this.lim.assessmentBytes);
    if (name === 'exactNumber') {
      this.need(x.coefficient.length + x.exponent.length <= this.lim.numericCharacters);
      this.guard(x);
    }
    this.need(
      Object.keys(x).every((k) => Object.hasOwn(def.properties, k)),
      bad,
    );
  }
  inspect(x, p) {
    const bad = 'invalid_operand';
    this.need(object(x), bad);
    const name =
      x.record === 'elapsedInstant.v1'
        ? 'instantRecord'
        : x.record === 'assessment.v1'
          ? 'assessment'
          : x.record === 'materialization.v1'
            ? 'materialization'
            : 'claim';
    this.ordered(name, x);
    this.need(valid('temporal', x), bad);
    const kind = x.record,
      a = x.assessment ?? x,
      text = (a.claim ?? a).text;
    const c = parseClaim(text.includes('&') ? text : text + '&Etc/UTC');
    this.need(c, bad);
    this.need(c.fraction.length <= this.lim.fractionDigits);
    let eligible = text.includes('&') && !c.rejection && namedZone(c.zone);
    if (kind) {
      this.need(bytes(a) <= this.lim.assessmentBytes);
      try {
        validateElapsedEvidence(x);
      } catch {
        this.need(false, bad);
      }
      // A completed local mapping determines both the offset agreement
      // and the authority verdict, independent of the later selection.
      const mapping = a.zoneMapping;
      if (mapping && mapping.cardinality !== 'unresolved') {
        const known = c.anchor && c.anchor !== '-00:00';
        if (known && mapping.omittedOutOfRange === '0') {
          const match = mapping.candidates.some((v) => BigInt(v.offsetSeconds) === offset(c.anchor));
          this.need(a.offsetAgreement === (match ? 'matching' : 'nonmatching'), bad);
        }
        this.need(
          a.authorityAssessment === (a.offsetAgreement === 'nonmatching' ? 'contradicted' : 'confirmed'),
          bad,
        );
      }
      if (kind === 'materialization.v1') {
        const { action, fractionScale } = x.outputPolicy;
        const boundary = x.target.kind === 'temporal' && ['previousValid', 'nextValid'].includes(action);
        if (boundary) {
          const target = parseClaim(x.target.text);
          const next = action === 'nextValid';
          this.need(
            !a.selected &&
              target &&
              !target.rejection &&
              target.anchor &&
              !['Z', '-00:00'].includes(target.anchor) &&
              target.fraction === (next ? '0' : '9').repeat(Number(fractionScale)) &&
              (next ? target.position > c.position : target.position < c.position),
            bad,
          );
          this.need(target.fraction.length <= this.lim.fractionDigits);
        }
        eligible &&= boundary;
      }
      eligible &&= a.profileStatus === 'admitted';
    }
    if (kind === 'elapsedInstant.v1') {
      this.need(
        x.timezoneReassessment === !!x.previousTimezone && x.utcMappingReassessment === !!x.previousMapping,
        bad,
      );
      if (a.offsetAgreement === 'nonmatching') {
        const mode = x.resolution.conflictAuthority;
        this.need(mode === 'reference' || mode === 'temporal', bad);
        if (a.selected || a.intrinsicDisposition === 'disregardedByReference')
          this.need(mode === (a.selected?.origin === 'intrinsic' ? 'temporal' : 'reference'), bad);
      }
      const adjusted =
        a.zoneMapping?.cardinality === 'zero' &&
        ['nextValid', 'previousValid'].includes(x.resolution.gap.action) &&
        !(a.offsetAgreement === 'nonmatching' && x.resolution.conflictAuthority === 'temporal');
      this.need(x.gapAdjusted === adjusted, bad);
      for (const pos of [x.original, x.previousTimezone, x.previousMapping, x.current]) {
        if (!pos) continue;
        const t = pos.tai,
          at = coordinate(pos.utc);
        this.need(!/^[-0]/.test(t.coefficient) && !t.coefficient.endsWith('0'), bad);
        this.guard(t);
        this.need(mag(t) >= 1 && mag(t) <= 12 && parts(t)[1] === pos.fraction, bad);
        this.need(pos.leap !== 'inserted' || pos.utc.endsWith('23:59:59Z'), bad);
        this.need(
          at !== null &&
            pos.zone === c.zone &&
            validPin(pos.timezoneAuthority) &&
            coordinateText(at + BigInt(pos.offsetSeconds) * NS) === pos.local,
          bad,
        );
        this.need(pos.fraction === '0' || pos.fraction.length <= this.lim.fractionDigits);
        if (same(pos.mappingAuthority, this.ident))
          this.need(
            at >= this.start &&
              at < this.end &&
              same(this.forward(at, pos.leap === 'inserted', pos.fraction), t),
            bad,
          );
      }
      const original = x.original;
      this.need(original.leap === 'ordinary' && same(original.timezoneAuthority, a.authority), bad);
      const instant =
        original.utc.slice(0, -1) + (original.fraction === '0' ? '' : '.' + original.fraction) + 'Z';
      if (adjusted) {
        const { action, fractionScale } = x.resolution.gap;
        const grid = 10n ** (9n - BigInt(fractionScale));
        const wall = coordinate(original.local);
        const expected = action === 'nextValid' ? 0n : NS - grid;
        this.need(
          !a.selected &&
            original.fraction.length <= 9 &&
            BigInt(original.fraction.padEnd(9, '0')) === expected,
          bad,
        );
        this.need(action === 'nextValid' ? wall > c.position : wall + expected < c.position, bad);
      } else {
        const intrinsic =
          a.offsetAgreement === 'nonmatching' && x.resolution.conflictAuthority === 'temporal';
        if (a.selected || intrinsic) {
          this.need(instant === (a.selected?.instant ?? a.intrinsicInstant), bad);
          if (a.projection) this.need(a.projection.offsetSeconds === original.offsetSeconds, bad);
          if (a.selected?.origin === 'zoneCandidate')
            this.need(a.selected.offsetSeconds === original.offsetSeconds, bad);
        } else {
          const candidates = a.zoneMapping?.candidates ?? [];
          this.need(
            candidates.some((v) => v.instant === instant && v.offsetSeconds === original.offsetSeconds),
            bad,
          );
          // A historical mapping is verified by its issuer. Never apply today's
          // deletions to an occurrence selected under different rules.
          if (same(original.mappingAuthority, this.ident)) {
            const live = candidates.filter((v) => {
              const at = coordinate(v.instant);
              this.need(at >= this.start && at < this.end, bad);
              return this.forward(at) !== null;
            });
            const mode = x.resolution.disambiguation;
            this.need(live.length === 1 || ['earlier', 'later'].includes(mode), bad);
            this.need(live[mode === 'later' ? live.length - 1 : 0]?.instant === instant, bad);
          }
        }
      }
      if (!x.timezoneReassessment)
        this.need(same(x.original.timezoneAuthority, x.current.timezoneAuthority), bad);
      if (!x.utcMappingReassessment)
        this.need(same(x.original.mappingAuthority, x.current.mappingAuthority), bad);
      if (!x.lastShift) this.need(same(x.original.tai, x.current.tai) && x.history === 'none-declared', bad);
      if (x.lastShift) this.need(this.amount(x.lastShift) && history(x, x.lastShift) === x.history, bad);
    }

    if (
      Object.keys(p).length &&
      (kind === 'elapsedInstant.v1' ||
        c.anchor === 'Z' ||
        (p.conflictAuthority && (!c.anchor || c.anchor === '-00:00')))
    )
      fail('invalid_policy', 'policy', 'policy');
    return eligible ? c : null;
  }
  establish(x, c, p) {
    this.stage = 'trust';
    const auth = authorityState(this.options.resolvers?.[this.key] ?? this.settings.authority),
      pin = auth?.pin;
    Object.assign(this.w.ctx, { authority: auth, pin });
    const kind = x.record;
    if (kind) this.verify(x);
    if (kind === 'elapsedInstant.v1') {
      const pos = x.current,
        utc = !same(pos.mappingAuthority, this.ident),
        tz = !same(pos.timezoneAuthority, pin);
      if (!utc && !tz) return x;
      this.need(this.options.reassess && auth, 'assessment_context_mismatch');
      const updated = { ...x };
      let at = coordinate(pos.utc),
        leap = pos.leap === 'inserted',
        frac = pos.fraction;
      if (utc) {
        this.stage = 'mapping';
        [at, leap, frac] = this.inverse(pos.tai);
        Object.assign(updated, { previousMapping: pos, utcMappingReassessment: true });
      }
      if (tz) Object.assign(updated, { previousTimezone: pos, timezoneReassessment: true });
      this.stage = 'projection';
      updated.current = this.position(c, pos.tai, at, leap, frac, this.project(c, at));
      return updated;
    }
    const z = c.anchor === 'Z',
      material = kind === 'materialization.v1';
    let mapped, a;
    let policy = z ? { ...BASE } : { ...BASE, ...this.settings.policies, ...p };
    if (!c.anchor || c.anchor === '-00:00') policy.conflictAuthority = 'reject';
    if (kind) {
      a = material ? x.assessment : x;
      const card = a.zoneMapping?.cardinality;
      const reference = a.intrinsicDisposition === 'disregardedByReference';
      if (reference) policy.conflictAuthority = 'reference';
      if (
        ((a.selected || material) && Object.keys(p).length) ||
        (p.gap && card !== 'zero') ||
        (p.disambiguation && card !== 'many') ||
        (p.conflictAuthority && (reference || a.offsetAgreement !== 'nonmatching'))
      )
        fail('invalid_policy', 'policy', 'policy');
      this.need(pin && same(a.authority, pin), 'assessment_context_mismatch');
      if (a.selected)
        policy = {
          ...BASE,
          disambiguation: a.effectivePolicies.disambiguation,
          ...(c.anchor && c.anchor !== 'Z' && c.anchor !== '-00:00'
            ? { conflictAuthority: a.effectivePolicies.conflictAuthority }
            : {}),
        };
      if (material) policy.gap = x.outputPolicy;
    } else {
      if (z) {
        mapped = this.candidates([coordinateText(c.position, true)]);
        this.stage = 'selection';
        this.need([...mapped.values()].every(Boolean), 'nonexistent_utc_coordinate');
      }
      this.stage = 'resolution';
      this.need(auth, 'authority_unavailable');
      // Elapsed 0.1 requires an attempted query even for a missing zone.
      // Keep the registered index authoritative when accepting the response.
      this.w.ctx.authority = { ...auth, zones: new Set([c.zone]) };
      a = drive(
        this.w.resolve(x, {
          conflictAuthority: 'preserve',
          disambiguation: 'preserve',
          gapPolicy: 'preserveClaim',
        }),
      );
      this.w.ctx.authority = auth;
      const reason = a.diagnostics[0]?.reason;
      if (
        [
          'zone_unavailable',
          'authority_outside_coverage',
          'target_year_out_of_range',
          'authority_unavailable',
        ].includes(reason)
      )
        this.need(
          false,
          {
            authority_outside_coverage: 'authority_coverage_unavailable',
            target_year_out_of_range: 'unrepresentable_result',
          }[reason] ?? reason,
        );
      this.need(auth.zones.has(c.zone), 'zone_unavailable');
      this.need(bytes(a) <= this.lim.assessmentBytes);
    }
    const raw = a.zoneMapping,
      conflict =
        a.offsetAgreement === 'nonmatching' &&
        a.intrinsicDisposition !== 'disregardedByReference' &&
        !material;
    let chosen = a.selected,
      gap = false,
      choices = raw?.candidates ?? [];
    mapped ??= this.candidates(
      chosen
        ? [chosen.instant]
        : [...choices.map((v) => v.instant), ...(conflict && a.intrinsicInstant ? [a.intrinsicInstant] : [])],
    );
    this.stage = 'selection';
    if (!chosen && conflict) {
      const mode = policy.conflictAuthority;
      this.need(mode !== 'reject', 'offset_zone_conflict');
      this.need(mode !== 'preserve', 'unresolved_instant');
      if (mode === 'temporal') chosen = { instant: a.intrinsicInstant, origin: 'intrinsic' };
    }
    if (!chosen && !choices.length) {
      this.need(raw?.cardinality === 'zero', 'unresolved_instant');
      const gp = policy.gap;
      this.need(['nextValid', 'previousValid'].includes(gp.action), 'zone_gap');
      gap = true;
      this.stage = 'resolution';
      if (material) {
        const target = parseClaim(x.target.text);
        this.need(target.anchor && target.anchor !== '-00:00', 'unresolved_instant');
        const off = offset(target.anchor);
        choices = [{ instant: coordinateText(target.position - off * NS, true), offsetSeconds: String(off) }];
      } else {
        this.w.phase(2);
        const bounds = this.provider('gapBounds', c, c.position);
        const boundary =
          gp.action === 'nextValid'
            ? coordinate(bounds.end)
            : coordinate(bounds.start) - 10n ** (9n - BigInt(gp.fractionScale));
        this.need(coordinateText(boundary), 'unrepresentable_result');
        choices = this.provider('mapping', c, boundary).mapping.candidates;
      }
      mapped = this.candidates(choices.map((v) => v.instant));
      this.stage = 'selection';
    }
    if (!chosen) {
      const live = choices.filter((v) => mapped.get(v.instant));
      this.need(live.length || !choices.length, 'nonexistent_utc_coordinate');
      if (gap) this.need(live.length === 1, 'ambiguous_gap_boundary');
      const mode = policy.disambiguation;
      this.need(
        live.length && (live.length === 1 || ['earlier', 'later'].includes(mode)),
        'unresolved_instant',
      );
      chosen = live[mode === 'later' ? live.length - 1 : 0];
    }
    const n = mapped.get(chosen.instant);
    this.need(n, 'nonexistent_utc_coordinate');
    const at = coordinate(chosen.instant);
    let off = chosen.offsetSeconds;
    if (chosen.origin === 'intrinsic') {
      this.stage = 'resolution';
      off = a.projection?.offsetSeconds ?? this.project(c, at);
    }
    const pos = this.position(c, n, at, false, parts(n)[1], off);
    return {
      record: 'elapsedInstant.v1',
      assessment: a,
      resolution: policy,
      original: pos,
      current: pos,
      previousTimezone: null,
      previousMapping: null,
      timezoneReassessment: false,
      utcMappingReassessment: false,
      gapAdjusted: gap,
      history: 'none-declared',
      lastShift: null,
    };
  }
  evaluate(input, text) {
    this.w.stop('entry');
    const r = admitElapsed(input, this.lim, text);
    this.need(r !== undefined);
    const bad = 'invalid_request';
    this.need(typeof r !== 'symbol', bad);
    this.stage = 'shape';
    this.need(object(r) && same(Object.keys(r).sort(), ['binding', 'input', 'operation', 'policy']), bad);
    this.need(r.binding === BINDING, 'unsupported_binding');
    const { operation, input: inp, policy: p } = r;
    this.need(['shiftElapsed', 'differenceElapsed'].includes(operation), 'unsupported_operation');
    this.need(this.settings.available, 'unsupported_capability');
    const shift = operation === 'shiftElapsed',
      keys = shift ? ['source', 'duration'] : ['left', 'right'];
    this.need(object(inp) && Object.keys(inp).length === 2 && keys.every((k) => Object.hasOwn(inp, k)), bad);
    this.stage = this.key = 'policy';
    this.need(
      validate(schema.$defs[shift ? 'shiftRequest' : 'differenceRequest'].properties.policy, p, schema),
      'invalid_policy',
    );
    const profile = p.profile ?? this.settings.profile;
    this.need(profile, 'invalid_policy');
    this.need(profile === PROFILE, 'unsupported_profile');
    const parsed = {},
      established = {};
    for (const k of keys) {
      this.stage = 'operand';
      this.key = k;
      parsed[k] = k === 'duration' ? this.amount(inp[k]) : this.inspect(inp[k], p[k] ?? {});
    }
    for (const k of keys) {
      this.stage = 'domain';
      this.key = k;
      this.need(parsed[k], 'unsupported_domain');
    }
    for (const k of keys)
      if (k !== 'duration') {
        this.key = k;
        established[k] = this.establish(inp[k], parsed[k], p[k] ?? {});
      }
    const first = established[keys[0]],
      second = shift ? inp.duration : established.right;
    const a = first.current.tai,
      b = shift ? parsed.duration : second.current.tai;
    this.stage = 'coverage';
    this.key = 'result';
    this.mapping();
    const low = exact(this.midnight(this.start)),
      high = exact(this.midnight(this.end));
    this.need(
      shift
        ? compare(b, combine(low, a)) >= 0 && compare(b, combine(high, a)) < 0
        : [a, b].every((t) => compare(t, low) >= 0 && compare(t, high) < 0),
      'authority_coverage_unavailable',
    );
    this.stage = 'arithmetic';
    let n;
    if (b.coefficient === '0') n = a;
    else if (a.exponent === b.exponent && b.coefficient === (shift ? '-' : '') + a.coefficient) n = exact(0);
    else {
      this.need(
        Math.max(mag(a), mag(b)) - Math.min(Number(a.exponent), Number(b.exponent)) + 1 <=
          this.lim.workspaceDigits,
      );
      n = this.guard(combine(a, b, shift));
    }
    const metadata = {
      profile: PROFILE,
      unit: 'SI-second',
      evaluation: 'exact-for-operands',
      ...(shift ? {} : established),
    };
    let value;
    if (shift) {
      this.stage = 'mapping';
      const [at, leap, frac] = this.inverse(n);
      this.stage = 'projection';
      const current = this.position(parsed.source, n, at, leap, frac, this.project(parsed.source, at));
      value = { ...first, current, lastShift: second, history: history(first, second) };
    } else value = { number: n, history: history(first, second) };
    const result = { outcome: 'value', operation, value, metadata, work: this.counts() };
    this.stage = 'output';
    const size = bytes(result);
    this.need(size <= this.lim.resultBytes && (!text || size <= this.lim.rawOutputBytes));
    this.w.stop('beforePublish');
    for (const [producer, k] of this.used)
      check(this.settings.trust.recognizes(producer), 'untrusted_provenance', 'trust', k);
    const handle = shift ? Object.freeze(Object.create(null)) : null;
    if (handle) handles.set(handle, { record: freeze(value), producer: this.settings.producer });
    return freeze({ result, handle });
  }
}

export function createElapsedContext(options) {
  settings(options, [
    'mapping',
    'pin',
    'verifyMapping',
    'authority',
    'profile',
    'policies',
    'verify',
    'trustStore',
    'cache',
    'available',
    'configurationLimits',
    'resourceLimits',
    'capacity',
  ]);
  const {
    profile,
    authority,
    trustStore: trust = createWtcTrustStore(),
    verify,
    cache = false,
    available = true,
    policies = {},
  } = options;
  require(
    isTrustStore(trust) &&
      (authority == null || compatible(authority)) &&
      (profile === undefined || profile === PROFILE) &&
      valid('resolutionSettings', policies),
  );
  require(
    (verify === undefined || typeof verify === 'function') &&
      typeof cache === 'boolean' &&
      typeof available === 'boolean',
  );
  const cap = limits(LIMITS, options.capacity),
    base = limits(LIMITS, options.resourceLimits, cap);
  let table;
  try {
    table = install(options.mapping, options.pin, options.verifyMapping, options.configurationLimits);
  } catch {
    throw new TypeError('Invalid UTC mapping configuration');
  }
  const producer = Object.freeze(Object.create(null));
  trust.grant(producer);
  const ctx = {
    authority,
    profile,
    policies: clone(policies),
    verify,
    cache,
    available,
    table,
    trust,
    producer,
  };
  function execute(input, o = {}, raw = false) {
    settings(o, [
      'resourceLimits',
      'handles',
      'resolvers',
      'reassess',
      'evidence',
      'cancelled',
      'now',
      'deadline',
    ]);
    for (const k of ['now', 'cancelled']) if (Object.hasOwn(o, k)) require(typeof o[k] === 'function');
    if (Object.hasOwn(o, 'deadline')) require(Number.isFinite(o.deadline));
    if (Object.hasOwn(o, 'reassess')) require(typeof o.reassess === 'boolean');
    if (Object.hasOwn(o, 'evidence')) require(typeof o.evidence === 'string');
    for (const k of ['handles', 'resolvers'])
      if (Object.hasOwn(o, k)) settings(o[k], ['source', 'left', 'right']);
    for (const auth of Object.values(o.resolvers ?? {})) require(compatible(auth));
    const run = new Run(ctx, limits(base, o.resourceLimits, cap), {
      ...o,
      handles: { ...o.handles },
      resolvers: { ...o.resolvers },
    });
    try {
      return run.evaluate(input, raw);
    } catch (e) {
      if (!(e instanceof Failure)) throw e;
      let { stage, reason, location } = e;
      if (location === 'controls') {
        stage = 'execution';
        location = 'root';
      }
      if (stage === 'query') {
        stage = run.stage;
        location = run.key;
      }
      reason =
        { malformed_adapter_output: 'invalid_provider_response', callback_failure: 'provider_failure' }[
          reason
        ] ?? reason;
      return freeze({
        result: { outcome: 'diagnostic', reason, stage, location, work: run.counts() },
        handle: null,
      });
    }
  }
  return freeze({
    execution: 'sync',
    controls: ['cancelled', 'deadline'],
    evaluate: (r, o) => execute(r, o),
    evaluateText: (t, o) => execute(t, o, true),
    shiftElapsed: (source, duration, policy = {}, o) =>
      execute({ binding: BINDING, operation: 'shiftElapsed', input: { source, duration }, policy }, o),
    differenceElapsed: (left, right, policy = {}, o) =>
      execute({ binding: BINDING, operation: 'differenceElapsed', input: { left, right }, policy }, o),
  });
}

// Materialization shares the private elapsed-handle registry. It never installs
// a mapping table or invokes a timezone authority.
export const MATERIALIZATION_PROFILE = 'aeon.wtc.elapsed-materialization.v1',
  MATERIALIZATION_BINDING = 'aeonic.operations.temporal.wtc-elapsed-materialization.v1',
  MATERIALIZATION_CAPABILITY = 'Aeonic.Operations.Temporal.WTC.ElapsedMaterialization',
  MATERIALIZATION_LIMITS = freeze(load('materialization-resource-defaults').operation);
const materialSchema = load('materialization-contract.schema');

function spellInstant(pos, form, scale) {
  const impossible = () => fail('unrepresentable_result', 'output', 'result');
  let clock = pos.utc.slice(0, -1),
    suffix = 'Z';
  if (form === 'local-wtc') {
    clock = pos.local;
    const seconds = Number(pos.offsetSeconds);
    if (Math.abs(seconds) > 86340 || seconds % 60 !== 0) impossible();
    const minutes = Math.abs(seconds) / 60;
    suffix =
      (seconds < 0 ? '-' : '+') +
      String(Math.floor(minutes / 60)).padStart(2, '0') +
      ':' +
      String(minutes % 60).padStart(2, '0');
  }
  if (pos.leap === 'inserted') {
    if (!clock.endsWith(':59')) impossible();
    clock = clock.slice(0, -2) + '60';
  }
  const digits = pos.fraction === '0' ? '' : pos.fraction;
  const width = scale === 'minimal' ? digits.length : Number(scale);
  if (width < digits.length || width > 9) impossible();
  return clock + (width ? '.' + digits.padEnd(width, '0') : '') + suffix + '&' + pos.zone;
}

class MaterializationRun extends Run {
  // The closed schema has already checked every field. Only check
  // canonicality in the first pass, without parsing the duration exponent.
  ordered(name, x) {
    if (!this.checking) super.ordered(name, x);
  }
  guard(n) {
    if (!this.checking) return super.guard(n);
    // A valid TAI coordinate has 1 to 12 integer digits. The magnitude
    // check in inspect runs before the fractional remainder is extracted.
    return n;
  }
  amount(bundle) {
    if (!this.checking) return super.amount(bundle);
    const n = bundle.number;
    return (
      n.category === 'finiteNumber' ||
      (n.coefficient === '0' ? n.exponent === '0' : !n.coefficient.endsWith('0'))
    );
  }

  evaluate(input, text) {
    this.w.stop('entry');
    const r = admitElapsed(input, this.lim, text);
    this.need(r !== undefined);
    const bad = 'invalid_request';
    this.need(typeof r !== 'symbol', bad);
    this.stage = 'shape';
    this.need(
      object(r) &&
        same(Object.keys(r).sort(), ['binding', 'input', 'operation', 'policy']) &&
        typeof r.binding === 'string' &&
        r.binding &&
        typeof r.operation === 'string' &&
        r.operation,
      bad,
    );
    this.need(r.binding === MATERIALIZATION_BINDING, 'unsupported_binding');
    this.need(r.operation === 'materializeElapsed', 'unsupported_operation');
    this.need(this.settings.available, 'unsupported_capability');
    this.need(object(r.input) && same(Object.keys(r.input), ['instant']), bad);

    this.stage = this.key = 'policy';
    const p = r.policy;
    this.need(object(p), 'invalid_policy');
    const profile = Object.hasOwn(p, 'profile') ? p.profile : this.settings.profile;
    this.need(typeof profile === 'string' && profile, 'invalid_policy');
    this.need(profile === MATERIALIZATION_PROFILE, 'unsupported_profile');
    this.need(validate(materialSchema.$defs.request.properties.policy, p, materialSchema), 'invalid_policy');
    const { form, fractionScale } = p;

    this.stage = 'operand';
    this.key = 'instant';
    const x = r.input.instant;
    this.need(valid('instantRecord', x), 'invalid_operand');
    // All retained positions come from the same history. An authority's
    // last replacement must have changed that identity.
    const badRecord = 'invalid_operand';
    const positions = [x.original, x.previousMapping, x.previousTimezone, x.current].filter(Boolean);
    for (const [prior, key] of [
      [x.previousMapping, 'mappingAuthority'],
      [x.previousTimezone, 'timezoneAuthority'],
    ]) {
      if (prior) this.need(!same(prior[key], x.current[key]), badRecord);
      else
        this.need(
          positions.every((pos) => same(pos[key], x.current[key])),
          badRecord,
        );
    }
    // Check consistency before applying the arithmetic field budgets.
    const limits = this.lim;
    this.lim = {
      ...limits,
      assessmentBytes: limits.logicalRequestBytes,
      fractionDigits: limits.logicalRequestBytes,
    };
    this.checking = true;
    this.need(this.inspect(x, {}), badRecord);
    const claim = parseClaim(x.assessment.claim.text);
    // The original lookup must fit even when a conflict or gap selected
    // a different reading. For Z the authored clock already denotes UTC.
    this.need(covers(x.assessment.authority, claim.position), badRecord);
    if (claim.anchor === 'Z') {
      const resolution = x.resolution;
      this.need(
        same(resolution.gap, BASE.gap) &&
          resolution.conflictAuthority === BASE.conflictAuthority &&
          [BASE.disambiguation, x.assessment.effectivePolicies.disambiguation].includes(
            resolution.disambiguation,
          ),
        badRecord,
      );
    }
    if (!claim.anchor || claim.anchor === '-00:00')
      this.need(x.resolution.conflictAuthority === BASE.conflictAuthority, badRecord);
    // An insertion uses the preceding UTC second and its timezone projection.
    // Compare whole seconds only after each TAI magnitude has been checked.
    // Under one mapping, M(D) is constant within a UTC date. Its
    // cumulative offset can change by at most one per midnight. We can
    // reject contradictions without consulting the actual leap schedule.
    // Local mapping queries are covered at the wall reading. Z anchors,
    // intrinsic overrides and subsequent projections use the UTC instant.
    // A retained prior position may be the original before the first shift.
    const mappedOrigin =
      claim.anchor !== 'Z' &&
      x.assessment.selected?.origin !== 'intrinsic' &&
      !(x.assessment.offsetAgreement === 'nonmatching' && x.resolution.conflictAuthority === 'temporal');
    const facts = positions.map((pos, index) => {
      const at = coordinate(pos.utc);
      const seconds = (at - EPOCH) / NS,
        day = seconds / 86400n;
      const delta = parts(pos.tai)[0] - BigInt(pos.leap === 'inserted') - seconds;
      const canBeOrigin =
        index !== positions.length - 1 ||
        !(x.lastShift || x.utcMappingReassessment || x.timezoneReassessment);
      const query = mappedOrigin && canBeOrigin && same(pos, x.original) ? coordinate(pos.local) : at;
      this.need(
        covers(pos.timezoneAuthority, query) &&
          at >= coordinate('1972-01-01T00:00:00') &&
          delta >= -2147483648n &&
          delta <= 2147483647n &&
          day * 86400n + delta > 0n,
        badRecord,
      );
      if (pos.leap === 'inserted') this.need(delta < 2147483647n, badRecord);
      if (!x.lastShift) this.need(same(pos.tai, x.original.tai), badRecord);
      return { pos, day, delta };
    });
    // An insertion requires +1. An observed 23:59:59 rules out -1.
    const correctionAfter = (pos) => (pos.leap === 'inserted' ? 2n : pos.utc.endsWith('23:59:59Z') ? 1n : 0n);
    for (const { pos, day, delta } of facts) {
      for (const { pos: other, day: next, delta: later } of facts) {
        if (day <= next && same(pos.mappingAuthority, other.mappingAuthority)) {
          const span = next - day;
          const correction = span ? correctionAfter(pos) : 0n;
          this.need(later - delta <= span && later - delta >= correction - span, badRecord);
        }
        if (pos.utc === other.utc && same(pos.timezoneAuthority, other.timezoneAuthority))
          this.need(pos.offsetSeconds === other.offsetSeconds, badRecord);
      }
    }
    // Check each possible last replacement. Earlier replacements force its
    // input to be a projection, even if its fields equal the original.
    const { previousMapping: pm, previousTimezone: pt, current } = x;
    const projected = (pos) => covers(pos.timezoneAuthority, coordinate(pos.utc));
    if (pm || pt) {
      const joint = pm && pt && same(pm, pt);
      // A timezone-only replacement projects the same UTC coordinate.
      const timezoneLast =
        pt &&
        same(pt.mappingAuthority, current.mappingAuthority) &&
        (!pm || projected(pt)) &&
        covers(current.timezoneAuthority, coordinate(pt.utc));
      // A new mapping can change UTC. Each retained offset on that
      // mapping bounds midnight by at most one second per intervening
      // day. Reject impossible projections without inferring leap events.
      const possibleProjection = () => {
        const second = parts(pm.tai)[0];
        const { coverage } = current.timezoneAuthority;
        const start = (datePoint(coverage.from) - EPOCH) / DAY;
        const end = (datePoint(coverage.untilExclusive) - EPOCH) / DAY;
        return facts.every(({ pos, day, delta }) => {
          if (!same(pos.mappingAuthority, current.mappingAuthority)) return true;
          const span = (d) => (d > day ? d - day : day - d);
          const correction = start > day ? correctionAfter(pos) : 0n;
          const earliest = start * 86400n + delta - span(start) + correction;
          return second >= earliest && second < end * 86400n + delta + span(end);
        });
      };
      const mappingLast =
        pm &&
        (joint || same(pm.timezoneAuthority, current.timezoneAuthority)) &&
        (!pt || joint || projected(pm)) &&
        possibleProjection();
      this.need(timezoneLast || mappingLast, badRecord);
    }
    this.checking = false;
    this.lim = limits;
    this.ordered('instantRecord', x);

    this.stage = 'trust';
    let handle;
    const { trust, producer, allow } = this.settings;
    if (Object.hasOwn(this.options.handles, 'instant')) {
      handle = this.options.handles.instant;
      const state = handles.get(handle);
      this.need(state && trust.recognizes(state.producer) && same(state.record, x), 'untrusted_provenance');
      this.used.push([state.producer, this.key]);
    } else this.verify(x);
    const { mappingAuthority, timezoneAuthority } = x.current;
    this.need(
      allow.some((pair) => same(pair, { mappingAuthority, timezoneAuthority })),
      'assessment_context_mismatch',
    );

    this.stage = 'output';
    this.key = 'result';
    const literal = { datatype: 'wtc', text: spellInstant(x.current, form, fractionScale) };
    this.need([...literal.text].length <= this.lim.literalCharacters);
    const result = {
      outcome: 'value',
      operation: r.operation,
      value: { literal, instant: x },
      metadata: { profile, form, fractionScale, evaluation: 'exact-for-operands' },
      work: this.counts(),
    };
    boundedBytes(
      result,
      text ? Math.min(this.lim.rawOutputBytes, this.lim.resultBytes) : this.lim.resultBytes,
      'output',
      'result',
    );
    this.w.stop('beforePublish');
    check(trust.recognizes(this.used[0]?.[0] ?? producer), 'untrusted_provenance', 'trust', 'instant');
    if (!handle) {
      handle = Object.freeze(Object.create(null));
      handles.set(handle, { record: freeze(x), producer });
    }
    return freeze({ result, handle });
  }
}

// Trusted settings are own data properties. Snapshot every accepted key
// once, including non-enumerable controls and opaque handle bindings.
function materialSettings(input, keys) {
  settings(input, keys);
  return Object.fromEntries(
    Reflect.ownKeys(input).map((key) => {
      const field = Object.getOwnPropertyDescriptor(input, key);
      require(field && Object.hasOwn(field, 'value'));
      return [key, field.value];
    }),
  );
}
function materialLimits(base, overrides, capacity) {
  return limits(
    base,
    overrides === undefined ? {} : materialSettings(overrides, Object.keys(base)),
    capacity,
  );
}

export function createElapsedMaterializationContext(options) {
  options = materialSettings(options, [
    'allow',
    'profile',
    'verify',
    'trustStore',
    'available',
    'capacity',
    'resourceLimits',
  ]);
  const { profile, verify, trustStore: trust = createWtcTrustStore(), available = true } = options;
  require(
    isTrustStore(trust) &&
      typeof available === 'boolean' &&
      (verify === undefined || typeof verify === 'function') &&
      (profile === undefined || (typeof profile === 'string' && profile.length > 0)),
  );
  const allow = admitElapsed(options.allow, MATERIALIZATION_LIMITS, false);
  require(
    Array.isArray(allow) &&
      allow.every(
        (pair) =>
          validate(materialSchema.$defs.authorityPair, pair, materialSchema) &&
          validPin(pair.timezoneAuthority),
      ),
  );
  const capacity = materialLimits(MATERIALIZATION_LIMITS, options.capacity);
  const base = materialLimits(MATERIALIZATION_LIMITS, options.resourceLimits, capacity);
  const producer = Object.freeze(Object.create(null));
  trust.grant(producer);
  const ctx = { allow, profile, verify, trust, producer, available };
  function execute(input, o = {}, text = false) {
    o = materialSettings(o, ['resourceLimits', 'handles', 'evidence', 'cancelled', 'now', 'deadline']);
    if (Object.hasOwn(o, 'handles')) o.handles = materialSettings(o.handles, ['instant']);
    for (const k of ['cancelled', 'now']) if (Object.hasOwn(o, k)) require(typeof o[k] === 'function');
    if (Object.hasOwn(o, 'deadline')) require(Number.isFinite(o.deadline));
    if (Object.hasOwn(o, 'evidence')) require(typeof o.evidence === 'string');
    const run = new MaterializationRun(ctx, materialLimits(base, o.resourceLimits, capacity), {
      ...o,
      handles: { ...o.handles },
    });
    try {
      return run.evaluate(input, text);
    } catch (e) {
      if (!(e instanceof Failure)) throw e;
      let { stage, reason, location } = e;
      if (location === 'controls') {
        if (reason === 'callback_failure') throw new TypeError('Invalid materialization stop control');
        stage = 'execution';
        location = 'root';
      }
      return freeze({
        result: { outcome: 'diagnostic', reason, stage, location, work: run.counts() },
        handle: null,
      });
    }
  }
  return freeze({
    execution: 'sync',
    controls: ['cancelled', 'deadline'],
    evaluate: (r, o) => execute(r, o),
    evaluateText: (t, o) => execute(t, o, true),
    materializeElapsed: (instant, policy = {}, o) =>
      execute(
        { binding: MATERIALIZATION_BINDING, operation: 'materializeElapsed', input: { instant }, policy },
        o,
      ),
  });
}
