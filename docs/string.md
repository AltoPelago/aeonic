# String operations

JavaScript and Python implement all six `StringOperations` operations under
the default profile `aeon.string.scalar.v1` in [snapshot 0.1](https://github.com/aeonite-org/aeonite-specs/blob/29dfe6444c4db43d671560db6189fd5a9a37b7a9/docs/aeonic-string-snapshot-0.1.md).
The [schema](../resources/string/string-contract.schema.json) and
[limits](../resources/string/string-resource-defaults.json) are exact frozen copies.
Run `npm run playground` and choose **Strings** to compare the providers.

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

## Verify the providers

Set `AEONIC_SPECS_ROOT` and `AEONIC_CTS_ROOT` to checkouts of the commits
in the [workflow](../.github/workflows/string.yml). Install the runner dependencies
from `runners/requirements-aeonic-operations.txt` in the CTS checkout.
From Aeonic, run the following commands for frozen 0.1.

```sh
npm run cts:string
npm run cts:string:python
```

Frozen execution checks the pinned CTS runner before dispatch. To exercise
working 0.2 separately, use the following commands with the same checkouts.

```sh
npm run cts:string -- --next
npm run cts:string:python -- --next
```

Each recorded run covers 181 cases. Only the frozen reports set
`frozen_artifact_execution`. The runner always leaves `stable_conformance_claim`
false because it can only observe protocol responses. The
[Aeonic qualification](../conformance/string-claims.json) binds the frozen
results to actual provider sources, independent review and native regression
tests. The working reports record the selected revisions only. Updating
shared documentation fingerprints leaves prior temporal reports unchanged.

## Native JavaScript boundary

Supply plain objects and dense arrays. JavaScript has no general predicate
for private fields or host slots after prototype replacement. The provider
checks descriptors and known host brands, then tests cloneability in
child-first order so deep inputs can share previously checked children. For a strict portable
data boundary, use JSON text. Native handles and class instances are outside
the supported input model.
