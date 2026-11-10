#!/usr/bin/env node
import { evaluateComparisonStructuredJson, evaluateComparisonText, parseStrictJson } from '../src/index.js';

const scalar = (value) => typeof value === 'string' && !/[\uD800-\uDFFF]/u.test(value);
const object = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const closed = (value, names) => Object.keys(value).every((key) => names.includes(key));

try {
  const args = process.argv.slice(2);
  if (args.some((arg) => arg !== '--without-declared-order')) throw new Error('Unknown adapter argument');
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  const input = parseStrictJson(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)));
  if (!object(input) || !closed(input, ['lane', 'case_id', 'fixture', 'policy']) ||
      input.lane !== 'aeonic-operations' || !scalar(input.case_id) || input.case_id.length === 0 ||
      !object(input.fixture) || !object(input.policy) || !closed(input.policy, ['resourceLimits'])) {
    throw new Error('Malformed or unknown CTS input envelope');
  }
  if (Object.hasOwn(input.policy, 'resourceLimits') && !object(input.policy.resourceLimits)) {
    throw new Error('Harness resourceLimits must be an object when supplied');
  }
  const fixture = input.fixture;
  const structured = Object.hasOwn(fixture, 'request');
  if (!closed(fixture, ['request', 'requestText']) || structured === Object.hasOwn(fixture, 'requestText')) {
    throw new Error('Fixture requires exactly one request form');
  }
  if (!structured && !scalar(fixture.requestText)) throw new Error('requestText must be Unicode scalar text');
  const evaluate = structured ? evaluateComparisonStructuredJson : evaluateComparisonText;
  const result = evaluate(structured ? fixture.request : fixture.requestText, {
    resourceLimits: input.policy.resourceLimits,
    declaredOrder: !args.includes('--without-declared-order'),
  });
  const ok = result.outcome === 'value';
  const errors = ok ? [] : [{ code: result.reason, path: null, span: null, phase: null }];
  process.stdout.write(`${JSON.stringify({ ok, errors, warnings: [], result })}\n`);
} catch (error) {
  process.stderr.write(`CTS harness failure: ${error.message}\n`);
  process.exitCode = 1;
}
