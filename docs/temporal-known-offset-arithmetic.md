# Known-offset coordinate arithmetic

The explicitly selected profile is
`aeonic.operations.temporal.known-offset-arithmetic.v1`. One complete capability,
`Aeonic.Operations.Temporal.KnownOffset.Arithmetic`, provides `shiftClock` and
`difference`. It adopts the merged immutable specification/schema and CTS snapshot
0.1. The unchanged runtime implementation passed independent QA before snapshot
capture; independent review of this adoption remains separate. Existing
Conversion/Relations keep their own profile and APIs.

```js
import { evaluateKnownOffsetArithmetic } from '@altopelago/aeonic/temporal-known-offset-arithmetic';
const profile = 'aeonic.operations.temporal.known-offset-arithmetic.v1';
const date = value => ({ temporal: { category: 'knownOffsetDateTime', value } });
const difference = evaluateKnownOffsetArithmetic({
  operation: 'difference', input: { context: { profile },
    left: date('2024-03-01T10:00:00.125+01:00'),
    right: date('2024-03-01T09:00:00Z') }
});
// difference.value = {number:{category:'exactNumber',coefficient:'125',exponent:'-3'},history:'none-declared'}
const shifted = evaluateKnownOffsetArithmetic({
  operation: 'shiftClock', input: { context: { profile },
    value: date('2024-03-01T09:00:00Z'), amount: difference.value }
});
// shifted.value.temporal.pieces[0].at === '2024-03-01T09:00:00.125'
```

JavaScript exports `evaluateKnownOffsetArithmeticText(requestText, options)`,
`evaluateKnownOffsetArithmeticStructuredJson(request, options)` and alias
`evaluateKnownOffsetArithmetic`. Trusted options contain `resourceLimits` and/or
the singleton complete-capability list `capabilities: ['arithmetic']`; empty,
duplicate, sparse, unknown and explicit undefined settings reject with `TypeError`.
The exported `TEMPORAL_KNOWN_OFFSET_ARITHMETIC_PROFILE` and frozen
`TEMPORAL_KNOWN_OFFSET_ARITHMETIC_LIMITS` describe the profile/native defaults.

Python's `implementations/python/temporal_known_offset_arithmetic.py` exports
`evaluate_known_offset_arithmetic_text`, `evaluate_known_offset_arithmetic` and
alias `evaluate_known_offset_arithmetic_structured_json`, plus the corresponding
`TEMPORAL_KNOWN_OFFSET_ARITHMETIC_PROFILE`/`LIMITS` constants. Pass optional
`resource_limits` as an ordinary dict and `capabilities=('arithmetic',)`.
No shared dependencies are required by either implementation.

Shifts translate every exact point/interval, preserving endpoint inclusion, gaps,
current frame spelling, original offset, date/clock origins and clamping history.
The finite decimal amount may be an authored Number bundle or canonical derived
exactNumber/history bundle. Approximation history from either input remains
sticky even for zero shifts. Calendar units, literal materialization and conversion
are separate operations. A shifted set outside local years 0001–9999 produces
`unrepresentable_result` with no value; an excluded end-of-domain marker translates
as its exact coordinate. Nothing clips, rounds, widens or returns partial coverage.

Differences require both complete sets to be singleton coordinates. Subtract right
from left after accounting for offsets, in exact signed coordinate seconds. Valid
non-singletons produce `incompatible_operand`. The numerical value has the usual
combined approximation marker and canonical mathematical zero. Both operands'
origins, current/original offsets and history summaries remain separately in
response metadata. Reusing only the numeric value preserves its approximation
marker; saving the full response retains the separate temporal summaries.

This ordinary 86,400-second coordinate model does not establish physical elapsed
SI/UTC time, source-clock realization, leap-second authority or timezone resolution.
Missing/unknown offsets, nominal second60, any `&` context and explicit clock or
timescale claims are validated then deferred. Malformed supported operands beat
deferred-domain errors, with the exact ordered stages and paths in the owning
contract. Diagnostics never contain a value or become null automatically.

## Exact resource accounting

Trusted defaults match the explicit 13-field CTS test map. Request bytes/depth,
temporal text/fractions and request-wide expanded input pieces precede semantic
work. A shift charges P work and P candidates; a difference charges L+R work before
singleton eligibility. Work/candidates precede numerical workspace, generated
fraction capacity, exact evaluation, shifted-result domain and final output guards.

For nonzero amount `c × 10^e`, with `k` coefficient digits and largest canonical
input fraction length `f`, use `q=max(f,max(0,-e))` and
`W=max(12+q,k+e+q)+1`. Differences use `q=max(fLeft,fRight)`, `W=13+q`.
Zero shifts have zero numerical-workspace charge; equal differences retain their
full charge. All other guards/history remain. Check lengths compactly before
powers of ten, even for million-digit exponents. Exact common positions outside
local bounds remain valid for differences. Shared coefficient/exponent capacities
apply to shift amounts and normalized scalar results, with full result bytes last.
No private cancellation optimization changes admission.

These per-operation logical budgets are distinct from process/heap/transport and
whole-chain limits. The playground has independent transport, concurrency, worker,
timeout and preview bounds. Simultaneously fitting each dimension does not promise
the Cartesian product fits the request/result envelope.

## Native representation boundary

Raw `requestText` pays its original UTF-8 bytes, whitespace and token spellings
before parsing. Structured ingress measures minimally escaped compact logical JSON
with root depth one, then calls the same text API. Duplicate object keys reject at
stage2; raw admission guards depth before recursive decoding.

JavaScript structured ingress accepts ordinary own-data records, null-prototype
records, ordinary arrays (including cross-realm arrays) and JSON primitive values;
exact `RationalJsonNumber` wrappers preserve supplied logical token spelling.
Getters, proxies, unsupported prototypes/subclasses, sparse arrays, functions,
symbols, bigint and nonfinite host numbers are rejected as host `TypeError`
boundaries. The implementation uses Node's native proxy inspection; Node20+ is
required. Ordinary host numbers use `JSON.stringify` spelling, so native `-0`
becomes `0`; wrap a logical token or use raw text when spelling matters. No
arbitrary JavaScript/native graph or caller-hook safety guarantee is implied.

Python structured ingress accepts exact dict/list containers and validated exact
RawNumber wrappers. Cycles reject; finite byte/depth allowance bounds serialized
shared-graph expansion. JSON scalar values must also use exact built-in types; scalar/container subclasses
and unsupported host objects reject with `TypeError`. Ordinary host numbers use
`json.dumps` spelling (`1.0`, `-0.0` etc.); nonfinite floats reject. Existing source
spellings lost before the call cannot be recovered. Raw JSON token wrappers keep
`-0` and exponent spellings through CTS transport. Trusted options are application
configuration, outside logical operand admission.

## CTS and playground

`npm run cts:known-offset-arithmetic` and its `:python` counterpart select frozen
snapshot 0.1. Explicit `:next` commands select independently mutable 0.2. The driver
accepts `--next`, `--cts-root`, `--specs-root` and forwarded runner arguments;
`AEONIC_CTS_ROOT`, `AEONIC_KNOWN_OFFSET_ARITHMETIC_SPECS_ROOT` (or fallback
`AEONIC_SPECS_ROOT`) select sibling checkouts independently.
[Snapshot qualification](../conformance/known-offset-arithmetic-claims.json) binds
genuine complete frozen executions to source and artifact fingerprints. Raw runner
reports retain false semantic/provider/stable flags; mutable and capacity evidence
remain separate. Historical working evidence is preserved without rewriting it.
Required CI pins the merged owning commits on Node 20/Python 3.9 and Node 24/Python
3.14. A separate advisory next job cannot replace a frozen failure. This source
adoption publishes no package and changes no numerical or temporal behavior.

Run `npm run playground` and choose **Offset arithmetic**. Compare JavaScript and
Python, shift whole sets, subtract singleton coordinates and inspect per-operand
metadata. **Use as shift amount** reuses the full returned Number/history bundle;
**Use Number in arithmetic** continues into finite arithmetic. Temporal results
can be shifted again or explicitly converted through **Known offsets**. Composer
requests and point/interval bundles stay compact during continuation. Descriptions
track the current inputs; a previous result is explicitly labeled when inputs change.
