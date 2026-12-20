# Portable Sun-dial WTC binding

This binding adopts the owning unpublished [WTC snapshot 0.1](https://github.com/aeonite-org/aeonite-specs/blob/d7dedce48917235132886970e1787db5b6512fac/resources/aeonic-operations/v1/snapshots/0.1/aeonic-temporal-wtc-v1.aeon). Resolution, Gap Materialization and Export are independently selectable complete capabilities. The [source-bound qualification](../conformance/wtc-claims.json) binds exact reviewed source, immutable inputs and genuine native executions. Raw protocol/replay reports do not establish this qualification automatically. Existing temporal profiles and the earlier Python experiment remain separate APIs.

## JavaScript

Import `@altopelago/aeonic/temporal-wtc` on Node 20+. Provision authority explicitly before evaluating operations:

```js
import { readFileSync } from 'node:fs';
import { createWtcTransitionAuthority, createWtcContext } from '@altopelago/aeonic/temporal-wtc';
const authority = createWtcTransitionAuthority({
  artifact: readFileSync('resources/wtc/demo-authority.json'),
  expectedDigest: 'b59138db9ab45dab1e0d666fec85085c9a2a5b5242b363ecf9771f16d85ec017',
});
const context = createWtcContext({ authority });
const resolved = context.evaluate({
  binding: 'aeonic.operations.temporal.wtc.v1',
  profile: 'aeon.wtc.zone-resolution.v1', operation: 'resolve',
  input: { claim: { datatype: 'wtc', text: '2024-01-01T10:00:00&Test/Constant' } },
});
const exported = context.evaluate({
  binding: 'aeonic.operations.temporal.wtc.v1',
  profile: 'aeon.wtc.zone-resolution.v1', operation: 'export',
  input: { assessment: resolved.result.assessment },
  outputPolicy: { mode: 'resolved-wtc', spelling: 'canonical', fractionScale: 'minimal' },
  permittedLosses: [],
}, { assessmentHandle: resolved.assessmentHandle });
console.log(exported.result.target.text);
```

`evaluateWtcText`/`context.evaluateText` preserve raw byte accounting and reject duplicate members. `evaluateWtcStructuredJson`/`context.evaluate` inspect plain records and dense arrays without invoking getters or serialization hooks. Shared graph occurrences count logically, with memoized summaries. Foreign ordinary JavaScript arrays are supported. Proxies are outside the plain-data guarantee. Runtime own-key inspection can allocate host descriptor/key lists for detecting prohibited hidden members; logical guards do not bound all engine allocations.

`evaluateWtcAsync`, `evaluateWtcTextAsync` and `context.evaluateAsync` use the same state machine and accounting. Async providers/verifiers require asynchronous evaluation. Host options `cancelled(phase)`, absolute monotonic `deadline`, and optional `now(phase)` support cancellation/deadline checkpoints before and after callbacks and before publication. Both controls are supported in the exposed execution styles. Blocking callbacks are not forcibly interrupted. Unexpected callback exceptions become bounded failures; no message or arbitrary payload is echoed.

## Python

Use Python 3.9+ with `implementations/python` on the import path. Import from `wtc_binding`: `create_wtc_transition_authority`, `create_wtc_context`, `evaluate_wtc`, `evaluate_wtc_text`, `evaluate_wtc_async`, `evaluate_wtc_text_async`. The logical JSON records are identical. Trusted keyword settings use snake_case: `resource_limits`, `assessment_handle`, `materialization_handle`, `allow_reassess`, `verify_assessment`, `verify_receipt`, `clock_interpretation`, `trust_store`, `verification_execution`, `assessment_source_available`. Resource dimension names inside `resource_limits` retain the owning camelCase names.

A `NativeResult` is immutable. Its `.result` and `.state` properties return detached plain-data copies; editing a copy does not modify retained trusted state. `.assessment_handle`, `.materialization_handle`, `.receipt` and `.trace` are native fields. JavaScript returns a deeply frozen envelope with `assessmentHandle`, `materializationHandle`, `receipt`, `state` and `trace`. Serialize only `.result`; opaque handles are not portable provenance.

## Authority and trust

`createWtcTransitionAuthority` / `create_wtc_transition_authority` verify supplied bytes against a separately trusted SHA-256 digest, validate a finite transition table, and build an immutable provider. The table has `kind` (`transition-table` or explicitly synthetic), `profile`, `provider`, `release`, half-open `coverage`, and `zones`. A zone has exact `initialOffsetSeconds` text and strictly increasing `{instant, offsetSeconds}` transitions, or an explicit `link`. Provisioning controls bound artifact bytes, zone/transition counts and offset characters. This is an explicit table format, not a TZif parser or automatic IANA downloader.

`registerWtcAuthority` / `register_wtc_authority` register a trusted external logical-query provider: `pin`, `query`, a provisioning `verify` callback, explicit zone index and aliases, stable producer `identity`, and `execution` (`sync`/`async`). Its query requests/responses use the owning closed schema. Registration is privileged application configuration; it does not make arbitrary caller-supplied JSON authoritative. External verification must establish the configured producer and semantic scope independently. No operation chooses host timezone data, downloads a release or falls back to another provider.

The bundled demonstration table is synthetic, not an IANA release. Applications must provision their chosen real authority or register an appropriate external provider. The legacy Python TZif/Sun-dial experiment remains separately available for real-authority experiments.

Contexts bind immutable authority/coverage, producer settings, clock interpretation and assessment defaults. Use `coverage` only to narrow verified coverage; a change creates a new context. `policies` defaults are `conflictAuthority: reject`, `disambiguation: preserve`, `gapPolicy: preserveClaim`; `clockInterpretation` defaults to `directUTC`. Other explicit clock realizations produce profile rejection. Logical resolve policies can override conflict/overlap choices without rewriting an existing assessment.

A `createWtcTrustStore` / `create_wtc_trust_store` explicitly grants/revokes opaque producers. Share a store or grant the source context's `.producer` for compatible cross-context reuse. Compatible native handles reuse assessments without repeating completed resolution or external verification. Changed bindings require `allowReassess` / `allow_reassess`; otherwise return `assessment_context_mismatch`. Set `assessmentSourceAvailable: false` / `assessment_source_available=False` to disable a local reassessment source for consumers.

Unrecognized portable records require explicitly configured `verifyAssessment`/`verifyReceipt` callbacks (Python snake_case). They return closed `{accepted, evidence}` records. The callbacks must bind the expected producer, authority, context and exact complete record through trusted native registration. A materialization is verified in full, not only through its nested assessment. Null Export additionally requires a matching receipt or distinct trusted receipt verification. Neither reassessment nor an assessment handle grants null authorization. Returned data still passes canonicality, internal consistency and current resource checks before issuing handles.

## Output and resource boundaries

Every operation returns an assessment, explicitly produced target, or failure. Failures publish no new value, handle or receipt. Gap materialization is explicit: `preserveClaim`, `reject`, `null`, `previousValid` or `nextValid`. Null requires `nullType` and a valid Core custom `reason`; boundary movement requires `fractionScale` text `0`–`9`.

Export chooses one explicit mode: `preserve`, `resolved-wtc`, `omit-offset`, `omit-zone`, `omit-provenance`, or previously authorized `preserve-null`. Fresh `permittedLosses` are empty by default and never inherited from context or prior output. The allowed names are `authoredOffset`, `authoredZone`, `authorityProvenance`. Fractions remain exact; nonzero truncation is refused. Returned assessment and original claim remain distinct from the outbound target.

Resource defaults are in `resources/wtc/wtc-resource-defaults.json`. Context `capacity` and `resourceLimits` / `resource_limits` are independent from semantic compatibility. Trusted per-call overrides must fit the declared capacity; null, booleans and unknown dimensions are invalid configuration. Defaults must also fit the selected capacity. Default capacity equals the finite defaults. Optional depth capacity is at most 256. Other dimensions accept exact nonnegative native integers through 2147483647; raising them is explicit trusted configuration.

Per-operation counters separate logical authority/verification work from actual callbacks. Native cache reuse can suppress provider callbacks while retaining logical charges and current response guards. Limits include request bytes/depth/nodes/text, consumed assessment size, response/candidate totals, verification input/response totals and complete output bytes. Failure reporting has the separate fixed 4096-byte reserve. None of these allowances bounds arbitrary callback CPU, memory/network use or provisioning; they are not an OS sandbox.

## Playground and conformance

Run `npm run playground`, then follow **WTC resolution**. The dedicated page shows the synthetic authority pin, exact assessments/targets, operation work and native-state observations. Up to eight steps replay in a fresh worker/process for each run; the steps reuse actual native state within that run. The browser can select an earlier state but cannot register trusted providers, import verifiers or manufacture authorization. A typed-null chain first executes real explicit Gap Materialization. Failures and byte limits remain visible.

Run `npm run cts:wtc` or `npm run cts:wtc:python` for frozen snapshot 0.1, with `AEONIC_CTS_ROOT` and `AEONIC_WTC_SPECS_ROOT` pointing to the exact checkouts in `conformance/wtc-claims.json`. Use `npm run cts:wtc:next` / `npm run cts:wtc:python:next` explicitly for mutable next 0.2. `--manifest` selects a custom target and cannot be combined with `--next`. The earlier `wtc-working.json` and its reports retain their historical bytes. The adapters construct hostile host values and execute every public operation. Actual continuation handles come from earlier returned states. Fixture producer seeding happens through explicit public verification/materialization outside measured invocations; no expected response is substituted. Existing legacy WTC replays remain separate.

Frozen and mutable raw reports keep stable, semantic and provider qualification flags false. A complete frozen run can record `frozen_artifact_execution`, which also remains possible for a replay. The separate source-bound snapshot claim combines reviewed native code and controlled executions; protocol/fixture execution alone cannot establish it.
