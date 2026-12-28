/** Single cts.protocol.v2 exchange for Aeonic header/prose targets. */
import { readFileSync } from 'node:fs';
import { deepStrictEqual } from 'node:assert';
import { evaluateString, evaluateComparison } from '../src/header-prose.js';
import { evaluateComparisonStructuredJson, evaluateComparisonText } from '../src/index.js';
import { evaluateList, createListContext } from '../src/list.js';
import { createStringContext } from '../src/string.js';

// The historical structured JSON ingress and the raw-text ingress have
// different depth, byte, decoding and diagnostic boundaries.
function contract(lane, fixture) {
  const { request, requestText, structuredJson, context, policy = {}, declaredOrder = true } = fixture;
  if (lane === 'aeonic-comparison') {
    const options = { ...policy, declaredOrder };
    const outcome = requestText !== undefined
      ? evaluateComparisonText(requestText, options)
      : evaluateComparisonStructuredJson(structuredJson === undefined ? request : JSON.parse(structuredJson), options);
    // A diagnostic's optional human message has no normative spelling.
    const { message, ...normative } = outcome;
    return normative;
  }
  const engine = lane === 'aeonic-list'
    ? createListContext({ ...context, target: 'header-prose' })
    : createStringContext(context);
  return requestText === undefined ? engine.evaluate(request, policy) : engine.evaluateText(requestText, policy);
}

function bounded(n, max) {
  if (!Number.isSafeInteger(n) || n < 0 || n > max) throw new Error('Invalid snapshot repetition');
  return n;
}

function capacity(fixture) {
  const { request, runs, registry, padding } = fixture;
  if (padding !== undefined) {
    return { ...fixture, requestText: fixture.requestText + ' '.repeat(bounded(padding, 4194305)) };
  }
  for (const side of ['left', 'right']) {
    const parts = runs?.[side];
    if (parts === undefined) continue;
    bounded(parts.length, 4);
    request.input[side].value = parts.map(([ch, n]) => {
      if (typeof ch !== 'string' || ch.length > 2 || [...ch].length !== 1) {
        throw new Error('Invalid scalar run');
      }
      return ch.repeat(bounded(n, 65537));
    }).join('');
  }
  if (registry) {
    bounded(registry.order.length, 1024);
    bounded(JSON.stringify(registry.order).length, 65536);
    request.input.context.declarations = Array.from({ length: bounded(registry.count, 65) }, (_, i) =>
      ({ id: 'domain.' + i, version: '1', order: structuredClone(registry.order) }));
  }
  return fixture;
}

function orderTable({ values, policy }) {
  const results = [];
  bounded(values.length, 8);
  for (const left of values) {
    for (const right of values) {
      for (const operation of ['compare', 'equal']) {
        const request = { operation, input: { left, right, policy } };
        results.push(contract('aeonic-comparison', { request }));
      }
    }
  }
  return results;
}

function listLaws({ steps }) {
  const results = [];
  bounded(steps.length, 10);
  for (const { operation, operands } of steps) {
    const args = operands.map(item => {
      if (!Object.hasOwn(item, 'step')) return item;
      const previous = results[bounded(item.step, results.length - 1)];
      if (previous.outcome !== 'value') throw new Error('A required prior operation failed');
      return structuredClone(previous.value);
    });
    const request = { binding: 'aeonic.operations.list.v1', operation, input: { operands: args } };
    results.push(contract('aeonic-list', { request }));
  }
  return results;
}

function run(lane, operation, fixture) {
  const evaluate = { 'aeonic-comparison': evaluateComparison, 'aeonic-list': evaluateList, 'aeonic-string': evaluateString }[lane];
  if (!evaluate) throw new Error('Unknown Aeonic lane');
  if (operation === 'order-table' && lane === 'aeonic-comparison') return orderTable(fixture);
  if (operation === 'capacity' && lane === 'aeonic-comparison') return contract(lane, capacity(fixture));
  if (operation === 'list-laws' && lane === 'aeonic-list') return listLaws(fixture);
  if (operation === 'contract') return contract(lane, fixture);
  if (operation !== 'evaluate') throw new Error('Unknown Aeonic operation');
  const { request, policy } = fixture;
  const outcome = evaluate(request, { ...(lane === 'aeonic-list' && { target: 'header-prose' }), ...policy });
  const operands = lane === 'aeonic-comparison' ? request.input : request.input.operands;
  return { outcome, operands };
}

const { protocol, case_id, capability, lane, operation, fixture } = JSON.parse(readFileSync(0, 'utf8'));
if (protocol !== 'cts.protocol.v2') throw new Error('Expected cts.protocol.v2');
const original = structuredClone(fixture);
const result = run(lane, operation, operation === 'capacity' ? structuredClone(fixture) : fixture);
deepStrictEqual(fixture, original);
console.log(JSON.stringify({ protocol, case_id, capability, ok: true, result, errors: [], warnings: [] }));
