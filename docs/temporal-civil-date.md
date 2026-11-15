# Civil-date operations

Implementation of civil-date snapshot 0.1. Select
`aeonic.operations.temporal.civil-date.v1` explicitly through policy or context.
The JavaScript and independent Python APIs support two complete capabilities:
relations (`equal`, `compare`, `relate`) and calendar operations (`shift`, `step`,
`materialize`). The claim and semantic reports pin the immutable specification
and CTS snapshot; package publication remains separate.

```js
import { evaluateTemporal, TEMPORAL_CIVIL_DATE_PROFILE as profile }
  from '@altopelago/aeonic/temporal-civil-date';

const shifted = evaluateTemporal({ operation: 'shift', input: {
  value: { temporal: { category: 'civilDate', value: '2024-02' } },
  context: { profile }, policy: { unit: 'month', count: '1' },
} });
// shifted.value.temporal.ranges = [{start: '2024-03-01', end: '2024-03-29'}]
const next = evaluateTemporal({ operation: 'shift', input: {
  value: shifted.value, context: { profile }, policy: { unit: 'day', count: '1' },
} });
// March 2–30. Re-importing the display label 2024-03 would introduce extra dates.
```

Check `outcome === 'value'` before chaining; diagnostics have no value. Pass the
complete returned `value` bundle, rather than the whole response or a bare
display label. Inputs are not mutated. Both authored and materialized dates
support existing AEON forms `YYYY-`, `YYYY-MM`, `YYYY-MM-DD` in years 0001–9999.
Derived `civilDateSet` bundles require nonempty inclusive full-date ranges,
sorted, disjoint and nonadjacent, plus `originGranularity` and `history`.

`originGranularity` is descriptive (`day`, `month`, `year`, `undeclared`), separate
from current extent or an operation's explicitly selected granularity. Omitted
authored origin is inferred from its literal. History defaults to `none-declared`
for authored dates; `clamping-declared` persists through subsequent operations.
Current clamping is reported separately in result metadata. Neither marker is
trusted provenance or an instruction to restore an earlier day.

Date-wise `shift` requires unit `day`, `month`, `year`, `eom` or `eoy` and a canonical
signed integer **text** count, e.g. `"-1"`, `"0"`, `"12"`. It moves directly and
clamps once. Month/year preserve day or month/day; EOM/EOY preserve distance from
period end. `2023-01-31 + 2 months` gives March 31; two one-month operations give
March 28. Day means an ISO calendar day, with no clock or elapsed seconds.

Whole-period `step` requires explicit `granularity` and count. `materialize`
requires explicit `granularity` (`day`, `month`, `year`). Both require exact
coverage of one complete selected period, regardless of declared origin. A
month-wise step of February gives all of March. March 1–29 cannot materialize as
`2024-03`; it produces `unrepresentable_result`. No containing-period widening is
implicit. Any date shifted outside 0001–9999 rejects the entire operation.

Relations return symbol descriptors, never Boolean predicates. `equal` uses
exact date-set equality, distinct from representation identity. `compare`
returns `before`, `after`, `equal`, `indeterminate`; every left date must precede
every right date for `before`. This is not a total sorting relation. `relate`
returns exactly one of `equal`, strict `contains`, `containedBy`, `overlaps`,
`disjoint`. Interleaved disjoint sets can still compare indeterminately.

## Entry points and admission

JavaScript exports `evaluateTemporal` (alias `evaluateTemporalStructuredJson`)
and `evaluateTemporalText` from the package subpath above. Python 3.9+ exports
`evaluate_temporal`, `evaluate_temporal_structured_json` and
`evaluate_temporal_text` in `implementations/python/temporal_civil_date.py`.
Python is independent of the JavaScript calendar engine and uses standard-library
Gregorian dates. JavaScript uses integer civil ordinals, without host `Date`.

```python
from temporal_civil_date import evaluate_temporal, TEMPORAL_CIVIL_DATE_PROFILE
result = evaluate_temporal({"operation": "relate", "input": {
    "left": {"temporal": {"category": "civilDate", "value": "2024-"}},
    "right": {"temporal": {"category": "civilDate", "value": "2024-01-01"}},
    "context": {"profile": TEMPORAL_CIVIL_DATE_PROFILE}}})
assert result["value"] == {"category": "symbol", "value": "contains"}
```

Text ingress retains actual logical UTF-8 size, JSON depth and duplicate keys.
The structured binding renders JSON lazily under the same guards. Shared graphs
are bounded by their actual JSON expansion; cycles fail closed. Structured STDIO
preserves raw logical numeric tokens, including `-0`, overflow and underflow
tokens, even when the payload is an opaque unsupported domain. Trusted harness
limits must be exact nonnegative safe integers; malformed/null limits raise a
harness error rather than creating an operation result. Outer envelope parsing
and native custom accessors/proxies/subclasses/key enumeration are separate host
boundaries. Native calls require JSON-compatible data; unsupported host values
can raise type errors. Nontext requestText raises a type error; nonscalar text
returns the stage 1 no-value diagnostic.

Native JavaScript options accept `resourceLimits` and a nonempty unique array
`capabilities`, containing `relations`, `calendar`, or both. Python accepts
`resource_limits` and a list/tuple `capabilities`. Default availability includes
both; this does **not** default the logical profile. Provider restrictions are
trusted configuration; a request cannot enable an unavailable operation.

| Native limit | Default |
| --- | ---: |
| maxRequestBytes | 16384 |
| maxRequestDepth | 32 |
| maxInputRanges | 128 per operand |
| maxCountCharacters | 32 Unicode scalars before count grammar/conversion |
| maxOutputRanges | 128 |
| maxCalendarWork | 4096 |
| maxOutputCharacters | 10 |
| maxResultBytes | 16384 |

Work accounting is portable admission, separate from actual machine effort.
Shift domain checks precede work; work is checked from endpoints before any
calendar-image construction. Images stream admitted month/year pieces, merging
adjacency and checking output ranges before each append. Materialization and
successful result bytes have later independent guards. Failures never round,
fill gaps, return a subset, or automatically produce null. Limits are per
operation; applications manage whole-chain and machine budgets.

## Verification and playground

`npm run cts:temporal` and `npm run cts:temporal:python` run **immutable snapshot 0.1** by default. Their `:next` variants select mutable
0.2 explicitly and cannot establish stable conformance.
Set `AEONIC_CTS_ROOT` and `AEONIC_TEMPORAL_SPECS_ROOT` (or pass wrapper root flags)
to select checkouts. `--capability-set relations|calendar|all` selects a complete
CTS claim; the SUT adapter's same-named flag independently restricts provider
availability. No per-case semantic exclusions exist. Source and CTS commits,
artifact/implementation fingerprints and frozen reports are in
`conformance/temporal-claims.json`. Each combined pass executes 296 calls and
310 assertions; restricted Relations and Calendar providers independently pass
171/185 and 125/125. Artifact-only checks do not establish conformance. Historical
`temporal-working.json` and its reports retain their original revisions and
fingerprints, rather than being rewritten as current evidence. Numerical and
comparison claims remain separate.

`python3 scripts/calibrate-temporal-civil-date-capacity.py --sut 'node
scripts/temporal-civil-date-cts-adapter.mjs'` runs 18 independent capacity probes.
Some raise companion limits to isolate a dimension. A 32-character count can pass
admission then fail domain; valid date output is at most 10 characters. Result-byte
probes record the last reachable envelope below 16 KiB, the next above it, and an
exact-size/one-byte-below pair. These are not Cartesian-product or machine-time,
heap, transport or process-capacity guarantees.

Run `npm run playground` and choose **Civil dates**. Twelve examples expose the
precise range bundle, current versus prior clamping, explicit shift/step/output
policy and symbolic relations. Run both implementations together and reuse the
complete agreed bundle; relational symbols and diagnostics cannot feed a date
chain. Calendar composition remains explicit; the numerical combined convenience
API applies to the numerical lanes.
