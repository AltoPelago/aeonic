# Civil date-time operations (snapshot 0.1)

The unpublished `@altopelago/aeonic/temporal-civil-datetime` subpath implements the
frozen civil date-time snapshot 0.1 contract. Its independently complete
Relations and Arithmetic claims are recorded separately from the civil-date API. The JavaScript and Python
implementations use exact civil coordinates and standard-library dependencies.

```js
import { evaluateCivilDateTime } from '@altopelago/aeonic/temporal-civil-datetime';
const context = { profile: 'aeonic.operations.temporal.civil-datetime.v1' };
const result = evaluateCivilDateTime({ operation: 'shiftClock', input: {
  context,
  value: { temporal: { category: 'civilDateTime', value: '2024-03-01T23:59:59.9' } },
  amount: { number: { category: 'finiteNumber', value: '0.2' } },
} });
// result.value.temporal.pieces[0].at === '2024-03-02T00:00:00.1'
```

The explicit profile is required in `input.context` or `input.policy`. Public
JavaScript entry points are `evaluateCivilDateTime` (also named
`evaluateCivilDateTimeStructuredJson`) and `evaluateCivilDateTimeText`. Trusted
options accept `resourceLimits` and `capabilities: ['relations', 'arithmetic']`.
Python's corresponding functions in `implementations/python/temporal_civil_datetime.py`
are `evaluate_civil_datetime`, `evaluate_civil_datetime_structured_json` and
`evaluate_civil_datetime_text`, with `resource_limits` and `capabilities` arguments.
Exported default limits are immutable in both languages. Malformed trusted
settings, including null limits, throw harness errors. Operation diagnostics
produce no value.

`equal`, `compare` and `relate` form the complete relations capability; `shift`,
`shiftClock`, `step` and `materialize` form the complete arithmetic capability.
Either may be independently restricted in trusted options or with the adapters'
`--capability-set relations|arithmetic` flag. Unsupported operations stay closed.

Authored `civilDateTime` operands preserve reduced calendar dates and hour/minute
clock extents; explicit seconds represent points, including exact fractional
seconds. Years are 0001–9999 and seconds 00–59. Qualified forms with `Z`, offsets
or temporal contexts are rejected by this profile. Clock shifts use ordinary
24-hour civil coordinates and do not assert elapsed time on a timezone timeline.
No timezone, WTC, leap-second or external authority resolver is included.

Derived `civilDateTimeSet` descriptors contain nonempty canonical `pieces`:

```json
[
  {"kind":"point","at":"2024-03-01T09:30:00.1"},
  {"kind":"interval","start":"2024-03-02T09:30:00","end":"2024-03-02T09:31:00","includeStart":true,"includeEnd":false}
]
```

Pieces are sorted and merged only when their exact union is connected; missing
boundary points and other gaps remain missing. Noncanonical incoming descriptors
are rejected. Coordinates include complete dates and seconds, trim trailing
fractional zeroes and omit zero fractions. `{ "boundary": "endOfDomain" }` is
allowed only as an excluded interval end at the start of year 10000.

A derived bundle also requires `originDateGranularity` (year/month/day/undeclared),
`originClockForm` (hour/minute/second/undeclared), and
`history: { clamping, approximation }`. History fields are `none-declared` or,
respectively, `clamping-declared` and `approximation-declared`. Authored bundles
may omit them; origins then infer from their spelling and histories default to
none declared. Origins are descriptive history, not constraints or uncertainty.
Both histories are sticky, including through zero or reversing shifts. Relations
report each operand's history and origin separately.

Calendar `shift` takes `policy.unit` (day/month/year/eom/eoy) and a canonical signed
whole-number `policy.count`. It maps each possible date while preserving the
clock, moving directly and clamping once. `shiftClock` accepts a finite Number
or normalized exact decimal amount bundle; declared approximation on the amount
propagates. Finite amount text uses the existing Number grammar: `01` and
`-01.2` are invalid, while `.1`, signed zero and exponent spellings remain
valid. Temporal text allowances count Unicode scalar values, matching the other
character allowances. Non-terminating rational amounts require explicit quantization in the
numerical capability first.

`step` and `materialize` require explicit `policy.dateGranularity` and
`policy.clockForm`; stepping also requires `policy.count`. Both require coverage
of exactly one complete selected form. For example, shifting `2024-02T09:30` by a
month produces March 1–29's daily minute windows, while stepping produces all of
March's daily windows. The partial result cannot materialize as a complete March
literal. Reuse the actual returned bundle to preserve this distinction.

The exported defaults bound request bytes/depth, temporal and numerical text,
fraction precision, coefficients/exponents, work, intermediate pieces, final
pieces, materialized text and successful envelope bytes. Limits are per operation;
applications manage whole-chain budgets. Clock-domain checks use compact amounts
before scale expansion. Calendar shifts charge source-day fragments except for
day/zero shifts. Stepping and materialization guard complete-form matching before
eligibility and target expansion. Result-byte checks precede coordinate rendering.
Exceeding a limit never rounds, clips, fills gaps or returns partial success.
Native JSON ingress bounds logical serialized traversal, including shared graphs;
arbitrary getters/proxies, eager object-key inventory and surrounding transport or
process memory remain host concerns. Text ingress preserves duplicate keys for
rejection; structured adapters preserve raw numerical token spelling, including
`-0`, for byte accounting.

`npm run cts:datetime` and `npm run cts:datetime:python` select immutable snapshot
0.1 by default. `cts:datetime:next` and `cts:datetime:python:next` explicitly select
mutable 0.2, which cannot establish the frozen claim. Set `AEONIC_CTS_ROOT` and
`AEONIC_DATETIME_SPECS_ROOT` (or explicit `--cts-root`/`--specs-root`) to matching
checkouts outside the primary workspace layout.

Required CI pins specification `75b8dbd33ead7f5f9a90714981d80529a72ec339` and CTS
`7b1e229a08d86ab6fcc91e1724a4252339849e70`, tests both full and independently
restricted providers, and runs native capacity probes on Node 20/Python 3.9 and
Node 24/Python 3.14. The advisory mutable job uses the same compatible input pair;
update the pair together after checking fingerprints. Advisory success cannot
replace a frozen failure.

The [frozen claim](../conformance/datetime-claims.json) retains exact source,
schema, manifest, runner, helper and implementation fingerprints plus actual
semantic executions and separate default-capacity evidence. Historical
[working evidence](../conformance/datetime-working.json) retains the original
mutable 0.1 artifacts and reports; its implementation hashes describe that
historical revision, not current wrapper/package files. Selected dimensions do
not guarantee their Cartesian product or process/heap/whole-chain resources.
This adoption changes no engine, profile default, value or diagnostic behavior
and publishes no package. Timezone/WTC and SANSA integration remain separate.
