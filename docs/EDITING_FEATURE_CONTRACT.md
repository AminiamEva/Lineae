# Lineae editing feature contract

This document is the regression contract for Lineae's editing kernel, source
serialization, math editing, image/wrapfigure editing, hoverbars, context menus
and the top ribbon. It describes **observable behavior as implemented today**,
not aspirational behavior. If this document and the code disagree, the code is
the current authority: fix the code or update this document **in the same
change** and disclose the behavioral change.

## Maintenance rule for every collaborator and agent

Before changing any of:

- `apps/web/src/main.js` editing commands, input rules, keymaps, toolbar or ribbon
- `apps/web/src/editor/*` (especially `math-node.js`, `image-node.js`,
  `latex-codec.js`, `paper-behavior.js`, `space-overlay.js`, `source-sync.js`,
  `table-utils.js`, `table-selection.mjs`, `format-controls.js`)
- `apps/web/latex/*` import/serialization of editable content
- `apps/web/src/ui/*float-toolbar*`, `image-panel.js`, `table-hover.js`

you must:

1. Read this document and identify the affected operation sequences.
2. Run the relevant regressions (unit, browser, and XeLaTeX where applicable).
3. If a behavior here changes, is removed, or is intentionally overwritten,
   explicitly report which feature changed, how it now behaves, and get the
   user's confirmation before keeping the change.
4. Update this document and add/extend a focused regression test in the same
   change.

A successful build or a passing screenshot is not evidence that the sequences
below still work. Test the actual sequence and inspect the resulting `.tex`
source.

---

## 1. Document model and source invariants

- Editable documents are ProseMirror trees hosted by Tiptap. Edits are
  transactions; selection mapping, undo and redo rely on the transaction
  history.
- Source mode is a whole-document projection. Applying source replaces the
  rich projection. Rich-source synchronization must not rewrite untouched
  bytes.
- Unsupported or unverified constructs are `raw` nodes/blocks. Editing an
  adjacent supported node must preserve the Raw bytes exactly. `serialize(raw)`
  returns the stored source.
- Paragraphs are separated by a blank line. Canonical block output ends a
  non-final block with `\n\n` (or the document's EOL).
- The parser and serializer must be a fixed point: `import -> export -> import`
  must not drift for supported content, including spaces, blank paragraphs,
  math placeholders, images, wrapfigures and tables.
- Formula editing must not rewrite authored source into a different command.
  Verified scientific alphabets use the registered webfont contract; unverified
  commands remain Raw (see `tests/fixtures/xelatex-3f/`).
- Paragraph/table-cell edge horizontal whitespace is discarded by TeX, so
  canonical block serialization trims it. Literal spaces that must survive are
  represented explicitly (see §2).
- Inline MathLive placeholders (`\placeholder{}`) are editing aids and are
  removed from serialized source (see §7).

---

## 2. Text input sequences and whitespace serialization

### 2.1 Ordinary characters, IME

| Sequence | Behavior |
|---|---|
| Type ordinary text | Inserted as text; composed text uses the IME path (`compositionstart/update/end`). During composition, command input (`$`, `\`, backtick) is not interpreted. |
| Type CJK text | Same transaction path; CJK/Latin spacing and punctuation are normalized by the layout/CJK profile, not by changing source bytes. |
| Mac "backslash then comma" | On macOS controls, `\` followed by `,` commits `、` (see `paper-behavior.js` `macBackslash`). |
| Typed ligatures | Disabled by default (`config.yaml editing.autoReplaceLigatures: false`). When enabled, only `ff fi fl ffi ffl` map to Unicode ligatures after a Latin word and before whitespace/punctuation; code, `textCommand` and code marks are excluded. |
| Backtick inside code block | Inserted literally; never toggles inline code. |
| Auto-pairing `( [ {` | Applies inside code blocks and the code-block dialog, not ordinary prose. |
| Backslash `\` in prose | Opens the document command menu (see §10). Does not insert a literal backslash. |
| `$` | Per `editor.dollar` binding: inserts inline math; if the caret is immediately after an empty inline math node, the second `$` upgrades it to display math. Disabling `dollar` makes `$` ordinary text. |
| `$$` | Toolbar insertion of display math (not a prose text rule). |
| Backtick (non-code) | Single press toggles inline code. A second press within 650 ms at the same position inserts a literal backtick and clears the code mark leak. A third press within 650 ms turns the literal into a code block. |

### 2.2 Spaces

- Typing a space in a paragraph/heading outside a code mark inserts a text node
  with the `typedSpace` mark. It is **not** an ordinary collapsible HTML space.
- Serialization of a `typedSpace` text node replaces every space with
  `\space{}`; therefore N explicitly typed spaces serialize as
  `\space{}\space{}...` (N copies), matching the user-visible example.
- Exception: where ordinary source whitespace is unambiguous, a space between a
  Latin/digit and a non-space character (or between a non-space and a
  Latin/digit) is written as a plain space rather than `\space{}`. This keeps
  imported natural spacing canonical.
- At the end of a paragraph inside `listItem`, `descriptionItem`, `tableCell`
  or `tableHeader`, trailing spaces are protected as `\space{}` before the
  container's trimmed newline; otherwise TeX would discard them and
  re-import would drift.
- At the start/end of a normal paragraph, canonical block serialization trims
  plain spaces and tabs; explicit `\space{}` spelling imported from source is
  retained as a text command/typed space where applicable.
- Backspace/Delete adjacent to a protected space removes the space as a model
  unit; see `space-overlay.js` and `paper-behavior.js deleteBesideSpace`.
- Formatting marks (`¶`, `Mod+8`) draw nonprinting marks, including typed-space
  marks, without changing the source bytes.

### 2.3 Newlines, paragraphs and blank lines

| Sequence | Behavior / source |
|---|---|
| Enter in the middle of a paragraph | ProseMirror `splitBlock`; the two paragraphs serialize with a blank line between them. |
| Enter on an empty top-level paragraph (XeLaTeX/LuaLaTeX or native rich edit) | Splits and sets the left paragraph `blankLine: true`; an empty paragraph with `blankLine: true` serializes as `\strut{}` (otherwise an empty aligned paragraph also gets `\strut{}`). |
| Enter at the start of an existing paragraph | Same as above: the left half is empty, marked `blankLine: true`, caret moves to the right paragraph. Repeated Enter produces a run of `\strut{}` paragraphs separated by blank lines. |
| Blank paragraph with baseline spacing | `blankLine: <number>` serializes as `\vspace{<number>\baselineskip}`. |
| Consecutive blank paragraphs | Each empty paragraph emits `\strut{}` (or the stored `blankLine` spacing) and a blank-line separator. |
| Explicit paragraph terminators | When serialization runs with `explicitParagraphs` (e.g. document export in the Chinese/typeset path), a non-empty paragraph followed by another paragraph ends with `\par` instead of only `\n\n`: `content` + `\par` + blank line. |
| `Mod+Enter` / `hardBreak` | Inserts a `hardBreak` inside the paragraph; serialization writes the hard-break command and keeps the surrounding paragraph as one block. Deleting the last line after a hard break removes the break with the text. |
| `Tab` in prose | Inserts four spaces, or indents the list item/whole paragraph when applicable; inside a table it is left to table navigation. |
| `Shift+Tab` | Outdents a list item/paragraph; removes up to the current run of spaces at the caret; inside a table it is left to table navigation. |
| Enter at the end of a code fence | Applies/commits the code fence language when a fence is open. |
| Enter in an empty list item | Exits/lifts the empty item rather than leaving an unusable nested list. |
| `---` + Enter | Not an implicit rule in current code; horizontal rules are inserted by the ribbon/command `hrule` (`setHorizontalRule`). |

Exact paragraph wrapper order in serialization:
`\noindent`/`\indent` prefix → content or `\strut{}`/`\vspace{...}` →
alignment wrapper `{\raggedright ... \par}` (or left/right/justify) →
line-spacing wrapper `{\linespread{N}\selectfont ... \par}` →
`{\vspace*{...}...\par\vspace*{...}}` →
shading `{\colorbox{...}{\parbox{\linewidth}{...}}}` →
border `{\fbox{\parbox{\linewidth}{...}}}` → blank line.

### 2.4 Hybrid heading input

In LuaLaTeX native rich editing, typing `#` at the start of an empty paragraph
turns it into a heading; repeated `#` at the start continues level 1→2→3. A
space after the `#` run commits the heading. This rule is not active in normal
XeLaTeX rich editing.

---

## 3. Text formatting (marks and inline commands)

- Mark order is fixed during serialization to keep nesting bytes stable.
- `clearFormatting` removes all marks from the selection.
- `format painter` copies the selection typography/style and applies it to the
  next selection; it does not create a second document model.

| Operation | Serialized/behavior |
|---|---|
| Bold (`toggleBold`, `B`, `Mod+B`) | `\textbf{...}`; toggles off at an existing bold range. |
| Italic (`toggleItalic`, `I`; toolbar/float) | `\textit{...}`; `emph`/`textsl` imported forms retain their source command where represented by the LaTeX style stack. |
| Underline (`toggleMark('underline')`, `U`) | `\underline{...}`. |
| Strike (`toggleStrike`, `S`) | `\sout{...}`. |
| Small caps (`toggleSmallCaps`, `sc`) | `\textsc{...}`. |
| Inline code (`toggleCode`) | `\texttt{...}` when exported; the mark carries code protection against text rules. |
| Superscript / subscript | `\textsuperscript{...}` / `\textsubscript{...}`. |
| Text color | `textStyle` color applied through the color palette; `auto`/null clears the override. |
| Font family / font size | `textStyle` `fontFamily` / `fontSize`; choosing the document default size clears the override (no redundant `\fontsize`). Sizes offered: 8,9,10,11,12,14,16,18,20,24,28,32,36,48,60,72 pt. |
| Highlight | `textStyle` background; text float toolbar applies `#fff3a3`. |
| Box / circled | `boxed` / `circled` marks; `\fbox`/`\textcircled` style preservation. |
| Breakable word | `breakableWord` mark; serialized with the assigned break points. |
| Spaces / hyphen / logos | `typedSpace` → `\space{}`; `textCommand` for `\LaTeX{}`, `\TeX{}`, spacing and symbol commands; `dateCommand` preserves the authored date command; `\hyp{}` owns its representation. |
| Clear formatting | Removes all marks; text remains. |
| Format painter | Copies font/mark stack to another selection. |

Text float toolbar (selection hover) contains, in order: color, font family,
font size, **Increase font size**, **Decrease font size**, superscript,
subscript, text highlight (`#fff3a3`), bold, italic, underline, strike,
bullets, numbering, clear formatting. It is shown only for a non-empty,
non-node text selection when the pointer is over the selection or the toolbar
is focused; it hides on click outside, Escape, scroll, blur, or an unavailable
surface.

---

## 4. Paragraph and block operations

- Paragraph alignment: left / center / right / justify. Center/right paragraphs
  with the caret at offset 0 convert back to left on Backspace.
- Indent: `indent` sets `\indent`; `noindent` sets `\noindent`; `toggleIndent`
  (`Mod+I`/`Ctrl+I`) toggles the current paragraph or selected whole
  paragraphs. Toolbar indent decrease/increase adjust the paragraph indent
  level; list items use list indent instead.
- Line spacing, space before, space after, shading and border are paragraph
  attributes serialized in the wrapper order in §2.3.
- Headings: levels 1–3 map to `\section`, `\subsection`, `\subsubsection`
  (class-aware for chaptered classes), with `command` retained when imported
  (e.g. `\chapter`, `\paragraph`). Heading numbering, short title and labels
  are editable via the context menu/ribbon; heading labels are stored on the
  heading.
- Lists: bullet list / ordered list. Ordered styles: decimal,
  decimal-parens, lower-alpha, upper-alpha, lower-roman, upper-roman,
  cjk-heavenly-stem, and custom marker values; `start` is preserved.
  Bullet markers cycle `•`/`◦`/`▪` via `toggleContextMarker`.
  `Indent/Outdent list item` uses list commands, not plain text spaces.
- Description list (`desc` / command menu): inserts a description list with an
  editable term and content.
- Blockquote, horizontal rule, page break (`\newpage`/marker), appendix marker,
  table of contents/document contents marker.
- Theorem/definition/remark-style `theoremBlock` environments (registered
  kinds from `theorem.mjs`), including restatable/starred source metadata.
- Document metadata commands: title, author, date; `\maketitle` stays a layout
  command.
- `leaveEnvironment` (`Mod+J`), `leaveAllEnvironments` (`Mod+Shift+J`) and
  `leaveFile` (`Mod+Alt+J`) leave the nearest text environment, all nested
  environments, or the current project file.
- `toggleContextMarker` cycles ordered-list label style / bullet marker /
  heading numbering according to the nearest applicable node.
- Find (`Mod+e f` / `Mod+F` in context) opens the document find panel with
  replace, match navigation and highlight; it does not rewrite unrelated blocks.
- Source mode is a separate editor; switching body/source/split preserves the
  authored source and resets rich-text history only where the architecture
  states it does.

---

## 5. Tables

### 5.1 Creation and structure

- Insert default table: 2×2, no header row, via ribbon `table`, command menu
  `table`, `Mod+Shift+6` (`editor.insertTable`), or `insertTable` command.
- Supported table families: restricted `tabular`, plus `tabularx`, `tblr`,
  `nicematrix` and `longtable` adapters. Source-backed tables retain their
  original source ranges; edits patch only the changed cell/row/column where
  verified. Atomic tabular cells are not split into prose.
- `continued table` / `Continue` creates the continuation structure when
  available.
- Ribbon/table actions: add row, add column, delete row, delete column, delete
  table, merge cells, split cell, toggle header row/column/cell, table
  alignment left/center/right, `booktabs` toggle, caption, label, borders,
  rule width.
- Context menu when inside a table: insert row below, insert column right,
  delete row, delete column, delete table, plus reference/label actions.
- Hover handles on the paper: clicking the handle at the left of a table
  selects the whole table; the `+` at the row bottom inserts a row below; the
  `+` at the column right inserts a column right. They hide on leave/scroll/
  resize after a short delay.
- `Tab`/`Shift+Tab` inside a table keep native table navigation. Keybindings
  `table.addRow/addColumn/deleteRow/deleteColumn` are available through
  `Mod+E` sequences; a missing native table adapter falls back to Tiptap table
  commands.
- Aligning text inside a normal cell follows the cell/table rules; selecting
  the whole table sets table alignment rather than cell alignment.
- `tableSelection` supports cell/range selection; merged cells preserve
  `colspan`/`rowspan` and source-verified column templates.
- Table source serialization must keep column specifications, rules, merged
  cells, captions, labels and surrounding float bytes fixed unless that exact
  part was edited.

### 5.2 Table panel/float and captions

- Table caption and label are edited through the ribbon; captions stay inside
  the table float. Longtable captions/headers are handled by the longtable
  adapter.
- Image/table caption editing patches only the caption span; caption removal
  and centering toggle delete only the affected source.

---

## 6. Images, figures, wrapfigures and subfigures

### 6.1 Insertion and node attributes

- Insert image via ribbon `Figure`, command `includegraphics`, drag/drop, or
  file picker. Inserted images default to centered, `0.48\textwidth`,
  `figure: false`, caption disabled, `path` set, unless the user picks a
  figure/float.
- A `documentImage` node stores: path, width/height/unit, scale, angle,
  rotation origin, flipH/flipV, keepAspect/keepaspectratio, figure flag,
  placement (`h/t/b/p/H`), align/centered, caption (enabled, numbered, position
  above/below, short), label, wrap flag/kind/type/side/position/logical side/
  movable/width/overhang/lines, parpic source, border/background, resource
  state, and source bytes needed for fidelity (`figureSource`, `graphicsSource`,
  `imageSource`, `tikzSource`, etc.).
- Supported wrappers include `figure`, `figure*`, `wrapfigure`, `wraptable`,
  `wrapfloat`, `floatingfigure`, `floatingtable` and float-row/sidecap forms.
- Source-preserving graphics include `\includegraphics[...]`, `\resizebox`,
  trim/clip options, `\rotatebox`, `\scalebox`, `\parpic`, TikZ drawings and
  `\includesvg`-style forms recognized by `latex/images.mjs`.
- Missing resource: node remains in the document, shows a loading/error/
  unsupported state, and keeps its path/source; it is never silently deleted.

### 6.2 Direct-manipulation resize (pointer on the image)

- Eight resize handles appear on a selected/active image: `nw,n,ne,e,se,s,sw,w`.
- Drag direction determines horizontal `e/w` and/or vertical `n/s` delta. A
  horizontal drag changes width; a purely vertical drag derives width from the
  aspect ratio; width is clamped to `[24px, pageWidth]`.
- Serialized width is `factor` in `0.001` increments followed by `\textwidth`
  (`Math.max(.03, Math.min(1, width/pageWidth))`), and `height` is cleared
  (`height: null`) so LaTeX proportions stay authoritative.
- Preview scaling only changes the rendered `imageFrame` transform; the float
  and caption stay in flow until pointer release. Releasing commits one
  `setNodeMarkup` transaction in a closed history step; cancel/lost capture
  restores the previous width.
- While dragging, a `lineae-image-resize` event reports `{width, wrapWidth}` so
  the image panel fields update live.
- For a wrapped image (`wrap: true`), the anchor edge is the wrap side
  (`left` for `l`, otherwise `right`), the preview keeps that anchor fixed,
  and **both** `width` and `wrapWidth` are committed to the same value;
  `height` is cleared. This is the wrapfigure ↔ inner image size synchronization.
- For a non-wrapped centered/right image the preview anchors at center/right;
  left otherwise.

### 6.3 Crop, appearance, transforms

- Crop mode shows a crop layer; drag handles/rectangle update the crop
  rectangle, **Apply** commits crop attributes/source, **Cancel**/Escape
  restores the previous image. Crop is disabled for TikZ nodes.
- Image panel **Transform**: width/height number+unit (`\textwidth`,
  `\linewidth`, `cm`, `mm`, `pt`), scale percent (10–200), rotation angle
  (-360–360), rotation origin (`c,l,r,t,b,lt,lb,rt,rb`), keep aspect ratio,
  flip horizontal/vertical.
  - Keep aspect ratio links width/height/scale using natural pixel dimensions;
    changing width updates height and scale, changing height updates width and
    scale, changing scale updates both dimensions. `100%` clears the scale
    override; other scales serialize as a scale attribute.
- **Layout & caption**: figure float checkbox, placement (`default [tbp]`,
  `h`, `t`, `b`, `p`, `H`), alignment (center/default/left/right), caption
  enabled, numbered caption, caption position below/above, label; wrap enabled,
  center-in-wrap (`\centering`), wrap side (`r,l,i,o`), wrap width, overhang,
  wrapped lines. Wrap detail controls are disabled while wrap is off.
  Changing width in the panel when wrap is on and width exceeds wrap width also
  updates `wrapWidth` to match.
- **Crop & appearance**: crop button, border checkbox/width(`0.2pt`,`0.4pt`,
  `0.8pt`,`1pt`)/color, background color. TikZ mode disables replace/crop.
- **Global image spacing**: `textfloatsep`, `intextsep`, `floatsep` values
  written into the preamble; Reset defaults restores the documented defaults.
- Header: current image path and **Replace image** (disabled for TikZ or
  multi-selection).
- Selecting multiple images disables per-image groups and enables **Combine as
  subfigure**; a subfigure group enables **Ungroup** and disables per-image
  layout/replace in group mode.
- Captions are editable in place; the caption observer keeps the preview and
  source span synchronized without rewriting unrelated bytes.
- Image locate button selects/locates the image's resource path when the image
  is not ready.

---

## 7. Math editing

### 7.1 Insertion templates

`\placeholder{}` is the editing-aid token used in these templates; it is
stripped from exported source.

| Operation | Template / behavior |
|---|---|
| Inline math (`$`, `Mod+Shift+F`) | Empty inline math field; an empty field applies default `\displaystyle` for display-like rendering where configured. |
| Display math (`Mod+F`, `$$`) | Empty display math block. A `$` typed immediately after an empty inline math upgrades to display math. |
| Equation (`Mod+Alt+F`, toolbar) | `equation` environment with a placeholder: `\begin{equation}\placeholder{}\end{equation}`. |
| Cases (`Mod+E Shift+C`) | `\begin{cases}\placeholder{} & \placeholder{}\\ \placeholder{} & \placeholder{}\end{cases}`. |
| Matrix (`matrix`, `pmatrix`, `bmatrix`, `Bmatrix`, `vmatrix`, `Vmatrix`) | `\begin{env}\placeholder{}\end{env}`. |
| `smallmatrix` | `\begin{smallmatrix}\placeholder{}\end{smallmatrix}`. |
| `align`, `align*`, `alignat`, `alignat*`, `flalign`, `flalign*` | Two placeholders per row, two rows; `\begin{env}\placeholder{} & \placeholder{}\\ \placeholder{} & \placeholder{}\end{env}` (`alignat` adds `{1}`). |
| `gather/gather*`, `multline/multline*` | One placeholder per row, two rows. |
| `eqnarray/eqnarray*` | Three placeholders per row, two rows. |
| `frac` (`Mod+F` in math) | `\frac{<selection or placeholder>}{<placeholder>}`. |
| `sqrt` (`Mod+2`) | `\sqrt{<selection or placeholder>}`. |
| indexed root (`Mod+Shift+2`) | `\sqrt[<placeholder>]{<selection or placeholder>}`. |
| `sum`, `int`, `prod`, `iint`, `iiint`, `oint`, `oiint` | `\<op>\mathord{<selection or placeholder>}`. |
| `\left`/`\right` | Delimiter picker; typed pairs accept `()[]{} . |`; dot hides a side. Typing the second delimiter submits automatically. |
| Literal fence (`Mod+E Shift+P`) | Arms the next paired delimiter/fence as literal (no `\left`/`\right` growth). |
| Formula label | Ribbon `equation label`: edits `\label{...}` for `equation` or one row of aligned environments; disabled while placeholders remain. |

### 7.2 Placeholder and slot navigation

- Placeholders are `placeholder` atoms in the MathLive model. Empty placeholders
  have their own advance/caret geometry; clicking a placeholder box or matrix
  cell moves the caret to that slot.
- `Tab` (`math.nextSlot`) / `Shift+Tab` (`math.previousSlot`) move through
  empty placeholders; at the end/start they wrap to the first/last slot.
- When an arrow operator was just inserted/replaced, `Tab` rotates that arrow
  counter-clockwise (for example `\to→\uparrow`, `\leftarrow→\downarrow`,
  `\leftrightarrow→\updownarrow`); `Shift+Tab` does not rotate.
- `Enter` (`math.enterLine`) inserts a display-math line break in the current
  matrix/aligned row.
- `Backspace`/`Delete` (`math.eraseObject`) delete one character in the
  direction of the key. At the boundary of a fraction, root, matrix, integral
  body, or other structure, the first press selects the current structure; the
  next press deletes it, never automatically eating the outer formula.
- Arrow keys enter/exit structures and math font text one character at a time;
  `ArrowLeft/ArrowRight` in prose treat a formula as one object and enter the
  field at its start/end (crossing a click-past trailing space in one press).
- `\` (`math.palette`) opens the math command completion palette. Completion
  and snippets (`\frac`, `\sqrt`, `\sum`, `\int`, ...) insert additional
  placeholders and use Tab to cycle fill positions.
- `Mod+E T` toggles display style; `Mod+L`/`Mod+R` open delimiter editing.
- `Mod+E R`/`Mod+E C` add matrix row/column.

### 7.3 Math formatting, hoverbar and context menu

Math hoverbar appears only for:

- a ProseMirror NodeSelection covering a whole `math`/`mathBlock`; or
- a non-empty complete selection inside a MathLive field (balanced braces,
  required command arguments, balanced `\left`/`\right` and
  `\begin`/`\end`). Partial/unbalanced selections hide it.

Controls:

- Color swatches (LaTeX base colors + custom color). Wrapping uses
  `\textcolor{#rrggbb}{...}` in the editor and xcolor `[HTML]`/named form when
  written to the document.
- `\boxed` (wrap; click again is not a toggle for box).
- `\underline` (toggle; second click removes outer underline).
- Math size style: `displaystyle`, `textstyle`, `scriptstyle`,
  `scriptscriptstyle`.
- Font buttons for alphabetic content: `mathbf`, `mathrm`, `mathit`, `mathsf`,
  `mathtt`, `mathcal`, `mathscr`, `mathbb`, `mathfrak`; for symbolic content:
  `boldsymbol`, `pmb`. Changing a font replaces the previous outer font rather
  than nesting it; `×` clears all math font wrappers while preserving color,
  size and accents.
- Accent grid: `acute`, `bar`, `breve`, `check`, `ddot`, `dot`, `grave`, `hat`,
  `tilde`, `vec`, `widehat`, `widetilde`, `overline`.
- Partial MathLive selection applies styles through MathLive's selection API
  for color/font; whole-formula actions rewrite the node LaTeX.
- Right-clicking a matrix formula opens the matrix menu: add row below, add
  column right, switch to `matrix/pmatrix/bmatrix/Bmatrix/vmatrix/Vmatrix/
  smallmatrix`, copy LaTeX.

### 7.4 Source fidelity and formulas

- MathLive `\placeholder{}` is removed in output; empty placeholder cells in a
  matrix/alignment do not leak into `.tex`.
- Verified scientific packages use registered webfonts (`mathrsfs`, `calrsfs`,
  `dutchcal`, `mathalpha`, `bm`, `dsfont`, `bbold/mathbbol`, etc.); unverified
  commands remain Raw with diagnostics. See `tests/fixtures/xelatex-3f/README.md`.
- Formula labels are single-line source patches; `align` labels target the
  caret row when it is numbered, otherwise the stored label row/first numbered
  row. Placeholder-bearing formulas refuse label editing.
- `editMath` (`Mod+E E`) edits the adjacent formula; `Mod+J` leaves the
  environment, `Mod+Shift+J` leaves the formula, `Mod+Alt+J` leaves the file.

---

## 8. References, citations, footnotes, index and outline

- `label` inserts/edits `\label{...}`; heading labels edit the heading label
  rather than inserting a separate label node. `ref`, `refs`, `eqref` insert
  cross-reference nodes with a label picker from project labels. Equation
  labels use the formula label flow.
- `footnote` inserts a footnote node with editable text; source editing keeps
  `\footnote{...}` local.
- `cite` opens the citation library/manager; `cite` commands and bibliography
  resources are scanned without executing BibTeX/Biber. Citation keys,
  `\cite` forms and bibliography style remain authored bytes where unsupported.
- `toc`/`tableofcontents` inserts or removes the contents marker/command.
- `Outline` shows the document outline panel; heading navigation is read-only
  with respect to source.
- Index/acronym/glossary commands are recognized by the parser and remain
  editable/raw according to their adapters; they must not be silently converted
  into plain text.
- `\input`/`\include` open a project include request; `importconfig`/
  `exportconfig` open the settings import/export file inputs.

---

## 9. Code blocks and listings

- Code block editing uses the same text transactions and history as prose, but
  text input rules are adapted:
  - When `editing.codeBlockAssistance` is **on** (default): auto-pair
    `( [ {`, skip an existing closing bracket/quote, auto-indent on Enter,
    continue indentation, Python/YAML extra indent after block/key, place
    closing brackets on a new line between pairs, Backspace in leading
    indentation steps to the previous indent stop, Tab/Shift+Tab indent lines
    or navigate snippets, language completions/parameter hints, and
    `Mod+/` line comments for supported languages (Python/YAML `#`, C/C++/JS
    `//`, SQL/Lua `--`, LaTeX `%`; JSON/plain/unknown has no comment).
  - Off: literal input; pairing/highlight/auto-indent/backspace language
    detection/completions/hints/snippets are disabled; syntax colouring, manual
    indent, comments and undo/redo remain.
- Code fence Enter commits a `language=...` option. Code block language
  dialog edits the language (`\begin{lstlisting}[language=...]` etc.);
  `verbtim`-style blocks keep their source.
- Non-empty code block: Backspace at start and Delete at end do not merge into
  the adjacent paragraph; empty code blocks can still exit with Backspace.
- Code block editing dialog: same operations; Enter/Ctrl+Enter confirms, Escape
  first dismisses completion/hints/snippets then cancels; Shift+Tab with no
  indentation moves focus to Cancel.
- `utils/listing`/`minted`/`tcolorbox` listings are handled by adapters in
  `latex/listings.mjs`, `code-listing.mjs`, etc.; unsupported forms remain Raw.

---

## 10. Top ribbon and command menu

### 10.1 Ribbon pages/groups

The top ribbon has pages: **Files**, **Home**, **Insert**, **Layout**,
**Table**, **Format**, **Reference**, **Math**, **Image**, **Subfigure**,
**Header/Footer** (pages appear conditionally when the current selection/document
enables them). Tabs switch pages; the ribbon can collapse (`Mod+Alt+R`), groups
collapse into flyouts at narrow widths, and `Escape`/outside click closes a
flyout. Toolbar auto-hide is controlled by interface settings.

- **Files**: file page/open/new/save/save-as, project new/open/close, attach
  asset folder, import/export config; side file ribbon.
- **Home** (built by `home-ribbon.js`; group collapse order is responsive):
  - Clipboard: Paste (Keep source formatting / Merge formatting / Keep text
    only; Paste special is disabled), Cut, Copy, Format painter (single click
    applies once, double-click keeps applying, Escape cancels), Undo, Redo.
  - Font: font family, font size, color; Bold/Italic; Underline choices
    (single, double, wavy); Strikethrough (single; double disabled);
    Subscript/Superscript; Clear formatting; Text highlight choices (none,
    yellow `#fff3a3`, light green, light blue, light pink); Enclosed character;
    Character border (`\fbox`); Increase/Decrease font size.
  - Paragraph: alignment left/center/right/justify; Bullets with complete list
    of styles (filled/hollow/square/dash/asterisk markers), Numbering
    (decimal, lower/upper alpha, lower/upper Roman, heavenly stems, Chinese
    numerals, circled numbers), Increase/Decrease indent, Line spacing
    (single, 1.15, 1.5, double, clear), Paragraph spacing (none, 6pt before/
    after/both, 12pt both), Sort selected paragraphs (pinyin, stroke count,
    alphabetical), Paragraph shading (none/yellow/light gray/cyan/green),
    Paragraph border, Formatting marks (`¶`; Mod+8).
  - Styles: document-class-dependent style gallery presets.
  - Editing: Find (`Mod+E F`).
- **Insert**: new page, Figure, Subfigure, Code block, CircuiTikZ, TikZ.
- **Layout**: paragraph indent decrease/increase, paragraph/heading/space
  layout controls; `buildRibbonGroups` definitions in `main.js` around the
  layout panel.
- **Table**: insert table, continue table, add/delete row/column, delete table,
  merge/split, booktabs, caption, label, borders, rule width, alignment.
- **Format**: bold, italic, underline, strike, clear formatting, code, quote,
  horizontal rule, superscript, subscript, smallcaps, box, `\LaTeX`, `\TeX`,
  formatting marks, description list, list styles (decimal, lower-alpha,
  upper-alpha, upper-roman, CJK heavenly stem, custom marker), cycle marker,
  indent/outdent list item, alignment controls.
- **Reference**: label, ref, refs, eqref, footnote, cite manager, toc/contents,
  outline, short title, title, author, date.
- **Math**: `$` inline, `$$` display, equation, equation label, frac, math line
  break, exit formula, sqrt, indexed root, sum/int/prod/iint/iiint/oint/oiint,
  `\left`, `\right`, literal fence, matrix, cases, align, align*.
- **Image**: see §6.3 (Transform / Layout & caption / Crop & appearance /
  Global image spacing / Subfigure; header path + Replace image).
- **Subfigure**: subfigure panel (group/ungroup, individual captions/labels,
  widths/arrangement).
- **Header/Footer**: page furniture panel (header/footer text, page number,
  rules, odd/even, first page, title/maketitle) — see `header-footer-panel.js`.
- Ribbon buttons with `data-shortcut` show shortcut hints and route through
  the same actions as keybindings. Native TeX preview buttons that require a
  verified native range fall back or stay disabled; toolbar actions must not
  mutate source outside a verified range.

### 10.2 Document command menu

Typing `\` in prose opens the command menu; it offers structure/math/inline
commands (labels/refs/citations/footnote, headings, list, table, math
templates, environments, theorem kinds, image/TikZ, code, etc.). Choosing a
command inserts at the caret or replaces the selection through the same
`structureCommands`/action registry; it does not create a second document
model. MathLive's `\` palette offers math command completion and snippets
(`\frac`, `\sqrt`, `\sum`, `\int`, ...).

---

## 11. Context menu, hoverbars and floating controls

- **Text context menu** (right-click in prose): undo/redo, cut/copy/paste text,
  select all, bold, italic, heading numbering, heading short title, heading
  label, edit label, description term, insert/edit reference, table-of-contents
  toggle, table row/column/delete-table actions (when in a table), delete
  formula (when in a formula), matrix target switching/custom delimiters,
  display-style toggle, image crop, edit TikZ/CircuiTikZ, copy/cut/paste, and
  conversion of selected nonbreaking spaces to ordinary spaces (when
  applicable). Items are conditional on the current selection/node.
- **Text float toolbar**: §3.
- **Math float toolbar + matrix menu**: §7.3.
- **Table hover**: select-table handle, insert-row-below `+`, insert-column-
  right `+`; 160 ms hide delay after leaving, immediate hide on scroll/resize.
- **Image handles**: 8 resize handles + crop layer (Apply/Cancel) + caption
  editing + locate button; drag and crop pointer capture behavior in §6.2–6.3.
- **Ribbon flyouts**: group toggle opens a floating dialog with the group
  controls; keyboard focus enters the first control; Escape/outside click/
  window resize/scroll closes it.
- **Dialogs**: text prompt, reference chooser, color palette, delimiter pair
  picker, citation manager, image/TikZ/CircuiTikZ editors, settings panel.
  Escape cancels where documented; Enter submits where documented.

---

## 12. Keyboard shortcut contract

Bindings are in `apps/web/config.yaml`, compiled by `keybindings.mjs`.
`mod` = Command on macOS, Control on Windows. A two-part shortcut is written
as `first second`; the first stroke can stay held or be released within
`chordTimeoutMs` (1500 ms). Duplicate bindings/conflicts are rejected.
`null` disables an application command; it does not disable the OS or the
MathLive native fallback.

### Global

`save` (Ctrl/Mod+S), `filePage` (Alt+F), `open` (Mod/Ctrl+O), `browse`
(Ctrl+F12), `newDocument` (Mod+N), `closeDocument` (Mod+W, desktop),
`saveAs` (Mod+Shift+S / Ctrl+Shift+S / F12), `newProject`
(Mod/Ctrl+Shift+N), `openProject` (Mod/Ctrl+Shift+O), `toggleFiles` (Mod+P),
`documentMode` (Mod+E 1), `sourceMode` (Mod+E 2), `splitMode` (Mod+E 3),
`settings` (Mod/Ctrl+Comma), `toggleRibbon` (Mod+Alt+R),
`shortcutPriority` (default unbound), `formattingMarks` (Mod+8),
`zoomIn` (Ctrl/Mod+= / +), `zoomOut` (Ctrl/Mod+-), `zoomReset`
(Mod/Ctrl+0).

### Editor / paragraph / table

`insertDisplayMath` (Mod+F), `insertInlineMath` (Mod+Shift+F),
`insertEquation` (Mod+Alt+F), `insertCases` (Mod+E Shift+C), `toggleBox`
(Mod+E B), `editMath` (Mod+E E), align left/right/center
(Mod+E L/R/I), `find` (Mod+E F), `leaveEnvironment` (Mod/Ctrl+J),
`leaveAllEnvironments` (Mod/Ctrl+Shift+J), `leaveFile`
(Mod/Ctrl+Alt+J), `toggleContextMarker` (Mod+E T / Mod+Alt+T),
`ignoreBrowserZoomReset` (default unbound), `literalBacktick` (Alt+Backtick),
`undo` (Mod+Z), `redo` (Mod+Y / Mod+Shift+Z), `toggleBold` (Mod+B),
`toggleItalic/strike/underline/code` (default unbound), `toggleCodeBlock`
(Mod+Alt+C), `toggleBlockquote` (unbound), `toggleBulletList` (Mod+Shift+8),
`toggleOrderedList` (Mod+Shift+7), `paragraph` (Mod+Alt+0), `section/`
`subsection/subsubsection` (Mod+Alt+1/2/3), `hardBreak` (Mod+Enter),
`dollar` (`$`), `toggleSuperscript` (Mod/Ctrl+6), `toggleSubscript`
(Mod/Ctrl+Shift+-), `codeLanguage` (Mod+E Shift+L), `insertTable`
(Mod+Shift+6), `openTikz` (Mod+Shift+T), `toggleIndent` (Mod/Ctrl+I),
`table.addRow` (Mod+E Shift+R), `table.addColumn` (Mod+E Shift+C),
`table.deleteRow` (Mod+E X), `table.deleteColumn` (Mod+E Y).

### Math scope

`superscript` (Mod/Ctrl+6), `subscript` (Mod/Ctrl+-), `leaveEnvironment`
(Mod/Ctrl+J), `leaveFormula` (Mod/Ctrl+Shift+J), `leaveFile`
(Mod/Ctrl+Alt+J), `addRow` (Mod+E R), `addColumn` (Mod+E C),
`toggleDisplayStyle` (Mod+E T), `literalFence` (Mod+E Shift+P), `left`
(Mod+L), `right` (Mod+R), `frac` (Mod+F), `sqrt` (Mod/Ctrl+2),
`indexedRoot` (Mod/Ctrl+Shift+2), `int` (Mod+I), `matrix`
(Mod/Ctrl+Shift+M), `pmatrix` (Mod/Ctrl+M), `bmatrix` (Mod/Ctrl+Alt+M),
`Bmatrix` (Mod/Ctrl+Alt+Shift+M), `sum` (Mod/Ctrl+Shift+S / Ctrl+Alt+S),
`prod` (Mod+Shift+P), `iint` (Mod/Ctrl+Shift+I), `iiint`
(Mod/Ctrl+Alt+Shift+I), `oint` (Alt+I), `oiint` (Alt+Shift+I),
`undo/redo` (Mod+Z / Mod+Y / Mod+Shift+Z), `palette` (`\`),
`nextSlot` (Tab), `previousSlot` (Shift+Tab), `enterLine` (Enter),
`eraseObject` (Backspace/Delete).

### Source scope

`find` (Mod+F), `replace` (Mod+H), `undo`/`redo`, `zoomIn`/`zoomOut`/
`zoomReset`, `indent` (Tab), `outdent` (Shift+Tab), `complete`
(Ctrl+Space).

### System scope

`copy` (Mod+C), `cut` (Mod+X), `paste` (Mod+V), `selectAll` (Mod+A).
Standard bindings use the native clipboard path; custom aliases use the
existing clipboard implementation. Scope priority: math > editor > table >
paragraph > system > global according to `getContext` in `main.js`; formula
actions take precedence over global actions (e.g. Cmd+Shift+S is summation in
math, not Save As). Page-level handlers do not run while IME composition is
active.

---

## 13. History, undo/redo and source mode

- Body edits use the Tiptap/ProseMirror history; image resize, list indent,
  typed ligatures, code edits and label/attr-only edits explicitly close a
  history group so undo restores one user action, not a half-drag or a whole
  typing session.
- A formula selected as a NodeSelection is deleted as a whole only after the
  first Backspace selects it; undo restores the node and its source span.
- `Ctrl+Z`/`Ctrl+Y` in a focused MathLive field apply to that field's history
  when the math scope handles them; otherwise they route to document history.
- Source mode has its own CodeMirror history. Applying source resets the rich
  projection; a source apply is not merged with the previous body history.
- `undo`/`redo` buttons and keybindings must reflect the active surface and
  must not operate on a stale projection after mode/engine changes.

---

## 14. Regression checklist for editing-kernel changes

Run the focused sequence(s), then the existing suites (at minimum):

1. Text: ordinary spaces, consecutive spaces (`\space{}\space{}...`), CJK/Latin
   spaces, paragraph-edge spaces, Enter at middle/start/empty, repeated Enter
   (`\strut{}`/`\par`), hard break, Tab/Shift+Tab, `$`/`$$`/`\`/backtick
   sequences, mac `\,\comma`.
2. Marks: every mark toggle + clear + format painter + font/size/color +
   LaTeX style stack round-trip.
3. Paragraphs/lists: heading levels/numbering/short title/label, alignment,
   indent/noindent, line spacing/shading/border, bullet/ordered styles,
   description list, empty-item exit, leave-environment shortcuts.
4. Lists/tables: insert table, hover row/col `+`, table select handle,
   add/delete/merge/split/header, booktabs/alignment/caption/label,
   tabularx/tblr/nicematrix/longtable local patches, Tab/Shift+Tab.
5. Images/wrapfigures: drag each of the 8 handles; vertical-only drag; clamp
   bounds; cancel; wrap drag syncs `width` and `wrapWidth`; wrap side/anchor;
   crop apply/cancel; keep-aspect width/height/scale; figure placement/caption/
   label; spacing; subfigure group/ungroup; missing resource retention.
6. Math: every insertion template above; placeholder navigation; arrow Tab
   rotation; Backspace/Delete structure selection; arrow enter/exit; palette;
   display style; literal fence; delimiters; matrix context menu; hoverbar
   whole/partial selection rules; font replace/clear; color/size/accents;
   equation label; `\placeholder{}` removal.
7. Code blocks: assistance on/off, pair/indent/backspace/comment/completion,
   language dialog, empty/non-empty exit boundaries.
8. Source fidelity: import -> export -> import fixed point; Raw bytes next to
   edited text/math/image/table; startup/preamble/options/EOL preserved; undo/
   redo and body/source/split switching.
9. Toolbar/hoverbar/menus: every ribbon page/button touched by the change,
   group collapse/flyout, text float toolbar, math float toolbar, table hover,
   image panel, context-menu visibility/enablement.
10. Native TeX/XeLaTeX paths: formulas, references, citations, captions,
    figures/wrapfigures and tables compile with the then-current oracle; a
    browser approximation or fallback success does not prove native success.

Useful existing suites (run with the working tree's Node/Playwright/TeX setup):

- `tests/latex.test.mjs`, `tests/parser-robustness.test.mjs`,
  `tests/source-block-roundtrip.test.mjs`, `tests/environment-definitions.test.mjs`
- `tests/math-editing-browser.cjs`, `tests/editor.cjs`,
  `tests/paragraph-layout-browser.cjs`, `tests/stage05-table-math-regression.cjs`
- `tests/xelatex-3f-*.test.mjs` and `tests/xelatex-3f-*browser.cjs`
- image/table/wrapfigure tests discovered under `tests/` for the touched code.

---

## 15. Known limits (do not present these as supported)

- The browser layout is not calibrated to XeLaTeX page breaking or arbitrary
  package expansion. Unsupported TeX remains Raw; editing nearby content must
  not alter its bytes.
- MathLive is not a complete TeX math parser. Commands without a verified
  font/parse contract remain Raw; standalone scientific symbols from the 3F
  audit are source-preserved but not painted in MathLive.
- `mathenv` `eqnarray` currently becomes a math block rather than preserving
  mdwtab column templates; Hefferon display/tape/grammar/derivation and
  owner-verified theorem/documentation/example environments remain Raw.
- Text commands outside math (for example `\degree` in prose) are not all
  verified against the text-import path; the 3F tests cover their math/`\text`
  occurrences and source preservation.
- Image/wrapfigure drag is a browser preview plus source attribute commit; it
  does not emulate TeX line breaking. The final placement must be checked with
  the native compiler.
- Native-only toolbar actions (native TeX preview range) intentionally fall
  back or stay disabled when the current node is not a verified native range.
- `tests/compat-matrix.test.mjs` may contain failures from unrelated in-progress
  blocks in a dirty checkout; do not use unrelated failures to excuse a
  regression in the sequences above.
