# Named-zone elapsed arithmetic

Use the working `aeon.wtc.elapsed.v1` profile for continuous SI seconds. The
single ElapsedArithmetic capability includes shift and left-minus-right
difference. The [owning contract](https://github.com/aeonite-org/aeonite-specs/blob/f01b7acf24e444a8cc1392dcd486bf7dd3c4ab3c/sources/aes/v1/aeonic-temporal-wtc-elapsed-v1.aeon)
and [CTS](https://github.com/aeonite-org/aeonite-cts/tree/1c48306c727af7beaf2be1c95049e4ca84f7f20a/cts/aeonic-temporal-wtc-elapsed/v1)
are mutable. No stable claim. The three wtc-elapsed JSON files in resources/wtc
are verbatim copies from that Specs revision.

Run `npm run playground`, open WTC and select **A 23-hour calendar day**.
Subtracting the two noons gives 828 × 10² SI seconds. Try **Into an inserted
second** and choose its result as the next first operand. The demo uses a
fictional 2024 mapping with a positive adjustment on July 1 and a negative
adjustment on December 1. Production callers supply their own verified data.

## JavaScript

Run from the repository root with Node 20+ in module mode.

```js
import { readFileSync } from 'node:fs';
import { createWtcTransitionAuthority } from '@altopelago/aeonic/temporal-wtc';
import { createElapsedContext, PROFILE } from '@altopelago/aeonic/temporal-wtc-elapsed';
const authority = createWtcTransitionAuthority({
  artifact: readFileSync('resources/wtc/demo-authority.json'),
  expectedDigest: 'b59138db9ab45dab1e0d666fec85085c9a2a5b5242b363ecf9771f16d85ec017'
});
const ctx = createElapsedContext({
  authority, profile: PROFILE, mapping: readFileSync('resources/wtc/demo-elapsed.json'),
  pin: {authority:'demo:synthetic', release:'1', sha256:'51531c0dffb541c6980109a418fc0203c52daf38d010464e0eca5d3d6ce6bf6d'}
});
const start = {datatype:'wtc', text:'2024-06-30T23:59:59Z&Etc/UTC'};
const shift = ctx.shiftElapsed(start, {number:{category:'finiteNumber',value:'1'}});
if (shift.handle) {
  console.log(shift.result.value.current);
  console.log(ctx.differenceElapsed(shift.result.value, start, {}, {handles:{left:shift.handle}}).result);
}
```

## Python

Run from the root with `PYTHONPATH=implementations/python` on Python 3.9+.

```python
from pathlib import Path
from wtc_authority import create_wtc_transition_authority
from wtc_elapsed import create_elapsed_context, PROFILE
data = Path("resources/wtc")
authority = create_wtc_transition_authority(
    artifact=(data/"demo-authority.json").read_bytes(),
    expected_digest="b59138db9ab45dab1e0d666fec85085c9a2a5b5242b363ecf9771f16d85ec017")
ctx = create_elapsed_context(
    authority=authority, profile=PROFILE, mapping=(data/"demo-elapsed.json").read_bytes(),
    pin=dict(authority="demo:synthetic", release="1",
             sha256="51531c0dffb541c6980109a418fc0203c52daf38d010464e0eca5d3d6ce6bf6d"))
start = dict(datatype="wtc", text="2024-06-30T23:59:59Z&Etc/UTC")
shift = ctx.shift_elapsed(start, dict(number=dict(category="finiteNumber",value="1")))
if shift.handle:
    print(shift.result["value"]["current"])
    print(ctx.difference_elapsed(shift.result["value"], start, handles={"left":shift.handle}).result)
```

## Contract boundaries

- Call evaluate(request) or evaluateText(json) in JS and evaluate(request)
  or evaluate(json, text=True) in Python. Native data uses the civil-day
  admission rules and the same documented host limitations. Prefer strict
  JSON for untrusted input. Host settings and callbacks must be trusted.
- Both providers are synchronous. Supply a pinned UTC mapping or verifyMapping
  (Python verify_mapping) receiving canonical envelope text (UTF-8 bytes
  in Python) and returning an object with Boolean verified. Register only
  whole-second timezone resolvers. External adapters must guarantee that grid.
  Per-call resolvers and handles use the keys source, left or right.
- Profile selection is explicit. Policy is the third JS argument or Python
  policy keyword. Choose earlier or later via disambiguation, or set gap to
  an action such as nextValid with fractionScale text. These settings apply
  to local operands. Supply a known numeric offset to use conflictAuthority.
  An established instant keeps its occurrence.
- The handle is separate from result. Share trustStore (trust_store) across
  compatible contexts. Portable evidence requires an explicit verify callback
  bound to the record and evidence, returning a closed verified Boolean
  response. A changed authority additionally requires reassess true. The
  authority histories remain separate. No system timezone or network fallback.
- Operation settings go in the fourth JS argument or Python keywords.
  resourceLimits (resource_limits) may vary up to capacity. The default
  capacity equals the copied operation limits. Configuration limits are
  independent. Cancellation and monotonic deadlines in milliseconds are
  cooperative at checkpoints. They cannot interrupt trusted synchronous code.
- Use complete ordinary-second claims with a named zone. Authored fractions
  stop at nine digits. Exact derived positions can carry more. Inserted
  seconds retain the preceding whole reading plus an explicit leap marker.
  Supply a finite or normalized decimal duration, quantizing rationals first.
  Differences return a duration bundle in value. No automatic materialization.
  Diagnostics carry work and no result value.

See [.github/workflows/elapsed.yml](../.github/workflows/elapsed.yml) for
the pinned commands. The adapters use only trusted synthetic test controls.
