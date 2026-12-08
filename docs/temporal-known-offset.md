# Known-offset coordinates — snapshot 0.1

The JavaScript and independent standard-library Python implementations support
exact offset conversion and symbolic relations. Select
`aeonic.operations.temporal.known-offset.v1` explicitly through `input.policy`
or `input.context`. The default conformance target is immutable
snapshot 0.1. See the [source-bound qualification](../conformance/known-offset-claims.json);
historical working reports remain separate. Raw protocol completeness does not
by itself establish genuine implementation execution or a stable claim.

```js
import { evaluateKnownOffset, TEMPORAL_KNOWN_OFFSET_PROFILE as profile }
  from '@altopelago/aeonic/temporal-known-offset';

const converted = evaluateKnownOffset({ operation: 'convert', input: {
  value: { temporal: {
    category: 'knownOffsetDateTime', value: '2024-03-01T10:30+01:00',
  } },
  policy: { profile, destinationOffset: '+02:00' },
} });
// converted.value.temporal:
// { category: 'knownOffsetDateTimeSet', offset: '+02:00', pieces: [
//   { kind: 'interval', start: '2024-03-01T11:30:00',
//     end: '2024-03-01T11:31:00', includeStart: true, includeEnd: false }
// ] }
// converted.value.originalOffset === '+01:00'

const next = evaluateKnownOffset({ operation: 'convert', input: {
  value: converted.value, policy: { profile, destinationOffset: 'Z' },
} });
// The returned bundle retains originalOffset '+01:00' and both histories.
```

Check `outcome` before accessing `value`. Diagnostics produce no value. Reuse the
complete returned bundle to retain exact endpoints, origins, histories and the
original offset claim. The playground's **Known offsets** lane includes eight
examples, dynamic descriptions, both actual providers and direct result reuse.

## Coordinate model and admitted forms

This profile uses the Gregorian calendar and ordinary 86,400-second coordinate
days. It preserves authored UTC/offset claims without establishing physical UTC
alignment, a clock realization or exact elapsed time. No host timezone, locale
or current date participates.

Authored hour/minute forms cover their complete half-open extent; explicit
seconds, including exact fractions, denote points. Reduced year/month dates
retain every compatible date and its clock extent. Conversion translates each
piece without widening its coverage or filling gaps. Years remain 0001–9999 in
the destination frame; any out-of-domain coverage fails the whole operation.
The dedicated `endOfDomain` marker is allowed only as an excluded interval end,
representing the start of year 10000 in that set's current frame.

Known offsets are `Z` and whole-minute numeric offsets from `-23:59` to `+23:59`,
excluding unknown `-00:00`. Conversion requires an explicit destination offset
in policy. `Z` and `+00:00` are coordinate-equivalent but retain their selected
spelling. Original offset history stays separate from the changing current
frame. Date-less clocks, absent/unknown offsets, second 60, `&` contexts and
explicit clock-model/timescale claims are deferred with `unsupported_domain`.
Malformed input produces `invalid_operand`; ineligible destinations produce
`invalid_policy`.

Derived sets must be nonempty and canonical: full local date-time coordinates,
trimmed fractional zeroes, sorted pieces, no overlap or exactly mergeable
neighbors, and dedicated points for singletons. Both-open touching intervals
remain separate. Incoming noncanonical data is rejected rather than repaired.
Origins describe history; they do not determine coverage or uncertainty.
Clamping and approximation histories are preserved independently and never
inferred from spelling. Conversion is exact and introduces neither marker.

## Relations and capabilities

`equal` returns `|equal|` or `|notEqual|`. `compare` returns `|before|`, `|after|`,
`|equal|` or `|indeterminate|` using whole-set chronology. `relate` returns
`|equal|`, strict `|contains|`, strict `|containedBy|`, `|overlaps|` or `|disjoint|`.
Offsets and endpoint inclusion participate in covered-set calculations;
representation, origin and history do not change set equality. Comparisons can
use internal positions beyond the materializable destination bounds.

Conversion and Relations are independently complete capabilities. Trusted
options accept `capabilities: ['conversion']`, `['relations']`, or both (the
default). Empty, sparse, duplicate or unknown selections are configuration
errors. Unsupported operations produce `unsupported_operation`.

## Native APIs and limits

JavaScript exports `evaluateKnownOffset` (alias of
`evaluateKnownOffsetStructuredJson`) and `evaluateKnownOffsetText`. Python
exports `evaluate_known_offset`, `evaluate_known_offset_structured_json` and
`evaluate_known_offset_text` from `implementations/python/temporal_known_offset.py`.
Both accept trusted `resourceLimits` and `capabilities` options. Unknown settings,
explicit null/undefined settings and invalid limits throw native configuration
errors; valid logical operation failures return diagnostic envelopes.

Structured input uses plain JSON data: objects/dictionaries, arrays/lists,
strings, Booleans, null and finite JSON numbers. JavaScript rejects proxies,
accessor properties, array holes, array subclasses and nonplain objects. Ordinary
arrays from other Node realms are accepted; this does not admit foreign object
prototypes or subclass instances. Python requires exact built-in `dict`, `list`,
`str`, `int`, `float` and `bool` values (or `None`), including exact `str` keys
and text-API inputs; their subclasses are rejected before host operations.
Logical raw-number wrappers used by the CTS adapters preserve token spellings
such as `-0`; Python requires the exact `RawNumber` class with an exact `dict`
state containing only the exact `str` key `spelling` and an exact `str` token.
Malformed wrapper state is rejected without invoking key hash or equality hooks.
During request admission the APIs do not invoke native getters or
implicit coercion to construct values. Trusted configuration is application
supplied and is outside this untrusted request-data boundary. Cycles fail, and repeated shared
subtrees count toward the serialized request allowance. JavaScript bounds its
own enumerable-key collection using a minimum encoded member size before reading
child descriptors. Engine-internal enumeration storage is outside this native
allocation guard; it is not a general heap or time quota.

Structured byte accounting uses compact JSON, minimal escaping and literal
non-ASCII UTF-8. The root container has depth 1; scalar children add no depth.
Native numbers use their provider's spelling: JavaScript finite `Number` values
use `JSON.stringify` (including `-0` becoming `0`); Python `int` values use all
their decimal integer digits and finite `float` values use `json.dumps` spelling
(including a decimal point for `1.0` and retention of `-0.0`). Python integer
conversion does not change the process's integer-string limit. These native
spellings can differ for the same mathematical value:

| Native numerical value | JavaScript bytes | Python float bytes |
| --- | --- | --- |
| 1.0 | `1` | `1.0` |
| Negative zero | `0` | `-0.0` |
| 1e20 | `100000000000000000000` | `1e+20` |

For example, a deferred payload containing native `1.0` needs two more request
bytes in Python than in JavaScript. A host-independent spelling and byte
boundary requires the same explicit logical JSON text through the text API,
or the token-preserving raw-number wrappers at the CTS structured binding.
The wrappers' own text data property supplies the token; accessor properties
and subclasses are rejected by the JavaScript ingress. AEON numerical operands
continue to use their explicit descriptor text rather than native JSON numbers.

Raw-text ingress counts the actual supplied UTF-8 bytes and checks depth before
decoding. Duplicate keys are rejected. Fractional precision remains exact and
resource-bounded; exceeding capacity never rounds or truncates.

| Trusted resource setting | Default |
| --- | ---: |
| `maxRequestBytes` | 65,536 |
| `maxRequestDepth` | 32 |
| `maxTemporalCharacters` | 1,024 |
| `maxInputPieces` | 1,024 |
| `maxIntermediatePieces` | 1,024 |
| `maxOutputPieces` | 1,024 |
| `maxWork` | 2,048 |
| `maxFractionDigits` | 256 |
| `maxResultBytes` | 262,144 |

Input pieces are aggregated across the request. Conversion charges one work
unit and intermediate candidate per expanded piece; relations charge one work
unit per piece across both operands. Budgets precede conversion bounds, followed
by output limits. Reduced-date literals count their complete expansion. Limits
are per operation; applications manage whole-chain budgets. Individual threshold
probes are separate evidence and do not establish a combined capacity floor.

## Verification

With shared runner dependencies installed, run `npm run cts:known-offset` and
`npm run cts:known-offset:python`. These select frozen snapshot 0.1. The corresponding `:next` commands select
mutable 0.2 explicitly and cannot establish a stable claim.
`--cts-root`, `--specs-root`, `AEONIC_CTS_ROOT` and
`AEONIC_KNOWN_OFFSET_SPECS_ROOT` support separate worktrees (the latter falls
back to `AEONIC_SPECS_ROOT`). Runner and adapter must both receive the selected
`--capability-set` when testing a restricted provider. The dedicated CI workflow
pins a matching merged specification/CTS pair, exercises both complete and
independent capabilities, and runs native unit and default-threshold probes.
Snapshot adoption pins the merged owning source/schema and immutable CTS,
without changing runtime semantics or publishing the private package.
