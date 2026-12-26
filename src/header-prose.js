// Typed requests only. Keep the pinned v1 operation engines and their
// qualification artifacts intact. Only the evaluation view uses domain names.
import { evaluateComparison as compare } from './index.js';
import { evaluateString as string, LIMITS } from './string.js';
import { establishedProse } from './prose.js';

function textView(operand) {
  if (operand?.category !== 'prose') return operand;
  // The engine diagnoses malformed values in operand order, before index
  // compatibility. Never repair, trim, or replace a caller's established text.
  return { ...operand, category: 'string', value: establishedProse(operand.value) ? operand.value : null };
}

export function evaluateComparison(request, options) {
  const initial = compare(request, options);
  if (initial.context?.stage !== 4 || initial.reason !== 'invalid_operand') return initial;
  const { left, right } = request.input;
  if (left?.category !== 'prose' && right?.category !== 'prose') return initial;
  return compare({ ...request, input: { ...request.input, left: textView(left), right: textView(right) } }, options);
}

export function evaluateString(request, options) {
  const initial = string(request, options);
  if (initial.stage !== 'operand' || initial.reason !== 'incompatible_operand') return initial;
  const operands = request.input.operands.map(textView);
  const count = operands.reduce((n, x, i) => n + Number(x !== request.input.operands[i]), 0);
  if (!count) return initial;
  // Admission ran on the actual descriptors. The internal spelling "string"
  // adds one ASCII byte per mapped descriptor in the second pass.
  const resourceLimits = { ...options?.resourceLimits };
  for (const key of ['logicalRequestBytes', 'textBytes']) {
    resourceLimits[key] = Math.min(2147483647, (resourceLimits[key] ?? LIMITS[key]) + count);
  }
  return string({ ...request, input: { operands } }, { ...options, resourceLimits });
}
