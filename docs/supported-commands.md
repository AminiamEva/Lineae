# LaTeX commands supported by Lineae

Type a backslash in Document view to find editing commands, or inside an equation to find mathematical templates. In Source view, completion inserts LaTeX code ready to fill in. The same command name may perform different actions depending on where it is entered.

## Package coverage

The [package audit](PACKAGE_CHALLENGES.md) gives a test case and a remaining question for the original 180 audit entries. The [signature table](PACKAGE_EXTENSION.md) lists additional argument fields and preamble controls. No package in that audit has complete syntax coverage.

The index contains the original 186 names, 14 additions and 100 entries from the [extension set](../tests/fixtures/package-extension.mjs). The chooser covers 292 of these names. Six more depend on project files and two are unverified. In the searchable list, paste a load such as `\RequirePackage{xstring,import}` to find both packages. Paste `\import{part/}{chapter}` to find the command. **Package · incomplete** means you can edit a load. **Argument fields** describes the listed arguments when an isolated call has an unambiguous owner. Inside a table, float or formula, the enclosing editor can take precedence. Neither label certifies preview fidelity or engine output.

In Modules → Objects, **Tasks** edits the options and column count in `\begin{tasks}[…](…)`. **Captions** edits existing `\subfloat`, `\subfigure`, `\subtable`, `\subcaptionbox`, `\bicaption` and `\topcaption` arguments directly inside a figure or table. For the tested inline forms, including `\dv[2]{f}{x}` and `\StrSubstitute[2]{banana}{a}{X}`, see the [focused checks](PACKAGE_CHALLENGES.md#follow-up-on-32-probes).

**No package has been verified in full.** A package qualifies only when its full public interface has been checked. A literal invocation, preserved source, a working preview or a successful native compile gives evidence for that case alone. No package below has exhaustive coverage.

The [searchable list](https://lineae.aminiam.com/en/docs/supported-commands/) separates package entries, editable arguments, render-only cases, source editing, external compilation and insertion templates. Search for a command or paste a single or grouped `\usepackage` or `\RequirePackage` declaration, for example `\usepackage{siunitx}`. The engine and tool requirements on a result apply to the indicated form.

### Packages in the index

Modules → Packages manages literal loads, options and grouped declarations. The first ten groups contain 178 original examples and 14 additions (accents, centernot, fancybox, eqparbox, pbox, dashrule, bigdelim, makebox, seqsplit, nth, doi, bibentry, fancyref and hyphenat). These 192 entries have individual [source round-trip cases](../tests/fixtures/common-package-specimens.mjs). Reference packages also have [separate acceptance records](../tests/fixtures/xelatex-3a/acceptance.json). Treat this as a working inventory. Package prevalence varies by document class and field.

| Area | Package names |
| --- | --- |
| Mathematics | `amsmath`, `amstext`, `amsbsy`, `amsopn`, `amssymb`, `amsthm`, `amsfonts`, `mathtools`, `unicode-math`, `bm`, `mathrsfs`, `eucal`, `eufrak`, `slashed`, `siunitx`, `physics`, `empheq`, `thmtools`, `braket`, `amscd`, `stmaryrd`, `bbm`, `latexsym`, `nicefrac`, `cancel`, `xfrac`, `gensymb`, `dsfont`, `wasysym`, `extarrows`, `yhmath`, `colonequals`, `mathbbol`, `units`, `upgreek`, `mathalfa`, `polynom`, `sansmath`, `tensor`, `bbold`, `faktor`, `mathalpha`, `esint`, `skull`, `mathabx`, `cmll`, `mathdots`, `mleftright`, `MnSymbol`, `old-arrows`, `mathenv`, `autobreak`, `mathtext`, `calrsfs`, `dutchcal`, `scalerel`, `steinmetz`, `accents`, `centernot` |
| Page layout | `geometry`, `fancyhdr`, `setspace`, `titlesec`, `multicol`, `tocloft`, `footmisc`, `parskip`, `needspace`, `fullpage`, `ragged2e`, `placeins` |
| Fonts and languages | `fontspec`, `ctex`, `babel`, `polyglossia`, `microtype`, `xeCJK`, `fontenc`, `inputenc`, `lmodern`, `textcomp`, `hologo`, `pifont`, `pbsi`, `relsize`, `eurosym`, `ifsym`, `dingbat`, `hieroglf`, `phaistos`, `hyphenat` |
| Figures | `graphicx`, `float`, `caption`, `subcaption`, `wrapfig`, `svg`, `adjustbox`, `rotating`, `graphics`, `fr-fancy` |
| Tables | `booktabs`, `array`, `tabularx`, `longtable`, `multirow`, `makecell`, `threeparttable`, `colortbl`, `xltabular`, `tabularray`, `diagbox`, `fr-longtable`, `bigdelim` |
| Graphics | `tikz`, `pgfplots`, `circuitikz`, `tikz-cd`, `chemfig`, `mhchem` |
| References | `hyperref`, `cleveref`, `biblatex`, `natbib`, `xurl`, `bookmark`, `xr`, `csquotes`, `cite`, `url`, `nameref`, `varioref`, `biblatex-chicago`, `amsrefs`, `index`, `jurabib`, `europasscv-bibliography`, `hicite`, `doi`, `bibentry`, `fancyref` |
| Code | `listings`, `minted`, `minted2`, `algorithm2e`, `algorithmicx`, `algorithm`, `algpseudocode`, `fancyvrb`, `verbatim`, `upquote`, `fancyvrb-ex` |
| Long documents | `makeidx`, `appendix`, `imakeidx`, `glossaries`, `glossaries-extra`, `nomencl`, `acronym`, `acro`, `subfiles` |
| Other | `xcolor`, `enumitem`, `tcolorbox`, `mdframed`, `ulem`, `pdfpages`, `xparse`, `etoolbox`, `color`, `enumerate`, `comment`, `lipsum`, `framed`, `blindtext`, `calc`, `ifthen`, `xspace`, `todonotes`, `soul`, `authblk`, `orcidlink`, `contract`, `rsphrase`, `hpstatement`, `fancybox`, `eqparbox`, `pbox`, `makebox`, `dashrule`, `seqsplit`, `nth` |
| Notes and references | `marginnote`, `endnotes`, `tablefootnote`, `lineno`, `refcount`, `totcount`, `zref-user`, `zref-savepos`, `footnotebackref`, `footnote`, `footnotehyper`, `hypcap`, `showkeys` |
| Numbers and dates | `fmtcount`, `datetime2`, `datetime`, `isodate`, `numprint`, `alphalph`, `calculator`, `xfp`, `fp` |
| Text and languages | `textcase`, `mfirstuc`, `xstring`, `translations`, `translator`, `contour`, `menukeys`, `ruby`, `letterspace`, `hanging`, `tabto` |
| Typography and fonts | `scalefnt`, `euscript`, `amsxtra`, `mathpazo`, `helvet`, `newtxtext`, `newpxtext`, `newtxmath`, `newpxmath`, `inconsolata`, `tgpagella`, `tgheros`, `beramono`, `eulervm`, `stackrel` |
| Pages and headers | `afterpage`, `eso-pic`, `everypage`, `pagecolor`, `changepage`, `textpos`, `preview`, `typearea`, `scrlayer-scrpage`, `scrextend`, `titling`, `titleps`, `titletoc` |
| Drawing and data | `dirtree`, `pgfmath`, `pgf`, `pgfkeys`, `tikz-3dplot`, `pgfplotstable`, `datatool`, `forest`, `bussproofs`, `ocgx2` |
| Floats and tables | `subfig`, `subfigure`, `floatrow`, `topcapt`, `bicaption`, `bigstrut`, `hhline`, `supertabular`, `blkarray`, `varwidth`, `newfloat`, `trimclip`, `collectbox` |
| Exercises and lists | `paralist`, `tasks`, `xsim`, `exsheets`, `thm-restate`, `thmbox`, `mdwlist`, `ntheorem` |
| Document utilities | `xifthen`, `ifdraft`, `multido`, `keyval`, `import`, `moreverb`, `aliascnt`, `chngcntr` |
| Project styles | `deslides`, `present`, `presentation`, `syllabus`, `mathe`, `pbsifont` |
| Additional audit inputs | `ibltext`, `programsp` |

The additional audit inputs come from the [document](../tests/fixtures/xelatex-3b/acceptance.json), [code](../tests/fixtures/xelatex-3e/acceptance.json) and [scientific](../tests/fixtures/xelatex-3f/acceptance.json) cases. An audit ID identifies a case even when its package was unavailable. The web list also indexes [package-sensitive names](../apps/web/latex/scientific-commands.mjs). These names flag potential changes to a symbol or macro. They confer no editing or rendering guarantee.

### Editable scientific formulas

In a stock article with literal package declarations, click the inline formula to edit it in MathLive. The [plain and combined examples](../tests/fixtures/package-formulas.mjs) exercise these forms in both the XeLaTeX and LuaLaTeX editor profiles.

| Packages | Examples of supported input |
| --- | --- |
| `braket`, `mleftright`, `stmaryrd`, `tensor` | `\bra{a}`, `\ket{b}`, `\Braket{x|y}`, `\mleft(a\mright)`, `\llbracket x\rrbracket`, `\tensor{T}{^a_b}` |
| `cancel`, `centernot`, `accents`, `amsxtra`, `yhmath`, `mathdots` | `\cancelto{0}{f(x)}`, `\centernot{\Longrightarrow}`, `\underaccent{\bar}{y}`, preamble `\accentedsymbol{\myaccent}{\hat{x}}`, `\widering{AB}`, `\iddots` |
| `relsize`, `scalerel`, `steinmetz`, `nicefrac`, `faktor` | `\mathlarger{X}`, `\scaleobj{2}{x}`, `\phase[1]{30}`, `\nicefrac{1}{2}`, `\faktor[\mathrm]{G}{H}` |
| `amsbsy`, `bm`, `eucal`, `eufrak`, `euscript`, `dsfont`, `bbm`, `unicode-math`, `mathrsfs`, `calrsfs`, `dutchcal`, `mathalpha`, `mathalfa` | `\pmb{x}`, `\hm{x}`, `\EuScript{A}`, `\EuFrak{g}`, `\mathds{R}`, `\mathbbm{1}`, `\symbfup{A}`, `\mathscr{A}`, `\mathcal{A}`, `\mathbcal{B}`. Both mathalpha spellings use `cal=cm` in the tests. |
| `gensymb`, `upgreek`, `wasysym`, `cmll`, `skull`, `esint`, `latexsym`, `mathabx`, `MnSymbol` | `25\celsius`, `\upalpha`, `\male`, `\parr`, `\skull`, `\oiint`, `\Diamond`, `\boxplus`, `\medsquare` |
| `old-arrows`, `extarrows`, `colonequals` | `\varto` with option `new`, `\xLongleftarrow{f}`, `\colonequals` |

The editor keeps original command names, stars and literal options. For example, changing `G` in the quotient above leaves `[\mathrm]` and `{H}` untouched. The editor uses the registered TeX face for verified alphabet runs. Other glyphs, cancellation marks, accent positioning and sizes are approximations. The size preview accepts positive literal scales from 0.1 to 8 and target dimensions from 1pt to 80pt at a nominal 10pt. Check the compiled document for exact geometry. Use Source for computed dimensions, ambiguous providers, custom definitions and unsupported variants.

### Display equations, symbols and colour

- `amsmath` supports a zero-rule `\genfrac{[}{]}{0pt}{}{a}{b}` and simple `\sideset` and `\substack` in the tested alignments. `mathtools` adds `dcases`, `\prescript`, brackets, labelled long arrows and literal boxed equalities. The editing view uses ordinary cases, approximates brackets and operator spacing, and places inter-row text beside the following expression. Check row and delimiter geometry in the compiled PDF.
- With `mathtext` and T1 font encoding, a literal `\DeclareTextMathSymbol` using `\mathalpha` with the operators font can display an ASCII letter in prose and math. Other encodings and dynamic definitions still require Source.
- `xcolor` accepts separate frame and fill models in `\fcolorbox[rgb]{1,0,0}[gray]{0.5}{Z}`. Replacing the entire text inside the frame retains both models and the source delimiters.
- `ifsym` with the `misc` option supports telephone, letter and die symbols. The `weather` option supplies sun and cloud previews. `dingbat` and `bbold` use Unicode equivalents for a subset of symbols and letters. `hologo` and `orcidlink` use readable text in the editor. The compiled output supplies the actual type and artwork. `xspace` previews literal zero-argument names before ordinary Latin words or punctuation when no custom exception list is present.

### Structured objects and abbreviations

Select **Edit content** on a supported object to change a diagram node, an equation row, a table cell or clause text. The [paired examples](../tests/fixtures/package-views.mjs) cover the following input.

| Package | Document view |
| --- | --- |
| `amscd` | One horizontal arrow or a square of unlabelled right and down arrows in a display CD environment. |
| `mathenv`, `autobreak`, `empheq` | Simple `spliteqn` rows, a literal sum inside an align environment and two-column alignments with an optional `\fbox` frame. |
| `xltabular` | A literal fraction of `\linewidth`, flexible X columns, l/c/r columns and an optional single header ending in `\endhead`. |
| `contract` | An explicitly numbered clause and an optional first subclause, with literal titles and body text. |
| `fancyref` | `\fref[plain]{sec:key}` and `\Fref[plain]{sec:key}` use the standard `chap`, `sec`, `eq`, `fig`, `tab`, `fn` and `enum` prefixes. Custom formats remain in source. The `paren` option wraps the reference. In fancyref 0.9c explicit `tight` can fail at package load with a duplicate spacing definition. |
| `hanging` | A leading `\hangpara{2em}{1}` keeps the first line flush and indents continuation lines. Type before the command to expose its source. Computed lengths and other line counts stay in source. |
| `zref-savepos` | A literal `\zsavepos{key}` has a selectable marker with no printed width. Open its source to change the key. Read final coordinates from the compiled document. |
| `makeidx`, `imakeidx`, `index` | Select an index marker to inspect or delete its source entry. `\printindex` and named targets preview literal entries and simple `sort@display` pairs. Prologues, nested keys, page operators and custom formats stay in source. MakeIndex supplies final ordering and page numbers. |
| `nomencl` | `\nomenclature` with a literal symbol or one math letter and plain description can appear in `\printnomenclature`. Use command arguments to edit the write. The final spacing and sort order depend on compilation. |
| `glossaries` | Pair `\makenoidxglossaries` with `\printnoidxglossaries` or `\printnoidxglossary[title={…}]` for a list of used local terms. Mixed routes, external definitions and custom filters require source. |
| `biblatex`, `biblatex-chicago`, `europasscv-bibliography` | Keep prose and citations editable on either side of `\printbibliography` and `\printbiblist`. These output commands retain their source. The bibliography requires the configured backend. |
| `etoolbox` | Literal `\ifstrequal`, `\ifblank` and `\ifstrempty` calls preview the chosen words. A standalone `\iftoggle` or `\ifbool` with an unambiguous preamble value supports **Edit Contents** on its active branch after plain prose. Earlier body instructions can invalidate the preview. |
| `acronym` | A literal `\begin{acronym}…\end{acronym}` list may be followed directly by `\ac{key}` and editable prose. The list and uses retain their native commands. First and subsequent uses respect the existing acronym state. |
| `glossaries-extra` | With the default style, `\newabbreviation{api}{API}{application programming interface}` displays the expanded term at first `\gls{api}`, the short form on subsequent uses and the expanded form after `\glsreset{api}`. Edit declarations in Modules. |

The editor previews a single grid or equation object. Use compiled output to check page breaks, repeated headers, automatic line breaks, numbering and exact placement. Unsupported variants retain their source.

### Editing a package object

Use **Modules → Objects → Arguments** to change a call or an environment opening. For example, a `wrapfigure` exposes the side, width, line count and overhang. Changing the width preserves the image, caption, labels and closing line. For a Raw block, the context menu also offers **Edit Command Arguments** when the opening has a known signature. Double-click still opens its source.

| Task | Literal forms |
| --- | --- |
| Place a math accent or negate a relation | `\accentset`, `\underaccent`, `\undertilde`, `\dddot`, `\ddddot`, `\centernot` |
| Edit a framed or measured box | `\shadowbox`, `\doublebox`, `\ovalbox`, `\Ovalbox`, `\makebox*`, `\pbox`, `\widthofpbox`, `\settominwidth` |
| Share widths across boxes | `\eqparbox`, `\eqmakebox`, `\eqframebox`, `\eqsavebox`, `\eqboxwidth`, `\eqsetminwidth`, `\eqsetmaxwidth`, `\eqsetminwidthto`, `\eqsetmaxwidthto`, `eqminipage` |
| Set rule geometry or table delimiters | `\hdashrule`, `\ldelim`, `\rdelim` |
| Edit a sequence, ordinal or hyphenation span | `\seqsplit`, `\nth`, `\ordinal`, `\nohyphens`, `\textnhtt` |
| Edit a DOI, bibliography key or cross-reference | `\doi`, `\bibentry`, `\nobibliography{…}`, `\fref`, `\Fref` |

In **Document Setup**, an active `authblk` load makes each author and affiliation a separate row. Set the optional mark on the same row. In **Packages**, select `thmtools` for `\declaretheorem` or `xr` for `\externaldocument`. Entering a citation mode with no prefix preserves the `[]` placeholder.

The [environment register](../apps/web/latex/package-commands.mjs) supplies opening fields for math alignment, array and table layouts, wrapped and rotated floats, columns, subcaptions, diagram and plot options, framed text, algorithms and lists. The browser previews selected simple calls, including numeric ordinals. Final type, width, line breaks, generated bibliography text and external references depend on TeX and its inputs.

For [49 additional combination cases](PACKAGE_CHALLENGES.md#editable-previews-for-49-extension-cases), right-click the preview to edit literal content or command arguments. The examples include `\ruby`, `\formatdate`, `\tablefootnote`, `\pgfkeys`, `\newtotcounter`, task columns, tree nodes, table cells and long captions. The command index distinguishes parameter fields from document content. A literal CSV, listing or included text file needs its attachment before it can be displayed. Keep TeX available for pagination, crop dimensions, auxiliary files and nonliteral inputs.

The [paired box, caption and text examples](PACKAGE_CHALLENGES.md#additional-box-caption-and-text-examples) cover measured and grouped boxes, rotated and framed text, standalone caption boxes, literal units, conditional text and simple dashed rules. Use **Edit Contents** for a grouped preview and **Edit Command Arguments** for a single call. The same commands can retain source when nested or redefined.

For the [18 document preview cases](PACKAGE_CHALLENGES.md#document-previews-for-18-previously-opaque-cases), use **Edit source inline** to change the original TeX. A titled `tcolorbox` with a plain `\tcblower` also allows direct text edits on both sides. For a subcaption, use **Modules → Objects → Captions**. An attached PDF or prepared SVG export is required for the corresponding file preview. If the file cannot be resolved or decoded, its command stays visible.

### Missing project files

| Input | Known use | Behaviour without the file |
| --- | --- | --- |
| P899 · `ibltext.sty` | The [author's document](https://gitlab.com/jim.hefferon/proofs/-/blob/master/ibl.tex) loads `\usepackage{ibltext}` with class `ibl`. | The load is preserved. The separate E595 `lecture` environment stays in Source unless a definition is available. The load does not establish who defines this environment. |
| P980 · `programsp.sty` | The [original question](https://tex.stackexchange.com/questions/34934/add-a-new-empty-page) uses `\normalbaroutside` with this load. | Lineae preserves the [literal call and following text](../tests/fixtures/xelatex-3e/step15/p980-programsp.tex). It makes no assumption about the meaning of a vertical bar. |

Both XeLaTeX and LuaLaTeX need the actual style on the TeX search path. The two entries remain unverified. The editor can preserve the source and edit adjacent paragraphs when a file is missing. For project-local styles, a static declaration in the supplied file takes precedence over an installed package of the same name.

### Project packages

In a project, open Modules → Packages → Load package → Project to choose a top-level `.sty` file. For an active package, Objects → Arguments can edit literal command calls and environment opening arguments when the project supplies an unambiguous static signature. The call retains its spelling, optional arguments and environment body. Edit the definition in the style file itself. Missing files, conditional definitions and ambiguous signatures stay in Source. A matching file name alone cannot establish what a package implements.

Load options include flags from unconditional literal `\DeclareOption` and `\DeclareVoidOption` declarations before option processing. For the [Hefferon project style](https://gitlab.com/jim.hefferon/linear-algebra/-/raw/master/src/sty/pbsifont.sty) with its 2001/06/19 package header, choose On (`yes`), Off (`no`) or Default. Without an external definition the default is off. An existing `\pbsifont` definition takes precedence. Lineae only changes the option. It leaves external definitions and font selection to TeX.

The following calls were edited in both engine profiles with the corresponding project styles. Each check changed the first argument, compared the editor source and exercised Undo and Redo. These examples identify the files used for the checks. Other versions can have different signatures.

| Project style | Example | SHA-256 prefix of the style used |
| --- | --- | --- |
| [deslides](https://github.com/jirilebl/diffyqs/blob/master/slides/deslides.sty) | `\innprod{u}{v}` | `0ba4318a510c4d6b` |
| [present](https://gitlab.com/jim.hefferon/linear-algebra/-/blob/master/src/sty/present.sty) | `\nearbyexample{item}` | `3c74e1a544325df4` |
| [presentation](https://gitlab.com/jim.hefferon/toc/-/blob/master/src/slides/presentation.sty) | `\codeinline{abc}` | `4b1a244e7f729443` |
| [syllabus](https://gitlab.com/jim.hefferon/linear-algebra/-/blob/master/src/syllabus/syllabus.sty) | `\header{Day}{Title}` | `448150b05016c561` |
| mathe from [Analysis I](https://github.com/MartinThoma/LaTeX-examples/blob/master/documents/Analysis%20I/mathe.sty), [II](https://github.com/MartinThoma/LaTeX-examples/blob/master/documents/Analysis%20II/mathe.sty) and [III](https://github.com/MartinThoma/LaTeX-examples/blob/master/documents/Analysis%20III/mathe.sty) | `\folgtnach{a}` | `abff6164c42ee4dc`, `ab3cbfa4eb0b8103`, `877c21351092566b` |

### Package settings and definitions

Open Modules → Packages and select a loaded package. Load options affect the entire load group. Defaults and definitions use their own preamble ranges. Common settings supply editable examples. Values outside the presets remain available through option rows or literal TeX. Scoped defaults are available for lists, captions, minted languages and bibliography entry types.

Choose **Disable** to comment out an isolated `\usepackage` or `\RequirePackage` declaration. Reopen Packages and choose **Enable** to restore it. For a grouped declaration, **Disable group** applies to every name on the statement. Use **Remove package** to remove just the selected name. Conditional declarations and lines shared with another command stay in Source for this operation.

The load options for `biblatex-chicago`, `amsrefs`, `hicite`, `eurosym`, `old-arrows`, `amsmath`, `physics`, `fullpage`, `ulem`, `graphics`, `graphicx`, `pdfpages`, `units`, `nicefrac`, `esint` and `eucal` have selectors for mutually exclusive flags. Default removes the explicit flag. If the document contains conflicting choices, both remain visible in the editable rows.

`fullpage` 1.1 has two margin settings (`in`, `cm`) and four page styles (`plain`, `empty`, `headings`, `myheadings`). [Page layout tests](../tests/geometry-and-environments.test.mjs) cover the default and all combinations on article pages, forwarded options and selected book and report layouts. Package options apply at the first load. Later explicit register assignments can change the text area.

| Package | Preamble command | Controls |
| --- | --- | --- |
| `hpstatement` | `\hpsetup` | H and P statement edition date |
| `polynom` | `\polyset` | Polynomial division and Horner schemes |
| `mathtools` | `\mathtoolsset` | Equation tags and alignment |
| `enumitem` | `\setlist` | List spacing and indentation |
| `listings` | `\lstset` | Code listings |
| `fancyvrb` | `\fvset` | Verbatim text |
| `minted`, `minted2` | `\setminted` | Highlighted code |
| `tikz` | `\usetikzlibrary` | TikZ libraries |
| `pgfplots` | `\usepgfplotslibrary` | Plot libraries |
| `tcolorbox` | `\tcbuselibrary` | Box libraries |
| `tikz` | `\tikzset` | Drawing styles |
| `tikz-cd` | `\tikzcdset` | Commutative diagrams |
| `pgfplots` | `\pgfplotsset` | Axes and plots |
| `circuitikz` | `\ctikzset` | Circuit components |
| `chemfig` | `\setchemfig` | Molecular structure |
| `mhchem` | `\mhchemoptions` | Chemical formulas |
| `tcolorbox` | `\tcbset` | Box style |
| `mdframed` | `\mdfsetup` | Frame and spacing |
| `caption` | `\captionsetup` | Caption style |
| `subcaption` | `\subcaptionsetup` | Subcaption style |
| `pdfpages` | `\includepdfset` | PDF page layout |
| `svg` | `\svgsetup` | SVG graphics |
| `adjustbox` | `\adjustboxset` | Size limits and alignment |
| `hyperref` | `\hypersetup` | Links and PDF properties |
| `bookmark` | `\bookmarksetup` | PDF bookmarks |
| `biblatex` | `\ExecuteBibliographyOptions` | Bibliography and citations |
| `biblatex-chicago` | `\ExecuteBibliographyOptions` | DOI and URL visibility |
| `jurabib` | `\jurabibsetup` | Legal citation formatting |
| `index` | `\newindex` | Index key, page counter, file extensions and title |
| `europasscv-bibliography` | `\ecvbibhighlight` | Author name and initials in an `europasscv` document with `biblatex` |
| `natbib` | `\setcitestyle` | Citation punctuation |
| `microtype` | `\microtypesetup` | Microtypography |
| `fontspec` | `\defaultfontfeatures` | Default font features |
| `unicode-math` | `\unimathsetup` | Math alphabet style |
| `ctex` | `\ctexset` | Chinese typography |
| `xeCJK` | `\xeCJKsetup` | CJK spacing and punctuation |
| `siunitx` | `\sisetup` | Number formatting |
| `array`, `tabularx`, `xltabular` | `\newcolumntype` | Column types |
| `mathtools` | `\DeclarePairedDelimiter`, `\DeclarePairedDelimiterX`, `\DeclarePairedDelimiterXPP` | Paired delimiters, multiple arguments, prefixes and suffixes |
| `listings` | `\lstdefinestyle` | Listing styles |
| `mathtext` | `\DeclareTextMathSymbol` | Command, encoding, math class, font and slot. The tested T1 example loads `mathtext` before `fontenc`. |
| `siunitx` | `\DeclareSIUnit` | Custom units |

### Document-defined commands

Definitions → Commands handles `\newcommand`, `\renewcommand`, `\providecommand`, `\DeclareRobustCommand`, undelimited `\def`, `\gdef`, `\edef`, `\xdef`, and the `New`, `Renew`, `Provide` and `Declare` forms of `\NewDocumentCommand`. For `\DeclareMathOperator`, toggle limits above and below to select the starred form.

Objects → Arguments supports braced mandatory parameters (`m`), optional brackets (`o`, `O`), stars (`s`), single punctuation flags (`t` with `*!?+-,;:/`), paired delimiters (`d`, `D`, `r`, `R` with `[]`, `()` or `<>`) and the long modifier `+` for value arguments. LaTeX processors, verbatim parameters and arbitrary token delimiters need Source. Saving an edited argument keeps the authored command and delimiter spelling.

### Literal call arguments

Modules → Objects → Arguments also reaches literal calls inside equations. Choose a call by source and line number. Edit only the arguments you want to change. An unchecked optional argument is omitted. A checked empty one saves `[]`. For `\DeclarePairedDelimiter`, `\DeclarePairedDelimiterX` and `\DeclarePairedDelimiterXPP` definitions, choose natural size, automatic sizing or a fixed size. Go to definition selects the original declaration. Quantities and reactions have their own tab.

In Objects → Arguments, set the width or aspect limit for `scalerel` and decide whether to print the reference. For `steinmetz`, select the math style for `\phase`. Edit the text around an ORCID link without looking up the identifier. Inside `contract`, edit the clause title, contents entry, running head and number without changing the paragraph text.

Objects → Code edits the literal body of the five `fancyvrb-ex` examples. They stay Raw in the document. Lineae does not evaluate example text while editing.

For `booktabs`, select a rule in Objects → Arguments. Clear the width to use the package default. For `\cmidrule`, choose the ends to trim and enter the column range. Custom trims stay in the selector. Adjust the space above and below `\specialrule` independently or use `\addlinespace` for a gap without a rule.

For a simple inline derivative such as `$\pdv[2]{f}{x}$`, edit the numerator or variable in the equation. The original command and order stay in the source. This covers braced ordinary, partial and functional derivatives, literal integer or single-letter orders and mixed partials. Use the argument panel for the order itself or when an unverified combination stays in Source.

With the default `csquotes` style, `\enquote` supports a single word or one nested quotation with final punctuation, including `babel` with the single option `english`. For English language scopes, `\foreignlanguage` and `\textenglish` allow short hyphenated phrases with final punctuation. Polyglossia accepts either `\setmainlanguage{english}` or `\setdefaultlanguage{english}` for this preview.

Double-click `\EUR{12.50}` to change the amount. The official sign preview follows the default, `left` or `right` placement. Standalone `\euro` and `\ding` codes 51, 52, 55 and 56 use Unicode previews. TeX selects the printed glyph.

In inline `physics` formulas with an unambiguous provider, MathLive displays and edits `\norm{v}` and `\braket{a}{b}` alongside simple derivatives such as `\dv{x^2}{x}`. Starred calls, explicit size modifiers, and single-argument inner products are outside this preview. The `braket` package has a different signature.

With `physics`, Objects → Arguments offers derivative forms for `\dv`, `\pdv` and `\fdv`, including their long names. Select an operator, a function, an operand in parentheses or a mixed partial. For `\qty`, `\mqty` and the corresponding long forms, change the delimiter and contents together. The size control retains `\big`, `\Big`, `\bigg` or `\Bigg`. Unrecognized size prefixes stay in Source. Optional braced arguments use `{}` for a present empty value. Bar pairs may contain grouped bars.

For calls exposed as inline tokens, double-click to edit an argument. The signature registry recognizes the following forms when the provider is unambiguous. Structured content such as formulas, tables and figures still uses its own editor. Operators and options that cannot be safely interpreted may need Source. In particular, `physics` and `siunitx` disagree about `\qty`, and `\SI{2}[USD]{\metre}` has a separate preunit.

| Provider | Call names |
| --- | --- |
| `orcidlink` | `\orcidlogo`, `\orcidlink`, `\orcidlinkc`, `\orcidlinkf`, `\orcidlinki`, `\orcidlinkX` |
| `fr-fancy` | `\wshadowbox` |
| `contract` | `\Clause`, `\SubClause` |
| `scalerel` | `\scalerel`, `\stretchrel`, `\scaleto`, `\stretchto`, `\scaleleftright`, `\stretchleftright`, `\hstretch`, `\vstretch`, `\scaleobj`, `\ThisStyle` |
| `steinmetz` | `\phase` |
| `eurosym` | `\EUR` |
| `ifsym` | `\textifsymbol`, `\Cube` (misc), `\Telephone`, `\Letter`, `\Cloud`, `\Sun` |
| `hpstatement` | `\hpnumber`, `\hpstatement` |
| `calrsfs` | `\mathrsfs` |
| `dutchcal` | `\mathbcal` |
| `amstext` | `\text` |
| `amsbsy` | `\boldsymbol`, `\pmb` |
| `amsopn` | `\operatorname` |
| `amsfonts` | `\mathbb`, `\mathfrak` |
| `eucal` | `\EuScript`, `\CMcal` |
| `eufrak` | `\EuFrak`, `\mathfrak` |
| `ulem` | `\uline`, `\uuline`, `\uwave`, `\sout`, `\xout`, `\dotuline`, `\dashuline` |
| `soul` | `\ul`, `\st`, `\so`, `\hl`, `\caps` |
| `csquotes` | `\enquote`, `\foreignquote`, `\hyphenquote` |
| `color` | `\textcolor`, `\colorbox`, `\fcolorbox` |
| `xcolor` | `\textcolor`, `\colorbox`, `\fcolorbox` |
| `tcolorbox` | `\tcbox` |
| `subcaption` | `\subcaptionbox` |
| `amsmath` | `\frac`, `\dfrac`, `\tfrac`, `\binom`, `\dbinom`, `\tbinom`, `\cfrac`, `\genfrac`, `\overset`, `\underset`, `\sideset`, `\xleftarrow`, `\xrightarrow`, `\boxed`, `\substack`, `\intertext`, `\tag`, `\operatorname`, `\text`, `\boldsymbol`, `\pmb` |
| `mathtools` | `\xleftrightarrow`, `\xLeftarrow`, `\xRightarrow`, `\xLeftrightarrow`, `\xrightharpoondown`, `\xrightharpoonup`, `\xleftharpoondown`, `\xleftharpoonup`, `\xleftrightharpoons`, `\xrightleftharpoons`, `\xlongrightarrow`, `\xlongleftarrow`, `\xhookleftarrow`, `\xhookrightarrow`, `\xmapsto`, `\xLongrightarrow`, `\xLongleftarrow`, `\overbracket`, `\underbracket`, `\mathllap`, `\mathclap`, `\mathrlap`, `\cramped`, `\prescript`, `\smashoperator`, `\shortintertext`, `\Aboxed` |
| `bm` | `\bm`, `\hm`, `\heavysymbol`, `\boldsymbol` |
| `unicode-math` | `\symup`, `\symit`, `\symbf`, `\symsf`, `\symtt`, `\symbb`, `\symfrak`, `\symcal`, `\symscr`, `\symbfit`, `\symbfup`, `\symbfscr`, `\symbfcal`, `\symbffrak`, `\symsfup`, `\symsfit`, `\symbfsf`, `\symbfsfup`, `\symbfsfit`, `\symnormal` |
| `mathrsfs` | `\mathscr` |
| `booktabs` | `\toprule`, `\midrule`, `\bottomrule`, `\cmidrule`, `\addlinespace`, `\specialrule` |
| `multirow` | `\multirow` |
| `colortbl` | `\rowcolor`, `\cellcolor`, `\arrayrulecolor` |
| `physics` | `\derivative`, `\dv`, `\functionalderivative`, `\fderivative`, `\fdv`, `\partialderivative`, `\pderivative`, `\pdv`, `\differential`, `\dd`, `\variation`, `\var`, `\vectorbold`, `\vb`, `\vectorarrow`, `\va`, `\vectorunit`, `\vu`, `\gradient`, `\grad`, `\divergence`, `\div`, `\curl`, `\laplacian`, `\quantity`, `\qty`, `\pqty`, `\bqty`, `\Bqty`, `\vqty`, `\absolutevalue`, `\abs`, `\norm`, `\order`, `\poissonbracket`, `\pb`, `\commutator`, `\comm`, `\anticommutator`, `\acommutator`, `\acomm`, `\principalvalue`, `\pv`, `\PV`, `\Re`, `\Im`, `\qqtext`, `\qq`, `\innerproduct`, `\braket`, `\ip`, `\outerproduct`, `\dyad`, `\op`, `\ketbra`, `\bra`, `\ket`, `\expectationvalue`, `\expval`, `\ev`, `\vev`, `\matrixelement`, `\matrixel`, `\mel`, `\matrixquantity`, `\mqty`, `\smallmatrixquantity`, `\smqty`, `\pmqty`, `\Pmqty`, `\bmqty`, `\vmqty`, `\matrixdeterminant`, `\mdet`, `\spmqty`, `\sPmqty`, `\sbmqty`, `\svmqty`, `\smallmatrixdeterminant`, `\smdet`, `\identitymatrix`, `\imat`, `\xmatrix`, `\xmat`, `\zeromatrix`, `\zmat`, `\paulimatrix`, `\pmat`, `\diagonalmatrix`, `\dmat`, `\antidiagonalmatrix`, `\admat`, `\flatfrac` |
| `siunitx` | `\num`, `\unit`, `\qty`, `\numlist`, `\qtylist`, `\numrange`, `\qtyrange`, `\numproduct`, `\qtyproduct`, `\complexnum`, `\complexqty`, `\tablenum`, `\SI`, `\si`, `\SIlist`, `\SIrange`, `\ang` |
| `hologo` | `\hologo`, `\Hologo` |
| `todonotes` | `\todo`, `\missingfigure` |
| `pifont` | `\ding`, `\Pisymbol` |
| `nicefrac` | `\nicefrac` |
| `faktor` | `\faktor` |
| `units` | `\unit`, `\unitfrac` |
| `extarrows` | `\xlongequal`, `\xLongleftrightarrow`, `\xlongleftrightarrow`, `\xLeftrightarrow`, `\xleftrightarrow`, `\xLongleftarrow`, `\xLongrightarrow`, `\xlongleftarrow`, `\xlongrightarrow` |
| `polynom` | `\polylongdiv`, `\polyhornerscheme`, `\polyprint`, `\polyfactorize` |
| `tensor` | `\tensor`, `\indices`, `\nuclide` |
| `relsize` | `\textlarger`, `\textsmaller`, `\textscale`, `\mathlarger`, `\mathsmaller` |
| `dsfont` | `\mathds` |
| `bbold` | `\textbb` |
| `yhmath` | `\wideparen`, `\widering` |
| `cancel` | `\cancel`, `\bcancel`, `\xcancel`, `\cancelto` |
| `braket` | `\bra`, `\ket`, `\braket`, `\Bra`, `\Ket`, `\Braket`, `\set`, `\Set` |
| `slashed` | `\slashed` |
| `xfrac` | `\sfrac` |
| `adjustbox` | `\adjustbox` |
| `graphicx` | `\rotatebox`, `\resizebox`, `\scalebox`, `\reflectbox` |
| `bookmark` | `\bookmark` |
| `nomencl` | `\nomenclature` |
| `subfiles` | `\subfile`, `\subfileinclude` |
| `needspace` | `\needspace`, `\Needspace` |
| `fancyvrb` | `\UseVerbatim`, `\BUseVerbatim`, `\LUseVerbatim`, `\VerbatimInput`, `\BVerbatimInput`, `\LVerbatimInput` |
| `svg` | `\includesvg`, `\includeinkscape` |
| `pdfpages` | `\includepdf`, `\includepdfmerge` |
| `caption` | `\captionbox`, `\captionof` |
| `makecell` | `\makecell`, `\thead` |
| `cleveref` | `\crefrange`, `\Crefrange` |
| `hyperref` | `\hyperlink`, `\hypertarget`, `\texorpdfstring` |
| `mhchem` | `\ce`, `\cesplit` |
| `chemfig` | `\chemfig` |

Loading `siunitx` with `[=v2]` limits automatic signatures to the legacy commands. A simultaneous `units` load makes `\unit` ambiguous.

The argument editor also preserves the MathJax form `\pu{…}`. The native `mhchem` package does not define it. Supply a local definition or use a suitable `siunitx` quantity for native compilation.

In stock article documents with `mathrsfs`, both engines use the bundled RSFS optical sizes for verified uppercase runs. Unknown alphabet providers, arbitrary math font changes and mixed unverified formulas do not inherit this guarantee. With `faktor`, load a provider of `\diagup` such as `amssymb` first.

For `multicol`, Layout changes the column count in `multicols` and `multicols*` and inserts `\columnbreak`. Edit the optional preface, minimum space and break priority in Source.

### Module fields

For a code listing choose Objects → Code. Edit the body, language (minted) or listing options separately. Ctrl/Cmd+Enter applies one document change. This editor never runs the code. XeLaTeX and LuaLaTeX allow typing directly in the body when one provider owns the listing. Local highlighting is an editing aid. Final colors and escapes depend on native compilation. In Objects → Code, edit `\mintinline`, `\mint`, `\lstinline` with the original delimiters or braces.

These are the command and environment shapes read by document modules. Some fields are available only on existing objects. The table describes access to source ranges. It makes no claim about every value, variant or rendered effect. For the interaction model see [Module design](MODULE_DESIGN.md).

| Object or scope | Recognized declarations and objects |
| --- | --- |
| Package Manager | `\usepackage`, `\RequirePackage`, `\PassOptionsToPackage` |
| Custom Environments | `\newenvironment`, `\renewenvironment`, `\provideenvironment`, `\NewDocumentEnvironment`, `\RenewDocumentEnvironment`, `\ProvideDocumentEnvironment`, `\DeclareDocumentEnvironment`, `\newtcolorbox` |
| Terms and acronyms | `\newglossaryentry`, `\newacronym`, `\newabbreviation`, `\DeclareAcronym`, `\acrodef` |
| Theorems | `\newtheorem`, `\theoremstyle`, `\numberwithin` |
| Colors | `\definecolor`, `\providecolor`, `\colorlet` |
| Lengths and Counters | `\newlength`, `\setlength`, `\addtolength`, `\newcounter`, `\setcounter`, `\addtocounter`, `\counterwithin`, `\counterwithout` |
| Document Properties | `\documentclass`, `\title`, `\author`, `\date`, `\subtitle`, `\subject`, `\keywords`, `\hypersetup` |
| Page Layout | `\geometry`, `\setstretch`, `\linespread`, `\pagestyle`, `\setlength` |
| Fonts | `\setmainfont`, `\setsansfont`, `\setmonofont`, `\setmathfont`, `\setCJKmainfont`, `\setCJKsansfont`, `\setCJKmonofont`, `\defaultfontfeatures`, `\newfontfamily`, `\newCJKfontfamily` |
| Languages and Microtypography | `\setmainlanguage`, `\setdefaultlanguage`, `\setotherlanguage`, `\setotherlanguages`, `\selectlanguage`, `\babelprovide`, `\babelfont`, `\foreignlanguage`, `\microtypesetup`, `\SetProtrusion`, `\SetExpansion`, `\DeclareMicrotypeSet`, `\UseMicrotypeSet` |
| Heading Styles | `\titleformat`, `\titlespacing` |
| Headers and Footers | `\fancyhf`, `\fancyhead`, `\fancyfoot`, `\pagestyle`, `\fancypagestyle` |
| Resources | `\graphicspath`, `\DeclareGraphicsExtensions`, `\includeonly`, `\addbibresource`, `\includegraphics`, `\include`, `\input`, `\includepdf`, `\inputminted`, `\lstinputlisting`, `\includesvg`, `\includeinkscape`, `\VerbatimInput`, `\BVerbatimInput`, `\LVerbatimInput`, `\loadglsentries`, `\subfile`, `\subfileinclude`, `\verbatiminput` |
| Labels | `\label`, `\linelabel`, `\zlabel` |
| Diagrams and Circuits | `\chemfig`, `\begin{tikzpicture}`, `\begin{circuitikz}`, `\begin{tikzcd}`, `\begin{axis}`, `\begin{semilogxaxis}`, `\begin{semilogyaxis}`, `\begin{loglogaxis}` |
| Code | `verbatim`, `verbatim*`, `lstlisting`, `minted`, `Verbatim`, `Verbatim*`, `BVerbatim`, `LVerbatim`, `SaveVerbatim`, `VerbatimOut`, `Example`, `CenterExample`, `SideBySideExample`, `PCenterExample`, `PSideBySideExample` |
| Algorithms | `\begin{algorithm}`, `\begin{algorithm*}`, `\begin{algorithmic}` |
| Text Boxes | `\tcbset`, `\mdfsetup`, `\begin{tcolorbox}`, `\begin{mdframed}` |
| Figures and Captions | `\caption`, `\subcaption`, `\captionsetup`, `\floatstyle`, `\floatplacement`, `\newfloat` |
| Units and Reactions | `\sisetup`, `\DeclareSIUnit`, `\DeclareSIPrefix`, `\DeclareSIQualifier`, `\DeclareSIPower` |
| Conditions and Toggles | `\newtoggle`, `\toggletrue`, `\togglefalse`, `\iftoggle`, `\newbool`, `\booltrue`, `\boolfalse`, `\ifbool` |

Use Definitions → Commands for local macros, Definitions → Terms for glossary entries and acronyms, Bibliography for records, Cross-references for labels and Resource Links for file names. Objects edits supported diagram components, captions, algorithms, boxes, quantities and reactions. Preamble changes and literal argument changes preserve unrelated source.

### Boundaries

- The XeLaTeX and LuaLaTeX profiles share document operations. Engine-specific fonts, language stacks, drivers, output routines and external tools still affect the result. `xeCJK` requires XeLaTeX.
- `minted` may need a prepared cache or a configured highlighter. Ambiguous, redefined or malformed listings keep their source editor. SVG conversion, bibliography backends, index generation and glossary generation require their own assets or tools.
- A plot data table or circuit component editor covers the structures it recognizes. Arbitrary TikZ programs, package internals, conditionals and redefinitions are outside that guarantee. Complex object fields remain available in source.
- See [the editing contract](EDITING_FEATURE_CONTRACT.md) for fallback behavior and operations that must survive changes.

## Document editing

| Task | Example commands | Result |
|---|---|---|
| Organise sections | `\section`, `\subsection`, `\appendix` | Set the current heading level or mark the start of the appendices |
| Paragraph layout | `\par`, `\indent`, `\noindent`, `\newpage` | Split paragraphs, set first-line indentation or insert a page break |
| Insert lists or equations | `\enumerate`, `\itemize`, `\equation` | Create the corresponding environment and continue editing inside it |
| Labels and references | `\label`, `\ref`, `\eqref` | Enter a label key or select a label to reference |
| Include source files | `\input`, `\include` | Select a TeX file from the project |

The document command menu contains the following names, including environment shortcuts. On saving, for example, `\itemize` becomes `\begin{itemize} … \end{itemize}`.

`\Bmatrix` `\Vmatrix` `\align` `\align*` `\alignat` `\alignat*` `\appendix` `\author` `\bmatrix` `\cases` `\chapter` `\corollary` `\date` `\definition` `\description` `\emph` `\enumerate` `\eqnarray` `\eqnarray*` `\eqref` `\equation` `\equation*` `\fbox` `\flalign` `\flalign*` `\footnote` `\gather` `\gather*` `\hrule` `\include` `\includegraphics` `\indent` `\inline` `\input` `\itemize` `\label` `\lemma` `\matrix` `\multline` `\multline*` `\newpage` `\noindent` `\par` `\pmatrix` `\proof` `\proposition` `\quote` `\ref` `\remark` `\section` `\smallmatrix` `\sout` `\subsection` `\subsubsection` `\table` `\tableofcontents` `\textbf` `\textit` `\textsc` `\textsl` `\textsubscript` `\textsuperscript` `\texttt` `\theorem` `\title` `\underline` `\vmatrix`

Application commands: `\settings` `\outline` `\projectincludes` `\find` `\importconfig` `\exportconfig` `\toc`. These open panels, search the document or manage preferences.

## Mathematical input

The following 491 names are available in the mathematics insertion menu. For example, `\frac` inserts numerator and denominator fields, `\sqrt` inserts a radical, and `\pmatrix` inserts a parenthesised matrix. `\intbody`, `\leftparen` and `\op` are template shortcuts. The resulting output also depends on the loaded packages and fonts.

- **A** `\Alpha` `\acute` `\aleph` `\alpha` `\amalg` `\angle` `\approx` `\approxeq` `\arccos` `\arcsin` `\arctan` `\arg` `\ast` `\asymp`

- **B** `\Bbbk` `\Beta` `\Bmatrix` `\Box` `\Bumpeq` `\backprime` `\backsimeq` `\bar` `\barwedge` `\because` `\beta` `\beth` `\between` `\bigcap` `\bigcirc` `\bigcup` `\bigodot` `\bigoplus` `\bigotimes` `\bigsqcup` `\bigtriangledown` `\bigtriangleup` `\biguplus` `\bigvee` `\bigwedge` `\blacklozenge` `\blacksquare` `\bm` `\bmatrix` `\bmod` `\boldsymbol` `\bot` `\bowtie` `\boxdot` `\boxminus` `\boxplus` `\boxtimes` `\breve` `\bullet` `\bumpeq`

- **C** `\Cap` `\Chi` `\Cup` `\cap` `\cdot` `\cdotp` `\cdots` `\centerdot` `\check` `\checkmark` `\chi` `\circ` `\circeq` `\circlearrowleft` `\circlearrowright` `\circledR` `\circledS` `\circledast` `\circledcirc` `\circleddash` `\clubsuit` `\color` `\complement` `\cong` `\coprod` `\cos` `\cosh` `\cot` `\coth` `\csc` `\cup` `\curlyvee` `\curlywedge` `\curvearrowleft` `\curvearrowright`

- **D** `\Delta` `\Diamond` `\Downarrow` `\dagger` `\daleth` `\dashv` `\ddagger` `\ddddot` `\dddot` `\ddot` `\ddots` `\delta` `\det` `\diamond` `\diamondsuit` `\digamma` `\dim` `\displaystyle` `\div` `\divideontimes` `\dot` `\doteq` `\doteqdot` `\dotplus` `\dotsb` `\dotsc` `\dotsi` `\dotsm` `\dotso` `\doublebarwedge` `\doublecap` `\doublecup` `\downarrow` `\downdownarrows`

- **E** `\Epsilon` `\Eta` `\ell` `\emptyset` `\enskip` `\enspace` `\epsilon` `\eqcirc` `\equiv` `\eta` `\eth` `\exists` `\exp`

- **F** `\Finv` `\fallingdotseq` `\forall` `\frac` `\frown`

- **G** `\Game` `\Gamma` `\gamma` `\gcd` `\ge` `\geq` `\geqq` `\geqslant` `\gg` `\ggg` `\gimel` `\gneq` `\gneqq` `\grave` `\gtreqless` `\gtrless` `\gtrsim`

- **I** `\Im` `\Iota` `\iiint` `\iint` `\imath` `\impliedby` `\implies` `\in` `\inf` `\infty` `\int` `\intbody` `\intercal` `\iota`

- **J** `\Join` `\jmath`

- **K** `\Kappa` `\kappa` `\ker`

- **L** `\Lambda` `\Leftarrow` `\Leftrightarrow` `\Lleftarrow` `\Longleftarrow` `\Longleftrightarrow` `\Longrightarrow` `\Lsh` `\lVert` `\lambda` `\land` `\langle` `\lbrace` `\lbrack` `\lceil` `\ldots` `\le` `\leadsto` `\leftarrow` `\leftbrace` `\leftbracket` `\leftdot` `\leftharpoondown` `\leftharpoonup` `\leftleftarrows` `\leftparen` `\leftrightarrow` `\leftrightharpoons` `\leftrightsquigarrow` `\leftthreetimes` `\leq` `\leqq` `\leqslant` `\lesseqgtr` `\lessgtr` `\lesssim` `\lfloor` `\lg` `\lgroup` `\lim` `\liminf` `\limsup` `\ll` `\llbracket` `\lll` `\lmoustache` `\ln` `\lneq` `\lneqq` `\lnot` `\log` `\longleftarrow` `\longleftrightarrow` `\longmapsto` `\longrightarrow` `\looparrowleft` `\looparrowright` `\lor` `\lozenge` `\lparen` `\ltimes` `\lvert`

- **M** `\Mu` `\maltese` `\mapsto` `\mathbb` `\mathbf` `\mathcal` `\mathellipsis` `\mathfrak` `\mathit` `\mathring` `\mathrm` `\mathscr` `\mathsf` `\mathtt` `\matrix` `\max` `\measuredangle` `\mho` `\mid` `\min` `\mod` `\models` `\mp` `\mu` `\multimap`

- **N** `\Nu` `\nLeftarrow` `\nLeftrightarrow` `\nRightarrow` `\nabla` `\ncong` `\ne` `\nearrow` `\neg` `\neq` `\nexists` `\ngeq` `\ngeqq` `\ngtr` `\ni` `\nleftarrow` `\nleftrightarrow` `\nleq` `\nleqq` `\nless` `\nmid` `\nor` `\notin` `\notni` `\nparallel` `\nrightarrow` `\nsim` `\nsubset` `\nsubseteq` `\nsupset` `\nsupseteq` `\nu` `\nvDash` `\nvdash` `\nwarrow`

- **O** `\Omega` `\Omicron` `\odot` `\oiiint` `\oiint` `\oint` `\omega` `\omicron` `\ominus` `\op` `\operatorname` `\oplus` `\oslash` `\otimes` `\overbrace` `\overleftarrow` `\overleftrightarrow` `\overline` `\overparen` `\overrightarrow` `\owns`

- **P** `\Phi` `\Pi` `\Pr` `\Psi` `\parallel` `\partial` `\perp` `\phi` `\pi` `\pitchfork` `\pm` `\pmatrix` `\pmod` `\prec` `\precapprox` `\preceq` `\precsim` `\prime` `\prod` `\propto` `\psi`

- **R** `\Re` `\Rho` `\Rightarrow` `\Rrightarrow` `\Rsh` `\rVert` `\rangle` `\rbrace` `\rbrack` `\rceil` `\restriction` `\rfloor` `\rgroup` `\rho` `\rightarrow` `\rightbrace` `\rightbracket` `\rightdot` `\rightharpoondown` `\rightharpoonup` `\rightleftharpoons` `\rightparen` `\rightrightarrows` `\rightsquigarrow` `\rightthreetimes` `\risingdotseq` `\rmoustache` `\rparen` `\rrbracket` `\rtimes` `\rvert`

- **S** `\Sigma` `\searrow` `\sec` `\setminus` `\shortmid` `\shortparallel` `\sigma` `\sim` `\simeq` `\sin` `\sinh` `\smallint` `\smallsetminus` `\smile` `\space` `\spadesuit` `\sphericalangle` `\sqcap` `\sqcup` `\sqrt` `\sqsubset` `\sqsubseteq` `\sqsupset` `\sqsupseteq` `\square` `\star` `\subset` `\subseteq` `\subseteqq` `\subsetneq` `\succ` `\succapprox` `\succeq` `\succsim` `\sum` `\sup` `\supset` `\supseteq` `\supseteqq` `\supsetneq` `\swarrow`

- **T** `\Tau` `\Theta` `\tan` `\tanh` `\tau` `\text` `\textcolor` `\textnormal` `\textrm` `\textstyle` `\therefore` `\theta` `\tilde` `\times` `\to` `\top` `\triangle` `\triangledown` `\triangleleft` `\trianglelefteq` `\triangleq` `\triangleright` `\trianglerighteq` `\twoheadleftarrow` `\twoheadrightarrow`

- **U** `\Uparrow` `\Updownarrow` `\Upsilon` `\underbrace` `\underleftarrow` `\underleftrightarrow` `\underline` `\underparen` `\underrightarrow` `\uparrow` `\updownarrow` `\uplus` `\upsilon` `\upuparrows`

- **V** `\Vdash` `\Vert` `\Vmatrix` `\Vvdash` `\vDash` `\varepsilon` `\varkappa` `\varnothing` `\varphi` `\varpi` `\varpropto` `\varrho` `\varsigma` `\vartheta` `\vdash` `\vdots` `\vec` `\vee` `\veebar` `\vert` `\vmatrix`

- **X** `\Xi` `\xi`

- **Z** `\Zeta` `\zeta`

- **H** `\hat` `\hbar` `\heartsuit` `\hom` `\hookleftarrow` `\hookrightarrow` `\hslash`

- **Q** `\qquad` `\quad`

- **W** `\wedge` `\widehat` `\widetilde` `\wp` `\wr`

## Source completion

| Command | Purpose |
|---|---|
| `\section` | Section heading |
| `\subsection` | Subsection heading |
| `\subsubsection` | Subsubsection heading |
| `\begin` | Paired environment |
| `\frac` | Fraction |
| `\sqrt` | Square root |
| `\sum` | Summation |
| `\int` | Integral |
| `\label` | Define a label |
| `\ref` | Reference a label |
| `\eqref` | Equation reference |
| `\cite` | Citation key |
| `\textbf` | Bold text |
| `\textit` | Italic text |
| `\emph` | Emphasis |
| `\item` | List item |
| `\includegraphics` | Include an image |
| `\caption` | Figure or table caption |
| `\footnote` | Footnote |
| `\usepackage` | Load a package |
| `\newcommand` | Define a macro |

Project file completion also includes `\input` `\include`. After typing `\begin{`, the following environments can be completed: `document`, `itemize`, `enumerate`, `figure`, `table`, `equation`, `align`, `cases`, `matrix`, `center`, `abstract`, `theorem`, `proof`.

## Importing existing documents

The following label, reference and link commands have dedicated argument parsing. Package-specific commands still require their corresponding packages to be loaded in the document.

- **Labels** `\label` `\zlabel`
- **Citations** `\cite`
- **Cross-references** `\ref` `\pageref` `\eqref` `\autoref` `\nameref` `\Nameref` `\vref` `\Vref` `\vpageref` `\Vpageref` `\fref` `\Fref` `\upref` `\figref` `\tabref` `\secref` `\chapref` `\partref` `\thmref` `\lemref` `\defref` `\corref` `\propref` `\appref` `\zref` `\ztitleref` `\zcheck` `\zvref` `\Zvref` `\zvpageref` `\Zvpageref` `\zvrefrange` `\zvpagerefrange` `\namecref` `\labelcref` `\labelcpageref` `\cref` `\Cref` `\cpageref` `\Cpageref` `\zcref` `\zcpageref` `\crefrange` `\Crefrange`
- **Definitions** `\crefname` `\Crefname` `\newref`
- **External documents** `\externaldocument` `\zexternaldocument`
- **Links** `\href` `\url` `\hyperref` `\hyperlink` `\hypertarget`

Custom commands and environments without visual editing controls can be edited in Source view. LuaLaTeX proofing and PDF export use the project's packages, fonts and external files. Check the browser editing view and compiled output separately.
