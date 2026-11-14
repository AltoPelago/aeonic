# Calculate and materialize in one call

The application convenience API composes the existing operations. It is separate
from their frozen operation result contracts and introduces no default rounding,
profile fallback, schema validation or changed engine semantics.

```js
import {
  evaluateArithmeticAndMaterialize,
  evaluateRationalArithmeticAndMaterialize,
} from '@altopelago/aeonic/convenience';

const number = value => ({ number: { category: 'finiteNumber', value } });
const sum = evaluateArithmeticAndMaterialize({
  operation: 'add', input: { left: number('0.1'), right: number('0.2') },
}, { family: 'decimal' });
// sum.value = { number: { category: 'finiteNumber', value: '0.3' },
//               history: 'none-declared' }

const rounded = evaluateRationalArithmeticAndMaterialize({
  operation: 'divide', input: {
    left: number('1'), right: number('3'),
    context: { profile: 'aeonic.operations.arithmetic.rational.v1' },
  },
}, {
  family: 'decimal',
  quantize: {
    increment: { category: 'exactNumber', coefficient: '1', exponent: '-2' },
    rounding: 'half-even',
  },
});
// rounded.value.number.value === '0.33'
// rounded.value.history === 'approximation-declared'
```

The finite helper uses the existing finite profile/default. The rational helper
requires that profile explicitly in the original request, exactly as its owning
API does. Each first request is passed directly to that API; its operation,
validation and policy precedence remain unchanged. All operations admitted by
the selected API can be composed, including quantize or materialize themselves.
Normal calculation requests are the useful starting point.

The second argument is an output policy object with an own `family` property:
`integer`, `decimal` or `exponent`. `zeroSign` remains optional. A missing output
object/family is a host `TypeError`; invalid trusted engine options also remain
API errors. Other output policy validation is delegated to the operation that
executes it, after any preceding successful steps. Unknown fields are not ignored.

Only the rational helper recognizes an optional `quantize` policy. Its exact
increment and rounding mode are mandatory, with the same seven supported modes
and policy validation as the existing quantize operation. The finite helper
does not enable rational operations or rounding; a `quantize` output field is
rejected by its materialization policy validator. No profile is silently changed.

Steps execute in order: calculation, optional explicit quantization, then
materialization. The resolved calculation profile is supplied as context for
later steps; explicit profile overrides in their policies are validated normally.
Without quantization, `1/3` cannot become a finite Number, and fractional values
cannot become integers through implicit rounding.

Successful results contain the materialized value/history bundle and a
`metadata.steps` array. Each entry has `step` and its original operation
`metadata`, including evaluation and effective policy:

```js
rounded.metadata.steps.map(({ step, metadata }) => ({
  step,
  evaluation: metadata.evaluation,
  policy: metadata.effectivePolicy,
}));
```

For rounded thirds, these evaluation markers are `exact-for-operands`,
`rounded-for-operands`, and `exact-for-operands`. Keeping the complete step
metadata avoids implying that an exact materialization undid prior rounding.
The final history marker remains attached, including through cancellation/zero.

A failed operation stops the composition immediately. The original diagnostic
is returned with one added `step` field (`calculation`, `quantization`, or
`materialization`). Its reason, optional message and context are preserved.
Context paths/stages refer to that step's logical operation request. There is
no value, partial intermediate value, successful-step metadata or automatic null
in a failed result. Check `outcome` before accessing `value`.

The text variants `evaluateArithmeticAndMaterializeText` and
`evaluateRationalArithmeticAndMaterializeText` accept the original calculation
JSON text as their first argument and the same output object as the second.
They forward that text unchanged, retaining duplicate-key/byte/depth admission.
Subsequent requests are constructed native API calls. Thus finite byte guards
apply at the original text ingress; native depth/operand/workspace/output guards
apply to its constructed steps. Rational native calls use structured JSON
admission as usual. The same trusted options are supplied independently to every
operation; these helpers add no whole-chain budget or native-object sandbox.

Python 3.9+ exposes `evaluate_arithmetic_and_materialize`,
`evaluate_rational_arithmetic_and_materialize` and their `_text` variants in
`implementations/python/convenience.py`. Arguments are `(request, output,
resource_limits=...)`, with the final argument optional. They independently
compose the existing Python APIs and return the same result shape.

The local playground offers **Result mode → Calculate and materialize** in both
arithmetic capabilities, with explicit output family/sign. Rational mode also
offers **Quantize before Number output**. Request JSON mode has a separate
output-policy editor; both drafts remain independent of the composer. The
playground bounds this configuration to 16 KiB/depth 8, within its total 256 KiB
request budget. These are playground transport controls, not new engine settings.

Existing operation entry points, CTS lanes, snapshot claims and exact chaining
remain available unchanged. The convenience API is working application tooling,
not a new immutable conformance claim or package release.
