// Typed requests only. Keep the pinned v1 operation engines and their
// qualification artifacts intact. Only the evaluation view uses domain names.
import { evaluateComparison as compare } from './index.js';
import { evaluateString as string, LIMITS } from './string.js';
import { establishedProse } from './prose.js';

function textView(operand) {
  if (operand?.category !== 'prose') return operand;
  // Invalid categories fail in the operand phase. Keep the admitted shape
  // intact even if the original descriptor lacks a value altogether.
  return { ...operand, category: establishedProse(operand.value) ? 'string' : '' };
}

export function evaluateComparison(request, options) {
  let result = compare(request, options);
  let view = request;
  for (const side of ['left', 'right']) {
    if (result.reason !== 'invalid_operand' || result.context?.stage !== 4 ||
        result.context.path !== '/input/' + side + '/category') continue;
    const operand = view.input[side];
    if (operand?.category !== 'prose') return result;
    const mapped = { ...operand, category: 'string' };
    // Let the engine check descriptor shape and scalar budgets on this
    // operand before inspecting layout or touching a later prose operand.
    const input = { ...view.input, [side]: mapped };
    const probe = side === 'left' ? { ...input, right: { category: 'boolean', value: false } } : input;
    result = compare({ ...view, input: probe }, options);
    if (result.context?.stage <= 4) return result;
    if (!establishedProse(mapped.value)) {
      return compare({ ...view, input: { ...input, [side]: { ...mapped, value: null } } }, options);
    }
    view = { ...view, input };
    if (side === 'left') result = compare(view, options);
  }
  return result;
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
