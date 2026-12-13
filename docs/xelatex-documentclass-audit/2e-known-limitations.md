# Block 2E known limitations

These are the remaining, deliberately unfixed differences after steps 1-14.
They are recorded with the narrowest current owner; each is a candidate for a
follow-up when its prerequisite is modelled.

| Area | Limitation | Evidence |
| --- | --- | --- |
| Package ownership | Opaque/dynamic `\newfloat`, `\DeclareFloatingEnvironment`, conditionals and macro-valued package options stay Raw; no TeX expansion is attempted. | `tests/block-2e-step1.test.mjs` asserts Raw source preservation. |
| Graphics paths | EPS/PS loadability is inferred from declared driver/extension, not file inspection or Ghostscript. Included `.sty`/`\input` declarations are not loaded; only the supplied preamble is scanned. | Step 2 tests cover literal `\graphicspath`/rule/extension order and real `.log`; dynamic rules stay pending. |
| Graphics boxes | Adjustbox frame/bgcolor/rounded-frame decoration keys are source-preserved but only approximate geometrically; unknown graphics keys make the geometry non-authoritative. Classic graphics two-optional syntax and arbitrary adjustbox bodies stay Raw. | `geometry.unsupported`/`complete:false` and `tests/block-2e-step3.test.mjs`. |
| Captions | `\captionsetup` command scoping is not interpreted; only package options are modelled. Non-article class caption internals are not evaluated; incompatible combinations are preserved rather than rewritten. | Step 4 report and PDF matrix. |
| Subfigures | `\subfloat`/legacy `\subfigure` command forms are parsed/option-tested but the editor imports only `subfigure`/`subtable` environments; command-form figures remain Raw. Tabular-based subtables whose body is not one image/TikZ expression stay Raw. | `tests/block-2e-step5*.test.mjs`; `subfigureEnvironments()` only scans environments. |
| Custom floats | Structural row/column editing helpers do not yet consume the declared custom-float map for all advanced edits. | Step 6 report. |
| Output routine | Article documents with section headings/display math and no clear/odd break keep the 1F text pagination fallback; float queue applies to chaptered/explicit-clear documents. | Step 7 report; joint page model regression guard. |
| Two-column/placement | TeX Live 2025 `dblfloatfix` and combined `stfloats+dblfloatfix` differ from preview/fail in real XeLaTeX; preview treats them as one non-additive capability. `dpfloat` with an explicit `\clearpage` dead-cycles in real XeLaTeX and is not reproduced. | Step 8 PDF/browser tests. |
| Wrapping | `picins` standalone `\parpic` is modelled, but inline `\parpic` stays Raw; `cutwin` remains Raw. Inside/outside live layout uses odd parity unless page parity is supplied. `wrapfig[verbose]` logs are not emitted by the preview. | Step 9 report; `picins.sty` absent from TeX Live 2025. |
| Rotation | `lscape`/`pdflscape` publish page orientation/rotate metadata but the editor does not physically reflow into a rotated media box. Non-literal angles stay Raw. | Step 10 browser metadata + PDF `/Rotate` tests. |
| Side captions | Structured `SCfigure`/`SCtable` bodies are limited to existing image/TikZ/tabular parsers; arbitrary bodies stay Raw. SCtable preview uses two sibling DOM blocks styled into one float line. | Step 11 report. |
| floatrow | floatrow table rows remain Raw; `\floatfoot`, dynamic `\floatsetup`, unsupported frames/rules and undeclared environments stay Raw. `E538 sidecaption` cannot be compiled with memoir+floatrow due to `\newfloat` clash; parsing is unit-covered. | Step 12 report. |
| Custom environments | `minimizetable`, `ctab`, `ctabular`, `inlinetable`, `gallery`, `mywrapfigsimp` remain Raw; other complex TikZ/tcolorbox/beamer/AASTeX/margin/stream constructs are Raw by design. | `tests/block-2e-step13.test.mjs` registration outcomes. |
| Acceptance | Rich edits that cannot be proven use Source fallback rather than canonical rewrite. The Block 2D corpus fixture failures are concurrent work, not 2E. | Step 14 report; `corpus-roundtrip` `block-2d-*`. |
