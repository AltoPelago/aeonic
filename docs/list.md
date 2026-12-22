# List operations · working 0.1

This source preview targets the [unpublished list proposal](https://github.com/aeonite-org/aeonite-specs/blob/815dac853bc6e25bac2232e57445e0e73fd96c9d/sources/aes/v1/aeonic-list-v1.aeon)
and mutable CTS. There is no stable claim. Both providers use binding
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

For verification, point AEONIC_SPECS_ROOT and AEONIC_CTS_ROOT at the
[workflow revisions](../.github/workflows/list.yml). Install the CTS
runner requirements from runners/requirements-aeonic-operations.txt.
Run `npm run cts:list` and `npm run cts:list:python`. Each run exercises
129 fixtures and ten further calls for four list laws.
