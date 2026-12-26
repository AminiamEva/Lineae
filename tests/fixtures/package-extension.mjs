// Package | example | PDF text (ignoring whitespace) | load options | before load | setup
const examples=String.raw`
marginnote|Note\marginnote{Margin}|Margin
endnotes|Text\endnote{Endnote}\theendnotes|Endnote
tablefootnote|\begin{table}[h]Cell\tablefootnote{Remark}\end{table}|Remark
lineno|\linenumbers[41]Line|41
fmtcount|\numberstringnum{42}|forty
datetime2|\DTMdate{2020-04-15}|2020
datetime|\formatdate{15}{4}{2020}|2020
isodate|\printdate{2020-04-15}|2020|english,iso
textcase|\MakeTextUppercase{abc}|ABC
mfirstuc|\makefirstuc{word}|Word
xstring|\StrLeft{Bravo}{3}|Bra
xfp|\fpeval{6*7}|42
fp|\FPeval{\result}{6*7}\result|42
calculator|\MULTIPLY{6}{7}{\result}\result|42
numprint|\numprint{1234}|1234
xifthen|\ifthenelse{\isempty{}}{Empty}{Wrong}|Empty
ifdraft|\ifdraft{Draft}{Final}|Final
refcount|\setrefcountdefault{42}\getrefnumber{missing}|42
totcount|\total{section}|0|||\regtotcounter{section}
zref-user|\section{Heading}\zlabel{hello}\zref{hello}|7|||\setcounter{section}{6}
zref-savepos|\zsavepos{here}Position|Position
stackrel|$x\stackbin[2]{3}{+}y$|3
translations|\GetTranslation{Greeting}|Welcome|||\DeclareTranslation{English}{Greeting}{Welcome}
translator|\translate{Greeting}|Welcome|||\deftranslation{Greeting}{Welcome}
contour|\contour{red}{Halo}|Halo||\usepackage{color}
menukeys|\keys{Enter}|Enter
ruby|\ruby{East}{West}|East
scalefnt|{\scalefont{1.2}Scale}|Scale
letterspace|\textls[100]{Track}|Track
hanging|\hangpara{2em}{1}Indent|Indent
tabto|Left\tabto{5cm}Right|Right
trimclip|\trimbox{0pt 0pt 0pt 0pt}{Trim}|Trim
collectbox|\collectbox{\BOXCONTENT}{Collect}|Collect
afterpage|\afterpage{Next}\newpage|Next
eso-pic|\AddToShipoutPictureFG*{\AtPageCenter{Center}}|Center
everypage|\AddEverypageHook{Header}|Header
pagecolor|\newpagecolor{white}Paper|Paper
multido|\multido{}{3}{Repeat }|RepeatRepeatRepeat
dirtree|\dirtree{.1 Root. .2 Child. }|Child
pgfmath|\pgfmathparse{6*7}\pgfmathresult|42
pgf|\pgftext{Label}|Label
pgfkeys|\pgfkeys{/paper/.initial=Title}\pgfkeysvalueof{/paper}|Title
keyval|\setkeys{demo}{word=Value}\result|Value|||\makeatletter\define@key{demo}{word}{\def\result{#1}}\makeatother
tikz-3dplot|\tdplotsetmaincoords{70}{110}\tdplotmaintheta|70||\usepackage{tikz}
pgfplotstable|\pgfplotstabletypeset{data.dat}|42
datatool|\DTLloaddb{scores}{data.csv}\DTLrowcount{scores}|2
import|\import{part/}{section}|Included
moreverb|\verbatimtabinput[4]{code.txt}|Literal
subfig|\begin{figure}[h]\subfloat[Sample]{Longer text}\caption{Plate}\end{figure}|Sample
subfigure|\begin{figure}[h]\subfigure[Sample]{Longer text}\caption{Plate}\end{figure}|Sample
floatrow|\begin{figure}[h]\ffigbox{Plot}{\caption{Plate}}\end{figure}|Plate
topcapt|\begin{table}[h]\topcaption{Above}Cell\end{table}|Above
bicaption|\begin{figure}[h]Plot\bicaption{First}{Second}\end{figure}|Second
bigstrut|\begin{tabular}{c}Cell\bigstrut[t]\end{tabular}|Cell
hhline|\begin{tabular}{c}Cell\\\hhline{=}\end{tabular}|Cell
supertabular|\begin{supertabular}{ll}Left&Right\\\end{supertabular}|Right
blkarray|\begin{blockarray}{cc}Left&Right\\\end{blockarray}|Right
varwidth|\begin{varwidth}{5cm}Narrow\end{varwidth}|Narrow
changepage|\begin{adjustwidth}{2cm}{1cm}Shift\end{adjustwidth}|Shift
paralist|\begin{compactenum}[a)]\item Entry\end{compactenum}|a)Entry
tasks|\begin{tasks}[label=Item]\task Row\end{tasks}|Item
xsim|\begin{exercise}[subtitle=Topic]Problem\end{exercise}|Problem
exsheets|\begin{question}[name=Prompt]Problem\end{question}|Problem
thm-restate|\begin{restatable}{claim}{myclaim}Result\end{restatable}|Result||\usepackage{amsthm,thmtools}|\newtheorem{claim}{Claim}
thmbox|\begin{thmbox}[L]{Title}Result\end{thmbox}|Title
ocgx2|\begin{ocg}{Layer}{layer}{1}Visible\end{ocg}|Visible
forest|\begin{forest}[Root[Child]]\end{forest}|Child
bussproofs|\begin{prooftree}\AxiomC{Premise}\UnaryInfC{Result}\end{prooftree}|Result
mdwlist|\begin{itemize*}\item Entry\end{itemize*}|Entry
textpos|\begin{textblock}{4}(1,1)Block\end{textblock}|Block|showboxes
alphalph|\AlphAlph{27}|AA
preview|\begin{preview}Extract\end{preview}|Extract|active
typearea|Layout|Layout|DIV=10
scrlayer-scrpage|Body|Running|headsepline||\ihead{Running}\pagestyle{scrheadings}
scrextend|\begin{addmargin}{2em}Offset\end{addmargin}|Offset
ntheorem|\begin{claim}Statement\end{claim}|Claim|thmmarks||\newtheorem{claim}{Claim}
footnotebackref|Text\footnote{Foot}|Foot|numberlinked=true
footnote|\begin{savenotes}Note\footnote{Saved}\end{savenotes}|Saved
footnotehyper|\begin{savenotes}Note\footnote{Saved}\end{savenotes}|Saved||\usepackage{hyperref}
hypcap|\begin{figure}[h]Image\caption{Photo}\end{figure}|Photo|all|\usepackage{hyperref}
showkeys|\section{Chapter}\label{tag}|tag|notref
aliascnt|\newaliascnt{twin}{section}\setcounter{section}{7}\arabic{twin}|7
chngcntr|\counterwithin{figure}{section}\section{Title}\stepcounter{figure}\thefigure|1.1
titling|\maketitle|Heading|||\title{Heading}\author{Author}\date{}\pretitle{\begin{center}}\posttitle{\end{center}}
titleps|\pagestyle{mine}Body|Running|||\newpagestyle{mine}{\sethead{}{Running}{}}
titletoc|\tableofcontents\section{Chapter}|Part|||\titlecontents{section}[0pt]{}{Part }{}{}
newfloat|\begin{scheme}[h]Body\caption{Diagram}\end{scheme}|Scheme|||\DeclareFloatingEnvironment{scheme}
euscript|$\EuScript{A}$ Alphabet|Alphabet|mathcal
amsxtra|$\myaccent$ Symbol|Symbol|||\accentedsymbol{\myaccent}{\hat{x}}
mathpazo|Palatino $\Gamma$|Palatino|slantedGreek|\usepackage[T1]{fontenc}
helvet|\textsf{Helvetica}|Helvetica|scaled=0.92|\usepackage[T1]{fontenc}
newtxtext|Times 123|Times|oldstyle
newpxtext|Palatino 123|Palatino|oldstyle
newtxmath|$x+y$ Math|Math|upint
newpxmath|$x+y$ Math|Math|upint
inconsolata|\texttt{Mono}|Mono|scaled=0.9|\usepackage[T1]{fontenc}
tgpagella|Pagella|Pagella|scale=0.95|\usepackage[T1]{fontenc}
tgheros|\textsf{Heros}|Heros|scale=0.95|\usepackage[T1]{fontenc}
beramono|\texttt{Bera}|Bera|scaled=0.9|\usepackage[T1]{fontenc}
eulervm|$123$ Euler|Euler|euler-digits
`;
export const specimens=examples.trim().split('\n').map(line=>{
  const [name,body,expected,options='',before='',setup='']=line.split('|');
  return {name,body,expected,options,before,setup};
});
export const attachments={'data.dat':'X Y\n1 42\n','data.csv':'X,Y\n1,42\n2,43\n','part/section.tex':'Included\n','code.txt':'Literal\n'};

export function documentFor({name,options,before,body,setup},project=false){
  const load=(project?'\\RequirePackage':'\\usepackage')+(options?'['+options+']':'')+
    '{'+name+(project&&!options?',iftex':'')+'}';
  const eol=project?'\r\n':'\n';
  const content=['Lead text.','',body,'','Closing text.',''].join(eol);
  const source=['\\documentclass{article}',before,load+' % keep',setup,'\\begin{document}',
    project?'\\input{chapter}':content,'\\end{document}',''].join(eol);
  return {source,content};
}
