# Exact output for a named-zone instant

Use this working capability after [elapsed arithmetic](wtc-elapsed.md).
Run `npm run playground`, open WTC, run **Into an inserted second** and
choose **Materialize this instant**. The synthetic mapping lets you try
`2024-06-30T23:59:60.25+00:00&Etc/UTC` locally or
`2024-06-30T23:59:60.2500Z&Etc/UTC` with UTC and scale 4.
Choose **Shift this instant** to continue from the returned record.
The playground replays earlier steps to recover the matching handle.

## Native calls

Use the same trusted store when constructing both contexts. Supply a list of
approved **pairs** from your trusted configuration. Each entry has
`mappingAuthority` and `timezoneAuthority`, with the complete identity
objects used in the instant's current position. Never build trust by copying
identities out of unverified input. An empty list approves no pair.

These examples take an existing elapsed shift response named `shift`, its
shared trust store and the application's approved pairs.

```js
import {
  createElapsedMaterializationContext, MATERIALIZATION_PROFILE
} from '@altopelago/aeonic/temporal-wtc-elapsed';

const formatter = createElapsedMaterializationContext({
  profile: MATERIALIZATION_PROFILE, allow, trustStore
});
const out = formatter.materializeElapsed(
  shift.result.value, { form: 'local-wtc', fractionScale: 'minimal' },
  { handles: { instant: shift.handle } }
);
if (out.result.outcome === 'value') console.log(out.result.value.literal.text);
else console.error(out.result.reason);
```

```python
from wtc_elapsed import create_elapsed_materialization_context, MATERIALIZATION_PROFILE

formatter = create_elapsed_materialization_context(
    profile=MATERIALIZATION_PROFILE, allow=allow, trust_store=trust_store
)
out = formatter.materialize_elapsed(
    shift.result["value"], policy={"form": "utc-wtc", "fractionScale": "4"},
    handles={"instant": shift.handle},
)
if out.result["outcome"] == "value":
    print(out.result["value"]["literal"]["text"])
else:
    print(out.result["reason"])
```

Each call requires a form and a scale. Choose `local-wtc` for an exact minute
offset (including `+00:00`) or `utc-wtc` for `Z`. Both retain the authored zone
spelling. Use `minimal` or a digit string from `"0"` through `"9"`. Extra places
are zero padded. Loss of precision or an unencodable selected offset or leap
reading gives `unrepresentable_result`. There is no fallback. A positive leap
can render as second 60. Continue with `value.instant` and the separate
`handle` even when authored input cannot admit that literal. The record
retains the original claim, approximation history and previous authorities.

## Portable records and limits

Use `evaluate` for the closed request, or `evaluateText` in JavaScript and
`evaluate(..., text=True)` in Python for JSON text. Supply the profile
`aeon.wtc.elapsed-materialization.v1` in context or policy. See the
[request and response schema](../resources/wtc/wtc-elapsed-materialization-contract.schema.json).
Handles stay outside JSON. An unrecognized or mismatched supplied handle
fails without calling the verifier. Without a handle, configure a trusted
synchronous `verify` callback. It receives an object containing `record` and
`evidence` (a string, empty by default). Return a closed object with a
Boolean `verified` field. Affirm only authenticated records including all
history, leap facts and authority projections. Verification failure never
triggers fresh resolution. Only the current pair needs approval.

[Invocation limits](../resources/wtc/wtc-elapsed-materialization-resource-defaults.json)
apply to the complete input on both paths. An attempted portable verification
costs one unit. A matching handle costs zero. Neither performs mapping or
timezone queries. Output limits cover literal characters and the full portable
envelope. Diagnostics carry no output or new handle. Use the same synchronous
cancellation and monotonic deadline controls as elapsed arithmetic.

## Working conformance

Set AEONIC_SPECS_ROOT and AEONIC_CTS_ROOT to the checkouts pinned in the
[workflow](../.github/workflows/elapsed-materialization.yml). Run
`npm run cts:wtc:elapsed:materialize` and
`npm run cts:wtc:elapsed:materialize:python`. Append `:integration` to each
command to run the arithmetic chains separately. Both targets are mutable.
Their controlled verifiers and synthetic authorities are test fixtures only.
