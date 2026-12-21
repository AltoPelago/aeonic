import { readFileSync, realpathSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import {
  authorityState,
  registerWtcAuthority,
  createWtcTrustStore,
  createWtcTransitionAuthority,
} from '../src/wtc-authority.js';
import { createElapsedContext, LIMITS } from '../src/temporal-wtc-elapsed.js';
export const compact = (x) =>
  JSON.stringify(x, (_, v) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .map((k) => [k, v[k]]),
        )
      : v,
  );
const digest = (x) => createHash('sha256').update(x).digest('hex');
function verifier(mode) {
  if (!mode || mode === 'unavailable') return undefined;
  return (req) => {
    if (mode === 'throw') throw Error();
    if (mode === 'malformed') return {};
    return {
      verified:
        ['accept', 'verified'].includes(mode) || (mode === 'rejectProof' && req.kind === 'assessment'),
    };
  };
}
export function authority(pin, zones, mode) {
  if (mode === 'unavailable') return null;
  const { sha256, ...rest } = pin,
    data = { ...rest, zones };
  const artifact = compact({ ...data, profile: 'aeon.wtc.zone-resolution.v1', kind: 'synthetic' });
  const table = createWtcTransitionAuthority({ artifact, expectedDigest: digest(artifact) });
  return registerWtcAuthority({
    pin,
    zones: Object.keys(zones),
    identity: sha256,
    verify: () => digest(compact(data)) === sha256,
    query: (r) => {
      if (mode === 'throw') throw Error();
      if (mode === 'malformed') return {};
      return authorityState(table).query(r);
    },
  });
}
export function run({ policy, fixture }) {
  const result = [],
    errors = [],
    trustStore = createWtcTrustStore();
  let last;
  for (const f of fixture.steps) {
    const mapping = f.configuration ?? f.mapping ?? policy.mapping,
      { authority: name, release } = mapping.payload;
    const pin = { authority: name, release, sha256: f.pin ?? digest(compact(mapping.payload)) };
    const raw = compact(mapping),
      limits = f.limits ?? {};
    let code;
    if (f.configuration) {
      try {
        createElapsedContext({
          mapping: raw,
          pin: f.trust ? undefined : pin,
          verifyMapping: verifier(f.trust),
          configurationLimits: limits,
        });
        result.push({ configured: true });
      } catch {
        result.push({ configured: false });
        code = 'host_configuration_error';
      }
    } else {
      const auth = Object.fromEntries(
        policy.authorities.map((p) => [p.release, authority(p, policy.zones, f.provider)]),
      );
      const capacity = Object.fromEntries(
        Object.entries(LIMITS).map(([k, v]) => [k, Math.max(limits[k] ?? 0, v)]),
      );
      const ctx = createElapsedContext({
        mapping: raw,
        pin,
        authority: auth['1'],
        trustStore,
        capacity,
        profile: f.profile,
        verify: verifier(f.verify),
        cache: f.cache,
      });
      const handles = {},
        resolvers = {};
      for (const [key, mode] of Object.entries(f.reuse ?? {})) {
        f.request.input[key] = structuredClone(last.result.value);
        if (mode === 'handle') handles[key] = last.handle;
      }
      for (const [k, v] of Object.entries(f.resolvers ?? {})) resolvers[k] = auth[v];
      const stop = (phase) =>
        phase === 'entry' ? f.stopAtEntry : phase === 'beforePublish' ? f.stopAtPublication : null;
      last = ctx[f.raw !== undefined ? 'evaluateText' : 'evaluate'](f.raw ?? f.request, {
        handles,
        resolvers,
        evidence: 'cts',
        resourceLimits: limits,
        reassess: f.reassess ?? false,
        deadline: 1,
        now: (phase) => Number(['deadline', 'both'].includes(stop(phase))),
        cancelled: (phase) => ['both', 'cancel'].includes(stop(phase)),
      });
      result.push({ result: last.result, handle: !!last.handle });
      code = last.result.reason;
    }
    if (code) errors.push({ code, path: null, phase: null, span: null });
  }
  return { result, errors, warnings: [], ok: !errors.length };
}
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href)
  console.log(JSON.stringify(run(JSON.parse(readFileSync(0, 'utf8')))));
