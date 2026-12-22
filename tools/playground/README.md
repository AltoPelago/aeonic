# Aeonic source playground

Run from the Aeonic checkout with Node 20 or newer:

```sh
npm run playground
```

Open **Lists** for [five snapshot 0.1 list operations](../../docs/list.md). Edit typed rows, select an index, add operands to concat or choose Value JSON to supply a complete descriptor. Request JSON accepts the full binding. Reset example restores the composer.

Open **Strings** to try all six snapshot 0.1 [string operations](../../docs/string.md). Select a scalar tile to set a charAt index. Use Request JSON for numerical bundles or escaped carriage returns. Switching back to JSON after editing the composer replaces the previous JSON draft.

Open **http://127.0.0.1:4176/tools/playground/**. `--port 4180` selects another
port; `--port 0` chooses a free port and prints its URL. There are no npm
dependencies, build step, CDN assets or AEON checkout requirements.

The modes expose the existing capabilities independently:

- **Comparison, snapshot 0.1:** numerical representation equality, exact large
  numbers, mixed-domain diagnostics, Boolean and symbol ordering, including
  declared symbol orders.
- **Finite arithmetic, snapshot 0.1:** add/subtract/multiply and exact Number
  materialization, with reusable value/history bundles.
- **Rational & rounding, snapshot 0.2:** exact rational chaining and division,
  all seven explicit rounding modes, positive finite increment grids, separate
  approximation history/current evaluation, and exact materialization.
- **Civil clocks, working target:** exact point/interval sets on signed relative
  days, midnight carry/borrow, finite-decimal shifts, complete-form stepping,
  day-zero exact materialization and symbolic relations. No calendar date is assigned.
- **Offset arithmetic, snapshot 0.1:** frame-preserving exact shifts and singleton
  differences returning reusable exact Number/history bundles. Offset conversion
  remains an explicit operation in its own lane.
- **Known offsets, snapshot 0.1:** exact conversion and symbolic relations with
  explicit known frames, original offset claims and complete set reuse. No
  physical UTC alignment or timezone resolution is asserted.
- **Date anchoring, snapshot 0.1:** translate a clock set relative to one exact
  calendar day, preserving day carry and histories in a date-time bundle.
- **Civil date-times, snapshot 0.1:** exact point/interval sets, reduced
  dates and clocks, endpoint inclusion, calendar shifts, exact clock-coordinate
  shifts, complete-form stepping and materialization. Origins and clamping/
  approximation histories remain separate. No timezone resolution.
- **Civil dates, snapshot 0.1:** exact date sets, symbolic relations,
  calendar/EOM/EOY shifts, period stepping and exact date materialization.

Choose an example, edit operands/policy, and press **Run operation** or
**Cmd/Ctrl+Enter**. Input edits do not execute automatically. Request JSON mode
sends its editor text verbatim to the text API, including duplicate keys and
invalid configuration. Its draft is separate from the guided composer. The
generated request and complete response remain inspectable and copyable.
The description under **Your operation** follows the active operands, operation
and output policy as you edit, including Request JSON mode. It describes the
request without running it or predicting its result. The original explanation
remains under **Starting example**. Invalid or oversized JSON drafts show a
preview message instead of retaining a stale description.
A preliminary composer budget bounds symbol-order preparation; encoded requests
are checked before preview or transport. Browser text controls also cap input
length independently of the UTF-8 request allowance.

Arithmetic **Result mode** can also select **Calculate and materialize · one call**.
Choose an explicit output family/sign. Rational mode can explicitly select
quantization before output using the displayed increment/mode. The actual
[convenience API](../../docs/convenience.md) runs in the selected implementation;
results show each step's evaluation and policy, or the failing step with no value.
The one-call examples demonstrate exact sums and explicitly rounded thirds.
In JSON mode, output-policy text is a separate draft/editor with a 16 KiB/depth 8
allowance; request plus output policy share the 256 KiB host budget. The comparison
capability does not admit this setting. The four-second execution allowance
covers the whole convenience call; operation limits still apply per step.

Successful arithmetic results can be explicitly reused on either side, or sent
directly to quantization/materialization. Reuse preserves the actual returned
bundle and history. After editing, the previous result is marked stale; it can
still be explicitly reused. Starting a new run, cancelling, changing capability
or implementation, an operation failure, or differing dual-runtime responses
clears the reusable value. Errors never manufacture a Number or null.

JavaScript runs the unchanged source text APIs in a fresh Node worker per run.
Python uses the existing CTS adapters with `requestText` in a fresh process.
Both are local source execution, with no SUT fixture expectation substitution.
Source edits are picked up on the next run. Frontend edits need a page reload;
server/evaluator edits need a server restart. Engine defaults are unchanged.
Python uses a unique, unwritten bytecode-cache prefix per run to bypass stale
import caches, including rapid same-size source edits.

Python 3.9+ is optional. Select its executable with:

```sh
npm run playground -- --python /absolute/path/to/python3
```

Selection order is `--python`, `AEONIC_PLAYGROUND_PYTHON`, `PYTHON`, then
`python3`. This is one executable path, not a shell command. Python needs only the
standard library; no CTS runner dependencies are required. When unavailable,
JavaScript remains usable. **Compare both** shows each actual response and
whether their complete JSON objects match, ignoring object-key order. This is
exploration, not a replacement for shared CTS conformance. No value is reused
automatically when either implementation fails or responses differ.

The local development server binds **127.0.0.1 only**, serves an explicit asset
allowlist, including the shared pure JSON preview helper, and accepts same-origin
JSON requests. Arbitrary repository files and scripts/executable paths remain
unavailable through HTTP. Requests are
not saved to disk or sent to third-party services. Browser clipboard actions are
explicit. The self-contained frontend follows the website/SANSA playground's
light palette and panel pattern; no website assets or runtime code were copied.
Website hosting/integration remains separate work.

Playground limits are separate from semantic operation limits: 256 KiB logical
request text, 2 MiB transport, 1 MiB result per implementation, four seconds per
implementation, and two concurrent requests (up to four executions in dual mode).
Node workers have a 128 MiB old-generation allowance; Python processes have no
OS memory quota. These controls do not promise a general memory sandbox. Outer
transport parsing precedes operation admission. Host errors/timeouts/cancellation
are playground errors, not fabricated operation diagnostics. Cancel, disconnect
or timeout terminates the current workers/processes. No user-settable increases
to trusted engine limits are exposed.

Comparison/finite snapshot 0.1 and rational snapshot 0.2 claims remain separate.
The convenience API is application composition; the playground
introduces no expression grammar, AEON fraction literal, package release or
specification lifecycle promotion.


Civil dates implement immutable snapshot 0.1 with the civil-date profile
explicitly selected in each request. `cts:temporal:next` and
`cts:temporal:python:next` select the separate mutable 0.2 verification target;
its runs cannot establish a stable conformance claim. Twelve examples cover precise date-wise shifts versus whole-period
steps, EOM/EOY, clamping history, exact materialization and symbolic relations.
The composer accepts inclusive ranges one per line (`start / end`), preserving
origin/history during reuse. Exact ranges default to **Undeclared** origin and
offer explicit day/month/year origins; **Infer from authored date** is available
only for authored dates. Existing explicit or reused origins are retained.
A containing display never widens the stored set.
Numerical combined output controls are unavailable for this lane. Compare both
runtimes to check complete responses; diagnostics and relation symbols have no
reusable date bundle. See [the temporal API](../../docs/temporal-civil-date.md).

Civil date-time results can be reused for calendar or clock shifts and exact
materialization. The derived editor accepts canonical point/interval JSON; both
origin controls omit inference for derived sets and default to Undeclared.
Clock-shift amounts accept finite Number or derived exact-decimal bundles with
separate approximation history. The result shows the actual intervals and
endpoint flags, including the excluded end-of-domain marker, without a hull.


Date anchoring combines one exact date with an authored clock or derived clock
set. Its result preserves carry, endpoints, origins and both histories. Use
“Anchor this value” from a clock/date result, then “Continue as date-time” from a
successful anchor result. The latter selects the date-time profile explicitly;
there is no automatic profile transfer. Mutable anchoring remains distinct from
frozen date, clock and date-time targets.


Known-offset results retain their current frame and independent original offset
claim. **Convert result** reuses every point/interval and both histories as compact
JSON, avoiding extra request bytes from indentation. Derived origin selectors
omit inference and default to Undeclared. The operation description follows the
current input and destination. Relation symbols and diagnostics have no reusable
temporal bundle. See [the known-offset API](../../docs/temporal-known-offset.md).

Known-offset default CTS commands select frozen snapshot 0.1. Explicit
`cts:known-offset:next` and `cts:known-offset:python:next` commands select mutable
0.2 as advisory evidence. The playground evaluates the same unchanged engines;
labels identify the adopted contract, not a conformance run of each UI request.

**Offset arithmetic** uses the separately selected snapshot 0.1 arithmetic profile.
Shift complete sets in their current frame or subtract two singleton coordinates.
A difference returns exact signed coordinate seconds: **Use as shift amount**
keeps its numerical history; **Use Number in arithmetic** opens finite arithmetic.
Temporal result continuation preserves full compact bundles, and **Convert result**
explicitly switches to the independent Known offsets lane. Per-operand provenance
is displayed separately from the reusable Number. This is ordinary coordinate
arithmetic; it does not assert physical elapsed time or resolve timezone authority.

Its default CTS commands select frozen 0.1; explicit `cts:known-offset-arithmetic:next`
and `cts:known-offset-arithmetic:python:next` select mutable 0.2. The label identifies
the adopted contract, not a conformance run of each playground request.

## Offset materialization (snapshot 0.1)

Choose **Offset materialization** for an exact literal plus the complete framed
bundle. Date and clock selectors are explicit; changing either updates the current
operation description. Examples cover a complete minute, reduced year, exact
fraction and a rejected day-to-month widening. Results display the literal and
retain the bundle for subsequent materialization, conversion and arithmetic.
The corresponding continuation buttons on offset results keep every piece and
all metadata, using compact JSON. Offset conversion remains separately selected.

This lane follows immutable snapshot 0.1. Its label identifies the adopted contract,
not a qualification of each playground request. Both JavaScript and optional Python use the APIs in
[the materialization documentation](../../docs/temporal-known-offset-materialization.md).
The playground's transport, preview and worker limits are separate from API limits.

## WTC civil days

Open **WTC civil days, elapsed time and resolution** and choose **Shift into a gap**.
Run with **Compare both**. The snapshot 0.1 shift changes the date without
loading a timezone authority. **Shift again** or **Assess derived claim**
copies the exact result into the next request. Run the assessment to see
zero candidates under the synthetic Test/Shift rules. Use **Shift into an
overlap** to see multiple candidates. Editing the JSON keeps the selected
binding. Use the operation selector to switch between shifts and Sun-dial.

## WTC elapsed arithmetic

Select **A 23-hour calendar day** and **Compare both**. The two noons are
82,800 SI seconds apart under the synthetic transition. Choose **Into an
inserted second** to chain a derived instant. Elapsed 0.1 identifies the
adopted [binding](../../docs/wtc-elapsed.md). The leap events in the demo
are fictional.

## Exact elapsed materialization

After **Into an inserted second**, choose **Materialize this instant** to
try [snapshot 0.1](../../docs/wtc-elapsed-materialization.md). Select the
local or UTC form and an exact fractional scale. Use **Shift this instant**
to continue from the preserved record and handle. The literal alone loses
the authority history.
