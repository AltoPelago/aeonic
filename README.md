# Aeonic

See [prose operands](docs/header-prose.md) for the revised comparison, string and list entry points.

Aeonic provides JavaScript and Python implementations of portable value
operations. Compare large numbers, calculate with exact decimals and fractions,
or shift a civil date using explicit rules. You can use these operations on
structured values without parsing an AEON document or running a query engine.

**Source preview.** Run the code from this checkout. The npm package is
marked private and no npm or PyPI installation is required. Each operation
profile has its own compatibility target. A frozen test target fixes the
behaviour being checked while the wider specification can still evolve.

Try [list operations](docs/list.md) in JavaScript, Python or the local playground. This target is mutable.

Explore [string operations snapshot 0.1](docs/string.md) in JavaScript, Python or the local playground.

## Try exact arithmetic

From the repository root, run either example. Both add the same decimal
values and print `0.3`. The operands are text so the host language never
rounds them to binary floating point. The sum stays exact until you choose
an output representation with `materialize`.

### JavaScript · Node.js 20+

```sh
node --input-type=module <<'JS'
import { evaluateArithmetic } from './src/arithmetic.js';

const number = value => ({ number: { category: 'finiteNumber', value } });
const sum = evaluateArithmetic({
  operation: 'add', input: { left: number('0.1'), right: number('0.2') },
});
const result = evaluateArithmetic({
  operation: 'materialize', input: { value: sum.value, policy: { family: 'decimal' } },
});
console.log(result.value.number.value);
JS
```

### Python · 3.9+

```sh
PYTHONPATH=implementations/python python3 - <<'PY'
from arithmetic import evaluate_arithmetic

def number(value):
    return {"number": {"category": "finiteNumber", "value": value}}

total = evaluate_arithmetic({
    "operation": "add", "input": {"left": number("0.1"), "right": number("0.2")},
})
result = evaluate_arithmetic({
    "operation": "materialize", "input": {"value": total["value"], "policy": {"family": "decimal"}},
})
print(result["value"]["number"]["value"])
PY
```

For application inputs, check that `outcome` is `value` before reusing a
result. A failed operation returns a diagnostic. Pass the complete value
bundle to subsequent operations to preserve its approximation history.

For an interactive comparison, run `npm run playground` and open the
[local playground](http://127.0.0.1:4176/tools/playground/). It runs from
source without a build step. See the [playground guide](tools/playground/README.md)
for example requests and Python support.

## Choose an operation

| Task | Start here |
| --- | --- |
| Count, index, slice, join, search or trim strings | [String operations](docs/string.md) |
| Compare numbers, strings, Booleans and symbols | [Comparison](docs/profiles.md#comparison-snapshot-01) |
| Add, subtract, multiply and select an output format | [Exact arithmetic](docs/profiles.md#exact-arithmetic-and-convenience-api) and [combined API](docs/convenience.md) |
| Divide exactly or choose a rounding rule | [Rational arithmetic](docs/rational-arithmetic.md) |
| Work with civil dates and times | [Dates](docs/temporal-civil-date.md), [clocks](docs/temporal-civil-clock.md), [date-times](docs/temporal-civil-datetime.md) and [anchoring](docs/temporal-civil-anchor.md) |
| Calculate in a known offset frame | [Coordinates](docs/temporal-known-offset.md), [arithmetic](docs/temporal-known-offset-arithmetic.md) and [materialization](docs/temporal-known-offset-materialization.md) |

[Portable WTC binding](docs/temporal-wtc-binding.md) provides JavaScript and Python Resolution, explicit Gap Materialization and Export under snapshot 0.1 of the Sun-dial binding. It uses explicitly verified authority/provider inputs, immutable native handles and receipts, exact output and bounded logical work. Try its dedicated WTC page in the local playground. The [source-bound frozen claim](conformance/wtc-claims.json) is separate from raw protocol reports; mutable next is explicit.

[Named-zone civil-day shifts](docs/wtc-civil-day.md) are available in JavaScript and Python under [civil-day snapshot 0.1](conformance/wtc-civil-day-claims.json). Try **Shift into a gap** on the WTC playground, then assess the returned wall reading.

[Elapsed arithmetic](docs/wtc-elapsed.md) adopts frozen snapshot 0.1 in JavaScript and Python. Try **A 23-hour calendar day** on the WTC playground.
[Exact elapsed materialization](docs/wtc-elapsed-materialization.md) adds local and UTC WTC output under its own frozen 0.1 profile.

**Earlier experiments, Python only.** [WTC named-zone resolution and civil-day shifts](docs/temporal-wtc-zone-resolution.md)
explore how local times behave around zone transitions. These experiments
are separate from the frozen profiles above.

## How Aeonic fits into Aeonite

AEON describes how to represent values. Aeonic implements rules for operating
on them. For example, two readers can preserve the spellings `1` and `1.0`
while an exact numerical comparison returns `equal`.

- [Aeonite specifications](https://github.com/aeonite-org/aeonite-specs) define the operation contracts and schemas.
- [Aeonite conformance test suite (CTS)](https://github.com/aeonite-org/aeonite-cts) supplies shared fixtures and runners. Other languages can implement the same profiles independently.
- This repository provides executable examples, two implementations and [profile-specific evidence](conformance/README.md).
- [SANSA](https://github.com/AltoPelago/sansa) addresses and queries data. Its own operation entry points can target the same contracts. Applications can also call Aeonic directly.

## Verification

Run the local tests from this checkout with Node.js 20+ and Python 3.9+.
Playground tests start a loopback HTTP server.

```sh
npm test
python3 -m unittest discover -s implementations/python
```

The external CTS checks also need the public specification and fixture
repositories. For example, to verify comparison snapshot 0.1, start in an
empty directory and use these pinned inputs.

```sh
git clone https://github.com/AltoPelago/aeonic.git altopelago/aeonic
git clone https://github.com/aeonite-org/aeonite-specs.git aeonite-org/aeonite-specs
git clone https://github.com/aeonite-org/aeonite-cts.git aeonite-org/aeonite-cts
git -C aeonite-org/aeonite-specs checkout --detach 8322fecd90d941bf1a5eced2d983b8354e0aa1f9
git -C aeonite-org/aeonite-cts checkout --detach 127c6abe047ef74f54d2c966d191c6f744b13f91
cd altopelago/aeonic
python3 -m venv .venv
. .venv/bin/activate
python3 -m pip install -r ../../aeonite-org/aeonite-cts/runners/requirements-aeonic-operations.txt
npm run cts
npm run cts:python
```

Other profiles pin different revisions. See the [profile guide](docs/profiles.md)
and [workflow definitions](.github/workflows) before switching targets.

## License

[MIT](LICENSE). See [source provenance](NOTICE.md) for the comparator adapted from SANSA.
