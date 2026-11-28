# Hybrid editor stabilisation

Baseline: `903f788`. The branch starts after the ribbon changes in #67 and #68. The published `1ec9e3d8` portable has the same editing code. Keep TeX as the final layout authority and ProseMirror as the editing and history authority. Build the app in Actions and exercise its packaged WebView.

## Review ledger

| Review | Paths and boundaries | Finding / verification in progress |
| --- | --- | --- |
| Input to presentation | ProseMirror transactions and changed blocks, standalone source history, project snapshot and UTF-8 spans, Rust stdout/IPC, full-page deltas and warm rows, PDF fallback | An old font load queues a repaint for every intermediate revision. The live event receiver also drops lower sequence numbers after receiving a higher one. Check revision ordering independently of IPC timing. |
| Paper to editing | Physical canvas origin, page zoom, paragraph ownership, editing font probes, provisional glyph snapshots, semantic and DOM selections, MathLive focus and IME | One active-block clip cannot display a range on another sheet. Removed paragraphs, stale masks, combining marks and clicks near adjacent lines need adversarial tests. |
| Integration and lifecycle | Pagination, selection restore, formula and prose commands, toolbar and scroll clearance, engine changes, portable launch, saved source, long sessions | Exercise keyboard and pointer entry points with real fonts and actual host output. Distinguish UI frame timing from TeX convergence and physical scan-out. |

The engine-off editing adapter uses instrumented glyphs and source addresses. The normal desktop Lua workspace uses the continuously mounted ProseMirror and MathLive editors. Never feed native pixels back into either document. TeX SP are 1/65536 TeX pt, CSS uses 96 px per inch, PDF uses 72 bp per inch. Device-pixel scaling belongs to the canvas backing store only.

## Evidence in progress

- Reference Windows portable: 29 beforeinput events, median 7.1 ms, P95 8.3 ms and maximum 10.6 ms to a frame with the inserted text; all 29 visible before native confirmation. This single run does not include scan-out.
- Pending: three independent review passes, regression fixtures, stress replay, post-change measurements, remote matrix and packaged application checks. Update this record with actual outcomes and remaining verification limits.
