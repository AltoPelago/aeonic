import { readFileSync } from 'node:fs';
import { evaluateString } from '../src/header-prose.js';
import { evaluateList } from '../src/list.js';
import { evaluateComparison } from '../src/header-prose.js';

const { protocol, case_id, capability, lane, fixture } = JSON.parse(readFileSync(0, 'utf8'));
if (protocol !== 'cts.protocol.v2') throw new Error('Expected cts.protocol.v2');
const evaluate = { 'aeonic-comparison': evaluateComparison, 'aeonic-list': evaluateList, 'aeonic-string': evaluateString }[lane];
const { request, policy } = fixture;
const outcome = evaluate(request, { ...(lane === 'aeonic-list' && {target:'header-prose'}), ...policy });
const operands = lane === 'aeonic-comparison' ? request.input : request.input.operands;
console.log(JSON.stringify({ protocol, case_id, capability, ok: true, result: { outcome, operands }, errors: [], warnings: [] }));
