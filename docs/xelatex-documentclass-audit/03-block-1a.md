# 块 1A：六类文档骨架与当前段落行盒——逐步修复方案

## 逐步修复方案

### 1. 固定局部排版边界、无损源码边界和全部 ID 的处置清单

- **目标**：本块的“支持”只指：为 `article/report/book/minimal/extarticle/extbook` 提供当前光标段落所需的行盒上下文，并保留章节、标准 `abstract`、标准 `titlepage`、`\appendix` 等常见结构的现有编辑链。上下文仅含 `linewidth`、段前/段后 skip、`parindent`、family/series/shape/size、`baselineskip`、左右缩进、CJK 禁则/标点压缩及内部 penalty 提示。真实 TeX 语义、跨页决策、复杂浮动、全局编号/页码/开口和宏包副作用均由真实 XeLaTeX 决定；不实现通用 TeX 解释器、完整排版引擎或新的编辑 UI。E019 和所有选项必须先无损保留，再提取上述必要参数。
- **真实源码差异**：`apps/web/latex/document.mjs` 已能分离前言、正文和尾部，并保留缺失 `\end{document}` 时的降级入口；`apps/web/src/editor/source-sync.js` 已把原始源码作为权威并限制局部写回。相对地，`apps/web/latex/counter-profile.mjs` 与 `apps/web/latex/typeset-layout.mjs` 各自用正则读取类名和选项，会 trim 分析副本且缺省时按 article 处理，没有“已识别必要参数/未支持选项”的明确边界。原前言本身不应因分析而被重写。
- **窄代码范围**：只在这两个现有 profile 入口及 `document.mjs`、`source-sync.js` 的现有调用点补齐原始类名/选项切片、已知选项白名单和 `unsupportedClassOptions` 诊断数据；诊断只供布局与测试，不新增提示 UI。序列化继续写回原始前言，宏不展开，空项不去掉，顺序和空白不规范化。下表是本块不可删减的 ID 清单：“最小局部布局”不代表整页等价，“opaque/Source”表示不富文本化、不猜语义，只保留源码及其中可独立识别的类参数。
- **聚焦验证**：先跑现有 document/source-sync 往返测试，再用下表逐项建立追踪断言。D 行验证类参数或 opaque 状态，E 行验证结构或 Raw/Source 边界；所有行检查 LF/CRLF、注释和非目标字节不变。D151、D152、D170 额外逐字断言宏 token、`pdftex/openbib` 和末尾逗号；缺类片段不得把展示默认值写回源码。

| ID | 最小局部布局或常见结构支持 | opaque/Source 边界 |
|---|---|---|
| D002 | article 默认字号、基线、缩进、行宽 | 其他前言语义不展开 |
| D005 | 上述参数 + a4paper 对应行宽/可用高度 | 不复刻整页对象 |
| D006 | article 11pt 参数 | 其余语义交 XeLaTeX |
| D009 | article 12pt 参数 | 其余语义交 XeLaTeX |
| D016 | article a4paper + 12pt | 不做全局页面语义 |
| D017 | book 默认参数 + chapter/appendix 常见结构 | 开口、全局页码交 XeLaTeX |
| D035 | article 11pt + a4paper | 选项原顺序保留 |
| D039 | article a4paper + 11pt | 选项原顺序保留 |
| D041 | book 12pt + letterpaper + chapter；openany 仅作结构参数 | 实际开口/空白页交 XeLaTeX |
| D042 | book a4paper + oneside + chapter | 奇偶页全局效果交 XeLaTeX |
| D043 | book 默认参数 + chapter | `headsepline` opaque/Source，不映射页眉线 |
| D050 | book 12pt + chapter | 其余语义交 XeLaTeX |
| D055 | article a4paper + oneside | 不模拟全篇单双面页面 |
| D059 | report a4paper + 12pt + chapter | 开口与全局页码交 XeLaTeX |
| D064 | article 10pt 参数 | 其余语义交 XeLaTeX |
| D065 | article 11pt + a4paper | 原空白保留 |
| D066 | book a4paper + chapter | 全局页面语义交 XeLaTeX |
| D067 | book twoside 所需的局部宽度参数 + chapter | 奇偶边距和开口交 XeLaTeX |
| D072 | minimal 的基本字号、基线、缩进和行宽 | 不补 article 的章节/abstract/titlepage；未知结构 Source |
| D073 | report a4paper + chapter | 全局页面语义交 XeLaTeX |
| D086 | article 11pt + letterpaper | 其余语义交 XeLaTeX |
| D087 | article 11pt + a4paper | `table` opaque/Source，不推断 xcolor |
| D088 | article 12pt + letterpaper | 原空白保留 |
| D089 | article 12pt + a4paper + twoside；draft 只供 overfull/penalty 提示 | 图形和全局 draft 副作用 Source/XeLaTeX |
| D090 | article 12pt + letterpaper | 其余语义交 XeLaTeX |
| D091 | article a4paper + 10pt + twoside | 原空白保留；全局页面语义交 XeLaTeX |
| D092 | article a4paper + 10pt | 其余语义交 XeLaTeX |
| D093 | article 12pt；`leqno` 仅传当前 display 的编号侧别 | 编号值和全局引用交 XeLaTeX |
| D094 | article twocolumn 的当前栏 `linewidth` | 跨栏、浮动和栏平衡交 XeLaTeX |
| D095 | article twoside 所需局部参数 | 奇偶页全局效果交 XeLaTeX |
| D096 | article twoside + 12pt | 原空白保留 |
| D097 | article twoside + 11pt | 全局页面语义交 XeLaTeX |
| D099 | book 12pt + letterpaper + chapter | 开口和页码交 XeLaTeX |
| D100 | book twocolumn 的当前栏宽 + chapter | 跨栏和栏平衡交 XeLaTeX |
| D113 | report 默认参数 + chapter | 全局页面语义交 XeLaTeX |
| D114 | report a4paper + chapter | `BCOR=8.25mm` opaque/Source，不映射为标准边距 |
| D115 | report twoside 所需局部参数 + chapter | 奇偶页全局效果交 XeLaTeX |
| D151 | article 默认局部参数 | `\fsc` opaque/Source，不展开、不改写 |
| D152 | article 默认局部参数 | `\papertype` opaque/Source，不展开、不改写 |
| D153 | article 10pt + a4paper | 其余语义交 XeLaTeX |
| D154 | article 10pt + a4paper | `ngerman` opaque/Source，不推断语言包 |
| D155 | article 11pt + twoside | 全局页面语义交 XeLaTeX |
| D156 | article 12pt + a4paper | 其余语义交 XeLaTeX |
| D157 | article 12pt + a4paper + twocolumn + twoside；draft 仅作提示 | 跨栏、图形和全局副作用交 XeLaTeX |
| D158 | article 12pt + a4paper + twoside | 全局页面语义交 XeLaTeX |
| D159 | article 12pt + letterpaper + onecolumn | 原空白保留 |
| D160 | article 12pt + twoside | `lettersize` opaque/Source，不改成 letterpaper |
| D161 | article letterpaper；9pt 标为不支持 | 9pt 不套用 extsizes、不静默改成 10pt，源码保留 |
| D162 | article a4paper + 11pt | 原空白保留 |
| D163 | article a4paper + 12pt | 原空白保留 |
| D164 | article a4paper + 10pt | `french` opaque/Source |
| D165 | article a4paper + landscape 的局部行宽/可用高度 | 不做 CSS 旋转冒充 TeX，也不复刻整页 |
| D166 | article a4paper + twocolumn 的当前栏宽 | 跨栏和栏平衡交 XeLaTeX |
| D167 | article a5paper | 其余语义交 XeLaTeX |
| D168 | article 默认局部参数 | 全部语言/地区选项 opaque/Source，顺序不改 |
| D169 | article 默认参数；draft 仅作 overfull/penalty 提示 | 图形和全局 draft 副作用 Source/XeLaTeX |
| D170 | article a4paper + 12pt；draft 仅作提示 | `pdftex`、`openbib`、空选项 opaque/Source，末尾逗号不改 |
| D171 | article 默认局部参数 | `en-GB/en-US/en-AU` opaque/Source |
| D172 | article 默认局部参数 | `english` opaque/Source |
| D173 | article a4paper + 10pt | `english` opaque/Source |
| D174 | article 默认局部参数；`fleqn` 仅传当前 display 的左移与缩进 | 宏定义和全局数学状态交 XeLaTeX |
| D175 | article letterpaper | 其余语义交 XeLaTeX |
| D176 | article letterpaper + 10pt | 原空白保留 |
| D177 | article 默认局部参数 | `ngerman` opaque/Source |
| D178 | article 默认局部参数 | `paper=a4` opaque/Source，不静默映射为 a4paper |
| D179 | article 默认局部参数 | `spanish` opaque/Source |
| D180 | article titlepage 选项影响的标准 abstract/`\maketitle` 局部上下文 | 复杂标题宏和真实分页/页码交 XeLaTeX |
| D181 | article twocolumn + twoside 的局部参数 | 原空白保留；跨栏/奇偶页交 XeLaTeX |
| D188 | book 10pt + letterpaper + chapter | 全局页面语义交 XeLaTeX |
| D189 | book 12pt + a4paper + chapter | 原空白保留 |
| D190 | book 12pt + a4paper + chapter | 与 D189 同参数但源码不规范化 |
| D191 | book 12pt + oneside + chapter | `german/makeidx` opaque/Source |
| D192 | book a4paper + 10pt + chapter | 全局页面语义交 XeLaTeX |
| D193 | book a4paper + 12pt + chapter | 选项原顺序保留 |
| D194 | book a4paper + 12pt + oneside + chapter | 开口与全局页码交 XeLaTeX |
| D195 | book 12pt + chapter | `letter` opaque/Source，不改成 letterpaper |
| D196 | book oneside + chapter | 开口与全局页码交 XeLaTeX |
| D210 | extarticle 12pt 参数 | 不退化为 article 的其他语义 |
| D211 | extbook a4paper + 8pt + twocolumn + chapter | 跨栏、开口和全局页码交 XeLaTeX |
| D242 | report 10pt + a4paper + chapter | 全局页面语义交 XeLaTeX |
| D243 | report 11pt + chapter | 全局页面语义交 XeLaTeX |
| D244 | report 12pt + a4paper + oneside + chapter；`fleqn` 仅传当前 display 的左移与缩进 | 宏定义和全局数学状态交 XeLaTeX |
| D245 | report 默认参数 + chapter | `english` opaque/Source |

| ID | 常见结构的最小支持 | opaque/Source 边界 |
|---|---|---|
| E019 | 保留 document 边界，正文普通段落使用局部行盒上下文 | 未闭合/非法结构维持降级或 Raw，不修复源码 |
| E078 | article/report/extarticle 的简单标准 abstract 保留文本/数学编辑及局部宽度、skip、字体上下文 | book/extbook/minimal 未定义形态及复杂宏内容 Raw/Source；完整分页交 XeLaTeX |
| E258 | 五个非 minimal 类的简单标准 titlepage 保留常见文本/数学编辑和局部段落上下文 | 复杂标题命令、全局页样式/页码交 XeLaTeX；不安全内容 Raw/Source |
| E390 | 无新增富文本支持 | `titlingpage` 整体 opaque/Source，不实现 titling 包 |
| E451 | 无新增环境编辑；独立 `\appendix` 命令仍在第 5 步保留 | `appendices` 环境整体 opaque/Source，不实现 appendix 包作用域 |
| E503 | 无新增环境编辑 | `appendix` 环境不等同 `\appendix`，整体 opaque/Source |
| E520 | 无新增环境编辑；book 的 `\frontmatter` 命令不与它混淆 | `frontmatter` 环境整体 opaque/Source |
| E758 | 无新增跨栏摘要编辑 | `onecolabstract` 整体 opaque/Source，不实现 abstract 包 |

### 2. 用六类真实类参数补齐字号、基线和段首缩进

- **目标**：以 LaTeX 内核 [source2e](https://mirrors.ctan.org/macros/latex/base/source2e.pdf) 和 [extsizes](https://ctan.org/pkg/extsizes) 官方资料为据，从当前 TeX Live 的 `article/report/book/minimal` 与 extsizes 的 `extarticle/extbook` 类文件提取本块所需的最小参数表：正常字号、`baselineskip`、`parindent`，以及常见标题所需的 size/series/before/after skip。article/report/book 支持 10/11/12pt，extarticle/extbook 支持 8/9/10/11/12/14/17/20pt；minimal 只保留自己的基本段落参数，不继承 article 的结构能力。覆盖第 1 步所有 D 行的字号部分，尤其 D006、D009、D050、D064、D092、D153、D176、D188、D192、D210、D211、D242、D243，以及无选项 D002、D017、D072、D113。
- **真实源码差异**：`apps/web/latex/typeset-layout.mjs` 的 `STANDARD_BASELINE/STANDARD_INDENT` 只有 10/11/12pt，未知字号落到 10pt；`typesetProfile` 对六类共用同一表，无法表达 D211 的 8pt 或 minimal 的有限能力。`apps/web/latex/counter-profile.mjs` 的章节集合不含 extbook。类文件和 XeLaTeX `\typeout` 才是参数权威，不能用浏览器默认行高反推。
- **窄代码范围**：只扩充 `typeset-layout.mjs` 的现有常量与 `typesetProfile` 返回字段，并在 `counter-profile.mjs` 复用明确的六类能力集合；不建立通用 `.cls` 读取器，不解析宏包，不改字体/MathLive 节点。未知或非法字号保留在 `unsupportedClassOptions`，展示回退必须标为非权威，不能伪装成合法选项。
- **聚焦验证**：参数化断言六类每个合法字号及默认值的 size/baseline/parindent，D161 的 article 9pt 必须保持不支持，D210/D211 必须走 extsizes。真实 XeLaTeX 对同一短段输出相关 TeX 参数，并只比较当前段落的断行、逐行基线和段落总高；英文、中文、`中文 mixed Latin $x+1$` 各一组，粗体/斜体/等宽切换不得改变源码或错误继承 family/series/shape。

### 3. 只提取纸型、方向和栏数对当前段落行宽及页溢出的必要影响

- **目标**：让 a4/a5/letter、landscape、onecolumn/twocolumn 及必要的 oneside/twoside 类默认进入同一局部 profile，得到当前段落的 `linewidth`、左右可用边界和用于稳定页溢出的正文可用高度。覆盖第 1 步所有纸型/方向/栏数行，包括 D005、D016、D035、D039、D055、D059、D065、D066、D073、D086、D088–D092、D094、D099、D100、D114、D153、D156–D159、D162–D167、D170、D173、D175、D176、D181、D188–D194、D211、D242、D244。
- **真实源码差异**：`apps/web/latex/geometry.mjs` 只有固定纸型和一套标注为“10pt article”的原生 margin preset，却会被其他类和字号复用；未知纸型回退 letter。`apps/web/latex/columns.mjs` 只识别精确的 `twocolumn`，`typeset-layout.mjs` 没有完整的类/字号/栏宽参数。当前局部排版需要真实 `textwidth/columnwidth/textheight`，不需要复刻完整页面、奇偶空白页或跨栏浮动。
- **窄代码范围**：限于 `geometry.mjs` 的原生类尺寸数据、`typeset-layout.mjs` 的局部宽度/高度输出和 `columns.mjs` 的既有读写连接；按真实类文件记录六类已支持组合的 `textwidth/textheight/columnsep` 等少数值，不实现 geometry 包，不扩展纸型，不新增页面设置 UI。已有栏数写操作只能修改目标选项，其他已知或 opaque 选项逐字保留。
- **聚焦验证**：D035/D039、D065/D162、D189/D190/D193 验证“参数相同、源码不规范化”；D160/D161/D178/D195 验证非标准拼写绝不进入合法纸型。每类选代表组合，以 XeLaTeX 参数输出和当前段落 PDF 文本 bbox 核对行宽、断行与段落总高；英文、中文、CJK–Latin 混排各包含长段、标点和行内公式。只检查当前段落下缘及紧邻下一段的页溢出是否稳定、重复测量不来回跳页，不要求整篇页数或所有页面对象一致；D165 不得用 CSS 旋转代替类参数。

### 4. 将类 profile 接入现有当前段落行盒布局，而不是新增排版引擎

- **目标**：统一生成当前光标段落的行盒上下文：`linewidth`、before/after skip、`parindent`、family/series/shape/size、`baselineskip`、left/right indent、CJK 禁则/标点压缩和 penalty 提示。普通段落及本块支持的标题、abstract、titlepage 都复用同一入口；新逻辑只服务 XeLaTeX 的当前段落测量，其他块仍走原有展示，分页只消费稳定的行高和段落总高。
- **真实源码差异**：`apps/web/src/typesetting/paragraph-layout.js` 已有 box/glue/penalty、英文断词、CJK glue、禁则和标点压缩，但尺寸主要来自 DOM computed style；`paragraph-parameters.mjs` 已有 TeX 单位、penalty 和 CJK 参数工具；`typeset-pagination.js` 与 `layout-geometry.js` 已测量行和基线。缺的是第 2/3 步类参数到这些现有接口的窄适配，而不是另一套断行器。`source-sync.js` 已能限制局部写回，不应为排版复制一份文档语义树。
- **窄代码范围**：只在 `typeset-layout.mjs` 输出一个现有 profile 的局部上下文字段，在 `paragraph-layout.js`/`paragraph-parameters.mjs` 的 XeLaTeX 分支读取它，并在 `typeset-pagination.js` 复用所得行盒基线和总高；family/series/shape 继续来自现有 marks/DOM，CJK 继续调用现有 `cjk-punctuation`、`cjk-glue` 和 paragraph token 逻辑。penalty 提示仅作为内部测量/测试数据，不加可视化面板；不改 LuaLaTeX 分支，不增加通用宏求值或全局状态扫描。
- **聚焦验证**：对同一当前段落断言行盒 item、断行位置、每行基线、总高及紧邻下一段溢出结果；光标在同段移动和重复选择不应改变结果。覆盖正常/粗体/斜体/等宽/字号变化、首段缩进与 `\noindent`、左右缩进、段前后间距，以及中文行首行尾禁则、连续标点压缩、英文断词和 `中文English、标点，$a_b$`。真实 XeLaTeX 只作为这些聚焦数值的参考；浏览器自身数值不能充当权威，且不得要求 PDF 对象级一致。

### 5. 保留章节、`\appendix` 和 matter 命令的常见编辑与局部标题行盒

- **目标**：复用 article 的文字/数学编辑链，保留 part/chapter/section/subsection、星号/短标题/label、`\appendix`、`\frontmatter/\mainmatter/\backmatter` 的导入、导出和局部标题样式。report/book/extbook 有 chapter，article/extarticle/minimal 不新增 chapter；extbook 必须在导入、序列化和局部布局中使用书类层级。标题只再现当前标题段落的字体、基线、缩进和前后 skip，编号可沿用现有非权威提示，但真实计数器、目录、页码重启、章节开口和全局副作用由 XeLaTeX 决定。覆盖第 1 步所有标有 chapter 的 D 行。
- **真实源码差异**：`apps/web/latex/blocks.mjs` 已导入 heading、`appendixStart` 和 `matterStart`，`apps/web/src/editor/appendix.js`、`heading-numbering.mjs`、`document-numbering.mjs` 已有结构/编号提示；但 `apps/web/src/editor/latex-codec.js` 只对精确 book/report 序列化 chapter，`style-presets.mjs`、`main.js`、`typeset-pagination.js` 和 `counter-profile.mjs` 对 extbook 的能力判断不一致。现有 matter 节点没有结束边界，不能拿来表达 E451/E503/E520 环境。
- **窄代码范围**：只统一上述现有判断为同一六类能力值，并把第 2/4 步的标题参数接到已有 heading 节点；保留 Raw、MathNode、MathBlock、source-sync 和有序源码结构。不重写计数器/目录系统，不新增章节或附录 UI，不把 `\appendix` 扩展成 appendix 包环境，不为了实现 openany/openright 增加空白页模拟。
- **聚焦验证**：扩展 `tests/book-report.test.mjs`、`tests/appendix.test.mjs` 的聚焦用例，逐类检查 chapter 层级、星号/短标题/label、extbook 导出、article/extarticle/minimal 不升级标题，以及 `\appendix` 和 matter 命令逐字往返。编辑英文、中文、混排标题及段内公式，只改变目标源码。真实 XeLaTeX 对照当前标题及其后首段的断行、基线、skip 和总高；编号/开口/页码只记录权威结果，不要求浏览器全篇复刻。

### 6. 保留标准 abstract、titlepage 和 titlepage 选项的最小结构支持

- **目标**：E078 在 article/report/extarticle 中保留简单摘要的文本、数学和环境包装，按类、D180 titlepage 选项及栏数提供当前摘要段落的窄宽度、左右 indent、标题/正文字体和 before/after skip；book/extbook/minimal 不伪造标准 abstract。E258 在五个非 minimal 类中保留简单标准 titlepage 的常见内容编辑与局部段落上下文，D180 的 `\maketitle` 沿用现有元数据链。真实摘要分页、标题页页码/页样式及复杂标题宏交 XeLaTeX。
- **真实源码差异**：`apps/web/latex/text-environments.mjs` 目前不区分类地把 abstract/center/quote 导入为带 `environmentSource` 的 blockquote，`pages.css` 只有统一摘要样式；E258 则经 `blocks.mjs` 回退 Raw。`document-metadata.mjs` 已能编辑 title/author/date 并保留 `\maketitle`，`typeset-pagination.js` 已有标题页 plain-page 提示，但这些都不足以证明 titlepage 或 abstract 的完整语义。
- **窄代码范围**：只给 `text-environments.mjs` 的现有环境导入增加类能力/选项守卫，复用 `environmentSource` 与 `serializeTextEnvironment` 做局部编辑；在现有类 profile 和 `pages.css` 增加摘要/标题页所需的少量尺寸变量，并连接 `document-metadata.mjs` 已有 maketitle 状态。简单标准 titlepage 只有能复用同一安全包装时才导入，否则继续 Raw；不实现 titling/abstract 包，不新增摘要或标题页 UI，不追求整页对齐。
- **聚焦验证**：保留全部 `tests/text-environments.test.mjs` 往返与 source-sync 测试，增加 article 默认/D180、report、extarticle、双栏摘要及 book/extbook/minimal 未定义形态。E258 覆盖空环境、普通段落、粗斜体、数学、注释和不安全命令；只有安全子集可局部编辑，其余 Raw 往返。真实 XeLaTeX 对支持的简单样本只比较当前摘要/标题段落的断行、基线、总高和页溢出稳定性，英文、中文、CJK–Latin 混排均须无丢字、无额外空格、环境边界不变。

### 7. 把特殊选项和复杂环境固定在 opaque/Source 边界，杜绝静默映射

- **1A 纯前端实现边界：**先覆盖标准单栏 `article`、无选项 `appendix` 包及第一页可容纳的普通单行段落和 `appendices` 单行内容，支持环境开头的非负字面 `\vspace*{…pt}`。按类基线和 XeLaTeX 尺寸单位计算占位，并对照前后段落坐标。保留原始 Source。复杂宏、跨页、浮动、多栏及需要其他宏包语义的环境仍明确标记几何不可用，待权威布局接入后按同一规则补验。

**阶段一共用的 opaque 验收（1A–1F）。** opaque 表示源码保真，并由标准 XeLaTeX 决定其版面。对相同源码版本、主文件、依赖、字体和编译设置运行完整文档，使用可核验的源码区间与页面布局映射。Document 视图隐藏 opaque 的排版内容和源码，只在对应区域叠加 `Not rendered`，标记不参与断行、盒高或分页。Source 视图保留可编辑的完整源码。前端可以对静态可证明的子集实现局部参数，但只有与权威结果相等的版面才通过精确验收；不以特例估算替代未掌握语义的 opaque 几何。

- **成功编译且可定位：**页面、栏位、位置、宽度、高度、深度、跨页片段，以及前后内容的断行、基线和分页均采用 XeLaTeX 的权威布局。验收以相同页面坐标单位对比编译结果和 Document；只允许坐标单位换算造成的舍入。不可用代码行数、文字 bbox 或固定高度代替 TeX 盒与间距。行内内容关注宽、高、深和基线；影响外部版面的声明验证受影响内容的位置，确实没有可见范围的声明不新增占位。
- **编译失败、排版尚未返回或区域无法定位：**清楚区分相应状态，保留 Source 编辑及日志或诊断；不把旧源码版本、估算占位或空白当成本次的精确结果。嵌套范围按外层保护区处理，浮动及跨页内容逐页验证实际位置；相同源码重复刷新保持稳定，编辑后旧结果不得覆盖新版本。
- **最小回归：**保留逐字往返、相邻内容可编辑和相关 LF/CRLF 断言。含 `\vspace*{10pt}` 和 `\vspace*{150pt}` 的两个等行数块，必须在 Document 中体现真实的高度差和其后文本的位置变化；另外覆盖窄行内盒、零空间声明及跨页块。未知或编译报错的语料仅验失败路径；必须另有可编译的真实样例通过版面验收。


- **目标**：落实第 1 步表中所有 opaque 项：D043、D087、D114、D151、D152、D154、D160、D161、D164、D168–D173、D177–D179、D191、D195、D245 的指定未知/宏/语言/包定向选项，以及 D170 的 `pdftex/openbib/` 空项；E390、E451、E503、E520、E758 全部保持 opaque/Source。已知类参数仍可独立服务当前段落，但浏览器不得把 `headsepline` 当页眉包、`paper=a4` 当 a4paper、`letter` 当 letterpaper，也不得把五个复杂环境变成可编辑标准环境。D093/D174/D244 的 `leqno/fleqn` 只向现有 display 布局提供编号侧别、左移与缩进参数，不扩展为完整数学语义。
- **真实源码差异**：`geometry.mjs` 目前对未知纸型回退 letter，`typeset-layout.mjs` 对未知字号回退 10pt，若不带不支持状态就会形成静默映射；`blocks.mjs` 对未知环境已经回退 Raw，`text-environments.mjs` 又只处理自己的白名单，因此复杂环境无需新解析器。`source-sync.js` 已把 Raw 和不能安全规范化的源片段排除在富文本写回之外。
- **窄代码范围**：补 profile 的不支持状态、Raw 守卫和现有栏数/页面写操作的回归，并建立阶段一共用的 XeLaTeX 版面接入与占位验收；不为 babel/polyglossia、KOMA-Script、titling、appendix、abstract、makeidx、xcolor 或数学选项新增实现，不修改其他阶段文件。opaque 内容可在现有 Source 模式编辑，但Document 仅用占位标记和排版状态交代回退。
- **聚焦验证**：逐字往返所有特殊选项和五个复杂环境，断言未知宏不展开、语言选项顺序不变、非法拼写不纠正、Raw 子树不被富文本事务局部重写。真实 XeLaTeX 编译代表性成功和失败样本，对成功样本执行共用占位验收，并保存 warning/error，证明未定义环境和非法选项的预期来自权威引擎；编译失败不能伪造成渲染通过。D161、D178、D195 必须另断言没有借用合法回退冒充支持，E390/E451/E503/E520/E758 既要验证稳定 opaque/Source，也要用可编译样本验证权威占位。

### 8. 用聚焦 XeLaTeX 对照完成全 ID 回归，不做整篇 PDF 全对齐

- **目标**：把前七步合成可追踪验收矩阵，逐项执行第 1 步 83 个 D ID 和 8 个 E ID。支持项验收当前段落断行、逐行基线、段落总高及紧邻内容的页溢出稳定；结构项验收局部编辑与源码边界；opaque 项验收无损、明确诊断以及共用的 XeLaTeX 权威占位和失败路径。真实 XeLaTeX 始终是权威，但本块不验收完整 TeX 引擎、PDF 对象级全对齐、前端对跨页/复杂浮动/全局副作用的独立实现或复杂结构完整编辑。
- **真实源码差异**：现有 `tests/tex-reference` 主要面向有限的水平、单栏 article 测量，不能证明六类或复杂结构完整等价；本块也不需要把它扩成通用 PDF 比较框架。现有单元、浏览器和 source-sync 测试已能承载大多数回归，只缺第 1 步 ID 到聚焦样本/断言的追踪，以及 extbook、minimal 和 opaque 边界覆盖。
- **窄代码范围**：只扩展现有相关测试、少量 fixture 和 reference 脚本中的当前段落样本；实现完成后通过既有构建生成 bundle，不手改 `apps/web/editor.mjs`。不修改 LuaLaTeX profile、测试或参考，不改其他阶段方案，不新增依赖和 UI。
- **聚焦验证**：每个 D 变体至少验证 profile/源码及责任边界；代表组合再用真实 XeLaTeX 的类参数输出和目标段落文本 bbox 核对断行、基线、总高、页溢出，不能用浏览器自身结果作参考。六类均覆盖英文、中文、CJK–Latin 混排，含正常/粗斜体、缩进、段前后 skip、标点禁则/压缩及简单行内数学；E019/E078/E258 覆盖安全编辑和退化路径，E390/E451/E503/E520/E758 覆盖 Raw/Source。保存非法样本日志和实际失败状态，重跑相关既有测试确认无回归；不得以整篇截图相同、PDF 对象相同或 Raw 数量增加来代替上述聚焦验收。

## Agent 执行要求

- 每次只承担上述一个可独立验证的子任务，完成实现、针对性单元测试、浏览器当前段落检查及所需真实 XeLaTeX 对照并确认无 BUG、无回归后，才进入下一项；不得并行修改相互依赖的类 profile、序列化和段落布局后一次性猜测结果。
- 严格遵守每步的窄代码范围，不做无关重构、格式化、依赖升级、生成物手改或其他文档块工作；不新增 UI，不改变 LuaLaTeX 行为。发现属于后续块的问题时只记录最小依赖，不借机扩大本块实现。
- 必须完整完成本块，不能缩水为只加类名判断、只更新 fixture、只跑旧测试、只比较截图或只抽测几个 ID；但也不能以“完整”为由恢复完整引擎、PDF 对象级全对齐、复杂结构完整编辑等已明确删除的工作。第 1 步每个分配 ID 和选项变体都必须有可追踪证据，这些指定项须通过共用的 opaque/Source 和 XeLaTeX 排版验收。
- 所有适用的源码保留、文本/数学局部编辑、英文/中文/CJK–Latin 混排，以及当前段落断行、基线、总高和页溢出稳定检查都是验收条件。先运行相关既有测试再新增回归；修改共享逻辑后重跑 article、report、book、minimal、extarticle、extbook 的本块矩阵，真实 XeLaTeX 编译失败必须保存并分析日志。
- 每完成一个工作块后重新阅读 `docs/xelatex-documentclass-audit/workflow.md`，核对其 XeLaTeX 边界、证据和验收要求，再继续下一块；本文件是修复计划，本次任务不修改实现、测试、配置或其他文档。
