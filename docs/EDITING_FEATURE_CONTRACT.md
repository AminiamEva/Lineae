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
- XeLaTeX and LuaLaTeX editing is definition-aware: environment and package ownership is
  resolved from the document preamble, loaded class/package/style files and
  project files without executing TeX. Local definitions take precedence over
  loaded packages, then classes, then the kernel; conditional, grouped,
  body-only or unavailable declarations do not grant a provider. Unverified
  constructs stay Raw with complete source bytes (see §§4.1, 4.2, 9.1).
- XeLaTeX literal and scientific import paths never execute external tools,
  write files, start workers, cache results or fetch network resources. Unresolved
  constructs remain whole-block Raw with diagnostics (see §9.5 and §7.4).

---

## 2. Text input sequences and whitespace serialization

In CTeX and CJK-enabled prose, a physical line ending between CJK characters
adds no visible space. Editing at the join preserves the original line ending
and indentation. A blank line, an explicit space command and a Latin word
boundary retain their separate meanings.

An attached comment joins its continuation, including consecutive indented
comment lines. Typing before the next glyph preserves all intervening bytes.
Clicking the first glyph after collapsed spaces in XeLaTeX places the caret
after the entire source run. Balanced font declarations, acute accents and
unmapped commented inline math keep their local source entry. Clicking and
composing text on either side must edit that paragraph in reading order.

For a static macro with ordinary undelimited parameters, each required
argument can be a balanced group or one TeX token. Changing a single-token
argument to longer text braces only the edited argument.

### 2.1 Ordinary characters, IME

| Sequence | Behavior |
|---|---|
| Type ordinary text | Inserted as text; composed text uses the IME path (`compositionstart/update/end`). During composition, command input (`$`, `\`, backtick) is not interpreted. |
| Type CJK text | Same transaction path; CJK/Latin spacing and punctuation are normalized by the layout/CJK profile, not by changing source bytes. |
| Mac "backslash then comma" | On macOS controls, `\` followed by `,` commits `、` (see `paper-behavior.js` `macBackslash`). |
| Typed ligatures | Disabled by default (`config.yaml editing.autoReplaceLigatures: false`). When enabled, only `ff fi fl ffi ffl` map to Unicode ligatures after a Latin word and before whitespace/punctuation; code, `textCommand` and code marks are excluded. |
| Backtick inside code block | Inserted literally; never toggles inline code. |
| Auto-pairing `( [ {` | Applies inside code blocks and the code-block dialog, not ordinary prose. |
| Backslash `\` in prose | Opens the document command menu (see §10). Pressing it again with an empty filter inserts one literal backslash (`\textbackslash{}`). |
| `$` | Per `editor.dollar` binding: inserts inline math; if the caret is immediately after an empty inline math node, the second `$` upgrades it to display math. Disabling `dollar` makes `$` ordinary text. |
| `$$` | Toolbar insertion of display math (not a prose text rule). |
| Backtick (non-code) | Single press toggles inline code. A second press within 650 ms at the same position inserts a literal backtick and clears the code mark leak. A third press within 650 ms turns the literal into a code block. |
| Alt+Backtick (Option on macOS) | Insert one literal TeX opening quote per press. Use one or two apostrophes to close single or double quotes. Preserve ASCII delimiters when switching views and saving. Successive quoted phrases must never trigger Markdown inline code. The shortcut also works in the desktop beta editor. |

### 2.2 Spaces

- Typing a space in a paragraph/heading outside a code mark inserts a text node
  with the `typedSpace` mark. It is **not** an ordinary collapsible HTML space.
- Bulk text insertion and plain-text paste also protect repeated and edge
  spaces in prose, including text beside an inline formula. The clipboard
  does not normalize whitespace already present in imported TeX or code.
  See `tests/document-isolation.cjs`.
  Merging formatting keeps explicit spaces. A paste into several selected
  ranges keeps the same space and line-break rules in the replacement.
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
| Enter with the contents of one entire document or project paragraph selected | Replace the selection with one editable blank paragraph (`\strut{}`). Undo restores the content and selection. |
| Down / Up with a whole paragraph selected in either direction | Move to the start of the next / end of the previous adjacent paragraph or heading. At the document or project region edge, collapse at that edge. Shift continues to extend the selection. |
| Repeated paste in prose | Use the visible selection even when selectionchange is pending. Each paste advances the caret and is individually undoable. |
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
| Text color | `textStyle` color + optional `colorName`; official palette picks serialize `\textcolor{red}{...}`, custom picks `\textcolor[HTML]{RRGGBB}{...}`; `auto`/null clears both. |
| Font family / font size | `textStyle` `fontFamily` / `fontSize`; choosing the document default size clears the override (no redundant `\fontsize`). Sizes offered: 8,9,10,11,12,14,16,18,20,24,28,32,36,48,60,72 pt. |
| Highlight | Selection-only `textStyle` background using soul `\hl`: named xcolor palette picks serialize `{\sethlcolor{name}\hl{...}}`, custom picks serialize `{\definecolor{lineaehl}{HTML}{RRGGBB}\sethlcolor{lineaehl}\hl{...}}`, and each highlight sets its own color; authored bare `\hl{...}` keeps its default and source; legacy `\colorbox` backgrounds remain source-preserved. The highlight control reuses the font-color xcolor palette; automatic dependencies add `xcolor` before `soul`. |
| Box / circled | `boxed` / `circled` marks; `\fbox`/`\textcircled` style preservation. |
| Breakable word | `breakableWord` mark; serialized with the assigned break points. |
| Spaces / hyphen / logos | `typedSpace` → `\space{}`; `textCommand` for `\LaTeX{}`, `\TeX{}`, spacing and symbol commands; `dateCommand` preserves the authored date command; `\hyp{}` owns its representation. |
| Clear formatting | Removes all marks; text remains. |
| Format painter | Copies font/mark stack to another selection. |

In native text editing, foreground palette actions keep the existing HTML form
in the source; highlight actions keep the named or defined soul form. Combined
foreground and highlight wraps `\textcolor{...}{{\sethlcolor{...}\hl{...}}}` so
soul does not receive the textcolor command as its argument. Source-range
verification recognizes these generated groups, and diagnostics warn when a
`\newcommand`/`\renewcommand` definition body contains an environment, because
macro-defined environments break interactive editing and may cause editor lag.

Text float toolbar (selection hover) contains, in order: color, font family,
font size, **Increase font size**, **Decrease font size**, superscript,
subscript, text highlight (opens the shared xcolor palette), bold, italic,
underline, strike, bullets, numbering, clear formatting. It is shown only for a non-empty,
non-node text selection when the pointer is over the selection or the toolbar
is focused; it hides on click outside, Escape, scroll, blur, or an unavailable
surface.

---

## 4. Paragraph and block operations

- In the desktop document workspace, **Typeset** requests positions from
  the selected native engine for the complete current project. XeLaTeX
  requires an explicit trust decision and a local installation. It uses
  a private output directory and may run BibTeX for an unsupplied
  bibliography. LuaLaTeX uses a clean rtex build for the sent revision.
  Changing engines never reimports the document or carries positions
  across engines.
- A successful result uses the embedded fonts and physical coordinates
  in the same ProseMirror document. Verified text remains editable.
  Unbound TeX output is local, noneditable material. Escape, the Typeset
  button or pressing a generated fragment returns to the ordinary view,
  with the existing source and object editors. An edit invalidates the
  compiled layout. Typeset again to measure the new revision.
- A stale result, a failed build or a composition in progress cannot
  publish new positions. Trust cancellation keeps the existing editor.
  The browser without a desktop host continues to use its predictive
  layout.
- A complete, current LuaLaTeX result can correct breaks in the same
  editable paragraph. A formula occupies one editor position only when
  both of its native math boundaries lie on the same line and the entire
  paragraph matches. MathLive continues to own the focused formula.
- A verified line may advance to the next physical sheet when the preceding
  sheet still matches. A uniform, converged shipout can also correct the
  outer paper dimensions of a one-sided class without changing its text
  block. Warm or stale results cannot resize the paper or force a page.
- Text continuing directly after display math stays flush left in both
  Unicode engines. A blank line starts a new paragraph. An explicit
  `\indent` keeps the document's paragraph indent.
- A sheet break follows the complete run of space characters consumed
  at a line break. It never splits the run or edits its source.
- Each source-only block requires all of its own fragments and resources.
  When a newer converged layout cannot draw one block, its source remains
  accessible while verified neighbouring blocks can still be displayed.
- In an ordinary single-page article, the existing appendix spacing model
  applies to matching editable appendix paragraphs as well as retained Raw
  blocks. A skip too large for that model keeps the source accessible.
- Paragraph alignment: left / center / right / justify. Unspecified paragraphs
  use LaTeX's default justification and the Home toolbar shows Justify active.
  Center/right paragraphs with the caret at offset 0 convert back to left on
  Backspace.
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
  heading. Editing a long title preserves an explicit empty short title and
  comments surrounding its arguments. A label after a blank paragraph
  belongs to the following source.
- Lists: bullet list / ordered list. Ordered styles: decimal,
  decimal-parens, lower-alpha, upper-alpha, lower-roman, upper-roman,
  cjk-heavenly-stem, and custom marker values; `start` is preserved.
  Bullet markers cycle `•`/`◦`/`▪` via `toggleContextMarker`.
  `Indent/Outdent list item` uses list commands, not plain text spaces.
- Description list (`desc` / command menu): inserts a description list with an
  editable term and content.
- Kernel list-length assignments (`\setlength` and `\addtolength` for
  `\itemsep`, `\parsep`, `\topsep`, `\partopsep`, `\leftmargin`,
  `\rightmargin`, `\itemindent`, `\listparindent`, `\labelwidth`, `\labelsep`
  and `\parskip`) after `\begin` and before the first `\item` stay
  source-backed and editable on `itemize`, `enumerate`, `description` and
  custom `\newlist` wrappers. Their rendering follows XeLaTeX kernel timing:
  `\itemsep`, `\itemindent`, `\labelsep`, `\labelwidth` and `\parskip`
  (which replaces the effective paragraph glue set from `\parsep`) affect the
  current list; registers `\list` already read (`\parsep`, `\topsep`,
  `\partopsep`, `\leftmargin`, `\rightmargin`, `\listparindent`) keep their
  source bytes and editable items without changing the current layout. Values
  support standard TeX length expressions. List length register names are
  recognized as kernel lengths by diagnostics, and item edits splice only the
  item bytes.
- Imported `\pagebreak` and `\pagebreak[4]` keep their spelling on the forced
  break marker. Lower priorities between paragraphs keep the request in the
  source for TeX to place. Inline requests keep the paragraph accessible in Source.
- Blockquote, horizontal rule, page break (`\newpage`/marker), appendix marker,
  table of contents/document contents marker.
- Theorem/definition/remark-style `theoremBlock` environments (registered
  kinds from `theorem.mjs`), including restatable/starred source metadata.
- Document metadata commands: title, author, date; `\maketitle` stays a layout
  command.
- Page setup uses the last literal geometry option affecting each margin. A
  later uniform margin replaces earlier side-specific values in both engines.
  Literal page length assignments after the final geometry setup determine the
  text dimensions and the position of body and footer relative to the header.
  With literal `geometry` options, calculate the type area in layout
  coordinates, reserve binding and marginal notes, then place it on the
  physical sheet. A column setting supplied by the package takes precedence
  over the class option. Changing it edits that setting in place.
  For `fullpage`, resolve class flags, forwarded options before the first
  load and explicit flags in order. The inspector and the page share the
  same text rectangle for stock classes, including the space reserved for
  running heads and page numbers.
- On both web profiles, the first generated `\lipsum` line starts at the
  ordinary text position with the same indentation, including `\noindent`.
  The command remains one source-backed editing atom.
- Literal preamble settings for `draftwatermark` draw authored page material
  behind the editor in both engines. `firstpage` refers to the first physical
  sheet. The text and small-cap formatting preserve their original TeX.
- `leaveEnvironment` (`Mod+J`), `leaveAllEnvironments` (`Mod+Shift+J`) and
  `leaveFile` (`Mod+Alt+J`) leave the nearest text environment, all nested
  environments, or the current project file.
- `toggleContextMarker` cycles ordered-list label style / bullet marker /
  heading numbering according to the nearest applicable node.
- Find (`Mod+e f` / `Mod+F` in context) opens the document find panel with
  replace, match navigation and highlight; it does not rewrite unrelated blocks.
  Figure, subfigure and table caption source text is searched with the body;
  navigating to a caption scrolls to it and, on an explicit next/previous,
  focuses and selects the caption text. Replace updates the caption attribute
  and keeps the caption source-backed. Both Replace and Replace All escape
  literal TeX punctuation once in captions. Replacement inserts literal text,
  with regular expression substitutions evaluated in the original paragraph
  or caption. Wildcards cannot remove inline objects. Composition keys must
  not trigger replacement, navigation or dismissal.
- Project search reveals a hit only while its result is current and the active
  file and draft still match the search snapshot.
- Source mode is a separate editor; switching body/source/split preserves the
  authored source and resets rich-text history only where the architecture
  states it does.

### 4.1 Boxes, frames, specialized classes and provider-owned environments (3B/3D)

- Source-backed box containers supported by Block 3D edit their text and
  display/inline math in place: verified `tcolorbox` boxes (including option
  combinations and nested content), `tcbraster` cells, `mdframed` frames,
  `framed`/`shaded`/`shaded*`/`leftbar` (with their supported option library),
  and document/class-local box definitions that resolve to those providers.
  Option bytes, environment boundaries, line endings and unrelated source stay
  unchanged; a local text or math edit patches only its owned range and
  participates in undo/redo. The same containers work in article, memoir and
  ctexart when their real provider is loaded.
- Box ownership requires a loaded package/library, class definition or
  document-local definition. A package that is merely named, a library that was
  not loaded, a manual-local style, a placeholder value or an unresolved
  frame method does not grant a structured box. Unsupported library families
  (for example execution/externalization, listing/fitting, raster clipping,
  poster/magazine structures) and other-provider/class-owned environments
  (ascmac, memoir, floatrow, KOMA-Script, thmtools) stay whole-block Raw unless
  a verified provider supplies an allowed container; diagnostics record the
  unresolved owner without guessing.
- Block 3B specialized document-class behavior is authoritative only for the
  audited installed classes and verified option combinations (including
  beamer, IEEEtran, elsarticle, europasscv, revtex4-1, seminar, aastex701,
  apa6e, letter, llncs, moderncv, powerdot and protocol). Unsupported options,
  placeholders and unavailable classes fall back to the non-authoritative
  layout context rather than inventing measured geometry. Specialized package
  declarations keep their first effective load, verbatim options, ordering,
  ignored conditional/group declarations, conflicts and opaque option bytes in
  a read-only provider view; this view does not execute TeX or edit source.
- Supported 3B source-backed environments import as editable scopes with their
  header bytes preserved: beamer `frame`, `block`, `alertblock`, `exampleblock`,
  `columns`, `column` and `beamercolorbox`, plus `letter` (letter/scrlttr2) and
  `contract`. Beamer overlay specs and title/options are retained on the
  boundary rather than reconstructed as slide overlays; malformed headers and
  other 3B environments stay byte-faithful Raw.

### 4.2 Definition-driven wrappers, false-code containers and Raw side effects (3E)

- Direct literal wrappers (`lcode`, `computercode`, `lstcode`, `lstoutput`)
  become source-backed code containers only when their exact owner definition
  (package/class/local style plus parameters and instance overrides) resolves.
  Editing their text patches only the body/wrapper span, keeps CRLF and options,
  and supports undo/redo. Unsafe extra macros, undefined styles, missing
  aliases or wrong parameters keep the whole wrapper Raw.
- Definition-driven text/math containers such as `strings` (math array),
  `source`/result minipages, `noverb` (ragged-right text with local zero
  parskip) and `SourceCodeFrame` (addmargin/minipage rules) import as structured
  or source-backed containers with local text/formula edits and undo/redo.
  Display/example environments, including `fancyvrb-ex` examples and
  `SourceCodeFrame` display examples, remain literal and never become active
  definitions for later blocks.
- Audited side-effect environments stay whole-block Raw with diagnostics and
  complete bytes: file-writing, deferred verbatim, external compilation/PDF
  freezing, externalization, executable PDF JavaScript, external
  highlighter/Pygments and counter/question-embedding forms. Unresolved names
  such as `LVerbatim` without a real fancyvrb provider, `Xverbatim`,
  `programlisting` and `programsp` (including unresolved provider packages)
  never gain a provider from their names alone. Raw bytes survive neighboring
  edits, newlines (LF/CRLF), fake end markers and undo/redo without promotion.

---

## 5. Tables

A floating table or figure between two parts of a paragraph leaves the text
on one continuous line-breaking path. The editable object follows the paragraph
in Document. Editing either side or a table cell keeps the float at its authored
source position. A forced placement [H] or a paragraph boundary keeps blocks separate.

A standalone `\includegraphics` with a known width can occupy a tabular cell,
including inside a booktabs float. Its baseline follows the row and it has
no outer figure margins. Intrinsic-size or unsupported cells retain the
source fallback. In single-column ctexart with adjacent movable figures
and tables the float planner keeps the measured heading and display skips.
The standard amsthm heading contributes flexible space to its first line.
Equation tags stay upright in italic text. In the measured Lua CJK profile,
ties retain shrinkable interword glue and the final ideograph carries the
LuaTeX-ja widow penalty. The mixed article in report-pagination-browser
therefore places its table on page 2 in Lua and page 3 in Xe.

### 5.1 Creation and structure

- Repeated column groups carry their separators and insertion material into
  each copy. An editable row must fit the declared grid, including empty
  positions occupied by a multirow from an earlier row. Ambiguous spans
  retain their source.

- Insert default table: 2×2, no header row, via ribbon `table`, command menu
  `table`, `Mod+Shift+6` (`editor.insertTable`), or `insertTable` command.
  Creating a table opens the Table ribbon; later cell edits stay on the
  current ribbon page. The Table tab remains available while a table is
  active.
- New tables use `{c…c}` columns, unit row stretch (omit \arraystretch at 1), top and bottom rules,
  first-row vertical rules, and a middle rule below the first row. The
  Table ribbon **适应页宽** / **Fit page width** option writes explicit
  `p{…pt}` widths that share the text column, keeping each column’s
  current `l`/`c`/`r` alignment. Drawing a table uses the dragged size.
  Dragging a divider or corner reserves space for a full-width character
  where the page allows it. Distributing existing narrow columns must keep
  their combined width. Scaling a grid keeps paragraph alignment outside
  the box and leaves any following paragraph break in place.
- In standard grids and default tables, Tab in the last cell adds a row
  and enters its first cell. Native editing requires a verified last cell
  and a safe source patch. Fit-page and grid column edits redistribute the
  available width.
- Hover `+` insert-row and insert-column update both the document model
  and the `.tex` source, including source-backed booktabs tables, and the
  result round-trips through source view.
- In a paragraph column, inserting a standalone TikZ Studio drawing fits
  oversized pictures to the cell without enlarging smaller ones. Load TikZ
  before its libraries. Reopening keeps the drawing and surrounding text
  editable. A hard break in prose must not change a drawing's own line breaks.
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
  Resizable grids also offer insert above and left. Unequal paragraph
  columns can be distributed evenly, including recovery of narrow legacy grids.
- Hover handles on the paper: clicking the handle at the left of a table
  selects the whole table; the `+` at the row bottom inserts a row below; the
  `+` at the column right inserts a column right. They hide on leave/scroll/
  resize after a short delay.
- `Tab`/`Shift+Tab` inside a table keep native table navigation. Keybindings
  `table.addRow/addColumn/deleteRow/deleteColumn` are available through
  `Mod+E` sequences; a missing native table adapter falls back to Tiptap table
  commands.
- Aligning text inside a normal cell follows the cell/table rules; selecting
  the whole table sets table alignment rather than cell alignment. Home
  left/center/right on a selected cell rewrites that column’s `l`/`c`/`r`
  in the tabular preamble, for example `{|llll|}` becomes `{|clll|}`.
  Paragraph columns keep their `p{…}` width and take a matching
  `>{\centering\arraybackslash}`-style prefix.
- `tableSelection` supports cell/range selection; merged cells preserve
  `colspan`/`rowspan` and source-verified column templates.
- Table source serialization must keep column specifications, rules, merged
  cells, captions, labels and surrounding float bytes fixed unless that exact
  part was edited.

- In `mpxtabular`, a one-line cell with inline math uses the same page
  budget as a plain line. Repeated heads and tails, body rows and local
  footnotes must stay on the pages selected by XeLaTeX.

### 5.2 Table panel/float and captions

- Table caption and label are edited through the ribbon; captions stay inside
  the table float. Imported table captions set `captionEnabled` just like
  authored captions, so the ribbon caption toggle and prompt recognize and
  round-trip them. Longtable captions/headers are handled by the longtable
  adapter.
- Image/table caption editing patches only the caption span; caption removal
  and centering toggle delete only the affected source.

---

## 6. Images, figures, wrapfigures and subfigures

### 6.1 Insertion and node attributes

- A complete standalone static macro call that expands within the text macro
  budget to a verified figure of image subfigures shows a read-only group.
  A leading comment on the definition's opening line is allowed. The group
  participates in numbering and references. Double-click edits the original
  arguments, including the caption and image paths. Save, undo and redo keep
  the macro call. Incomplete arguments never consume a following block.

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
  Wrap environments keep their authored bytes (`figureSource`); supported edits
  patch only the environment arguments, inner image expression, alignment,
  caption and label spans, preserving comments, indentation and line endings.
- In the standard single-column `article` with one movable `wrapfigure` and
  ordinary prose, the page view tries eligible paragraph starts in order.
  Text before the chosen start keeps its full width. A box still pending at
  the end of the document is placed after the text. The editable figure and
  its authored placement stay at their original source position.
- A caption shipped with a wrapped image can share a native row with
  body text. Only the verified body text contributes to paragraph breaks.
  Predictive left-side indentation remains in effect for movable figures.
- In a compiled layout, a wrapped bitmap may retain its image node when
  its original pixels uniquely match a project image and its rendered
  area forms an isolated strip. Use the native samples at the current
  display scale, including when the renderer downsizes a large original.
  Leaving this layout restores the original resource. A composite or
  ambiguous strip stays intact and its sources remain editable in the
  ordinary view.
- An ordinary figure containing only a caption and optional alignment or label
  uses the same float placement, numbering and caption editor. Its source
  retains the environment, comments, short caption and label. Image controls
  appear only for this model’s figures that carry a graphic. In the standard
  single-column `article`, the in-page title occupies space on the first sheet
  and defers top floats from that sheet.
- Source-preserving graphics include `\includegraphics[...]`, `\resizebox`,
  trim/clip options, `\rotatebox`, `\scalebox`, `\parpic`, TikZ drawings and
  `\includesvg`-style forms recognized by `latex/images.mjs`.
- For a literal preamble `\graphicspath` in a standalone file or the active
  Project master, the preview uses TeX's directory order for supplied
  attachments, including graphics in normal `\input` children. Source edits
  retain the authored graphics argument.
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
  The commit writes the new factor to both the wrap environment width and the
  inner `\includegraphics` width in source, reflows the wrapped band, survives
  source reload/export without drift, and leaves all other source bytes
  unchanged. Edits whose source patch cannot be verified leave the source and
  document unchanged instead of updating only the UI.
- For a non-wrapped centered/right image the preview anchors at center/right;
  left otherwise.

### 6.3 Crop, appearance, transforms

- Crop mode shows a crop layer; drag handles/rectangle update the crop
  rectangle, **Apply** commits crop attributes/source, **Cancel**/Escape
  restores the previous image. Crop is disabled for TikZ nodes.
- Image panel **Transform**: width/height number+unit (`\textwidth`,
  `\linewidth`, `cm`, `mm`, `pt`), scale percent (10–200), rotation angle
  (-360–360), rotation origin (`c,l,r,t,b,lt,lb,rt,rb`), keep aspect ratio,
  flip horizontal/vertical. Width edits are clamped to at most the text width
  (`1\textwidth` for relative units); values typed into width or height that
  would derive a wider box are limited the same way.
  - Keep aspect ratio links width/height/scale using natural pixel dimensions;
    changing width updates height and scale, changing height updates width and
    scale, changing scale updates both dimensions. `100%` clears the scale
    override; other scales serialize as a scale attribute.
- **Layout & caption**: figure float checkbox, placement (`default [tbp]`,
  `h`, `t`, `b`, `p`, `H`), alignment (center/default/left/right), caption
  enabled, numbered caption, caption position below/above, label; wrap enabled,
  center-in-wrap (`\centering`; the control label omits the command text), wrap
  side (`r,l,i,o`), wrap width number+unit with the same units as width/height,
  overhang, wrapped lines. Wrap detail controls are disabled while wrap is off.
  Changing width in the panel when wrap is on and width exceeds wrap width also
  updates `wrapWidth` to match; wrap width is likewise clamped to at most
  `1\textwidth`.
- Without an explicit line count, the wrapped band follows `wrapfig.sty`
  (`floor((box depth + 2.6\baselineskip + \intextsep terms)/\baselineskip) - 1`,
  with the box depth = rendered image + caption ink depth - `1.4ex`). A display
  formula consumes three wrap slots and a code block one; subsequent paragraphs
  stay narrowed until the band ends.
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
  source span synchronized without rewriting unrelated bytes. An enabled caption
  with empty text shows only its number (`Figure 1` / `图 1`, no delimiter or
  placeholder); clicking its label enters editing and reveals the configured
  delimiter with the `Caption` / `题注` placeholder; leaving empty restores the
  number-only display. This applies to image figures and the subfigure group,
  including the caption package delimiter and resolved-number forms.
- Image locate button selects/locates the image's resource path when the image
  is not ready.

### 6.4 Project image assets

- Opening a project directory scans every project file and activates its images
  in `project-assets`; `.tex` references resolve without the user attaching an
  asset folder or locating each image manually.
- The active project image map replaces the standalone attachment map while the
  project is open. Closing the project restores the standalone map.
- Image paths may be refreshed after project open, external change, import,
  rollback, rename or close. Assets are converted to cached `File` objects with
  their extension-derived MIME type; the original bytes stay in `Project.files`.
- Inserting an external raster (toolbar insert, paste or drop) while a project
  is open writes the bytes to the project directory. The target is the first
  literal `\graphicspath` entry of the owning `.tex` (resolved relative to the
  main file); without a usable entry it is the project root. Missing directories
  are created, a colliding name gains a `-N` suffix, and the image node/reference
  stores that project-relative path.
- Project recents remember the directory handle and re-open the project with its
  assets; a recent project row is distinguished from a recent `.tex` row.

- An asynchronous image insertion or replacement belongs to the project,
  document and target that initiated it. Switching documents or deleting
  the target while bytes are being saved must leave the new selection alone.

### 6.5 Project file previews

- The file tree displays common images and paginates PDFs in the workspace.
  Text resources such as `.toc`, `.txt`, `.sty` and `.log` open in a read-only
  Source view. Closing the view restores the previous editing surface and its
  draft and history. Save continues to target the active editable project file.
- Desktop opens Word documents with Word when available and passes other
  supported document formats to their system application using the original
  project file. The browser offers a download when it has no desktop bridge.

---

- Standalone compilation and project ZIP export retain already attached SVG
  inputs and prepared PDF overlays. They follow literal package options,
  SVG and graphics search directories, and per-image settings. Included TeX
  files inherit the main preamble. Literal input names with dotted basenames
  follow TeX's .tex lookup order and keep their original spelling on save.
  A full Project can supply resources whose
  paths are set by TeX macros. Standalone compilation and ZIP export also keep
  explicitly attached PDF merge inputs, PGF table files, and literal fonts
  named by preamble declarations. Compilation selects fonts for its engine.
  The archive retains explicitly attached font files for both engines.

## 7. Math editing

The slashed package supplies `\slashed` in native TeX. The interactive
preview approximates its slash with MathLive cancellation and retains the
original command. Diagnostics and export check for a provider first.

In imported prose, a balanced `\ensuremath{…}` opens as editable inline
math. Editing preserves the command and spacing before its opening brace.
Static preamble `\newcommand`, `\renewcommand`, `\providecommand` and simple
`\def` calls in prose can show read-only text and formatting. Braced
arguments, a LaTeX optional first argument and nested calls share one source
atom. Double-click to edit arguments. Undo and save preserve the original
call spelling. Adjacent arguments and literal letters cannot extend a
substituted control word. A later static preamble `\let\name\relax` keeps
the call in source with no printed text. Other unverified copies suppress
the earlier preview and its argument signature. Unsupported replacements, delimited parameters and calls
exceeding the inline depth, 128 calls or 16,384 UTF-16 units of expansion
work fall back to source. This preview does not execute body definitions.

A standalone top-level `\newcommand` in the body can define a subfigure
wrapper for subsequent blocks. Consecutive lines of complete verified
figure calls each own their original source range. Editing a call leaves
the declaration, neighbouring calls and line endings intact.

Single-step math macros and recognized bare math commands or scripted
expressions use read-only inline previews. Edit their original spelling in
Source. A preview never adds delimiters to the file or guarantees that
unwrapped math compiles. Literal commands such as `\verb` keep their text.

In Lua Document mode, a converged rtex layout can supply the printed
appearance of a read-only block or inline command. Only the atom changes.
Surrounding text, formula fields and list labels stay in the editing DOM.
An inline proof requires an unambiguous match on one printed row. When a
new layout no longer identifies the atom, its own label returns. Opening
its source still selects the original command, including its arguments.
Covered by `tests/native-hybrid-baseline-browser.cjs --app`.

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

New `\[...\]` display math is injected into source with `\[` and `\]` on
their own lines and the formula between them, without an extra blank line
before `\[`; source writeback keeps that multiline layout when the formula is
edited. Replacing an empty paragraph or inserting into an empty document keeps
the same multiline block and does not add duplicate blank lines. Insertion is
ignored while an isolated field such as a figure or table caption is being
edited.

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
  In a plain display, Backspace at the start of a line or Delete at the end
  of the preceding line rejoins content split with Enter during editing.
  The caret lands at the join. Merging the last break also removes the
  generated wrapper, even with an empty leading or trailing row. Ownership
  follows the display through undo/redo, field rebuilds and a Source refresh
  with unchanged displays. It is not serialized to TeX. Reopened gathered
  environments and authored arrays retain their cell boundaries and
  empty-row deletion rules.
- A new inline formula applies its default style without duplicating a
  pending fence. Typing `[a]` or `|x|` produces one pair.
- From prose, unmodified vertical arrows cross adjacent formula paragraphs
  and standalone display blocks one at a time. Within a formula, MathLive
  handles movement between slots.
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

- Color swatches (LaTeX base colors + custom color). Official swatches keep the
  xcolor keyword in source (`\textcolor{red}{...}` / `\colorbox{red}{...}`) and
  MathLive resolves it to the xcolor RGB through the field `colorMap`.
  Custom colors use `\textcolor{#rrggbb}{...}` in MathLive and
  `\textcolor[HTML]{RRGGBB}{...}` in source; `\definecolor`/`\colorlet` names
  resolve through the same map and stay authored. MathLive never parses the
  `[HTML]` model, so that projection is required for custom colors.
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

- Missing `\mathbb` and `\mathscr` providers are reported in Source. When
  generating a preamble, add `amsfonts` or `mathrsfs` only where needed.
  Preserve known alternative alphabet providers and custom definitions.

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
- XeLaTeX scientific support is package-, option- and load-order-aware for the
  audited 3F package matrix. Verified alphabet/script/calligraphic packages
  (`mathrsfs`, `calrsfs`, `dutchcal`, `mathalpha`/`mathalfa`, `bm`, `dsfont`,
  `bbold`/`mathbbol`, AMS owners and their audited replacements) use the
  registered webfont contract; script and calligraphic faces remain separate
  owners/scales, outer bold groups and authored attachments are preserved, and
  fixed bold accents/delimiters and compound replacements resolve only from
  real definitions. Option and preamble spans (including first-load semantics,
  `mathalfa` forwarding and option clashes) remain byte-identical.
- For the [scientific formula cases](../tests/fixtures/package-formulas.mjs),
  both engine profiles support inline editing under the declared providers.
  Open a formula, edit a literal argument or add a term, undo, redo, switch
  to Source, save and reopen. Keep command names, option groups and stars
  byte-identical. In an included chapter, replacing G in
  `\faktor[\mathrm]{G}{H}` must change only G in that file, preserving CRLF
  and the grouped root load. Exact registered alphabet runs take precedence
  over substitute glyphs. New additive terms may use the mixed formula
  preview. Font substitutes and scaled symbols require compiled proof for
  final positioning. Unknown providers and unsafe expansions stay isolated.
- Scientific commands that are only source-faithful, including audited symbols
  from `stmaryrd` option closures, `mathabx`, `MnSymbol`, `yhmath`, `cmll`,
  `esint`, `latexsym`, `wasysym`, `braket`, `colonequals`, `mleftright`,
  `extarrows`, `cancel`, `old-arrows`, `upgreek`, `relsize`, `mathdots`,
  `tensor`, `scalerel`, `nicefrac`, `units`, `faktor`, `steinmetz`,
  `physics`, `mhchem`, `hpstatement` and `rsphrase`, keep their authored bytes
  or become Raw inline atoms while adjacent formulas remain editable.
  The verified inline subset of `physics` derivatives retains the authored
  command with its argument groups and optional order. Edit a numerator in
  `\pdv[2]{f}{x}`, undo, redo and append a term. Both engines must keep
  the original macro. In a document with physics as the sole scientific
  provider, edit the v in `\norm{v}+\braket{a}{b}` alone and after a derivative
  such as `\dv{x^2}{x}`. Keep both groups of the inner product, the power
  and the authored commands across history and save. A starred norm, a
  one-argument inner product, other unverified commands, unresolved
  providers and conflicting options retain the Xe source fallback.
  `physics` option states, `siunitx` v2/v3 and removed/unknown option
  diagnostics, cross-package conflicts and load order are reported rather than
  guessed. `siunitx` `\num` may project to an editable numeric formula only
  when every authored part verifies as numeric; mixed or unsupported content
  stays source-faithful Raw. Known raw macro/environment arguments (for example
  `\qty`/`\SI`) are edited through the macro-arguments dialog, which patches
  only the selected argument. Applying unchanged fields preserves their original
  line endings, including CRLF inside a comment. Default SI previews group
  digits and apply each `\per` to the next unit with its prefix and power.
- In a mathtools display, edit an entry in a literal `dcases` environment,
  then check that Source still contains both `dcases` delimiters. Retain the
  alignment marker in a boxed equality. In an AMS alignment preserve
  `\intertext`, fraction arguments (including empty ones), tags and limits
  while editing another cell. The field uses compact inter-row text and
  approximate operator spacing. The native PDF controls final layout.
- A literal mathtext declaration for an ASCII letter in the T1 operators
  font can display that letter in text and math. Other executable mathtext
  constructs retain the existing fallback.
- A literal CD square, simple spliteqn, single-line autobreak inside align,
  empheq alignment, xltabular grid or contract clause retains its Raw source
  owner. Edit content changes just the chosen literal field. Keep delimiters,
  numbering, row separators, header commands, width and sibling cells on
  undo, redo and reopen. No independent history or editable preview is used.
- Default glossaries-extra abbreviations share the glossary usage state.
  Verify the first expansion, a short use and the full expansion after
  `\glsreset`. Unsupported styles must not acquire a default expansion.
- Unverified scientific display environments such as `mathenv` and
  `autobreak` stay Raw; executable or diagnostic packages such as `mathtext`,
  `mathe` and `pbsifont` retain their executable semantics as source-faithful
  Raw. Unsupported scientific formulas keep their own bytes and do not block
  editing of neighboring formulas. XeLaTeX retains the additional 3F
  definition and font checks for its registered alphabet runs.

### 7.5 Editable formula layout

- XeLaTeX and LuaLaTeX use the same classic TeX rules for matrix column
  gaps, AMS `aligned` rows, multiple integrals and radical sizes. Literal
  preamble `\setlength` assignments for `\arraycolsep` and `\jot` are
  read from the active engine branch for preview.
- An unqualified `unicode-math` setup using Latin Modern Math can paint its
  fixed glyphs, script alternates and individual vertical variants from the
  bundled face. Side-script drops follow the selected engine. Other fonts,
  scoped font overrides and stretch assemblies use the available MathLive
  preview. The native compilation remains the reference.
- Box calibration changes the same MathLive drawing used in and out of focus.
  The editable atoms, caret anchors, undo steps and TeX source are owned by the
  existing formula editing path. Click a placeholder to fill the corresponding
  slot, then save or undo and redo through the normal document controls.
- In a zoomed document, typing or deleting after IME composition and undoing
  or redoing edits within a visible formula keep the viewport stable. If a
  focused display formula moves across a page break during layout, keep it
  at the same screen height within the available scroll range.

---

## 8. References, citations, footnotes, index and outline

- `label` inserts/edits `\label{...}`; heading labels edit the heading label
  rather than inserting a separate label node. `ref`, `refs`, `eqref` insert
  cross-reference nodes with a label picker from project labels. Equation
  labels use the formula label flow. Renaming must verify that the indexed
  key still occupies its source range. A comma in a single label key is
  literal. Preserve each citation’s notes when editing repeated citations.
- `footnote` inserts a footnote node with editable text; source editing keeps
  `\footnote{...}` local. Signed numeric marks use the active number format
  without advancing the automatic counter. Remove TeX comments before
  displaying note math, preserving escaped percent signs and source bytes.
- `cite` opens the citation library/manager; `cite` commands and bibliography
  resources are scanned without executing BibTeX/Biber. Citation keys,
  `\cite` forms and bibliography style remain authored bytes where unsupported.
  A standalone declaration for a recognized BibTeX style stays in Source and
  adds no visual box. The following `\bibliography` remains a separate source
  block until the bibliography itself can be laid out.
- In the citation panel, edit a key and a field together, then reopen the
  document. The selected entry, its stored source and any synchronized
  citations must agree. Cancelling a selection disarms insertion. A citation
  with only a prenote preserves the empty postnote slot.
  See `tests/citation-audit-browser.mjs` and `tests/citation-audit.test.mjs`.
- In chaptered classes (report/book and equivalents) the standard
  `thebibliography` environment begins on a new sheet like `\chapter*`. Article
  classes keep it in flow. Its entries stay editable and source-backed.
  In ctexart the localized unnumbered heading travels with the first entry.
- Modules → Bibliography lists literal top-level `thebibliography` entries
  and preamble `filecontents` or `filecontents*` .bib files alongside
  external databases. Edit a key, optional label or entry body, or use the
  BibTeX field editor for an embedded database. Saving patches that range
  in the owning TeX draft with normal undo. Renaming a key leaves existing
  citations unchanged.
- With the default `csquotes` style and either no language package or only
  `babel` with the `english` option,
  a literal ASCII word in `\enquote` or `\enquote*` keeps its authored command
  in Source and renders with the corresponding marks, including within lists.
  A nested literal quote may end with a period, question mark or exclamation
  point. Double-click the outer call and change the text, including the inner
  command. Undo, redo, save and reopen with both command spellings intact.
- With English as the main language, `\textenglish` accepts a short hyphenated
  phrase with final punctuation after `\setmainlanguage{english}` or
  `\setdefaultlanguage{english}`. A standalone English Babel switch followed
  directly by `\foreignlanguage{english}{…}` offers **Edit Contents** for
  the scoped text. The switch remains in the source.
- Double-click a numeric `\EUR` amount or a `\ding` check or cross (51, 52,
  55, 56) to edit its argument. Preserve the option order and nearby `\euro`.
  The symbols use Unicode previews. The embedded font in the PDF controls
  the printed glyph.
- `toc`/`tableofcontents` inserts or removes the contents marker/command.
- `Outline` shows the document outline panel; heading navigation is read-only
  with respect to source. Interleave project files and headings in document
  order. A handled navigation request owns the scroll. Rebuilding the list
  preserves keyboard focus on the same file or heading when available.
- Project search checks the project, file, query and source again before
  revealing a hit. Only the latest active request may move the selection.
- A citation rename changes static keys in recognized argument positions.
  Keep volume numbers, notes, comments, literal examples and unknown command
  arguments intact. Preserve field spelling and separators in unaffected
  parts of a parsed bibliography entry. Deleting a field preserves comments
  between fields, including their original line endings.
- Index/acronym/glossary commands are recognized by the parser and remain
  editable/raw according to their adapters; they must not be silently converted
  into plain text. Respect first-use state, comment boundaries and the active
  document range. Unsupported filters must not reset or index every term.
  Plain `\fref[plain]{…}` and `\Fref[plain]{…}` use the label prefix and
  current number. Preserve the format, comments and spacing on key edits.
  A supported `\begin{acronym}` list may end directly before its first use.
  Keep the following paragraph editable without inserting a blank line or
  changing the list when saving, undoing or redoing a prose edit.
- A top-level print command for a bibliography, index, nomenclature or
  local no-index glossary owns its arguments, including comments between
  arguments. Keep adjacent text independently editable, even without a
  blank line. Do not split commands inside arguments or literal code.
- For literal index entries, select the marker and delete it. Refresh the
  corresponding list and restore the entry and its spelling on undo.
  Index and nomenclature previews omit page numbers. A local no-index
  glossary lists used entries only. Generated bibliographies stay in source.
- Select a literal `\zsavepos` marker or edit the text beside it without
  printing the command. A leading `\hangpara{2em}{1}` indents continuation
  lines. Type before the marker to restore its source and remove the indent.
  Undo restores both the marker and the hanging indent.
- In a standalone, statically resolved etoolbox conditional, **Edit Contents**
  changes the visible branch only. Retain the opposite branch and original
  switch declarations. Unknown assignments and earlier opaque instructions
  require source access.
- Theorem title edits target a single complete environment. Preserve source
  comments and keep unsafe titles available through Source.
- `\input`/`\include` open a project include request; `importconfig`/
  `exportconfig` open the settings import/export file inputs.

- Project label diagnostics follow the selected document and its included
  files. Independent documents may reuse a label. File moves recheck image
  targets against literal `\graphicspath` directories and track `\subfile`
  when the `subfiles` package is loaded.
- Standalone compilation follows literal `\input part.tex` and braced inputs.
  A child can override the main graphics path. XeLaTeX also follows attached
  local classes and their static package dependencies, including nested loads.
- When an attached external auxiliary file is selected through `xr`,
  standalone compilation and project ZIP export also retain its explicit
  auxiliary includes. Those paths use the directory of the first external file.
  Literal false branches contribute no attachments. A literal filename in a
  macro definition can select an existing attachment. Other files reached by
  macro expansion can use the full Project path.

### 8.1 Document modules, macro arguments and package/bibliography scopes

- In a project, Packages → Load package → Project lists top-level `.sty`
  files. Objects → Arguments resolves literal commands and environment
  openings in directly loaded styles with unambiguous static declarations.
  Edit only the invocation in the current document. Keep the body, surrounding
  text and style file intact on Apply, Undo and Redo. Never reuse signatures
  across projects with identical preambles. A local style shadows installed
  package signatures even when it declares no editable commands. A missing
  unverified style grants no signatures. Keep unknown calls intact when
  editing adjacent prose in either profile. Skip conditional declarations,
  redefinitions in the style and definitions after `\endinput`.
  Offer literal project flags before `\ProcessOptions`. A matching dated
  `pbsifont` project header enables the brush script selector. Changing the
  option must preserve external definitions.
- Packages edits named indexes without renaming the key. The Europass
  bibliography editor updates the highlighted name and initials together.
  Chicago and AMS reference styles select one explicit flag per family.
  Preserve conflicting authored flags until the user resolves them.

- In both profiles, open the [package preview samples](PACKAGE_CHALLENGES.md#document-previews-for-18-previously-opaque-cases).
  Change a literal object through **Edit source inline** or its argument
  fields. Undo, redo, save and reopen must retain the exact invocation
  and all unrelated text. The restored geometry paragraph and text after
  a wrapping table keep their own ranges. For a titled tcolorbox with
  a separator, typing in the lower paragraph must preserve the upper
  paragraph and the separator. The displayed result never replaces the
  source in clipboard HTML. Native proof remains authoritative.
- In the [extension cases](PACKAGE_CHALLENGES.md#editable-previews-for-49-extension-cases),
  right-click a recognized preview and choose **Edit Contents**. Edit a
  repeated label in an included chapter. Reject delimiters that would
  change its structure, preserve the other labels and all surrounding
  bytes, and support undo, redo, save and split-view selection in that
  chapter. **Edit Command Arguments** remains separate for opening
  options. A page hook followed by text keeps its preview after editing
  even when the restored command is an inline atom. Missing project
  inputs keep their source. A matching CSV attachment updates the
  selected columns or database row count without touching the source.
- In the [box and caption examples](PACKAGE_CHALLENGES.md#additional-box-caption-and-text-examples),
  change the second box in a run, a caption or subcaption, and a dashed
  rule width. Keep the reference width separate from the printed text.
  A field edit must refresh the same preview and round-trip through
  history and disk without rewriting its siblings.
- Without the PDF or SVG attachment, keep the invocation visible. With a
  two-page PDF attached, change the selected page and undo. The image
  must follow the selected page, even after a slow older render completes.
  Do not launch a converter or expand an overlay as arbitrary TeX.
- Follow [Module design](MODULE_DESIGN.md) for new and changed panels.
  In Modules → Packages, select a loaded package. Load options belong to
  its original declaration, including all siblings in a grouped load.
  Package settings belong to their own top-level preamble calls. Preserve
  repeated calls, optional scopes, ordering, unrelated keys and comments.
  For TikZ, pgfplots and tcolorbox, keep library imports separate from
  defaults. Each declaration retains its own library names and order.
  A package release suffix stays with its grouped load and disappears
  only when the last member of the declaration is removed.
  Apply commits both kinds of changes together. Undo and Redo restore the
  complete source. An empty new settings section creates no declaration.
  For array column types, paired delimiters, listing styles and SI units,
  edit the existing definition or add one inline. Preserve existing names.
  A preset fills the draft and commits only on Apply.
- With `authblk` loaded, Document Setup preserves each author and
  affiliation in source order. Edit marks separately from names. Add rows
  in place. Save all changes in a single undoable transaction. Preserve
  comments and explicit empty optional marks. With `thmtools`, Packages edits
  `\declaretheorem` options. For `xr`, keep an empty label prefix when
  a citation mode is supplied without a prefix.
- Definitions → Terms edits literal preamble terms and acronyms. Create
  in the list, enter the key and definition, save and focus the new row.
  Existing keys remain fixed so references keep working. The explicitly
  labelled load-and-add action inserts glossaries and its first entry in
  the same edit. External term files stay under Resource Links.
- For `\DeclareMathOperator`, the display-limits checkbox inserts or
  removes the star. Apply edits the operator and its limit placement
  together. Preserve comments and line endings around its name.
- Disable and Enable in Packages comment or restore a standalone literal
  `\usepackage` or `\RequirePackage` statement in one history step. A group
  changes as one statement. Preserve indentation, release dates, comments
  and line endings. Do not enable conditional, embedded or compound lines.
- Packages exposes mutually exclusive flags as one selector when a single
  literal choice can be identified. Resetting a selector removes just that
  flag. Keep the order and spacing of other options. Conflicting flags remain
  separate rows, and switching to TeX and back must preserve pending changes.
- Static xparse argument editing preserves `m`, `s`, `o`, `O`, simple
  punctuation and control word tests (`t`), long value arguments and the paired forms
  `d`, `D`, `r`, `R` with brackets, parentheses or angle brackets.
  Preserve the original delimiters and line endings. A missing required
  pair or ambiguous nesting stays in Source.
- For literal package calls with known argument boundaries, preserve
  omitted optional slots, stars, trivia and nesting. In particular, the
  physics derivative fields preserve operator, function, parenthesized
  operand and mixed-partial forms. Changing a delimiter keeps the contents
  and the macro name. Optional braced arguments (`g` and `G`) and bar pairs
  (`d||`) remain distinct from required arguments. The
  optional preunit in `\SI{5}[USD]{\metre}` is independent of leading
  options. When physics and siunitx both supply `\qty`, do not infer
  a quantity signature. Local command definitions take precedence.

- In an xcolor frame with separate colour models, select all of its
  single text run, replace it by typing, undo, redo, save and reopen.
  Both colours and the authored options must survive. Collapsed carets
  outside the span must not inherit its mark. Existing composition and
  command input handlers retain precedence.
- With ifsym's misc option, change the argument of `\Cube{3}` to 5.
  The displayed die and the source must agree after undo, redo and reopen.
  Unloaded options and local definitions take precedence over symbol previews.
- Objects → Arguments lists literal calls with known signatures, including
  those inside equations. For a paired delimiter defined with
  `\DeclarePairedDelimiter` or its X and XPP variants, keep all declared
  arguments and select natural, automatic (star) or explicit
  size without expanding the macro. Keep omitted arguments distinct from
  empty ones. Apply once through document history. Go to definition targets
  the actual declaration. Ambiguous and shadowed uses stay in Source.
- Objects → Arguments preserves the star and optional limit independently
  in `scalerel` calls, the style of `\phase` and empty text around an ORCID
  link. Offer clause fields only inside a provider-backed `contract`.
  Packages keeps the five fields of `\DeclareTextMathSymbol` in source order.
- In Objects → Arguments, select a booktabs rule to set its thickness or
  clear it for the default. For `\cmidrule`, edit the column range and trim
  either end. Keep custom trims intact when changing another field. In a
  styled table float, rule widths never become part of the first cell.
- Objects → Arguments edits the opening fields of supported environments
  only when a matching closing boundary exists. Conflicting packages,
  inactive loads, malformed openings and literal code stay out of this list.
  Preserve the body, comments and explicit optional slots. In a Raw block,
  Edit Command Arguments targets the opening. Double-click still edits
  its source. A measured `\makebox*` retains its star, and an unbraced
  `bigdelim` delimiter stays unbraced when another argument is edited.
- Objects → Code edits the contents of literal listings separately from
  their delimiters, language and options. Preserve line endings and literal
  TeX characters. Keep the saved name of `SaveVerbatim` and the output
  path of `VerbatimOut` read-only. Reject closing markers that would end the listing early.
  Ctrl/Cmd+Enter applies the change. See §9.5 for literal editing. The five `fancyvrb-ex` examples remain literal/Raw in Document.
  Editing a listing never runs the listed code or a shell command.
- Module windows share the platform close control. macOS places a red
  button at the top left. Windows and Linux place an X at the top right.
  Tab and Shift+Tab show keyboard focus rings. Pointer input clears them
  without clearing focus or document selections.

- The modules panel exposes package manager, declaration manager, custom
  commands, diagram manager, algorithm manager and bibliography manager
  fields. The package manager edits literal options while preserving grouped
  loads, declaration order and CRLF bytes. Declaration fields keep unrelated
  TeX verbatim and reject unbalanced replacements; static undelimited
  definitions and xparse calls expose exact argument ranges; custom environment
  parameter edits preserve the environment body and closing token. Label
  changes update literal references while keeping nearby marks and text.
- [Additional package forms](PACKAGE_EXTENSION.md) use the same package
  manager and argument editor. Static settings after the load and its
  literal options apply as one edit. Preserve the spelling and body of an
  environment when changing its opening arguments. Disabled, ambiguous or
  locally overridden calls must not inherit a built-in argument signature.
  Literal xstring results can be shown inline. A result assignment or a
  token list with control sequences must keep the source accessible.
  The five xstring length and slicing commands take no star. Preserve a
  literal star as TeX input and never treat it as a modifier.
  For a literal tasks opening, edit options and a positive parenthesized
  column count in Objects. For a direct subfloat, subfigure, subtable,
  subcaption box, top caption or bilingual caption inside a figure or
  table, edit existing fields in Captions. Reject broken groups and
  stale records. Preserve intervening trivia and missing caption options.
  Literal package labels and simple nested quotes retain the exact call
  as a single source target. Never write expanded text back to TeX.
  An immediate assignment preview must include the matching read.
  For a default physics load and a literal ordered ordinary derivative
  of single letters (numeric or single-letter order), appending a term in
  MathLive must preserve both superscripts in the preview and the authored call in Source. Appending an
  inline term also preserves the original script braces and spacing. Verify
  undo, redo, saving and reopening after the object and formula edits.
  The [challenge matrix](PACKAGE_CHALLENGES.md) records the scope of
  argument editing separately from visible output and engine evidence.
- Preserve the existing zref-user provider and avoid adding a second title
  when the original title can be in a child file. The native snapshot and
  downloaded ZIP must retain imported TeX, CSV data and literal code bytes.
  For datatool, keep the literal file in `\DTLread[options]{file}` (v3),
  `\DTLloadrawdb[options]{name}{file}` and `\DTLloaddb[options]{name}{file}`.
- Diagram manager fields patch only the selected TeX argument for axis data
  points, tikz-cd nodes and chemfig atoms; algorithm manager fields patch only
  the selected algorithmic condition/state. The macro-arguments dialog edits
  verified raw command/environment arguments (for example `\qty`/`\SI`) and
  preserves options and surrounding source; unknown calls stay Raw.
- Source-backed bibliography/reference scopes include `thebibliography`
  entries, biblatex `refsection`/`refsegment`, amsrefs `bibdiv`/`biblist` and
  provable `theindex` entries. Local field edits splice only the owned entry
  and round-trip through history; malformed, placeholder, locally redefined,
  unknown-macro or unloaded-package scopes stay Raw. Citation/reference
  commands preserve authored options, stars, spelling and unresolved keys; no
  BibTeX/Biber execution is performed.
- Metadata title/author/date use the bounded metadata editor outside body
  pagination (`\maketitle` remains a layout command); empty/hidden metadata
  state does not rewrite body source, and edits patch only the metadata
  declaration. A dynamic date in the title or author is an inline field.
  Editing the adjacent text, undoing, redoing and saving must retain the
  original date command. An AMS preamble's optional short title or author stays intact
  when the editor displays or changes the corresponding full field. In a stock
  article, literal title, author and date declarations at
  the start of the body can be edited in place when they immediately precede
  `\maketitle`. Specialized 3B class profiles and the read-only 3B package
  provider view are described in §4.1.

---

## 9. Code blocks and listings

- A comma inside a string or nested argument does not advance the enclosing
  parameter hint. Pairing respects strings and comments. An existing call's
  parentheses survive completion even when separated by horizontal space.
- Code block editing uses the same text transactions and history as prose, but
  text input rules are adapted:
  - When `editing.codeBlockAssistance` is **on** (default): auto-pair
    `( [ {`, skip an existing closing bracket/quote, auto-indent on Enter,
    continue indentation, Python/YAML extra indent after block/key, place
    closing brackets on a new line between pairs. For a YAML list item such
    as `- key:`, Enter indents the child relative to the key. Backspace in leading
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
### 9.1 Provider ownership, literal boundaries and Raw safety (3E)

- XeLaTeX and LuaLaTeX literal environments are resolved against real provider definitions
  (package/class/local definitions and project files) in load order. The
  editor records provider, parameters, options, begin/end bytes, newline mode
  and support level. Local definitions win; definitions inside literal/example
  bodies never leak outward; a fake `\end{...}` inside a body does not truncate
  the block. Unknown, unresolved, local-conflict or unsafe constructs keep the
  complete begin/arguments/body/end as lossless Raw; editing nearby text or
  formulas, undo/redo and re-import leave those bytes fixed.
- Literal imports preserve LF/CRLF, UTF-8 text, tabs, comments, math markers,
  percent signs and adversarial literal bodies. Render/import diagnostics are
  metadata only and never alter source bytes. No literal import path spawns an
  external highlighter, shell, worker, cache or network request.

### 9.2 Verbatim, upquote and alltt

- `verbatim` and `verbatim*` (P031/E022/E815) are source-backed editable code
  bodies; `verbatim*` keeps visible-space/star behavior and both preserve the
  exact begin/end wrapper, body bytes and compact empty form. `upquote`
  (P1063) selects straight ASCII quote/grave glyphs from package state without
  rewriting source. Local text edits patch only body bytes and support
  undo/redo.
- `alltt` (E365) is structured only for its safe model: ordinary text, font
  groups/commands and `\(...\)`/`\[...\]` math become editable text/formula
  content with local body patches and CRLF preservation. Unsafe commands,
  `\input` or unsupported constructs keep the whole block Raw.

### 9.3 Listings (structured `lstlisting`)

- P044/E044 `lstlisting` is editable when the listings package owns it and
  options/languages are within the verified profile. Option records preserve
  raw bytes, groups, duplicates and unknown keys; global `\lstset`, grouped
  settings, named styles and environment overrides apply in authored order.
- Supported symbol/dialect handling covers keyword/string/comment/escape
  tokenization and styling, tabs, spaces, `columns`, `gobble`, `breaklines`,
  `breakatwhitespace`, `prebreak`/`postbreak`, numbers (`numbers`, `stepnumber`,
  `firstnumber`, `numberstyle`, `numbersep`), margins, `frame`, `framerule`,
  background, `caption`/`captionpos`, `label`, `escapechar`, `escapeinside`,
  `mathescape`, `texcl` and `literate`. Language, caption, label and body edits
  patch only their target bytes and round-trip through undo/redo.
  Stock article subsubsections can be followed by a literal `\leavevmode`
  and `lstlisting`. The mode switch remains in source while the code is editable.
  Literal `etoolbox` patches that only change page-break penalties at the
  start of a paragraph preserve this editing behavior.
- Duplicate/conflicting dialect or language settings, visibly unmodelled or
  unsupported option values and unknown configuration keep the whole listing
  Raw. Direct CJK inside `lstlisting` records the real XeLaTeX missing-glyph
  limitation as diagnostics while preserving source bytes.

### 9.4 fancyvrb and local verbatim definitions

- The fancyvrb provider resolves `Verbatim`, `Verbatim*`, `BVerbatim` and
  `LVerbatim` (P115/E075/E650/E454/E163) only from an actual fancyvrb load or
  a document `\DefineVerbatimEnvironment` that proves ownership; a local
  `MyVerbatim` expands only its own document defaults. Options such as
  `showspaces`, `showtabs`, `obeytabs`, `tabsize`, `gobble`, line numbers,
  frame/margins and instance overrides apply in order; body edits, wrapper
  bytes, case, star, CRLF and history stay exact. Side-effect bases or
  unresolved `LVerbatim` stay Raw; `fancyvrb-ex` example environments remain
  literal/Raw.
- Included listings in the composed Project body use the active document’s
  effective preamble, including definitions inherited from its main document.
  Edits and history keep the wrapper and literal body in the included file.
  An `\input` written inside the listing stays literal text.
- Visual line-box data for verbatim/fancyvrb/listings/alltt/algorithm blocks is
  described in §9.8.

- Standalone compilation and project ZIP export carry explicitly referenced
  fancyvrb and tcolorbox listing inputs as literal data, including files with a `.tex` suffix.

### 9.5 Literal editing for `minted` and `minted2`

- On XeLaTeX and LuaLaTeX a closed `minted` environment with a literal
  lexer name and exactly one loaded provider (P079 or P939) is editable
  in place. The code block keeps the source, provider version, language
  and options. The package audit describes external execution separately.
- Local syntax colors use the existing bundled editor grammars. Unknown
  lexers stay plain. Native TeX determines the final colors, line numbers,
  wrapping and escapes. Opening or editing code never starts Pygments,
  Python, shell commands, cache generation or remote requests.
- Preserve LF and CRLF, option order, tabs, fake terminators, empty bodies
  and adjacent paragraphs across edits, undo and redo. Reject a body edit
  that would put a real closing line before the original terminator.
- Objects → Code also edits literal `\mintinline`, `\mint` and
  `\lstinline` calls. Keep the selected delimiter or braces. Reject edits
  that would end the literal early. TeX-like text inside is code, including
  comments, file references and command declarations.
- Missing or conflicting providers, local overrides, dynamic language names
  and malformed environments stay Raw. Double-click opens the source editor.
  Ctrl/Cmd+Enter applies and Escape cancels. Undo and redo restore the source.
- Trusted native compilation can stage already-selected cache files for a
  literal `frozencache` load. This preserves authored source and limits staging
  to the package's cache entries inside the attached project paths.

### 9.6 Algorithms and algorithmicx

- `algorithm` (P037/E167) imports as a source-backed float with placement,
  caption/short caption, label order, counters, section resets, `\listofalgorithms`
  entries and links preserved; supported caption/math/body edits patch only
  their token and undo/redo restores source, counters and LOA state. Unknown
  body macros stay Raw.
- Provider-aware `algorithmicx`/`algpseudocode` (P633/P048/P120) imports its line
  tree with nesting, numbering steps, comments, labels/references, `noend`
  suppression and Chinese/English/mixed/blank lines. A safe `algnewcommand`
  subset supports line templates; unknown `\SetKw`/custom macros keep the whole
  algorithm Raw. `algorithmicx` core does not imply algpseudocode, and the
  original algorithms-bundle `algorithmic` (E177) stays whole Raw.
  `algorithm`/`algorithm2e` conflicts follow load ownership while algorithmicx
  stays independent; local line text/math/comment edits patch minimal bytes and
  round-trip through history.

### 9.7 algorithm2e

- P349-P353 `algorithm2e` preserves exact option order and provider profiles
  (including ruled/lined/vlined/noend, `linesnumbered`, `\SetAlgo...` and
  `\DontPrintSemicolon` overrides in scope). Its lines, blocks, vlines, hooks,
  comments, caption and numbering import as source-backed objects; caption
  math/body/comment edits patch only their token while keeping option order,
  labels and cross-references. Local `SetAlgo` and `DontPrintSemicolon` changes
  affect subsequent blocks only. Unknown `\SetKw` definitions or custom macros
  keep the whole algorithm Raw; provider conflicts follow load ownership.

### 9.8 Literal and algorithm line-box layout

- Verbatim, alltt, fancyvrb, listings and algorithm blocks carry line-box
  layout data for pagination and editing: verbatim keeps spaces, tabs, visible
  star glyphs, trailing spaces and overfull lines; fancyvrb keeps frame
  padding/fractions/numbers/margins and atomic BVerbatim boxes; listings keeps
  captions, frames, spacing, numbers and escape segments; alltt keeps
  single-line TeX paragraphs, font runs, math escapes and overfull lines;
  algorithms keep line/block/vline/hook/caption objects intact. Pagination
  publishes complete visible units and keeps Raw sources byte-stable; the
  browser layout is checked against real XeLaTeX PDF coordinates where the
  engine environment is available.

---

## 10. Top ribbon and command menu

### Column sections

- Imported mixed columns keep fixed figures, tables and adjacent prose editable. Unknown children retain their source locally. Editing prose must preserve neighboring float wrappers and indentation.
- In Document, Layout → Columns → Apply to selection formats the touched
  top-level blocks. With a caret it formats the current block or changes
  the existing section. Select 2–20 equal columns, toggle last-page
  balancing, or choose 1 to unwrap a section and remove its standalone
  and inline column breaks, retaining comments. Imported sections with optional prefaces require Source
  for unwrapping. Column gap and separator thickness are document lengths
  in TeX points. Global one/two-column class options remain separate.
- Within a section paragraph, Column break or Mod+Shift+Enter splits at
  the caret. Type into the next column, undo, redo and switch to Source.
  Preserve the adjacent math and table source and emit a standalone
  \columnbreak. Test at both ends and in the middle of a paragraph.
- Backspace at the start of the next paragraph or Delete at the end
  of the previous one removes the intervening column break and joins
  the text at the caret. Test both directions, undo/redo, repeated Enter
  and reopening the saved file. Other protected commands stay protected.
- Hit-test the visible column, including trailing space on a wrapped row.
  Unpaginated text must not extend the scroll range below the last page.
- Keep floating objects and page breaks outside newly wrapped sections.
  Small fixed tables, display math and drawings can flow with the text.
  Check a partial first page followed by at least two full pages. The
  first-page offset must not accumulate. Imported TeX may still contain
  overwide objects. Never rescale their source silently.

### 10.1 Ribbon pages/groups

The top ribbon has pages: **Files**, **Home**, **Insert**, **Layout**,
**Table**, **Format**, **Reference**, **Math**, **Image**, **Subfigure**,
**Header/Footer** (pages appear conditionally when the current selection/document
enables them). Tabs switch pages; the ribbon can collapse (`Mod+Alt+R`), groups
collapse into flyouts at narrow widths, and `Escape`/outside click closes a
flyout. Toolbar auto-hide is controlled by interface settings.

- **Files**: file page/open/new/save/save-as/save-all, project new/open,
  close document/project, attach asset folder, import/export config; side file
  ribbon. The modules panel opens package manager, declaration manager, custom
  commands, diagram manager, algorithm manager and bibliography manager
  (see §8.1). Save writes the current file in place, including related
  bibliography edits, composed regions and linked cross-file changes. Save all
  appears in the Files ribbon while a project is open; it and saving on project
  close include all dirty files. The project sidebar has no duplicate Save all
  or Close project buttons; Close document closes the open project. Without a
  file picker the browser can download an individual source copy. Failed writes
  retain the draft. Only explicit project export produces a ZIP.
- **Project close**: if any project file has unsaved changes, closing prompts
  Save / Don't save / Cancel. Cancel keeps the project open; Save writes dirty
  project files then closes; Don't save closes without writing. After a
  successful close with no suspended standalone document, the editor returns to
  a blank document rather than leaving the closed project content visible.
- **Start page Recents**: recent documents and recent projects share one
  date-sorted list. Project rows show their project handle, reopen through the
  remembered directory handle, and activate project image assets automatically.
- **Template library sharing**: the start page library and the project sidebar's
  *New file → From TeX template* entry use the same page and template entries,
  including project templates. In an open project, single-file templates default
  the filename input to the template's filename, keep it editable, and write the
  chosen source into the project directory under that name; project templates
  keep their project-creation flow. Template details and enlarged previews show
  every rendered page in a horizontal scrolling strip.
- **Home** (built by `home-ribbon.js`; group collapse order is responsive):
  - Clipboard: the upper Paste button keeps source formatting. The full-width
    strip below it opens Keep source formatting, Merge formatting and Keep
    text only. Paste special is disabled. Cut, Copy, Format painter (single
    click applies once, double-click keeps applying, Escape cancels), Undo, Redo.
  - Font: font family, font size, color; Bold/Italic; Underline choices
    (single, double, wavy); Strikethrough (single; double disabled);
    Subscript/Superscript; Clear formatting; Text highlight (opens the shared
    xcolor palette with No highlight, palette colors and custom color);
    Character border (`\fbox`); Increase/Decrease font size. The ruled-out
    Enclosed character button is not exposed; authored `\textcircled` marks
    still round-trip.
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
  merge/split, booktabs, caption, label, borders, rule width, fit page width,
  alignment. Border controls read left to right as top rule, bottom rule,
  first-row vertical rules, middle rule, line width, then left, middle and
  right vertical rules. There is no line-style control.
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
  Leave the page with `Escape`, a click in the document body, or another ribbon
  tab. The ribbon has no dedicated Close Header & Footer button.
- Ribbon buttons with `data-shortcut` show shortcut hints and route through
  the same actions as keybindings. Native TeX preview buttons that require a
  verified native range fall back or stay disabled; toolbar actions must not
  mutate source outside a verified range.

### 10.2 Document command menu

Typing `\` in prose opens text and structure commands such as `\footnote`,
`\quad`, `\qquad`, headings, citations and tables. Typing a second backslash
with an empty filter inserts a literal backslash (`\textbackslash{}`).
Use `$` for inline math or `$$` for display math before requesting a math
template. MathLive's backslash menu offers commands such as `\frac` and
`\sqrt`, as well as spacing commands shared with prose.

Choosing a footnote focuses an input at the bottom of the current page.
Enter or blur commits a nonempty draft as one footnote. Escape prose, but keep
complete TeX math spans intact. Both typed and imported notes typeset math
at the page bottom. Escaped and unmatched dollar signs remain literal. Escape
cancels the draft. Enter and Escape return focus to the document.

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
- In lists, the contextual commands include indent, outdent and marker style.
  Code blocks offer language selection where the source allows it. Tables,
  columns, images and theorems link to their ribbon tools. Formula menus
  insert fractions and roots at the current selection. The Math ribbon
  exposes common operators and Greek letters directly and in its flyout.
- Enter inside a plain tabular cell uses a local `\shortstack` for multiple
  paragraphs. Empty rows retain a strut. A single paragraph needs no stack.
  Simple l/c/r columns cannot contain a list environment. List shortcuts
  there leave the marker text intact.
- **Text float toolbar**: §3.
- **Math float toolbar + matrix menu**: §7.3.
- **Table hover**: select-table handle, insert-row-below `+`, insert-column-
  right `+`; 160 ms hide delay after leaving, immediate hide on scroll/resize.
- **Image handles**: 8 resize handles + crop layer (Apply/Cancel) + caption
  editing + locate button; drag and crop pointer capture behavior in §6.2–6.3.
- **Ribbon flyouts**: group toggle opens a floating dialog with the group
  controls; keyboard focus enters the first control; Escape/outside click/
  window resize/scroll closes it.
- **Macro arguments dialog** (`dialog#macro-arguments`): edits verified raw
  command/environment arguments (for example `\qty`/`\SI`), preserves options
  and surrounding source, and submits only changed fields; unknown calls stay
  Raw. Document module dialogs (package/declaration/custom command/diagram/
  algorithm/bibliography managers and metadata editor) patch only their owned
  TeX range (see §8.1).
- **Dialogs**: text prompt, reference chooser, color palette, delimiter pair
  picker, citation manager, image/TikZ/CircuiTikZ editors, settings panel.
  Escape cancels where documented; Enter submits where documented.

---

## 12. Keyboard shortcut contract

Bindings are in `apps/web/config.yaml`, compiled by `keybindings.mjs`.
`mod` = Command on macOS, Control on Windows. A two-part shortcut is written
as `first second`; the first stroke can stay held or be released within
`chordTimeoutMs` (1500 ms). Auto-repeat cannot complete a chord. Changing
focus or starting an IME composition cancels the pending prefix. A bound
symbol may be entered with the Shift key required by its keyboard layout.
Settings displays the platform keys and records
shortcuts directly. The settings sidebar navigates between expanded sections,
and the footer actions stay visible while the content scrolls. Conflicting
bindings and chord prefixes in the same scope
are rejected, and assignments shared by active scopes are reported. YAML uses
the same validation. `null` disables an application command while leaving
operating-system and MathLive native fallback handling available.

### Global

`save` (Ctrl/Mod+S), `filePage` (Alt+F), `open` (Mod/Ctrl+O), `browse`
(Ctrl+F12), `newDocument` (Mod+N), `closeDocument` (Mod+W, desktop),
`saveAs` (Mod+Shift+S / Ctrl+Shift+S / F12), `newProject`
(Mod/Ctrl+Shift+N), `openProject` (Mod/Ctrl+Shift+O), `toggleFiles` (Mod+P),
`documentMode` (Mod+E 1), `sourceMode` (Mod+E 2), `splitMode` (Mod+E 3),
`settings` (Mod/Ctrl+Comma), `toggleRibbon` (Mod+Alt+R),
`shortcutPriority` (default unbound), `formattingMarks` (Mod+8),
`zoomIn` (Ctrl/Mod+= / +), `zoomOut` (Ctrl/Mod+-), `zoomReset`
(Mod/Ctrl+0). Save all, close project, refresh project files, project search,
included-file controls, document outline, packages, definitions and bibliography
can also be assigned in Settings or YAML. They are unbound by default.

### Editor / paragraph / table

`insertDisplayMath` (Mod+F), `insertInlineMath` (Mod+Shift+F),
`insertEquation` (Mod+Alt+F), `insertCases` (Mod+E Shift+C), `toggleBox`
(Mod+E B), `editMath` (Mod+E E), align left/right/center
(Mod+E L/R/I), `find` (Mod+E F), `leaveEnvironment` (Mod/Ctrl+J),
`leaveAllEnvironments` (Mod/Ctrl+Shift+J), `leaveFile`
(Mod/Ctrl+Alt+J), `toggleContextMarker` (Mod+E T / Mod+Alt+T),
`ignoreBrowserZoomReset` (default unbound), `literalBacktick` (Alt+Backtick),
`undo` (Mod+Z), `redo` (Mod+Y / Mod+Shift+Z), `toggleBold` (Mod+B),
`toggleItalic/strike/underline/code`, `toggleSmallCaps` and `clearFormatting` (default unbound), `toggleCodeBlock`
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
(Ctrl+Space), `toggleProblems` (Mod/Ctrl+Shift+M), `nextProblem` (F8),
`previousProblem` (Shift+F8). Source and Split keep a Problems entry even
when the file has no diagnostics. The status and dock entries use a Problems
icon, stay unfilled while the panel is closed, and show error, warning, and
info counts. The Problems panel docks under the source editor and can be
resized. Problems stay hidden in Document mode.
High-confidence unknown commands and environments are reported only when the
document class and every loaded package are fully known. Commands inside
definition bodies, and documents that switch on expl3 syntax, stay silent.
Compiled diagnostics keep file and line information local to each message.
Nested tables and matrices are checked separately. Examples in verbatim
source do not create grid errors.
Extra table cells and inconsistent matrix rows are reported when the column
specification can be parsed. Unmodified diagnostic regions are reused after a
local edit. A full source replacement still matches a full rescan, including
environment folds.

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

- Complete delayed clipboard actions only if their original editing surface,
  document and selection still own the operation. A rejected cut leaves the
  source intact. Plain text pasted in a code block keeps literal newlines.
  Keep math delimiters literal there too. Pasting an inline selection in
  the middle of a paragraph leaves one paragraph. Fresh external text that
  happens to match a previous copy cannot recover an old local slice.
  Recheck the origin of a drag before deleting its source. Exercise ribbon,
  keyboard and context menu operations in `tests/clipboard-integrity-browser.cjs`.
- Wrapping multiple source selections preserves their directions and main
  range in one CodeMirror transaction. Preserve untouched line endings and
  keep CRLF and Unicode surrogate pairs intact at patch boundaries.
- Project saves must not clear edits made while a write is outstanding.
  Recovery and include operations must check the owning path and revision
  before replacing content.
  A queued save cannot overwrite a reloaded version. Reject lossy Unicode
  conversion before writing any member of a linked save group. An ordinary
  edit during a write remains dirty. See `tests/project-integrity-audit.test.mjs`.
- Wait for the desktop confirmation before deleting files, restoring or
  discarding drafts, removing a used command or applying a confirmed change
  to a bibliography. A cancelled or stale confirmation leaves the affected
  record intact. Reopening the same file after choosing Save must display
  the revision just written. See `tests/project-confirmation-audit.browser.cjs`,
  `tests/custom-command-confirmation.browser.cjs` and
  `tests/standalone-integrity-audit.browser.cjs`.
- In the TikZ editor, undo and redo restore component properties, groups and
  wire connections together. Export must reflect the restored drawing and
  must not recreate terminals belonging to removed components.

- Indent on save leaves captured verbatim bytes, embedded project files and
  drafts after the document end unchanged. If dynamic capture rules make
  indentation uncertain, keep the original source.
- The CTeX toggle edits the active preamble. Keep other packages, comments
  and the local line ending. Insert the declaration before the document body
  even when the class and body share a physical line.

- Returning from unchanged Source preserves the paper scroll position and
  existing formatting marks. Text and geometry changes still invalidate them.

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
   For a joined physical line in CJK text (#259), each inserted space
   must add one visible space in Document, on reopening and in compiled
   TeX. Preserve the original line ending and indentation. A percent sign
   can suppress newly visible line glue, and explicit control spaces
   prevent xeCJK from dropping the first user space.
   In `tests/document-isolation.cjs`, edit text beside a protected call,
   undo/redo, double-click the call, edit its source, switch views and
   reopen. Check the exact occurrence in headings, lists, quotations,
   centered text, table cells, shared `\par` blocks and inline math
   paragraphs. Keep each label visible and hittable at both test widths.
   Unbalanced commands and ambiguous source ranges stay protected.
   Run `tests/audit-combinations.browser.cjs` for mid-document math entry,
   prose insertion before a multipage longtable, and undo after image
   deletion. Check the surrounding source along with the rendered result.
   In `tests/render-composed-replay.browser.cjs`, import the combined
   article, edit the reference paragraph, undo and redo. Verify the item,
   formula and table references, both listing captions, the below-table
   caption and the exact source including the protected style preview.
   Keep body paragraph spacing out of the tabular cells. Check table
   caption placement with a heading or display before the table as well
   as in an ordinary paragraph flow. Check CJK spacing, selection, edits
   and source offsets in `tests/cjk-source-space-geometry-browser.cjs`.
   In `tests/inline-appearance-replay.browser.cjs`, verify nested color
   and font resets against surrounding text. In
   `tests/listing-visual-state.browser.cjs`, repeat code edits and check
   keyword ranges and embedded math after undo and redo.
   When changing page settings in Folio, map each end of the selection
   through the preamble edits. Preserve selection direction and protect
   ambiguous declarations. See `tests/folio-page-settings-browser.mjs`.
   In `tests/typing-caret-replay.browser.cjs`, move right after deleting
   a character in CJK text. Check both the browser and model caret after
   spacing updates and verify the next insertion. Check replacements,
   paragraph boundaries, dragging and zoom in
   `tests/folio-interaction-boundaries-browser.mjs`.
   In `tests/source-body-branch-browser.cjs`, fork history in each direction
   between source and body. A fresh edit invalidates redo on the old branch.
   Use `tests/source-join-replay.browser.cjs` for imported breaks and list
   boundaries, including exact source restoration on undo. Check search
   after deletion, mode changes, undo and direct typing in
   `tests/find-switch-replay.browser.cjs` and
   `tests/folio-find-interaction-browser.mjs`.
2. Marks: every mark toggle + clear + format painter + font/size/color +
   LaTeX style stack round-trip. Drag and extend a selection with Shift
   before applying the format painter. Opening another document must
   cancel pending painting. See `tests/selection-painter-replay.browser.cjs`.
3. Paragraphs/lists: heading levels/numbering/short title/label, alignment,
   indent/noindent, line spacing/shading/border, bullet/ordered styles,
   description list, empty-item exit, leave-environment shortcuts.
4. Lists/tables: insert table, hover row/col `+`, table select handle,
   add/delete/merge/split/header, booktabs/alignment/caption/label,
   tabularx/tblr/nicematrix/longtable local patches, Tab/Shift+Tab.
   In `tests/table-selection-commands-browser.cjs`, reopen a document with
   a similar table, click the same cell and check the next command. Cover
   forward and backward cell selections, row and column spans, undo and
   reload. Verify rule preservation and fixed widths in
   `tests/table-authored-rules-browser.cjs` and
   `tests/table-width-and-title-browser.cjs`.
5. Images/wrapfigures: drag each of the 8 handles; vertical-only drag; clamp
   bounds; cancel; wrap drag syncs `width` and `wrapWidth`, reflows the wrapped
   band and patches both source widths locally; wrap side/anchor; source reload/
   export round trip; crop apply/cancel; keep-aspect width/height/scale; figure
   placement/caption/label; spacing; subfigure group/ungroup; missing resource
   retention.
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
11. 3B/3D boxes and environments: local text/math edits, undo/redo, option and
    CRLF preservation in framed/mdframed/tcolorbox/tcbraster; provider priority
    and library/class/local ownership; Raw boundaries for unsupported boxes,
    side-effect libraries and other providers; beamer/letter/contract scopes
    and specialized-class option fallback.
12. 3E literal/algorithm editing: verbatim/verbatim*/upquote/alltt, structured
    listings options/token/escape/line edits, fancyvrb provider/local
    definitions, algorithm/algorithmicx/algpseudocode/algorithm2e and direct
    wrappers; fake end markers, neighboring edits, undo/redo and Raw byte
    stability; literal `minted`/`minted2` editing with no external tooling;
    literal/algorithm line-box pagination.
13. 3F scientific math: package/option/load-order diagnostics, verified
    alphabet webfonts and option bytes, unverified inline/display formulas Raw
    beside editable formulas, `\num` numeric projection, macro-argument
    patching and cross-package conflicts.
14. Merged 52-package/document-module behavior: package option edits, custom
    declarations/xparse environments, label updates, macro arguments,
    diagram/algorithm fields, bibliography/index scopes, metadata editor and
    read-only 3B provider views; all preserve unrelated bytes and history.

Useful existing suites (run with the working tree's Node/Playwright/TeX setup):

- `tests/latex.test.mjs`, `tests/parser-robustness.test.mjs`,
  `tests/source-block-roundtrip.test.mjs`, `tests/environment-definitions.test.mjs`
- `tests/math-editing-browser.cjs`, `tests/editor.cjs`,
  `tests/paragraph-layout-browser.cjs`, `tests/stage05-table-math-regression.cjs`
- `tests/block-3b-*.test.mjs`, `tests/box-3d-*.test.mjs`,
  `tests/block-3e-step*.test.mjs`, `tests/block-3e-step6-browser.cjs`,
  `tests/block-3e-step14-browser.cjs`
- `tests/package-support.test.mjs`, `tests/package-support-browser.cjs`,
  `tests/document-modules.test.mjs`, `tests/reference-environments.test.mjs`,
  `tests/xelatex-3f-scientific-symbols.test.mjs`
- `tests/xelatex-3f-*.test.mjs` and `tests/xelatex-3f-*browser.cjs`
- image/table/wrapfigure tests discovered under `tests/` for the touched code.

---

## 15. Known limits (do not present these as supported)

- The browser layout is not calibrated to XeLaTeX page breaking or arbitrary
  package expansion. Unsupported TeX remains Raw; editing nearby content must
  not alter its bytes.
- Literal editing in §9.5 does not execute the native highlighter.
- 3D unsupported boxes, unloaded libraries, other-provider/class-owned box
  environments and side-effect/poster/magazine structures remain Raw; source
  box editing does not emulate TeX layout. 3B unavailable classes and
  unverified option combinations use non-authoritative fallback layout, and
  the specialized package provider view is read-only.
- When an algorithm or algorithmic environment closes on the same line as its
  contents, a following paragraph separated by a blank line remains editable.
  Typing, undo and redo there must preserve the algorithm source byte for byte.
- 3E unknown, unresolved or side-effect literal/algorithm environments remain
  Raw; `fancyvrb-ex`/display examples are literal and not active definitions.
  Literal/algorithm line-box rendering in the browser is verified against
  XeLaTeX PDF where available and is not a full TeX line-breaking engine.
- 3F unverified scientific formulas and display environments retain Raw
  source. Only the literal structures listed above receive previews, and executable/diagnostic packages (`mathtext`, `mathe`, `pbsifont`)
  retain source-faithful semantics. The tested formula subset above also
  supports inline editing alongside alphabet and numeric projections.
- MathLive is not a complete TeX math parser. Commands without a verified
  font or preview contract retain their source. The 3F command inventory
  extends beyond the symbols verified in MathLive.
- `mathenv` `eqnarray` currently becomes a math block rather than preserving
  mdwtab column templates; Hefferon display/tape/grammar/derivation and
  owner-verified theorem/documentation/example environments remain Raw.
- Text commands outside math (for example `\degree` in prose) are not all
  verified against the text-import path; the 3F tests cover their math/`\text`
  occurrences and source preservation.
- Image/wrapfigure drag is a browser preview plus source attribute commit; it
  patches the exact authored width arguments and reflows the editor band, but
  does not emulate TeX line breaking. The final placement must be checked with
  the native compiler.
- Native-only toolbar actions (native TeX preview range) intentionally fall
  back or stay disabled when the current node is not a verified native range.
- `tests/compat-matrix.test.mjs` may contain failures from unrelated in-progress
  blocks in a dirty checkout; do not use unrelated failures to excuse a
  regression in the sequences above.

## Separate experiment — Folio

The [Folio editor](FOLIO.md) is a distinct entry point under `apps/web/folio/`.
Its desktop entry shares the current document and file operations. Its source
string owns selection and history. A paper edit must patch the selected source
occurrence. Unchanged TeX, delimiters, comments and neighboring occurrences
survive the edit. Unsupported structure stays available in Source.

Regression checks for this path are `tests/folio-*.test.mjs` and
`tests/folio-browser.mjs`. They cover glyph hit-testing after reflow, repeated
text and formula arguments, source edits across CRLF, IME commits, block moves,
lists, cells, images, preview cancellation, undo/redo and project re-opening.

Desktop Beta starts with linked-word outlines off. The Interface setting
`linkedWordOutlines` enables them. The standalone experiment defaults to on.
Pointing at an
occurrence or moving the caret must not replace the real selection, change
history or move focus. Local Chinese typeface choices affect the preview only.
IME preedit, cancellation and commit must leave unrelated formulas mounted.
Edits above a stationary paragraph must preserve its ink and formula fields.

At the beginning of a blank paragraph, `#`, `##` and `###` create numbered
section commands. TeX class and numbering settings determine visible numbers.
Space commits the heading. Backspace and Delete join a heading and adjacent
ordinary prose while preserving any surviving heading's label and short title.
Replace a range spanning styled text, a formula or a heading in one reversible
edit. Never consume an unselected label, comment or hidden command.
Use `$` and `$$` for inline and display math. Backspace or Delete in an
empty field removes it and restores the paper insertion point.
In prose and math, `\` opens completion. Escape dismisses it without a source
edit. In ordinary math, Enter commits and Escape cancels the draft. In a
matrix, Enter adds a row and Mod+Shift+J exits. Tab and Shift+Tab navigate
slots. The exported source must contain no editing-only placeholders.

See `tests/folio-flow-browser.mjs`, `tests/folio-focus-browser.mjs` and
`tests/folio-math-browser.mjs` for the cross-frame and keyboard sequences.

### Folio paper and native layout

With linked-word mode enabled, immediately after an explicit
caret placement, Backspace or Delete targets the outlined caret word. The
pointer's hover target must never decide what to delete. After typing, or
with linked mode disabled, ordinary correction deletes one grapheme. Chinese
word segments and IME preedit use the same caret geometry. A normal typed
space remains ordinary wherever TeX preserves its intended spacing.

Type `1.` and a space for an ordered list, or a bullet marker and a space for
an unordered list. Tab and Shift+Tab change item depth. Enter on a final
empty item exits. Undo restores the original text. Mod+H opens search and
replace. Replace All is one reversible operation over editable text.

In the trusted native experiment, LuaTeX owns settled glyphs, baselines,
page membership and rules. A paragraph update may arrive while a field is
active. It cannot remove the field, overwrite its draft or steal focus.
Before the final page arrives, geometry used for input must move with the
provisional ink. A stale or failed result cannot enable PDF export.
Unmapped ink must disarm the previous paper and source insertion points.
In Document, double-clicking a unique protected target edits its exact range
in place. Split can select that range in the existing code pane. Ambiguous
targets never authorize an edit. Error recovery must retain the current
source and allow correction without reopening the document.

See the real-process checks and their scope in [Folio](FOLIO.md).

Lua PDF fallback prepares the visible pages and a neighbour on either
side before publication. Scrolling releases distant bitmaps. A cancelled
paint cannot replace the current sheet, and a mounted PDF remains usable
until its replacement is displayed. See `tests/folio-raster.test.mjs`.

### Folio in Lineae desktop

In the desktop editor, **Enable Beta** (启用 Beta) immediately left of the
single XeLaTeX/LuaLaTeX toggle opens
the active TeX buffer in a separate editing surface. Folio is an internal
codename. The title bar, ribbon, status bar, view selector and zoom controls
belong to Lineae. The regular editor is parked and receives no commands.
Turning Beta off returns to the previous editor. There is no Draft button or
paragraph drag handle in desktop Beta. Switching engines keeps Beta enabled.
Keep the original editor until the next view is ready, transfer selection,
scroll position, zoom and history, and discard the switch on intervening edits.
The desktop default remains XeLaTeX. Switching
must not create a file or change the source. The front editor owns selection
and undo. It passes each committed edit to the existing source session and
uses the document's regular Save and conflict handling. On return to rich
editing, the source session is a single history checkpoint. Export ZIP is
separate. The selected engine determines the Beta typesetter.
With LuaLaTeX, declining native compilation leaves supported content editable.
An unsupported object can occupy a neutral placeholder in Draft. It must
not disable typing elsewhere in the document.
If a paper edit produces an unregistered PDF, retain the current mapped
editing surface. Never use its hit targets on the unregistered PDF. Keep
native export tied to the actual compiled revision. Check
`tests/folio-native-pdf-browser.mjs` and `tests/folio-native-typing-ink.mjs`.

Split shares Lineae's code font and divider. Code starts on the left at
half width and stacks above the paper on narrow windows. Exact selections
follow in both directions. Ctrl+wheel and macOS Command+wheel zoom the
hovered pane independently. Normal scrolling preserves the user's viewport.
The trust dialog starts without a selected action. Enter alone cannot grant
trust. Check `tests/folio-source-workspace-flow.mjs` and `tests/native-math/trust-dialog.cjs`.

The foreground ribbon uses the current paper selection. Unsupported commands
remain disabled. IME preedit keeps the last committed command state visible
and blocks dispatch. A pending TeX update leaves desktop Export available.
Export waits for that revision and is cancelled by another edit, a failed
layout or a session change. The standalone PDF button still requires a
settled result.

- Home uses the same paper clipboard operations as the context menu. A late
  cut or paste cannot change a different selection, revision or editing
  surface. Font size and its step buttons use the current text or heading
  size. Repeated changes replace the size declaration in one undo step per
  command. Mixed sizes allow a single explicit size.
- Insert supports page breaks, appendix and wrapping ordinary nonempty
  standalone paragraphs as a theorem, proof, definition or lemma when the
  declaration is safe. After an environment change only a still-focused
  paper selection at a verified position may regain input.
- Layout changes paper, orientation, margins and global column settings
  in the preamble. Local columns wrap eligible paragraphs, support a
  column break, balance and unwrapping. Keep the selection direction.
  An ambiguous preamble or a chapter cannot acquire global settings.
- Table controls edit supported borders, booktabs, captions and labels.
  References includes simple document metadata, outline, links, labels,
  references, citations, contents and footnotes. Format includes TeX logos
  and list markers. Unsupported custom structures retain their source.
- Math field commands apply delimiters, breaks and exit in place. A simple
  numbered equation's label stays outside the editable math body. Appending
  after a fraction preserves the original argument braces and whitespace
  in both inline and display math. Creating
  align, align*, gather or multline keeps Document active and opens an
  inline editor restricted to the environment body.
  See `tests/folio-reference-ribbon-browser.mjs` and `tests/folio-native-columns.mjs`.

**LuaLaTeX Beta editing sequences**

A wrapped inline formula may leave its neighbouring prose editable only
when both sides agree with their native glyphs. Do not create an interior
hit for a broken formula. Verify grouped display boundaries in order, keep
generated heading numbers and caption labels out of text, and leave
equation labels and their surrounding whitespace outside the editable
expression. In a live accent such as `\widehat{v_i}`, the subscript can
be selected and changed without replacing the outer command.

Use the desktop ribbon, paper shortcuts and context menu against the same
foreground manuscript. Keep the original editor parked. An asynchronous
dialog, paste or attachment result must still belong to its intended source
and selection when it writes. A settings change to the page belongs to the
manuscript's undo stack. Exporting the settings YAML never edits the document.

- Double-click between sheets to collapse or restore the page margins.
  Keep the same sheet boundary in view. Use that same projection for
  clicks, selection, the insertion point and floating controls. Keep the
  source, history and TeX paper dimensions unchanged. Where page geometry
  is uncertain, collapse only the gap. Release off-screen page buffers as
  they leave the retained viewport. See `tests/folio-page-space-browser.mjs`
  and `tests/folio-viewport-browser.mjs`.
  Use Shift+Up and Shift+Down across blank paragraphs with marks both
  on and off. Highlight each selected break once, including the blank
  line where selection begins. Clear the highlight on collapse.
- Click the left paper margin beside a paragraph to select its body.
  Beside a list, select that visual row. Drag both ways, including across
  nested items. Keep picture and protected-object hits separate. Tab and
  Shift+Tab replace a partial text selection with four spaces or delete it.
  On whole ordinary paragraphs, set or clear first-line indentation.
  Keep list depth and table navigation on their own paths.
- Use Ctrl-drag (Command-drag on macOS) to add disjoint prose ranges.
  Merge touching ranges. Copy in reading order separated by newlines.
  Typing, cut, Delete and plain paste remove all selected text with one
  insertion at the first range and one undo restoring the selection.
  Keep unselected spaces between ranges even at a paragraph edge.
  Cancel an IME candidate to keep every selected range. Commit a candidate
  to replace them once. Whole-paper replacement must preserve hidden
  commands inside list items and table cells.
  Escape clears the additional ranges. Page Up and Page Down move by a
  viewport, and Shift preserves the anchor. Exercise the two directions
  in `tests/folio-prose-ranges-browser.mjs` and margin gestures in
  `tests/folio-margin-selection-browser.mjs`.
- Use Select All in plain prose, then Enter. Leave one writable `\strut{}`
  paragraph. Enter, typing and deletion preserve whitespace, comments and
  original line endings around the selected body. Replacing one paragraph
  can preserve comments between glyphs. Refuse a wholesale replacement
  that would discard intervening comments, labels or unknown commands.
  Toggle bold or italic across ordinary paragraphs in either
  direction. Keep each paragraph separator outside the text commands and
  preserve blank lines and nested styles. Undo the gesture in one step.
  See `tests/folio-prose-selection.test.mjs`.
- Select text in either direction. Change the font family, size, foreground,
  fill, highlight and single, double or wavy underline. Use the same Roman,
  Sans and Mono family mapping as the regular editor. Replacing a style
  preserves neighbouring groups and links. With a caret, pending formatting
  applies to subsequent text. Exclude confirmed wave ornaments only from
  text matching. Preserve the drawing and real punctuation.
- Hover a stable text selection to use the shared floating controls. Keep
  the selection painted while a command runs. Use the format painter once
  or double-click for repeated use. Apply on release after dragging or
  extending with Shift. Escape and changing documents cancel it. Copy only
  common visual styles, leaving link destinations and content alone.
- Preserve styles across ordinary paragraphs and blank lines or inside
  a single text field. Require full cell coverage and a matching local
  clipboard token and plain text. Keep verified whole inline formulas
  within copied prose. Avoid adjacent dollar delimiters at the destination.
  Offer merged or plain text.
  An unrelated clipboard cannot inject TeX through a style descriptor.
  For external formatted prose, accept simple style runs only if their
  complete text and paragraph boundaries match the plain clipboard.
  Escape all text and close styles before each paragraph break.
  Ignore embedded resources. A mismatched representation uses plain text.
  An empty or unsupported clipboard never deletes a selection.
  Typed ligatures follow the configured rules on a word-ending keystroke.
  Paste, IME commits and inline code bypass that substitution.
- Change paragraph spacing, line spacing, frame, shading and alignment,
  then type, split, join and undo. Preserve leading comments, blank line
  struts and the selection direction. Alphabetical, pinyin and stroke
  sorting move complete paragraphs. Nested list formatting follows the
  corresponding counter at that level.
- In a single-column document, double-click unused body space below the
  last ordinary paragraph to continue at that height. Append editable
  `\strut{}` paragraphs with the document's line endings, all in one undo.
  A single click, a margin, a stale native sheet, a trailing protected block
  or intervening ink gives no permission to create paragraphs.
- A single backtick toggles inline code. Two quick backticks yield a literal
  backtick and a third opens the code block editor. Use the configured TeX
  quote shortcut for a literal opener. Select a language for a listing,
  double-click to edit its literal lines and undo once. Preserve the original
  options, delimiters and line endings. In a structured `lstlisting`,
  edit a simple caption, label and language independently of the body.
  The reference picker and duplicate check include listing labels but
  ignore code lines. Recognize a declared literal FancyVerb environment and
  the editable literal body and lexer in a supported minted listing without
  invoking external tools. For `\verb`, `\lstinline`, `\mint` and `\mintinline`
  edit only the original delimited body. Redefined or ambiguous environments
  retain their Source entry. Exercise `folio-native-code.mjs`,
  `folio-clipboard-html-browser.mjs` and `folio-tail-browser.mjs` under
  `tests/`, using `--native` for the two browser checks.
- In math, use the selection toolbar, matrix cell formatting and delimiters.
  Use the configured math shortcuts and two-key sequences. Remapping a
  command releases its old binding. Up and Down move within a structure
  before leaving the field for the adjacent paper line or display formula.
  Escape cancels the draft. Reopening it must not revive cancelled edits.
  Backspace immediately after a symbol shortcut restores the typed sequence.
  Smart delimiters follow Settings during typing. Preserve literal fences
  and nested delimiters on paste and reload. An unconfirmed closing
  delimiter stays invisible when leaving the formula.
  Keep the spelling of pasted LaTeX when its selected range and tokens
  match. Discard a pending clipboard read if its target has changed.
  Right-click a matrix cell to edit its row or column. On inactive paper
  with a single matrix, append at the end or explicitly delete the last
  row or column. Keep the matrix controls in sync when the caret crosses
  a matrix boundary. Never add a third column to `cases`. Each structural
  edit undoes and redoes with its caret. Keep explicit matrix row gaps
  and trailing comments with the original rows. Replacing a selected
  placeholder by typing takes one undo step, including after Enter and
  Tab. Consecutive pastes followed by clicks in other formulas must land
  in the original field. Input immediately after leaving a formula belongs
  to the adjacent prose. When one display shares a placement with prose,
  an empty TeX line directly before it and internal matrix markers must
  not disable the surrounding text. The display needs one uniquely
  accounted-for line. Keep explicit blank paragraphs distinct.
  Check `tests/folio-math-browser.mjs` and
  `tests/folio-native-math-browser.mjs`.
  In nonempty `align`, `alignat`, `flalign`, `gather` and `multline` displays
  (including starred forms), edit a cell only after its row and math
  boundaries match the native placement. Keep neighbouring cells, tags,
  labels, comments and row separators intact. Temporary edits use the
  available space between printed neighbours until LuaLaTeX replaces the
  page. Intertext, redefined environments, empty slots and ambiguous
  placements retain their original source. Edit a new blank environment
  in place. Check `tests/folio-math-alignments.test.mjs` and
  `tests/folio-math-alignments-native.mjs`.
  Insert a supported symbol and its required package as one transaction.
  Insert or reopen a verified TikZ or circuit drawing. Keep the original
  code available when a circuit cannot be reconstructed without loss.
- Resize an image from its edges or corners, cancel with Escape or release
  to commit once. Crop supported unrotated images. Group adjacent eligible
  figures from the ribbon or context menu, or insert multiple files as
  subfigures. Select a child to append a picture to a simple group and
  edit its main caption or label independently of the child fields.
  Keep short titles, comments and existing widths. Changing the selection
  while the file picker is open cancels insertion. Check save, undo and
  redo in `tests/folio-image-ribbon.mjs`. Ungroup only where the individual
  ranges can be recovered without losing content. An unclaimed main
  caption and its label move to the final picture. A late layout
  for the same revision and picture must preserve a field under edit,
  including its caret. Selecting another picture or undoing must refresh it.
  On Lua paper, insert, paste or drop several pictures as one undoable
  edit. Replacing the second occurrence of a picture must leave the first
  unchanged. Moving the selection cancels a pending replacement. Resolve
  paths from the project master and match the staged file even when names
  repeat. Use its literal graphics directory. With a nested master and no
  such directory, keep new pictures beside the master so TeX can stage
  their names without traversing parent directories.
  For inline and wrapped graphics, require a matching surrounding
  line before enabling a paper edit. Copy, delete and resume typing there.
  Changing a full-width wrapped image must apply its width exactly once.
  Keep PNG and JPEG bytes. When the device can verify a single static
  WebP, GIF or AVIF frame, keep the original and add a PNG for TeX.
  Reject ambiguous or animated conversions before writing the batch.
  Report any files already saved if a project write is interrupted.
  Saving a standalone TeX source alone does not bundle attachments.
  Verify ZIP contents after insertion and undo in
  `tests/folio-image-flow.mjs`, and native hit targets in
  `tests/folio-image-geometry-native.mjs`.
- Merge and split supported table cells, change rules and resize verified
  columns or the grid. In Draft, Continue repeats a supported plain first
  row on later pages. It creates no duplicate hit targets, copied text or
  history entries. Native pagination follows the compiled environment.
- Set named page styles, odd and even header and footer fields, marks,
  colours and rules. Reopen the document and verify each field.
- An inline `\label` takes no printed space. Double-click the marker at
  a verified text boundary to change its key. Keep separate caret stops
  on either side. A margin selection or disjoint range that also covers
  surrounding text cannot silently delete an embedded label.
- Choose unambiguous labels from reachable project files and citation keys
  from the live source, main document, reachable chapters and available
  databases. Follow literal `\input`, `\include` and `\subfile` once per file.
  A same-path project `.bib` supplies the records unless `filecontents`
  declares `[overwrite]`. Exclude duplicate keys across effective sources,
  even if their titles agree. The citation dialog can edit literal titles
  in the active manuscript only. In Modules → Bibliography, change an
  embedded BibTeX field and a `\bibitem` label or body. Undo both, redo
  and save. Keep comments, line endings and unrelated fields intact.
- With a declared default index, insert `\index` from the command menu.
  Double-click its zero-width marker to edit a literal entry or `sort@term`.
  An existing named index keeps its name. Check Chinese text and spaces
  beside the marker after editing, undo and switching views. Unresolved
  providers, command overrides and complex index syntax stay protected.
  Sorting and pagination still depend on the project's index files.
- Insert a footnote from References or the command menu. Edit its single
  line at the page bottom, including simple inline math. Enter, focus loss
  or Save commits it. Escape or empty input cancels it. Double-click the
  verified marker to edit again. Complex contents open in Source. Typing
  after the superscript still targets the surrounding paragraph.

Exercise these paths with `tests/folio-desktop-browser.mjs` using `--native`
and the individual `--controls`, `--preferences`, `--text-hover`, `--footnote`,
`--listing`, `--image`, `--drawing`, `--math-controls`, `--page-space`, `--bibliography` and `--table-tools`
scenarios. Also check `tests/folio-continued-tables-browser.mjs` in Draft
and `tests/folio-table-geometry-native.mjs` against actual TeX coordinates.

Check document boundaries with `tests/folio-document-boundaries.test.mjs`.
With the staged rtex, run `tests/folio-rtex-boundaries.mjs`. Literal
`\iffalse` examples and comments or spaces between `\begin` and
`{document}` must not displace the first editable character. Check a
UTF-8 preamble, CRLF, the first edit and its inverse against native spans.
These lexical boundaries do not predict arbitrary macro expansion.
Do not claim a settled native layout on the strength of Draft positions.

#### XeLaTeX Beta editing

- Use the regular desktop ribbon and configured keybindings. Changing a
  binding must also remove its old shortcut in the paper and equation
  editors. During IME composition neither a ribbon click nor a shortcut
  may commit an extra edit. Ctrl+I toggles paragraph indentation by default.
- In Home, apply alignment and line spacing in either order, type, then undo
  each step. Preserve the inner text, explicit spacing, shading, border,
  direction of selection and existing TeX. Sort whole prose paragraphs.
  Format Painter copies the common character attributes of verified text.
  Double-click for repeated application and press Escape to stop. Paste
  can preserve or merge local formatting, or insert plain text. Never treat
  external clipboard text as trusted TeX.
- Hover a mapped text selection to show the shared formatting controls.
  Moving over whitespace outside the selection, Escape, a new selection,
  or switching documents must not let an old palette change the text.
  Right-click to convert selected nonbreaking spaces, preserving math,
  code, comments and labels. Use the context menu to change heading level,
  numbering, list properties or the target of a mapped reference.
- In a blank manuscript press Enter, type a heading, toggle its level with
  the configured shortcut, then split and rejoin at its boundary. Preserve
  short titles and labels. Test list markers such as `1.`, `iii.`, `A.` and `七、`
  followed by Space. Continue only consecutive, same-style lists. Test
  Tab and Shift+Tab on sibling items and exit from an empty final item.
- Select an entire equation or a complete MathLive subexpression, then
  change its color or style and undo. The first edit requiring a package
  includes the declaration in the same source history entry. Change an
  unambiguous matrix environment from the context menu. Keep nested,
  commented or multiple matrices intact when the target is ambiguous.
  Repeat a fresh script or fraction trigger to enter a literal. Check
  arrow shortcuts, Backspace after conversion, exit from the last styled
  character, and Tab after reassigning the next-slot shortcut.
- Insert a picture or subfigure group. Use the picture context menu for
  dimensions, transforms, crop margins, layout and captions. A rotated
  image must not own the blank corners of its bounding box. Grouping or
  separating pictures must not discard intervening text or unattached
  labels. Drawing tools must insert into the original document and range.
  Inserting a drawing and its required declarations is one undo step.
  On a verified picture the Image tab updates the selected source range.
  Drag any of eight handles, cancel with Escape or release to commit once.
  Crop a simple unrotated graphic with a measured graphicx viewport.
  Apply and Cancel are separate from moving the crop rectangle. A second
  crop adds to the original margins. A missing or ambiguous viewport
  leaves manual trim available in Picture settings.
- Use Table to merge or split supported cells, fit paragraph columns, set
  rules, adjust scale, font size or row stretch, and edit the caption.
  Continue converts an eligible standalone, single-column tabular to a
  longtable and repeats the first row. Repeated output has no unique
  paper hit. Edit the body on either page, undo, and turn Continue off
  without deleting a preamble dependency. Source-backed tblr and
  NiceTabular cells require both known ownership and verified native ink.
- For a fully measured single-page tabular grid, click cell padding,
  drag across cells in either direction, and extend with Shift+arrows.
  Copy, clear, cut and paste matching rectangles. Undo must restore the
  original selection. A linear Source range never gains rectangular
  overwrite permissions. Drag a divider or the bottom-right corner,
  insert rows and columns from either side, then undo. Complex or partial
  grids without verified edges do not expose geometry-based handles.
- Header and Footer supports separate odd and even slots, page and running
  marks, rule widths and colors on supported fancyhdr configurations.
  Custom definitions and ambiguous ownership stay in Source.
- Module windows edit the active TeX revision. Load a package from Modules,
  undo, redo and switch back to the regular editor. The parked editor must
  not overwrite the change. A stale modal cannot write to a different file.
- Run `node tests/folio-xe-host-browser.mjs --native` and
  `node tests/folio-xe-format-browser.mjs`,
  `node tests/folio-xe-math-tools-browser.mjs`,
  `node tests/folio-xe-table-resize-browser.mjs` and
  `node tests/folio-xe-long-browser.mjs --typing` with both web bundles built.

For a new standalone blank document, use the same built-in writing sheet
as the regular desktop editor. The temporary shipout commands belong only
to the compilation request. They must never enter Source, history or the
saved file. For LuaLaTeX, open and edit an ordinary document or a project
with recognised typesetting commands, staged TeX chapters and images
without a trust dialog. Adding a script, unknown macro, external input
or unverified dependency must ask before that revision can run. Decline,
undo the change and check that ordinary editing can compile again. An
automatically admitted project never grants approval for arbitrary code.
Formula observations must meet the same policy. XeLaTeX still asks on open.
When typing or extending a selection on a stable native sheet, restore the
old selection and changed lines together, including any displaced content.
An unchanged neighbouring page keeps its ink.
When the built-in example first needs Chinese support, the plain CTeX
addition must keep the caret on its existing line during the font reload.
Switching from draft to native coordinates on the same sheet is not a
page break and must not scroll an already visible insertion point.
Adjacent draft paragraphs respect the document's paragraph skip. Typing
past the final full single-column sheet can add provisional pages without
losing the existing native sheets. Honor the verified body margins on
these pages and keep new text out of the footer. A taller first line must
stay on the page even if it can no longer use the old baseline.
TeX quote pairs and dashes retain the
authored offsets when mapped to a single glyph. Backspace after such a
sequence works before and after the native frame arrives.
When typing in the final sheet of a paragraph spanning multiple pages,
retain the verified earlier rows if their source is unchanged. An
incoming page break keeps a visible, focused insertion point at the
same screen height without pulling a scrolled-away caret back into view.
Keep source actions for untouched objects above the edit when both their
source prefix and their printed location are unchanged. Select across
Chinese text, inline math and formatted text as one range, including the
spacing at the boundary. An inline field fitting the normal line box
must not add extra leading to each following line.

- Paper, Source and MathLive commit ranges in the original TeX buffer.
  Grouped undo and redo apply once per group, preserving mixed line endings.
  Literal paragraph edits can reuse the parse outside the touched paragraph.
  Structural changes use the full parser. Draft provides immediate interaction
  while LuaLaTeX owns the final layout, fonts and package expansion.
- Type `1. `, `2. ` or `(1) ` at the start of a paragraph to begin a
  numbered list. Preserve the starting number and marker style. Enter
  continues the list and Enter on an empty item exits it.
- Keep the initial counter when indenting and the marker style when
  lifting a middle item. Reject an indent that would take any descendant
  past the nesting limit. Ctrl+J leaves one level. A trailing paste
  newline and a cut across whole paragraphs leave a writable paragraph.
  Preserve literal brackets and stars next to optional arguments and
  prevent Unicode text from extending a TeX control word.
  See `tests/folio-edit-invariants.test.mjs`.
- Double-click a mapped simple reference or press Enter on it to edit
  its key. Printed digits are never writable as prose. Complex keys and
  ambiguous placements require Source.
- In a project, compile the configured entry with the current chapter's
  unsaved text. Resolve declarations and graphics paths from that entry.
  Bind paper edits only to spans for the active path and revision, even
  when two chapters have the same basename and contents. Unplaced files
  remain accessible in Source.
  In a chapter without a preamble, inserting `\eqref`, `\resizebox`,
  strikeout or colour requires a known provider in the main file. If
  missing, name the required package and leave source, selection and
  history unchanged. Never inject `\usepackage` into a chapter body.
- Inside a placed environment, edit verified literal paragraphs, including
  nested prose and inline math, without changing the surrounding delimiters,
  arguments or generated labels. Enter splits the paragraph, undo restores
  the original bytes and Ctrl+J leaves the environment. A captured or
  repeated body without unique positions stays protected. A click in
  another column must not move the caret to the active column's line end.
  A styled heading argument remains protected. An empty line created by
  Enter keeps its insertion point when TeX returns. New conditional text
  in Source cannot inherit paper edit targets from a previous layout.
- Edit the text of supported font groups and package labels in place.
  Clearing styling must preserve link destinations. A picture dropped
  outside an editable target or completed after the selection moves must
  not write at the old selection.
- Paste a rectangular plain-text TSV selection into a supported table to
  fill cells starting at the active cell. Grow rows and columns as needed.
  Preserve empty fields, escape TeX text and undo the paste in one step.
  Reject a ragged rectangle or an unsafe overwrite as a whole. Plain text
  without tabs retains its ordinary paste behavior.
- In Lua Beta, drag across a rectangular region in either direction or
  select a row or column from the context menu. Copy, cut, replacement,
  bold, italic, monospace and clearing styles affect only the chosen
  cells. Alignment changes their column declarations. Undo restores the
  original selection and untouched source bytes. After splitting, a
  preserved single-column template still permits typing, paste and row
  edits. Enter follows the physical column after a span and respects the
  private template of a merged cell. A simple external HTML table can
  supply literal text with one column or no plain-text copy. Reject nested, merged,
  ragged or unsafe HTML grids without executing markup or pasting their
  flattened fallback. Check `tests/folio-tables-browser.mjs` and run
  `tests/folio-table-range-browser.mjs` with and without `--native`.
- In a floating table with a caption above or below it, map only cells
  confirmed by the table bounds and printed text. An empty cell needs
  verified column boundaries and a baseline. Ambiguous spans and table
  layouts remain accessible in Source.
- A multiline cell or a tall fraction can change a row's height. Use
  measured rule edges and a printed row of the same height to verify a
  missing baseline. A formula-only row with several glyph levels also
  needs a glyph on that baseline in every formula. Otherwise keep that
  row read-only and preserve independently mapped text on either side.
  A click on its ink must not move the caret into a neighbouring row.
  Tab and Shift+Tab skip cells without a complete mapping. Only Tab
  from a verified final cell may append a row on native paper.
  Check `tests/folio-table-stacks-native.mjs` against real Lua output.
- Preserve line widths, column declarations, row comments, literal cell
  text and caption trivia when editing a table. Do not infer the position
  of a blank cell from evenly dividing the available space. Verify the
  baseline and column against printed witnesses in
  `tests/folio-table-geometry-native.mjs` and exercise structural edits in
  `tests/folio-table-fidelity.test.mjs`.
- Class options come from the outer option list. Applying or removing
  local columns preserves neighbouring paragraphs, optional argument
  boundaries and a writable position after a break. Do not wrap across
  an environment or around an intertext argument.
  See `tests/folio-layout-writeback.test.mjs`.
- In Draft, respect explicit paragraph skips, box dimensions, caption
  order and measured column widths. A font declaration applies within
  its source scope. Keep uncertain expansions protected. Verify these
  independently of native layout with `tests/folio-layout.test.mjs` and
  `tests/folio-prose-fidelity.test.mjs`.
- At fractional zoom, project both axes of the integer backing bitmap
  into the actual page box. Compare drawn outlines with the same TeX
  revision. Keep indent marks in the correct column, space marks tied
  to the authored command, text decorations visible during input and
  composition underlines inside the candidate. Run
  `node tests/folio-native-fidelity.mjs` with the Lua runtime.
- Locate a formula selection only at a proven argument or cell range.
  Ambiguity must never select the whole formula for replacement. Preserve
  the selection direction and authored trivia through editing and history.
  In the current session, Backspace and Delete join editor-created
  display rows at the original break, even after leaving the field,
  moving it with a preceding edit, or undoing a join. Track that
  distinction in source history only. A reopened `gathered` environment
  has no provenance. Preserve it like any authored array or matrix.
  Use the active engine's math registers while editing and on blur.
  See `tests/folio-math-browser.mjs`, `tests/folio-math-history.test.mjs`
  and `tests/folio-native-math-browser.mjs`.
- For sustained input, run `node tests/folio-desktop-browser.mjs --native --long`.
  Enter 10,000 characters individually with 100 inline formulas, check
  each paragraph against Source and exercise history, save and native
  convergence after 1,000 and 10,000 characters.

**XeLaTeX Beta** uses the trusted local XeLaTeX session. On a declined
request the paper stays unavailable, Source remains editable, and Retry
is explicit. There is no JS layout or Draft switch in this mode.

- Settled display and export use the clean PDF for the active source and dependency
  snapshot. An empty document uses a temporary native blank sheet. Neither
  the empty box nor the source observation marks belong in the manuscript.
- Compare the settled, unselected sheet with the clean PDF rendered on
  the same pixel grid. Repeat after zooming in and out. In
  `tests/folio-xe-print-browser.mjs`, also compile the same manuscript in
  a fresh XeLaTeX session and check both pages against the export. No
  intermediate scaled raster may replace a later zoom or revision.
- Preserve the actual gap before the first glyph and the observed positions
  between consecutive explicit spaces. A single PDF ligature or a decomposed
  combining sequence owns its full source grapheme. Never use a compatibility
  substitution such as a circled number to authorize a paper edit.
- In tables and lists, type literal brackets and stars directly after a row
  or item boundary. Insert and delete rows, paste rectangular text, undo
  and reopen. The characters must remain visible. Keep labels, optional
  spacing and booktabs rules intact. Reject edits that would silently
  move or erase a hidden reference target.
- On supported writing paper, edits can display native XeTeX glyphs and
  matching paper targets together while the PDF is compiling. Check the
  session, source, revision and preamble, calibrate against a clean PDF,
  and require agreement between unmarked and observed XDV. No partial or
  superseded sheet may replace the current paper. Export stays disabled
  until the current clean PDF arrives. Complex input keeps the full path.
- A resident edit publishes all pages together. Reuse an old surface only
  when both native streams still match. Reuse text cells only when their
  paragraph source and page span match as well. Rebase every source offset,
  including the component graphemes of a ligature.
- In Xe mode, edit prose inside supported theorem, box, quote and column
  environments without replacing their wrappers. Nested editable macro
  arguments and footnotes have their own selections. A package can print
  a body twice or omit it, so parsing alone never authorizes a paper hit.
- In a Chinese paragraph, put inline math next to text and punctuation.
  Preserve xeCJK interword spacing in the observation pass. Selecting the
  formula still targets the whole delimited expression. The clean PDF
  supplies every displayed glyph position, including across a PDF text
  run split by a source marker.
- In AMS alignments, a formula edit is confined to its original cell.
  Retain alignment separators, tags, labels and intertext. Merged table
  cells permit text edits and keep their span arguments. Structural grid
  changes are unavailable on such tables.
- Accept insertion points only from verified native boundaries. A failed
  observation can leave a visible PDF with read-only regions. Source remains
  available. A printed ligature owns its entire authored range. An automatic
  hyphen at a line break adds no source character.
- Keep visible full-width spaces at their printed advances. In PDF forms,
  respect the clipping boundary, exclude mask definitions and protect
  unverifiable regions. An unsupported text advance does not invalidate
  an independent position set later on the same page.
- Keep hidden anchors, comments, formatting operands and table rules when
  splitting, replacing or deleting visible text. A search replacement is
  literal even inside a table. Rectangular paste needs a mapped destination
  for every affected cell. A temporary typing strip cannot authorize
  document-wide replacement.
- A project revision owns its attachment bytes, compilation entry and
  requested source paths. After changing a dependency with identical
  visible text, verify the new frame and export against the new project.
  A valid clean Xe PDF remains available if only its observation fails.
- While waiting, preserve the last sheets without letting old paper hits
  target the new revision. Keep the active editing control at its last
  verified baseline. The live text run, caret and IME anchor follow each
  edit and UTF-16 preedit movement, including during delayed shipout.
  A click within this control addresses only the current text. Preedit
  and cancellation have no effect on source or history. An
  inline math commit followed immediately by text must put that text
  **after** the updated closing delimiter. Rapid undo and redo retain focus.
- When the current file is an included chapter, compile the configured
  project entry and apply source markers only to the active full path. Read
  macros and package declarations from the entry. Identical sibling text
  must never receive the chapter's hits. A chapter omitted by TeX has no
  paper targets. Keep the root and sibling bytes unchanged across edits,
  history, and export. Missing package prerequisites for strike, color,
  equation references, resizing and images must not add a preamble to a
  chapter or consume its selection.
- Double-click a mapped reference or press Enter on it to edit its keys.
  Preserve its command, star, notes, separators, comments and all other
  occurrences. Range endpoints and repeated citation groups have separate
  fields. Only complete static signatures qualify. Dynamic keys and
  redefined commands do not open the reference editor. Offer common natbib,
  biblatex, hyperref and cleveref commands in completion when the document
  or project preamble loads the package. Test inline edits inside package
  text wrappers and undo to the same source.
  Keep the wrapper when splitting text where the signature permits it.
- Paste tab-separated rectangular cells into a simple grid as one undo
  step. Preserve TeX escaping, row breaks, rule placement and the original
  line endings. Keep merged cells and numbered partial rules protected
  from unsupported structural edits. After an automatic numbered list
  starts, retain its requested starting number and delimiter. A leading
  literal bracket must not become an item label or row height after a split,
  deletion, conversion or paste. Joining cell lines must not extend a rule
  name such as \hline. Inserting rows and removing horizontal rules must
  also preserve bracketed text. A trailing bracketed note following a
  citation remains ordinary editable prose.
- Use Select row or Select table in a cell's context menu. A selection
  of consecutive whole cells in one row, or of complete rows, copies
  tab-separated fields. Cut clears those cells and keeps the grid. Paste
  into a selection requires matching dimensions. In the same document
  the clipboard marker restores inline math, formatting, cell breaks
  and whole-table source. External text is always escaped. A partial
  range, merged grid, hidden label or ambiguous placement cannot authorize
  a bulk overwrite. Check undo, redo and paste after changing documents.
- In Xe, open a document starting with a formatted paragraph. Select all
  from paper using the keyboard or context menu. Endpoints belong to the
  first and last mapped stops, even with surrounding braces or line endings.
  Cut and restore fully mapped paragraphs with inline math. Check undo and
  replacement without changing the preamble, labels or protected material.
- In Xe, copy a complete inline formula or a formatted phrase containing
  math and paste over mapped text. Keep the formula editable, including
  beside a second formula. Copying a standalone cropped picture in the
  same document preserves its dimensions and crop and reuses the asset.
  Plain-text paste must never interpret clipboard text as a TeX command.
  Check undo and redo against the exact source and selection.
- Right-click a Xe formula to copy its LaTeX or toggle display style.
  On one unambiguous matrix, choose custom delimiters and type the
  two sides with the same inline picker as the delimiter shortcut.
  Escape cancels. Preserve the cells, neighboring terms and undo history.
- Shift+Enter in prose and Enter in a simple table cell leave a writable
  blank line. Take its baseline from the verified native endpoints or the
  observation between consecutive breaks. End stays before the break.
  Test a click on an empty row, left/right navigation, Chinese insertion,
  Backspace, and undo. Do not infer blank rows from a nominal line height.
- On a calibrated writing page, inserting one letter on the first line
  must leave the pixels of unchanged lower lines stable through pending,
  resident and settled frames. Change another line before the first PDF
  returns and repeat the check on the unchanged lines between the edits.
  Preserve native spacing in the untouched
  suffix of an active line when its cells still match. The displayed input
  and IME still own their own hit testing. Check both the changed line and
  the untouched lines with `tests/folio-xe-spacing-browser.mjs` both with
  and without `--cjk`.
- In `tests/folio-xe-long-browser.mjs --typing`, edit inline math in a
  nested list, change nesting, edit display math and table cells, resize
  an image, and continue typing on the last page. Hold a response while
  typing 10,000 characters and paragraph breaks. Saving and reopening
  must preserve the exact text, object count, page count and sampled line.
- While a full Xe editing pair is still compiling, a new source revision
  can retire both jobs for that exact snapshot. A late cancellation must
  not interrupt the next pair, an export, or the resident XeTeX context.
  Only current complete results can restore paper targets or export.
- Exercise `tests/folio-xe-project-browser.mjs`, `tests/folio-chapter-packages.test.mjs`,
  `tests/folio-tables-browser.mjs`, `tests/folio-xe-browser.mjs`, `tests/folio-xe-prose-browser.mjs`, `tests/folio-xe-host-browser.mjs`
  and `tests/folio-xe-recovery-browser.mjs` alongside the Xe unit checks.

**Shared desktop checks**

- The paper must not paint protected TeX as source labels. Keep native ink
  while waiting for a safe replacement. When drawing commands cannot replay
  faithfully, use the PDF for the current source revision. Bind edits only
  when the registered capture, page geometry and source ranges agree. A
  clean export without that association is read-only. Source remains editable.
- A paragraph with one opaque inline command can retain both editable sides
  when both ends and the complete intervening glyphs have been verified on
  one placement. Ambiguous glyph boundaries do not enable editing.
- The desktop regression covers the shared controls, IME-safe command
  routing, source changes, table and formula actions, save and return.
  See `tests/folio-desktop-browser.mjs`, `tests/folio-native-structure.mjs`
  and `tests/folio-native-pdf-browser.mjs`. The isolated Chromium launcher
  must also render the registered PDF offline, including both TikZ subfigures
  in `tests/folio-native-browser.mjs`. It opens no network listener.

- Clicking trailing whitespace on a mapped line moves to its end. Space
  beside a table or picture must not redirect input. Preliminary paragraph
  breaks and wraps use the measured first-line indent. After TeX drops
  trailing space ink, explicit spaces retain estimated insertion stops.
- On paper and in Source, IME preedit must not publish source changes, compile
  or enter history. Committing replaces the original selection once. Cancellation
  restores it. The paper IME caret follows the UTF-16 composition position on
  the line baseline. A new Folio document enables CTeX. The Wave example
  enables it on its first Han paper edit in the same undo step. Imported files
  need explicit Enable CTeX. Mod+8 toggles marks without changing history.
- A backslash opens Lineae's visible completion input. It keeps the active
  formula mounted. Dragging a formula selects within it. Alt-click selects
  the complete object. Copying or cutting a whole formula and pasting at a
  caret in the same manuscript preserves its math form when the clipboard
  retains Folio's HTML marker. External plain text stays escaped. Delimiter
  input has one caret. Mod+J leaves one
  enclosing math group, staying in math at the root. Mod+Shift+J exits math.
  In prose Mod+J leaves formatting or a container and Mod+Shift+J leaves the
  outer container. Leaving a final table adds a writable paragraph.
- Document commands include \TeX, \LaTeX, \quad, \qquad, \hspace,
  \vspace, \raisebox, \makebox, \resizebox, \fbox, references and
  footnotes. Preserve surrounding source. Generated content may need Source.
- Right-click a cell to insert above, below, left or right, toggle a rule or
  delete a row, column or table. In simple l/c/r columns the same menu sets
  the column alignment. Hover handles select the table or add a row
  or column. Tab traverses cells. Enter in a simple cell uses a local
  \shortstack. Removing its last break unwraps it. Complex cells keep their
  source. A new empty table stays editable in Draft. After the first printed
  row supplies a baseline, the grid's native rules can verify the remaining
  blank row positions. Clicking a blank cell and then using Tab must edit the
  same cells before and after native layout settles. Formula, list, image
  and prose menus depend on the target.
- More → Header & Footer edits simple page styles with left, center and
  right fields. Complex hand-written styles stay in Source.

Regression checks include tests/folio-desktop-browser.mjs (also --native),
tests/folio-context-browser.mjs, tests/folio-commands-browser.mjs,
tests/folio-ime-browser.mjs (also --native), tests/folio-native-paragraph.mjs,
tests/folio-native-math-browser.mjs and tests/folio-native-furniture.mjs.
