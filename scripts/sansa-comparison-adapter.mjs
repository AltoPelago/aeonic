#!/usr/bin/env node
// Audit boundary only: never supplies missing policy semantics or validation.
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export function observeSansaComparison(envelope, evaluate) {
  const fixture = envelope.fixture;
  let request;
  try {
    // SANSA has a descriptor API, not an Aeonic logical-JSON ingress. This
    // deliberately ordinary decoder is reported as adapter work, not SANSA validation.
    request = Object.hasOwn(fixture, 'requestText') ? JSON.parse(fixture.requestText) : fixture.request;
  } catch (error) {
    return { adapterFailure: { name: error.name, message: error.message }, projected: null };
  }
  const input = request?.input;
  const unmapped = [];
  for (const key of Object.keys(request ?? {})) {
    if (!['operation', 'input'].includes(key)) unmapped.push(`/${key}`);
  }
  for (const key of Object.keys(input ?? {})) {
    if (!['left', 'right'].includes(key)) unmapped.push(`/input/${key}`);
  }
  if (Object.keys(envelope.policy?.resourceLimits ?? {}).length) unmapped.push('harness.resourceLimits');
  const native = evaluate(request?.operation, { left: input?.left, right: input?.right });
  let projected;
  if (!native.ok) {
    projected = { outcome: 'diagnostic', reason: native.reason, message: native.message };
  } else if (request?.operation === 'equal' && typeof native.value === 'boolean') {
    projected = { outcome: 'value', value: { category: 'symbol', value: native.value ? 'equal' : 'notEqual' } };
  } else if (request?.operation === 'compare' && ['less', 'equal', 'greater'].includes(native.relation)) {
    projected = { outcome: 'value', value: { category: 'symbol', value: native.relation } };
  } else {
    projected = { outcome: 'value', value: native.value };
  }
  return { native, projected, unmapped, ingress: Object.hasOwn(fixture, 'requestText') ? 'adapter-json' : 'descriptor' };
}

async function main() {
  const flags = process.argv.slice(2);
  if (flags.some(flag => !['--cts', '--without-declared-order'].includes(flag))) throw new Error('Unknown audit adapter argument');
  const root = process.env.AEONIC_AUDIT_SANSA_ROOT ?? fileURLToPath(new URL('../../sansa/', import.meta.url));
  const { evaluateValueSemanticsOperation } = await import(pathToFileURL(resolve(root, 'src/index.js')).href);
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  const envelope = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  const observation = observeSansaComparison(envelope, evaluateValueSemanticsOperation);
  if (!flags.includes('--cts')) {
    process.stdout.write(JSON.stringify(observation) + '\n');
    return;
  }
  if (observation.adapterFailure) throw new Error('Adapter JSON decoding failed; no operation diagnostic was produced');
  const result = observation.projected;
  const ok = result.outcome === 'value';
  // The shared CTS runner must reject missing metadata/context. Do not invent
  // either here or translate historical diagnostics into unobserved Aeonic stages.
  process.stdout.write(JSON.stringify({ ok, errors: ok ? [] : [{ code: result.reason, path: null, span: null, phase: null }], warnings: [], result }) + '\n');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => { process.stderr.write(`Audit adapter failure: ${error.message}\n`); process.exitCode = 1; });
}
