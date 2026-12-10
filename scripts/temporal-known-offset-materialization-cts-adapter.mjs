#!/usr/bin/env node
import { evaluateKnownOffsetMaterializationStructuredJson, evaluateKnownOffsetMaterializationText } from '../src/temporal-known-offset-materialization.js';
import { parseRationalArithmeticEnvelope } from '../src/rational-json.js';

const object = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const scalar = (v) => typeof v === 'string' && !/[\uD800-\uDFFF]/u.test(v);
const closed = (v, names) => Object.keys(v).every((k) => names.includes(k));
try {
  const args = process.argv.slice(2);
  const choice = args.length === 0 ? 'all' : args.length === 2 && args[0] === '--capability-set' ? args[1] : null;
  if (!['all', 'materialization'].includes(choice)) throw new Error('Use --capability-set all|materialization');
  const capabilities = choice === 'all' ? ['materialization'] : [choice];
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  const input = parseRationalArithmeticEnvelope(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)));
  if (!object(input) || !['lane', 'case_id', 'fixture', 'policy'].every((k) => Object.hasOwn(input, k)) ||
      input.lane !== 'aeonic-temporal-known-offset-materialization' || !scalar(input.case_id) || !input.case_id.length ||
      !object(input.fixture) || !object(input.policy) || !closed(input.policy, ['resourceLimits'])) throw new Error('Malformed CTS envelope');
  const fixture = input.fixture, structured = Object.hasOwn(fixture, 'request');
  if (!closed(fixture, ['request', 'requestText']) || structured === Object.hasOwn(fixture, 'requestText') ||
      (!structured && !scalar(fixture.requestText))) throw new Error('Invalid fixture binding');
  const evaluate = structured ? evaluateKnownOffsetMaterializationStructuredJson : evaluateKnownOffsetMaterializationText;
  const result = evaluate(structured ? fixture.request : fixture.requestText, { ...input.policy, capabilities });
  const ok = result.outcome === 'value';
  process.stdout.write(JSON.stringify({ ok, errors: ok ? [] : [{ code: result.reason, path: null, span: null, phase: null }], warnings: [], result }) + '\n');
} catch (error) {
  process.stderr.write('CTS harness failure: ' + error.message + '\n'); process.exitCode = 1;
}
