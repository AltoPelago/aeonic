# String operations

The working `StringOperations` capability uses `aeon.string.scalar.v1` by default.
It targets the mutable string contract and makes no stable conformance claim.

## Try it

Run JavaScript from the repository root with Node 20 or later.

```js
import { stringOperation } from '@altopelago/aeonic/string';
const text = { category: 'string', value: 'A😀B' };
const index = { category: 'finiteNumber', value: '1.0' };
console.log(stringOperation('charAt', [text, index]));
```

With `implementations/python` on PYTHONPATH, Python 3.9 or later accepts the same descriptors.

```python
from string_operations import string_operation
text = {"category": "string", "value": "A😀B"}
index = {"category": "finiteNumber", "value": "1.0"}
print(string_operation("charAt", [text, index]))
```

Both return a result equivalent to the following JSON.

```json
{"outcome":"value","operation":"charAt","value":{"category":"string","value":"😀"},"work":"4"}
```

Use the returned `value` as a new operand. Diagnostics carry `reason`, `stage`
and `work` with no value. For example, index 3 produces `index_out_of_range`.

## Operations

All positions count Unicode scalars from zero. A negative position counts
back from the end. An emoji can occupy one position, while a letter followed
by a combining accent occupies two.

- `length(text)` returns a finiteNumber with the count as decimal text.
- `charAt(text, index)` returns one scalar as a string.
- `slice(text, start, end?)` includes start and excludes end. Positions clamp
  to the string bounds. Omitting end selects the remainder.
- `concat(first, second, ...)` joins at least two strings without coercion.
- `contains(text, needle)` returns a Boolean. Matching is literal and
  case-sensitive across newlines. An empty needle always matches.
- `trim(text)` removes Unicode 16.0.0 White_Space from both edges. Pass
  `{"mode":"start"}`, `{"mode":"end"}` or `{"mode":"both"}` as the third
  argument to the operation helper to select edges. U+FEFF stays intact.

Indices must be exact integers. A finiteNumber descriptor or a numerical
bundle such as `{"number":{"category":"exactNumber","coefficient":"-1","exponent":"0"},"history":"none-declared"}`
can supply an index. Nonintegral positions give `invalid_index`. No operation
normalizes text, applies locale rules or interprets regular expressions.

## Requests and limits

Use `evaluateString` / `evaluate_string` with plain JSON data or
`evaluateStringText` / `evaluate_string_text` with strict JSON text.
Use the text entry point when member order or duplicate keys matter.
Native JavaScript objects have their own key enumeration order and hidden
properties are audited after enumerable fields. Use plain records and dense
arrays, with no accessors, proxies or host objects. Python requires built-in
types. JSON numbers are invalid in requests. Use numerical descriptors.

```json
{"binding":"aeonic.operations.string.v1","operation":"slice","input":{"operands":[{"category":"string","value":"A😀B"},{"category":"finiteNumber","value":"-2"}]},"policy":{"profile":"aeon.string.scalar.v1"}}
```

JavaScript accepts a trailing options object. Python uses keyword arguments.
Create a reusable context with `createStringContext({resourceLimits:{stringWork:100}})`
or `StringContext(resource_limits={"stringWork":100})`. Use `evaluate` and
`evaluateText` (Python `evaluate_text`) with optional per-call limit overrides.
An empty capabilities list disables this capability. Invalid host settings
raise TypeError. The exported `LIMITS` gives all defaults. Each call charges
one plus the total input string scalar count after the work guard passes.
A later bounds or output failure keeps that charge.

## Working checks

The [workflow](../.github/workflows/string.yml) pins the Specs and CTS
revisions and checks both providers against the same 181 cases. Set
`AEONIC_SPECS_ROOT` and `AEONIC_CTS_ROOT` to those checkouts, install
the CTS runner requirements and run `npm run cts:string` and
`npm run cts:string:python`. Shared package and playground files also appear
in temporal source fingerprints. Updates to these files leave the earlier
temporal execution reports and their dates unchanged.

### Native JavaScript boundary

Supply plain objects and dense arrays. JavaScript has no general predicate
for private fields or host slots after prototype replacement. The provider
checks descriptors, known host brands and cloneability after admission.
With a raised depth limit beyond the platform clone stack, only the
iterative descriptor and brand checks are available. For a strict portable
data boundary, use JSON text. Native handles and class instances are outside
the supported input model.
