// Representative authored uses of the common and specialized packages.
export const commonPackageSpecimens = {
  "fr-fancy": {
    "before": "\\usepackage{floatrow}",
    "body": "\\wshadowbox{Figure text}"
  },
  "fancyvrb-ex": {
    "body": "\\begin{Example}\n\\textbf{Example}\n\\end{Example}\n\n\\begin{CenterExample}\n\\emph{Centered}\n\\end{CenterExample}\n\n\\begin{SideBySideExample}\nSide by side\n\\end{SideBySideExample}"
  },
  "contract": {
    "body": "\\begin{contract}\n\\Clause[title={Scope},number=1]\nTerms of use.\n\n\\SubClause[title={Details}]\nDetails of the example.\n\\end{contract}"
  },
  "orcidlink": {
    "body": "A. Author \\orcidlink{0000-0000-0000-0001}\n\n\\orcidlinkc{0000-0000-0000-0001} \\orcidlinkf{0000-0000-0000-0001}\n\n\\orcidlinki{Example}{0000-0000-0000-0001} \\orcidlinkX{Left}{0000-0000-0000-0001}{Right}\n\n\\orcidlogo"
  },
  "mathtext": {
    "setup": "\\usepackage[T1]{fontenc}\n\\DeclareTextMathSymbol{\\exampleletter}{T1}{\\mathalpha}{operators}{65}",
    "body": "Text \\exampleletter{} and formula $\\exampleletter+x$."
  },
  "scalerel": {
    "body": "$\\scalerel*{X}{Y}+\\stretchrel{X}{Y}+\\scaleobj{2}{x}+\\scaleto{A}{12pt}+\\stretchto{B}{10pt}$\n\n$\\scaleleftright{(}{\\frac{a}{b}}{)}+\\stretchleftright{[}{x}{]}+\\hstretch{1.4}{h}+\\vstretch{1.2}{v}+\\ThisStyle{\\SavedStyle z}$"
  },
  "steinmetz": {
    "body": "$12\\phase[1]{30^{\\circ}}$"
  },
  "eurosym": {
    "opt": "right,official",
    "body": "Price \\EUR{12.50} and \\euro."
  },
  "hpstatement": {
    "opt": "date=2021-01-01",
    "body": "\\hpnumber{H200} \\hpstatement{H200}"
  },
  "mathdots": {
    "before": "\\usepackage{amsmath}",
    "body": "$\\dddot{x}+\\ddddot{y}+\\iddots+\\ddots+\\vdots$"
  },
  "mleftright": {
    "body": "$\\mleft(\\frac{a}{b}\\mright)$"
  },
  "autobreak": {
    "before": "\\usepackage{amsmath}",
    "body": "\\begin{align}\n\\begin{autobreak}\n\\sum_{i=0}^{n} a_i = b_1 + b_2 + b_3\n\\end{autobreak}\n\\end{align}"
  },
  "mathenv": {
    "body": "\\begin{spliteqn}\na = b \\\\\nc = d\n\\end{spliteqn}"
  },
  "old-arrows": {
    "before": "\\usepackage{amsmath}",
    "opt": "new",
    "body": "$A\\to B\\varto C\\longmapsto D$"
  },
  "fr-longtable": {
    "before": "\\usepackage{longtable,floatrow}",
    "body": "\\begin{longtable}{lr}\n\\caption{Readings}\\\\\nDay & Value\\\\\n\\endhead\nMon & 1\\\\\nTue & 2\\\\\n\\end{longtable}"
  },
  "minted2": {
    "opt": "draft",
    "body": "\\begin{minted}{python}\nx = 1\n\\end{minted}"
  },
  "calrsfs": {
    "body": "$\\mathcal{A}+\\mathrsfs{B}$"
  },
  "dutchcal": {
    "body": "$\\mathcal{A}+\\mathbcal{B}$"
  },
  "MnSymbol": {
    "body": "$\\mathcal{A}+\\sum_{i=1}^n i+\\medsquare$"
  },
  "hieroglf": {
    "body": "\\HA\\He"
  },
  "dingbat": {
    "body": "\\eye\\checkmark"
  },
  "phaistos": {
    "body": "\\PHpedestrian\\PHcat"
  },
  "ifsym": {
    "opt": "misc,weather",
    "body": "\\Telephone\\Cloud\\Cube{3}"
  },
  "authblk": {
    "setup": "\\title{Atlas}\\author[1]{A. Author}\\affil[1]{Department of Geometry}",
    "body": "\\maketitle"
  },
  "upquote": {
    "body": "\\verb|'a' `b`|"
  },
  "gensymb": {
    "body": "$25\\celsius, 60\\degree, 4\\ohm$"
  },
  "dsfont": {
    "body": "$\\mathds{R}$"
  },
  "relsize": {
    "body": "\\textlarger[2]{Large} and \\textsmaller{small}. $\\mathlarger{X}$\\textscale{1.1}{ABC} $\\mathsmaller{y}$"
  },
  "wasysym": {
    "body": "$\\male\\female$"
  },
  "extarrows": {
    "body": "$a\\xlongequal[b]{a}b\\xLongleftrightarrow{f}c\\xlongleftrightarrow{f}d\\xLeftrightarrow{f}e\\xleftrightarrow{f}f\\xLongleftarrow{f}g\\xLongrightarrow{f}h\\xlongleftarrow{f}i\\xlongrightarrow{f}j$"
  },
  "yhmath": {
    "body": "$\\wideparen{ABC}+\\widering{AB}$",
    "before": "\\usepackage{amsmath}"
  },
  "colonequals": {
    "body": "$A\\colonequals B$"
  },
  "mathbbol": {
    "body": "$\\mathbb{R}$"
  },
  "units": {
    "body": "\\unit[6]{m}, \\unitfrac[3]{m}{s}."
  },
  "upgreek": {
    "body": "$\\upalpha+\\upbeta$"
  },
  "mathalfa": {
    "opt": "cal=cm",
    "body": "$\\mathcal{F}$"
  },
  "polynom": {
    "setup": "\\polyset{vars=Xx,style=A,stage=3,showbase=middle,showvar=true,showmiddlerow=true,tutor=true,equalcolwidths=true,arraycolsep=4pt}",
    "body": "\\polylongdiv{x^2-1}{x-1}\n\n\\polyhornerscheme[x=2]{x^2+1}\n\n\\polyprint{x-1}, \\polyfactorize{x^2-1}"
  },
  "sansmath": {
    "body": "{\\sansmath $x+y$}"
  },
  "tensor": {
    "body": "$\\tensor{T}{^a_b}$ and $T\\indices{^a_b}$. \\nuclide[14][6]{C}"
  },
  "bbold": {
    "body": "$\\mathbb{R}$\\textbb{ABC}"
  },
  "faktor": {
    "body": "$\\faktor{A}{B},\\faktor[\\mathrm]{G}{H}$",
    "before": "\\usepackage{amssymb}"
  },
  "mathalpha": {
    "opt": "cal=cm",
    "body": "$\\mathcal{F}$"
  },
  "esint": {
    "body": "$\\oiint_S f$"
  },
  "skull": {
    "body": "$\\skull$"
  },
  "mathabx": {
    "body": "$a\\boxplus b$"
  },
  "pbsi": {
    "body": "{\\bsifamily Script}"
  },
  "cmll": {
    "body": "$a\\parr b$"
  },
  "rsphrase": {
    "body": "\\rsphrase{R1}"
  },
  "acro": {
    "setup": "\\DeclareAcronym{cpu}{short={CPU},long={central processing unit}}",
    "body": "\\ac{cpu}."
  },
  "glossaries-extra": {
    "setup": "\\newabbreviation{api}{API}{application programming interface}",
    "body": "\\gls{api}."
  },
  "amsfonts": {
    "body": "$\\mathbb{Q}\\subset\\mathbb{R}$\n\n$\\mathfrak{a}+\\mathbb{A}+\\mathfrak{b}$"
  },
  "slashed": {
    "body": "$\\slashed{p}+m$"
  },
  "physics": {
    "body": "$\\dv{x^2}{x}+\\norm{v}+\\braket{a}{b}$"
  },
  "algorithmicx": {
    "setup": "\\algnewcommand\\Step[1]{\\State #1}",
    "body": "\\begin{algorithmic}\\Step{Set $x=1$.}\\end{algorithmic}"
  },
  "mdframed": {
    "body": "\\begin{mdframed}[linewidth=1pt]Note.\\end{mdframed}"
  },
  "ulem": {
    "opt": "normalem",
    "body": "\\uline{First} \\uuline{Second} \\sout{Old} \\uwave{Wave}.\n\n\\uline{A} \\uuline{B} \\uwave{C} \\sout{D} \\xout{E} \\dotuline{F} \\dashuline{G}."
  },
  "xparse": {
    "setup": "\\NewDocumentCommand{\\showpair}{O{x} m}{#1 and #2}\n\\NewDocumentCommand{\\vectorpair}{t! D<>{z} r() +m}{\\IfBooleanT{#1}{!}#2/#3/#4}\n\\NewDocumentEnvironment{axisnote}{d<> R(){origin}}{#2: }{.}",
    "body": "\\showpair[y]{z}\n\n\\vectorpair!<a{>}b>(x(y)){abc}\n\n\\vectorpair(q){def}\n\n\\begin{axisnote}<dir>(abc)Text\\end{axisnote}"
  },
  "etoolbox": {
    "setup": "\\newtoggle{draft}\\toggletrue{draft}",
    "body": "\\iftoggle{draft}{Draft}{Final}"
  },
  "inputenc": {
    "opt": "utf8",
    "body": "UTF-8 text."
  },
  "color": {
    "body": "\\textcolor{red}{Red}.\n\n\\textcolor{red}{A} \\colorbox{white}{X} \\fcolorbox[gray]{0}{1}{Label}."
  },
  "url": {
    "body": "\\url{https://example.org/}"
  },
  "lmodern": {
    "body": "Latin Modern text."
  },
  "enumerate": {
    "body": "\\begin{enumerate}[(i)]\\item First\\item Second\\end{enumerate}"
  },
  "comment": {
    "body": "Shown.\n\\begin{comment}\nHidden.\n\\end{comment}\nEnd."
  },
  "lipsum": {
    "body": "\\lipsum[1][1-2]"
  },
  "braket": {
    "body": "$\\bra{a}\\ket{b}+\\Braket{x|y}$\n$\\bra{a}\\ket{b}\\braket{a|b}\\Bra{x}\\Ket{y}\\Braket{x|y}\\set{a}\\Set{a|a>0}$"
  },
  "verbatim": {
    "body": "\\begin{verbatim}\n% literal\n\\end{verbatim}"
  },
  "amscd": {
    "before": "\\usepackage{amsmath}",
    "body": "\\[\\begin{CD}A @>>> B \\\\ @VVV @VVV \\\\ C @>>> D\\end{CD}\\]"
  },
  "framed": {
    "body": "\\begin{framed}A frame.\\end{framed}"
  },
  "needspace": {
    "body": "\\Needspace{3\\baselineskip}Heading."
  },
  "textcomp": {
    "body": "\\textdegree{} and \\textmu{}."
  },
  "stmaryrd": {
    "body": "$\\llbracket x\\rrbracket$"
  },
  "blindtext": {
    "body": "\\blindtext[1]"
  },
  "calc": {
    "setup": "\\setlength{\\parindent}{1cm + 2pt}",
    "body": "Indented."
  },
  "hologo": {
    "body": "\\hologo{LaTeX}"
  },
  "bbm": {
    "body": "$\\mathbbm{1}$"
  },
  "ifthen": {
    "body": "\\ifthenelse{\\equal{a}{a}}{Yes}{No}"
  },
  "latexsym": {
    "body": "$\\Box\\Diamond$"
  },
  "fullpage": {
    "body": "Wider text."
  },
  "pifont": {
    "body": "\\ding{51}"
  },
  "xspace": {
    "setup": "\\newcommand{\\brand}{Lineae\\xspace}",
    "body": "\\brand text."
  },
  "ragged2e": {
    "body": "\\RaggedRight Short paragraph."
  },
  "todonotes": {
    "body": "Text.\\todo[inline]{Check the proof.}"
  },
  "nicefrac": {
    "body": "$\\nicefrac{1}{2}$"
  },
  "rotating": {
    "body": "\\begin{turn}{30}Rotated\\end{turn}"
  },
  "graphics": {
    "body": "\\rotatebox{45}{Text}"
  },
  "diagbox": {
    "body": "\\begin{tabular}{ll}\\diagbox{Row}{Column}&B\\\\A&1\\end{tabular}"
  },
  "nameref": {
    "body": "\\section{Named}\\label{sec:s}See \\nameref{sec:s}."
  },
  "placeins": {
    "body": "First.\\FloatBarrier Last."
  },
  "soul": {
    "body": "\\ul{Underlined} and \\st{old}."
  },
  "acronym": {
    "body": "\\begin{acronym}\\acro{API}{application programming interface}\\end{acronym}\\ac{API}."
  },
  "varioref": {
    "body": "\\section{Here}\\label{s}See \\vref{s}."
  },
  "cancel": {
    "body": "$\\cancel{x}+\\bcancel{y}$\n$\\cancel{x}+\\bcancel{y}+\\xcancel{z}+\\cancelto{0}{f(x)}$"
  },
  "xfrac": {
    "body": "\\sfrac{1}{2}"
  },
  "subfiles": {
    "body": "Parent document."
  },
  "amsmath": {
    "body": "\\begin{align}a&=1\\\\b&=2\\end{align}\n\n\\begin{align}\n X&=\\frac{1}{x}+\\dfrac{1}{2}+\\tfrac{1}{3}+\\binom nk+\\binom{3}{2}+\\dbinom{3}{2}+\\tbinom{4}{2}\\\\\n \\intertext{Continued fractions}\n Y&=\\cfrac[l]{1}{2}+\\genfrac{[}{]}{0pt}{}{a}{b}+\\overset{a}{b}+\\underset{u}{v}+\\sideset{_i}{^j}{\\sum}_{\\substack{a\\\\b}}\\\\\n Z&=\\boxed{x}\\xleftarrow[b]{a}Y\\xrightarrow[d]{c}T+\\operatorname*{lim}_{x\\to0}f\\tag*{A}\n\\end{align}"
  },
  "amssymb": {
    "body": "$\\varnothing\\subseteq\\mathbb{N}$"
  },
  "amsthm": {
    "setup": "\\newtheorem{claim}{Claim}",
    "body": "\\begin{claim}A claim.\\end{claim}\\begin{proof}A proof.\\end{proof}"
  },
  "mathtools": {
    "body": "\\[a\\coloneqq\\begin{dcases}x&x>0\\\\0&x=0\\end{dcases}\\]\n\n\\begin{align}\n x&=\\prescript{a}{b}{X}+\\overbracket{a}+\\underbracket{b}+\\mathllap{a}+\\mathclap{b}+\\mathrlap{c}+\\cramped{x^2}\\\\\n \\shortintertext{Series}\n \\Aboxed{y&=\\smashoperator[r]{\\sum_{k=1}^n}k}\n\\end{align}\n$a\\xleftrightarrow[u]{v}b$ $a\\xLeftarrow[u]{v}b$ $a\\xRightarrow[u]{v}b$ $a\\xLeftrightarrow[u]{v}b$ $a\\xrightharpoondown[u]{v}b$ $a\\xrightharpoonup[u]{v}b$ $a\\xleftharpoondown[u]{v}b$ $a\\xleftharpoonup[u]{v}b$ $a\\xleftrightharpoons[u]{v}b$ $a\\xrightleftharpoons[u]{v}b$ $a\\xlongrightarrow[u]{v}b$ $a\\xlongleftarrow[u]{v}b$ $a\\xhookleftarrow[u]{v}b$ $a\\xhookrightarrow[u]{v}b$ $a\\xmapsto[u]{v}b$ $a\\xLongrightarrow[u]{v}b$ $a\\xLongleftarrow[u]{v}b$"
  },
  "bm": {
    "body": "$\\bm{\\alpha}_i+\\bm{x}$\n\n$\\bm{x}+\\hm{y}+\\heavysymbol{a}+\\boldsymbol{b}$"
  },
  "empheq": {
    "body": "\\begin{empheq}[box=\\fbox]{align}a&=1\\\\b&=2\\end{empheq}"
  },
  "thmtools": {
    "before": "\\usepackage{amsthm}",
    "setup": "\\declaretheorem[name=Claim]{claim}",
    "body": "\\begin{claim}A numbered claim.\\end{claim}"
  },
  "mathrsfs": {
    "body": "$\\mathscr{A}\\neq\\mathcal{A}$"
  },
  "geometry": {
    "opt": "margin=24mm",
    "body": "A wider measure after the margin settings."
  },
  "fancyhdr": {
    "setup": "\\pagestyle{fancy}\\fancyhead[L]{Sample header}",
    "body": "Page with a configured header."
  },
  "enumitem": {
    "body": "\\begin{enumerate}[label=\\alph*)]\\item First\\item Second\\end{enumerate}"
  },
  "setspace": {
    "body": "\\begin{spacing}{1.5}Spaced paragraph.\\par Another paragraph.\\end{spacing}"
  },
  "microtype": {
    "opt": "protrusion=true",
    "body": "Punctuation reaches an optical margin."
  },
  "xcolor": {
    "opt": "dvipsnames",
    "body": "\\textcolor{RoyalBlue}{Blue text} and \\colorbox{yellow!30}{background}.\n\n\\textcolor[rgb]{1,0,0}{X} \\colorbox{blue!10}{Y} \\fcolorbox[rgb]{1,0,0}[gray]{0.5}{Z}."
  },
  "titlesec": {
    "setup": "\\titleformat{\\section}{\\large\\bfseries}{\\thesection}{1em}{}",
    "body": "\\section{Styled heading}Body text."
  },
  "tocloft": {
    "setup": "\\setlength{\\cftsecindent}{12pt}",
    "body": "\\tableofcontents\\section{Listed heading}Body text."
  },
  "multicol": {
    "body": "\\begin{multicols}{2}First column.\\columnbreak Second column.\\end{multicols}"
  },
  "footmisc": {
    "opt": "hang",
    "body": "Text with a footnote.\\footnote{A hanging note wraps to another line when it needs additional space.}"
  },
  "parskip": {
    "opt": "skip=8pt",
    "body": "First paragraph.\n\nSecond paragraph."
  },
  "graphicx": {
    "body": "\\includegraphics[width=25mm]{probe-asset.pdf}"
  },
  "float": {
    "body": "\\begin{figure}[H]\\centering\\rule{18mm}{5mm}\\caption{A fixed drawing}\\end{figure}"
  },
  "caption": {
    "setup": "\\captionsetup{labelfont=bf}",
    "body": "\\begin{figure}\\rule{18mm}{5mm}\\caption{Formatted legend}\\end{figure}\n\n\\begin{figure}\\captionbox{Example}[4cm][c]{Example}\\end{figure}"
  },
  "subcaption": {
    "body": "\\begin{figure}\\begin{subfigure}{.4\\linewidth}\\rule{15mm}{4mm}\\caption{Left}\\end{subfigure}\\begin{subfigure}{.4\\linewidth}\\rule{15mm}{4mm}\\caption{Right}\\end{subfigure}\\caption{Pair}\\end{figure}\n\n\\begin{figure}\\subcaptionbox{First}[3cm][c]{Image}\\end{figure}"
  },
  "tikz": {
    "body": "\\begin{tikzpicture}\\draw[blue] (0,0) rectangle (1.2,.5);\\end{tikzpicture}"
  },
  "pgfplots": {
    "setup": "\\pgfplotsset{compat=1.18}",
    "body": "\\begin{tikzpicture}\\begin{axis}[width=55mm,height=40mm]\\addplot coordinates{(0,0)(1,2)(2,3)};\\end{axis}\\end{tikzpicture}"
  },
  "wrapfig": {
    "before": "\\usepackage{graphicx}",
    "body": "\\begin{wrapfigure}{r}{25mm}\\includegraphics[width=22mm]{probe-asset.pdf}\\end{wrapfigure}Text flows around the selected image. More text wraps to show the width beside the picture."
  },
  "pdfpages": {
    "body": "\\includepdf[pages=1]{probe-asset.pdf}"
  },
  "svg": {
    "body": "\\includesvg[inkscape=false,inkscapelatex=false,width=25mm]{probe}"
  },
  "adjustbox": {
    "body": "\\adjustbox{max width=30mm,frame}{A framed and sized line of text.}"
  },
  "booktabs": {
    "body": "\\begin{tabular}{lr}\\toprule Label & Value\\\\\\midrule Item & 7\\\\\\bottomrule\\end{tabular}\n\n\\begin{tabular}{cc}A&B\\\\ \\specialrule{1pt}{2pt}{2pt} C&D\\end{tabular}"
  },
  "array": {
    "body": "\\begin{tabular}{>{\\bfseries}m{25mm}r}Name & 7\\\\Other & 8\\end{tabular}"
  },
  "tabularx": {
    "body": "\\begin{tabularx}{.85\\linewidth}{Xr}A flexible column & 7\\\\Another entry & 12\\end{tabularx}"
  },
  "longtable": {
    "body": "\\begin{longtable}{lr}Name & Value\\\\\\endfirsthead Name & Value\\\\\\endhead Item & 7\\\\Other & 9\\end{longtable}"
  },
  "multirow": {
    "body": "\\begin{tabular}{ll}\\multirow{2}{*}{Group} & First\\\\ & Second\\end{tabular}\n\n\\begin{tabular}{cc}\\multirow[c]{2}{*}[1pt]{A}&B\\\\ &C\\end{tabular}"
  },
  "makecell": {
    "body": "\\begin{tabular}{lr}\\makecell{First\\\\Second} & 7\\end{tabular}"
  },
  "threeparttable": {
    "body": "\\begin{threeparttable}\\caption{Table with a note}\\begin{tabular}{lr}Item\\tnote{a} & 7\\end{tabular}\\begin{tablenotes}\\item[a] Details.\\end{tablenotes}\\end{threeparttable}"
  },
  "colortbl": {
    "body": "\\begin{tabular}{lr}\\rowcolor[gray]{.85}Caption & 1\\\\Plain & 2\\end{tabular}\n\n\\begin{tabular}{c|c}\\arrayrulecolor{blue}\\rowcolor[gray]{0.9}A&B\\\\ \\cellcolor{red}X&Y\\end{tabular}"
  },
  "xltabular": {
    "body": "\\begin{xltabular}{.85\\linewidth}{Xr}Name & Value\\\\\\endhead Flexible long table & 7\\end{xltabular}"
  },
  "tabularray": {
    "body": "\\begin{tblr}{colspec={Xr},row{1}={font=\\bfseries}}Name & Value\\\\Flexible cell & 7\\end{tblr}"
  },
  "hyperref": {
    "opt": "hidelinks",
    "body": "\\section{Target}\\label{sec:target}See \\autoref{sec:target}. \\href{https://example.invalid/}{Link}."
  },
  "cleveref": {
    "before": "\\usepackage{hyperref}",
    "body": "\\section{Target}\\label{sec:target}See \\cref{sec:target}."
  },
  "biblatex": {
    "opt": "backend=biber",
    "setup": "\\addbibresource{samples.bib}",
    "body": "See \\autocite{sample}.\\printbibliography"
  },
  "natbib": {
    "body": "\\citet{sample} and \\citep{sample}.\\begin{thebibliography}{1}\\bibitem[Example(2025)]{sample} Ada Example. \\emph{Sample article}. 2025.\\end{thebibliography}"
  },
  "xurl": {
    "body": "\\url{https://example.invalid/verylongidentifier000000000000000000000000000000000000000000000000000000}"
  },
  "bookmark": {
    "before": "\\usepackage{hyperref}",
    "body": "\\hypertarget{target}{Bookmark content.}\\bookmark[dest=target,level=1]{Example bookmark}"
  },
  "xr": {
    "setup": "\\externaldocument[remote-]{other}",
    "body": "See Equation \\ref{remote-eq}."
  },
  "csquotes": {
    "before": "\\usepackage[english]{babel}",
    "body": "\\enquote{Outer quote with \\enquote{an inner quote}.}"
  },
  "cite": {
    "body": "A cluster \\cite{c,a,b}.\\begin{thebibliography}{3}\\bibitem{a} Sample A.\\bibitem{b} Sample B.\\bibitem{c} Sample C.\\end{thebibliography}"
  },
  "ctex": {
    "opt": "fontset=fandol",
    "body": "中文段落。English and 中文。"
  },
  "babel": {
    "opt": "english",
    "body": "\\selectlanguage{english}\\foreignlanguage{english}{Language-scoped text.}"
  },
  "fontspec": {
    "setup": "\\setmainfont{lmroman10-regular.otf}",
    "body": "Latin Modern in a chosen OpenType font."
  },
  "xeCJK": {
    "setup": "\\setCJKmainfont{FandolSong-Regular.otf}",
    "body": "中文间距与标点。English 混排。"
  },
  "polyglossia": {
    "setup": "\\setmainlanguage{english}",
    "body": "\\textenglish{Language-scoped text.}"
  },
  "unicode-math": {
    "setup": "\\setmathfont{latinmodern-math.otf}",
    "body": "$\\symbb{R}\\ni\\symbf{x}$\n\n$\\symup{A}$ $\\symit{A}$ $\\symbf{A}$ $\\symsf{A}$ $\\symtt{A}$ $\\symbb{A}$ $\\symfrak{A}$ $\\symcal{A}$ $\\symscr{A}$ $\\symbfit{A}$ $\\symbfup{A}$ $\\symbfscr{A}$ $\\symbfcal{A}$ $\\symbffrak{A}$ $\\symsfup{A}$ $\\symsfit{A}$ $\\symbfsf{A}$ $\\symbfsfup{A}$ $\\symbfsfit{A}$ $\\symnormal{A}$"
  },
  "fontenc": {
    "opt": "T1",
    "body": "Legacy font encoding supports \\'{e}."
  },
  "listings": {
    "body": "\\begin{lstlisting}[language=Python,numbers=left]\nprint('package probe')\n\\end{lstlisting}"
  },
  "algorithm": {
    "body": "\\begin{algorithm}\\caption{Small procedure}\\label{alg:sample}Procedure body.\\end{algorithm}"
  },
  "algpseudocode": {
    "body": "\\begin{algorithmic}[1]\\State $x\\gets 1$\\If{$x>0$}\\State $x\\gets x+1$\\EndIf\\end{algorithmic}"
  },
  "minted": {
    "body": "\\begin{minted}{python}\nprint('package probe')\n\\end{minted}"
  },
  "algorithm2e": {
    "opt": "ruled",
    "body": "\\begin{algorithm}\\KwData{An input value}\\KwResult{An output value}Set $x$ to 1\\;\\caption{Small procedure}\\end{algorithm}"
  },
  "fancyvrb": {
    "body": "\\begin{Verbatim}[numbers=left]\n    indent % retain this character\n\\end{Verbatim}"
  },
  "tcolorbox": {
    "body": "\\begin{tcolorbox}[title=Sample box,colback=blue!5]Box content.\\end{tcolorbox}\n\nA \\tcbox[colback=white]{small box}."
  },
  "siunitx": {
    "body": "Speed is \\qty{2.5}{\\metre\\per\\second}."
  },
  "mhchem": {
    "opt": "version=4",
    "body": "\\ce{2H2 + O2 -> 2H2O}"
  },
  "chemfig": {
    "body": "\\chemfig{H-O-H}"
  },
  "circuitikz": {
    "body": "\\begin{circuitikz}\\draw (0,0) to[R,l=$R$] (2,0);\\end{circuitikz}"
  },
  "tikz-cd": {
    "body": "\\begin{tikzcd}A\\arrow[r,\"f\"] & B\\end{tikzcd}"
  },
  "makeidx": {
    "setup": "\\makeindex",
    "body": "Indexed sample\\index{sample}.\\printindex"
  },
  "appendix": {
    "opt": "toc,title",
    "body": "\\begin{appendices}\\section{Supplement}Additional detail.\\end{appendices}"
  },
  "imakeidx": {
    "opt": "noautomatic",
    "setup": "\\makeindex[name=terms,title={Terms}]",
    "body": "Indexed sample\\index[terms]{sample}.\\printindex[terms]"
  },
  "glossaries": {
    "setup": "\\makenoidxglossaries\\newglossaryentry{sample}{name={sample},description={an example}}",
    "body": "\\gls{sample} expands on first use. \\printnoidxglossaries"
  },
  "nomencl": {
    "setup": "\\makenomenclature",
    "body": "A length $L$.\\nomenclature{$L$}{Length}\\printnomenclature"
  },
  "amstext": {
    "body": "$A\\text{ to }B$"
  },
  "amsbsy": {
    "body": "$\\boldsymbol{x}+\\pmb{\\alpha}$"
  },
  "amsopn": {
    "setup": "\\DeclareMathOperator{\\rank}{rank}",
    "body": "$\\rank(A)+\\operatorname{im}(f)$"
  },
  "eucal": {
    "body": "$\\EuScript{A}+\\CMcal{B}+\\mathcal{C}$"
  },
  "eufrak": {
    "body": "$\\EuFrak{g}+\\mathfrak{h}$"
  },
  "biblatex-chicago": {
    "opt": "authordate",
    "setup": "\\ExecuteBibliographyOptions{doi=false,url=true}",
    "body": "Chicago author-date. \\printbibliography"
  },
  "amsrefs": {
    "opt": "alphabetic",
    "body": "\\begin{bibdiv}\n\\begin{biblist}\n\\bib{one}{book}{author={Doe, Jane},title={Geometry},date={2020}}\n\\end{biblist}\n\\end{bibdiv}"
  },
  "index": {
    "setup": "\\newindex{people}{pdx}{pnd}{People}",
    "body": "Ada Lovelace\\index[people]{Lovelace, Ada}."
  },
  "jurabib": {
    "setup": "\\jurabibsetup{commabeforerest}",
    "body": "Legal citation\\footcite{example}."
  },
  "europasscv-bibliography": {
    "documentClass": "europasscv",
    "before": "\\usepackage[backend=biber]{biblatex}",
    "setup": "\\ecvbibhighlight{Doe}{Jane}{J.}",
    "body": "Publications. \\printbiblist{shorthand}"
  },
  "hicite": {
    "opt": "review",
    "body": "\\section{Cases}\\hisectlabel{cases}Case history."
  },
  "accents": {
    "body": "$\\accentset{\\ast}{X}+\\underaccent{\\bar}{y}+\\undertilde{AB}$"
  },
  "centernot": {
    "body": "$A\\centernot{\\Longrightarrow}B$"
  },
  "fancybox": {
    "body": "\\shadowbox{Shadow} \\doublebox{Double} \\ovalbox{Oval} \\Ovalbox{Bold}"
  },
  "eqparbox": {
    "body": "\\eqmakebox[col][l]{One} \\eqframebox[col]{Second} \\eqparbox{left}{Entry}"
  },
  "pbox": {
    "body": "\\pbox[t]{30mm}{First\\\\Second}"
  },
  "dashrule": {
    "body": "Line \\hdashrule[.5ex][c]{30mm}{.5pt}{2pt 1pt}"
  },
  "bigdelim": {
    "body": "\\begin{tabular}{ll}\n\\ldelim{(}{2}{*}[Pair] & A\\\\\n& B\n\\end{tabular}"
  },
  "makebox": {
    "body": "\\makebox*{Measure this}[l]{Label}"
  },
  "seqsplit": {
    "body": "\\seqsplit{abcdefghijklmnopqrstuvwxyz0123456789}"
  },
  "nth": {
    "opt": "super",
    "body": "\\nth{21}, \\nth{112}, \\ordinal{page}."
  },
  "doi": {
    "body": "\\doi{10.1000/182}"
  },
  "bibentry": {
    "body": "\\nobibliography*\nArticle: \\bibentry{example}.\n\\bibliographystyle{plain}\n\\bibliography{references}"
  },
  "fancyref": {
    "body": "\\section{One}\\label{sec:one}\nSee \\fref[plain]{sec:one}."
  },
  "hyphenat": {
    "body": "\\nohyphens{Unbroken phrase}."
  }
};
