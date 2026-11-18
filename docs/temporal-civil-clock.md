# Standalone civil clock operations

The source API implements the explicitly selected profile
`aeonic.operations.temporal.civil-clock.v1`. JavaScript and Python support
independently complete Relations (`equal`, `compare`, `relate`) and Arithmetic
(`shiftClock`, `step`, `materialize`). The default CTS target is immutable
snapshot 0.1; mutable next 0.2 is an explicit advisory selection. The package
remains unpublished.

```js
import { evaluateCivilClock, TEMPORAL_CIVIL_CLOCK_PROFILE as profile }
  from '@altopelago/aeonic/temporal-civil-clock';

const context = { profile };
const moved = evaluateCivilClock({ operation: 'shiftClock', input: {
  context,
  value: { temporal: { category: 'civilClock', value: '23:30:00' } },
  amount: { number: { category: 'finiteNumber', value: '7200' } },
} });
// moved.value.temporal.pieces[0].at:
// { day: '1', time: '01:30:00' }

const output = evaluateCivilClock({ operation: 'materialize', input: {
  context, value: moved.value, policy: { clockForm: 'second' },
} });
// Diagnostic: unrepresentable_result, stage 7; no output value.
// The caller still has moved.value and can reverse/continue the shift.
```

Reuse the full `value` bundle, rather than the entire response or a clock-face
string. Both relative-day displacement and approximation history survive chains.
Authored `HH:`, `HH:MM` and `HH:MM:SS[.digits]` start on reference day `0`.
Hour/minute forms cover complete half-open intervals; second forms are exact
points, with resource-bounded finite fractions. Authored spelling is retained at
the input boundary. Canonical output trims trailing fractional zeroes.

Derived `civilClockSet` bundles require `pieces`, `originClockForm` and `history`.
Coordinates are closed `{day, time}` objects, both text: canonical signed integer
days and complete canonical clocks. Sets are nonempty, sorted and canonical;
overlapping or mergeable neighbors are rejected. Open boundaries and gaps stay
open. No missing boundary point is invented. A continuous interval can span many
days without enumeration. Origin is descriptive, independent of current coverage.
History is a sticky `none-declared` / `approximation-declared` string, including
on a marked zero amount. No clamping field or uncertainty interval is introduced.

`shiftClock` accepts finite Number or normalized exact-decimal value/history
bundles and moves by exact civil-coordinate seconds. Negative coordinates use
mathematical floor: `-0.5` seconds is day `-1` at `23:59:59.5`. No modulo wrapping,
date anchoring, elapsed-time or timezone/WTC interpretation is performed.

`step` requires explicit `clockForm` (`hour`, `minute`, `second`) and canonical
signed integer-text `count`. The entire input must match one complete selected
form. Moving a second-form point retains its fraction. `materialize` requires an
explicit `clockForm`, exact coverage and a starting day of zero. The last hour
on day zero can end at excluded day-one midnight; a day-one member cannot be
silently projected away. Ineligible operations return diagnostics without values.

All relations return symbols. Equality includes relative day. Chronology compares
the entire sets, returning `before`, `after`, `equal` or `indeterminate` on this
relative axis. `relate` additionally distinguishes strict containment, overlap
and disjointness. These labels make no claim about ordering real dated events.

## Entry points and trusted options

- JavaScript: `evaluateCivilClock`, `evaluateCivilClockStructuredJson` and
  `evaluateCivilClockText`. Native JSON values versus raw JSON text have separate
  admission paths. An optional second argument contains only `resourceLimits`
  and/or `capabilities` (`['relations']`, `['arithmetic']`, or both).
- Python 3.9+: import `evaluate_civil_clock`,
  `evaluate_civil_clock_structured_json`, `evaluate_civil_clock_text`,
  `TEMPORAL_CIVIL_CLOCK_PROFILE`, `TEMPORAL_CIVIL_CLOCK_LIMITS` from
  `implementations/python/temporal_civil_clock.py`. Optional arguments are
  `resource_limits` and `capabilities` (default both).

Trusted malformed options raise host/harness errors; malformed logical requests
produce staged operation diagnostics. Null, Booleans, unknown fields and unsafe
resource settings are rejected. Operation policy/context explicitly selects the
profile; trusted capability availability cannot be enabled by logical input.
The STDIO adapter uses `aeonic-temporal-civil-clock` with the shared CTS framing.
Raw numeric tokens including `-0` survive opaque structured request transport.

The exported 16-dimension defaults match the frozen contract's calibration map.
`conformance/clock-claims.json` pins current implementations, owning frozen
contracts, CTS and reports. Historical `clock-working.json` and its reports retain
their original mutable target and earlier wrapper/package fingerprints. Each
runtime has 34 native-capacity probes isolating all dimensions with
recorded companion limits. These establish neither Cartesian-product admission
nor OS heap, processes, transport framing, eager key inventory, arbitrary native
accessors/proxies/subclasses or whole-chain capacity. Shared JSON graphs stop
through bounded byte/depth admission; cycles fail closed.

Nonzero shifts and steps use the mandatory compact workspace estimate before
converting counts or expanding powers. Source and target matching budgets follow
the prescribed order. Final coordinate capacity includes excluded endpoints.
Limits produce diagnostics, never automatic rounding, clipping or partial values.

## Local verification and playground

```sh
npm run cts:clock
npm run cts:clock:python
npm run cts:clock:next
npm run cts:clock:python:next
npm run playground
```

CTS requires its declared Python JSON Schema dependencies and matching specs/CTS
checkouts; `--cts-root`, `--specs-root`, `AEONIC_CTS_ROOT` and
`AEONIC_CLOCK_SPECS_ROOT` select those roots. The wrapper defaults to
`.snapshot-0.1.json`; `--next` explicitly selects mutable `.next.json`. A successful
mutable run cannot establish a stable claim. `--capability-set` selects a complete
group; to test availability restrictions also pass the matching flag in `--sut`.

In **Civil clocks**, select JavaScript, Python or Compare both. Examples cover
midnight carry/borrow, cross-midnight minutes, complete-form stepping, exact
materialization and symbolic relations. The composer defaults derived origin to
Undeclared and offers inference only for authored clocks. Descriptions follow
edited inputs. Reuse preserves days, origin and approximation history; symbols
and diagnostics cannot feed the temporal chain. Request JSON mode sends raw text.
