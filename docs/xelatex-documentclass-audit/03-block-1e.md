# 块 1E：标签、计数器、交叉引用与超链接的前端最小布局及 XeLaTeX 语义边界修复方案

## 逐步修复方案

### 1. 先冻结语义边界、128 项分类和源码保真基线

- **目标与边界：**引用、计数器和超链接的完整语义，`.aux` 及其他辅助文件的多轮收敛，页码和外部文档引用，以及 PDF destinations、annotations、outlines、PageLabels、Info/metadata、初始视图等对象全部交真实 XeLaTeX。前端只维护用户源码、现有常见 `\label`/`\ref` 编辑、必要的可见编号占位和当前段落的局部行盒稳定；不得在 JavaScript 中再实现一套 TeX 宏展开、辅助文件收敛或 PDF 语义生成器，也不设计通用 TeX 执行器。
- **三种分类的含义：**“常见最小布局”只保证现有常见命令可编辑、占位文本可测量以及当前段落稳定；“仅参数”只允许读取字面量参数中影响当前行盒的颜色、装饰或 URL 断点，或在静态可证明时提供非权威显示上下文，完整值和语义仍等待 XeLaTeX；“opaque”表示不解释该功能，保留 opaque/Raw/Source 并给出等待引擎或源码不支持富文本编辑的诊断。任何“仅参数”命令一旦含宏、动态键、未知选项或无法静态证明的语义，就按命令局部降为 opaque，不能猜测结果。分类限制的是前端职责，不是从最终 XeLaTeX 编译中删除功能。
- **选项纪律：**下表保留 `02-work-breakdown.md` 的全部 125 个 P ID、3 个 E ID 和原始选项拼写；`—` 仍表示无选项。实现和测试不得排序、 trim 后重写、补默认值或删除尾随逗号，不为任何选项新增编辑 UI。相同包的不同选项行仍分别验收，不能用包级 happy path 代替。
- **窄修改范围：**先在 `tests/references.test.mjs`、`tests/document-numbering.test.mjs`、`tests/source-references.cjs` 建立 ID/分类/精确选项的保真矩阵；生产代码只涉及本步需要复核的 `apps/web/latex/packages.mjs`、`reference-commands.mjs`、`inline.mjs`、`blocks.mjs` 和 `apps/web/src/editor/latex-codec.js`。`packages.mjs:47-52` 的 `declaredPackages()` 当前只返回包名，分析结果不含选项；导言原文虽由 `exportDocument()` 保留，但不能据此声称选项已被理解。`latex-codec.js:201` 已能逐字返回 Raw，后续不得为“支持更多命令”破坏这个退路。

| ID | 宏包/环境 | 原始选项 | 前端分类 |
|---|---|---|---|
| P005 | `hyperref` | — | 常见最小布局 |
| P021 | `url` | — | 常见最小布局 |
| P032 | `xr` | — | 仅参数 |
| P066 | `cleveref` | — | 仅参数 |
| P090 | `aliascnt` | — | 仅参数 |
| P092 | `hyperref` | `hidelinks` | 常见最小布局 |
| P094 | `zref-clever` | — | 仅参数 |
| P095 | `cleveref` | `nameinlink` | 仅参数 |
| P111 | `xurl` | — | 仅参数 |
| P130 | `nameref` | — | 仅参数 |
| P151 | `hyperref` | `pdftex` | opaque |
| P155 | `varioref` | — | 仅参数 |
| P157 | `xr-hyper` | — | 仅参数 |
| P158 | `zref-xr` | — | 仅参数 |
| P176 | `fmtcount` | — | 仅参数 |
| P192 | `cleveref` | `nameinlink,noabbrev` | 仅参数 |
| P198 | `hyperref` | `colorlinks` | 常见最小布局 |
| P218 | `breakurl` | — | opaque |
| P221 | `cleveref` | `capitalise,noabbrev` | 仅参数 |
| P235 | `hyperref` | `linktocpage` | opaque |
| P266 | `url` | `hyphens` | 常见最小布局 |
| P279 | `cleveref` | `capitalize` | 仅参数 |
| P301 | `hypcap` | — | opaque |
| P302 | `hypcap` | `all` | opaque |
| P303 | `hyperref` | `colorlinks=true,linkcolor=blue,citecolor=red` | 仅参数 |
| P304 | `hyperref` | `raiselinks=true, bookmarks=true, bookmarksopenlevel=1, bookmarksopen=true, bookmarksnumbered=true, breaklinks, hyperindex=true, plainpages=false, pdfpagelabels=true, pdfborder={0 0 0.5}` | 仅参数 |
| P305 | `hyperref` | `unicode=true` | opaque |
| P343 | `zref-titleref` | — | 仅参数 |
| P385 | `bookmark` | — | opaque |
| P396 | `chngcntr` | — | 仅参数 |
| P398 | `cleveref` | `capitalize,nameinlink,noabbrev,nosort` | 仅参数 |
| P399 | `cleveref` | `german` | 仅参数 |
| P400 | `cleveref` | `german,nameinlink` | 仅参数 |
| P401 | `cleveref` | `nameinlink, noabbrev,capitalise` | 仅参数 |
| P402 | `cleveref` | `nameinlink,capitalize` | 仅参数 |
| P403 | `cleveref` | `noabbrev,capitalize` | 仅参数 |
| P471 | `hypcap` | `figure,table` | opaque |
| P472 | `hyperref` | `...` | opaque |
| P473 | `hyperref` | `bookmarks,bookmarksnumbered,hypertexnames=false,pdfpagelayout=OneColumn,colorlinks,hyperindex=false` | 仅参数 |
| P474 | `hyperref` | `bookmarks=true, bookmarksdepth=subsection, bookmarksnumbered=true, breaklinks=true, colorlinks=true, linkcolor=blue, citecolor=magenta` | 仅参数 |
| P475 | `hyperref` | `bookmarks=true, colorlinks=true, linkcolor=blue!50!black, citecolor=orange!50!black, urlcolor=orange!50!black, pdfencoding=unicode` | 仅参数 |
| P476 | `hyperref` | `bookmarksnumbered, colorlinks, plainpages` | 仅参数 |
| P477 | `hyperref` | `breaklinks,bookmarksopen,bookmarksnumbered` | 仅参数 |
| P478 | `hyperref` | `colorlinks, hyperindex, plainpages=false, bookmarksopen, bookmarksnumbered, pdfusetitle,` | 仅参数 |
| P479 | `hyperref` | `colorlinks, linkcolor=black,citecolor=blue, urlcolor=cyan, unicode, bookmarksnumbered` | 仅参数 |
| P480 | `hyperref` | `colorlinks, linkcolor=Maroon, citecolor=ForestGreen, urlcolor=MidnightBlue` | 仅参数 |
| P481 | `hyperref` | `colorlinks,breaklinks=true` | 仅参数 |
| P482 | `hyperref` | `colorlinks,filecolor=Teal,citecolor=black, plainpages=false,breaklinks=true,urlcolor=DarkSlateBlue, linkcolor=DarkSlateBlue,baseurl=biblatex-chicago.pdf\#` | 仅参数 |
| P483 | `hyperref` | `colorlinks,urlcolor=blue,citecolor=black, plainpages=false,breaklinks=true` | 仅参数 |
| P484 | `hyperref` | `colorlinks=false, pdfborder={0 0 0}` | 仅参数 |
| P485 | `hyperref` | `colorlinks=true` | 常见最小布局 |
| P486 | `hyperref` | `colorlinks=true, citecolor=blue, linkcolor=blue, urlcolor=blue` | 仅参数 |
| P487 | `hyperref` | `colorlinks=true, hyperindex, linkcolor=blue, citecolor=, pagebackref=false, urlcolor=blue, linktocpage` | 仅参数 |
| P488 | `hyperref` | `colorlinks=true, linkcolor={blue!70!black}, citecolor={blue!70!black}, urlcolor={blue!80!black}` | 仅参数 |
| P489 | `hyperref` | `colorlinks=true, linkcolor=blue, citecolor=blue, pagebackref=true` | 仅参数 |
| P490 | `hyperref` | `colorlinks=true, linkcolor=Blue, citecolor=Blue, urlcolor=Blue, linktocpage = true, backref=page` | 仅参数 |
| P491 | `hyperref` | `colorlinks=true, linkcolor=blue, citecolor=purple, urlcolor=blue` | 仅参数 |
| P492 | `hyperref` | `colorlinks=true, linkcolor=blue!45!black, citecolor=blue!45!black, urlcolor=blue!45!black` | 仅参数 |
| P493 | `hyperref` | `colorlinks=true, linkcolor=teal, citecolor=-teal, pagebackref=true` | 仅参数 |
| P494 | `hyperref` | `colorlinks=true,allcolors=black` | 仅参数 |
| P495 | `hyperref` | `colorlinks=true,allcolors=blue` | 仅参数 |
| P496 | `hyperref` | `colorlinks=true,linkcolor=blue, urlcolor=blue,citecolor=blue` | 仅参数 |
| P497 | `hyperref` | `colorlinks=true,linkcolor=blue,citecolor=blue` | 仅参数 |
| P498 | `hyperref` | `colorlinks=true,linkcolor=blue,citecolor=blue,urlcolor=black` | 仅参数 |
| P499 | `hyperref` | `colorlinks=true,linkcolor=blue,citecolor=blue,urlcolor=blue` | 仅参数 |
| P500 | `hyperref` | `colorlinks=true,linkcolor=blue,urlcolor=blue,citecolor=blue` | 仅参数 |
| P501 | `hyperref` | `colorlinks=true,linkcolor=blue!45!black,citecolor=blue!45!black,urlcolor=blue!45!black` | 仅参数 |
| P502 | `hyperref` | `colorlinks=true,linkcolor=blue!50!black,citecolor=blue!50!black,urlcolor=blue!50!black` | 仅参数 |
| P503 | `hyperref` | `colorlinks=true,linkcolor=blue!55!black,citecolor=green!45!black,urlcolor=blue!55!black` | 仅参数 |
| P504 | `hyperref` | `colorlinks=true,linkcolor=linkBlue,citecolor=linkBlue,urlcolor=linkBlue` | 仅参数 |
| P505 | `hyperref` | `colorlinks=true,pagebackref=true` | 仅参数 |
| P506 | `hyperref` | `hidelinks,backref=page` | 仅参数 |
| P507 | `hyperref` | `hidelinks,hypertexnames=false,breaklinks=true` | 仅参数 |
| P508 | `hyperref` | `hidelinks,unicode` | 仅参数 |
| P509 | `hyperref` | `hypertexnames=false` | opaque |
| P510 | `hyperref` | `ocgcolorlinks` | opaque |
| P511 | `hyperref` | `pagebackref,colorlinks,citecolor=blue,linkcolor=magenta` | 仅参数 |
| P512 | `hyperref` | `pdfpagelabels` | opaque |
| P513 | `hyperref` | `pdftex,citecolor=green,linkcolor=red` | opaque |
| P514 | `hyperref` | `pdftex,pdfpagelabels,bookmarks,hyperindex,hyperfigures` | opaque |
| P515 | `hyperref` | `unicode` | opaque |
| P516 | `hyperref` | `unicode=true,hidelinks,hypertexnames=false` | 仅参数 |
| P604 | `upref` | — | 常见最小布局 |
| P613 | `zref-check` | — | opaque |
| P634 | `alphalph` | — | 仅参数 |
| P746 | `cleveref` | `german,nameinlink, noabbrev,capitalise` | 仅参数 |
| P747 | `cleveref` | `german,nameinlink,noabbrev` | 仅参数 |
| P786 | `fancyref` | — | 仅参数 |
| P803 | `footnotebackref` | — | opaque |
| P866 | `hypdestopt` | — | opaque |
| P867 | `hypdoc` | — | opaque |
| P868 | `hypernat` | — | opaque |
| P869 | `hyperref` | `bookmarks,bookmarksopen,pdfstartview=FitH` | opaque |
| P870 | `hyperref` | `bookmarks=true,bookmarksopen=true,colorlinks=true,hyperfootnotes=false,filecolor=black,linkcolor=blue,urlcolor=blue,pdfauthor={Christian Tellechea},pdftitle={xstring},pdfsubject={package for strings of tokens},pdfkeywords={xstring,latex,string},pdfcreator={LaTeX}` | 仅参数 |
| P871 | `hyperref` | `bookmarks=true,bookmarksopen=true,colorlinks=true,hyperfootnotes=false,filecolor=black,linkcolor=blue,urlcolor=blue,pdfauthor={Christian Tellechea},pdftitle={xstring},pdfsubject={package pour la manipulation de chaines de tokens},pdfkeywords={xstring,latex,tex,string,chaine},pdfcreator={LaTeX}` | 仅参数 |
| P872 | `hyperref` | `breaklinks` | 仅参数 |
| P873 | `hyperref` | `colorlinks = true, linkcolor = blue, urlcolor = blue, citecolor = blue, anchorcolor = blue` | 仅参数 |
| P874 | `hyperref` | `colorlinks,` | 常见最小布局 |
| P875 | `hyperref` | `colorlinks,allcolors=blue` | 仅参数 |
| P876 | `hyperref` | `colorlinks,allcolors=blue,backref=page` | 仅参数 |
| P877 | `hyperref` | `colorlinks,linktocpage` | 仅参数 |
| P878 | `hyperref` | `colorlinks,urlcolor=blue` | 仅参数 |
| P879 | `hyperref` | `colorlinks,urlcolor=blue,linkcolor=blue, filecolor=Teal` | 仅参数 |
| P880 | `hyperref` | `colorlinks,urlcolor=DarkSlateGrey,citecolor=black, plainpages=false,breaklinks=true,linkcolor=DarkSlateGrey` | 仅参数 |
| P881 | `hyperref` | `colorlinks,urlcolor=DarkSlateGrey,citecolor=MidnightBlue, plainpages=false,breaklinks=true,linkcolor=DarkSlateGrey, filecolor=Teal` | 仅参数 |
| P882 | `hyperref` | `colorlinks,urlcolor=DarkSlateGrey,citecolor=MidnightBlue, plainpages=false,breaklinks=true,linkcolor=DarkSlateGrey,filecolor=Teal, baseurl=biblatex-chicago.pdf\#` | 仅参数 |
| P883 | `hyperref` | `colorlinks=true, allcolors=blue` | 仅参数 |
| P884 | `hyperref` | `colorlinks=true, linkcolor=blue` | 仅参数 |
| P885 | `hyperref` | `colorlinks=true, linkcolor=red, urlcolor=blue, citecolor=gray` | 仅参数 |
| P886 | `hyperref` | `colorlinks=true,linkcolor=blue,anchorcolor=blue,citecolor=blue,pagebackref,linktocpage` | 仅参数 |
| P887 | `hyperref` | `colorlinks=true,linkcolor=blue,urlcolor=blue` | 仅参数 |
| P888 | `hyperref` | `dvips,bookmarksopen` | opaque |
| P889 | `hyperref` | `linktocpage, hyperindex, plainpages=false, bookmarksopenlevel=1, bookmarksnumbered=false, pdfview=FitH, pdfstartview=FitH, unicode` | opaque |
| P890 | `hyperref` | `pagebackref=true,colorlinks=true,linkcolor=blue,citecolor=blue,urlcolor=blue` | 仅参数 |
| P891 | `hyperref` | `pdftex, colorlinks=true` | opaque |
| P892 | `hyperref` | `pdftex, final, pdfstartview = FitV, linktocpage = false, breaklinks = true,` | opaque |
| P893 | `hyperref` | `pdftex,colorlinks=true` | opaque |
| P894 | `hyperref` | `pdftex,colorlinks=true,plainpages=false,pdfpagelabels,linktocpage` | opaque |
| P895 | `hyperref` | `pdftex,pagebackref=false,draft=false,pdfpagelabels=false,pdfstartview=FitH,pdfstartpage=1,bookmarks=true,pdfauthor={LiN},pdftitle={PD},pdfsubject={Titlei},pdfkeywords={words},unicode=true` | opaque |
| P896 | `hyperref` | `tex4ht` | opaque |
| P897 | `hyperref` | `unicode,bookmarks` | opaque |
| P898 | `hyperref` | `unicode,bookmarks,linktocpage=true, pagebackref=true` | opaque |
| P991 | `refstyle` | — | 仅参数 |
| P1054 | `totcount` | — | opaque |
| P1079 | `zref-vario` | — | 仅参数 |
| E074 | `reference` 环境 | — | opaque |
| E324 | `refcontext` 环境 | — | opaque |
| E619 | `references` 环境 | — | opaque |

- **本步验收：**自动核对测试矩阵与 02 节为同一组 128 个 ID，无重复接管或遗漏；逐项做导入→导出→再导入，断言包名、选项空白、大小写、嵌套花括号、`\#`、尾随逗号、注释和 CRLF/LF 不变。 malformed input、动态参数和不能安全进入现有节点的内容必须回退局部 Raw，不得吞掉相邻正文。此步不实现任何宏包语义。

### 2. 收窄现有 label/ref 编辑和编号占位，不建立浏览器引用数据库

- **目标：**保留当前已经可用的 `\label`、`\ref`、`\ref*`、`\pageref`、`\pageref*`、`\eqref`、`\autoref` 及 `\cite` 的源码拼写和编辑行为；章节、公式、图、表只提供编辑器所需的可见编号占位。页码、标题引用、权威类型名、外部键、链接目标和重复标签的最终解释均由 XeLaTeX 决定，编辑器内 Ctrl/Cmd 点击跳到本地源码只是编辑导航，不冒充 PDF GoTo。
- **真实差异：**`apps/web/latex/reference-commands.mjs:5-20` 目前识别 `autoref|pageref|eqref|ref|cite|label`，保存 `sourceCommand` 和 key 的局部替换范围，这是应复用的最小编辑链；`apps/web/src/editor/references.js:136-143` 只从当前 TipTap 文档取 `number`，`\pageref` 固定为 `?`，`\autoref` 只有 heading/figure/table/equation 四个硬编码名称。`apps/web/latex/document-numbering.mjs:22-53` 只维护七个计数器且遇到 Raw 会清空当前目标。现状没有也不应在本块新增完整 `{number,page,title,type,anchor}` 浏览器权威记录。
- **窄修改范围：**只改 `reference-commands.mjs`、`document-numbering.mjs`、`references.js` 及直接调用测试。保留 `serializeReference()` 的原始命令补丁；显示模型只含现有编号、kind、源码 position 和 missing/ambiguous/unresolved 状态。`\pageref` 未取得引擎显示上下文时继续明确标为页码占位，不能用浏览器分页假装最终页码。Raw 前后的编号状态只能在词法作用域静态可证明时延续，否则标未知；绝不扫描 Raw 内 `\label`，也不把 Raw 当作透明 TeX 分组。
- **计数器边界：**保留 `counter-declarations.mjs`、`counter-profile.mjs` 对常见章节/公式/图表编号的现有能力，只修会影响这些占位的直接错误；不扩展成 `\newcounter`、`\refstepcounter`、任意 `\the...`、别名、总计数或宏求值协议。无法静态展开的自定义格式显示稳定宽度占位，并标记等待 XeLaTeX，而不是返回空串或错误数字。
- **聚焦测试：**扩展 `tests/references.test.mjs`、`tests/document-numbering.test.mjs`、`tests/source-references.cjs`，覆盖前向/后向/重复/未定义/未编号、星号、caption 相对位置和 Raw 前后标签；编辑 key 时只替换 key span，注释、星号、混合 EOL 和相邻文字不变。英文 `Section 2`、中文 `第 2 节`、混排 `Section 2 节` 都验证占位与真实引擎结果有明确状态区别，不把硬编码名称当作 XeLaTeX 对齐证明。

### 3. 把引用和链接显示统一为可更新的局部行盒，先解决混排稳定而非包语义

- **目标：**所有前端可见的引用、URL 或链接占位都作为具有确定 width/ascent/descent 的 inline atom 参与当前段落排版；文本更新不能造成负宽度、重叠、baseline 跳动、行高累积或无限 layout refresh。最终引用文本改变时只做一次旧值到新值的原子替换和必要的局部重排。
- **真实差异：**`apps/web/src/typesetting/paragraph-layout.js:45-54` 以 inline node 的 DOM 宽度建立 atom，`87-94` 将其变成 box；`184-204` 只对 `ref` 的 xeCJK 入向/出向 glue 做特判，因此新链接 atom 若不进入同一测量协议会与 CJK 边界不一致。`references.js:128-165` 的 NodeView 可直接改写 `textContent`，但没有“源 revision—显示值—测量缓存”一致性协议；当前 `\pageref` 的 `?` 与后续真实页码宽度显然不同。
- **窄修改范围：**只改 `references.js`、`apps/web/src/typesetting/paragraph-layout.js`、必要的现有 inline atom 样式，以及 `apps/web/src/editor/native-text/prose-runs.mjs` 对既有 reference run 的映射；不新增工具栏、属性面板或链接设置 UI。沿用现有 ref hbox 和 xeCJK glue，不复制第二套段落算法。引擎显示上下文若可用，必须携带文档 revision 和源码 span；过期结果丢弃，新值先测量再一次性替换，保持 caret/选区和滚动锚点，只使受影响段落及其必要后续行盒失效。
- **平滑修正验收：**用 `中文\ref{a}English`、English–中文、`第\ref{a}节（见图）` 和长混排段落，分别覆盖单行变两行、两行变一行、`1→10`、缺失 `??→2.3`、页码占位更新及撤销。逐行断言断点、每个 atom 的 baseline、ascent/descent、行高和相邻 xeCJK glue；连续刷新同一 revision 不得再改布局，更新后有限帧内稳定，不能靠反复全页 relayout 收敛。另测 URL 更新和 opaque 宽度变化，保证普通 article 中段与数学 atom 回归不变。

### 4. 对计数器扩展和第三方引用包只保留参数或可证明显示上下文

- **目标：**落实 P090/P176/P396/P634/P1054 以及 cleveref、xr、zref、nameref、varioref、fancyref、refstyle 各行的分类；不得按原方案逐包复刻完整计数器、类型化名称、范围排序、语言、页距、外部 `.aux` 或属性总线。P604 仅对已有引用 atom 做 upright 的最小字体处理，若字体或命令作用域不能静态确定则回退 opaque。
- **权威边界：**[LaTeX counters](https://latexref.xyz/Counters.html)、[cleveref](https://mirrors.ctan.org/macros/latex/contrib/cleveref/cleveref.pdf)、[xr](https://mirrors.ctan.org/macros/latex/required/tools/xr.pdf)、[zref](https://mirrors.ctan.org/macros/latex/contrib/zref/zref.pdf)、[varioref](https://mirrors.ctan.org/macros/latex/required/tools/varioref.pdf) 和 [fmtcount](https://mirrors.ctan.org/macros/latex/contrib/fmtcount/fmtcount.pdf) 所示语义都由真实 XeLaTeX 执行。前端不得从 `fig:` 等 key 前缀猜类型，不得自己排序/压缩 cleveref，不得读取项目 `.aux` 后冒充 xr/zref 已收敛，也不得实现 fmtcount 语言词形或 totcount 末轮总值。
- **真实差异与窄范围：**`counter-declarations.mjs:2-12` 只接受有限命令、计数器和整数字面量，`counter-profile.mjs:68-87` 只格式化有限形式且 `\alph` 超出 26 会返回空串；这些不是继续扩张宏解析器的理由。只在这些模块防止未知格式产生误导性可见值，在 `reference-commands.mjs`/`inline.mjs` 对可静态识别的命令保留原始参数 span，其余走现有 Raw。P032/P066/P090/P094/P095/P130/P155/P157/P158/P176/P192/P221/P279/P343/P396/P398–P403/P613/P634/P746/P747/P786/P991/P1054/P1079 均不得借“补 parser”变成逐包完整实现；其中 P613、P1054 按第 1 步保持 opaque。
- **静态显示上下文的限制：**仅当目标已由第 2 步常见编号记录唯一确定、命令形式无需宏展开且不依赖页码/外部文件/语言/属性列表时，可显示非权威编号上下文；名称、范围、排序和格式仍保留源码并等待引擎。任何不确定性都显示 opaque/Source，不得把局部近似结果标为 resolved。
- **聚焦测试：**每个相关 P ID 使用第 1 步精确选项 fixture，断言选项无损和分类不变；再分别加入字面量简单命令、动态 key、宏参数、多标签、缺失标签、外部文档和跨页情形，验证只有可证明子集有显示上下文，其余 opaque。英文、德文选项、中文及中英混排只检查当前 atom 行盒和保真，不要求浏览器复刻 cleveref/fmtcount 文案；代表样本的最终文本由第 8 步真实 XeLaTeX 局部结果验收，其余仅参数项不增加视觉验收。

### 5. hyperref 只提取当前行盒所需的最小外观参数，PDF 语义全部留引擎

- **目标：**保留 P005/P092/P198/P485/P874 的常见最小布局；其余 hyperref 行严格按第 1 步分为“仅参数”或 opaque。可对字面量 `\href{URL}{text}`、`\url`、`\hyperref[label]{text}`、`\hyperlink{name}{text}`、`\hypertarget{name}{text}` 和现有 `\autoref` 保留可见文本/占位，但浏览器内的链接外观和编辑导航不等于 PDF annotation、destination 或外部跳转实现。
- **真实差异：**`apps/web/latex/packages.mjs:30` 会依据 `href|url|hyperref|autoref` 推断 hyperref 依赖，`47-61` 却不提供选项分析；`reference-commands.mjs` 没有 href/url/hyperlink 节点，`inline.mjs:97-117` 遇到未识别命令会使该段富文本导入失败并回退 Raw；`references.js:138-143` 的 autoref 名称只是四种前端占位。项目没有由这些选项生成 PDF destinations/outlines/metadata 的 XeLaTeX 等价前端实现，本块也不新增。
- **窄修改范围：**只改 `packages.mjs` 的只读选项 span 分析、`reference-commands.mjs`/`inline.mjs` 的有限字面量命令读取、现有 inline atom 样式和 `paragraph-layout.js` 的测量接入。选项原文始终留在 preamble；只读分析应括号感知且不展开宏。仅在参数能静态映射到已有颜色/装饰且不改字体度量时应用最小外观；`linkcolor/citecolor/urlcolor/filecolor/anchorcolor/allcolors/hidelinks/pdfborder` 的未知值、空值、宏值和无法证明的混色保留原文并诊断，不实现完整 xcolor，也不新增 PDF 边框/OCG。
- **明确排除：**`bookmarks*`、`pdf*`、`unicode/pdfencoding`、`hypertexnames/plainpages`、`linktocpage`、`hyperindex`、`backref/pagebackref`、`hyperfootnotes/hyperfigures`、`hypcap/bookmark`、`raiselinks` 的 PDF 效果均等待 XeLaTeX。组合行中允许提取的颜色或 breaklinks 子集不改变其他键的 opaque 状态。P151/P513/P514/P888/P891–P896 的 `pdftex/dvips/tex4ht` 不静默改写成 XeTeX 驱动；保留源码并呈现真实 XeLaTeX 日志中的冲突/错误，P472 的 `...` 不发明含义。
- **聚焦测试：**逐 P ID 断言完整选项串不变，并单独断言被提取子集与未解释子集，禁止只测“颜色生效”。中英混排可见链接文本检查当前段落断行、baseline 和高度；颜色/装饰不能改变字宽。真实 XeLaTeX 负责最终 GoTo、URI、GoToR、Annots、Dest、Outlines、PageLabels、Info 和 OpenAction；本块不逐项验收这些 PDF 对象，也不以前端 DOM 或自建 PDF 字典代替，只验证可见文本的局部行盒与源码往返。

### 6. URL 只维持最小断行和局部框稳定，其余链接辅助包保持 opaque

- **目标：**P021/P266 只覆盖常见字面量 URL 在当前段落中的默认断点和 `hyphens` 增量；P111 仅在能静态取得 xurl 断点参数时提供“仅参数”上下文。P218 的驱动相关 breakurl、P803 的脚注往返、P866 的 destination 优化、P867 的 dtx 链接和 P868 的 natbib/hyperref 协调全部保持 opaque，不逐包复刻。
- **真实差异与窄范围：**`packages.mjs:30` 能推断 url/hyperref 依赖，但当前没有 URL atom；`paragraph-layout.js:184-204` 只有 ref 的 CJK 特判。只改字面量 URL 的局部 lexer、现有段落 items 生成和 atom 样式，复用 `group()`/trivia 处理，不建立通用 verbatim 宏执行器。`\urldef`、动态 URL、verbatimesque 特殊 catcode、未知转义或不能证明的驱动行为保持 Raw；URL 不能安全拆分时应作为单个 opaque box 并报告可能溢出，不能随意在任意字符后断行来“避免溢出”。
- **聚焦测试：**以 [url](https://mirrors.ctan.org/macros/latex/contrib/url/url.pdf) 和 [xurl](https://mirrors.ctan.org/macros/latex/contrib/xurl/xurl.pdf) 的真实 XeLaTeX 结果为依据，覆盖长英文 URL、中文前后文本、混排 query/fragment、`%_#~`、连字符和多行 atom。比较允许断点的当前行宽、每行 baseline、高度和装饰范围，验证 `hyphens` 只增加其负责的断点；P111/P218 不凭包名猜 XeTeX 结果。opaque 四包及 P218 检查源码逐字往返、周围正文仍可编辑和明确诊断，最终脚注回跳/外部链接/文献链接交 XeLaTeX，opaque 占位按阶段一共用验收核对。

### 7. 三个环境全部以 opaque/Source 保真，不按名称模拟自定义副作用

- **目标：**E074 `reference`、E324 `refcontext`、E619 `references` 均执行第 1 步 opaque 分类。前端可以保留环境边界、编辑环境前后的普通文本并显示“由 XeLaTeX 排版”的诊断，但不得把环境名当作通用语义，也不要求在浏览器内实现 comment、biblatex refcontext 或语料自定义标题/脚注/锚点逻辑。
- **真实差异与窄范围：**`blocks.mjs:316-327,525-535` 会把未知环境保留为 Raw，并能拆分顶层环境前后的文本；`document-numbering.mjs:51-52` 又会在 Raw 处清空标签目标。只调整第 2 步所述 Raw 作用域边界和必要的环境分派，不新增三个环境的富文本节点。E074 在语料中的 comment 定义、E324 的 biblatex 局部文献上下文、E619 的脚注重置/`\phantomsection`/目录副作用都只作为真实 XeLaTeX fixture 的预期，不在 JS 重实现；Raw 内标签仍不得进入第 2 步索引。
- **聚焦测试：**从语料原定义提取最小 fixture，E074 验证环境体不进入前端编号索引且环境及定义源码无损；E324 验证 `{name}`、`[labelprefix=Q]`、`[sorting=nty]` 原样保留；E619 验证环境及其定义原样保留。引用标签、退出恢复、脚注字母、标题、目录项和锚点均交 XeLaTeX，这些 opaque 环境按[阶段一共用 opaque 验收](03-block-1a.md#7-把特殊选项和复杂环境固定在-opaquesource-边界杜绝静默映射)核对几何和分页。三者都放置英文、中文和中英混排前后段落，验证 opaque 不破坏相邻段断行、baseline、高度及既有文字/公式编辑。

### 8. 最后接合 XeLaTeX 结果与全量回归；没有结果通道就继续占位，不伪造收敛

- **目标与执行边界：**真实 XeLaTeX 是唯一权威：它运行宏包、读写 `.aux` 并多轮收敛，生成最终 PDF 文本和 destinations/annotations/outlines/metadata。前端只消费现有 XeLaTeX 结果通道已经提供的、带源码 revision/span 的显示上下文；若当前产品路径没有此通道，本块保留编号占位或 opaque/Source 和“等待 XeLaTeX”诊断即可，不新增通用执行器、不在浏览器解析 `.aux` 重放 TeX，也不把测试编译脚本变成产品架构。
- **真实差异与窄范围：**`document-numbering.mjs` 和 `references.js` 当前都只从编辑器文档同步推导，未消费 `.aux` 收敛结果；`apps/web/src/ui/native-tex-preview.mjs` 及 `apps/web/src/typesetting/rtex/` 是现有 LuaLaTeX 页面链，不得为本任务修改或冒充 XeLaTeX 通道。只允许在既有 XeLaTeX 结果入口与 `references.js` 之间增加窄适配；没有入口时不加产品代码。测试可用现有 `tests/chinese-xelatex.spec.mjs`、`tests/xe-reference-page.cjs` 和 `tests/tex-reference/` 的外部真实 XeLaTeX 流程生成权威结果，但不改 LuaLaTeX reference。
- **引擎验收：**常见最小布局与仅参数项选取代表样本，对原源码和 Lineae 无损往返后的源码分别运行 XeLaTeX；引用类样本编译至辅助文件稳定并保存日志，未收敛或驱动错误如实报告。只比较当前段落可见文本、引用编号和必要的逐字/逐行 bbox，验证局部断行、baseline、高度与平滑修正；PDF destinations/annotations/outlines/metadata 由 XeLaTeX 负责，不逐项建立前端验收要求。opaque 项验收字节保真、明确诊断、权威版面和相邻段落稳定；编译失败的路径单列结果。
- **前端总验收：**128 个 ID 每项都有精确选项、分类、最小 fixture 和结果证据。常见最小布局/仅参数项目执行第 3 步英文、中文、中英混排当前段落断行、baseline、高度及引用更新平滑修正测试；opaque 项目必须逐字往返、保留诊断、周围内容可编辑且不得显示伪造 resolved 值。运行现有 references、document-numbering、latex codec、source-references、paragraph-layout 和 XeLaTeX 浏览器/PDF 回归，编辑标签前后文字与公式、撤销、重开和保存后，无关源码仍逐字不变。
- **完成顺序：**先保真矩阵，再 common label/ref，再行盒，再第三方参数，再 hyperref/URL 子集，再环境，最后才接代表样本的引擎结果和局部行盒回归；前一步未通过不得用后一步的宏包特例掩盖。任何失败先回到产生差异的最窄共享代码修复，不扩大为逐包语义实现。

## Agent 执行要求

- 严格按编号一次只领取并完成一个可验证、无已知 BUG 的子任务；该步源码、直接调用方、针对性测试、混排行盒检查和所需真实 XeLaTeX 对照全部通过后，才能开始下一步，禁止并行改多个语义层。
- 单任务只修改该步列出的窄范围及直接测试，不做无关重构、格式化、依赖升级或生成物手改；不新增 UI，不改 LuaLaTeX，不设计或引入通用 TeX 执行器，也不把现有 LuaLaTeX `rtex` 通道改名为 XeLaTeX。
- 必须完整执行本工作流并保留全部 128 个原 ID，但不得把“完整执行”重新解释成逐包完整复刻。每项必须有第 1 步规定的分类、原始选项、最小 fixture 与验收证据；复杂 cleveref/xr/zref/varioref/fmtcount 和 hyperref 组合按边界 opaque，不能为减少工作量删除样本，也不能为追求表面支持扩写 TeX 语义。
- 所有选项原样保留且无编辑 UI；不支持或不可静态证明的语法必须无损回退 opaque/Raw/Source 并提供诊断，不能用静默降级、硬编码名称或固定问号冒充已解决。常见最小布局只承诺局部编辑预览，最终引用、计数器、超链接和 PDF 对象始终以真实 XeLaTeX 为准。
- 英文、中文和中英混排的当前段落断行、baseline、高度、引用更新后的有限帧平滑修正，以及 opaque 的源码保真和诊断都是必检项；不得只比较截图或只跑单元测试。常见最小布局与仅参数的代表样本必须真实多轮编译并核对局部结果，失败和未收敛样本不得删除；opaque 必须核对 XeLaTeX 的真实占位与相邻断行、分页。
- 每完成一个编号步骤，重新打开并阅读 `docs/xelatex-documentclass-audit/workflow.md`，核对本步目标、剩余要求和 XeLaTeX-only 纪律后再继续；本文件只是修复计划，本次不修改实现、测试、配置或其他文档。
