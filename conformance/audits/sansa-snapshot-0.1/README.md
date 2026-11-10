# SANSA comparison compatibility audit

Audited 2026-11-10. SANSA `0.14.2`, commit
`4f05ea935a684ada91a8cd6f8f75367730c1430f`, was clean and equal to its fetched
`origin/main`. No SANSA source or historical conformance claims were changed.
The target is the immutable `aeonic-operations-cts-v1-snapshot-0.1`; the exact
manifest, source, schema, implementation, and audit-tool fingerprints are in
[observations.json](observations.json).

**SANSA's exported descriptor comparison API does not currently conform to
Aeonic comparison snapshot 0.1.** Its exact numerical and string comparison
behavior is useful for an Aeonic consumer implementation. This finding concerns
`evaluateValueSemanticsOperation`, not the query evaluator, parser, Rust code,
or every possible SANSA integration surface.

## Results and boundaries

The [shared-runner verdict](strict-contract.json) is failed. No
operation case, resource-boundary case, or ordering-law group passed the full
contract. The thin adapter translates native equality Booleans and ordering
relations into symbols; it does not invent effective-policy metadata or
diagnostic stage/path information. Their absence already prevents a full
contract match. The strict run made 161 invocations: 135 operation cases, 21
boundaries, and the first failing primitive in each of five law groups. It did
not complete the ordering-law assertions.

The separate observation audit expands **all 440 snapshot invocations**,
including every pair in all five ordering groups. Its per-case observations
retain the native output and mark configuration the native call cannot consume.
The following counts concern the 135 operation cases plus 21 boundaries;
they do not include pairwise law invocations or the three supplemental probes.

| Observed result after vocabulary translation | Cases |
|---|---:|
| Expected primitive value agrees | 64 |
| Diagnostic returned where a value was required | 16 |
| Different diagnostic reason | 51 |
| Value returned where Aeonic required a diagnostic | 23 |
| Adapter JSON decoding failed; no native operation result | 2 |
| Total | 156 |

There are 80 expected-value cases and 76 expected-diagnostic cases in that
combined set. Primitive agreement in 64 cases does **not** establish policy,
metadata, admission, or operation conformance; some involve configuration the
adapter explicitly records as unmapped.

The projected numerical and Unicode string ordering groups pass 782 primitive
and relation-law assertions. Boolean, baseline-symbol, and declared-symbol
groups remain incomplete because ordering primitives are unavailable. No
assertions are claimed for an incomplete group. The projected checks cover
reversal, equality/order agreement, reflexivity, strict transitivity and
equivalence substitution, following the shared runner's relation laws. They
exclude its effective-policy and operation-schema attestations.

As controls, SANSA's existing `test/value-semantics.test.js` passes all 12 tests,
and `npm run cts:value-semantics` passes all 85 historical CTS cases. Aeonic's
API/ingress and audit-boundary unit tests pass all 15 tests. The independent
Aeonic implementation's historical CI rerun after the dependency merges
passes both frozen-snapshot runtime combinations and the working `.next` job.

## Compliance gaps

| Area | Current native behavior | Work needed for an Aeonic entry point |
|---|---|---|
| Finite numerical comparison | Exact text comparison preserves large values, signed-zero equivalence and `1`/`1.0`/`1e0` equality | Reuse comparison after Aeonic operand validation; retain input representations |
| String comparison | Unicode scalar ordering passes the projected law group | Reuse comparator after scalar-text validation and admission |
| Equality and result shape | Native equality returns a Boolean; ordering returns a relation string | Explicit symbolic result mapping and complete effective-policy metadata |
| Boolean ordering | `not_orderable` | Implement `false < true` in the Aeonic surface |
| Symbol ordering | Equality uses symbol identity, but ordering returns `not_orderable` | Baseline symbol ordering through its independently selected string profile |
| Declared symbol order | No native Aeonic declaration/registry support | Optional capability: either implement it or return the required `unsupported_profile` with correct precedence |
| Mixed domains | Fails closed with `mixed_categories` | Preserve rejection, with Aeonic `incompatible_comparison` and prescribed stage/path |
| Operand boundary | Descriptor conversion coerces numbers to text, Boolean text to truthiness, and absent string payloads to empty text; empty symbols and unpaired surrogates can reach comparison | Validate the strict logical operand before any conversion |
| Operation/domain boundary | Native API intentionally supports additional operations and value families | Dispatch and reject deferred families according to the selected Aeonic snapshot |
| Policy and context | Aeonic policy/context fields are not inputs to this historical native API; the audit records them as unmapped | Closed configuration shapes, override rules, profile resolution and independent symbol settings |
| Diagnostic contract | Historical reasons and nested error messages; no Aeonic stage/path | Implement deterministic validation order; translating a reason alone cannot establish precedence |
| Admission | Numerical text has a native 65,536-character ceiling; no corresponding Aeonic JSON/depth/string/registry admission surface | Add required admission units and trusted limits; preserve resource-limit stages |
| Logical JSON | Native API accepts descriptors; the audit's ordinary JSON decoder is external to SANSA | Provide strict ingress, including duplicate-key rejection, if exposing the JSON operation boundary |

Examples are identifiable by case ID in `observations.json`:

- `native_number_is_not_logical_numeric_text` produces a native comparison value.
- `boolean_text_invalid` and `empty_symbol_invalid` produce native equality values.
- `unpaired_surrogate_invalid_0` produces a native string ordering value.
- `declared_same_unknown_still_fails` returns native equality for an undeclared
  symbol because the declaration policy is unmapped.
- `misspelled_policy_field_is_not_ignored` returns a native numerical comparison
  because the Aeonic configuration is unmapped.
- `supported_domain_mismatch` rejects different domains with the historical
  `mixed_categories` diagnostics; it must remain fail-closed in any integration.

Three supplemental descriptor probes are reported separately and do not extend
snapshot 0.1. A numerical lexeme with a terminal newline is rejected natively,
with a historical diagnostic. A missing string payload compares equal to an
empty string. Boolean text `"false"` compares equal to Boolean `true` after native
truthiness conversion. The latter two require strict validation at an Aeonic
boundary; they must not be used as implicit coercion rules for Aeonic values.

These observations do not label historical API behavior as a regression. For
example, the old minimum-profile CTS explicitly requires Boolean ordering and
symbol ordering to fail. Changing that profile silently would break its contract.

## Recommended implementation step

Add an explicit Aeonic comparison consumer entry point, keeping the historical
`aeon.value.*` profiles and their results intact. Give the new entry point the
full validation, policy, admission and result boundary of snapshot 0.1. Reuse or
adapt the existing exact-number and Unicode comparators after validation;
implement the missing Boolean/symbol behavior in that surface.

The existing private Aeonic implementation already provides a conforming
boundary. SANSA may consume it when packaging permits, or retain adapted copies
verified against the same CTS. Code duplication does not prevent compliance.
The private, unpublished package is not yet a distributable dependency for the
public SANSA package. There is no need to change repository visibility as part
of this audit.

Start by claiming the baseline capability set. Declared order may remain
unavailable with the specified diagnostic until deliberately implemented.
Exercise the full frozen suite for the selected capability set before making
a conformance claim. Query integration needs a separate review of predicate
conversion and diagnostic propagation; this descriptor audit does not certify it.

## Reproduce

Use Node 20+ and Python 3.9+ with the shared runner's declared requirements
installed as described in the repository README. From this Aeonic checkout:

```sh
npm test
npm run audit:sansa
```

The default workspace layout uses sibling `altopelago/sansa` and
`aeonite-org/aeonite-{specs,cts}` checkouts. Override locations with
`--sansa-root`, `--cts-root`, `--specs-root`, and `--report-dir` after `--`.
The SANSA checkout must be clean; the audit records its commit and checks for
input/artifact changes before writing evidence. Rerunning against another
revision produces a new observation of that revision, not a reproduction of
the pinned result here. Prefer a separate report directory for new revisions.

The audit command exits zero when evidence collection completes, including
when SANSA fails conformance. Its `audit_completed` field and the explicit
`stable_conformance_claim: false` prevent confusion with the shared CTS verdict.
An unexpected harness failure exits nonzero. `--cts` on the adapter emits the
projected transport for the unmodified shared runner; it deliberately remains
nonconforming where native metadata or diagnostics are missing. The
`--without-declared-order` flag supports the runner's invocation binding; native
Aeonic declared-order support is unavailable in both invocation modes.
