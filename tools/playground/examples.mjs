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

const civil = value => ({ temporal: { category: 'civilDate', value } });
const dates = ranges => ({ temporal: { category: 'civilDateSet', ranges: ranges.map(([start, end]) => ({ start, end })) }, originGranularity: 'month', history: 'none-declared' });
const temporalRequest = (operation, left, right, policy) => ({ operation, input: {
  ...(['shift', 'step', 'materialize'].includes(operation) ? { value: left } : { left, right }),
  context: { profile: 'aeonic.operations.temporal.civil-date.v1' }, ...(policy ? { policy } : {}),
} });
EXAMPLES.push(
  { id: 'date-month-shift', lane: 'temporal', title: 'Shift February’s dates', description: 'February 2024 shifted by one calendar month covers March 1–29. Reuse this precise bundle to shift again or compare it.', request: temporalRequest('shift', civil('2024-02'), undefined, { unit: 'month', count: '1' }) },
  { id: 'date-month-step', lane: 'temporal', title: 'Step the month period', description: 'Stepping the complete February period gives all of March. This intentionally differs from a date-wise shift.', request: temporalRequest('step', civil('2024-02'), undefined, { granularity: 'month', count: '1' }) },
  { id: 'date-month-day', lane: 'temporal', title: 'Same day next month', description: 'February 28 plus one calendar month is March 28.', request: temporalRequest('shift', civil('2024-02-28'), undefined, { unit: 'month', count: '1' }) },
  { id: 'date-eom', lane: 'temporal', title: 'Distance from month-end', description: 'February 27, 2023 is one day before month-end. One EOM shift gives March 30.', request: temporalRequest('shift', civil('2023-02-27'), undefined, { unit: 'eom', count: '1' }) },
  { id: 'date-eoy', lane: 'temporal', title: 'Distance from year-end', description: 'One EOY shift maps February 28, 2023 to February 29, 2024. An ordinary year shift would give February 28.', request: temporalRequest('shift', civil('2023-02-28'), undefined, { unit: 'eoy', count: '1' }) },
  { id: 'date-clamping', lane: 'temporal', title: 'Clamp and retain history', description: 'January 31 shifts to February 28. Shift the result again: current clamping changes, while the earlier marker remains.', request: temporalRequest('shift', civil('2023-01-31'), undefined, { unit: 'month', count: '1' }) },
  { id: 'date-direct', lane: 'temporal', title: 'Two months, one clamp', description: 'A direct two-month shift gives March 31. Two separate one-month shifts give March 28.', request: temporalRequest('shift', civil('2023-01-31'), undefined, { unit: 'month', count: '2' }) },
  { id: 'date-materialize', lane: 'temporal', title: 'Materialize an exact month', description: 'A complete March range can materialize as 2024-03. Its declared origin and clamping history remain separate.', request: temporalRequest('materialize', dates([['2024-03-01', '2024-03-31']]), undefined, { granularity: 'month' }) },
  { id: 'date-partial-output', lane: 'temporal', title: 'A containing label loses dates', description: 'March 1–29 cannot materialize as the whole month. The diagnostic produces no value; the exact input bundle remains available.', request: temporalRequest('materialize', dates([['2024-03-01', '2024-03-29']]), undefined, { granularity: 'month' }) },
  { id: 'date-containment', lane: 'temporal', title: 'A year contains a day', description: '2024- contains January 1, 2024. They are different exact sets and do not compare equal.', request: temporalRequest('relate', civil('2024-'), civil('2024-01-01')) },
  { id: 'date-indeterminate', lane: 'temporal', title: 'Chronology can be indeterminate', description: 'March and March 15 overlap. Whole-set chronology returns |indeterminate|; relate returns |contains|.', request: temporalRequest('compare', civil('2024-03'), civil('2024-03-15')) },
  { id: 'date-disjoint-gaps', lane: 'temporal', title: 'Disjoint, yet interleaved', description: 'March 1 and 3 are disjoint from March 2. Chronological comparison is still indeterminate.', request: temporalRequest('relate', dates([['2024-03-01', '2024-03-01'], ['2024-03-03', '2024-03-03']]), civil('2024-03-02')) },
);

const dt = value => ({ temporal: { category: 'civilDateTime', value } });
const points = pieces => ({ temporal: { category: 'civilDateTimeSet', pieces }, originDateGranularity: 'undeclared', originClockForm: 'undeclared', history: { clamping: 'none-declared', approximation: 'none-declared' } });
const interval = (start, end, includeStart = true, includeEnd = false) => ({ kind: 'interval', start, end, includeStart, includeEnd });
const datetimeRequest = (operation, value, other, policy) => ({ operation, input: {
  context: { profile: 'aeonic.operations.temporal.civil-datetime.v1' },
  ...(['shift', 'shiftClock', 'step', 'materialize'].includes(operation) ? { value, ...(operation === 'shiftClock' ? { amount: other } : {}) } : { left: value, right: other }),
  ...(policy ? { policy } : {}),
} });
EXAMPLES.push(
  { id: 'datetime-clock-carry', lane: 'datetime', title: 'Exact clock carry', description: 'Add 0.2 civil-coordinate seconds across midnight, preserving exact fractional seconds.', request: datetimeRequest('shiftClock', dt('2024-03-01T23:59:59.9'), b('0.2')) },
  { id: 'datetime-month-shift', lane: 'datetime', title: 'Shift February’s minutes', description: 'February’s daily 09:30 minutes shift to March 1–29. Later calculations retain those exact intervals.', request: datetimeRequest('shift', dt('2024-02T09:30'), undefined, { unit: 'month', count: '1' }) },
  { id: 'datetime-month-step', lane: 'datetime', title: 'Step the complete month form', description: 'Stepping the February form produces the daily 09:30 minutes on every date of March, including March 30–31.', request: datetimeRequest('step', dt('2024-02T09:30'), undefined, { dateGranularity: 'month', clockForm: 'minute', count: '1' }) },
  { id: 'datetime-reordered-clamp', lane: 'datetime', title: 'Clamping preserves clock gaps', description: 'Two source days clamp to February 28. The early and late clock windows remain disconnected after reordering.', request: datetimeRequest('shift', points([interval('2023-01-30T23:00:00', '2023-01-31T01:00:00')]), undefined, { unit: 'month', count: '1' }) },
  { id: 'datetime-open-boundary', lane: 'datetime', title: 'Excluded endpoint', description: 'The 09:30 minute excludes 09:31:00. The two exact sets are disjoint.', request: datetimeRequest('relate', dt('2024-03-01T09:30'), dt('2024-03-01T09:31:00')) },
  { id: 'datetime-reduced-date', lane: 'datetime', title: 'A point on every date', description: 'Reduced dates preserve every compatible date. Authored .1 and .10 cover identical second coordinates.', request: datetimeRequest('equal', dt('2024-T09:30:00.1'), dt('2024-T09:30:00.10')) },
  { id: 'datetime-history', lane: 'datetime', title: 'A previously rounded amount', description: 'A derived finite-decimal amount feeds the clock shift directly. Its approximation marker remains attached to the exact result.', request: datetimeRequest('shiftClock', dt('2023-01-31T09:30:00'), { number: { category: 'exactNumber', coefficient: '2', exponent: '-1' }, history: 'approximation-declared' }) },
  { id: 'datetime-final-minute', lane: 'datetime', title: 'Last minute in the domain', description: 'The excluded end-of-domain marker preserves the complete last minute without admitting year 10000 as a value.', request: datetimeRequest('shiftClock', dt('9999-12-31T23:59'), b('0')) },
  { id: 'datetime-materialize', lane: 'datetime', title: 'Materialize an exact form', description: 'Exact coverage matches the requested month/minute form. Both origin markers and both histories remain in the envelope.', request: datetimeRequest('materialize', dt('2024-03T09:30'), undefined, { dateGranularity: 'month', clockForm: 'minute' }) },
  { id: 'datetime-partial-output', lane: 'datetime', title: 'No widening into a month', description: 'March 1–29 at 09:30 cannot materialize as the complete March form. It produces a diagnostic and no value.', request: datetimeRequest('materialize', points(Array.from({ length: 29 }, (_, i) => interval(`2024-03-${String(i + 1).padStart(2, '0')}T09:30:00`, `2024-03-${String(i + 1).padStart(2, '0')}T09:31:00`))), undefined, { dateGranularity: 'month', clockForm: 'minute' }) },
  { id: 'datetime-fine-fraction', lane: 'datetime', title: 'Beyond nanoseconds', description: 'An exact picosecond shift is admitted within resource limits. No automatic rounding occurs.', request: datetimeRequest('shiftClock', dt('2024-03-01T09:30:00'), b('1e-12')) },
);

const clock = value => ({ temporal: { category: 'civilClock', value } });
const clockSet = (day, time) => ({ temporal: { category: 'civilClockSet', pieces: [{ kind: 'point', at: { day, time } }] }, originClockForm: 'second', history: 'none-declared' });
const clockRequest = (operation, value, other, policy) => ({ operation, input: { context: { profile: 'aeonic.operations.temporal.civil-clock.v1' },
  ...(['equal', 'compare', 'relate'].includes(operation) ? { left: value, right: other } : { value, ...(operation === 'shiftClock' ? { amount: other } : {}) }), ...(policy ? { policy } : {}) } });
EXAMPLES.push(
  { id: 'clock-midnight', lane: 'clock', title: 'Keep the midnight carry', description: '23:30 plus two civil hours gives day +1 at 01:30. Reuse the exact bundle to reverse the shift.', request: clockRequest('shiftClock', clock('23:30:00'), b('7200')) },
  { id: 'clock-borrow', lane: 'clock', title: 'Before reference midnight', description: 'Subtract half a second from midnight: day −1 at 23:59:59.5. Negative coordinates use mathematical floor.', request: clockRequest('shiftClock', clock('00:00:00'), b('-0.5')) },
  { id: 'clock-minute', lane: 'clock', title: 'A minute crossing midnight', description: 'A half-second shift keeps an exact interval crossing into day +1, preserving its excluded end.', request: clockRequest('shiftClock', clock('23:59'), b('0.5')) },
  { id: 'clock-step', lane: 'clock', title: 'Step one complete hour', description: 'Stepping the 23: hour gives the 00: hour on day +1. It is not wrapped to day zero.', request: clockRequest('step', clock('23:'), undefined, { clockForm: 'hour', count: '1' }) },
  { id: 'clock-last-hour', lane: 'clock', title: 'Materialize the last hour', description: 'The last hour begins on day 0 and ends at excluded day +1 midnight. It materializes exactly.', request: clockRequest('materialize', clock('23:'), undefined, { clockForm: 'hour' }) },
  { id: 'clock-output-carry', lane: 'clock', title: 'Materialization keeps day meaning', description: 'A day +1 point cannot become a bare day-zero clock. The result is a diagnostic with no value.', request: clockRequest('materialize', clockSet('1', '01:30:00'), undefined, { clockForm: 'second' }) },
  { id: 'clock-day-equality', lane: 'clock', title: 'Same face, different day', description: '01:30 on day +1 is not equal to authored 01:30 on day 0.', request: clockRequest('equal', clockSet('1', '01:30:00'), clock('01:30:00')) },
  { id: 'clock-containment', lane: 'clock', title: 'Minute contains its first point', description: 'Relate an exact minute to its included starting second. Relations return symbols.', request: clockRequest('relate', clock('09:30'), clock('09:30:00')) },
);
