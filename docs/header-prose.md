# Prose operands

For the revised typed comparison and string APIs import `evaluateComparison` and `evaluateString` from `src/header-prose.js`, or `evaluate_comparison` and `evaluate_string` from `implementations/python/header_prose.py`. Use `target: 'header-prose'` or `target="header-prose"` with the existing list APIs. These are source entry points for this candidate. The published comparison and string snapshots keep their original source identities.

```js
import { evaluateString } from './src/header-prose.js';
const request = {
  binding: 'aeonic.operations.string.v1',
  operation: 'concat',
  input: { operands: [
    { category: 'prose', value: 'A paragraph' },
    { category: 'string', value: '\n' },
  ] },
};
const result = evaluateString(request);
// result.value is { category: 'string', value: 'A paragraph\n' }
```

The typed APIs run admission on the original request before using a temporary string-domain view. They preserve the operands, compare text exactly, keep symbols distinct and charge the original request budgets. Invalid prose is an operand error even when nested in an unselected list occurrence. List operations that return an occurrence retain its category and metadata. A string operation never constructs new prose implicitly. Call the owning language's explicit constructor for that step.

Set `CTS_ROOT` and `AEONITE_SPECS_ROOT` to the matching repository roots. Run both implementations separately from this repository.

```sh
for lane in aeonic-comparison aeonic-string aeonic-list
do
    python3 -B "$CTS_ROOT/runners/run_downstream.py" --specs-root "$AEONITE_SPECS_ROOT" --lane "$lane" --sut node scripts/header-prose-cts.mjs
    python3 -B "$CTS_ROOT/runners/run_downstream.py" --specs-root "$AEONITE_SPECS_ROOT" --lane "$lane" --sut python3 -B implementations/python/header_prose_cts.py
done
```
