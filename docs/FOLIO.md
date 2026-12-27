# Folio · source and glyph editing experiment

Folio is a standalone editor under `apps/web/folio/`. It leaves the shipping Lineae kernel, its document views and its Xe/Lua settings untouched. The research question is whether a glyph, a paper gesture and the exact authored TeX argument can share one owner even when several objects have identical text.

## Run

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
- Choose Song, Kai, Xing or Hei in the Chinese typeface menu. Song uses the bundled FandolSong fonts. The other choices use local fonts with fallback. It leaves the document preamble and output font choice intact. A Chinese input method shows its pending text on paper. Only committing the candidate changes the source.
- Type `#` for inline math or `##` for display math. `$` and `$$` also work. Ctrl/Command+Shift+F, Ctrl/Command+F and Ctrl/Command+Alt+F insert inline, display and numbered equations from prose. Ctrl/Command+M and Ctrl/Command+Shift+M remain available.
- In prose or math, type `\` to filter commands. Use the arrows to move, Enter, Tab or Space to accept, and Escape to dismiss. In prose, type `\\` for a literal backslash. A math command in prose opens an inline field.
- Use Tab or Shift+Tab for empty formula slots. Ctrl/Command+F inserts a fraction in math, Ctrl/Command+2 a root, Ctrl/Command+I an integral. Ctrl/Command+E followed by Shift+C inserts cases. In a matrix, Enter adds a row. The toolbar adds and removes rows and columns. Ctrl/Command+Shift+J leaves the formula.
- In ordinary formulas Enter commits, Shift+Enter splits a line at the outer level, and Escape discards the current draft. At an edge use Left or Right to leave and return. The Source pane shows the safe draft. Select an argument in Source and use **Show on paper** to return to its editable branch.
- Click the source interval in the footer and hover a glyph. The outline and readout show its source spelling, advance box, baseline and OpenType glyph ID where available. Turn it off with the same control. The footer also switches English and Chinese.
- Open UTF-8 TeX, TeX with image files, or a ZIP project. **Save .tex** exports only source. **Save project** includes the main file and resources. Saves are browser downloads. Original files stay in place.

## Design

The behavioral reference is [Texlode's editing demonstration](https://www.texlode.com/features/). Its [integration description](https://www.texlode.com/integrate/) discusses structured page data and canvas rendering. The public [LuaTeX benchmark](https://github.com/texlode/luatex-benchmark) gives context for compiler-based work. These materials describe observable behavior and selected interfaces. They do not establish the complete internal algorithm. No Texlode code or assets are included here.

Folio uses a local compositor so input never waits for a compiler. The trade-off is a narrower language and approximate typography. Compiler output remains the accuracy reference.

1. **Source ownership.** `model.mjs` keeps the original string, one selection, and reversible ordered splices. `parse.mjs` scans balanced groups, comments, literals, environments, marks and delimiters. Ranges are half-open UTF-16 coordinates. An outer command, a path, a cell and a caption can each have different edit boundaries. `source.mjs` converts CodeMirror's normalized positions with separate pre- and post-edit line maps. This retains mixed endings and untouched content.
2. **Composition.** `type.mjs` uses local Latin Modern OpenType outlines, advances and pair kerning. The default Chinese preview uses FandolSong. Unavailable glyphs use measured fallback fonts. The compositor takes type and baseline sizes from Lineae's LaTeX class tables and converts TeX points at 96/72.27 CSS pixels per point. Inline and display math use the surrounding size and the editor's Computer Modern profile. `layout.mjs` segments graphemes, breaks paragraphs by minimizing line costs, places boxes in pages and produces both caret stops and hit regions. Rows cache local geometry for one revision, including the dimensions of inline objects. Each occurrence binds its own current source runs. Chinese punctuation constraints, script gaps and grapheme boundaries participate in wrapping. Parsing and pagination still scan the document.
3. **Interaction.** `surface.mjs` paints visible pages and maps scaled pointer positions into the same coordinate space. It keeps the caret and math fields separate from page ink. `rebase.mjs` maps each unchanged field through ordered edits before publishing its new address. `damage.mjs` compares previous and next rows, rules and selection paint to redraw the affected band. Moving text may still reflow following pages. `focus.mjs` projects visible words through actual source ranges and CodeMirror line boxes. A wrapped boundary has two visual sides. A visible escape such as `\\&` owns its complete spelling. Two source positions can also share one painted edge between styles. This is why searching for matching text or assuming a character per glyph fails.
4. **Local transactions.** `operations.mjs` targets scoped ranges, protects structural syntax, and keeps one inverse per gesture. `formula.mjs` uses the installed MathLive model for live layout and editing. It walks the actual argument branch and checks both sides against the original spelling. Exact inverse selection is bounded to 128 math positions and 2,048 source units. An ambiguous selection falls back to the whole formula body. Committing can normalize the changed formula's notation. Formula comments and annotations have extra preservation guards.
5. **Resource lifetime.** `files.mjs` preserves imported project resources and includes newly inserted images only while referenced. A decoded image may request reflow only for its own active resource. Settings, image resize and formula previews are drafts. Committing publishes one source transaction.

## Scope

| Editable | Boundary |
| --- | --- |
| Paragraphs, chapter and section headings, common font marks, named text colors, link labels | Styles edit the visible argument. Some simple one-argument style aliases declared in the preamble are recognized. |
| Itemize and enumerate | Simple lists. Nested environments and custom labels do not have a full visual editor. |
| Rectangular tabular and tabularx | Cell contents and row/column structure. Column widths and rules are schematic. Merged cells and complex specs can stay in Source. |
| Local pictures, simple figures and captions | Raster assets are the portable baseline. Browser image support and TeX driver support differ. Float placement and wrapping are approximate. |
| Inline math, display delimiters, equation, simple declared macros | MathLive controls formula layout. Reversible macro forms are selected in `declarations.mjs`. General TeX expansion, package execution and arbitrary environment semantics are out of scope. |
| Page settings | Literal class size, uniform geometry margin and line spread where the preamble admits a safe edit. |

A one-to-one edit relationship means that each accepted edit targets one proven occurrence or one explicit structural transaction. It does not imply one glyph per source character. Generated numbering, control syntax and comments need not own selectable ink. Unknown content is retained in source and may appear as a source object. Double-click a source object to edit its range in Source. A rejected operation leaves the source intact.

The compositor targets horizontal prose and ordinary page-sized objects. Complex script shaping, bidirectional layout, oversized unsplittable rows, exact TeX glue, native page breaking, multi-file expansion and full TeX fidelity remain open. A document that selects arbitrary system fonts, a browser extension that forces its own stylesheet, or a missing local Kai or Xing face may differ from native TeX. Browser UI has been exercised in Chromium on Windows. Other browser engines, touch input and platform IMEs need separate checks.

## Checks

```sh
npm run build
npm run build:folio -- --portable
node --test tests/folio-*.test.mjs
node tests/folio-browser.mjs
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
