# LaTeX package support audit

None of these 180 chooser entries has a verified complete public interface. This snapshot covers the chooser on the package extension branch based on `a491d18b`. A package can have a working specialized editor and still fall back to source for another valid spelling. The table records individual challenges. It is not a count of unsupported packages.

## Editable previews for 49 extension cases

Right-click a recognized object and choose **Edit Contents** for plain text, cells, tree nodes or captions. **Edit Command Arguments** edits a recognized command or environment opening. The two actions can coexist. **Edit source inline**, **Open in Source** and **Open in Split** remain available. In a project the edit belongs to the file that contains the object.

These are literal previews in the XeLaTeX and LuaLaTeX editor profiles. The [ordinary cases](../tests/fixtures/package-extension.mjs) and [combination cases](../tests/fixtures/package-challenges.mjs) specify the inputs. The last column identifies behavior that still needs TeX or the source editor.

| Packages | Editable result in the combination case | Limits |
| --- | --- | --- |
| `endnotes`, `tablefootnote`, `footnote`, `footnotehyper` | Body and notes with explicit marks or local sequence numbers | Global numbering, hyperlinks, note placement and deferred lists |
| `datetime`, `refcount`, `totcount`, `aliascnt`, `chngcntr` | English dates, a missing reference default and values from the document's counter model. Edit declarations or their fields to change a computed value. | External references, auxiliary files, custom formats and arbitrary counter arithmetic |
| `zref-savepos` | Literal text and the positive branch of a same-key horizontal position test, using the browser page origin | TeX coordinates and shipout need a second engine pass |
| `contour`, `menukeys`, `ruby`, `scalefnt`, `letterspace`, `hanging`, `tabto`, `trimclip`, `collectbox` | Outlines, menu separators, readings, local size and tracking, indentation, a tab stop, trimming and a plain box | Font metrics, line breaking, negative trims, arbitrary saved box contents |
| `afterpage`, `everypage`, `pagecolor`, `textpos`, `preview`, `typearea`, `scrextend` | Hook or block text at its source position, width and margin estimates. Text outside the preview stays editable. | Page order, repeated hooks, painting a page, absolute placement, cropping and recalculated page geometry |
| `dirtree`, `forest`, `bussproofs`, `pgf` | Directory levels, bracketed trees, axiom and inference text, a single positioned label | General diagram keys, paths, matrices, baselines and exact edge routing |
| `pgfkeys`, `keyval`, `tikz-3dplot` | Literal initialization and reassignment, a single direct key definition, an angle read immediately after assignment | Expansion, unrelated commands between operations and coordinate transforms |
| `pgfplotstable`, `import`, `moreverb` | Selected numeric columns, a plain included file or a numbered listing. Edit the path in the argument window and the contents in the attached file. | Project files only, up to 64 KiB for the text preview. Unsupported formats and missing files show source. |
| `subfig`, `subfigure`, `floatrow`, `topcapt`, `bicaption`, `hypcap`, `newfloat` | Long captions, table and figure order, a second caption or a named float | Float placement, anchors, lists of figures and captions containing macros |
| `supertabular`, `blkarray`, `tasks` | Simple headings, rectangular cells and task text. Use **Modules → Objects → Tasks** for the column count. | Repeated headers, page splits, spanning cells and nested lists |
| `xsim`, `thmbox`, `ocgx2` | Edit exercise and solution paragraphs in place, edit a theorem title and statement, or toggle a single layer for inspection | The exercise and solution stay at their source positions. The layer toggle is transient. Change the opening argument to save visibility. |

The 49 rows in the audit table below use **Preview**, **Preview + fields** or **Attachment** for these combination cases. A preview can show a computed value while its declaration owns the edit. **Attachment** requires the named input. These observations do not imply complete syntax coverage or application-native PDF parity.

`node tests/package-extension-browser.cjs --challenges` exercises these cases with both editor profiles. The chapter check uses repeated labels, an invalid edit, a valid edit, history, a disk save, an unchanged CSV and split-view source selection. The corresponding independent engine command is `node tests/package-extension-native.mjs --challenges`.

## Additional box, caption and text examples

The [paired examples](../tests/fixtures/package-views.mjs) cover 18 packages. Several also appear in the original challenge set. The counts overlap. Run `node tests/package-extension-browser.cjs --views` in a built checkout for ordinary and combined forms. Run `node tests/package-extension-native.mjs --views` for independent engine checks. The latter requires Poppler including `pdftoppm`, the installed packages and their dependencies. In particular `fr-fancy` uses `floatrow` and `fancybox`.

| Forms | Editable browser result | Boundaries |
| --- | --- | --- |
| `framed`, `fr-fancy`, `fancybox` | A plain frame, shadow, double or rounded border. **Edit Contents** addresses repeated boxes by position. | Plain contents only. A grouped run keeps its own spacing. |
| `makebox`, `eqparbox`, `pbox` | A measured reference, repeated tags with a shared width inside one run, or lines in a width-limited box | No document-wide equal-width calculation or nested alignment. |
| `graphics`, `adjustbox` | Rotation and a framed width or maximum width | Other origins and general key ordering remain in source. |
| `caption`, `subcaption` | A figure holding one caption box or subcaption box, with optional literal width and alignment | Natural width, font, baseline and line breaks follow TeX in the PDF. |
| `units`, `xfrac`, `relsize` | Literal units, slanted fractions, relative text sizes and a single scaled math atom | Size steps are estimates. Use inline source for the protected math wrapper. |
| `ifthen`, `bookmark` | Plain equality branches and a local target with matching destination. Both the target text and bookmark title remain editable. | The PDF owns outline entries. No general condition evaluation. |
| `todonotes`, `tcolorbox`, `dashrule` | An inline note or simple text box, and a dashed rule with a repeating pair of lengths | No margin-note placement, nested box styles or arbitrary leader patterns. |

The browser checks change one field in each combined example, compare the whole source, undo, redo, save and reopen. Independent tests inspect both single files and included chapters, including the printed caption number and the dash pattern at 144 dpi.

## Document previews for 18 previously opaque cases

The following cases now use the existing document source editor or object fields. Select **Edit source inline** in the context menu to change the complete invocation. The editor keeps the authored command, even when the visible result contains a generated label or a transformed expression. Preview dimensions are estimates. Check the compiled document for exact placement, fonts, counters and page breaks.

| Package | What the example shows | What remains outside this view |
| --- | --- | --- |
| mathtools | A delimiter declaration followed by its matching starred call | General generated commands and arbitrary delimiters |
| empheq | A framed equation and its number | Multirow alignment and arbitrary decorations |
| geometry | A literal left margin, then a return to the previous page layout | Other simultaneous changes and multiparagraph scopes |
| fontspec | A local Latin Modern font switch | Installed font discovery and feature selection |
| graphicx | A rotated text box and its transformed bounds | Exact TeX origin and depth |
| float | A fixed figure with a numbered caption | New float classes |
| subcaption | A subcaption box and main figure caption in the float planner | Multiple subcaption counters and label references |
| wrapfig | A left or right wrapping table and adjacent editable text | Exact line counts and overhang |
| svg | A local SVG or a prepared single-image PDF with a literal text overlay | Conversion and arbitrary Inkscape overlay programs |
| adjustbox | Conditional maximum width and explicit width | Stacked transforms |
| makecell | Aligned lines inside a cell | Row spanning and nested material |
| xltabular | A fixed width shared by literal X columns | Multipage row splitting and repeating heads |
| tikz | A drawn text node | General paths, scopes and styles |
| tikz-cd | Horizontal right arrows with math labels | Routing between rows |
| chemfig | Linear atoms and single, double or triple bonds | Angles, branches and rings |
| tcolorbox | Editable upper and lower paragraphs with a title and divider | Complex skins and hidden segments |
| mdframed | A titled literal frame | Split frames |
| pdfpages | One specified page of an attached PDF on its own sheet | Page ranges, imposition and rotation |

Run `node tests/package-extension-browser.cjs --challenges mathtools empheq geometry fontspec graphicx float subcaption wrapfig svg adjustbox makecell xltabular tikz tikz-cd chemfig tcolorbox mdframed pdfpages`. The test checks edits to the object and its surrounding text, undo, redo, download and reopen in both profiles. For the two resource cases it checks the source fallback before attaching files, then checks the canvas pixels. The two-page fixture has a different color on each page. Changing the selected page and undoing must restore the original color.

## Follow-up on 32 probes

The Browser DOM column includes the 49 extension cases above. It also incorporates the focused rerun for the packages below. The prepared resource checks below update three further rows. All other rows retain the original observations. One passing spelling does not imply full package support.

| Scope | What the editor verifies | What remains in TeX |
| --- | --- | --- |
| tasks | Modules → Objects → Tasks edits options and a positive column count. | Task bodies and column layout. |
| subfig, subfigure, subcaption, bicaption, topcapt | Modules → Objects → Captions edits existing arguments of direct calls in a figure or table. | Nested groups, placement, numbering and list entries. |
| physics | Both profiles show a MathLive fraction and preserve a literal ordered derivative when appending a term. | Changing the order or operands inside the protected call, mixed partials, custom differentials. |
| siunitx, mhchem | Literal ranges with a simple phrase and simple reaction labels retain the authored call. | Configured number formats, complex chemistry and exact spacing. |
| csquotes, listings, fancyvrb | One nested default quotation and simple delimited code display inline. | Locale changes, code escapes and highlighting. |
| fmtcount, textcase, mfirstuc, xstring, alphalph, numprint, xfp | Bounded English word, string, number and arithmetic examples show inline results. | Macro expansion, locale overrides, assignment targets and general expression evaluation. |
| babel, polyglossia, translator, translations | Explicit English text or a unique explicit English dictionary entry in the preamble. | Hyphenation, automatic language choice, external dictionaries and later overrides. |
| xifthen, etoolbox, ifdraft, xparse | Literal parity, emptiness, equality, explicit modes and a simple boolean prefix on a starred command. | Dynamic tests, conflicting modes and arbitrary conditional bodies. |
| fp, calculator, pgfmath, datetime2, multido | Small integer sums, exact square roots, truncated small ratios and saved years require an adjacent matching read. Integer loops show a bounded sequence. | State propagation, general programs and deferred reads. |

The focused browser check compares displayed labels for 25 cases. It also edits six object fields and a formula, then checks undo, redo, Source, save and reopen. The independent PDF check inspects both task columns, both derivative exponents, the chemical arrow and subscripts, and distinguishes short captions from printed titles. The earlier run showed source blocks for the exercise and float containers. See the preview results above for the later subcaption change.

## Prepared resources

The original loading probes for svg, pdfpages and xr now exercise files selected by the Lineae attachment snapshot. The independent engine builds an input in a separate directory. The runner verifies the exact paths and bytes staged by Lineae, then checks the final PDF for both the vector and overlay text, only the requested page, or the external label numbered 17. The browser test also checks the downloaded ZIP, including the PDF attachment.

For minted, Chromium additionally opens `\mintinline{python}{return 42}` in both profiles. It remains a source block. To run the extra independent cache check, set `LINEAE_TEST_MINTED_CACHE` to a trusted local minted v3 cache for that exact call with the default style. Run `node tests/package-extension-native.mjs --challenges minted`. The runner only reads default style and highlight files from that directory. It verifies both reads in the TeX recorder and checks the printed code. Without this variable the native minted row tests loading only.

The focused rerun passed 20 independent engine runs including the extra frozen case, and 10 browser opens with adjacent edits. The cache was prepared offline with the installed Pygments 2.19.2. No generated style or highlight files are distributed here. These checks do not establish color fidelity, live highlighting, SVG conversion or application-native PDF export.

## Original findings before the focused fixes

- **93 examples in each profile showed a source block.** Examples include a siunitx range with a custom phrase, a nested quotation, a subcaption box, an inline listing and a double-caption subfloat. The separate test of typing in the preceding paragraph succeeded. It says nothing about typing inside the command.
- **The two profiles can choose different owners.** The physics second derivative below produced a raw inline element in the XeLaTeX profile and a MathLive field in the LuaLaTeX profile. Neither observation proves that the order or derivative notation matches TeX.
- **A signature can omit valid syntax.** The tasks field originally covered square brackets and omitted the column count in `(2)`. A call nested in a float, table or formula may never become a separate argument target. The command list labels fields separately from visual editing.
- **An extra field can change meaning.** With the installed xstring, both engines rejected `\StrLeft*{Blue}{2}`, `\StrRight*{Blue}{2}` and the two starred gobble variants. They printed `1Blue` for `\StrLen*{Blue}`. The star is the first token of the argument. The five signatures no longer offer a star or predict the unstarred result.
- **Opening the main file can hide missing dependencies.** The datatool v3 reader and raw CSV reader worked beside their source data but were missing from dependency discovery. Literal paths in `\DTLread` and `\DTLloadrawdb` now reach the native attachment snapshot and downloaded ZIP. Computed paths and generated data are outside this check.
- **An engine result can be misleading.** An unresolved citation can print a question mark. Page text cannot establish a working hyperlink, a diagram edge, a font scale, a hidden PDF layer or an index. The original SVG, minted, xr and pdfpages examples tested only loading. They do not establish conversion, cached highlighting, auxiliary resolution or page inclusion.

## Further checks from the common specimens

The [paired examples](../tests/fixtures/package-views.mjs) include six additional providers.

| Provider | Exercise | Boundary |
| --- | --- | --- |
| `physics` | Edit a norm beside a two-state inner product, with or without a derivative. Compare the printed page against explicit TeX delimiters. | Automatic sizing and unambiguous provider only. The separate `braket` package uses different arguments. |
| `babel` | Edit a hyphenated phrase after an explicit English language switch. | No claim for hyphenation or a multilingual switch. |
| `polyglossia` | Change a phrase in `\textenglish` after `\setmainlanguage{english}`. | English only. An inactive or conflicting setup does not establish the language. |
| `csquotes` | Edit the outer call with a nested quotation and trailing punctuation. | Default American marks with English Babel or no language package. |
| `eurosym` | Change an amount with the official sign on the right. Preserve the separate euro sign. | Simple decimal text and unambiguous left/right options. |
| `pifont` | Change a tick to a heavy tick without changing the adjacent cross. | Unicode approximations for four codes. The reference PDF embeds Dingbats. |

Run `node tests/package-support-browser.cjs --all-packages --inspect-views` to collect a JSON observation prefixed with `VIEW` at each adjacent-paragraph edit. The common specimens and the two missing-provider controls are separate from the historical challenge set below. A visible control word can be intentional, especially in a code listing. No visible control words or MathLive errors does not establish visual fidelity or prove that a particular argument is editable.

## How to reproduce

The [fixtures](../tests/fixtures/package-challenges.mjs) give exact options, prerequisite loads and setup. The [document builder](../tests/fixtures/package-extension.mjs) supplies the surrounding paragraphs and attachment bytes. Run from the repository root. Append package names after `--challenges` for a subset.

```sh
npm run build
node tests/package-extension-browser.cjs --challenges
node tests/package-extension-native.mjs --challenges
node tests/package-extension-browser.cjs --views
node tests/package-extension-native.mjs --views
node tests/package-support-browser.cjs
```

**Editing and rendering.** Chromium opened 180 single files in each profile. All 360 preceding-paragraph edits passed undo, redo, Source comparison, byte-for-byte save, reopen and another Source comparison. The DOM column records an observation after opening. “Raw + fields” indicates an object dialog in addition to visible TeX. “Raw” means a block with visible TeX, “Inline” means a raw inline node that may have a label, “Math” means a MathLive field. “Other” means none of these markers appeared. It includes plain text, headings, specialized objects and load-only cases. A marker covers the document, not necessarily the entire example. No pixel or rtex PDF parity is implied.

**Independent compilation.** MiKTeX 26.2 ran each example as a single file and an included chapter on both XeLaTeX and LuaLaTeX with shell escape and automatic installation disabled. Of 720 runs, 710 passed marker checks, two LuaLaTeX runs correctly rejected xeCJK and eight failed before PDF generation. Both engines lacked `ltablex.sty` for xltabular and `simplekv.tex` for chemfig. These remain failures in the runner. PDF markers are expected fragments with whitespace removed. Some are surrounding words or fallback output. Font cases also check embedded family names. The separate [ordinary examples](PACKAGE_EXTENSION.md) exercise selected layout coordinates. Application-native rtex PDF export was not tested here.

## Challenges by package

| Package | Body probe | Browser DOM | Expected PDF fragment | Remaining limitation or check |
| --- | --- | --- | --- | --- |
| `adjustbox` | `\adjustbox{max width=1cm}{WideWord}` | Raw | `WideWord` | A maximum constraint is conditional on natural width. |
| `afterpage` | `\afterpage{Deferred}\newpage Now` | Preview + fields | `Deferred` | Page order and the insertion point need checking across a forced break. |
| `algorithm` | `\begin{algorithm}\caption{Method}Body\end{algorithm}` | Other | `Method` | A float caption does not imply a pseudocode grammar. |
| `algorithm2e` | `\begin{algorithm}\KwData{Input}\caption{Procedure}\end{algorithm}` | Other | `Input` | Keywords and line numbering depend on the algorithm dialect. |
| `algorithmicx` | `\begin{algorithmic}[1]\State Step\end{algorithmic}` | Raw | `Step` | The available commands depend on the active layout. |
| `algpseudocode` | `\begin{algorithmic}\If{Ready}\State Run\EndIf\end{algorithmic}` | Raw | `Run` | Branch nesting and indentation depend on the active dialect. |
| `aliascnt` | `\newaliascnt{twin}{section}\stepcounter{twin}\arabic{section}` | Preview | `1` | A shared counter is mutable through either alias. |
| `alphalph` | `\AlphAlph{\numexpr26+2\relax}` | Inline | `AB` | A numeric expression is outside the decimal literal preview. |
| `amsfonts` | `$\mathbb{R}$ Space` | Math | `Space` | Check the embedded alphabet and glyph, not just neighboring text. |
| `amsmath` | `$\substack{a\\b}$` | Math | `b` | Stacked limits need alignment and line-break checks inside math. |
| `amssymb` | `$a\varnothing b$` | Math | `b` | Neighboring letters do not verify the empty-set glyph. |
| `amsthm` | `\begin{proof}[Sketch]Argument\end{proof}` | Other | `Sketch` | The optional heading and end mark have separate owners. |
| `amsxtra` | `$\myaccent$ Accent` | Math | `Accent` | A generated math symbol needs a glyph check. The text marker only checks survival. |
| `appendix` | `\begin{appendices}\section{Extra}\end{appendices}` | Other | `Extra` | Numbering depends on class and enclosing appendix scope. |
| `array` | `\begin{tabular}{>{\bfseries}l}Heavy\end{tabular}` | Other | `Heavy` | A column modifier changes cell styling without adding content. |
| `babel` | `\foreignlanguage{english}{English}` | Inline | `English` | A language scope changes hyphenation independently of visible text. |
| `beramono` | `\texttt{Scaled}` | Other | `Scaled` | Verify the resulting fixed pitch at the selected scale. |
| `biblatex` | `\autocite[See][4]{absent}` | Other | `absent` | A missing-key fallback is not a resolved citation. No Biber run is implied. |
| `bicaption` | `\begin{figure}[h]Plot\bicaption[One]{First}[Two]{Second}\end{figure}` | Preview + fields | `Second` | Both titles have independent optional short forms. |
| `bigstrut` | `\begin{tabular}{c}Cell\bigstrut[b]\end{tabular}` | Other | `Cell` | A bottom strut changes depth without printing text. |
| `blkarray` | `\begin{blockarray}{cc}\begin{block}{(cc)}A&B\\\end{block}\end{blockarray}` | Preview + fields | `A` | Delimiter shape and nested blocks are separate from column letters. |
| `bm` | `$\bm{x}$ Vector` | Math | `Vector` | Weight cannot be inferred from text extraction. |
| `bookmark` | `\bookmark[page=1]{Outline}Body` | Inline | `Body` | The outline is in PDF metadata, outside the page text. |
| `booktabs` | `\begin{tabular}{cc}A&B\\\cmidrule(lr){1-2}C&D\end{tabular}` | Other | `CD` | Trimmed partial rules need endpoint checks. |
| `bussproofs` | `\begin{prooftree}\AxiomC{A}\AxiomC{B}\BinaryInfC{Together}\end{prooftree}` | Preview + fields | `Together` | Two premises must share an inference bar. |
| `calculator` | `\SQUAREROOT{81}{\result}\result` | Inline | `9` | Square root has a different number of inputs from binary arithmetic. |
| `caption` | `\begin{figure}\caption*{Unnumbered}\end{figure}` | Other | `Unnumbered` | A starred caption must not step the counter. |
| `changepage` | `\begin{adjustwidth*}{1cm}{2cm}Mirror\end{adjustwidth*}` | Other | `Mirror` | The starred form changes behavior on even pages. |
| `chemfig` | `\chemfig{H-O-H}` | Raw | `O` (Missing dependency) | Bond angles and lengths are not tested by atom text. |
| `chngcntr` | `\counterwithin*{figure}{section}\stepcounter{figure}\section{Title}\thefigure` | Preview | `0` | The star preserves formatting while changing the reset relation. |
| `circuitikz` | `\begin{circuitikz}\draw (0,0) to[R,l=Load] (2,0);\end{circuitikz}` | Other | `Load` | A resistor symbol is distinct from its label. |
| `cite` | `\cite{missing}` | Other | `?` | An unresolved citation does not test sorting or compression. |
| `cleveref` | `\section{Heading}\label{key}\Cref{key}` | Other | `Section` | The reference prefix depends on the label type and another pass. |
| `collectbox` | `\collectbox{\fbox{\BOXCONTENT}}{Framed}` | Preview + fields | `Framed` | A box token in the callback refers to material collected later. |
| `colortbl` | `\begin{tabular}{c}\cellcolor{red}Tint\end{tabular}` | Other | `Tint` | A colored background is invisible to text extraction. |
| `contour` | `\contour[8]{red}{Outline}` | Preview + fields | `Outline` | Copy count, stroke and color cannot be inferred from extracted text. |
| `csquotes` | `\enquote{Outer \enquote{Inner}}` | Inline | `“Outer‘Inner’”` | Nested quotation levels need locale-specific marks. |
| `ctex` | `\section{Heading}` | Other | `Heading` | A Latin heading does not validate CJK punctuation or line breaking. |
| `datatool` | `\DTLread[name=scores,format=csv]{data.csv}\DTLrowcount{scores}\DTLloadrawdb{raw}{data.csv}Rows\DTLrowcount{raw}` | Inline | `2Rows2` | The version 3 reader takes its database name from options. Check project files separately. |
| `datetime` | `\shortdate\formatdate{15}{4}{2020}` | Preview + fields | `2020` | A style switch changes later calls without changing their arguments. |
| `datetime2` | `\DTMsavedate{birthday}{2020-04-15}\DTMfetchyear{birthday}` | Inline | `2020` | A saved date introduces state shared with later accessors. |
| `dirtree` | `\dirtree{.1 Root. .2 Parent. .3 Leaf. }` | Preview + fields | `Leaf` | Dot levels and indentation encode tree structure. |
| `empheq` | `\begin{empheq}[box=\fbox]{equation}x=42\end{empheq}` | Raw | `42` | An equation and the frame surrounding it have separate semantics. |
| `endnotes` | `Word\endnote[7]{Later}\theendnotes` | Preview + fields | `Later` | Printing and resetting the note list is separate from editing a mark. |
| `enumitem` | `\begin{enumerate}[start=5,label=(\arabic*)]\item Step\end{enumerate}` | Other | `(5)Step` | The start value modifies the visible label. |
| `eso-pic` | `\AddToShipoutPictureFG*{\AtPageLowerLeft{\raisebox{2cm}{Corner}}}Body` | Inline | `Corner` | The star limits the overlay to one page. |
| `etoolbox` | `\ifboolexpr{test {\ifstrequal{a}{a}}}{True}{False}` | Inline | `True` | Boolean expressions can combine multiple tests. |
| `eulervm` | `$123+x$ Euler` | Math | `Euler` | A variable can use Euler while digits still use another family. |
| `euscript` | `$\mathcal{AB}$ Script` | Math | `Script` | An alphabet option redirects a different command. The text marker only checks survival. |
| `everypage` | `\AddThispageHook{Once}Body\newpage Next` | Preview + fields | `Once` | A current-page hook must not leak onto the next page. |
| `exsheets` | `\begin{question}[name=Quiz][5]Task\end{question}` | Other | `Quiz` | The points slot and question properties have different grammars. |
| `fancyhdr` | `Body` | Other | `Runner` | A page style defined separately may set different odd and even heads. |
| `fancyvrb` | `\Verb!a+b!` | Inline | `a+b` | Verbatim delimiters can contain tokens that normal TeX parsing would execute. |
| `float` | `\begin{figure}[H]Object\caption{Here}\end{figure}` | Raw | `Here` | A nonfloating object must stay between its neighbors. |
| `floatrow` | `\begin{table}[h]\ttabbox{\caption{Top}}{Data}\end{table}` | Preview + fields | `Top` | Caption position depends on box type and argument order. |
| `fmtcount` | `\ordinalstringnum{21}` | Inline | `twenty-first` | Ordinal words and locale rules extend beyond ordinal digits. |
| `fontenc` | `Caf\'e` | Raw | `Caf` | Encoding can change the font or extraction of the accented character. |
| `fontspec` | `\newfontfamily\demo{Latin Modern Sans}{\demo Sans}` | Raw | `Sans` | A named family creates a new switch with local scope. |
| `footmisc` | `Text\footnote{One}\footnote{Two}` | Other | `Two` | Multiple adjacent marks have special separators. |
| `footnote` | `\begin{savenotes}Text\footnote{First}\footnote{Second}\end{savenotes}` | Preview + fields | `Second` | Multiple saved marks need matching deferred notes. |
| `footnotebackref` | `Text\footnote{Linked}` | Other | `Linked` | A printed footnote does not prove its PDF backlink target. |
| `footnotehyper` | `\begin{savenotes}Text\footnote{Linked}\end{savenotes}` | Preview + fields | `Linked` | Deferred hyperlinked notes require destination checks. |
| `forest` | `\begin{forest}for tree={draw}[Parent[Left][Right]]\end{forest}` | Preview + fields | `Right` | The bracket grammar and edges are outside the forestset argument. |
| `fp` | `\FPadd{\result}{2}{5}\FPprint{\result}` | Inline | `7.000000000000000000` | An assignment is consumed by a later command. |
| `geometry` | `\newgeometry{left=5cm}Shift\restoregeometry Normal` | Raw | `Shift` | Mid-document geometry changes can force new pages. |
| `glossaries` | `\gls{term}` | Other | `Term` | A first use can differ from later uses and from a generated glossary. |
| `graphicx` | `\rotatebox[origin=c]{90}{Turn}` | Raw | `Turn` | A rotated box needs a transformed baseline and hit area. |
| `hanging` | `\begin{hangparas}{2em}{1}Wrapped\end{hangparas}` | Preview + fields | `Wrapped` | Environment scope differs from the single paragraph declaration. |
| `helvet` | `\textsf{Narrow}` | Other | `Narrow` | A family match cannot verify the requested scale. |
| `hhline` | `\begin{tabular}{cc}A&B\\\hhline{=-}C&D\end{tabular}` | Other | `CD` | Mixed single and double rules need a visual check. |
| `hypcap` | `\begin{figure}[h]\capstart Image\caption{Target}\end{figure}` | Preview + fields | `Target` | Caption text does not prove the anchor is at the float start. |
| `hyperref` | `\href{https://example.org/a}{Link}` | Other | `Link` | The PDF link target is separate from its visible text. |
| `ifdraft` | `\ifoptionfinal{Explicit}{Implicit}` | Inline | `Implicit` | An explicit final option differs from implicit non-draft mode. |
| `imakeidx` | `Word\index[terms]{Entry}` | Other | `Word` | A named destination requires a separate index file and processor. |
| `import` | `\import{part/}{section.tex}` | Attachment | `Included` | An explicit suffix must survive import and export. Nested relative graphics need their own check. |
| `inconsolata` | `\texttt{Mono}` | Other | `Mono` | Typewriter font selection and scaling are separate. |
| `isodate` | `\printdate{2020-04-15}` | Other | `2020` | The same input uses a different output convention with English date order. |
| `keyval` | `\setkeys{demo}{word={Left,Right}}\result` | Preview + fields | `Left,Right` | A comma inside braces is data. A key definition can execute arbitrary code. |
| `letterspace` | `\textls[180]{Wide}` | Preview + fields | `Wide` | Tracking changes distances between glyphs. |
| `lineno` | `\linenumbers[51]First\par\nolinenumbers Second` | Other | `51` | Stopping numbering and resuming it must retain the right paragraph scope. |
| `listings` | `\lstinline!a+b!` | Inline | `a+b` | An arbitrary delimiter replaces the usual argument braces. |
| `longtable` | `\begin{longtable}{l}Head\\\endhead Row\\\end{longtable}` | Other | `Head` | A single page does not exercise repeated heads. |
| `makecell` | `\makecell[tl]{First\\Second}` | Raw | `Second` | Cell-local breaks are distinct from row breaks. |
| `makeidx` | `Word\index{Main!Sub@Shown}` | Other | `Word` | A sort key and display value need an index processor. No index is generated here. |
| `marginnote` | `Mark\marginnote[Odd]{Even}[4pt]` | Other | `Even` | Side selection and the final vertical offset need a layout check. |
| `mathpazo` | `Palatino $\Gamma$` | Math | `Palatino` | The ordinary and slanted uppercase Greek shapes need comparison. |
| `mathrsfs` | `$\mathscr{F}$ Script` | Math | `Script` | A calligraphic fallback can have different glyphs. |
| `mathtools` | `\DeclarePairedDelimiter{\abs}{\lvert}{\rvert}$\abs*{x}$` | Raw | `x` | A generated starred delimiter depends on the declaration. |
| `mdframed` | `\begin{mdframed}[frametitle=Box]Inner\end{mdframed}` | Raw | `Box` | A titled frame can split across pages. |
| `mdwlist` | `\begin{enumerate*}\item First\end{enumerate*}` | Other | `First` | A starred compact list does not use the suspend and resume fields. |
| `menukeys` | `\menu[>]{File>Open}` | Preview + fields | `Open` | A custom separator affects the number of menu elements. |
| `mfirstuc` | `\capitalisewords{blue moon}` | Inline | `BlueMoon` | Capitalizing words depends on exclusions and token boundaries. |
| `mhchem` | `\ce{2H2 + O2 -> 2H2O}` | Inline | `H` | Coefficients, subscripts and reaction arrows need separate checks. |
| `microtype` | `\microtypesetup{protrusion=false}Sample` | Inline | `Sample` | Protrusion differs by engine and line break. |
| `minted` | `Prepared` | Other | `Prepared` | See the separate frozen input check. Syntax coloring remains unverified. |
| `moreverb` | `\listinginput[1]{8}{code.txt}` | Attachment | `Literal` | The starting number differs from the numbering interval. |
| `multicol` | `\begin{multicols}{2}Left\columnbreak Right\end{multicols}` | Inline | `Right` | Check forced column breaks and reading order. |
| `multido` | `\multido{\i=2+3}{3}{\i\space}` | Inline | `258` | Loop variable expansion and repeated output differ from a static label. |
| `multirow` | `\begin{tabular}{ll}\multirow{2}{*}{Span}&Top\\&Bottom\end{tabular}` | Other | `Span` | A vertical span occupies rows with empty placeholders. |
| `natbib` | `\citet[see][p.~4]{absent}` | Other | `?` | A question mark documents an unresolved citation only. |
| `newfloat` | `\begin{scheme}[h]Diagram\caption{Result}\end{scheme}` | Preview + fields | `Chart` | A declaration creates a new environment with its own caption name. |
| `newpxmath` | `$\int x\,dx$ Integral` | Math | `Integral` | The integral and variables may use different fonts. |
| `newpxtext` | `Palatino 246` | Other | `Palatino` | Numeral shape requires a glyph comparison. |
| `newtxmath` | `$\int x\,dx$ Integral` | Math | `Integral` | A math font match does not check integral slant. |
| `newtxtext` | `Times 246` | Other | `Times` | Old-style and lining figures can share text extraction. |
| `nomencl` | `Word\nomenclature{X}{Unknown}` | Inline | `Word` | A body marker cannot establish nomenclature generation. |
| `ntheorem` | `\begin{claim}[Extra]Statement\end{claim}` | Other | `Extra` | The optional note and theorem style affect the heading. |
| `numprint` | `\numprint[kg]{1234}` | Inline | `1234kg` | Unit spacing and digit grouping are separate from the literal value. |
| `ocgx2` | `\begin{ocg}{Hidden}{layer}{0}Secret\end{ocg}\switchocg{layer}{Toggle}` | Preview + fields | `Toggle` | An initially hidden layer can still be present in extracted PDF text. |
| `pagecolor` | `\newpagecolor{white}\restorepagecolor Restored` | Preview + fields | `Restored` | Restoring the prior color depends on page state. |
| `paralist` | `\begin{inparaenum}[(a)]\item One\item Two\end{inparaenum}` | Other | `(b)Two` | An inline list must retain its numbering and paragraph flow. |
| `parskip` | `First\par Second` | Other | `Second` | Vertical glue needs coordinate checks. |
| `pdfpages` | `\includepdf[pages=2]{pages.pdf}` | Raw | `SelectedPage` | Only page two should appear. Rotation and page composition remain unverified. |
| `pgf` | `\begin{pgfpicture}\pgftext[at={\pgfpoint{1cm}{2cm}}]{Placed}\end{pgfpicture}` | Preview + fields | `Placed` | Node coordinates require a picture context. |
| `pgfkeys` | `\pgfkeys{/key/.initial=Old,/key=New}\pgfkeysvalueof{/key}` | Preview + fields | `New` | Repeated keys override earlier values in order. |
| `pgfmath` | `\pgfmathtruncatemacro{\result}{11/2}\result` | Inline | `5` | Truncation and assignment are independent of expression entry. |
| `pgfplots` | `\begin{tikzpicture}\begin{axis}[title=Plot]\addplot coordinates {(0,0)(1,1)};\end{axis}\end{tikzpicture}` | Other | `Plot` | Axis transforms and plotted coordinates need geometry checks. |
| `pgfplotstable` | `\pgfplotstabletypeset[col sep=comma,columns={Y}]{data.csv}` | Attachment | `43` | Selecting a column changes which values should be visible. |
| `physics` | `$\dv[2]{f}{x}$ Order` | Math | `Order` | Check derivative order and fraction structure inside math. |
| `polyglossia` | `\textenglish{Scoped}` | Inline | `Scoped` | Language commands are created by the chosen language. |
| `preview` | `\begin{preview}Inside\end{preview}Outside` | Preview + fields | `Inside` | Excluding the outside text does not verify crop dimensions. |
| `refcount` | `\setrefcountdefault{37}\getpagerefnumber{absent}` | Preview + fields | `37` | The fallback is state, not the reference key. |
| `ruby` | `\ruby{Base}{Reading}` | Preview + fields | `Reading` | The reading must be above the base. Extraction alone does not establish it. |
| `scalefnt` | `{\scalefont{1.4}Large}Small` | Preview + fields | `Large` | A local scale must end at the closing brace. |
| `scrextend` | `\begin{addmargin}[1em]{3em}Unequal\end{addmargin}` | Preview + fields | `Unequal` | The left and right margins differ. |
| `scrlayer-scrpage` | `Body` | Other | `Outer` | Even and odd running heads are distinct from a rule preset. |
| `setspace` | `\begin{spacing}{1.6}First\\Second\end{spacing}` | Other | `Second` | Line spacing must be scoped to the environment. |
| `showkeys` | `\section{Title}\label{visible}` | Other | `visible` | The label position and color depend on key display settings. |
| `siunitx` | `\qtyrange[range-phrase={ to }]{2}{4}{\metre}` | Inline | `2mto4m` | A range with local settings is not a single quantity. |
| `slashed` | `$\slashed{p}$ Momentum` | Math | `Momentum` | Stroke placement depends on the actual base glyph. |
| `stackrel` | `$a\stackrel[8]{7}{=}b$` | Math | `8` | The lower annotation is inside a math owner. Glyph presence does not verify stacking. |
| `subcaption` | `\begin{figure}\subcaptionbox{Small}{Object}\caption{Large}\end{figure}` | Raw + fields | `Small` | A command-based subcaption is distinct from a subfigure environment. |
| `subfig` | `\begin{figure}[h]\subfloat[Short][Long]{Wide object}\caption{Plate}\end{figure}` | Preview + fields | `Long` | A list entry and visible subcaption share one call inside a figure. |
| `subfigure` | `\begin{table}[h]\subtable[Short][Long]{Wide object}\caption{Plate}\end{table}` | Preview + fields | `Long` | The second caption belongs to a subtable inside the outer table. |
| `supertabular` | `\tablehead{Header\\}\begin{supertabular}{l}Row\\\end{supertabular}` | Preview + fields | `Header` | A repeated header is configured outside the table. |
| `svg` | `\includesvg[inkscape=false]{figure}` | Raw | `VectorProof` | Check prepared PDF and overlay together. No conversion is requested. |
| `tablefootnote` | `\begin{table}[h]Cell\tablefootnote[6]{Below}\end{table}` | Preview + fields | `Below` | An enclosing float can own the call. Check the footnote mark and destination. |
| `tabto` | `\TabPositions{2cm,4cm}Left\tab Right` | Preview + fields | `Right` | The next tab depends on the active stop list. |
| `tabularray` | `\begin{tblr}{colspec={XX}}\SetCell[c=2]{c}Span&\end{tblr}` | Other | `Span` | Cell span metadata and the following empty cell must stay consistent. |
| `tabularx` | `\begin{tabularx}{6cm}{XX}Left&Right\end{tabularx}` | Other | `Right` | Flexible widths require measuring both columns. |
| `tasks` | `\begin{tasks}[label=Item](2)\task One\task Two\end{tasks}` | Preview + fields | `Two` | Check body labels and multi-column layout separately from the opening fields. |
| `tcolorbox` | `\begin{tcolorbox}[title=Box]Upper\tcblower Lower\end{tcolorbox}` | Raw | `Lower` | The lower part has an independent style and visibility. |
| `textcase` | `\MakeTextUppercase{ab\NoCaseChange{cd}}` | Inline | `ABcd` | Nested exemptions cannot be handled by uppercasing the entire token list. |
| `textpos` | `\begin{textblock*}{4cm}(1cm,2cm)Absolute\end{textblock*}` | Preview + fields | `Absolute` | Physical coordinates differ from the unstarred grid. |
| `tgheros` | `\textsf{Scaled}` | Other | `Scaled` | Check sans-serif scaling inside a scoped switch. |
| `tgpagella` | `Scaled` | Other | `Scaled` | Verify the glyph size in addition to the family name. |
| `thm-restate` | `\begin{restatable}{claim}{myclaim}Initial\end{restatable}\myclaim*` | Other | `Initial` | A generated starred command can repeat the theorem. Check numbering as well as the repetition. |
| `thmbox` | `\begin{thmbox}[S]{Small}Body\end{thmbox}` | Preview + fields | `Small` | Border style is independent of the title. |
| `thmtools` | `\begin{claim}[Note]Statement\end{claim}` | Other | `Note` | The environment comes from a declaration with keys. |
| `threeparttable` | `\begin{threeparttable}\begin{tabular}{l}Cell\tnote{a}\end{tabular}\begin{tablenotes}\item[a] Note\end{tablenotes}\end{threeparttable}` | Other | `Note` | The marker and note body refer to one another across environments. |
| `tikz` | `\tikz \node[draw]{Inline};` | Raw | `Inline` | A semicolon closes the picture. A braced argument scanner cannot delimit it. |
| `tikz-3dplot` | `\tdplotsetmaincoords{40}{120}\tdplotmainphi` | Preview + fields | `120` | Reading the azimuth does not test the projection matrix. |
| `tikz-cd` | `\begin{tikzcd}A\arrow[r,"f"]&B\end{tikzcd}` | Raw | `B` | A quoted arrow label and arrow direction are independent. |
| `titleps` | `\pagestyle{mine}Body` | Other | `Footer` | A footer definition is nested in a page style. |
| `titlesec` | `\section{Heading}` | Other | `Custom` | The display shape and numbered label depend on the preamble format. |
| `titletoc` | `\tableofcontents\section{Chapter}` | Other | `Unit` | The numbered entry depends on the contents file from the prior pass. |
| `titling` | `\maketitle` | Other | `Prefix` | A title hook changes output without changing the title string. |
| `tocloft` | `\tableofcontents\section{Title}` | Other | `Prefix` | The prefix is produced when reading the contents file. |
| `topcapt` | `\begin{table}[h]\topcaption[Short]{Long}Cell\end{table}` | Preview + fields | `Long` | The short caption belongs in the list of tables. |
| `totcount` | `\newtotcounter{score}\setcounter{score}{17}\total{score}` | Preview | `17` | A total can depend on a previous run and a counter created in the body. |
| `translations` | `\GetTranslationFor{English}{Welcome}` | Inline | `Hello` | Language-specific lookup depends on earlier definitions. |
| `translator` | `\translate[to=English]{Welcome}` | Inline | `Hello` | The language override can change which dictionary wins. |
| `trimclip` | `\clipbox{1pt 0pt 1pt 0pt}{Clip}` | Preview + fields | `Clip` | Clipping changes the painted region even when text extraction is unchanged. |
| `typearea` | `\recalctypearea Reflow` | Preview + fields | `Reflow` | Recalculating the type area changes geometry after the load. |
| `ulem` | `\uwave{Wave}` | Other | `Wave` | The glyphs alone cannot prove a wavy underline. |
| `unicode-math` | `$\symbf{A}$ Bold` | Math | `Bold` | A font range override can change the chosen alphabet. |
| `varwidth` | `\begin{varwidth}[t]{3cm}Top\\Bottom\end{varwidth}` | Other | `Bottom` | The vertical anchor affects the surrounding baseline. |
| `wrapfig` | `\begin{wraptable}[3]{r}{3cm}Cell\caption{Wrapped}\end{wraptable}Text` | Raw | `Wrapped` | A wrapping table has a different counter and owner from a figure. |
| `xcolor` | `\textcolor{red!50!blue}{Mix}` | Other | `Mix` | Color mixing and actual painted color need separate checks. |
| `xeCJK` | `Latin` | Other | `Latin` (Xe only) | Engine-specific loading and Chinese glyph coverage require separate checks. |
| `xfp` | `\fpeval{round(10/3,2)}` | Inline | `3.33` | Functions and rounding require expression semantics. |
| `xifthen` | `\ifthenelse{\isodd{3}}{Odd}{Even}` | Inline | `Odd` | Choosing a branch can suppress arbitrary TeX. |
| `xltabular` | `\begin{xltabular}{5cm}{X}Cell\\\end{xltabular}` | Raw | `Cell` (Missing dependency) | Flexible width and multipage splitting interact. |
| `xparse` | `\demo*{Input}` | Inline | `StarInput` | A boolean star changes the expansion of a declared command. |
| `xr` | `External \ref{other-target}` | Other | `External17` | Literal prefix and auxiliary file. External hyperlink destinations remain unverified. |
| `xsim` | `\begin{exercise}Task\end{exercise}\begin{solution}Answer\end{solution}\printsolutions` | Preview | `Answer` | Deferred solutions are paired to exercises. |
| `xstring` | `\StrSubstitute[2]{banana}{a}{X}` | Inline | `bXnXna` | A leading replacement count is distinct from a trailing result assignment. |
| `xurl` | `\url{https://example.org/longpath}` | Other | `longpath` | Line break opportunities are invisible in a short URL. |
| `zref-savepos` | `\zsavepos{point}X\ifnum\zposx{point}>0 Found\fi` | Preview + fields | `Found` | Position registers need shipout and a second run. |
| `zref-user` | `\section{Heading}\zlabel{key}Page\zref[page]{key}` | Other | `Page1` | The page property is independent of the section number. |
