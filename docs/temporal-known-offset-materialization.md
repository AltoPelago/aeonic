# Exact known-offset materialization

The explicitly selected snapshot 0.1 profile
`aeonic.operations.temporal.known-offset-materialization.v1` provides the complete
`Aeonic.Operations.Temporal.KnownOffset.Materialization` capability. Its sole
operation is `materialize`. This adopts the merged unpublished specification/schema
and frozen CTS snapshot 0.1. Source-bound qualification is recorded separately from
raw runner reports. Conversion,
Relations and Arithmetic retain their existing profiles and defaults.

```js
import { evaluateKnownOffsetMaterialization } from '@altopelago/aeonic/temporal-known-offset-materialization';
const result = evaluateKnownOffsetMaterialization({
  operation: 'materialize',
  input: {
    value: { temporal: { category: 'knownOffsetDateTime', value: '2024-03-01T09:30+00:00' } },
    context: { profile: 'aeonic.operations.temporal.known-offset-materialization.v1' },
    policy: { dateGranularity: 'day', clockForm: 'minute' }
  }
});
// result.literal === '2024-03-01T09:30+00:00'
// result.value is the complete canonical knownOffsetDateTimeSet bundle.
```

Both selectors are required: `dateGranularity` is `year`, `month` or `day`, and
`clockForm` is `hour`, `minute` or `second`. Policy can select the profile directly,
or a reusable logical context can supply it. Context supplies no selectors.

The entire input extent must match the requested form exactly. One March day
cannot become a March month form, and a minute cannot become a second point.
Gaps and excluded endpoints remain significant. Matching selects the date period
and clock from the first piece's lower coordinate, checks matching budgets, and
compares against the whole candidate form. A mismatch returns
`unrepresentable_result` with no literal or value; it never widens coverage.

The literal has canonical date/clock spelling, including `HH` for hour form.
Second form preserves all admitted fractional digits exactly, trimming trailing
zeroes and omitting a zero fraction. Current offset spelling is retained, including
`Z` versus `+00:00`. Conversion must be performed separately before materialization.
The original-offset marker never supplies the output offset.

Success returns exactly `outcome`, `literal`, `value` and `metadata`. The value is
always a fully populated canonical derived bundle, whether the input was authored
or derived. Reuse `result.value` directly with materialization, known-offset
conversion, relations or coordinate arithmetic under their own explicit profiles.
Date/clock origins, original offset and both history markers survive unchanged.
Current evaluation is `exact-for-policy`, with clamping `not-applied`. Selecting an
output form does not rewrite origin metadata. Saving only the literal discards
that metadata; applications choose how to persist it.

The shared domain is dated known offsets in local years 0001–9999, ordinary
86,400-second coordinate days, and exact, resource-bounded fractions. Missing or
unknown offsets, second 60, `&` contexts and explicit source-clock/timescale claims
remain deferred after validation. This model does not establish physical UTC
alignment, elapsed SI time or timezone resolution. Diagnostics fail closed and
never become values automatically.

## JavaScript and Python APIs

JavaScript exports `evaluateKnownOffsetMaterializationText(requestText, options)`,
`evaluateKnownOffsetMaterializationStructuredJson(request, options)` and alias
`evaluateKnownOffsetMaterialization`. It also exports
`TEMPORAL_KNOWN_OFFSET_MATERIALIZATION_PROFILE` and the frozen
`TEMPORAL_KNOWN_OFFSET_MATERIALIZATION_LIMITS` default map. Trusted options contain
only `resourceLimits` and/or `capabilities: ['materialization']`. Empty, duplicate,
sparse or unknown capability lists, null limits and explicit undefined settings
throw `TypeError`. Limits are nonnegative safe integers and cannot be placed in
logical policy or context.

Python's `implementations/python/temporal_known_offset_materialization.py` exports
`evaluate_known_offset_materialization_text`, `evaluate_known_offset_materialization`
and alias `evaluate_known_offset_materialization_structured_json`, plus the
corresponding profile/limits constants. Optional trusted arguments are
`resource_limits` and `capabilities=('materialization',)`. Python 3.9+ and Node
20+ require no third-party runtime dependencies.

Raw text pays its original UTF-8 bytes and container depth (root depth one) before
strict JSON parsing. Duplicate keys are rejected. Structured ingress measures
compact, minimally escaped JSON before invoking the same logical evaluator.
JavaScript native numbers use `JSON.stringify` spelling; Python exact built-in
integers use decimal spelling and finite built-in floats use `json.dumps` spelling.
Consequently equal native numeric values may pay different bytes in each language.
For portable token identity, use raw text or the shared logical numeric wrappers
`RationalJsonNumber` / `RawNumber`, which preserve tokens such as `-0` exactly.
Native numbers cannot recover an authored token already lost by a host decoder.

JavaScript ingress accepts local plain records/null-prototype records and ordinary
arrays (including arrays from another realm); records inside those arrays must
still satisfy the record boundary. It rejects proxies, accessors, subclasses and
unsupported host values before invoking serialization hooks. Python accepts exact
built-in dict/list/string/int/float/bool/null values and validated exact `RawNumber`
instances; scalar/container subclasses are rejected without invoking their hooks.
These are logical request admission guarantees. Trusted configuration is supplied
by the application and is not an untrusted native-object sandbox.

## Portable guards and verification

The ten trusted defaults are request bytes 65,536; depth 32; temporal characters
1,024; expanded input pieces 1,024; intermediate candidates 1,024; canonical output
pieces 1,024; work 2,048; fractional digits 256; literal characters 1,024; complete
compact result bytes 262,144.

For P input pieces and S candidate-form pieces, charge P+S work and S intermediate
candidates before constructing or matching the candidate. S is 1, the selected
month's day count, or the selected year's day count. After exact matching, check
output pieces, literal characters, then bytes of the complete envelope, including
both literal and bundle. Input validation and deferred-domain rejection precede
matching budgets. No guard failure rounds, truncates or returns a partial result.

The independent calibrator checks 22 controls across all ten dimensions. Eight
reachable defaults are tested at their boundary and one unit above, with companion
limits recorded. Exactly representable forms have at most 366 pieces: the default
1,024 intermediate/output limits are structurally nonbinding, so the calibrator
checks the maximum and selected 365/366 boundaries instead. These are per-dimension
logical guard checks, not a Cartesian-product, heap, transport or chain guarantee.

Run the owning frozen CTS with explicit roots in managed worktrees:

```sh
npm run cts:known-offset-materialization -- --cts-root /path/to/aeonite-cts --specs-root /path/to/aeonite-specs
npm run cts:known-offset-materialization:python -- --cts-root /path/to/aeonite-cts --specs-root /path/to/aeonite-specs
python3 scripts/calibrate-temporal-known-offset-materialization-capacity.py --sut 'node scripts/temporal-known-offset-materialization-cts-adapter.mjs'
```

The driver defaults to immutable snapshot 0.1. The `:next` command variants or
`--next` explicitly select independently mutable 0.2. `--cts-root`, `--specs-root`
and forwarded runner arguments work from any directory; `AEONIC_CTS_ROOT` and
`AEONIC_KNOWN_OFFSET_MATERIALIZATION_SPECS_ROOT` (falling back to `AEONIC_SPECS_ROOT`)
select checkout roots.

[Snapshot qualification](../conformance/known-offset-materialization-claims.json)
binds genuine complete provider execution to source and artifact fingerprints.
Raw reports keep semantic/provider/stable claim flags false. Historical
[working evidence](../conformance/known-offset-materialization-working.json)
retains its original identity and bytes. Native capacity remains a separate claim.
Required CI uses pinned owning commits on Node 20/Python 3.9 and Node 24/Python 3.14;
a separate advisory next job cannot replace a frozen failure. This adoption changes
no runtime behavior, public API, profile or limits and publishes no package.
Independent adoption QA remains a separate review.
