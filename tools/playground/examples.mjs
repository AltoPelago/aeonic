const n = value => ({ category: 'finiteNumber', value });
const b = (value, history = 'none-declared') => ({ number: n(value), history });
const exact = (coefficient, exponent = '0', denominator, history = 'none-declared') => ({ number: {
  category: denominator ? 'exactRational' : 'exactNumber', coefficient, exponent, ...(denominator ? { denominator } : {}),
}, history });
const profiles = { comparison: 'aeonic.operations.comparison.baseline.v1', finite: 'aeonic.operations.arithmetic.exact.v1', rational: 'aeonic.operations.arithmetic.rational.v1' };
const request = (lane, operation, left, right, policy) => ({ operation, input: {
  ...(['quantize', 'materialize'].includes(operation) ? { value: left } : { left, right }),
  context: { profile: profiles[lane] }, ...(policy ? { policy } : {}),
} });
const grid = (coefficient = '1', exponent = '-2', rounding = 'half-even') => ({ increment: { category: 'exactNumber', coefficient, exponent }, rounding });
export const EXAMPLES = [
  { id: 'numeric-equality', lane: 'comparison', title: 'Equal value, different spelling', description: '1.0 and 1e0 remain distinct representations and compare numerically equal.', request: request('comparison', 'equal', n('1.0'), n('1e0')) },
  { id: 'large-comparison', lane: 'comparison', title: 'Beyond binary precision', description: 'Compare adjacent integers beyond the safe host-number range. Operands remain exact text.', request: request('comparison', 'compare', n('9007199254740992'), n('9007199254740993')) },
  { id: 'mixed-domains', lane: 'comparison', title: 'Number versus string', description: 'Different domains produce incompatible_comparison with no value.', request: request('comparison', 'compare', n('1'), { category: 'string', value: '1' }) },
  { id: 'boolean-order', lane: 'comparison', title: 'False before true', description: 'Boolean ordering returns a symbolic outcome.', request: request('comparison', 'compare', { category: 'boolean', value: false }, { category: 'boolean', value: true }) },
  { id: 'symbol-order', lane: 'comparison', title: 'Declared symbol order', description: 'Give low, medium and high an explicit order, independent of string ordering.', request: request('comparison', 'compare', { category: 'symbol', value: 'low' }, { category: 'symbol', value: 'high' }, { symbols: { mode: 'declared-order', declaration: { order: ['low', 'medium', 'high'].map(value => ({ category: 'symbol', value })) } } }) },
  { id: 'exact-sum', lane: 'finite', title: '0.1 + 0.2', description: 'Calculate exactly. Reuse the returned bundle to multiply by 10, then materialize the result.', request: request('finite', 'add', b('0.1'), b('0.2')) },
  { id: 'combined-sum', lane: 'finite', title: 'One-call decimal sum', description: 'One convenience call calculates 0.1 + 0.2 and materializes 0.3. Both stages retain their metadata.', request: request('finite', 'add', b('0.1'), b('0.2')), output: { family: 'decimal' } },
  { id: 'large-product', lane: 'finite', title: 'Large integer product', description: 'Multiply exact numerical text without host floating-point conversion.', request: request('finite', 'multiply', b('9007199254740993'), b('3')) },
  { id: 'integer-rejection', lane: 'finite', title: 'Exact output only', description: '0.6 cannot materialize as an integer. No implicit rounding is performed.', request: request('finite', 'materialize', exact('6', '-1'), undefined, { family: 'integer' }) },
  { id: 'negative-zero', lane: 'finite', title: 'Explicit negative zero', description: 'Calculated zero is unsigned. Choose its output sign explicitly at materialization.', request: request('finite', 'materialize', exact('0'), undefined, { family: 'decimal', zeroSign: 'negative' }) },
  { id: 'workspace-guard', lane: 'finite', title: 'Workspace diagnostic', description: 'A compact input can require too much alignment workspace. The operation returns a diagnostic.', request: request('finite', 'add', b('1e1000000'), b('1')) },
  { id: 'one-third', lane: 'rational', title: 'One third, exactly', description: 'Keep 1/3 as a derived rational. Reuse it to multiply by 3 or quantize it before Number output.', request: request('rational', 'divide', b('1'), b('3')) },
  { id: 'combined-third', lane: 'rational', title: 'One-call rounded third', description: 'Explicitly calculate, quantize to 0.01 using half-even, then materialize 0.33. Approximation history is retained.', request: request('rational', 'divide', b('1'), b('3')), output: { family: 'decimal', quantize: grid() } },
  { id: 'cancel-third', lane: 'rational', title: 'Cancel a rational', description: 'An exact third times 3 collapses to the finite pair 1, 0.', request: request('rational', 'multiply', exact('1', '0', '3'), b('3')) },
  { id: 'round-third', lane: 'rational', title: 'Round a third', description: 'Quantize to 0.01. The changed value gains approximation history.', request: request('rational', 'quantize', exact('1', '0', '3'), undefined, grid()) },
  { id: 'bankers-rounding', lane: 'rational', title: 'Half-even ties', description: 'Round -1.25 to increments of 0.1. Try the other six modes and compare the result.', request: request('rational', 'quantize', b('-1.25'), undefined, grid('1', '-1')) },
  { id: 'five-cent-grid', lane: 'rational', title: 'A 0.05 increment', description: 'Half-even uses the parity of the grid multiplier: 0.125 rounds to 0.1.', request: request('rational', 'quantize', b('0.125'), undefined, grid('5', '-2')) },
  { id: 'history', lane: 'rational', title: 'Keep approximation history', description: '0.33 × 3 is exact for these operands, while declared earlier approximation remains attached.', request: request('rational', 'multiply', b('0.33', 'approximation-declared'), b('3')) },
  { id: 'division-zero', lane: 'rational', title: 'Division by zero', description: 'This profile returns division_by_zero and no value.', request: request('rational', 'divide', b('1'), b('0')) },
  { id: 'compact-grid', lane: 'rational', title: 'A million-place exponent', description: 'An on-grid value stays compact. Integer materialization would exceed its separate output allowance.', request: request('rational', 'quantize', b('1e1000000'), undefined, grid('1', '0')) },
  { id: 'rational-output', lane: 'rational', title: 'A rational is not a Number literal', description: 'Materializing a third fails exactly. Quantize first if the application wants a finite approximation.', request: request('rational', 'materialize', exact('1', '0', '3'), undefined, { family: 'decimal' }) },
];
