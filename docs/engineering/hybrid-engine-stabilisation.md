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

## Evidence in progress

- Reference Windows portable: 29 beforeinput events, median 7.1 ms, P95 8.3 ms and maximum 10.6 ms to a frame with the inserted text; all 29 visible before native confirmation. This single run does not include scan-out.
- Baseline packaged WebView, seed 6168263, 160 actions, 70 observable insertions: input/caret P50 6.9 ms, P95 10.1 ms, max 11.8 ms. 894 browser layouts (99 ms total), 3,346 ms main thread, 691 frame intervals (P95 8.5 ms, max 75.1 ms). Three observed sheet stamps, latest-input-to-sheet P95 1,742.2 ms. These stamps measure convergence separately from typing; the 42,886,056 B raw heap increase includes uncollected objects.
- First implementation passed all 994 top-level ECMAScript module tests. The three-platform real-host matrix for that checkpoint is [run 46160008841](https://github.com/AminiamEva/Lineae/actions/runs/46160008841).
- In progress: current-head desktop build, seeded replay including post-GC heap, PDF replacement and retained-page failure injection, real font and formula checks, engine-switch/scroll tests and an independent integration pass. The physical IME candidate window, compositor scan-out and pixel identity across unrelated font installations are outside headless timing evidence.
