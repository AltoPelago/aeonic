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

## Explicit 0.3 snapshot selection

The same two adapters support the opt-in 0.3 snapshots. Keep the specification
root on the revision named in the manifest. No implementation claim follows
from artifact verification alone.

```sh
for lane in aeonic-comparison aeonic-string aeonic-list
do
    family="$lane"
    if [ "$lane" = aeonic-comparison ]; then family=aeonic-operations; fi
    snapshot="${family}-cts-v1-snapshot-0.3"
    python3 -B "$CTS_ROOT/runners/run_downstream.py" --specs-root "$AEONITE_SPECS_ROOT" --lane "$lane" --snapshot "$snapshot" --sut node scripts/header-prose-cts.mjs
    python3 -B "$CTS_ROOT/runners/run_downstream.py" --specs-root "$AEONITE_SPECS_ROOT" --lane "$lane" --snapshot "$snapshot" --sut python3 -B implementations/python/header_prose_cts.py
done
```

For the separate declared symbol order capability add `--optional` before
`--sut` on the comparison lane. The baseline also verifies that an engine
configured without this capability rejects unavailable policy requests in the
specified order.

Each exchange returns the case identity and a complete observation. An operation
diagnostic is an observed result. An adapter or transport failure fails the run.

- `evaluate` retains the typed header/prose operation and its observed operands.
- `contract` observes the operation result directly, including work and metadata
  where defined. Request text is passed to the text API. A `structuredJson`
  fixture restores a logical request with a non-scalar UTF-16 unit before
  structured admission. Only the comparison diagnostic's optional human
  message is omitted.
- `capacity` expands explicitly bounded runs of Unicode scalars, right padding
  in ASCII spaces or a registry of named orders before admission. Registry
  entries use zero-based `domain.i` names and version `1`.
- `order-table` returns every ordered pair in row-major order, first `compare`
  then `equal` for each pair. The expected matrix specifies exact typed outcomes
  including effective policy.
- `list-laws` evaluates ten connected requests. A zero-based `step` operand
  uses the observed value from that earlier operation. The sequence checks
  double reversal, full slicing, concatenated length and reverse indexing.
