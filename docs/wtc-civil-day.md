# Named-zone civil-day shifts

This is the [working civil-day binding](https://github.com/aeonite-org/aeonite-specs/blob/0bf63a08256754b9303afa8ffbca31405db27c5c/sources/aes/v1/aeonic-temporal-wtc-civil-day-v1.aeon).
Its single capability is `Aeonic.Operations.Temporal.WTC.CivilDayShift`.
It has no frozen qualification. The earlier Python experiment in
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

## Reproduce the mutable checks

Use the merged [CTS revision](https://github.com/aeonite-org/aeonite-cts/tree/4cb36c4d56e6892d75759997a3937d89b81dcc6d)
at `.cts` and the Specs revision above at `.specs`. Install the runner's
`requirements-aeonic-operations.txt`. From the repository root run

```sh
for sut in 'node scripts/civil-day-cts.mjs' 'python3 scripts/civil-day-cts.py'; do
  python3 .cts/runners/run_aeonic_temporal_wtc_civil_day.py --specs-root .specs --sut "$sut"
done
```

The CI job also runs four separate handoffs from each provider to the Python
Sun-dial resolver using the pinned 2025b archive and zic. Resolver imports
are guarded in fresh shift adapter processes. Consult the actual dependency
paths as well as these checks when auditing absence of lookups. A passing
protocol run alone establishes no native qualification.
