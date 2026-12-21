import { readFileSync } from 'node:fs';
import { createWtcTrustStore } from '../src/temporal-wtc.js';
import { createElapsedContext, createElapsedMaterializationContext } from '../src/temporal-wtc-elapsed.js';
import { authority, compact } from './elapsed-cts.mjs';

// The synthetic verifier and authority controls belong exclusively to this harness.
function verifier(mode) {
  if (mode === 'unavailable') return undefined;
  return () => {
    if (mode === 'throw') throw Error();
    if (mode === 'malformed') return {};
    if (mode === 'extra') return { verified: true, extra: true };
    return { verified: mode === 'accept' };
  };
}
const { fixture, policy } = JSON.parse(readFileSync(0, 'utf8'));
const trustStore = createWtcTrustStore(),
  steps = [],
  errors = [];
for (const f of fixture.steps) {
  const shift =
    f.request?.operation === 'shiftElapsed' &&
    f.request?.binding === 'aeonic.operations.temporal.wtc-elapsed.v1';
  const stop = (phase) =>
    phase === 'entry' ? f.stopAtEntry : phase === 'beforePublish' ? f.stopAtPublication : null;
  const options = {
    evidence: f.evidence ?? policy.evidence,
    resourceLimits: f.limits,
    deadline: 1,
    cancelled: (phase) => ['cancel', 'both'].includes(stop(phase)),
    now: (phase) => Number(['deadline', 'both'].includes(stop(phase))),
  };
  const index = f.fromStep ?? f.handleOnly;
  if (index !== undefined) {
    const { result, handle } = steps[index],
      key = shift ? 'source' : 'instant';
    if ('fromStep' in f) f.request.input[key] = result.value.instant ?? result.value;
    options.handles = { [key]: handle };
  }
  let context;
  if (shift) {
    const { authority: name, release } = policy.mapping.payload;
    context = createElapsedContext({
      trustStore,
      mapping: compact(policy.mapping),
      pin: { authority: name, release, sha256: policy.mapping.sha256 },
      authority: authority(policy.authorities[0], policy.zones),
      resourceLimits: policy.elapsedDefaults.operation,
    });
  } else {
    context = createElapsedMaterializationContext({
      trustStore,
      allow: f.allow ?? policy.allow,
      profile: f.profile,
      verify: verifier(f.verify),
      available: !f.disabled,
      resourceLimits: policy.defaults.operation,
    });
  }
  const out = 'raw' in f ? context.evaluateText(f.raw, options) : context.evaluate(f.request, options);
  steps.push(out);
  if (out.result.reason) errors.push({ code: out.result.reason, path: null, span: null, phase: null });
}
console.log(
  JSON.stringify({
    ok: !errors.length,
    errors,
    warnings: [],
    result: steps.map(({ result, handle }) => ({ result, handle: !!handle })),
  }),
);
