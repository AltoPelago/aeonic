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
