# Single-day civil anchoring

Use `@altopelago/aeonic/temporal-civil-anchor` in JavaScript or
`implementations/python/temporal_civil_anchor.py` in Python. Both implement the
complete snapshot 0.1 `Aeonic.Operations.Temporal.CivilAnchor` capability under explicit
`aeonic.operations.temporal.civil-anchor.v1` selection.

```js
import { evaluateCivilAnchor } from '@altopelago/aeonic/temporal-civil-anchor';

const result = evaluateCivilAnchor({
  operation: 'anchor',
  input: {
    anchor: { temporal: { category: 'civilDate', value: '2024-02-28' } },
    clock: {
      temporal: { category: 'civilClockSet', pieces: [
        { kind: 'point', at: { day: '1', time: '01:30:00' } },
      ] },
      originClockForm: 'second', history: 'none-declared',
    },
    context: { profile: 'aeonic.operations.temporal.civil-anchor.v1' },
  },
});
// result.value.temporal.pieces[0].at === '2024-02-29T01:30:00'
```

The JavaScript entry points are `evaluateCivilAnchor` (native JSON),
`evaluateCivilAnchorStructuredJson` (also retaining CTS numeric-token wrappers),
and `evaluateCivilAnchorText` (verbatim logical JSON text). Trusted options accept
`resourceLimits` and the single complete `capabilities: ['anchoring']` group.
Python provides `evaluate_civil_anchor`, `evaluate_civil_anchor_structured_json`
and `evaluate_civil_anchor_text`, with `resource_limits` and `capabilities`
arguments. Published constants expose the profile and immutable default limit map.
A reusable logical context can supply the profile throughout an anchoring chain;
it never selects a profile for a different operation automatically.

Anchors may be authored full dates or canonical derived date sets covering
exactly one day. Clocks may be authored hour/minute/second forms or canonical
exact point/interval sets, including signed relative-day carry and exact finite
fractions. This is a direct order-preserving translation: it preserves endpoint
flags, missing boundaries and disconnected pieces. A hundred-day continuous
interval remains one interval. Years are 0001–9999; only an excluded end exactly
at the upper boundary can use `{boundary:'endOfDomain'}`.

Success returns an existing complete `civilDateTimeSet` value bundle. Date origin
and clamping history come from the anchor; clock origin and approximation history
come from the clock. Pass only `result.value` to a date-time API, with that API's
explicit profile/context. The anchoring response metadata retains its own profile.
Neither metadata nor the numerical spelling invents a measurement interval.

The playground has a Date anchoring lane, independent date/clock inputs, authored
and derived examples, both-runtime comparison, live descriptions and explicit
cross-lane buttons. A clock result can become an anchoring clock; a date result
can become the anchor. An anchored bundle can continue in the date-time lane.
Metadata stays attached and derived inputs default their origins to Undeclared.
No API is called automatically merely by editing inputs.

## Admission and evidence

All eleven dimensions have independent trusted settings. Required work is date
range count plus clock piece count; intermediate and output counts are clock
piece count. Work/candidate budgets precede single-day eligibility; complete
result-domain checks precede output-size failures. Reaching any guard produces
a diagnostic with no value. Unknown configuration fields, malformed operands and
noncanonical sets are not repaired. Trusted malformed limits are harness errors.

Relative-day text is compared against bounded legal ordinal offsets before
calendar conversion. Fraction text is retained without a common grid, powers of
ten or rounding. Output strings have exact size plans and are rendered only after
the successful-envelope byte guard. Native JSON graph traversal is bounded by
logical bytes/depth; cycles are rejected. Existing eager native key enumeration,
getters/proxies/subclasses, STDIO framing, browser preparation, heap/disk and
whole-chain limits remain host/application concerns. No combined capacity floor
or arbitrary host-object guarantee follows from the selected defaults.

Run the complete frozen target with `npm run cts:anchor` or
`npm run cts:anchor:python`. The corresponding `:next` commands explicitly select
mutable next 0.2 as advisory. The wrapper also accepts `--next`, `--cts-root` and
`--specs-root`, with `AEONIC_CTS_ROOT` and `AEONIC_ANCHOR_SPECS_ROOT` environment
overrides. All 234 semantic cases are mandatory; there are no case opt-outs.

The [snapshot claim](../conformance/anchor-claims.json) retains genuine JavaScript,
Python 3.9 and Python 3.14 runs, owning artifact fingerprints and current provider
hashes. Only complete passing execution of the recognized immutable target can
establish this stable claim. Artifact-only checks, fixture replay, failures and
mutable next cannot. The [working record](../conformance/anchor-working.json)
remains historical evidence with its original mutable target and source hashes.
The package is unpublished; SANSA adoption and independent review of this consumer
change remain separate. Timezone/WTC/leap/UTC and elapsed-time authority remain
separate contracts. Native capacity qualification has the narrower scope below.

## Default admission qualification

`scripts/calibrate-temporal-civil-anchor-capacity.py --sut 'command arguments'`
executes 26 threshold probes against the explicitly supplied provider. Each of
the eleven dimensions has an at-default and over-default observation; the
dimension under test is omitted from trusted overrides. Companion limits isolate
work, intermediate/output pieces, long temporal text and successful-envelope
bytes. Structured and verbatim byte admission and raw fractional trailing-zero
width have separate controls. The full observed result or exact diagnostic
reason/stage/path must match; optional human-readable messages may differ.

At the default date-range count, a valid 128-range set is admitted and reaches
single-day ineligibility. At the default relative-day width, a canonical
256-digit day is admitted and reaches the result-domain diagnostic. Those are
later semantic diagnostics with no value. Admitted controls also include exact
values at work 16384 and a successful envelope of exactly 131072 bytes.
The next envelope, 131073 bytes, fails closed at the result-byte guard.

The [qualification record](../conformance/anchor-default-capacities.json) retains
all companion settings, actual provider reports and the exact calibrator/runtime
fingerprints. The controller compares its source fingerprint before and after
execution and fails qualification on a mismatch. Passing records qualify
individual admission thresholds. They establish no Cartesian product,
arbitrary native-object, framing, heap/disk, browser or
whole-chain guarantee. Controller subprocess timeout/output-read limits do not
constitute a provider disk quota. Capacity probes do not establish immutable CTS
conformance, and no operation semantics or native defaults change in this step.
