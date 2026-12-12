# Lineae 支持的 LaTeX 命令

在 Document 正文输入反斜杠可查找编辑操作。在公式中输入反斜杠可查找数学模板。在 Source 中，补全会写入可继续填写的 LaTeX 源码。同一拼写在不同位置可以执行不同操作。

## 正文编辑

| 要做的事 | 命令示例 | 效果 |
|---|---|---|
| 划分章节 | `\section`、`\subsection`、`\appendix` | 设置当前标题层级或插入附录起点 |
| 控制段落 | `\par`、`\indent`、`\noindent`、`\newpage` | 拆分段落、设置首行缩进或插入分页 |
| 插入列表或公式 | `\enumerate`、`\itemize`、`\equation` | 创建相应环境，继续在其中输入内容 |
| 标注与引用 | `\label`、`\ref`、`\eqref` | 输入标签键，或指定要引用的标签 |
| 引入子文件 | `\input`、`\include` | 在工程中选择要引用的 TeX 文件 |

正文命令菜单登记的名称如下，包含环境快捷入口。保存时，例如 `\itemize` 对应 `\begin{itemize} … \end{itemize}`。

`\Bmatrix` `\Vmatrix` `\align` `\align*` `\alignat` `\alignat*` `\appendix` `\author` `\bmatrix` `\cases` `\chapter` `\corollary` `\date` `\definition` `\description` `\emph` `\enumerate` `\eqnarray` `\eqnarray*` `\eqref` `\equation` `\equation*` `\fbox` `\flalign` `\flalign*` `\footnote` `\gather` `\gather*` `\hrule` `\include` `\includegraphics` `\indent` `\inline` `\input` `\itemize` `\label` `\lemma` `\matrix` `\multline` `\multline*` `\newpage` `\noindent` `\par` `\pmatrix` `\proof` `\proposition` `\quote` `\ref` `\remark` `\section` `\smallmatrix` `\sout` `\subsection` `\subsubsection` `\table` `\tableofcontents` `\textbf` `\textit` `\textsc` `\textsl` `\textsubscript` `\textsuperscript` `\texttt` `\theorem` `\title` `\underline` `\vmatrix`

界面操作入口 `\settings` `\outline` `\projectincludes` `\find` `\importconfig` `\exportconfig` `\toc`。这些名称用来打开面板、查找或管理配置。

## 公式输入

以下 491 个名称来自公式插入菜单。例：`\frac` 提供分子和分母，`\sqrt` 提供根式，`\pmatrix` 插入带圆括号的矩阵环境。`\intbody`、`\leftparen`、`\op` 等是模板简称。具体输出还取决于已加载的宏包和字体；此表记录可插入的名称，逐项编译和交互覆盖见[命令核对记录](tasks/command-support-audit.md)。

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

## 源码补全

| 命令 | 插入用途 |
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

工程文件补全另有 `\input` `\include`。输入 `\begin{` 后可补全的环境为 `document`、`itemize`、`enumerate`、`figure`、`table`、`equation`、`align`、`cases`、`matrix`、`center`、`abstract`、`theorem`、`proof`。

## 导入已有文稿

以下标签、引用和链接命令具有专门的参数解析。包提供的命令仍需在文稿中加载相应宏包。

- **标签** `\label` `\zlabel`
- **文献引用** `\cite`
- **交叉引用** `\ref` `\pageref` `\eqref` `\autoref` `\nameref` `\Nameref` `\vref` `\Vref` `\vpageref` `\Vpageref` `\fref` `\Fref` `\upref` `\figref` `\tabref` `\secref` `\chapref` `\partref` `\thmref` `\lemref` `\defref` `\corref` `\propref` `\appref` `\zref` `\ztitleref` `\zcheck` `\zvref` `\Zvref` `\zvpageref` `\Zvpageref` `\zvrefrange` `\zvpagerefrange` `\namecref` `\labelcref` `\labelcpageref` `\cref` `\Cref` `\cpageref` `\Cpageref` `\zcref` `\zcpageref` `\crefrange` `\Crefrange`
- **定义** `\crefname` `\Crefname` `\newref`
- **外部文档** `\externaldocument` `\zexternaldocument`
- **链接** `\href` `\url` `\hyperref` `\hyperlink` `\hypertarget`

缺少图形编辑交互的自定义命令或环境可在 Source 中编辑。LuaLaTeX 校样和 PDF 导出使用工程中的宏包、字体和外部文件。浏览器编辑区的显示效果与编译结果需分别核对。
