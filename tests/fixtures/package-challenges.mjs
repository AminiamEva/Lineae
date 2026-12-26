// Package | body | PDF marker | remaining check | load options | prerequisite | setup
const cases=String.raw`
marginnote|Mark\marginnote[Odd]{Even}[4pt]|Even|Side selection and the final vertical offset need a layout check.
endnotes|Word\endnote[7]{Later}\theendnotes|Later|Printing and resetting the note list is separate from editing a mark.
tablefootnote|\begin{table}[h]Cell\tablefootnote[6]{Below}\end{table}|Below|An enclosing float can own the call. Check the footnote mark and destination.
lineno|\linenumbers[51]First\par\nolinenumbers Second|51|Stopping numbering and resuming it must retain the right paragraph scope.
fmtcount|\ordinalstringnum{21}|first|Ordinal words and locale rules extend beyond ordinal digits.
datetime2|\DTMsavedate{birthday}{2020-04-15}\DTMfetchyear{birthday}|2020|A saved date introduces state shared with later accessors.
datetime|\shortdate\formatdate{15}{4}{2020}|2020|A style switch changes later calls without changing their arguments.
isodate|\printdate{2020-04-15}|2020|The same input uses a different output convention with English date order.|english
textcase|\MakeTextUppercase{ab\NoCaseChange{cd}}|ABcd|Nested exemptions cannot be handled by uppercasing the entire token list.
mfirstuc|\capitalisewords{blue moon}|BlueMoon|Capitalizing words depends on exclusions and token boundaries.
xstring|\StrSubstitute[2]{banana}{a}{X}|bXnXna|A leading replacement count is distinct from a trailing result assignment.
xfp|\fpeval{round(10/3,2)}|3.33|Functions and rounding require expression semantics.
fp|\FPadd{\result}{2}{5}\FPprint{\result}|7|An assignment is consumed by a later command.
calculator|\SQUAREROOT{81}{\result}\result|9|Square root has a different number of inputs from binary arithmetic.
numprint|\numprint[kg]{1234}|kg|Unit spacing and digit grouping are separate from the literal value.
xifthen|\ifthenelse{\isodd{3}}{Odd}{Even}|Odd|Choosing a branch can suppress arbitrary TeX.
ifdraft|\ifoptionfinal{Explicit}{Implicit}|Implicit|An explicit final option differs from implicit non-draft mode.
refcount|\setrefcountdefault{37}\getpagerefnumber{absent}|37|The fallback is state, not the reference key.
totcount|\newtotcounter{score}\setcounter{score}{17}\total{score}|17|A total can depend on a previous run and a counter created in the body.
zref-user|\section{Heading}\zlabel{key}Page\zref[page]{key}|Page1|The page property is independent of the section number.
zref-savepos|\zsavepos{point}X\ifnum\zposx{point}>0 Found\fi|Found|Position registers need shipout and a second run.
stackrel|$a\stackrel[8]{7}{=}b$|8|The lower annotation is inside a math owner. Glyph presence does not verify stacking.
translations|\GetTranslationFor{English}{Welcome}|Hello|Language-specific lookup depends on earlier definitions.|||\DeclareTranslation{English}{Welcome}{Hello}
translator|\translate[to=English]{Welcome}|Hello|The language override can change which dictionary wins.|||\deftranslation[to=English]{Welcome}{Hello}
contour|\contour[8]{red}{Outline}|Outline|Copy count, stroke and color cannot be inferred from extracted text.||\usepackage{color}
menukeys|\menu[>]{File>Open}|Open|A custom separator affects the number of menu elements.
ruby|\ruby{Base}{Reading}|Reading|The reading must be above the base. Extraction alone does not establish it.
scalefnt|{\scalefont{1.4}Large}Small|Large|A local scale must end at the closing brace.
letterspace|\textls[180]{Wide}|Wide|Tracking changes distances between glyphs.
hanging|\begin{hangparas}{2em}{1}Wrapped\end{hangparas}|Wrapped|Environment scope differs from the single paragraph declaration.
tabto|\TabPositions{2cm,4cm}Left\tab Right|Right|The next tab depends on the active stop list.
trimclip|\clipbox{1pt 0pt 1pt 0pt}{Clip}|Clip|Clipping changes the painted region even when text extraction is unchanged.
collectbox|\collectbox{\fbox{\BOXCONTENT}}{Framed}|Framed|A box token in the callback refers to material collected later.
afterpage|\afterpage{Deferred}\newpage Now|Deferred|Page order and the insertion point need checking across a forced break.
eso-pic|\AddToShipoutPictureFG*{\AtPageLowerLeft{\raisebox{2cm}{Corner}}}Body|Corner|The star limits the overlay to one page.
everypage|\AddThispageHook{Once}Body\newpage Next|Once|A current-page hook must not leak onto the next page.
pagecolor|\newpagecolor{white}\restorepagecolor Restored|Restored|Restoring the prior color depends on page state.
multido|\multido{\i=2+3}{3}{\i\space}|258|Loop variable expansion and repeated output differ from a static label.
dirtree|\dirtree{.1 Root. .2 Parent. .3 Leaf. }|Leaf|Dot levels and indentation encode tree structure.
pgfmath|\pgfmathtruncatemacro{\result}{11/2}\result|5|Truncation and assignment are independent of expression entry.
pgf|\begin{pgfpicture}\pgftext[at={\pgfpoint{1cm}{2cm}}]{Placed}\end{pgfpicture}|Placed|Node coordinates require a picture context.
pgfkeys|\pgfkeys{/key/.initial=Old,/key=New}\pgfkeysvalueof{/key}|New|Repeated keys override earlier values in order.
keyval|\setkeys{demo}{word={Left,Right}}\result|Left,Right|A comma inside braces is data. A key definition can execute arbitrary code.|||\makeatletter\define@key{demo}{word}{\def\result{#1}}\makeatother
tikz-3dplot|\tdplotsetmaincoords{40}{120}\tdplotmainphi|120|Reading the azimuth does not test the projection matrix.||\usepackage{tikz}
pgfplotstable|\pgfplotstabletypeset[col sep=comma,columns={Y}]{data.csv}|43|Selecting a column changes which values should be visible.
datatool|\DTLread[name=scores,format=csv]{data.csv}\DTLrowcount{scores}\DTLloadrawdb{raw}{data.csv}Rows\DTLrowcount{raw}|2Rows2|The version 3 reader takes its database name from options. Check project files separately.
import|\import{part/}{section.tex}|Included|An explicit suffix must survive import and export. Nested relative graphics need their own check.
moreverb|\listinginput[1]{8}{code.txt}|Literal|The starting number differs from the numbering interval.
subfig|\begin{figure}[h]\subfloat[Short][Long]{Wide object}\caption{Plate}\end{figure}|Long|A list entry and visible subcaption share one call inside a figure.
subfigure|\begin{table}[h]\subtable[Short][Long]{Wide object}\caption{Plate}\end{table}|Long|The second caption belongs to a subtable inside the outer table.
floatrow|\begin{table}[h]\ttabbox{\caption{Top}}{Data}\end{table}|Top|Caption position depends on box type and argument order.
topcapt|\begin{table}[h]\topcaption[Short]{Long}Cell\end{table}|Long|The short caption belongs in the list of tables.
bicaption|\begin{figure}[h]Plot\bicaption[One]{First}[Two]{Second}\end{figure}|Second|Both titles have independent optional short forms.
bigstrut|\begin{tabular}{c}Cell\bigstrut[b]\end{tabular}|Cell|A bottom strut changes depth without printing text.
hhline|\begin{tabular}{cc}A&B\\\hhline{=-}C&D\end{tabular}|CD|Mixed single and double rules need a visual check.
supertabular|\tablehead{Header\\}\begin{supertabular}{l}Row\\\end{supertabular}|Header|A repeated header is configured outside the table.
blkarray|\begin{blockarray}{cc}\begin{block}{(cc)}A&B\\\end{block}\end{blockarray}|A|Delimiter shape and nested blocks are separate from column letters.
varwidth|\begin{varwidth}[t]{3cm}Top\\Bottom\end{varwidth}|Bottom|The vertical anchor affects the surrounding baseline.
changepage|\begin{adjustwidth*}{1cm}{2cm}Mirror\end{adjustwidth*}|Mirror|The starred form changes behavior on even pages.
paralist|\begin{inparaenum}[(a)]\item One\item Two\end{inparaenum}|(b)Two|An inline list must retain its numbering and paragraph flow.
tasks|\begin{tasks}[label=Item](2)\task One\task Two\end{tasks}|Two|The parenthesized column count is outside the bracketed options field.
xsim|\begin{exercise}Task\end{exercise}\begin{solution}Answer\end{solution}\printsolutions|Answer|Deferred solutions are paired to exercises.
exsheets|\begin{question}[name=Quiz][5]Task\end{question}|Quiz|The points slot and question properties have different grammars.
thm-restate|\begin{restatable}{claim}{myclaim}Initial\end{restatable}\myclaim*|Initial|A generated starred command can repeat the theorem. Check numbering as well as the repetition.||\usepackage{amsthm,thmtools}|\newtheorem{claim}{Claim}
thmbox|\begin{thmbox}[S]{Small}Body\end{thmbox}|Small|Border style is independent of the title.
ocgx2|\begin{ocg}{Hidden}{layer}{0}Secret\end{ocg}\switchocg{layer}{Toggle}|Toggle|An initially hidden layer can still be present in extracted PDF text.
forest|\begin{forest}for tree={draw}[Parent[Left][Right]]\end{forest}|Right|The bracket grammar and edges are outside the forestset argument.
bussproofs|\begin{prooftree}\AxiomC{A}\AxiomC{B}\BinaryInfC{Together}\end{prooftree}|Together|Two premises must share an inference bar.
mdwlist|\begin{enumerate*}\item First\end{enumerate*}|First|A starred compact list does not use the suspend and resume fields.
textpos|\begin{textblock*}{4cm}(1cm,2cm)Absolute\end{textblock*}|Absolute|Physical coordinates differ from the unstarred grid.
alphalph|\AlphAlph{\numexpr26+2\relax}|AB|A numeric expression is outside the decimal literal preview.
preview|\begin{preview}Inside\end{preview}Outside|Inside|Excluding the outside text does not verify crop dimensions.|active,tightpage
typearea|\recalctypearea Reflow|Reflow|Recalculating the type area changes geometry after the load.|DIV=11
scrlayer-scrpage|Body|Outer|Even and odd running heads are distinct from a rule preset.|headsepline||\ohead{Outer}\pagestyle{scrheadings}
scrextend|\begin{addmargin}[1em]{3em}Unequal\end{addmargin}|Unequal|The left and right margins differ.
ntheorem|\begin{claim}[Extra]Statement\end{claim}|Extra|The optional note and theorem style affect the heading.|thmmarks||\newtheorem{claim}{Claim}
footnotebackref|Text\footnote{Linked}|Linked|A printed footnote does not prove its PDF backlink target.|numberlinked=false
footnote|\begin{savenotes}Text\footnote{First}\footnote{Second}\end{savenotes}|Second|Multiple saved marks need matching deferred notes.
footnotehyper|\begin{savenotes}Text\footnote{Linked}\end{savenotes}|Linked|Deferred hyperlinked notes require destination checks.||\usepackage{hyperref}
hypcap|\begin{figure}[h]\capstart Image\caption{Target}\end{figure}|Target|Caption text does not prove the anchor is at the float start.||\usepackage{hyperref}
showkeys|\section{Title}\label{visible}|visible|The label position and color depend on key display settings.|notcite
aliascnt|\newaliascnt{twin}{section}\stepcounter{twin}\arabic{section}|1|A shared counter is mutable through either alias.
chngcntr|\counterwithin*{figure}{section}\stepcounter{figure}\section{Title}\thefigure|0|The star preserves formatting while changing the reset relation.
titling|\maketitle|Prefix|A title hook changes output without changing the title string.|||\title{Heading}\author{Author}\date{}\pretitle{\begin{center}Prefix }\posttitle{\end{center}}
titleps|\pagestyle{mine}Body|Footer|A footer definition is nested in a page style.|||\newpagestyle{mine}{\setfoot{}{Footer}{}}
titletoc|\tableofcontents\section{Chapter}|Unit|The numbered entry depends on the contents file from the prior pass.|||\titlecontents{section}[1em]{}{Unit }{}{}
newfloat|\begin{scheme}[h]Diagram\caption{Result}\end{scheme}|Chart|A declaration creates a new environment with its own caption name.|||\DeclareFloatingEnvironment[name=Chart]{scheme}
euscript|$\mathcal{AB}$ Script|Script|An alphabet option redirects a different command. The text marker only checks survival.|mathcal
amsxtra|$\myaccent$ Accent|Accent|A generated math symbol needs a glyph check. The text marker only checks survival.|||\accentedsymbol{\myaccent}{\tilde{y}}
mathpazo|Palatino $\Gamma$|Palatino|The ordinary and slanted uppercase Greek shapes need comparison.||\usepackage[T1]{fontenc}
helvet|\textsf{Narrow}|Narrow|A family match cannot verify the requested scale.|scaled=0.8|\usepackage[T1]{fontenc}
newtxtext|Times 246|Times|Old-style and lining figures can share text extraction.
newpxtext|Palatino 246|Palatino|Numeral shape requires a glyph comparison.
newtxmath|$\int x\,dx$ Integral|Integral|A math font match does not check integral slant.|upint
newpxmath|$\int x\,dx$ Integral|Integral|The integral and variables may use different fonts.|upint
inconsolata|\texttt{Mono}|Mono|Typewriter font selection and scaling are separate.|scaled=0.8|\usepackage[T1]{fontenc}
tgpagella|Scaled|Scaled|Verify the glyph size in addition to the family name.|scale=0.85|\usepackage[T1]{fontenc}
tgheros|\textsf{Scaled}|Scaled|Check sans-serif scaling inside a scoped switch.|scale=0.8|\usepackage[T1]{fontenc}
beramono|\texttt{Scaled}|Scaled|Verify the resulting fixed pitch at the selected scale.|scaled=0.8|\usepackage[T1]{fontenc}
eulervm|$123+x$ Euler|Euler|A variable can use Euler while digits still use another family.
amsmath|$\substack{a\\b}$|b|Stacked limits need alignment and line-break checks inside math.
amssymb|$a\varnothing b$|b|Neighboring letters do not verify the empty-set glyph.
amsthm|\begin{proof}[Sketch]Argument\end{proof}|Sketch|The optional heading and end mark have separate owners.
amsfonts|$\mathbb{R}$ Space|Space|Check the embedded alphabet and glyph, not just neighboring text.
mathtools|\DeclarePairedDelimiter{\abs}{\lvert}{\rvert}$\abs*{x}$|x|A generated starred delimiter depends on the declaration.
unicode-math|$\symbf{A}$ Bold|Bold|A font range override can change the chosen alphabet.
bm|$\bm{x}$ Vector|Vector|Weight cannot be inferred from text extraction.
mathrsfs|$\mathscr{F}$ Script|Script|A calligraphic fallback can have different glyphs.
slashed|$\slashed{p}$ Momentum|Momentum|Stroke placement depends on the actual base glyph.
siunitx|\qtyrange[range-phrase={ to }]{2}{4}{\metre}|2mto4m|A range with local settings is not a single quantity.
physics|$\dv[2]{f}{x}$ Order|Order|Check derivative order and fraction structure inside math.
empheq|\begin{empheq}[box=\fbox]{equation}x=42\end{empheq}|42|An equation and the frame surrounding it have separate semantics.
thmtools|\begin{claim}[Note]Statement\end{claim}|Note|The environment comes from a declaration with keys.||\usepackage{amsthm}|\declaretheorem[name=Claim]{claim}
geometry|\newgeometry{left=5cm}Shift\restoregeometry Normal|Shift|Mid-document geometry changes can force new pages.
fancyhdr|Body|Runner|A page style defined separately may set different odd and even heads.|||\fancypagestyle{mine}{\fancyhf{}\fancyhead[C]{Runner}}\pagestyle{mine}
setspace|\begin{spacing}{1.6}First\\Second\end{spacing}|Second|Line spacing must be scoped to the environment.
titlesec|\section{Heading}|Custom|The display shape and numbered label depend on the preamble format.|||\titleformat{\section}[display]{\large}{Custom}{1em}{}
multicol|\begin{multicols}{2}Left\columnbreak Right\end{multicols}|Right|Check forced column breaks and reading order.
tocloft|\tableofcontents\section{Title}|Prefix|The prefix is produced when reading the contents file.|||\renewcommand{\cftsecpresnum}{Prefix}
footmisc|Text\footnote{One}\footnote{Two}|Two|Multiple adjacent marks have special separators.|multiple
parskip|First\par Second|Second|Vertical glue needs coordinate checks.|skip=12pt
fontspec|\newfontfamily\demo{Latin Modern Sans}{\demo Sans}|Sans|A named family creates a new switch with local scope.
ctex|\section{Heading}|Heading|A Latin heading does not validate CJK punctuation or line breaking.|fontset=none
babel|\foreignlanguage{english}{English}|English|A language scope changes hyphenation independently of visible text.|english
polyglossia|\textenglish{Scoped}|Scoped|Language commands are created by the chosen language.|||\setdefaultlanguage{english}
microtype|\microtypesetup{protrusion=false}Sample|Sample|Protrusion differs by engine and line break.
xeCJK|Latin|Latin|Engine-specific loading and Chinese glyph coverage require separate checks.
fontenc|Caf\'e|Caf|Encoding can change the font or extraction of the accented character.|T1
graphicx|\rotatebox[origin=c]{90}{Turn}|Turn|A rotated box needs a transformed baseline and hit area.
float|\begin{figure}[H]Object\caption{Here}\end{figure}|Here|A nonfloating object must stay between its neighbors.
caption|\begin{figure}\caption*{Unnumbered}\end{figure}|Unnumbered|A starred caption must not step the counter.
subcaption|\begin{figure}\subcaptionbox{Small}{Object}\caption{Large}\end{figure}|Small|A command-based subcaption is distinct from a subfigure environment.
wrapfig|\begin{wraptable}[3]{r}{3cm}Cell\caption{Wrapped}\end{wraptable}Text|Wrapped|A wrapping table has a different counter and owner from a figure.
svg|\includesvg[inkscape=false]{figure}|VectorProof|Check prepared PDF and overlay together. No conversion is requested.|inkscape=false
adjustbox|\adjustbox{max width=1cm}{WideWord}|WideWord|A maximum constraint is conditional on natural width.
booktabs|\begin{tabular}{cc}A&B\\\cmidrule(lr){1-2}C&D\end{tabular}|CD|Trimmed partial rules need endpoint checks.
array|\begin{tabular}{>{\bfseries}l}Heavy\end{tabular}|Heavy|A column modifier changes cell styling without adding content.
tabularx|\begin{tabularx}{6cm}{XX}Left&Right\end{tabularx}|Right|Flexible widths require measuring both columns.
longtable|\begin{longtable}{l}Head\\\endhead Row\\\end{longtable}|Head|A single page does not exercise repeated heads.
multirow|\begin{tabular}{ll}\multirow{2}{*}{Span}&Top\\&Bottom\end{tabular}|Span|A vertical span occupies rows with empty placeholders.
makecell|\makecell[tl]{First\\Second}|Second|Cell-local breaks are distinct from row breaks.
threeparttable|\begin{threeparttable}\begin{tabular}{l}Cell\tnote{a}\end{tabular}\begin{tablenotes}\item[a] Note\end{tablenotes}\end{threeparttable}|Note|The marker and note body refer to one another across environments.
colortbl|\begin{tabular}{c}\cellcolor{red}Tint\end{tabular}|Tint|A colored background is invisible to text extraction.
xltabular|\begin{xltabular}{5cm}{X}Cell\\\end{xltabular}|Cell|Flexible width and multipage splitting interact.
tabularray|\begin{tblr}{colspec={XX}}\SetCell[c=2]{c}Span&\end{tblr}|Span|Cell span metadata and the following empty cell must stay consistent.
tikz|\tikz \node[draw]{Inline};|Inline|A semicolon closes the picture. A braced argument scanner cannot delimit it.
pgfplots|\begin{tikzpicture}\begin{axis}[title=Plot]\addplot coordinates {(0,0)(1,1)};\end{axis}\end{tikzpicture}|Plot|Axis transforms and plotted coordinates need geometry checks.
circuitikz|\begin{circuitikz}\draw (0,0) to[R,l=Load] (2,0);\end{circuitikz}|Load|A resistor symbol is distinct from its label.
tikz-cd|\begin{tikzcd}A\arrow[r,"f"]&B\end{tikzcd}|B|A quoted arrow label and arrow direction are independent.
chemfig|\chemfig{H-O-H}|O|Bond angles and lengths are not tested by atom text.
mhchem|\ce{2H2 + O2 -> 2H2O}|H|Coefficients, subscripts and reaction arrows need separate checks.|version=4
hyperref|\href{https://example.org/a}{Link}|Link|The PDF link target is separate from its visible text.
cleveref|\section{Heading}\label{key}\Cref{key}|Section|The reference prefix depends on the label type and another pass.
biblatex|\autocite[See][4]{absent}|absent|A missing-key fallback is not a resolved citation. No Biber run is implied.
natbib|\citet[see][p.~4]{absent}|?|A question mark documents an unresolved citation only.
xurl|\url{https://example.org/longpath}|longpath|Line break opportunities are invisible in a short URL.
bookmark|\bookmark[page=1]{Outline}Body|Body|The outline is in PDF metadata, outside the page text.
xr|External \ref{other-target}|External17|Literal prefix and auxiliary file. External hyperlink destinations remain unverified.|||\externaldocument[other-]{book}
csquotes|\enquote{Outer \enquote{Inner}}|Inner|Nested quotation levels need locale-specific marks.
cite|\cite{missing}|?|An unresolved citation does not test sorting or compression.
listings|\lstinline!a+b!|a+b|An arbitrary delimiter replaces the usual argument braces.
minted|Prepared|Prepared|A frozen-cache load does not prove a cache hit or syntax coloring.|frozencache
algorithm2e|\begin{algorithm}\KwData{Input}\caption{Procedure}\end{algorithm}|Input|Keywords and line numbering depend on the algorithm dialect.
algorithmicx|\begin{algorithmic}[1]\State Step\end{algorithmic}|Step|The available commands depend on the active layout.
algorithm|\begin{algorithm}\caption{Method}Body\end{algorithm}|Method|A float caption does not imply a pseudocode grammar.
algpseudocode|\begin{algorithmic}\If{Ready}\State Run\EndIf\end{algorithmic}|Run|Branch nesting and indentation depend on the active dialect.
fancyvrb|\Verb!a+b!|a+b|Verbatim delimiters can contain tokens that normal TeX parsing would execute.
makeidx|Word\index{Main!Sub@Shown}|Word|A sort key and display value need an index processor. No index is generated here.
appendix|\begin{appendices}\section{Extra}\end{appendices}|Extra|Numbering depends on class and enclosing appendix scope.
imakeidx|Word\index[terms]{Entry}|Word|A named destination requires a separate index file and processor.|||\makeindex[name=terms,noautomatic]
glossaries|\gls{term}|Term|A first use can differ from later uses and from a generated glossary.|||\newglossaryentry{term}{name=Term,description=Meaning}
nomencl|Word\nomenclature{X}{Unknown}|Word|A body marker cannot establish nomenclature generation.
xcolor|\textcolor{red!50!blue}{Mix}|Mix|Color mixing and actual painted color need separate checks.
enumitem|\begin{enumerate}[start=5,label=(\arabic*)]\item Step\end{enumerate}|(5)Step|The start value modifies the visible label.
tcolorbox|\begin{tcolorbox}[title=Box]Upper\tcblower Lower\end{tcolorbox}|Lower|The lower part has an independent style and visibility.
mdframed|\begin{mdframed}[frametitle=Box]Inner\end{mdframed}|Box|A titled frame can split across pages.
ulem|\uwave{Wave}|Wave|The glyphs alone cannot prove a wavy underline.|normalem
pdfpages|\includepdf[pages=2]{pages.pdf}|SelectedPage|Only page two should appear. Rotation and page composition remain unverified.
xparse|\demo*{Input}|StarInput|A boolean star changes the expansion of a declared command.|||\NewDocumentCommand{\demo}{s m}{\IfBooleanT{#1}{Star}#2}
etoolbox|\ifboolexpr{test {\ifstrequal{a}{a}}}{True}{False}|True|Boolean expressions can combine multiple tests.
`;
export const challenges=cases.trim().split('\n').map(line=>{
  const [name,body,expected,limit,options='',before='',setup='']=line.split('|');
  return {name,body,expected,limit,options,before,setup};
});

export const frozenMinted={name:'minted',body:'\\mintinline{python}{return 42}',expected:'return42',
  options:'frozencache,cachedir=frozen',before:'',setup:''};
