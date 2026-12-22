# List operations · snapshot 0.1

JavaScript and Python implement all five operations in
[snapshot 0.1](https://github.com/aeonite-org/aeonite-specs/blob/c1431b2bdfbe3fcadaa291ac4f9c8c6ee1c8220b/docs/aeonic-list-snapshot-0.1.md).
The [schema](../resources/list/list-contract.schema.json) and
[limits](../resources/list/list-resource-defaults.json) are frozen copies.
Both providers use binding
`aeonic.operations.list.v1`, default profile `aeon.list.v1` and capability
`ListOperations`.

Run JavaScript from an ES module in this checkout.

~~~js
import { listOperation } from '@altopelago/aeonic/list';
const items = { category: 'list', elements: [
  { category: 'string', value: 'north' },
  { category: 'finiteNumber', value: '1.0' },
] };
const last = listOperation('at', [items, {category: 'finiteNumber', value: '-1'}]);
console.log(last.value);
~~~

For Python put `implementations/python` on the import path.

~~~python
from list_operations import list_operation
items = {"category": "list", "elements": [
    {"category": "string", "value": "north"},
    {"category": "finiteNumber", "value": "1.0"},
]}
last = list_operation("at", [items, {"category": "finiteNumber", "value": "-1"}])
print(last["value"])
~~~

Both select the Number with spelling 1.0. Check outcome before consuming
value. Failures carry stage, reason and work and never include a value.

| Operation | Operands | Work |
| --- | --- | --- |
| length | one list | 1 |
| at | list, index | 1 |
| slice | list, inclusive start, optional exclusive end | 1 + selected count |
| reverse | one list | 1 + length |
| concat | at least two lists | 1 + combined length |

Indices are zero-based. Negative indices count from the end once. Slice
clamps both bounds and defaults end to length. At reports index_out_of_range
for an absent position. Use finite Number descriptors or exact integer
numeric bundles. Nonintegral values give invalid_index. Elements require
materialized values. All branches undergo validation before work.

Use `evaluateList` or `evaluate_list` for a request with binding, operation,
input.operands and optional policy. For raw JSON use `evaluateListText` or
`evaluate_list_text`. Use plain acyclic data. JavaScript shares the
[string native boundary](string.md#native-javascript-boundary). Use text
when key order, duplicate keys or hidden host state matter. Create reusable
contexts via `createListContext({resourceLimits:{listWork:40}})` or
`ListContext(resource_limits={"listWork":40})`. Call evaluate or evaluateText
(Python evaluate_text) with optional per-call overrides. LIMITS exposes
defaults. An empty capabilities list disables the operation family. Invalid
host options raise TypeError. Overrides apply per invocation. Repeated
subtrees count per occurrence.

List-producing transformations drop outer annotations and preserve each
selected element, including nested metadata, spelling and ordered entries.
At returns the entire selected descriptor. Duplicate identities in an
operand or in the result fail. The only referencePolicy is preservePath.
Check metadata.referencesPresent on success. The application must check
destination identity uniqueness, reference legality and target continuity
before saving. Rebinding changed or unverifiable targets requires explicit
permission. Never authorize illegal references. No timezone resolution,
schema interpretation or namespace lookup occurs here.

Run `npm run playground` and choose Lists. Use Request JSON for complete
records, including escaped carriage returns and derived indices. The
composer has its own draft. Editing it replaces the JSON draft on the next
switch. Reverse this result creates a compact JSON request from the full
returned list, subject to fresh admission limits.

## Reproduce the qualification

Point AEONIC_SPECS_ROOT and AEONIC_CTS_ROOT at checkouts of the
[workflow revisions](../.github/workflows/list.yml). Install the Python
requirements in the CTS checkout from runners/requirements-aeonic-operations.txt.
Run these commands from the Aeonic repository root.

```sh
npm run cts:list
npm run cts:list:python
```

Both select frozen 0.1 and check the runner digest before launching it.
Use these commands for the separate working 0.2 target at the pinned revisions.

```sh
npm run cts:list -- --next
npm run cts:list:python -- --next
```

Each recorded execution checks 129 fixtures and ten additional calls for
four list laws. Only complete frozen runs set `frozen_artifact_execution`.
The runner leaves `stable_conformance_claim` false because protocol responses
alone cannot establish native behavior. The [Aeonic qualification](../conformance/list-claims.json)
covers the frozen providers using the recorded source hashes, native tests,
independent review and genuine adapter executions. Working results are
retained separately. Destination validation remains an application responsibility.
