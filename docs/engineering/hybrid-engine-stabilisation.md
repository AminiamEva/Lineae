# Hybrid editor stabilisation

## Follow-up on the November 29 editing regressions

Review starts with the parent of `55d1bb9` and includes the original native
migration branches as well as the implementation through `654438b`. A
comparison against main alone misses commits that were subsequently squashed.
The executable compatibility baseline is the published main portable at
`71b9948`. Integration includes the Chinese typesetting work in #56 and the
new document settings and startup template from #82. The obsolete reports and
root book samples removed in #83 stay out of the integrated tree.

| Review route | Reproduction and evidence |
|---|---|
| Source, selection and events | Hold the host after editing the mixed Chinese/Latin heading. Type the missing suffix in the next paragraph, delete its last temporary character and press Enter. Test both the pending ink and the eventual source and glyphs. A DOM paragraph was replaced after the first key and lost its measured first-line position. The replacement moved the text left 40.32 CSS px at 144% zoom. A document-position index mapped by ProseMirror transactions reduced the measured horizontal error for this line to 0.009 px. |
| Physical display list to editing surface | A real Windows capture of a 781-letter unbroken word contained one line about 2,053 TeX points wider than the text area. This moves all following blocks relative to the editing surface. Check the saved source, number and extent of native rows, page scroll width and addressing of empty table cells. Register table NodeViews and their native rules as a single editing block. |
| Projects and production examples | The server index has 535 entries, including three which declare LuaLaTeX. Replay the pinned rtex binary per entry, check any reference PDF hash and page count, and independently exercise import and source-preserving edits. Missing entries, protected content, timeouts and failed compiles are recorded separately. Matching page counts alone do not establish visual or editing equivalence. |

The real-host browser reproduction is `node tests/native-hybrid-baseline-browser.cjs --app --lines-and-cells`.
The corpus runners are `tests/corpus/scripts/check_lua_frames.py`,
`tests/corpus/scripts/check_editor_entries.mjs` and
`tests/corpus/scripts/check_browser_entries.cjs`. The browser opens each
manuscript in a separate profile, types at a known position, saves the edit,
undoes it and hashes the saved bytes. Documents with no eligible rich prose
target exercise the actual Source view. The first review also exposed
a tab-only paragraph whose next typed word was written on the wrong side of
the tab. Validation includes reimporting the edited bytes.

The [per-commit inventory](hybrid-migration-commits.tsv) covers 590 commits
from the first native baseline at `55d1bb9` through `654438b`. Of
those, 515 are ancestors of the main revision `b4181ad`. The inventory
indexes the actual patches, identifies affected implementation and test paths,
and includes superseded branches and independent changes in the same history.
The runtime tests exercise the integrated implementation. Historical builds
were not individually replayed.
The current routes and the limits of their coverage are in
[the native acceptance matrix](../native-tex/parity.json).

### Handoff at the instrumented book recovery

The runtime under review is `654438b` in [PR #81](https://github.com/AminiamEva/Lineae/pull/81).
Its merge base is `b4181ad`. Main subsequently advanced to `5c31e5c`
through #84–#88. In particular, #85 changes standalone save baselines and
authored geometry. Its changes need testing together with this branch.

The last runtime change handles a recorded SIGKILL of the instrumented
LuaLaTeX pass. An error diagnostic is associated with the versioned failed
layout. The application requests an ordinary PDF for that revision, retains
the preceding page until the replacement is ready, and restores canvas editing
after a later valid layout. The PDF alone supplies no verified glyph hit targets.
The real host returned 546, 726 and 519 physical pages for CLP1, CLP2 and CLP3
under the isolated book test. CLP4 failed both routes under that limit.
These are renderability results. Page counts alone do not establish pixel equality.

The [535-entry corpus ledger](hybrid-lua-corpus.tsv) separates byte-preserving
edits, Source-only edits, native layout, clean PDF recovery and independent
PDF comparisons. Blank comparison cells have no measurement. The browser
fingerprints identify the actual frontend under test. For example, the independent
46-page and 152-page originals matched every word box and rendered page at the
comparison resolution. A reference regenerated twice for `texse-70` changed
184 pixels by more than 16 gray levels between those two originals.

The complete `02e76fb` browser run opened, edited, undid and saved 305
originals in Document and 158 in Source. The remaining UTF-8 manuscript,
`arxiv-2611.21010`, exceeded the 90-second opening deadline. Five legacy
inputs and 66 missing entries account for the other rows. On the host side,
289 entries converged and six recovered to PDF. For 168 the compiler failed,
five hosts exited and one timed out. Of the 295 entries with output, 263 have
at least one full-page matching word-box and raster control. Shipout
success and editable glyph geometry are recorded separately.

The Windows portable at `02e76fb` retained all expected content through the
1,000-step seeded test. While other corpus work was running, its 402 measured
input frames took 41.2 ms at P50, 97.0 ms at P95 and 188.6 ms at maximum.
This is an open performance issue. At `c2f4b1f` ordinary text defers sheet
measurement, while an overwide marked word is shaped before its first paint.
MathLive options are applied before mounting and TOC measurements are batched.
Repeat the packaged soak on an idle machine and retest the 8,489-formula
original (`arxiv-2611.21010`) before making a latency or large-document claim.
The bundled [browser regressions](https://github.com/AminiamEva/Lineae/actions/runs/46275218040)
and the [full host run](https://github.com/AminiamEva/Lineae/actions/runs/46274820278)
are pinned to the runtime commit.

### Findings from the three reviews

| Review | Reproduction | Measured outcome |
|---|---|---|
| Editing and source ownership | Hold the compiler while typing the last letters of “This is LuaLaTeX”. Delete a character and press Enter. Type the first Han character after the empty numbered heading has already shipped. Edit borderless and spanned table cells, then undo and save. | The suffix appears in the pending paint. The deleted character stays erased. The previously confirmed empty heading exposed a 45.02 CSS px horizontal jump and a 6.21 px vertical jump on Windows. After the correction those values were 0.023 and 0.039 px. |
| Native output and IPC | Open an issued paper with embedded images, cropped TikZ strokes, or a prebuilt bibliography. Send a 256-page layout exceeding the former 16 MiB message cap. Compare both the registered paper and an independently compiled original. | Two 18-page image documents recovered through clean PDF export. Two circuit drawings recovered 155 and 112 differing pixels respectively by replaying their unclipped paths. All four matched their independent controls on every page. The packaged Windows host delivered an 18,117,093-byte first frame. Wire chunks carry their revision, offset and total length. |
| Input under load and complete originals | Exercise IME, repeated lines, mathematical node reuse, paste and deletion in the actual Windows portable. Open the largest original manuscripts, and check a mixed word with kerning and ligatures while the browser is busy. | Batching the mount of 960 MathLive fields reduced the measured Edge mount from about 5.4 s to 0.6 s. One 8,489-formula original opened in 56.9 s and passed an insert, undo and byte-identical save at `84f4c03`. The full corpus ledger separately records timeouts and retries. |

The Windows WebView2 portable at `84f4c03` ran 1,000 seeded editing steps.
Of the 402 measured input frames, the median was 9.6 ms, P95 was 18.5 ms and
the maximum was 50.3 ms. The final idle confirmation in that run took
2,779.8 ms. These intervals measure different work. Native rendering
continues after the ProseMirror editing surface has painted the input.
The composition anchor in the packaged typing test moved 0 CSS px. The
tests send composition events through the WebView. A physical input method's
candidate window and monitor scan-out need separate device measurements.

The original corpus supplied 464 UTF-8 documents or fragments. Direct source
positions were available in 341. Checking each projected grapheme and formula
atom against its source, including cell ownership, found zero wrong ranges.
The other 123 produced no supported direct targets. Five legacy-encoded
inputs and 66 entries without an entry point are listed separately.

The integrated source audit checked 1,179,871 prose glyphs, 152,097 formula
atoms and 1,479 paragraph runs in table cells. All 464 decoded sources,
including three project fragments, round-tripped byte for byte before editing.
The first eligible heading in each of 266 entries, measured prose edits in
180 entries, and five table edits were saved and reimported with the expected
model change. For one heading and four paragraphs, manually applying the
inverse edit left equivalent source spelling. The desktop keyboard Undo check
uses the saved original bytes as its separate oracle. The patcher explicitly
protected 108 candidate paragraphs and six candidate tables.

Real corpus editing exposed two source problems. An invisible comment before
a display equation added a space on reopen. A section sharing a source block
with a custom command could not be edited. The source mapping now preserves
comments and validates the exact top-level heading argument, including
duplicate titles, optional arguments and literal logo macros. A cropped
circuit diagram exposed a separate output problem: its captured PDF cut off
half of the drawing. Cropped documents now request the clean PDF for the
same revision. In the circuit reproduction the clean output and a fresh direct
LuaLaTeX compilation rendered identical pixels at the comparison resolution.

The browser replay found a further source rejection in the abstracts of
`arxiv-2611.24087` and `latex-examples-documents--papers--write-math-paper`.
Their first editable paragraphs contained source line breaks or comments inside
the environment. The writer now maps the changed character to its original
prose span inside the container. Both original manuscripts accept the edit,
including preserving their author-supplied source breaks.

The first Chinese heading of a new document moved 3.37 CSS pixels on the
Linux runner. The template had started loading ctex without the Lua-only
Fandol selection used by the editing surface. Template creation, temporary
compiler input and startup trust now use matching font settings. The desktop
still checks the exact startup bytes before it runs a fresh installation's
blank document. A user-supplied Lua font selection is preserved.

When the first character was entered inside a display formula, replacing the
whole ProseMirror node could discard the MathLive field containing the
keyboard focus. Formula writeback now updates the attributes of the mounted
node. A document-position index retains the editing range across attribute
updates. Tests type consecutive characters before and after a real host frame.

On the old interaction path, preparing native source positions occupied the
UI thread for 1,064 ms on `arxiv-2611.24250` (47,370 source owners) and
1,862 ms on `ctan-koma-script` in the recorded Node run. The editor now sends
an immutable text snapshot to a module worker. Only current, geometrically
verified positions are published. Changing files cancels pending requests.
Transport shares each file's text, transfers glyph offsets as typed arrays,
and yields to input while rebuilding the hit index. The math byte maps are
computed on first use. A browser regression exercises 1,200 formulas, an input
turn before projection completes, stable owner IDs, cancellation and reopening.

Windows measurements at 144% use source spans from the bundled rtex host and
the actual font bytes. The heading and the extended first paragraph differed
by at most 0.009 CSS px horizontally. A screenshot contained the final X in
“This is LuaLaTeX” both before releasing the held compiler and after pressing
Enter. An authored 781-letter word broke at offsets 144, 295, 446, 597 and
748 on both surfaces, with at most 0.028 CSS px of movement at a row origin.
An empty cell in the second row could be clicked and filled. Its four glyphs
differed by at most 0.013 CSS px. Additional routes cover editing unruled
and merged tables and preserving the original bytes through undo.

For a newly typed word wider than the available line, Document writes a
local LaTeX-kernel token map which gives TeX a break opportunity between
graphemes. The word remains readable in Source. Existing literal TeX retains
its original bytes on open and save. Natural-width table columns expand as
specified by their preamble. A normal cell word must survive as literal text.

Baseline: `903f788`. The branch starts after the ribbon changes in #67 and #68. The published `1ec9e3d8` portable has the same editing code. Keep TeX as the final layout authority and ProseMirror as the editing and history authority. Build the app in Actions and exercise its packaged WebView.

## Review ledger

| Review | Paths and boundaries | Finding / verification in progress |
| --- | --- | --- |
| Input to presentation | ProseMirror transactions and changed blocks, standalone source history, project snapshot and UTF-8 spans, Rust stdout/IPC, full-page deltas and warm rows, PDF fallback | An old font load queues a repaint for every intermediate revision. The live event receiver also drops lower sequence numbers after receiving a higher one. Check revision ordering independently of IPC timing. |
| Paper to editing | Physical canvas origin, page zoom, paragraph ownership, editing font probes, provisional glyph snapshots, semantic and DOM selections, MathLive focus and IME | One active-block clip cannot display a range on another sheet. Removed paragraphs, stale masks, combining marks and clicks near adjacent lines need adversarial tests. |
| Integration and lifecycle | Pagination, selection restore, formula and prose commands, toolbar and scroll clearance, engine changes, portable launch, saved source, long sessions | Exercise keyboard and pointer entry points with real fonts and actual host output. Distinguish UI frame timing from TeX convergence and physical scan-out. |

The engine-off editing adapter uses instrumented glyphs and source addresses. The normal desktop Lua workspace uses the continuously mounted ProseMirror and MathLive editors. Never feed native pixels back into either document. TeX SP are 1/65536 TeX pt, CSS uses 96 px per inch, PDF uses 72 bp per inch. Device-pixel scaling belongs to the canvas backing store only.

## Findings and regression routes

| Reproduction or failure | Root and change | Verification |
|---|---|---|
| A slow font followed by a burst of revisions, late incremental rows or shuffled IPC | The painter formerly serialized all intermediate draws. Reconstruct complete deltas in protocol order, coalesce submissions and check the session before publishing. The IPC receiver buffers gaps across bootstrap. | `tests/native-frame-stream.test.mjs` uses a blocked painter, 90 revisions, reset and 64 shuffled deliveries. |
| Select across paragraphs, cut several confirmed blocks or click between adjacent baselines | One active DOM clip lost other selection highlights and deletion masks. Replay ProseMirror's range onto confirmed rows. Mask removed owners until the new sheet arrives. Prefer actual line containment and use the same physical units on both axes. | `tests/native-paragraph-geometry.test.mjs`, `tests/native-surface.test.mjs` and the select-all/collapse browser replay. |
| Combining marks at the hit position | The glyph matcher compared individual UTF-16 code points without canonical equivalence. Match normalized grapheme clusters and retain original editing offsets. | Composed/decomposed accents, emoji, repeated glyphs and page crossings in the geometry suite. |
| Switching the toolbar engine changed its label but retained previous editing metrics | A second object method shadowed the real pagination profile switch and referred to an unbound engine. Use one engine profile setter for line breaking, fonts and pagination. | The desktop browser checks the renderer selector and the document's actual layout profile in both modes. |
| A failed/obsolete PDF left a visible but dead sheet. A registered PDF for the same source revision could not enable editing | The old loader destroyed the mounted PDF before validating new page proxies. Keep a staged document and an independently paintable mounted one. Compare source and registered layout, commit only the desired ticket and gate hits per painted page. | Real PDF.js decode/fail/cancel/zoom replay and semantic fallback acceptance in `tests/native-tex-preview-browser.cjs`. |
| Scroll over hundreds of sheets or update a long paragraph | Every scroll measured every sheet. Every warm row scanned every line. Binary search ordered sheets and share a unique placement index for cold and warm rows. | Counted 300-sheet viewport with folding, rounded and ambiguous row fixtures in `tests/native-page-window.test.mjs`. |
| Native input service replays the completed character in a later frame | An arbitrary timer classified the last composition. Finish on editing intent, consume the labelled completion and its plain echo once. The rich editor keeps its own native DOM composition. | The native input test delivers a late echo across two frames, then inserts the same character as a new action. |
| Editing a paragraph delayed hidden document reflow even after the event queue was clear | The pagination layer polled a fixed 180 ms deadline. Coalesce hidden reflow into the browser's idle work, resume visible layout on an animation frame, and defer during composition. | Real paragraph/baseline, held-host and keyed stress cases. |
| Random replay step 359 removed the last blank line. Minimal sequence is `rj`, Enter, Delete. At step 5 the left arrow could stay on the last blank line | Tiptap's forward-delete handler invoked deleteCurrentNode on a final empty paragraph. The hybrid plane delegated empty paragraph navigation to browser visual line movement, even where TeX collapsed the boundary. Preserve the final forward boundary and navigate adjacent prose blocks through ProseMirror positions. | Observed on published Windows portable and cross-platform headless replay. Minimized case and seed 6168263 checked in. |
| Native/DOM switch left Xe using Lua metrics; first-line marks differed by up to 7.14 CSS px on the macOS runner | Choosing Xe released the engine preference to autodetection. A cached SVG viewBox rescaled marks when the page height changed. Select the requested desktop profile explicitly and draw in current CSS coordinates from model offsets, with the actual formula baseline. | Engine selection checks, draft-to-confirmed glyph and indent comparisons at 144%. |
| Broken or oversized PDF raster can erase the previous frame; a late worker can delay its replacement | Stage and render the resident pages on detached buffers, cancel superseded loads, commit pixels and media boxes together. Native pages continue to scroll while a PDF is being prepared. | Invalid bytes, failed raster, stale request, exact-revision upgrade and zoom of the retained document. |

## Verification history

The [integration PR](https://github.com/AminiamEva/Lineae/pull/72) records the final tested revision, desktop downloads and measured before/after timings. The entries below describe the checkpoints where individual defects were reproduced.

- Reference Windows portable: 29 beforeinput events, median 7.1 ms, P95 8.3 ms and maximum 10.6 ms to a frame with the inserted text; all 29 visible before native confirmation. This single run does not include scan-out.
- Baseline packaged WebView, seed 6168263, 160 actions, 70 observable insertions: input/caret P50 6.9 ms, P95 10.1 ms, max 11.8 ms. 894 browser layouts (99 ms total), 3,346 ms main thread, 691 frame intervals (P95 8.5 ms, max 75.1 ms). Three observed sheet stamps, latest-input-to-sheet P95 1,742.2 ms. These stamps measure convergence separately from typing; the 42,886,056 B raw heap increase includes uncollected objects.
- First implementation passed all 994 top-level ECMAScript module tests. The three-platform real-host matrix for that checkpoint is [run 46160008841](https://github.com/AminiamEva/Lineae/actions/runs/46160008841).
- The subsequent passes add packaged typing with post-GC heap sampling, PDF replacement and retained-page failure injection, font and formula checks and engine-switch/scroll tests. The physical IME candidate window, compositor scan-out and pixel identity across unrelated font installations are outside headless timing evidence.
- First checkpoint passed the native matrix on all three operating systems. Second checkpoint [46161476500](https://github.com/AminiamEva/Lineae/actions/runs/46161476500) failed the strengthened engine switch, empty-line navigation and indent assertions. The subsequent fixes keep those assertions. All 1,225 recursive module tests then passed locally.
- Third checkpoint [46162783201](https://github.com/AminiamEva/Lineae/actions/runs/46162783201) reached the command/formula geometry checks on all three platforms. The stress oracle caught an arrow key reaching the browser's selection before ProseMirror received selectionchange. The desktop test also recorded five hidden repaginations during six input frames. Publish the browser's actual endpoint on keyup and before the next input, and schedule hidden pagination after a paint without another edit. The original cadence and displacement assertions still apply.
- Chromium normalizes the unimplemented input type `insertFromComposition` to an empty string. Treating that packet as a plain event let a second delayed plain echo insert the character twice. The native input path now distinguishes the explicit/plain echo by the value Chromium actually reports.
- Multi-page selection on the packaged frontend exposed a separate history bug. Cut immediately followed by paste grouped both operations into one undo event. Keyboard, menu and formula clipboard operations carry explicit history boundaries; asynchronous toolbar paste checks the destination still has the initiating selection.
- Merged collaborators' #69 (source bytes and editing checkpoints) and #70 (list separators and repeated includes) from `dcdbe52` into the integration branch. No conflicting hunks. The remaining checks run against this combined tree.
- A third review compared multi-page cut, paste, two undo steps and actual host shipouts. Cutting a custom document to an empty body produced a valid rtex file with `pages: 0` and no PDF. The desktop had handled only its exact default template. Supply a blank editing sheet for an authored empty body, keeping the project manifest, source bytes, comments and undo history independent of the preview. The Windows host probe observed one converged page with the original custom geometry.
- A previously untested font cancellation case held revision one indefinitely while revision two no longer needed that font. The new frame stream invalidates that outstanding paint and allows the latest full layout to prepare immediately, while retaining a newer warm paragraph across an older arriving base. Raster dimensions are checked before the mounted native sheet is replaced.
- A six-frame typing replay exposed a second source of full pagination. The project presentation listener invalidated the measured paper after every ordinary edit, including sessions with no project. Restrict project selection and layout work to composed documents. In ordinary documents a change inside one short line now reshapes that paragraph; changes to its measured height or to the document structure still run full pagination.
- Integration with #71 and #73 preserved compact page spacing, header/footer guides, statistics and zoom. The existing project test caught Settings moving to the opposite edge of the footer. Put Settings next to the project toggle and use the ordered sheets for the reading-page counter. Reading page 241 of 300 now takes at most nine sheet geometry reads; folded pages keep their physical numbers.
- The actual Windows startup check found that the guarded blank body for custom documents also changed the built-in startup sheet. The native host validates that single built-in sheet byte for byte, so first launch waited in the trust dialog. Preserve the original startup bytes for the default document and keep the guarded body for custom preambles. The desktop startup test exercises the real host and WebView without accepting a dialog.
- A 375-pixel Edge run passed, but the Windows release runner still clipped the zoom controls. Reducing available width by a classic scrollbar reproduced the failure locally (49 pixels available for a 62-pixel control). The integrated layout keeps main's responsive Settings placement and compact zoom readout from #74 and #75. The browser regression now checks both 375 and 358 CSS pixels, including all three mode labels.
- At `5851c77`, the real portable passed 1,000 editing operations, then failed a separate cold start in MiKTeX's font loader. Setting a test font-cache directory beneath an ordinary file reproduced the same unusable initial page. Giving the compiler a disposable writable cache with read access to the normal installed fonts restored composition, continuous typing and native ink. The Windows host preserves the configured cache first, adds private storage inside its build directory, and keeps the remaining distribution caches readable. The WebView gate exercises both normal and unwritable configured caches.

## User-visible acceptance cases

| Reported behaviour | Evidence and acceptance condition |
|---|---|
| 1. Horizontal or vertical character jumps | Sample the same glyph in live, retained and rtex ink at 144% zoom. The real-host replay asserts at most 2 CSS px per axis. |
| 2. Baseline sinks when the editor loses ownership | Compare the measured font baseline at the DOM insertion point with the rtex baseline for the same grapheme. Cover Fandol, Latin Modern and mixed CJK. |
| 3. Paragraph layout disagrees between engines | Compare complete lines of ordinary, justified and styled text, first-line indent and a three-page paragraph. Real TeX owns final wrapping and page breaks. |
| 4. Switching renderers moves ink or the caret | Sample the first shaped equation, focused equation, retained copy and final page. Switching the desktop engine also changes the actual document layout profile. |
| 5. Typed text arrives late or flickers | Hold a native frame across typing, deletion, inline commands and Chinese preedit. Sample visible DOM ranges and page ownership on animation frames. Measure input latency separately from TeX convergence. |
| 6. Newline swallows characters | Split imported styled text and continue with ASCII, Han and a following paragraph. Check the ProseMirror tree and saved TeX. |
| 7. Typing `rj` displays twice | Resolve three identical paragraphs by source span and occurrence, click the second, edit, rebind a remounted view and verify both ink and source. |
| 8. Several Enters put ink above the editor | Compare row and caret positions after empty paragraphs, then reopen the saved source. The packaged WebView replays four successive Enters. |
| 9. Keyboard and visual caret diverge | Real browser endpoints drive horizontal navigation. Test Home/End, moving over an empty paragraph, direction changes and replacing a range. An independent string-and-offset oracle checks every seeded action. |
| 10. Clicking or selecting the sheet addresses a different character | Exercise source-byte, grapheme, TeX and CSS coordinates with repeated content, combining accents, wrapped lines, non-integer zoom, cross-page selection, cut and paste. |
| 11. Nonprinting marks drift | Measure indent and paragraph marks on the editing and final sheet, including the first Han heading. Their origin tracks the canvas backing pixels. |
| 12. Formula exit briefly shows a placeholder frame | Exercise an open command, empty formula, radical and fraction during blur, erase, undo and completion. A pending formula retains the shaped MathLive ink. |
| 13. Formula editing and final output separate | Compare fraction arguments and the main glyph on the first, active, retained and native frames. Also test inline formula edits next to prose. |
| 14. A delayed native result overwrites a newer edit | Withhold fonts, supersede frames, reverse 64 event sequences, cancel PDF rasterization and change sessions. The queued renderer has no path to mutate the document or its history. |
| 15. Pagination or scrolling jumps on redraw | Compare sheet position around confirmation, viewport selection across sheets and residents during a PDF replacement. A seven-page PDF replay moves from page one to seven while page one is being rasterized. |
| 16. First paint displays stale File buttons | Hold the application's editor bundle on cold startup. Assert the unassembled controls are invisible, then release the bundle and find the working ribbon. |
| 17. Toolbar and scroll interfere | Check ribbon hit order during scroll and preserve the floating translucent ribbon from #67. Editing follows the real toolbar clearance. The window and the paper have a single active scroll owner. |

## Three independent review passes

1. **Authority and event order.** Follow a transaction through source capture, dependency manifests, Rust IPC delivery, revisioned page deltas, font loading, PDF failure and native presentation. Reorder, duplicate, cancel and supersede messages. Exercise undo and source reopening independently of painted revision.
2. **Geometry and ownership.** Compare source positions and real host output with intermediate DOM ranges, canvas origins, page numbers, selected spans, shaping and formula baselines. Differentiate a legitimate TeX line break from a second displacement at handoff.
3. **Adversarial editing and lifecycle.** Run the same portable product with an independent text/selection oracle, preedit, file reopen, engine changes, fast scrolling, cross-page clipboard, a custom document cleared to zero TeX pages, and a PDF worker that is still painting during a scroll. The published reference failed the 1,000-action run at action 359. The Windows candidate at `4ac59b1` completed all 1,000 actions. A subsequent test reproduced two visible pages without candidate pixels during PDF replacement. The renderer now rechecks the viewport after each asynchronous raster.

At `2e0b28e`, all 1,365 recursive Node tests passed. The shipped frontend with real Windows LuaLaTeX passed three-page clipboard and save/reopen, 160 seeded editing operations, CJK composition, command entry and formulas. At 144% zoom the largest measured Han glyph displacement in the three test paragraphs was 0.102 CSS px, indent displacement was 0.057 px and the command fraction was within 0.179 px on either axis. Input/frame measurements exclude physical display scan-out.

## Independent reproduction

Build the application in the repository's Actions workflows. A downloaded frontend bundle can be passed to the browser tests using `LINEAE_TEST_BUNDLE`. Use its matching MathLive resources and the repository's pinned PDF.js. Set `RTEX_EXECUTABLE`, `RTEX_TEXDIR` and `RTEX_TEXLIVE_BIN` to the verified rtex distribution and TeX installation. The Windows WebView run uses the extracted portable bundle and an isolated profile.

```sh
node --test 'tests/**/*.test.mjs'
node tests/native-hybrid-baseline-browser.cjs --app
node tests/native-tex-preview-browser.cjs
LINEAE_NATIVE_ONLY=1 node tests/native-tex-preview-browser.cjs
node tests/native-hybrid-typing-webview.cjs /path/to/Lineae-portable.exe
node tests/native-hybrid-typing-webview.cjs /path/to/Lineae-portable.exe --stress --soak
gh workflow run native-tex.yml --ref codex/hybrid-lines-and-cells -f warm_repetitions=1000 -f large_documents=true
gh workflow run macos-release.yml --ref codex/hybrid-lines-and-cells -f publish_preview=false
```
