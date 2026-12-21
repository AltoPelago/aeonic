import { createElapsedContext, createElapsedMaterializationContext } from '../src/temporal-wtc-elapsed.js';
import { shiftCivilDayText } from '../src/temporal-wtc-civil-day.js';
import { readFileSync } from 'node:fs';
import { createWtcTrustStore, createWtcContext, createWtcTransitionAuthority } from '../src/temporal-wtc.js';
import { parseStrictJson, exceedsJsonDepth } from '../src/json.js';
const DIGEST = 'b59138db9ab45dab1e0d666fec85085c9a2a5b5242b363ecf9771f16d85ec017';
/** The browser can reference actual earlier state; it cannot supply trust or receipts. */
export function runWtcPlaygroundProgram(text) {
  if (typeof text !== 'string' || Buffer.byteLength(text) > 262144 || exceedsJsonDepth(text, 8))
    throw new TypeError('Playground program exceeds its byte/depth allowance');
  const program = parseStrictJson(text);
  if (
    !program ||
    Array.isArray(program) ||
    Object.keys(program).some((k) => k !== 'steps') ||
    !Array.isArray(program.steps) ||
    program.steps.length < 1 ||
    program.steps.length > 8
  )
    throw new TypeError('Use one through eight operation steps');
  let context, elapsed, materializer, authority;
  const trustStore = createWtcTrustStore();
  const actual = [],
    steps = [];
  function setup() {
    authority = createWtcTransitionAuthority({
      artifact: readFileSync(new URL('../resources/wtc/demo-authority.json', import.meta.url)),
      expectedDigest: DIGEST,
    });
    return createWtcContext({ authority });
  }
  for (const step of program.steps) {
    if (
      !step ||
      Array.isArray(step) ||
      typeof step !== 'object' ||
      Object.keys(step).some(
        (k) => !['requestText', 'source', 'civilDay', 'elapsed', 'materializeElapsed'].includes(k),
      ) ||
      typeof step.requestText !== 'string'
    )
      throw new TypeError('Invalid playground operation');
    if (Object.hasOwn(step, 'civilDay')) {
      if ('elapsed' in step || 'materializeElapsed' in step || step.civilDay !== true || step.source != null)
        throw new TypeError('Invalid shift step');
      actual.push(null);
      steps.push({ result: shiftCivilDayText(step.requestText), state: null, trace: [] });
      continue;
    }
    context ??= setup();
    if ('materializeElapsed' in step) {
      if (step.materializeElapsed !== true || 'elapsed' in step)
        throw new TypeError('Invalid materialization step');
      materializer ??= createElapsedMaterializationContext({
        trustStore,
        allow: [
          {
            timezoneAuthority: context.authority,
            mappingAuthority: {
              profile: 'aeon.utc-tai.v1',
              version: '1',
              authority: 'demo:synthetic',
              release: '1',
              epoch: '1970-01-01T00:00:00 TAI',
              sha256: '51531c0dffb541c6980109a418fc0203c52daf38d010464e0eca5d3d6ce6bf6d',
            },
          },
        ],
      });
      const options = {};
      if (step.source != null) {
        if (!Number.isInteger(step.source) || !actual[step.source]?.handle)
          throw new TypeError('Choose an elapsed instant');
        options.handles = { instant: actual[step.source].handle };
      }
      const out = materializer.evaluateText(step.requestText, options);
      actual.push(out);
      steps.push({ result: out.result, state: null, trace: [] });
      continue;
    }
    if ('elapsed' in step) {
      if (step.elapsed !== true) throw new TypeError('Invalid elapsed step');
      elapsed ??= createElapsedContext({
        trustStore,
        authority,
        mapping: readFileSync(new URL('../resources/wtc/demo-elapsed.json', import.meta.url)),
        pin: {
          authority: 'demo:synthetic',
          release: '1',
          sha256: '51531c0dffb541c6980109a418fc0203c52daf38d010464e0eca5d3d6ce6bf6d',
        },
      });
      const options = {};
      if (step.source != null) {
        const prev = actual[step.source];
        if (!Number.isInteger(step.source) || !prev?.handle)
          throw new TypeError('Choose a previous shift result');
        options.handles = { source: prev.handle, left: prev.handle };
      }
      const out = elapsed.evaluateText(step.requestText, options);
      actual.push(out);
      steps.push({ result: out.result, state: null, trace: [] });
      continue;
    }
    const options = {};
    if (step.source !== undefined && step.source !== null) {
      if (!Number.isInteger(step.source) || step.source < 0 || !actual[step.source]?.state)
        throw new TypeError('Select an earlier returned state');
      const previous = actual[step.source];
      Object.assign(options, {
        assessmentHandle: previous.assessmentHandle,
        materializationHandle: previous.materializationHandle,
        receipt: previous.receipt,
      });
    }
    const out = context.evaluateText(step.requestText, options);
    actual.push(out);
    steps.push({ result: out.result, state: out.state, trace: out.trace });
  }
  return {
    outcome: 'wtc-program',
    authority: context?.authority ?? null,
    authorityKind: context ? 'synthetic' : null,
    steps,
  };
}
