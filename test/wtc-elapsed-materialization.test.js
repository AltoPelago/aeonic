import { createHash } from 'node:crypto';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createWtcTrustStore, createWtcTransitionAuthority } from '../src/temporal-wtc.js';
import {
  createElapsedContext,
  PROFILE,
  createElapsedMaterializationContext as create,
  MATERIALIZATION_PROFILE as profile,
} from '@altopelago/aeonic/temporal-wtc-elapsed';
const read = (file) => readFileSync(new URL('../resources/wtc/' + file + '.json', import.meta.url));
const options = {
  mapping: read('demo-elapsed'),
  pin: {
    authority: 'demo:synthetic',
    release: '1',
    sha256: '51531c0dffb541c6980109a418fc0203c52daf38d010464e0eca5d3d6ce6bf6d',
  },
  profile: PROFILE,
  authority: createWtcTransitionAuthority({
    artifact: read('demo-authority'),
    expectedDigest: 'b59138db9ab45dab1e0d666fec85085c9a2a5b5242b363ecf9771f16d85ec017',
  }),
};
const trustStore = createWtcTrustStore(),
  ctx = createElapsedContext({ ...options, trustStore });
const amount = (value) => ({ number: { category: 'finiteNumber', value } });
const shift = (value) =>
  ctx.shiftElapsed({ datatype: 'wtc', text: '2024-06-30T23:59:59Z&Etc/UTC' }, amount(value));
const {
    result: { value: x },
    handle,
  } = shift('1.25'),
  { mappingAuthority, timezoneAuthority } = x.current;
const allow = [{ mappingAuthority, timezoneAuthority }],
  base = { profile, trustStore, allow },
  native = { handles: { instant: handle } };
const local = { form: 'local-wtc', fractionScale: 'minimal' },
  utc = { form: 'utc-wtc', fractionScale: '4' };
test('materialization preserves the leap instant and native trust across operations', () => {
  const format = create(base).materializeElapsed;
  for (const [p, suffix] of [
    [local, '.25+00:00'],
    [utc, '.2500Z'],
  ]) {
    const out = format(x, p, native);
    assert.equal(out.result.value.literal.text, '2024-06-30T23:59:60' + suffix + '&Etc/UTC');
    assert.equal(out.handle, handle);
    assert.deepEqual(out.result.value.instant, x);
    assert.equal(out.result.work.verification, '0');
    assert.equal(
      ctx.shiftElapsed(out.result.value.instant, amount('0.75'), {}, { handles: { source: out.handle } })
        .result.value.current.utc,
      '2024-07-01T00:00:00Z',
    );
  }
});
test('a supplied handle never falls back to portable verification', () => {
  let calls = 0;
  const format = create({
    ...base,
    verify: () => {
      calls++;
      return { verified: true };
    },
  }).materializeElapsed;
  for (const h of [{}, undefined, shift('2').handle])
    assert.equal(format(x, local, { handles: { instant: h } }).result.reason, 'untrusted_provenance');
  assert.equal(calls, 0);
  const out = format(x, utc);
  assert.equal(out.result.work.verification, '1');
  assert.equal(format(x, local, { handles: { instant: out.handle } }).result.outcome, 'value');
  assert.equal(calls, 1);
  assert.equal(
    create({ ...base, allow: [] }).materializeElapsed(x, utc, native).result.reason,
    'assessment_context_mismatch',
  );
});
test('profile override, input precision and exact scale are independent', () => {
  const format = create({ ...base, profile: 'other' }).materializeElapsed;
  assert.equal(format(x, local, native).result.reason, 'unsupported_profile');
  assert.equal(format(x, { ...local, profile }, native).result.outcome, 'value');
  assert.equal(
    format(x, { ...utc, profile, fractionScale: '1' }, native).result.reason,
    'unrepresentable_result',
  );
  const y = shift('0.0000000001');
  for (const [fractionDigits, reason] of [
    [9, 'resource_limit'],
    [10, 'unrepresentable_result'],
  ])
    assert.equal(
      format(
        y.result.value,
        { ...local, profile },
        { handles: { instant: y.handle }, resourceLimits: { fractionDigits } },
      ).result.reason,
      reason,
    );
});
test('verification and output guards keep attempted charges, never publish partial results', () => {
  const format = create({ ...base, verify: () => ({ verified: true }) }).materializeElapsed;
  const result = format(x, local).result;
  const size = Buffer.byteLength(JSON.stringify(result));
  assert.deepEqual(format(x, local, { resourceLimits: { resultBytes: size } }).result, result);
  for (const [resourceLimits, work] of [
    [{ verificationInputBytes: 1 }, '0'],
    [{ verificationResponseBytes: 1 }, '1'],
    [{ resultBytes: size - 1 }, '1'],
    [{ literalCharacters: 1 }, '1'],
  ]) {
    const out = format(x, local, { resourceLimits });
    assert.equal(out.result.reason, 'resource_limit');
    assert.equal(out.result.work.verification, work);
    assert.equal(out.handle, null);
    assert.ok(!('value' in out.result));
  }
});
test('closed policy and admission reject malformed data before callbacks', () => {
  const c = create({
    ...base,
    verify: () => {
      throw Error();
    },
  });
  assert.equal(c.evaluateText('{"a":1,"a":2}').result.reason, 'invalid_request');
  assert.equal(c.materializeElapsed(x, { ...utc, typo: true }).result.reason, 'invalid_policy');
  assert.equal(c.materializeElapsed(x, utc).result.reason, 'verifier_failure');
  assert.equal(c.materializeElapsed(x, utc, { cancelled: () => true }).result.reason, 'cancelled');
  assert.throws(() => create({ ...base, allow: [{}] }), TypeError);
});

test('inconsistent coordinates precede numerical budgets', () => {
  const bad = structuredClone(x);
  bad.current.local = '2024-01-01T00:00:00';
  assert.equal(
    create(base).materializeElapsed(bad, local, { resourceLimits: { assessmentBytes: 1 } }).result.reason,
    'invalid_operand',
  );
});

test('non-enumerable trusted settings cannot disappear before verification', () => {
  const hidden = (name, value) => Object.defineProperty({}, name, { value });
  let calls = 0;
  const context = create({
    ...base,
    verify: () => {
      calls++;
      return { verified: true };
    },
  });
  const format = (o) => context.materializeElapsed(x, local, o).result;
  assert.equal(format(hidden('handles', hidden('instant', handle))).outcome, 'value');
  assert.equal(format({ handles: hidden('instant', {}) }).reason, 'untrusted_provenance');
  assert.equal(format({ resourceLimits: hidden('verificationWork', 0) }).reason, 'resource_limit');
  assert.equal(format(hidden('cancelled', () => true)).reason, 'cancelled');
  assert.equal(calls, 0);
});

test('contradictory history and impossible decimal positions fail before verification', () => {
  const format = create({ ...base, verify: () => ({ verified: true }) }).materializeElapsed;
  for (const bad of [
    { ...x, current: { ...x.current, offsetSeconds: '3600', local: '2024-07-01T00:59:59' } },
    { ...x, current: { ...x.original, tai: { ...x.original.tai, coefficient: '1719792037' } } },
    { ...x, resolution: { ...x.resolution, gap: { action: 'nextValid', fractionScale: '2' } } },
    { ...x, utcMappingReassessment: true, previousMapping: x.original },
    { ...x, timezoneReassessment: true, previousTimezone: x.original },
    { ...x, current: { ...x.original, leap: 'inserted' }, lastShift: null },
    { ...x, current: { ...x.current, tai: { ...x.current.tai, exponent: '-65537' } } },
    { ...x, current: { ...x.current, local: '2024-01-01T00:00:00' }, lastShift: amount('1e2147483648') },
  ]) {
    const out = format(bad, utc);
    assert.equal(out.result.reason, 'invalid_operand');
    assert.equal(out.result.work.verification, '0');
  }
  assert.equal(format({ ...x, lastShift: amount('1e2147483648') }, utc).result.reason, 'resource_limit');
});
test('deep invalid replies are rejected before host encoding', () => {
  let reply = [];
  for (let i = 0; i < 7800; i++) reply = [reply];
  const limits = { depth: 8192 };
  const c = create({ ...base, capacity: limits, resourceLimits: limits, verify: () => reply });
  const out = c.materializeElapsed(x, utc);
  assert.equal(out.result.reason, 'invalid_verifier_response');
  assert.equal(out.result.work.verification, '1');
});

test('one mapping has one cumulative offset per UTC day', () => {
  const format = create({ ...base, verify: () => ({ verified: true }) }).materializeElapsed;
  const current = { ...x.original, utc: '2024-06-30T23:59:58Z', local: '2024-06-30T23:59:58' };
  for (const [coefficient, expected] of [
    ['1719792035', 'value'],
    ['1719792037', 'invalid_operand'],
  ]) {
    const record = {
      ...x,
      current: { ...current, tai: { ...current.tai, coefficient } },
      lastShift: amount('-1'),
    };
    const out = format(record, utc).result;
    assert.equal(out.reason ?? out.outcome, expected);
  }
});
test('retained positions must describe a possible order of authority changes', () => {
  const m = { ...mappingAuthority, release: '2', sha256: '1'.repeat(64) };
  const t = { ...timezoneAuthority, release: '2', sha256: '2'.repeat(64) };
  const previousMapping = { ...x.current, mappingAuthority: m, timezoneAuthority: t };
  const previousTimezone = { ...x.original, mappingAuthority: m, timezoneAuthority: t };
  const record = {
    ...x,
    utcMappingReassessment: true,
    timezoneReassessment: true,
    previousMapping,
    previousTimezone,
  };
  const format = create({ ...base, verify: () => ({ verified: false }) }).materializeElapsed;
  for (const valid of [
    { ...record, previousTimezone: previousMapping },
    { ...record, previousTimezone: { ...previousTimezone, mappingAuthority } },
    { ...record, previousMapping: { ...previousMapping, timezoneAuthority } },
  ])
    assert.equal(format(valid, utc).result.reason, 'untrusted_provenance');
  const result = format(record, utc).result;
  assert.equal(result.reason, 'invalid_operand');
  assert.equal(result.work.verification, '0');
});
test('each projection must lie inside its retained timezone coverage', () => {
  for (const [from, untilExclusive, valid] of [
    ['2024-06-30', '2024-07-01', true],
    ['2024-07-01', '2025-01-01', false],
    ['2024-01-01', '2024-06-30', false],
  ]) {
    const t = {
      ...timezoneAuthority,
      release: '2',
      sha256: '2'.repeat(64),
      coverage: { from, untilExclusive },
    };
    const pair = { mappingAuthority, timezoneAuthority: t };
    const record = {
      ...x,
      timezoneReassessment: true,
      previousTimezone: x.current,
      current: { ...x.current, ...pair },
    };
    const format = create({ ...base, allow: [pair], verify: () => ({ verified: false }) }).materializeElapsed;
    const result = format(record, utc).result;
    assert.equal(result.reason, valid ? 'untrusted_provenance' : 'invalid_operand');
    assert.equal(result.work.verification, valid ? '1' : '0');
  }
});
test('a mapped local origin can precede the UTC coverage start', () => {
  const table = JSON.parse(read('demo-authority'));
  table.coverage.from = '2024-01-02';
  const artifact = new TextEncoder().encode(JSON.stringify(table));
  const authority = createWtcTransitionAuthority({
    artifact,
    expectedDigest: createHash('sha256').update(artifact).digest('hex'),
  });
  const source = { datatype: 'wtc', text: '2024-01-02T00:30:00&Test/Constant' };
  const shifted = createElapsedContext({ ...options, authority, trustStore }).shiftElapsed(
    source,
    amount('3600'),
  );
  assert.ok(shifted.handle);
  const instant = shifted.result.value;
  assert.equal(instant.original.utc, '2024-01-01T23:30:00Z');
  const format = create({
    ...base,
    allow: [{ mappingAuthority, timezoneAuthority: authority.pin }],
  }).materializeElapsed;
  const out = format(instant, local, { handles: { instant: shifted.handle } });
  assert.equal(out.result.outcome, 'value');
  assert.equal(out.result.value.literal.text, '2024-01-02T01:30:00+01:00&Test/Constant');
});
test('a temporal conflict still requires coverage at the authored local reading', () => {
  const source = { datatype: 'wtc', text: '2024-01-01T23:30:00-01:00&Test/Constant' };
  const policy = { source: { conflictAuthority: 'temporal' } };
  const record = ctx.shiftElapsed(source, amount('3600'), policy).result.value;
  const table = JSON.parse(read('demo-authority'));
  table.coverage.from = '2024-01-02';
  const artifact = new TextEncoder().encode(JSON.stringify(table));
  const authority = createWtcTransitionAuthority({
    artifact,
    expectedDigest: createHash('sha256').update(artifact).digest('hex'),
  });
  const fresh = createElapsedContext({ ...options, authority }).shiftElapsed(source, amount('3600'), policy);
  assert.equal(fresh.result.reason, 'authority_coverage_unavailable');
  const pair = { mappingAuthority, timezoneAuthority: authority.pin };
  const altered = {
    ...record,
    assessment: { ...record.assessment, authority: authority.pin },
    original: { ...record.original, ...pair },
    current: { ...record.current, ...pair },
  };
  const format = create({
    ...base,
    allow: [pair, ...allow],
    verify: () => ({ verified: false }),
  }).materializeElapsed;
  assert.equal(format(record, utc).result.reason, 'untrusted_provenance');
  const result = format(altered, utc).result;
  assert.equal(result.reason, 'invalid_operand');
  assert.equal(result.work.verification, '0');
});

test('a later shift cannot hide an uncovered reassessment projection', () => {
  const table = JSON.parse(read('demo-authority'));
  table.coverage.from = '2024-01-02';
  const artifact = new TextEncoder().encode(JSON.stringify(table));
  const authority = createWtcTransitionAuthority({
    artifact,
    expectedDigest: createHash('sha256').update(artifact).digest('hex'),
  });
  const restricted = createElapsedContext({ ...options, authority, trustStore });
  function check(record, valid) {
    const { mappingAuthority, timezoneAuthority } = record.current;
    const f = create({
      ...base,
      allow: [{ mappingAuthority, timezoneAuthority }],
      verify: () => ({ verified: false }),
    });
    const result = f.materializeElapsed(record, utc).result;
    assert.equal(result.reason, valid ? 'untrusted_provenance' : 'invalid_operand');
    assert.equal(result.work.verification, valid ? '1' : '0');
  }
  for (const [time, valid] of [
    ['00:30', false],
    ['01:30', true],
  ]) {
    const source = { datatype: 'wtc', text: '2024-01-02T' + time + ':00&Test/Constant' };
    const x = ctx.shiftElapsed(source, amount('3600')).result.value;
    check(
      {
        ...x,
        previousTimezone: x.original,
        timezoneReassessment: true,
        current: { ...x.current, timezoneAuthority: authority.pin },
      },
      valid,
    );
    const y = restricted.shiftElapsed(source, amount('3600')).result.value;
    const changed = { ...mappingAuthority, release: '2', sha256: '1'.repeat(64) };
    const record = {
      ...y,
      previousMapping: y.original,
      previousTimezone: { ...y.current, timezoneAuthority },
      utcMappingReassessment: true,
      timezoneReassessment: true,
      current: { ...y.current, mappingAuthority: changed },
    };
    check(record, valid);
    // Joint replacement can start from the actual local origin.
    check(
      { ...record, previousTimezone: y.original, current: { ...record.current, timezoneAuthority } },
      true,
    );
  }
});

test('joint replacement respects UTC midnight bounds even after another shift', () => {
  const m = { ...mappingAuthority, release: '2', sha256: '1'.repeat(64) };
  for (const [day, seconds, first, end, valid] of [
    ['01T23:59:59', '86402', '02', '04', false],
    ['02T00:00:00', '86402', '02', '04', true],
    ['01T00:00:00', '86400', '02', '04', false],
    ['01T00:00:00', '86400', '01', '04', true],
    // A positive adjustment could place this prior instant just before midnight.
    ['03T00:00:00', '-86400', '01', '03', true],
    ['03T00:00:00', '-86401', '01', '02', false],
  ]) {
    const x = ctx.shiftElapsed({ datatype: 'wtc', text: '2024-01-' + day + 'Z&Etc/UTC' }, amount(seconds))
      .result.value;
    const t = {
      ...timezoneAuthority,
      release: '2',
      sha256: '2'.repeat(64),
      coverage: { from: '2024-01-' + first, untilExclusive: '2024-01-' + end },
    };
    // A return to the original mapping must respect its observed final second.
    const returning = seconds === '86402';
    const previous = returning ? { ...x.original, mappingAuthority: m } : x.original;
    const pair = { mappingAuthority: returning ? mappingAuthority : m, timezoneAuthority: t };
    const record = {
      ...x,
      previousMapping: previous,
      previousTimezone: previous,
      utcMappingReassessment: true,
      timezoneReassessment: true,
      current: { ...x.current, ...pair },
    };
    const f = create({ ...base, allow: [pair], verify: () => ({ verified: false }) });
    const result = f.materializeElapsed(record, utc).result;
    assert.equal(result.reason, valid ? 'untrusted_provenance' : 'invalid_operand');
    assert.equal(result.work.verification, valid ? '1' : '0');
  }
});
