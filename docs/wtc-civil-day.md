# Named-zone civil-day shifts

This is the [unpublished civil-day snapshot 0.1](https://github.com/aeonite-org/aeonite-specs/blob/b18246ef915f5e7a58efe7aeac5b29dd5f4a4112/resources/aeonic-operations/v1/snapshots/0.1/aeonic-temporal-wtc-civil-day-v1.aeon).
Its single capability is `Aeonic.Operations.Temporal.WTC.CivilDayShift`.
See the [source-bound claim](../conformance/wtc-civil-day-claims.json). The earlier Python experiment in
`temporal_wtc_civil_day.py` keeps its own two-argument API.

Move the Gregorian date and keep the local clock spelling, including up to
nine fractional digits. The example produces
`2025-10-05T02:30:00.2500&Australia/Melbourne` even though the local clock
skips that reading. The shift never consults zone data. Pass the exact
`derivedClaim` to a [separate assessment](temporal-wtc-binding.md) to check it.

## JavaScript

```js
import { BINDING, PROFILE, shiftCivilDay } from '@altopelago/aeonic/temporal-wtc-civil-day';

const claim = { datatype: 'wtc', text: '2025-10-04T02:30:00.2500+10:00&Australia/Melbourne' };
const request = { binding: BINDING, operation: 'shiftCivilDay', input: { claim },
  policy: { profile: PROFILE, count: '1' } };
console.log(shiftCivilDay(request));
```

## Python

Run from `implementations/python` or add it to the Python module path.

```python
from wtc_civil_day import BINDING, PROFILE, shift_civil_day

claim = dict(datatype="wtc", text="2025-10-04T02:30:00.2500+10:00&Australia/Melbourne")
request = dict(binding=BINDING, operation="shiftCivilDay", input=dict(claim=claim),
               policy=dict(profile=PROFILE, count="1"))
print(shift_civil_day(request))
```

## Admission and results

Use plain JSON data with scalar Unicode and no numeric values. Native objects
must use ordinary enumerable data properties or null prototypes in JavaScript
and exact built-in types in Python. Arrays must be dense. Use
`shiftCivilDayText` or `shift_civil_day_text` for JSON strings or UTF-8
bytes when duplicate keys and original member order matter.
Host object enumeration, the raw buffer, decoding and JSON syntax processing
are separate from logical traversal. Raw input has a separate byte cap.
JavaScript checks enumerable members incrementally before auditing hidden
keys. Reflection returns hidden keys in bulk, so the host cost of rejecting
objects with many symbols or non-enumerable fields can scale with their
width. Only pass ordinary application data at the native boundary. Prefer
bounded UTF-8 input for external callers. After descriptor and budget checks,
the native binding snapshots the admitted graph with structuredClone.
Proxy behavior and arbitrary host objects are outside this guarantee.

Select the profile in each request or create a reusable context using
`createCivilDayContext({profile: PROFILE, resourceLimits: {calendarWork: 1}})`
or `CivilDayContext(profile=PROFILE, resource_limits={"calendarWork": 1})`.
Use the same functions as methods. An explicit request profile takes priority.
An optional second argument to each method overrides individual limits for
that call. See the exported `LIMITS` for defaults. Each limit accepts integers
from 0 through 2147483647. Invalid host settings raise TypeError.
Only trusted callers should adjust these budgets. They do not guarantee host
memory or execution time for arbitrary settings.

Supply canonical integer text on every call. The complete date must stay
within 0001–9999. Supply the clock through ordinary seconds and an eligible
named zone. A Z anchor needs explicit projection first. Every shift,
including zero, validates the input and spends one calendar unit once
admitted. Zero preserves the entire claim. Other counts omit known offsets,
preserve explicit `-00:00` and keep absent offsets absent. An inverse shift
cannot recover a removed offset.

Check `outcome` before chaining. Only `derived` has a `derivedClaim`.
A diagnostic carries the failure reason, stage, location and work count.
An eligible original claim is echoed if the diagnostic fits 4096 bytes.
No step transfers an assessment, authorization or receipt.

## Reproduce the qualification

Use the [CTS commit](https://github.com/aeonite-org/aeonite-cts/tree/782b6cd9fddc3d976ce29d02776d0be5e5d64410)
at `.cts` and the Specs commit above at `.specs`. Install the runner
dependencies in your active Python environment. Run from the Aeonic root.

```sh
python3 -m pip install -r .cts/runners/requirements-aeonic-operations.txt
export AEONIC_CTS_ROOT="$PWD/.cts" AEONIC_SPECS_ROOT="$PWD/.specs"
npm run cts:wtc:civil-day
npm run cts:wtc:civil-day:python
npm run cts:wtc:civil-day:next
npm run cts:wtc:civil-day:python:next
```

The first two commands select frozen 0.1. The driver checks the dispatcher
digest because older dispatchers selected the working suite by default.
The last two explicitly select mutable 0.2. Each runs 113 programs with
119 calls, including chained shifts and zero-day controls. Use
`--cts-root` and `--specs-root` after `npm run <script> --` to override the
environment. The separate Sun-dial binding uses different dependency pins.

For the four optional integration programs append `-- --integration` to
any of the npm commands. Each program passes the actual returned claim
to Python Sun-dial with the pinned IANA 2025b archive and requires zic.
These handoffs are separate from shift qualification. The playground uses
synthetic rules.

The claim combines independently reviewed engine and adapter sources,
native controls and genuine frozen executions. The JavaScript and Python
adapters observe unexpected timezone access during shift tests. Raw reports
cannot verify provider identity or independently grant conformance.
