# Exact rational arithmetic and quantization

This capability adopts the immutable local snapshot
`aeonic-rational-arithmetic-cts-v1-snapshot-0.2`, aligned with
`aeonic-rational-arithmetic-specs-v1-snapshot-0.2`. It implements
`aeonic.operations.arithmetic.rational.v1`: exact `add`, `subtract`, `multiply`
and `divide`, explicit-increment `quantize`, and exact `materialize`.
It introduces derived rational descriptors, not an AEON fraction literal.
The package remains private and unpublished. The [snapshot claim](../conformance/rational-claims.json) retains actual
frozen-target executions and fingerprints. Mutable next results cannot replace it.

Use the separate JavaScript import `@altopelago/aeonic/rational-arithmetic`
(or `src/rational-arithmetic.js` in this checkout). The existing comparison API,
finite arithmetic API, defaults and snapshot claims remain independent.
The new entry point requires this profile explicitly in `input.context.profile`
or `input.policy.profile`; policy takes precedence. Omitting it produces
`unsupported_profile`, rather than selecting a new default.

```js
import {
  evaluateRationalArithmetic as evaluate,
  RATIONAL_ARITHMETIC_PROFILE as profile,
} from '../src/rational-arithmetic.js';

const finite = value => ({ number: { category: 'finiteNumber', value } });
const context = { profile };
const third = evaluate({ operation: 'divide', input: {
  left: finite('1'), right: finite('3'), context,
} });
// third.value = { number: { category: 'exactRational', coefficient: '1',
//                          exponent: '0', denominator: '3' },
//                 history: 'none-declared' }

const whole = evaluate({ operation: 'multiply', input: {
  left: third.value, right: finite('3'), context,
} });
// whole.value.number = { category: 'exactNumber', coefficient: '1', exponent: '0' }

const rounded = evaluate({ operation: 'quantize', input: {
  value: third.value, context, policy: {
    increment: { category: 'exactNumber', coefficient: '1', exponent: '-2' },
    rounding: 'half-even',
  },
} });
// rounded.value = { number: { category: 'exactNumber', coefficient: '33',
//                            exponent: '-2' }, history: 'approximation-declared' }
// rounded.metadata.evaluation = 'rounded-for-operands'

const output = evaluate({ operation: 'materialize', input: {
  value: rounded.value, context, policy: { family: 'decimal' },
} });
// output.value.number = { category: 'finiteNumber', value: '0.33' }
// output.value.history = 'approximation-declared'
// output.metadata.evaluation = 'exact-for-operands'
```

Check `outcome` before using `value`. Diagnostics carry `reason` and
`context: { stage, path }` and never produce a value automatically. Both `0/0`
and nonzero division by zero produce `division_by_zero`. This profile does not
produce NaN or infinity. Invalid trusted resource settings throw a harness/API
error, separately from operation diagnostics.

Derived coefficients and exponents are canonical integer text; rational values
mean `coefficient × 10^exponent / denominator`. Denominators are positive,
greater than one, coprime to ten and reduced against the coefficient. Coefficients
have no trailing zero; zero is the finite pair `0, 0`. Thus one sixth is
`5, -1, 3`. Noncanonical incoming descriptors are rejected. Finite decimal results
use `exactNumber`. Derived bundles require the history marker; authored
`finiteNumber` bundles may omit it, meaning `none-declared`.

The seven explicit rounding modes are `half-even`, `half-away-from-zero`,
`half-toward-zero`, `toward-zero`, `away-from-zero`, `floor` and `ceiling`.
There is no default mode. The positive normalized finite increment defines a
grid through zero; it has no history marker. Quantization changes history to
`approximation-declared` if the numerical value changes. All operations preserve
previously declared approximation, including cancellation to zero. Current
evaluation metadata describes this operation only. No history is inferred from
authored spelling.

Materialization requires `integer`, `decimal` or `exponent` and preserves the
exact value. A nonterminating rational fails with `unrepresentable_result`;
fractional-to-integer conversion also fails. Quantize explicitly first if needed.
Exponent output uses one leading mantissa digit (`1.25e-1`), as specified by this
new profile; the frozen finite profile retains its own representation rules.
Calculated zero is unsigned; materialization may request `zeroSign: 'negative'`.
The result envelope carries history separately from the Number. Applications
choose how to preserve this metadata when saving documents; no document
annotation or schema validation is introduced here.

## Entry points and limits

JavaScript exports `evaluateRationalArithmeticText(text, options)`,
`evaluateRationalArithmeticStructuredJson(request, options)` and the alias
`evaluateRationalArithmetic(request, options)`. Trusted options contain only
`resourceLimits`, an object of nonnegative safe integers. Python independently
implements `evaluate_rational_arithmetic_text(text, resource_limits=...)`,
`evaluate_rational_arithmetic_structured_json` and `evaluate_rational_arithmetic`
in `implementations/python/rational_arithmetic.py`, using standard-library
integer arithmetic without changing process-wide integer conversion limits.

Text ingress preserves exact JSON tokens and rejects duplicate keys. Structured
ingress accepts JSON-compatible host values, serializes them under byte/depth
guards and applies the same operation contract. Shared subtrees count toward
expanded logical JSON bytes; cycles are rejected. Use text ingress when exact
JSON representation matters. Unsupported native objects or nonfinite host
numbers raise an API error. Accessors/proxies/custom container subclasses are not
an untrusted-object sandbox. JavaScript enumerates an object's keys before
serializing its children; the byte limit does not bound that enumeration.

Default limits are 16,384 UTF-8 logical request bytes, depth 32, 1,024 numeric
characters per operand, 512 coefficient digits, 512 denominator digits,
exponent magnitude 1,000,000, workspace estimate 4,096 digits and 1,024 output
characters. Exact cancellation precedes the prescribed workspace estimates.
Compact on-grid and sub-unit quantization avoid expanding huge powers of ten.
Limits apply per operation; applications manage chain budgets. Compact result
size and materialized output size are separate. Capacities do not promise their
Cartesian product or a machine-time/memory bound.

The STDIO adapters admit the shared CTS envelope and then apply logical-request
limits. Structured fixtures retain original JSON numeric token spellings, including
tokens beyond host floating-point range; they do not become native Infinity or
lose bytes through host rounding. Reading/parsing that outer envelope is outside those limits; adapters are
test tools, not an untrusted network transport. Null, Boolean, fractional or
unknown resource settings are harness errors with nonzero exit and no result.

## Snapshot and working verification

The frozen source/schema are under
`resources/aeonic-operations/v1/snapshots/0.2/` in `aeonite-specs`. The shared CTS
manifest `aeonic-rational-arithmetic-cts.v1.snapshot-0.2.json` is the default
target. Install the
shared runner requirements as described in the main README, then run:

```sh
npm test
npm run cts:rational-arithmetic
npm run cts:rational-arithmetic:python
python3 scripts/calibrate-rational-capacity.py --sut 'node scripts/rational-arithmetic-cts-adapter.mjs'
python3 scripts/calibrate-rational-capacity.py --sut 'python3 implementations/python/rational_arithmetic.py'
```

`AEONIC_CTS_ROOT`/`AEONIC_SPECS_ROOT` or `--cts-root`/`--specs-root` select
authority worktrees. The driver defaults its SUT working directory to this
repository and forwards other shared-runner arguments, including `--report`.
[Snapshot evidence](../conformance/rational-claims.json) records exact authority,
runner and implementation fingerprints, selected limits and reports. Each of the
JavaScript, Python 3.9 and Python 3.14 semantic reports passes 514 executions and
606 assertions; each separate default-capacity report passes 17 probes. Required
CI pins the snapshot dependencies on Node 20/Python 3.9 and Node 24/Python 3.14.

Use `npm run cts:rational-arithmetic:next` or
`npm run cts:rational-arithmetic:python:next` for the mutable snapshot 0.3 target;
a separate advisory job follows development authorities. Artifact-only `--check`
executes no SUT and cannot establish a stable claim, even for frozen artifacts.
Historical [working evidence](../conformance/rational-working.json) retains its
original mutable target, authority revisions and implementation fingerprints; it
is not current frozen-target evidence. Existing finite/comparison claims remain
independent, and the convenience API is application composition outside the
operation result contract.
