# Additional LaTeX packages

## How to use the table

Modules → Packages can load each named package and edit its literal options. The table lists only the additional controls. A package in this table has **partial support**. No row certifies a complete public interface. Other syntax stays in TeX. Use local source or Source view when no field is available.

- Double-click an isolated call to change its arguments. The signatures below use `m` for a required braced argument, `o` for a bracketed option, `d()` for a parenthesized option and `s` for a star. Environment fields apply to the opening arguments only. The existing editor takes precedence for structured text, formulas, tables, lists and other containers. A signature alone cannot make a call nested in one of those objects independently selectable.
- Select the loaded package to edit the listed preamble declarations in place. Only existing, literal settings are shown. Omitted fields stay omitted. A preset inserts an option into the draft. Check shared loads before applying it.
- In Modules → Objects, choose Tasks to change the opening options and column count, or Captions for a direct subcaption, top caption or bilingual caption inside a figure or table. Existing comments, absent caption arguments and untouched body text stay in place.
- The [focused checks](PACKAGE_CHALLENGES.md) list the literal inline results. The full source call remains available. An assignment and its immediately following read can share a preview when the names match. No result is carried to a later paragraph. The previews do not execute arbitrary macros or programs.
- Use a single provider for subfig/subfigure/subcaption, footnote/footnotehyper, datetime/datetime2, floatrow/float and xsim/exsheets. The argument editor also avoids conflicting keyval/xkeyval and Euler alphabet providers. It does not diagnose every package interaction or infer the interface of a local replacement style.
- Projects can include literal import paths, datatool CSV files, PGF table files and moreverb listing inputs. Supply the files under their authored relative paths. Dynamic filenames, remote files and generated resources require a prepared project. No shell commands are enabled.

- The [49 editable preview examples](PACKAGE_CHALLENGES.md#editable-previews-for-49-extension-cases) list the fields and limits of the browser renderer. **Edit Contents** edits literal fields by their position inside one object. Changing the second of three repeated labels leaves both other labels untouched.
- Simple integer arithmetic with an immediate matching read, literal repetitions and English dictionary lookups can produce inline results. A local command definition, a language override or unsupported operands can prevent a preview. For a literal CSV load followed by a matching row count, attach the file first. The browser accepts a rectangular numeric table with simple column names.

## Evidence

See the [package audit](PACKAGE_CHALLENGES.md) for combination cases, observed source fallbacks and unverified behavior. The `\DTLread` form requires datatool 3. The listed xstring commands have no star modifier.

[Authored examples](../tests/fixtures/package-extension.mjs) give the body, options, prerequisites and expected PDF text per row. The last column records an explicit prerequisite or attachment in those examples. The engines also require the transitive packages and font files installed by the TeX distribution. These examples use article. They do not cover every class, option or dependency version.

- `node --test tests/package-extension.test.mjs` checks registration, grouped loads, exact LF and CRLF round trips, provider conflicts, argument splices, inline labels and native attachment bytes. Signature checks use synthetic arguments and do not run TeX.
- After the web build, `node tests/package-extension-browser.cjs` exercises the chooser, literal settings and a printable string operation, then edits neighboring text, undoes, redoes, switches views, saves and reopens each example in both editor profiles. `node tests/package-support-browser.cjs` covers downloaded ZIP contents.
- `node tests/package-extension-native.mjs` runs XeLaTeX and LuaLaTeX independently for a single document and an included chapter per package. It checks PDF text with pdftotext, selected coordinates for margin notes, line numbers, tabs and indentation, and embedded font names with pdffonts. Pass package names to run a subset. These are independent engine checks. They do not certify application-native rtex PDF export or visual parity.

## Interfaces

| Package | Literal argument forms | Preamble fields or option presets | Example prerequisites |
| --- | --- | --- | --- |
| `afterpage` | `\afterpage m` | — | — |
| `aliascnt` | `\newaliascnt m m`, `\aliascntresetthe m` | `\newaliascnt` | — |
| `alphalph` | `\alphalph m`, `\AlphAlph m` | — | — |
| `amsxtra` | `\accentedsymbol m m` | `\accentedsymbol` | — |
| `beramono` | — | `scaled=0.9` | `\usepackage[T1]{fontenc}` |
| `bicaption` | `\bicaption o m o m` | — | — |
| `bigstrut` | `\bigstrut o` | — | — |
| `blkarray` | `\begin{blockarray} o m` | — | — |
| `bussproofs` | `\AxiomC m`, `\UnaryInfC m`, `\BinaryInfC m`, `\TrinaryInfC m`, `\LeftLabel m`, `\RightLabel m` | — | — |
| `calculator` | `\MULTIPLY m m m`, `\SQUAREROOT m m`, `\ADD m m m`, `\SUBTRACT m m m`, `\DIVIDE m m m` | — | — |
| `changepage` | `\begin{adjustwidth} m m`, `\begin{adjustwidth*} m m` | — | — |
| `chngcntr` | `\counterwithin s m m`, `\counterwithout s m m` | `\counterwithin`, `\counterwithout` | — |
| `collectbox` | `\collectbox o m o m` | — | — |
| `contour` | `\contour o m m`, `\contourlength m` | `\contourlength` | `\usepackage{color}` |
| `datatool` | `\DTLread o m`, `\DTLloadrawdb o m m`, `\DTLloaddb o m m`, `\DTLrowcount m` | — | `data.csv` |
| `datetime` | `\formatdate m m m`, `\formattime m m m` | — | — |
| `datetime2` | `\DTMdate m`, `\DTMtime m`, `\DTMsavedate m m`, `\DTMusedate m`, `\DTMfetchyear m`, `\DTMdisplaydate m m m m` | `\DTMsavedate` | — |
| `dirtree` | `\dirtree m` | — | — |
| `endnotes` | `\endnote o m`, `\endnotetext o m`, `\endnotemark o`, `\addtoendnotes m` | — | — |
| `eso-pic` | `\AddToShipoutPictureFG s m`, `\AddToShipoutPictureBG s m`, `\AtPageCenter m` | — | — |
| `eulervm` | — | `euler-digits` | — |
| `euscript` | `\EuScript m` | — | — |
| `everypage` | `\AddEverypageHook m`, `\AddThispageHook m` | — | — |
| `exsheets` | `\begin{question} o o` | — | — |
| `floatrow` | `\ffigbox o o o m m`, `\ttabbox o o o m m`, `\fcapside o o o m m`, `\floatsetup o m` | `\floatsetup` | — |
| `fmtcount` | `\numberstringnum m o`, `\Numberstringnum m o`, `\ordinalnum m o`, `\ordinalstringnum m o`, `\binarynum m`, `\hexadecimalnum m` | — | — |
| `footnote` | `\makesavenoteenv o m` | `\makesavenoteenv` | — |
| `footnotebackref` | — | `numberlinked=true` | — |
| `footnotehyper` | `\makesavenoteenv o m` | `\makesavenoteenv` | `\usepackage{hyperref}` |
| `forest` | `\forestset m` | `\forestset` | — |
| `fp` | `\FPeval m m`, `\FPadd m m m`, `\FPprint m` | — | — |
| `hanging` | `\hangpara m m` | — | — |
| `helvet` | — | `scaled=0.92` | `\usepackage[T1]{fontenc}` |
| `hhline` | `\hhline m` | — | — |
| `hypcap` | — | `all` | `\usepackage{hyperref}` |
| `ifdraft` | `\ifdraft m m`, `\ifoptiondraft m m`, `\ifoptionfinal m m` | — | — |
| `import` | `\import s m m`, `\subimport s m m`, `\inputfrom s m m`, `\subinputfrom s m m`, `\includefrom s m m`, `\subincludefrom s m m` | — | `part/section.tex` |
| `inconsolata` | — | `scaled=0.9` | `\usepackage[T1]{fontenc}` |
| `isodate` | `\printdate m`, `\printdateTeX m` | — | — |
| `keyval` | `\setkeys m m` | — | — |
| `letterspace` | `\textls o m` | — | — |
| `lineno` | `\linenumbers o`, `\linelabel m`, `\modulolinenumbers o` | — | — |
| `marginnote` | `\marginnote o m o` | — | — |
| `mathpazo` | — | `slantedGreek` | `\usepackage[T1]{fontenc}` |
| `mdwlist` | `\suspend o m`, `\resume o m o` | — | — |
| `menukeys` | `\keys o m`, `\menu o m`, `\directory o m` | — | — |
| `mfirstuc` | `\makefirstuc m`, `\xmakefirstuc m`, `\emakefirstuc m`, `\capitalisewords m` | — | — |
| `moreverb` | `\verbatimtabinput o m`, `\listinginput o m m` | — | `code.txt` |
| `multido` | `\multido m m m` | — | — |
| `newfloat` | `\DeclareFloatingEnvironment o m o o` | `\DeclareFloatingEnvironment` | — |
| `newpxmath` | — | `upint` | — |
| `newpxtext` | — | `oldstyle` | — |
| `newtxmath` | — | `upint` | — |
| `newtxtext` | — | `oldstyle` | — |
| `ntheorem` | — | `thmmarks` | — |
| `numprint` | `\numprint o m` | — | — |
| `ocgx2` | `\begin{ocg} o m m m` | — | — |
| `pagecolor` | `\newpagecolor m` | — | — |
| `paralist` | `\begin{compactenum} o`, `\begin{asparaenum} o`, `\begin{inparaenum} o` | — | — |
| `pgf` | `\pgftext o m`, `\pgfpoint m m` | — | — |
| `pgfkeys` | `\pgfkeys m`, `\pgfkeysvalueof m`, `\pgfkeyssetvalue m m` | — | — |
| `pgfmath` | `\pgfmathparse m`, `\pgfmathtruncatemacro m m`, `\pgfmathprintnumber o m` | — | — |
| `pgfplotstable` | `\pgfplotstabletypeset o m` | — | `data.dat` |
| `preview` | — | `active`, `displaymath` | — |
| `refcount` | `\setrefcountdefault m`, `\getrefnumber m`, `\getpagerefnumber m`, `\setcounterref m m`, `\setcounterpageref m m` | — | — |
| `ruby` | `\ruby m m` | — | — |
| `scalefnt` | `\scalefont m` | — | — |
| `scrextend` | `\begin{addmargin} o m` | — | — |
| `scrlayer-scrpage` | — | `headsepline`, `footsepline` | — |
| `showkeys` | — | `notref` | — |
| `stackrel` | `\stackrel o m m`, `\stackbin o m m` | — | — |
| `subfig` | `\subfloat o o m` | — | — |
| `subfigure` | `\subfigure o o m`, `\subtable o o m` | — | — |
| `supertabular` | `\begin{supertabular} m` | — | — |
| `tablefootnote` | `\tablefootnote o m` | — | — |
| `tabto` | `\tabto s m`, `\TabPositions m`, `\NumTabs m` | — | — |
| `tasks` | `\begin{tasks} o d()` | — | — |
| `textcase` | `\MakeTextUppercase m`, `\MakeTextLowercase m`, `\NoCaseChange m` | — | — |
| `textpos` | — | `showboxes`, `absolute` | — |
| `tgheros` | — | `scale=0.95` | `\usepackage[T1]{fontenc}` |
| `tgpagella` | — | `scale=0.95` | `\usepackage[T1]{fontenc}` |
| `thm-restate` | `\begin{restatable} o m m` | — | `\usepackage{amsthm,thmtools}` |
| `thmbox` | `\begin{thmbox} o m` | — | — |
| `tikz-3dplot` | `\tdplotsetmaincoords m m` | — | `\usepackage{tikz}` |
| `titleps` | `\newpagestyle m o m`, `\renewpagestyle m o m` | `\newpagestyle`, `\renewpagestyle` | — |
| `titletoc` | `\titlecontents m o m m m m o` | `\titlecontents` | — |
| `titling` | `\pretitle m`, `\posttitle m`, `\preauthor m`, `\postauthor m`, `\predate m`, `\postdate m` | `\pretitle`, `\posttitle`, `\preauthor`, `\postauthor`, `\predate`, `\postdate` | — |
| `topcapt` | `\topcaption o m` | — | — |
| `totcount` | `\newtotcounter o m`, `\total m`, `\totvalue m`, `\regtotcounter o m` | `\regtotcounter` | — |
| `translations` | `\GetTranslation m`, `\GetTranslationFor m m` | — | — |
| `translator` | `\translate o m` | — | — |
| `trimclip` | `\trimbox s m m`, `\clipbox s m m` | — | — |
| `typearea` | — | `DIV=10`, `BCOR=5mm` | — |
| `varwidth` | `\begin{varwidth} o o o m` | — | — |
| `xfp` | `\fpeval m`, `\inteval m` | — | — |
| `xifthen` | `\ifthenelse m m m` | — | — |
| `xsim` | `\begin{exercise} o` | — | — |
| `xstring` | `\StrLeft m m o`, `\StrRight m m o`, `\StrGobbleLeft m m o`, `\StrGobbleRight m m o`, `\StrLen m o`, `\StrChar m m o`, `\StrCount m m o`, `\StrSubstitute o m m m o`, `\StrDel o m m o` | — | — |
| `zref-savepos` | `\zsavepos m`, `\zposx m`, `\zposy m` | — | — |
| `zref-user` | `\zref o m`, `\zlabel m` | — | — |
