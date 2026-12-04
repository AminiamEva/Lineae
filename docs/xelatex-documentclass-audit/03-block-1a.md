# 块 1A：article/report/book 文档类骨架——逐步修复方案

## 逐步修复方案

### 1. 固定 `document` 边界与文档类选项的无损读取基线

- **目标**：先保证 E019 `document` 的前言、正文、尾部边界稳定，再让类名和选项在“原样往返”和“语义分析”之间明确分工。覆盖 D002 `article`（无选项）、D017 `book`（无选项）、D072 `minimal`（无选项）、D113 `report`（无选项），并专门覆盖 D151 `article[\fsc]`、D152 `article[\papertype]`、D170 `article[draft, pdftex, a4paper, 12pt, openbib,]`（含末尾逗号）这类不能按普通枚举值清洗的输入。
- **窄代码范围**：只检查并在必要时修改 `apps/web/latex/document.mjs`、`apps/web/latex/counter-profile.mjs` 中读取 `documentclass` 的公共入口，以及它们现有的序列化调用点；不重排前言，不把宏展开，不改动 LuaLaTeX 路径，也不手改生成的 `apps/web/editor.mjs`。
- **权威行为**：[LaTeX 标准类文档](https://mirrors.ctan.org/macros/latex/base/classes.pdf)和 [LaTeX 类与包编写指南](https://mirrors.ctan.org/macros/latex/base/clsguide.pdf)区分文档类声明、全局选项和宏参数；标准类不是通用键值配置器。`minimal` 也是独立的极简类，而不是 `article` 的别名。未知选项是否被后续包消费、宏是否在 TeX 中展开、空选项如何诊断，都应由真实 XeLaTeX 决定，浏览器端不得把非法或未知输入擅自“修正”为另一份文档。
- **当前差异**：`apps/web/latex/document.mjs:1-44` 已按 `\begin{document}` / `\end{document}` 分离前言、正文和尾部，这是后续工作的基础；`apps/web/latex/counter-profile.mjs:30-63` 会拆分并 trim 选项用于分析，但没有保存一份可表达“未知、宏、空项、包定向选项”的完整语义分类。`apps/web/src/ui/style-presets.mjs:1-11` 又把缺失类默认为 `article`，因此必须避免将默认展示反写进 D072 或无类名的片段。
- **聚焦测试与真实 XeLaTeX PDF 比较**：扩充文档往返和类配置单元测试，逐字断言选项顺序、空白、宏 token、末尾逗号及 CRLF/LF；E019 缺失结束标记时维持现有降级行为，已支持段落不得吞入前言或尾部。为上述每个 D 行建立最小真实 XeLaTeX 编译样本，记录未知选项 warning/error 和实际默认行为；对能成功生成的 PDF，用 `pdfinfo -box`、`pdftotext -bbox-layout` 比较纸张、页数、文本和基线。英文、中文及 `中文 mixed Latin $x+1$` 三组正文都要验证，编译失败的非法样本保存日志，不能伪造“通过”的 PDF 结果。

### 2. 建立标准类与 extsizes 的字号、默认类能力配置

- **目标**：把字号从少数条件判断变为有依据的类能力数据，同时保持原选项文本不变。覆盖 D006 `article[11pt]`、D009 `article[12pt]`、D064 `article[10pt]`、D092 `article[a4paper,10pt]`、D153 `article[10pt,a4paper]`、D176 `article[letterpaper, 10pt]`、D188 `book[10pt,letterpaper]`、D192 `book[a4paper,10pt]`、D210 `extarticle[12pt]`、D211 `extbook[a4paper,8pt,twocolumn]`、D242 `report[10pt,a4paper]`、D243 `report[11pt]`，并回查第 1 步四个无选项类的默认字号。
- **窄代码范围**：优先在 `apps/web/latex/counter-profile.mjs` 或现有排版 profile 的单一共享位置补充 `classFamily`、字号能力和章节能力，再让 `apps/web/src/editor/typeset-pagination.js` 消费；不要给每个类复制一套编辑器节点或浏览器样式。
- **权威行为**：[标准类文档](https://mirrors.ctan.org/macros/latex/base/classes.pdf)规定标准 `article/report/book` 的常规字号选项为 10pt、11pt、12pt，缺省为 10pt；[extsizes 文档](https://mirrors.ctan.org/macros/latex/contrib/extsizes/extsizes.pdf)规定 `extarticle/extbook` 的扩展字号集合为 8pt、9pt、10pt、11pt、12pt、14pt、17pt、20pt。`extbook` 是带章节的书类，`extarticle` 不是；`minimal` 不提供完整 article 的章节、摘要和版面设施。
- **当前差异**：`apps/web/src/editor/typeset-pagination.js:406-439` 只显式识别 11pt 和 12pt，其余值按 10pt，故 D211 的 8pt 明确错误；`apps/web/src/ui/style-presets.mjs:1-11` 与 `apps/web/latex/counter-profile.mjs:30-63` 均未把 `extbook` 纳入章节类，且后者对默认计数器深度的判断也依赖这一不完整集合。
- **聚焦测试与真实 XeLaTeX PDF 比较**：为每个合法字号和每个 extsizes 字号做参数化测试，同时断言未知字号（例如第 5 步 D161）不进入合法集合。真实 XeLaTeX PDF 至少比较正常字、标题、公式上下文字号、行距和页面尺寸；D210/D211 必须与相同选项的 `extarticle/extbook` 独立编译，不能用 article/book 代替。英文、中文、CJK-Latin 混排各含一段正文、一个标题和 `$E=mc^2$`，核对 PDF 文本不丢字且字号、行距与浏览器 profile 一致。

### 3. 对齐纸张、方向及标准类原生版面，而非只替换页面宽高

- **目标**：让纸张选项和方向进入同一版面 profile，并用 XeLaTeX 的真实 `\paperwidth`、`\paperheight`、`\textwidth`、`\textheight`、边距校准。覆盖 D005 `article[a4paper]`、D016 `article[a4paper,12pt]`、D035 `article[11pt,a4paper]`、D039 `article[a4paper,11pt]`、D055 `article[a4paper,oneside]`、D059 `report[a4paper,12pt]`、D065 `article[11pt, a4paper]`、D066 `book[a4paper]`、D073 `report[a4paper]`、D086 `article[11pt,letterpaper]`、D088 `article[12pt, letterpaper]`、D090 `article[12pt,letterpaper]`、D156 `article[12pt,a4paper]`、D162 `article[a4paper, 11pt]`、D163 `article[a4paper, 12pt]`、D165 `article[a4paper,landscape]`、D167 `article[a5paper]`、D175 `article[letterpaper]`、D189 `book[12pt, a4paper]`、D190 `book[12pt,a4paper]`、D193 `book[a4paper,12pt]`。
- **窄代码范围**：限于 `apps/web/latex/geometry.mjs`、现有排版 profile 与页面 CSS 变量的连接；保留 `landscape` 原始选项，不在选项数组中排序或去重，不引入新的设置 UI。
- **权威行为**：[标准类文档](https://mirrors.ctan.org/macros/latex/base/classes.pdf)中的纸张选项同时参与正文尺寸计算，`landscape` 交换纸张方向并影响版面；oneside/twoside 的边距差异不能由纸张宽高单独表达。默认纸张应取当前 TeX Live 类实现的实际结果，而不是硬编码为跨环境永远相同的假设。
- **当前差异**：`apps/web/latex/geometry.mjs:96-111` 识别 a4/a5/letter/legal，否则回退 letter，并在没有 `geometry` 包时使用原生 margin preset；它尚不能证明上述所有类、字号和单双面组合与标准类正文盒一致。第 5 步的非标准拼写也不能在这里被静默改成合法纸型。
- **聚焦测试与真实 XeLaTeX PDF 比较**：为每个选项变体输出 TeX `\typeout` 的纸张和正文盒尺寸，再用真实 XeLaTeX PDF 的 MediaBox/CropBox 与文字 bbox 交叉校验；特别比较 D035/D039、D065/D162、D189/D190/D193 这些仅顺序或空白不同的输入应同义但源码不规范化。英文、中文和混排样本都放置长段落与一行公式，检查换行宽度、页数、文字位置；D165 额外验证旋转不是用 CSS 旋转页面冒充 landscape。

### 4. 对齐单双面、栏数、章节开口和 draft 的类级状态

- **目标**：准确表达选项优先级和类默认值，同时让现有栏数编辑只执行用户已经允许的修改。覆盖 D041 `book[12pt,letterpaper, openany]`、D042 `book[a4paper,oneside]`、D067 `book[twoside]`、D089 `article[12pt,draft,a4paper,twoside]`、D091 `article[a4paper, 10pt, twoside]`、D094 `article[twocolumn]`、D095 `article[twoside]`、D096 `article[twoside, 12pt]`、D097 `article[twoside,11pt]`、D099 `book[12pt,letterpaper]`、D100 `book[twocolumn]`、D115 `report[twoside]`、D155 `article[11pt,twoside]`、D157 `article[12pt,a4paper,twocolumn,twoside,draft]`、D158 `article[12pt,a4paper,twoside]`、D159 `article[12pt,letterpaper, onecolumn]`、D169 `article[draft]`、D181 `article[twocolumn, twoside]`、D194 `book[a4paper,12pt,oneside]`、D196 `book[oneside]`、D244 `report[12pt, a4paper, oneside, fleqn]`，并保留第 3 步 D055 的 oneside 组合。
- **窄代码范围**：`apps/web/latex/columns.mjs`、类 profile、章节开口与分页 profile；draft 的黑条/图形行为只接入现有排版抽象，不新增开关。`fleqn` 的数学细节留给第 5 步，但 D244 的单双面组合必须在这里回归。
- **权威行为**：[标准类文档](https://mirrors.ctan.org/macros/latex/base/classes.pdf)规定 article/report 默认 oneside，book 默认 twoside；book 默认 openright，report 默认 openany，显式 openany/openright 和 oneside/twoside 控制章节开口。`twocolumn` 与 `onecolumn` 是类级栏数状态，draft 影响 overfull rule 等标准类行为；不能仅凭选项是否出现推断全部冲突语义，须以实际类源码和编译结果为准。
- **当前差异**：`apps/web/latex/columns.mjs:1-14` 仅把精确的 `twocolumn` 识别为双栏，其他一律单栏，并在现有写操作中删除后重加该选项；`apps/web/latex/counter-profile.mjs:30-63` 对 openright 的推导可让 extbook 出现“开口按书、章节却按 article”的矛盾。分页代码还没有由这些证据覆盖的 draft 和开口组合矩阵。
- **聚焦测试与真实 XeLaTeX PDF 比较**：参数化断言类默认、显式选项和源码往返；对现有栏数写操作分别测试未改动、切换双栏、切回单栏，保证非目标选项原样保留。真实 XeLaTeX PDF 比较章节首页、空白页、奇偶页边距、栏宽、跨栏标题及 draft overfull 标记；每个组合至少有一组英文、中文和混排长段落。D041/D042/D067/D194/D196 重点看书类开口，D094/D100/D157/D159/D181/D211 重点看栏数，D089/D157/D169 重点看 draft。

### 5. 保留并分类语言、数学、包定向、宏和无效选项，禁止静默正规化

- **目标**：对剩余特殊选项建立保守语义：已知标准选项可进入 profile，包定向选项只保留并供现有包分析使用，未知或错误拼写不被修正。覆盖 D043 `book[headsepline]`、D087 `article[11pt,table,a4paper]`、D093 `article[leqno,12pt]`、D114 `report[a4paper,BCOR=8.25mm]`、D154 `article[10pt,a4paper,ngerman]`、D160 `article[12pt,lettersize,twoside]`、D161 `article[9pt,letterpaper]`、D164 `article[a4paper,10pt,french]`、D168 `article[british,american,australian,canadian,newzealand,en-GG,en-JE,en-IM,en-MT,en-IE]`、D171 `article[en-GB,en-US,en-AU]`、D172 `article[english]`、D173 `article[english,a4paper,10pt]`、D174 `article[fleqn]`、D177 `article[ngerman]`、D178 `article[paper=a4]`、D179 `article[spanish]`、D191 `book[12pt,german,makeidx,oneside]`、D195 `book[letter,12pt]`、D245 `report[english]`，以及第 1 步 D151、D152、D170 和第 2 步 D211 的完整特殊组合。
- **窄代码范围**：共享类选项解析/profile、现有数学布局参数及包选项读取处；不实现 babel、KOMA-Script、xcolor、makeidx 或任意宏展开器，不新增语言选择 UI。若某行为属于其他块的包工作，本块只保证源码无损、不误判，并记录依赖。
- **权威行为**：[标准类文档](https://mirrors.ctan.org/macros/latex/base/classes.pdf)定义 `leqno` 将公式编号置左、`fleqn` 将显示公式左对齐，并定义 `openbib` 的开放书目格式；[LaTeX 类与包编写指南](https://mirrors.ctan.org/macros/latex/base/clsguide.pdf)说明类选项也可传给包。`headsepline`、`BCOR=8.25mm`、`paper=a4` 不是标准 article/report/book 的等价拼写；`lettersize`、`letter` 和标准 `9pt` 也不能凭名称猜成合法标准选项。语言选项是否有效取决于实际加载的语言包/类支持，不能在纯标准类测试中擅自补包后声称标准类已支持。
- **当前差异**：`apps/web/latex/geometry.mjs:96-111` 只识别标准纸型，故 D160/D178/D195 当前会走默认回退；这个回退可用于近似展示，却不能被描述为 XeLaTeX 等价。`apps/web/latex/counter-profile.mjs:30-63` 没有完整的 leqno/fleqn、语言及未知选项分类。D161 若按第 2 步的简单“合法字号列表”处理，应识别为标准 article 不支持的 9pt，而非套用 extsizes 规则。
- **聚焦测试与真实 XeLaTeX PDF 比较**：逐字往返所有选项，断言 `table/pdftex/makeidx` 等不丢失，语言选项顺序不改，宏不展开。真实 XeLaTeX 对 D093/D174/D244 比较公式编号侧、公式起始位置与多行公式，对 D170 比较有/无 `openbib` 的书目条目换行和缩进；对语言和包定向样本在“仅类”与“明确加载相应包”两种前言中分别保存日志，成功 PDF 才比较断词、标题语言和文本。D160/D161/D178/D195 保存 warning/error 和实际回退 PDF；英文、中文、混排三组都检查 `中文English、标点，$a_b$` 不增加空格、不改变 Unicode。

### 6. 统一 report/book/extbook 的章节导入、序列化、计数器和分页

- **目标**：复用 article 已有的正文、行内/显示公式与标题编辑链，让 report、book、extbook 的 `\chapter` 在导入、编辑、导出和页面显示中始终是一级章节。重点回查 D017、D041、D042、D050 `book[12pt]`、D059、D066、D067、D099、D100、D188–D196 中所有 book 行、D211 `extbook[a4paper,8pt,twocolumn]`，以及 D073、D113、D114、D115、D242–D245 中所有 report 行；article、minimal、extarticle 不得因此获得 `\chapter`。
- **窄代码范围**：同时修正 `apps/web/src/ui/style-presets.mjs`、`apps/web/src/main.js`、`apps/web/latex/counter-profile.mjs`、`apps/web/src/editor/latex-codec.js`、`apps/web/src/editor/typeset-pagination.js` 对同一“是否有 chapter”条件的读取；保留 `apps/web/latex/headings.mjs`、`apps/web/latex/blocks.mjs` 的 heading/Raw 结构和现有 MathLive 节点。
- **权威行为**：[标准类文档](https://mirrors.ctan.org/macros/latex/base/classes.pdf)规定 report/book 提供 chapter，article 不提供；chapter 改变层级、section 重置及默认公式/图表计数器形式，章节首页采用相应 page style，book/report 的开口规则不同。[extsizes 文档](https://mirrors.ctan.org/macros/latex/contrib/extsizes/extsizes.pdf)把 extbook 定义为相应扩展书类，因此不能使用 article 的编号模型。
- **当前差异**：`apps/web/src/ui/style-presets.mjs:1-11` 和 `apps/web/latex/counter-profile.mjs:30-63` 的章节集合不含 extbook；`apps/web/src/main.js:2088-2104` 与 `apps/web/src/editor/typeset-pagination.js:406-439,973-1026` 只对精确的 book/report 设置 chapter 基准；`apps/web/src/editor/latex-codec.js:19-20,135-150` 也只对精确 book/report 序列化 chapter。因此 extbook 当前在导入、编号、导出和分页四处不一致。`apps/web/src/main.js:859-867` 已注册共享 Raw、MathNode、MathBlock 等节点，不需要另一套编辑器。
- **聚焦测试与真实 XeLaTeX PDF 比较**：扩展 `tests/book-report.test.mjs`、`tests/appendix.test.mjs` 和现有浏览器测试，逐类验证 part/chapter/section/subsection、星号标题、短标题、label、公式/图/表编号与交叉引用；extbook 导出不得退成 section，article/extarticle 编辑不得被改写为 chapter。每类都编辑英文、中文、混排标题及正文，并编辑 `$x$`、`\(...\)`、`equation`，断言源码仅目标文本变化。真实 XeLaTeX PDF 对比章节标题、编号、章节页眉页脚、开口页、公式编号和 PDF 文本，D211 同时检查 8pt 与双栏。

### 7. 保持 matter 是结构命令，并修复其页码与章节状态

- **目标**：完善已有 `\frontmatter`、`\mainmatter`、`\backmatter` 原子结构节点，明确它们与 E520 `frontmatter` 环境不是同一语法；在 book/extbook 中保持罗马数字前置页、Arabic 正文重启和后置不编号章节，在不支持这些命令的类中不凭空赋予标准语义。
- **窄代码范围**：`apps/web/latex/blocks.mjs`、`apps/web/src/editor/appendix.js`、`apps/web/src/editor/latex-codec.js`、`apps/web/latex/heading-numbering.mjs`、`apps/web/latex/document-numbering.mjs`、分页中的 matter 状态；不建立名为 frontmatter 的新 UI，也不把环境 E520 自动转换为命令。
- **权威行为**：[标准类文档](https://mirrors.ctan.org/macros/latex/base/classes.pdf)定义 book 的三个 matter 命令：frontmatter 使用小写罗马页码并关闭章节编号，mainmatter 恢复 Arabic 页码并从 1 重启，backmatter 关闭章节编号但不另起一套页码。它们是命令而非标准 book 环境；其他类或自定义类可能定义同名环境，必须按提供者处理。
- **当前差异**：`apps/web/latex/blocks.mjs:316-365,503-575` 已将三个命令导入为 `matterStart`，`apps/web/src/editor/appendix.js:1-16` 定义原子节点，`apps/web/src/editor/latex-codec.js:135-150` 保留命令序列化；`apps/web/latex/document-numbering.mjs:57-72` 已实现罗马数字和 mainmatter 重启。缺口在于 `apps/web/src/editor/typeset-pagination.js:973-1026` 仍以精确 book/report 限制章节页，extbook 不会完整进入此模型，而且现有测试仅覆盖少量页码和命令往返。
- **聚焦测试与真实 XeLaTeX PDF 比较**：覆盖 front/main/back 的排列、缺省 mainmatter、星号章节、目录条目和连续页码，断言 article/report/minimal 中未定义或不同语义不会被伪造。真实 XeLaTeX PDF 用 book 与 extbook 各编译“前置章节+正文两章+后置章节”，比较每页页码、章节编号、目录和奇偶开口；英文、中文、混排标题及含数学的正文均须可编辑并逐字往返。

### 8. 按类和选项修复标准 `abstract` 的语义与样式，同时保留富文本和数学

- **目标**：完善 E078 `abstract`：article 非 titlepage、article titlepage、report、双栏及 book/minimal 未定义情形必须区分，不把一种 blockquote 样式套给所有类。关联 D180 `article[titlepage]`、D094 `article[twocolumn]`、D100 `book[twocolumn]`、D157 `article[12pt,a4paper,twocolumn,twoside,draft]`、D166 `article[a4paper,twocolumn]`、D181 `article[twocolumn, twoside]` 等双栏行，以及 D017、D072、D113、D210、D211 的类差异。
- **窄代码范围**：`apps/web/latex/text-environments.mjs` 的现有 abstract 节点、类 profile、`apps/web/src/editor/paper-behavior.js` 的摘要名称、`apps/web/pages.css` 的摘要样式；复用 source-sync 和数学节点，不新增摘要编辑 UI。
- **权威行为**：[标准类文档](https://mirrors.ctan.org/macros/latex/base/classes.pdf)规定摘要是否可用及其版面依赖类和 titlepage/栏数：不能假设 book 或 minimal 有标准 abstract，也不能把 report 与 article 的标题页策略混同。[abstract 包文档](https://mirrors.ctan.org/macros/latex/contrib/abstract/abstract.pdf)提供的扩展功能（包括 onecolabstract）只有加载该包时才适用，不能倒推为标准类行为。
- **当前差异**：`apps/web/latex/text-environments.mjs:4-9,29-64` 已把 abstract 解析成保留环境包装、段落、样式和数学的可编辑 blockquote；但 `apps/web/src/editor/paper-behavior.js:527-528` 只有中文 profile 名称或 `Abstract`，`apps/web/pages.css:297-298` 只有统一 2em 左右边距、两端对齐和居中粗体伪标题，未表达类、titlepage、双栏差异。`tests/text-environments.test.mjs:14-110` 已覆盖往返、混合换行、Raw 子节点和数学，应保留这些安全性质。
- **聚焦测试与真实 XeLaTeX PDF 比较**：先保留全部现有 abstract 单元/源同步测试，再加类与选项矩阵；对 book/minimal 的未定义环境保留 Raw 和编译诊断，不强行可编辑化。真实 XeLaTeX PDF 比较摘要标题、宽度、缩进、字号、分页和双栏位置，D180 与默认 article 成对比较。每组使用英文、中文、CJK-Latin 混排摘要，内含粗体、两段文本和 `equation`；编辑一个字符或公式后，环境边界、其他类选项和相邻正文必须原样保留。

### 9. 区分标准 `titlepage` 与 titling 包的 `titlingpage`

- **目标**：为 E258 `titlepage` 和 E390 `titlingpage` 建立提供者感知的导入与展示策略：前者按标准类语义处理，后者只有前言加载 `titling` 时才进入对应路径；未知提供者保持 Raw，绝不把两者互换。
- **窄代码范围**：`apps/web/latex/blocks.mjs` 的顶层环境分派、`apps/web/latex/text-environments.mjs`（仅当复用其容器确能保持语义时）、前言包检测、现有 title/page profile 和 source-sync；不实现完整 titling 包命令集，不新增标题页 UI。
- **权威行为**：[标准类文档](https://mirrors.ctan.org/macros/latex/base/classes.pdf)定义标准 `titlepage` 环境及 article 的 titlepage 类选项；[titling 包文档](https://mirrors.ctan.org/macros/latex/contrib/titling/titling.pdf)定义扩展标题页机制，包括 `titlingpage`。环境存在性和页码/页面样式取决于类与包，不能把 `\maketitle`、titlepage 选项、titlepage 环境和 titlingpage 当作同一种节点。
- **当前差异**：`apps/web/latex/text-environments.mjs:4-9,29-64` 仅识别 abstract/center/quote，因此 E258/E390 目前经 `apps/web/latex/blocks.mjs:316-365,503-575` 的未知环境回退成为 Raw；`apps/web/latex/document-metadata.mjs:8-39` 只编辑前言 title/author/date 并在需要时插入 `\maketitle`，并不理解标题页环境；`apps/web/src/editor/typeset-pagination.js:360-391` 已有标题页 plain page 处理，可复用但不能据此声称支持 titlingpage。
- **聚焦测试与真实 XeLaTeX PDF 比较**：对 article/report/book/extarticle/extbook 的 titlepage、D180 的 titlepage 选项加 `\maketitle`、加载 titling 的 E390、未加载 titling 的 E390 分别测试；空环境、注释、嵌套 center、数学和未知命令必须无损，无法安全编辑时保持 Raw。真实 XeLaTeX PDF 比较标题页页码、页样式、分页、标题位置及后续正文起始页；英文、中文、混排标题和作者均检查 PDF 文本与字体缺字日志，普通正文和数学编辑不得退化。

### 10. 为 appendix/appendices/frontmatter 环境建立作用域安全且提供者敏感的支持

- **目标**：处理 E451 `appendices`、E503 `appendix`、E520 `frontmatter`，但不与现有 `\appendix` 或 `\frontmatter` 命令混淆。优先保证未加载对应包、未知自定义类和未闭合作用域时完整 Raw 往返；只有确认提供者且能安全维护作用域时才开放内部文本编辑。
- **窄代码范围**：`apps/web/latex/blocks.mjs` 环境分派与作用域边界、前言包/类检测、现有 `appendixStart`/`matterStart` 和 heading-numbering；必要时新增内部环境状态节点，但不得新增 UI。不要把所有附录环境展开成永久命令，也不要在导出时改变章节结构。
- **权威行为**：[appendix 包文档](https://mirrors.ctan.org/macros/latex/contrib/appendix/appendix.pdf)提供 `appendices` 及 `(sub)appendices` 等环境，可形成局部附录作用域，和一次性 `\appendix` 开关不同；[标准类文档](https://mirrors.ctan.org/macros/latex/base/classes.pdf)中的 `\frontmatter` 是 book 命令而非通用环境。E503 单独的 `appendix` 与 E520 `frontmatter` 必须由实际加载的类/包决定，未知来源不能套用 appendix 包或 book 的语义。
- **当前差异**：`apps/web/latex/blocks.mjs:316-365` 只把命令 `\appendix` 和 matter 命令变成结构节点，E451/E503/E520 环境仍走 Raw；`apps/web/src/editor/appendix.js:1-16` 的原子节点没有结束边界，不能直接表达局部环境；`apps/web/latex/heading-numbering.mjs:24-108` 的 `\appendix` 状态会重置 chapter/section 并使用字母编号，不能直接无作用域复用。`tests/appendix.test.mjs:10-49` 已验证命令及 XeLaTeX 编号参考，可作为对照而非环境兼容证明。
- **聚焦测试与真实 XeLaTeX PDF 比较**：分别编译加载 appendix 包的 E451/E503、嵌套/连续环境、环境前后普通章节，以及明确提供 frontmatter 环境的自定义类样本；未加载提供者时保存未定义环境日志。真实 XeLaTeX PDF 比较作用域内 A/B 编号、子级编号、目录、环境结束后的编号恢复、frontmatter 页码和页样式；英文、中文、混排附录标题、正文及公式逐项比对。浏览器测试要求编辑支持区域内文本和数学只改变局部源码，任何跨越环境结束边界的不安全编辑均拒绝并保留 Raw。

### 11. 处理 `onecolabstract` 并完成全矩阵回归与真实 PDF 验收

- **目标**：最后支持 E758 `onecolabstract` 的提供者条件和双栏跨栏语义，并把前十步合成一个不含回归的 XeLaTeX 验收矩阵；不以“所有环境变成 Raw 也算稳定”替代已明确要求的标准环境支持，也不为支持环境牺牲 article 现有正文和数学编辑。
- **窄代码范围**：`abstract` 包检测、E758 的环境导入/序列化、现有双栏分页与摘要样式，以及本块已有测试/fixture/reference 生成脚本；不修改 LuaLaTeX profile 或生成 Lua 参考，不新增 UI。实现源码修改后只通过项目既有构建生成 bundle。
- **权威行为**：[abstract 包文档](https://mirrors.ctan.org/macros/latex/contrib/abstract/abstract.pdf)提供 `onecolabstract`，用途是在双栏文档中排版单栏摘要；它不是标准 article 的默认可用环境。[标准类文档](https://mirrors.ctan.org/macros/latex/base/classes.pdf)和 [extsizes 文档](https://mirrors.ctan.org/macros/latex/contrib/extsizes/extsizes.pdf)仍是类/栏数/字号比较基准。
- **当前差异**：E758 与 E258/E390 一样不在 `apps/web/latex/text-environments.mjs:4-9` 的支持列表，当前只能 Raw；`apps/web/latex/columns.mjs:1-14` 虽能读 twocolumn，`apps/web/pages.css:297-298` 却只有单栏通用摘要样式。现有 `tests/tex-reference/measure.py:1` 明确只测量水平、单栏 article PDF，不能直接拿来验收双栏、章节开口、标题页和 matter；`tests/tex-reference/generate.py:41-47,74-88` 的现有用例生成范围同样不足。
- **聚焦测试与真实 XeLaTeX PDF 比较**：为加载/未加载 abstract 包、one/twocolumn、article/extarticle 分别测试 E758，未知情形 Raw 往返。扩展现有 XeLaTeX reference 流程以记录每页尺寸、栏区域、标题/摘要/章节/页码 bbox、公式编号和字体；使用真实 XeLaTeX 生成 PDF，再用 `pdfinfo -box`、`pdffonts`、`pdftotext -bbox-layout` 与 PyMuPDF 提取结果和 Chromium 输出比较，禁止以浏览器自身数值作为参考。最终逐项执行本块所有 D 行（含每个选项变体）和 E019/E078/E258/E390/E451/E503/E520/E758；每类至少运行英文、中文和 CJK-Latin 混排正文，包含标题、摘要、段落、粗斜体、行内/显示数学和 label。检查源字节往返、局部编辑 diff、AST/类 profile、浏览器分页、真实 PDF 和编译日志，任何非法原始样本都以其实际 warning/error 为预期而非静默修复。

## Agent 执行要求

- 每次只承担上述一个可独立验证的子任务，完成实现、针对性单元测试、浏览器检查及真实 XeLaTeX PDF 对照并确认无回归后，才进入下一项；不得并行修改相互依赖的类 profile、序列化和分页后一次性猜测结果。
- 严格遵守每步的窄代码范围，不做无关重构、格式化、依赖升级、生成物手改或其他文档块工作；不新增 UI，不改变 LuaLaTeX 行为。发现属于后续块的问题时只记录最小依赖，不借机扩大本块实现。
- 必须完整执行这一整套实质性工作流，不能用只加类名判断、只更新 fixture、只比较截图、只跑旧测试、只让 Raw 往返或只抽测几个 D/E ID 来缩短流程。每个分配 ID 和选项变体都要有可追踪证据；真实 XeLaTeX 编译失败必须保存并分析日志，不能删除失败样本。
- 所有源保留、文本/数学编辑、英文/中文/混排和 PDF 检查都是验收条件。先运行相关既有测试再新增回归，修改共享逻辑后重跑 article、report、book、minimal、extarticle、extbook 的完整本块矩阵。
- 每完成一个工作块后重新阅读 `docs/xelatex-documentclass-audit/workflow.md`，核对其引擎边界、证据和验收要求，再继续下一块；本文件是修复计划，不在本任务中修改实现、测试、配置或其他文档。
