# Folio · source and glyph editing experiment

Folio runs standalone or as a third editing surface in the Lineae desktop app. The regular XeLaTeX and LuaLaTeX modes share their original editor and retain their engine preferences. The research question is whether a glyph, a paper gesture and the exact authored TeX argument can share one owner even when several objects have identical text.

## Desktop

Turn on **Enable Beta** (启用 Beta) to the left of the XeLaTeX/LuaLaTeX button in the desktop status bar of an open local TeX document. Turn it off to return to your previous editor. Switching the engine keeps Beta active and retains the manuscript, selection and history until the next editor is ready. The desktop shell routes supported ribbon commands, Document, Source, Split and zoom to the active surface. On Windows, extract the desktop ZIP with its rtex and templates folders. No Node or Playwright installation is needed for this path. Install the selected XeLaTeX or LuaLaTeX engine and the document's packages. The desktop trust prompt applies. If you decline compilation, use Source for content that requires TeX.

The active source buffer is shared with the existing desktop save workflow. Ctrl+S saves the document. Export ZIP includes resources. In a project the paper edits the active TeX file. A standalone TeX save alone cannot transport image bytes. Use a project or Export ZIP for inserted images.

The first desktop milestone covers core editing. See [editing sequences](EDITING_FEATURE_CONTRACT.md#folio-in-lineae-desktop). The full Lineae ribbon, module managers, collaborative documents, multi-file rich composition, odd/even page-style editors and every package-specific editor are not replicated inside this surface. Return to the regular editor for those operations.

## XeLaTeX Beta

Select **XeLaTeX** and then **Beta**. The desktop session uses the local XeLaTeX installation. The regular rich editor, standalone experiment and LuaLaTeX Beta retain their own rendering paths.

1. The current source, main path and selected attachments identify one compilation. The clean PDF supplies the paper and export. For an empty document that would emit no page, a temporary empty horizontal box produces a blank native sheet. Saving always uses the original source.
2. A disposable second compilation emits source boundary identifiers, native strut metrics, font em and line measure as marked content. A LaTeX output hook brackets the page body so a paragraph can span pages without acquiring running headers or page numbers. None of these annotations enter the saved manuscript.
3. The local PDF.js reader extracts font advances, text positioning, rule bounds and image transforms in PDF coordinates. The editor checks page size, glyph order, fonts, positions, rules and images against the clean output before binding unique occurrence ranges. A changed page or ambiguous interval loses its paper targets. Source remains editable even if the entire observation fails.
4. The active field accepts input while a new compilation is running. A temporary single-line control starts on the verified baseline. It shows the edited text, the current selection and any underlined IME preedit. The candidate anchor follows the preedit caret. Only the current input text accepts pointer hits while an older sheet is visible. MathLive handles active formula input. Only native output owns paper line breaks, pagination and printable ink. An old revision cannot enable export.

Desktop Xe edits invalidate export immediately and group adjacent keystrokes before launching the compiler. A single revision request runs the clean and instrumented jobs in separate disposable directories in parallel. Simple documents can finish after one pass when the source, staged dependencies, auxiliary files and log all satisfy the fast path. Other documents keep the normal cross-reference convergence checks. The first load and cached history do not wait for typing to settle.

While the PDF is compiling, desktop Xe can also display a complete native XDV sheet. A resident XeTeX process loads a restricted writing-paper preamble once. It caches unmarked and instrumented paragraph boxes separately by slot, exact TeX tokens and incoming depth, restores outgoing depth, and lets TeX assemble the page. The reader checks shipout links, glyph IDs, positions and source boundaries. The first clean PDF calibrates the sheet for this session and preamble. The renderer uses the captured font outlines at XeTeX coordinates. Rasterization can differ slightly from PDF.js.

The resident path accepts up to 32 pages, 512 paragraphs and 96 KiB of source (88 KiB of body text) in selected article and ctexart configurations. It handles ordinary paragraphs, escaped punctuation and nested local font commands. It checks the complete page chain in both shipouts, excludes headers and page numbers from text binding, and reuses unchanged pages. The independent Xe reader draws the glyph IDs from the original font files with OpenType outlines. No live result enables export. Attached files, arbitrary macros, formulas, figures, tables, missing fonts, unsupported records and uncertain mappings keep the full compiler in charge.

In the full path, the clean PDF remains visible even when no source mapping can be proved. The parser recognizes headings, descriptions, nested lists, tables with spanning cells, common text wrappers, theorem bodies, boxes, columns and declared prose environments. A plain body inside an unfamiliar environment can also be tested against native marks. One source interval must have one printed occurrence. Each argument, footnote and AMS alignment cell is validated separately. Editing changes the original source interval. Repeated or hidden bodies, literal code and graphics stay available in Source. Packages and external tools still need to be available to the local compiler under the existing trust and shell restrictions.

[texlode](https://www.texlode.com/integrate/) describes paragraph-level updates and structured layout data. [TeXpresso](https://github.com/let-def/texpresso#design) describes engine rollback. This experiment uses a stock local XeLaTeX process, bounded paragraph storage and an independent XDV reader. Custom output routines, missing Unicode mappings, rotated text and complex nested material can leave read-only areas.

Run the Xe checks with the repository's normal dependencies, Playwright Chromium and XeLaTeX installed. The browser harness restricts native input to fixed fixtures and runs the compiler in temporary directories.

```sh
npm run build
npm run build:folio
node --test tests/folio-xe-*.test.mjs
node tests/folio-xe-host-browser.mjs
node tests/folio-xe-browser.mjs
node tests/folio-xe-prose-browser.mjs
node tests/folio-xe-recovery-browser.mjs
```

## Run standalone

Use the repository's normal Node setup and install the pinned Lineae MathLive runtime on a clean checkout.

```sh
npm ci
npm run vendor:mathlive
npm run start:folio
```

Open [Folio](http://127.0.0.1:8051/folio/). For distribution, run `npm run build:folio -- --portable`. Open `artifacts/native-tex/Lineae-Folio.html` directly or extract `Lineae-Folio.zip` and open its top-level `index.html`. Both artifacts contain the scripts, fonts and notices needed offline. No compiler or server is needed for these artifacts.

- Click text on paper and type. Select a word and apply a style. Drag the left grip to reorder blocks. Enter splits a paragraph or list item. A second Enter on a final empty item exits the list.
- Use Tab and Shift+Tab in tables. Tab in the last cell adds a row. Row and column controls appear when editing a table. Select a picture to resize or replace it.
- Move over a word or an object on either side of Split, or place the caret there. The two outlines identify the same occurrence. They do not select text for replacement. **Highlight matching elements** in the footer toggles them and starts on for testing.
- In Draft, choose Song, Kai, Xing or Hei in the Chinese typeface menu. Song uses the bundled FandolSong fonts. The other choices use local fonts with fallback. It leaves the document preamble and output font choice intact. A Chinese input method shows its pending text on paper. Only committing the candidate changes the source.
- Type `#`, `##` or `###` at the start of an empty paragraph to create a numbered heading. Use `$` for inline math and `$$` for display math. Ctrl/Command+Shift+F, Ctrl/Command+F and Ctrl/Command+Alt+F insert inline, display and numbered equations from prose. Ctrl/Command+M and Ctrl/Command+Shift+M remain available.
- In prose or math, type `\` to filter commands. Use the arrows to move, Enter, Tab or Space to accept, and Escape to dismiss. In prose, type `\\` for a literal backslash. A math command in prose opens an inline field.
- Use Tab or Shift+Tab for empty formula slots. Ctrl/Command+F inserts a fraction in math, Ctrl/Command+2 a root, Ctrl/Command+I an integral. Ctrl/Command+E followed by Shift+C inserts cases. In a matrix, Enter adds a row. The toolbar adds and removes rows and columns. Ctrl/Command+Shift+J leaves the formula.
- In ordinary formulas Enter commits, Shift+Enter splits a line at the outer level, and Escape discards the current draft. At an edge use Left or Right to leave and return. The Source pane shows the safe draft. Select an argument in Source and use **Show on paper** to return to its editable branch.
- Click the source interval in the footer and hover a glyph. The outline and readout show its source spelling, advance box, baseline and OpenType glyph ID where available. Turn it off with the same control. The footer also switches English and Chinese.
- Open UTF-8 TeX, TeX with image files, or a ZIP project. **Save .tex** exports only source. **Save project** includes the main file and resources. Saves are browser downloads. Original files stay in place.

## Research and implementation decision

[The TeXlode author's TUG preprint, sections 4 and 5](https://www.tug.org/tug2026/preprints/lode-realtime.pdf) describes a persistent LuaTeX process. It extracts positioned glyphs and rules after line breaking. Canvas draws those outlines at TeX coordinates. Paragraphs appear over cached positions while a separate pass updates pagination. Footnotes, counters and externally defined paragraph shapes can prevent isolation.

The [current product guide](https://www.texlode.com/guides/how-texlode-works/) describes chapter refreshes and a manual full refresh. It distinguishes PDF generation from the print pages and a separate whole-source LaTeX run. [Compatibility notes](https://www.texlode.com/guides/latex-differences/) describe unsupported commands and specific rendering differences. [Release notes](https://www.texlode.com/updates/) identify caret positions inside ligatures and navigation through split paragraphs as real editing concerns. The public [benchmark](https://github.com/texlode/luatex-benchmark) isolates single-box line breaking. It does not publish the product's source mapping algorithm or measure end-to-end typing latency.

| Option | What Lineae gains | What still has to be solved |
| --- | --- | --- |
| Direct [rtex](https://github.com/HenryXiaoYang/realtime-tex) display | Resident LuaLaTeX, document state, glyphs, paragraph packets, page deltas, PDF output | A display list does not decide which author expression a user can edit. |
| Independent Lua server | Control over token instrumentation and the exact point at which glyph provenance is recorded | Context capture, callbacks, macro state, counter replay, font handling, placement, failure recovery, export and parity testing become Lineae responsibilities. A fast isolated box establishes only the lower-level feasibility. |
| **Experiment in this branch** | Reuse the existing rtex runtime, renderer and fonts. Implement the ownership and incremental presentation rules in Folio. | Keep explicit draft and convergence states. Verify the mapping for new constructs against real packets and independent PDFs. |

The experiment takes the third route. No TeXlode implementation or assets are incorporated. The endpoint runs entirely on the local machine. It requires a real TeX installation. Transferring a page to an external server is unnecessary.

### Run with the native layout

Install the project dependencies, pinned MathLive and Playwright Chromium. Use a local LuaLaTeX with the example packages and Lineae's matching rtex 0.0.9 distribution, including its support files. Set `LINEAE_RTEX_PATH` to the executable unless staged under `apps/desktop/src-tauri/resources/rtex/bin` or available on PATH.

```sh
npm run prebuild
npm run start:folio:native
```

The build stages the same PDF.js module, worker, fonts and CMaps as the
desktop app. The launcher serves those files only inside its offline
Chromium context, using a reserved origin and no listening port. Pages
with unsupported drawing commands can then display their registered PDF.

On Windows x64, `npm run build:folio -- --native` also packages the local Lineae rtex distribution, its support files and the Playwright Node libraries with their notices. Extract the generated Windows ZIP completely and open `Lineae-Folio.cmd`. The host still needs Node 20 or newer, Chromium for the included Playwright, and LuaLaTeX plus kpsewhich on PATH. The launcher checks those dependencies with `node scripts/folio-native.mjs --check`. Visible sessions retain downloads in the user's `Downloads/Lineae` folder, choosing a fresh filename on collision.

The launcher opens an isolated Chromium through a local process pipe. Trust only documents whose TeX and dependencies you are willing to run locally. The temporary directory and offline browser do not sandbox LuaLaTeX. Declining keeps the draft editable. Click the typesetter in the footer to switch modes. The PDF button is available only for the matching converged revision. It requests a clean export from the session. This standalone launcher is a separate way to run the same paper editor.

### Who owns a displayed glyph

1. A source transaction updates the manuscript and selection. A safe single-row edit can echo immediately at the last native caret. Only its block needs provisional shaping. A structural edit may require a separate draft. Parsing and rebasing still inspect the document.
2. The host computes a UTF-8 byte patch, acknowledges its revision and returns source spans for the requested staged TeX files. The active buffer stays separate from those lookup paths. It continues reading paragraph and page events while newer edits arrive. The browser checks session identity, source revision, engine generation, context, placement and resource readiness. Superseded page deltas may be needed internally to reconstruct a later frame. At EOF or quit, the patched rtex CLI stops reading session events, closes the TeX session and joins the output writer. This keeps the parent alive while its workers release inherited pipes. A slow start or compile can still need the host’s existing process-tree timeout.
3. `native-rows.mjs` associates source spans with parsed blocks and actual placed rows. The same transformed coordinates serve selection, caret, linked focus and mouse targeting. Ambiguous placements stay visible without invented edit targets. An outer formula is one edit object. MathLive temporarily owns the focused formula. Its safe source patch retains the authored delimiters and surrounding syntax. Ligature interiors may have estimated stops.
4. `native-layout.mjs` binds fonts and positioned drawing operations. Paired math boundaries can be accepted in paragraph packets. A warm frame may replace a paragraph only when the previous page positions remain valid and the other source regions can be rebound safely. A changed line count invalidates the old pagination. With verified paragraph context and a single reusable origin, the editor can display the new Lua paragraph box provisionally in its own coordinates. It moves the remaining ink and hit regions together until the full layout arrives. Unsafe placements, structural edits that cross pages and unsupported operations can still require a draft. This branch has no independent chapter paginator.
5. `native-ink.mjs` reuses a native backing canvas per visible page, independent of selection paint. A current paragraph packet does not certify a final PDF. Unsupported operations use `native-pdf.mjs` to prepare all pages of the same revision before publication. A registered PDF can retain confirmed hit regions. A separate export has no guaranteed placement correspondence. Use Source for unmapped material.

### Reproduce the observations

```sh
node tests/folio-rtex-host.mjs
node tests/folio-routing.mjs
node tests/folio-native-browser.mjs
node tests/folio-native-math-browser.mjs
node tests/folio-native-structure.mjs
node tests/folio-native-recovery.mjs
node tests/folio-fidelity.mjs
```

The last command also needs Python with pdfminer.six. Set `PYTHON` to choose its interpreter. The checked samples use the Windows rtex build with MiKTeX. These are observations from one machine, with no performance pass threshold.

| Test | Observation |
| --- | --- |
| Isolated Lua box after five warmups, 200 repetitions | Mean CPU time 0.580 ms for short English and 0.555 ms for Chinese with inline math. Includes a glyph-node count, excludes transport and drawing. |
| Four edits to the first paragraph of 14 pages | Paragraph packet received in 8.58, 4.76, 3.53 and 3.18 ms. Settled after 1.27–1.49 s. Only page 1 changed. Other runs varied. |
| Formula, list item, table | Paragraph packets arrived in 3.34, 4.15 and 3.65 ms. Mapped one formula line, two list rows and four cells. |
| Increasing paragraph height | Packet arrived in 4.44 ms with stale pagination. All 14 pages changed on convergence. |
| Changing 11 pt to 12 pt | The preamble route generated a new layout with 15 pages. |
| Three CJK edits | 21.09, 5.81 and 6.60 ms to the local packet. One mixed math paragraph required paired math markers. |
| Native Chromium | All ten example blocks, twelve cells and eleven formulas mapped. Input echo, warm and settled revisions were observed separately. Sampling the image band detected no change during the prose burst. A second fixture exercised page two, IME commit/undo and the second of two identical formulas. |
| Two single-page PDF witnesses | 513 and 295 glyphs. The fonts and glyph IDs agreed. Maximum absolute x difference 0.010257 bp, baseline 0.000707 bp. The exported and independent two-pass LuaLaTeX PDFs rasterized identically at 144 dpi for each fixture. |

Packet times measure the Node side through the observed event, including ACK processing for early events. They exclude editor input, transfer to Chromium, painting and display refresh. The PDF comparison does not establish pixel equality between Canvas and a PDF viewer or equality for arbitrary TeX.

### Known boundaries

- A fully blank table or an empty formula without a baseline stays editable in Draft. Simple `l`, `c` and `r` tables can return to native layout with rows still empty. Folio checks the printed baselines and column positions against the table box. An interior `\hline` or a second printed row must confirm the row spacing. Extra row spacing, stacked cells and ambiguous geometry keep the blank rows in Draft.
- Click unmapped ink to clear the old focus. Double-click a uniquely placed source unit to select it in Source.
- A single paragraph split in the wave fixture moved the image by 15 CSS pixels in both draft and final frames. A long paste moved it by 53 pixels initially, 51 after the Lua paragraph and 51 after full pagination. The image stayed present. This is a remaining provisional displacement, not a guarantee of zero position changes in other documents.
- In the wave fixture, the bare 1200 × 1553 canvas and a Poppler raster at the matching physical scale differed at about 2.23% of grayscale pixels. Every pixel darker than 128 in either had a pixel darker than 181 within two pixels in the other. Smoothing, output rounding and focus overlays can affect the browser view. The byte-preserving source tests and PDF tests serve different purposes.
- Native interaction tests use Windows Chromium, scripted IME composition and synthetic clipboard events. They do not certify the Windows candidate popup, a particular keyboard, another OS or a full TeX distribution.

## Draft compositor

1. **Source ownership.** `model.mjs` keeps the original string, one selection, and reversible ordered splices. `parse.mjs` scans balanced groups, comments, literals, environments, marks and delimiters. Ranges are half-open UTF-16 coordinates. An outer command, a path, a cell and a caption can each have different edit boundaries. `source.mjs` converts CodeMirror's normalized positions with separate pre- and post-edit line maps. This retains mixed endings and untouched content.
2. **Composition.** `type.mjs` uses local Latin Modern OpenType outlines, advances and pair kerning. The default Chinese preview uses FandolSong. Unavailable glyphs use measured fallback fonts. The compositor takes type and baseline sizes from Lineae's LaTeX class tables and converts TeX points at 96/72.27 CSS pixels per point. Inline and display math use the surrounding size and the editor's Computer Modern profile. `layout.mjs` segments graphemes, breaks paragraphs by minimizing line costs, places boxes in pages and produces both caret stops and hit regions. Rows cache local geometry for one revision, including the dimensions of inline objects. Each occurrence binds its own current source runs. Chinese punctuation constraints, script gaps and grapheme boundaries participate in wrapping. Parsing and pagination still scan the document.
3. **Interaction.** `surface.mjs` paints visible pages and maps scaled pointer positions into the same coordinate space. It keeps the caret and math fields separate from page ink. `rebase.mjs` maps each unchanged field through ordered edits before publishing its new address. `damage.mjs` compares previous and next rows, rules and selection paint to redraw the affected band. Moving text may still reflow following pages. `focus.mjs` projects visible words through actual source ranges and CodeMirror line boxes. A wrapped boundary has two visual sides. A visible escape such as `\\&` owns its complete spelling. Two source positions can also share one painted edge between styles. This is why searching for matching text or assuming a character per glyph fails.
4. **Local transactions.** `operations.mjs` targets scoped ranges, protects structural syntax, and keeps one inverse per gesture. `formula.mjs` uses the installed MathLive model for live layout and editing. It walks the actual argument branch and checks both sides against the original spelling. Exact inverse selection is bounded to 128 math positions and 2,048 source units. An ambiguous selection falls back to the whole formula body. Committing can normalize the changed formula's notation. Formula comments and annotations have extra preservation guards.
5. **Resource lifetime.** `files.mjs` preserves imported project resources and includes newly inserted images only while referenced. A decoded image may request reflow only for its own active resource. Settings, image resize and formula previews are drafts. Committing publishes one source transaction.

## Scope

| Editable | Boundary |
| --- | --- |
| Paragraphs, chapter and section headings, common font marks, named text colors, link labels | Styles edit the visible argument. Some simple one-argument style aliases declared in the preamble are recognized. |
| Itemize and enumerate | Automatic markers, item depth and empty-item exit. Complex custom labels remain source-editable. |
| Rectangular tabular and tabularx | Cell contents and row/column structure. Draft column widths and rules are schematic. Merged cells and complex specs can stay in Source. |
| Local pictures, simple figures and captions | Raster assets are the portable baseline. Browser image support and TeX driver support differ. Draft float placement and wrapping are approximate. |
| Inline math, display delimiters, equation, simple declared macros | MathLive controls active inputs and Draft formula layout. Reversible macro forms are selected in `declarations.mjs`. Full package expansion belongs to LuaLaTeX. |
| Page settings | Literal class size, uniform geometry margin and line spread where the preamble admits a safe edit. |

A one-to-one edit relationship means that each accepted edit targets one proven occurrence or one explicit structural transaction. It does not imply one glyph per source character. Generated numbering, control syntax and comments need not own selectable ink. Unknown content is retained in source and may appear as a source object. Double-click a source object to edit its range in Source. A rejected operation leaves the source intact.

The draft compositor targets horizontal prose and ordinary page-sized objects. Complex script shaping, bidirectional layout, oversized unsplittable rows, exact TeX glue, native page breaking, multi-file expansion and full TeX fidelity remain open. A document that selects arbitrary system fonts, a browser extension that forces its own stylesheet, or a missing local Kai or Xing face may differ from native TeX. Browser UI has been exercised in Chromium on Windows. Other browser engines, touch input and platform IMEs need separate checks.

## Checks

```sh
npm run build
npm run build:folio -- --portable
node --test tests/folio-*.test.mjs
node tests/folio-browser.mjs
node tests/folio-basics-browser.mjs
node tests/folio-flow-browser.mjs
node tests/folio-focus-browser.mjs
node tests/folio-math-browser.mjs
node tests/folio-font-browser.mjs
node tests/folio-browser.mjs http://127.0.0.1:8051/folio/
```

The browser checks use Playwright Chromium. The document and font checks accept an optional file or HTTP URL. The font check compares identical documents with different Chromium defaults and verifies actual loaded faces, sizes, line breaks and pixels. The math harness uses an isolated local server. The flow check records canvas pixels and math fields across frames and exports a typed fraction and matrix to `test-results/folio-keyboard.tex`. The general browser test enables test access with `?inspect`, then uses clicks, keyboard input, composition events, file selection and downloads. Verify the exported sample by extracting `test-results/folio-sample.zip` and running the following from the extracted folder.

```sh
xelatex -no-shell-escape -halt-on-error "Wave motion.tex"
lualatex -no-shell-escape -halt-on-error "Wave motion.tex"
```

Check the title, picture, standing-wave equation, two list entries and table. A successful compile tests the source and its resources. It cannot certify identical page geometry.
