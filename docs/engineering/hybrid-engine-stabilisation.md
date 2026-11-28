# Hybrid editor stabilisation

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
gh workflow run native-tex.yml --ref codex/hybrid-stabilisation -f warm_repetitions=1000 -f large_documents=true
gh workflow run macos-release.yml --ref codex/hybrid-stabilisation -f publish_preview=false
```
