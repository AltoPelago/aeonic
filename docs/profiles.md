# Operation profiles and verification

Run examples from the [Aeonic repository root](../README.md). For each profile, use the dependency revisions in its [workflow](../.github/workflows).

## List operations snapshot 0.1

The [list API](list.md) covers length, at, slice, reverse and concat under
`aeon.list.v1`. Run `npm run cts:list` and `npm run cts:list:python`
for frozen 0.1. Append `-- --next` to either command for working 0.2.
See the [qualification](../conformance/list-claims.json) and
[dependency pins](../.github/workflows/list.yml).

## String operations snapshot 0.1

The [string API](string.md) implements all six operations under
`aeon.string.scalar.v1`. Run `npm run cts:string` and `npm run cts:string:python`
for the frozen target. Append `-- --next` to either command for working 0.2.
See the [evidence](../conformance/string-claims.json) and
[dependency pins](../.github/workflows/string.yml).

## Exact arithmetic and convenience API

The [combined convenience API](convenience.md) calculates and materializes
in one call, with optional explicit rational quantization and per-step metadata.
Import it from `@altopelago/aeonic/convenience`; separate exact operations and
their snapshot contracts remain unchanged. It is also available in the playground.

Try the implemented operations in the [local source playground](../tools/playground/README.md):

```sh
npm run playground
```

Open **http://127.0.0.1:4176/tools/playground/**. Comparison, finite arithmetic,
rational/rounding and temporal modes include examples, guided operands, exact JSON requests,
diagnostics and direct result reuse. JavaScript runs from this checkout; optional
Python comparison uses its independent standard-library implementation. No build
or package installation is required. Snapshot and working targets stay distinct.

From this checkout, the arithmetic module is available at
`@altopelago/aeonic/arithmetic` (or `src/arithmetic.js` in this checkout).
It implements exact finite-Number `add`, `subtract`, `multiply` and explicit
`materialize`, with direct exact-result chaining and approximation-history
preservation. Its frozen snapshot claim is independent of comparison.

A separate, explicitly selected [rational arithmetic profile](rational-arithmetic.md)
adds exact division, rational chaining and seven quantization modes through
`@altopelago/aeonic/rational-arithmetic`. Its [snapshot 0.2 claim](../conformance/rational-claims.json)
is independent of comparison and finite arithmetic; the finite default is unchanged.
Radix arithmetic remains deferred. Civil dates, clocks and known offsets have
separate profiles below. [Named-zone civil-day shifts](wtc-civil-day.md),
[elapsed arithmetic](wtc-elapsed.md), [exact elapsed materialization](wtc-elapsed-materialization.md)
and [Sun-dial resolution](temporal-wtc-binding.md) have independent snapshot
0.1 bindings in JavaScript and Python. The [earlier experiments](temporal-wtc-zone-resolution.md)
remain Python-only.

```js
import { evaluateArithmetic } from './src/arithmetic.js';
const sum = evaluateArithmetic({ operation: 'add', input: {
  left: { number: { category: 'finiteNumber', value: '0.1' } },
  right: { number: { category: 'finiteNumber', value: '0.2' } },
} });
const output = evaluateArithmetic({ operation: 'materialize', input: {
  value: sum.value, policy: { family: 'decimal' },
} });
// output.value = { number: { category: 'finiteNumber', value: '0.3' },
//                  history: 'none-declared' }
```

Successful bundles can feed directly into the next operation. Failed operations
have no value. Materialization requires `integer`, `decimal` or `exponent`;
fractional-to-integer requests fail instead of rounding. Calculated zero is
unsigned; explicit `zeroSign: 'negative'` selects negative-zero output. A history
marker survives zero/cancellation and materialization; exporting only a bare
Number discards this separate metadata and must be an application decision.
Schema validation remains a subsequent consumer/AEOS step.

Python exposes `evaluate_arithmetic` and `evaluate_arithmetic_text` from
`implementations/python/arithmetic.py`, independently using exact integers and
chunked text conversion without changing the process integer-string limit.
JavaScript additionally exposes exact-text and structured-JSON ingress. Both
guard depth/cycles and shared graphs; structured JavaScript serialization stops
at the configured byte allowance instead of expanding a complete shared graph.

The owning source/schema and immutable CTS target live in `aeonite-specs` and
`aeonite-cts`. With runner dependencies installed, use `npm run cts:arithmetic`
and `npm run cts:arithmetic:python`. `AEONIC_CTS_ROOT` and `AEONIC_SPECS_ROOT`
can select separate worktrees; `--manifest` can select an explicit target.
The working target has 69 operation cases, two chains, 16 generated capacity
boundaries and one law group: 339 SUT executions and 366 arithmetic assertions
per passing run. [Arithmetic snapshot evidence](../conformance/arithmetic-claims.json)
records the explicit snapshot configuration, exact fingerprints and verification
limits. The default arithmetic commands select snapshot 0.1; use
`npm run cts:arithmetic:next` for mutable development evidence. Comparison and
arithmetic claims are independent. The package remains unpublished.

## Comparison snapshot 0.1

Independent working implementations of the first Aeonic Operations comparison
contract: JavaScript and standard-library Python. The current surface compares
finite numbers, strings, Booleans and symbols, with optional declared symbol
orders. It returns symbolic outcomes and fail-closed diagnostics.

The semantic authority is `aeonite-org/aeonite-specs`; conformance assets and the
shared runner are in `aeonite-org/aeonite-cts`. The npm package is
unpublished and marked private. The development version is
`0.1.0-dev.0`. Both implementations are locally verified against the frozen
`aeonic-operations-cts-v1-snapshot-0.1` target. Exact artifact and implementation
fingerprints are recorded in [conformance/claims.json](../conformance/claims.json).

## JavaScript API

```js
import { evaluateComparison } from './src/index.js';

const result = evaluateComparison({
  operation: 'compare',
  input: {
    left: { category: 'finiteNumber', value: '9007199254740992' },
    right: { category: 'finiteNumber', value: '9007199254740993' },
  },
});
// result.value = { category: 'symbol', value: 'less' }
```

`equal` returns `equal`/`notEqual` symbols; `compare` returns
`less`/`equal`/`greater`. Numerical text is exact; native binary floats are not
silently coerced. String and symbol descriptors remain different domains.
Boolean ordering is `false < true` without numeric conversion.

`evaluateComparisonText(text, options)` admits exact logical JSON text and
rejects duplicate keys. `evaluateComparisonStructuredJson(request, options)`
is the CTS structured-JSON ingress, checking depth before serialization. The
typed API does not serialize native values just to compare them. Its admission
reuses completed shared subtrees unless they are reached at a greater depth;
cycles remain invalid.

Trusted options include `resourceLimits` and `declaredOrder: false`; application
comparison overrides belong inside `input.policy`. A valid operation failure
returns a closed diagnostic object without `value`. Malformed trusted settings
or fixture bindings raise an API/harness error. This module does not capture
errors into null values automatically.

At the CTS binding, `policy.resourceLimits` may be omitted or supplied as an
object, including `{}`. Explicit `null`, arrays and scalars are harness errors:
the adapter exits nonzero without writing an operation result. A valid budget
that is reached remains a normal `resource_limit` operation diagnostic.

Defaults support 4 MiB logical JSON, depth 32, 65,536 numerical characters or
decoded string/symbol scalars per operand, and declared orders of 1,024 symbols
with 64 named declarations. Higher explicit limits may be configured. Capacity
figures remain separate; they do not promise every product of the maxima.

## Python API

`implementations/python/aeonic.py` exposes `evaluate_comparison` and
`evaluate_comparison_text`. It implements the staged contract independently
without executing JavaScript. Its numeric comparator uses decimal digit
sequences and chunked exponent conversion; it does not change Python's global
integer-string limit. Opaque JSON numbers are preserved without float overflow.

## Verification

Node.js 20+ and Python 3.9+ are required. The shared CTS runner additionally
needs `jsonschema` with Draft 2020-12 support. From this checkout:

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r ../../aeonite-org/aeonite-cts/runners/requirements-aeonic-operations.txt
. .venv/bin/activate
npm test
npm run cts
npm run cts:python
npm run cts:baseline
```

The comparison npm scripts locate the runner through the sibling layout in
the [setup guide](../README.md#verification). To use another location, invoke
the runner directly with its manifest, specification root and working directory.
The Python implementation itself requires only the standard library.

The default verification target is the frozen
`aeonite-cts/cts/aeonic-operations/v1/aeonic-operations-cts.v1.snapshot-0.1.json`.
It contains 135 operation cases, five ordering-law groups, and 21 generated
capacity boundaries, separate from older SANSA/value-semantics snapshots.
Each full implementation run passed 440 SUT invocations and 946 ordering-law
assertions. A separate baseline-only configuration passed with declared-order
execution disabled. The reports are retained under `conformance/results/`.

Use the advisory revisions listed below before running `npm run cts:next`.
The runner checks exact suite/schema/source digests and rejects artifacts that
change during execution. Frozen artifacts must not be edited. New work belongs
in the mutable `.next.json` target, now snapshot 0.2, exercised with `cts:next`.
Passing that moving target is development evidence and does not change the
independently verified 0.1 claim. A snapshot does not promote the proposal-stage
specification lifecycle or publish this private package.

Tests run against the owning specification and CTS resources.
Source provenance and the adapted SANSA comparator are recorded in `NOTICE.md`.

## Continuous integration

The **Aeonic conformance** workflow runs all ten suites on every pull request
using Node 24 and Python 3.14. It cancels older runs for the same PR after a new
push. Use the **PR conformance** result in QA and as the required status check
if branch protection is enabled.

For a release candidate, run `gh workflow run conformance.yml --ref <branch-or-tag>`.
Confirm the passing run matches the commit being released. This runs all ten frozen suites with both supported
runtime pairs (Node 20/Python 3.9 and Node 24/Python 3.14) and includes their
advisory jobs. Each suite keeps its own specification and CTS revisions.
Advisory results provide development evidence. Frozen snapshot jobs must pass
for release qualification.

The comparison snapshot pins specification commit
`8322fecd90d941bf1a5eced2d983b8354e0aa1f9` and CTS commit
`127c6abe047ef74f54d2c966d191c6f744b13f91`. Its advisory job pairs the CTS
revision selected in the workflow with specification commit
`d4801c7e4814af1ef6e51951c0af3f3d429f04fb` for the matching source and schema
fingerprints. Update that pair together when advancing the mutable manifest.

## SANSA compatibility audit

The [SANSA comparison audit](../conformance/audits/sansa-snapshot-0.1/README.md)
records the unchanged SANSA 0.14.2 descriptor API against frozen snapshot 0.1.
It separates full contract failure from reusable numerical/string primitives,
retains native outputs, and recommends an explicit Aeonic consumer boundary.
See the [audit reproduction steps](../conformance/audits/sansa-snapshot-0.1/README.md#reproduce) for the SANSA revision and runner dependencies. A
completed audit is not a passing conformance claim. SANSA source and its
historical value-semantics profiles remain unchanged.


Arithmetic CI requires the pinned 0.1 snapshot on Node 20/Python 3.9 and
Node 24/Python 3.14. A separate advisory job reads the mutable next target;
passing next cannot replace a frozen snapshot failure. The historical
`conformance/arithmetic-working.json` and its reports record development
verification before snapshot adoption; current arithmetic claims belong to
`conformance/arithmetic-claims.json`. Native graph hardening is separate
implementation evidence, not established merely by logical JSON CTS success.

## Rational arithmetic snapshot 0.2

`npm run cts:rational-arithmetic` and `npm run cts:rational-arithmetic:python`
select the immutable local six-operation target by default. Its 351 operation
cases, three chains and law group produce 514 executions and 606 assertions per
passing run. [Snapshot evidence](../conformance/rational-claims.json) pins the exact
specification/CTS/runner and SUT bytes, explicit test limits and three runtime
reports. Seventeen default-capacity probes per runtime remain separate evidence.

Required CI pins snapshot dependencies for Node 20/Python 3.9 and Node 24/Python
3.14. `cts:rational-arithmetic:next` and `cts:rational-arithmetic:python:next`
select the mutable 0.3 development target; a separate advisory job cannot replace
snapshot failures. Historical mutable reports remain historical, not current
conformance. No package release, consumer adoption, profile default or convenience
API result contract is introduced by snapshot adoption.


## Civil-date operations (snapshot 0.1)

JavaScript and independent Python APIs support exact civil-date set relations and
calendar shifting, period stepping and materialization. Select the civil-date
profile explicitly; reduced dates retain their precise possible dates when
chained. See [the temporal API](temporal-civil-date.md) and
[frozen verification record](../conformance/temporal-claims.json).

The local playground now includes **Civil dates** with 12 examples and complete
bundle reuse. `npm run cts:temporal` and `npm run cts:temporal:python` select
immutable civil-date snapshot 0.1 by default, with matching CTS/specs roots when
working outside the primary layout. The `:next` commands explicitly select mutable
0.2 and cannot establish a stable claim. Required CI pins the snapshot dependency
commits; the separate advisory next job uses the matched mutable dependency pair
below. Historical
working reports remain historical. Numerical/comparison claims and package publication remain
separate; no runtime semantics or profile defaults change.

## Civil date-times (snapshot 0.1)

The separate [civil date-time API](temporal-civil-datetime.md) supports exact
point/interval sets, symbolic relations, calendar and civil-coordinate clock
shifts, complete-form stepping and exact materialization in JavaScript and Python.
The playground has a dedicated snapshot 0.1 tab with real dual-runtime responses and
full-bundle chaining. Explicit profile selection is required. The
[frozen claim](../conformance/datetime-claims.json) records successful complete
and independently restricted capability runs plus separate native capacities.
Default CTS commands select frozen 0.1; explicit `:next` commands select mutable
0.2. CI pins matching sources and CTS, with advisory runs separate. Historical
working reports retain their exact earlier inputs and are not current claims.
This changes no runtime semantics, publishes no package and provides no timezone
resolution.

## Matched mutable advisory inputs

Arithmetic and civil-date advisory jobs select specification
`fd6eaa6a693464acbab36b0d63ba76f92ab066b9` and CTS
`5598f07e8a926e2b3f2d9906df1ac32ed1a8e5ea` together. This refresh includes accessible
table captions in the working sources and corresponding mutable-manifest hashes.
It changes no schemas, suites, capabilities, selected limits or immutable targets.
Update both revisions together after verifying source fingerprints and both
implementations; independent moving checkouts can fail before SUT execution.

## Standalone civil clocks — snapshot 0.1

[JavaScript/Python civil-clock APIs](temporal-civil-clock.md) implement exact
standalone clocks with signed relative days, finite-decimal shifts, complete-form
stepping/materialization and symbolic set relations. The explicitly selected
profile is `aeonic.operations.temporal.civil-clock.v1`. The local playground adds
**Civil clocks**, including JavaScript/Python comparison and full-bundle reuse.

The immutable CTS and isolated native-capacity evidence are pinned in
[clock-claims.json](../conformance/clock-claims.json). `npm run cts:clock` and
`npm run cts:clock:python` select snapshot 0.1 by default; the corresponding
`:next` commands explicitly select mutable next 0.2 as advisory.
[clock-working.json](../conformance/clock-working.json) retains historical evidence
from before the freeze. Existing engine semantics and native capacities are
unchanged. This is source snapshot adoption; the package remains unpublished.


## Single-day civil anchoring

The [anchoring API](temporal-civil-anchor.md) assigns one exact calendar day
to an authored or derived clock, retaining relative-day carry, exact endpoints
and both histories in the existing date-time bundle. Select
`aeonic.operations.temporal.civil-anchor.v1` explicitly. JavaScript and Python
implement the complete snapshot 0.1 capability. The
[anchoring claim](../conformance/anchor-claims.json) pins genuine provider runs and
the owning immutable artifacts. The package remains unpublished.
The local playground includes Date anchoring and explicit cross-lane continuation.

```sh
npm run cts:anchor
npm run cts:anchor:python
# Explicit advisory mutable next 0.2:
npm run cts:anchor:next
npm run cts:anchor:python:next
```


## Known-offset coordinates — snapshot 0.1

The [known-offset API](temporal-known-offset.md) adds exact offset conversion
and three symbolic relations in JavaScript and independent Python. Select
`aeonic.operations.temporal.known-offset.v1` explicitly. Exact point/interval
bundles retain the current frame, original offset claim, origins and histories
for chaining. The ordinary 24-hour coordinate model does not verify physical
UTC alignment or elapsed time; unknown offsets, leap seconds and temporal
contexts remain deferred.

The playground's **Known offsets** lane includes eight examples, both providers
and **Convert result** reuse. `npm run cts:known-offset` and
`npm run cts:known-offset:python` select immutable snapshot 0.1 by default. Explicit `:next` commands select mutable
0.2 as advisory development evidence. [Snapshot qualification](../conformance/known-offset-claims.json)
binds genuine JavaScript/Python runs to source fingerprints and raw protocol
reports; raw runner completeness alone does not establish semantic conformance.
Combined and independently restricted capabilities are verified separately from
individual default-capacity probes. Historical working reports remain unchanged.
Required CI pins the owning specification and CTS on Node 20/Python 3.9 and
Node 24/Python 3.14; a separate advisory next job cannot replace frozen failures.
This adoption changes no runtime semantics or profile defaults and publishes no package.

## Known-offset coordinate arithmetic — snapshot 0.1

The [coordinate arithmetic API](temporal-known-offset-arithmetic.md) adds
`@altopelago/aeonic/temporal-known-offset-arithmetic` and an independent Python
module. Explicit profile `aeonic.operations.temporal.known-offset-arithmetic.v1`
requires the complete `shiftClock`/`difference` capability. Shifts preserve the
current frame and complete exact set; singleton differences return reusable exact
Number/history bundles with separate temporal metadata. No rounding, clipping or
physical elapsed-time assertion is implicit.

The local playground's **Offset arithmetic** lane supports both providers,
returned-value shifts, numerical continuation and separate explicit conversion.
`npm run cts:known-offset-arithmetic` and `:python` select frozen snapshot 0.1.
The corresponding `:next` commands explicitly select mutable 0.2 as advisory.
[Snapshot evidence](../conformance/known-offset-arithmetic-claims.json) binds genuine
complete executions to exact source/CTS fingerprints, separately from native
capacity and raw protocol reports. Required CI pins the merged owning commits;
next cannot replace a frozen failure. Engines, public APIs and limits retain their
reviewed bytes. The package remains private and unpublished.

Exact [known-offset materialization](temporal-known-offset-materialization.md)
adopts frozen snapshot 0.1 as a separate explicit profile and playground lane. Choose explicit
date and clock forms; success returns the canonical literal alongside the complete
bundle in its current offset frame. Exact extent matching preserves gaps,
endpoints, origins and histories. Conversion remains a separate operation.

The default `cts:known-offset-materialization` and `:python` commands select frozen
0.1; their `:next` variants select mutable 0.2. [Source-bound qualification](../conformance/known-offset-materialization-claims.json)
records genuine provider executions separately from raw protocol and capacity
reports. Required CI pins the merged owning snapshots; next remains advisory.
