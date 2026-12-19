# Experimental WTC named-zone resolution

This Python-only experiment resolves a local date and time in a named zone.
A clock reading can occur twice when clocks move back, or fall into a gap
when clocks move forward. The caller supplies the zone rules and chooses
how to handle those cases. The frozen civil and known-offset profiles do
not depend on this resolver.

See the [resolver tests](../implementations/python/test_temporal_wtc.py)
and [civil-day shift tests](../implementations/python/test_temporal_wtc_civil_day.py)
for executable examples. These operations have no frozen conformance claim.

## Python operation

Use `implementations/python/temporal_wtc.py`. `resolve_wtc` receives the
authored literal, a trusted `Authority` with an immutable identity, half-open
coverage dates, and zone lookup, plus optional `Policies`. For reproducible
IANA inputs, build the chosen archive with `zic` and supply
`ZoneInfo.from_file` data. The resolver uses that data and no host timezone
lookup. Its independent algorithm round-trips both local fold interpretations
through UTC. It finds the boundary of a verified gap inside the resulting
UTC bracket.

A result retains the source, intrinsic instant if there is one,
projection, raw candidate list, offset agreement and effective policies.
Fractional digits are preserved as text through all nine places. Calling
`materialize_gap` requires a verified zone gap and the same authority pin.
`export_wtc` returns the outbound target separately from the retained
source envelope and accounts for explicitly authorized losses. GP's
unknown-offset preservation path does not invoke the named-zone operation.

## Shared CTS replay

Use Python 3.9+, Node 20+, and `zic`. Set `CTS_ROOT` to a checkout of
aeonite-cts at `0b923809b1f61b31835a747262655fe489f10ca9`,
`AEON_TYPESCRIPT_ROOT` to the built AEON `implementations/typescript`
directory, and `GP_SCHEMA` to the GP schema from aeonite-specs at
`f958bd38306d651110553e38ec7d188a54f13b79`.

```sh
python3 scripts/run-wtc-zone-resolution-cts.py \
  --cts-root "$CTS_ROOT" --aeon-typescript "$AEON_TYPESCRIPT_ROOT" \
  --gp-schema "$GP_SCHEMA"
```

The runner verifies the manifest and authority hashes and emits per-case
observations for the asserted fields. The AES and AEOS cases use the actual
AEON TypeScript source/emission and Telex decoding paths, including selected
GP schema validation. These are shared transport dependencies. The WTC
mapping and materialization execute in Aeonic Python. The authority-lookup
count observes the injected provider; the transport APIs receive no such
callback. Transport fixture failures are reported per case, including
when another case in the same invocation succeeds.

## Cross-implementation comparison

Pass `--tonics-report "$TONICS_REPORT"` to compare case IDs, verdicts, and
the pinned authority, schema and transport identities against the Tonics
runner's JSON. If its successful rows include `observed`, Aeonic also compares
every CTS-asserted field and required full authority identity against those
values. A failed peer case still reports its verdict difference. A partial
capture also reports missing successful observations, while checking the
observations it has. The comparison records the peer revision, dirty state,
mode, and how many observed cases were compared.

For the field-level comparison, replay the
[merged Tonics adapter](https://github.com/AltoPelago/aeon-tonics/tree/e0635550903ea561fa2e8463a99d726665b40318/packages/temporal/reference-resolver)
on identical inputs. In a disposable Tonics checkout, change the success
path of `test/wtc-cts.mjs` to store `const observed = run(row)`, pass it to
the existing `compare(row.expected, observed, row.id)`, and include
`observed` in the returned success record. This changes report capture only.
The normal unmodified Tonics run and the capture run should report identical
case verdicts. The capture checkout is deliberately reported as dirty.

The [candidate comparison report](../conformance/results/temporal-wtc-zone-resolution-python-candidate.json)
binds the run to an exact Aeonic implementation commit. The result is evidence
for the shared draft cases only.

## Sun-dial boundary replay

Set `CTS_ROOT` to the [Sun-dial CTS revision](https://github.com/aeonite-org/aeonite-cts/tree/f4d3fc8eaae1a7d1c34b208f1957d85f6e544c43)
and run the following command from the Aeonic root.

```sh
python3 scripts/run-wtc-zone-resolution-cts.py --sun-dial --cts-root "$CTS_ROOT"
```

Pass `--tonics-report` with the JSON output of the Tonics Sun-dial replay to
compare both case verdicts and observed assertion fields. This suite has no
transport vectors. Use the original invocation for the 69-case corpus and
its AEON and AEOS transport checks.

Selected results identify their origin, and raw mappings count proven
out-of-range candidates separately from emitted candidates. Gap materialization
reuses the assessed authority and coverage and refuses a changed assessment
context. Use `Zone.from_tzif` with the pinned bytes to provide the transition
index for adjacent gap edges. The caller can explicitly resolve again under new trusted configuration.

## Experimental civil-day shift

Use the Python `shift_wtc_civil_day` operation in
`implementations/python/temporal_wtc_civil_day.py`. Pass a typed claim
`{"datatype": "wtc", "text": "..."}` and a signed Gregorian day count as
canonical integer text. The experimental domain requires a named-zone
candidate context and complete civil fields through seconds.

The result keeps `claim` and `derivedClaim` separate. It preserves the exact
wall-clock and zone spellings. A nonzero shift retains an unknown offset
marker and omits a known source offset from the derived claim. A zero
shift preserves the complete payload. A diagnostic result retains the
typed source and has no derived claim.

The shift accepts no authority and invokes no resolver. A consumer may
explicitly pass `derivedClaim["text"]` to `resolve_wtc` with trusted authority
and policy.
