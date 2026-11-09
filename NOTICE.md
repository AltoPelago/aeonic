# Source provenance

The exact decimal comparator in `src/exact-number.js` adapts
`compareExactFiniteNumbers` and `parseExactFiniteNumber` from SANSA's
`src/index.js`, revision `4f05ea935a684ada91a8cd6f8f75367730c1430f`.
SANSA is Copyright (c) 2026 Patrik, distributed under the MIT license reproduced
in `LICENSE`. The adapter adds full-string grammar checks and moves resource
validation to the operation's prescribed stages.

Specification resources belong to `aeonite-org/aeonite-specs`; conformance
fixtures and the shared runner belong to `aeonite-org/aeonite-cts`. This repository
implements those contracts and does not define an independent semantic authority.
