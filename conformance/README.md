# Reading the conformance evidence

A claim identifies the exact operation profile, source and test inputs used
for verification. Start with the profile you need. Each workflow selects
the matching specification and CTS commits for its frozen job. Use the
[checkout layout](../README.md#verification) and switch both dependencies
to those commits before running commands from the [profile guide](../docs/profiles.md).

| Profile | Frozen claim | Workflow |
| --- | --- | --- |
| String operations | [0.1](string-claims.json) | [String snapshot and next](../.github/workflows/string.yml) |
| Comparison | [0.1](claims.json) | [Comparison](../.github/workflows/comparison.yml) |
| Finite arithmetic | [0.1](arithmetic-claims.json) | [Arithmetic](../.github/workflows/arithmetic.yml) |
| Rational arithmetic | [0.2](rational-claims.json) | [Rational](../.github/workflows/rational-arithmetic.yml) |
| Civil dates | [0.1](temporal-claims.json) | [Dates](../.github/workflows/temporal-civil-date.yml) |
| Civil date-times | [0.1](datetime-claims.json) | [Date-times](../.github/workflows/temporal-civil-datetime.yml) |
| Civil clocks | [0.1](clock-claims.json) | [Clocks](../.github/workflows/temporal-civil-clock.yml) |
| Civil anchoring | [0.1](anchor-claims.json) | [Anchoring](../.github/workflows/temporal-civil-anchor.yml) |
| Known offsets | [0.1](known-offset-claims.json) | [Coordinates](../.github/workflows/temporal-known-offset.yml) |
| Known-offset arithmetic | [0.1](known-offset-arithmetic-claims.json) | [Arithmetic](../.github/workflows/temporal-known-offset-arithmetic.yml) |
| Known-offset materialization | [0.1](known-offset-materialization-claims.json) | [Materialization](../.github/workflows/temporal-known-offset-materialization.yml) |
| Named-zone elapsed arithmetic | [0.1](wtc-elapsed-claims.json) | [Elapsed snapshot and next](../.github/workflows/elapsed.yml) |
| Exact elapsed materialization | [0.1](wtc-elapsed-materialization-claims.json) | [Materialization snapshot and next](../.github/workflows/elapsed-materialization.yml) |
| Named-zone civil-day shifts | [0.1](wtc-civil-day-claims.json) | [WTC civil-day job](../.github/workflows/temporal-wtc.yml) |
| Portable Sun-dial WTC | [0.1](wtc-claims.json) | [WTC](../.github/workflows/temporal-wtc.yml) |

## What a passing report covers

Check the selected capabilities, provider, target revision and verification
limits together. A passing JSON protocol run alone cannot establish how a
provider handles native objects, resource limits or browser interactions.
Several profiles retain separate capacity and native regression results.

Working records and `next` reports describe development inputs. Their
snapshot numbers can overlap later frozen targets. Check the manifest
digest and target status before comparing reports. [Experimental WTC](../docs/temporal-wtc-zone-resolution.md)
has candidate reports only. The [historical SANSA audit](audits/sansa-snapshot-0.1/README.md)
retains its failed verdict for a specific older API.

## Portability of historical reports

For source distribution, local paths in historical reports are relative to
the checkout or use the interpreter name. Internal review identifiers are
omitted. Aeonic revision references identify the corresponding commits in
this history. Affected file fingerprints cover the distributed bytes.
External specification and CTS revisions, assertions, case counts, observed
values and verdicts are unchanged. Original run dates describe execution,
not subsequent documentation or fingerprint maintenance.

Use a separate output directory for new runs so that historical results
and their fingerprints stay together.

The portable WTC claim covers the three complete binding capabilities with reviewed
JavaScript/Python code and explicit synthetic authority inputs. Raw frozen protocol
execution can be replayed and keeps automatic qualification flags false. The source
record, genuine native executions and independent QA establish separate facts; no
arbitrary IANA release, physical UTC clock or external service is certified.
