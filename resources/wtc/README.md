The runtime schema/defaults are copied from the immutable WTC snapshot 0.1 in
`aeonite-org/aeonite-specs` commit d7dedce48917235132886970e1787db5b6512fac,
`resources/aeonic-operations/v1/snapshots/0.1/`, under CC-BY-4.0.
`src/wtc-schema.js` is the generated JavaScript schema representation.

The demo authority and transport schema retain their exact prior bytes. They match
`cts/aeonic-temporal-wtc/v1/snapshots/0.1/authority.json` and
`cts-binding.schema.json` at CTS commit 41e445b3ac75ea6582b9b2d2694e4d2946190def.
The authority is explicitly synthetic, not IANA data. `scripts/wtc-cts-schema.mjs`
is the generated transport representation. Current source/input/report hashes are
in `conformance/wtc-claims.json`; earlier working evidence remains historical.

The separate civil-day schema and defaults are exact copies of
`wtc-civil-day-contract.schema.json` and `wtc-civil-day-resource-defaults.json`
from `resources/aeonic-operations/v1/snapshots/0.1/` in aeonite-org/aeonite-specs
at b18246ef915f5e7a58efe7aeac5b29dd5f4a4112 (CC-BY-4.0). They serve as
verification inputs. Neither civil-day engine loads a timezone authority.

The three `wtc-elapsed-*.json` files are byte copies of the operation
schema, authority schema and defaults in the [unpublished elapsed 0.1 snapshot](https://github.com/aeonite-org/aeonite-specs/tree/f3070620496194fe5630502acf6b6752984d59b5/resources/aeonic-operations/v1/snapshots/0.1).
The playground's `demo-elapsed.json` is a synthetic mapping. Production
applications supply their own pinned mapping and trusted timezone authority.
