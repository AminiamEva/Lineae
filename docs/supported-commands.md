# LaTeX commands supported by Lineae

Type a backslash in Document view to find editing commands, or inside an equation to find mathematical templates. In Source view, completion inserts LaTeX code ready to fill in. The same command name may perform different actions depending on where it is entered.

## Package coverage

The [package audit](PACKAGE_CHALLENGES.md) gives a test case and a remaining question for each of 180 chooser entries. The [signature table](PACKAGE_EXTENSION.md) lists additional argument fields and preamble controls. No package in that audit has complete syntax coverage.

In the searchable list, paste a load such as `\RequirePackage{xstring,import}` to find both packages. Paste `\import{part/}{chapter}` to find the command. **Package · incomplete** means you can edit a load. **Argument fields** describes the listed arguments when an isolated call has an unambiguous owner. Inside a table, float or formula, the enclosing editor can take precedence. Neither label certifies preview fidelity or engine output.

In Modules → Objects, **Tasks** edits the options and column count in `\begin{tasks}[…](…)`. **Captions** edits existing `\subfloat`, `\subfigure`, `\subtable`, `\subcaptionbox`, `\bicaption` and `\topcaption` arguments directly inside a figure or table. For the tested inline forms, including `\dv[2]{f}{x}` and `\StrSubstitute[2]{banana}{a}{X}`, see the [focused checks](PACKAGE_CHALLENGES.md#follow-up-on-32-probes).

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
