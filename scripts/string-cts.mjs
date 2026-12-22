import { readFileSync } from 'node:fs';
import { parseArithmeticEnvelope } from '../src/arithmetic-binding.js';
import { createStringContext, LIMITS } from '../src/string.js';

const { lane, case_id, fixture, policy } = parseArithmeticEnvelope(
  new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(readFileSync(0)),
);
const { resourceLimits } = policy;
if (
  lane !== 'aeonic-string' ||
  typeof case_id !== 'string' ||
  !case_id ||
  !resourceLimits ||
  !Object.keys(LIMITS).every((k) => Object.hasOwn(resourceLimits, k)) ||
  Object.hasOwn(fixture, 'request') === Object.hasOwn(fixture, 'requestText') ||
  (Object.hasOwn(fixture, 'requestText') && typeof fixture.requestText !== 'string') ||
  (fixture.context !== undefined &&
    (!fixture.context ||
      Array.isArray(fixture.context) ||
      typeof fixture.context !== 'object' ||
      Object.keys(fixture.context).some((k) => !['profile', 'capabilities'].includes(k))))
)
  throw new TypeError('Invalid string fixture');
const ctx = createStringContext(fixture.context);
const result = Object.hasOwn(fixture, 'request')
  ? ctx.evaluate(fixture.request, { resourceLimits })
  : ctx.evaluateText(fixture.requestText, { resourceLimits });
const ok = result.outcome === 'value';
console.log(
  JSON.stringify({
    ok,
    errors: ok ? [] : [{ code: result.reason, path: null, span: null, phase: null }],
    warnings: [],
    result,
  }),
);
