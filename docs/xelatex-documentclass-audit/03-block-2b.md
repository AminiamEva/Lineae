# 阶段 2 / 块 2B：KOMA-Script、memoir 与书版变体修复方案

## 逐步修复方案

本块覆盖工作分解中的 72 个文档类、33 个宏包和 3 个环境，共 108 项。实施以 TeX Live 2025 的 XeLaTeX 为基准，以 [KOMA-Script 英文手册](https://mirrors.ctan.org/macros/latex/contrib/koma-script/doc/scrguide-en.pdf)、[memoir 手册](https://mirrors.ctan.org/macros/latex/contrib/memoir/memman.pdf)及下文各类/包的官方 CTAN 资料为行为依据；不能用 article 的近似结果代替类自有行为。`ctexbook`、`ctexrep` 按 [ctex 手册](https://mirrors.ctan.org/language/chinese/ctex/ctex.pdf)参加共享章节和回归矩阵，不另造本块 ID。

所有步骤共用以下验收口径：

- 保留原始 `\documentclass`、`\usepackage`、类/包选项顺序、键值、空白和注释；已识别的文字、标题、公式继续走 article 已有编辑链，不新增 UI，不触碰 LuaLaTeX 路径。未支持的 TeX 结构保留 source-backed Raw，只有明确的源码补丁才能改变原文。
- 每个含文字样本至少含“第一章 引言”、`Introduction`、`中文 mixed with Latin and 公式 $E=mc^2$`。用真实 `xelatex`（需要目录、交叉引用时运行至稳定）生成 PDF；核对退出状态与日志、页尺寸/页数、文字与 bbox、标题/目录/页眉页脚、计数器及必要的 PDF 对象或像素。随后编辑中英混排标题、正文和公式，导出并再次编译，检查源码往返不丢类选项、宏包选项、注释和 Raw。
- 使用阶段 1A、1C、1E、1F 的解析、字体、计数器、目录链接和 Raw 容器能力；若依赖尚未落地，先完成该依赖，不在本块另写平行实现。每个修复都附源码解析单测、浏览器集成回归和最小 XeLaTeX fixture，不只验证 AST 或截图。

### 1. 先建立无损选项、包选项和真实定义归属

**目标与 ID。** 先覆盖所有 108 项的共同前置条件，尤其处理三个不能直接编译的说明性选项：**D058** `memoir[...]`、**D222** `memoir[...*pt...]`、**D233** `memoir[twocolumn...]`。它们来自 memman 的语法示例，分别表示任意选项、任意合法字号和 `twocolumn` 后的省略内容；原样保留并给出“文档片段不是完整可编译文档”的诊断，禁止把 `...` 删除、把 `...*pt...` 当字号或把 `twocolumn...` 当合法 `twocolumn`。另建三个可编译对照 fixture：`memoir[]`、`memoir[10pt]`、`memoir[twocolumn]`，只用于验证真实行为。

**现状差异。** `D:\code\Lineae\apps\web\latex\counter-profile.mjs:30-63` 仅 `split(',')`；`D:\code\Lineae\apps\web\latex\columns.mjs:1-14` 只认精确 `twocolumn`，写操作会重组选项；`D:\code\Lineae\apps\web\latex\packages.mjs:47-66` 只保存包名集合，丢失 `scrlayer-scrpage[automark]` 等选项；`D:\code\Lineae\apps\web\latex\source-structure.mjs:27-105` 没有环境定义归属。

**窄范围与动作。** 只在上述四个模块及其直接测试增加 brace-aware 的选项 token 视图，原 token 和源码 span 仍是权威数据；键值中的 `{chapter,listoffigures}` 不得被拆开。类选项、包选项和派生能力分开存放。解析 `\newenvironment`、`\newtcolorbox` 等定义时只建立名称、参数形态、定义文件和 source span 索引，不执行 TeX，也不把定义中的示例环境误认为 memoir 环境。任何未知/非法选项都原样往返并诊断，不自动修复。

**验证。** 为 `a4paper, landscape`、`enablepatch={chapter,listoffigure}`、重复 `enablepatch`、`paper=A8,paper=landscape` 和三个省略号样本断言 byte-identical 往返；用有效对照样本编译 XeLaTeX，无效说明样本只验证安全保留和明确诊断。

### 2. 统一共享类骨架，但保留类自有规则

**目标与逐项语义。** 建立可扩展的 class capability profile：章节层级、part、计数器、单双面、开口、matter/appendix、目录和页样式都由同一 profile 驱动。下表每项先获得“能否导入、编辑、导出”的正确骨架，再在后续步骤补齐自有行为。

| ID | 类与选项 | 本步处理语义 |
|---|---|---|
| **D013** | `scrartcl` | article 式 section 起始层级，但保留 KOMA part、标题、目录和页样式，不映射成标准 article。 |
| **D015** | `scrbook` | chapter 级书类，part/chapter、matter、appendix、双面及默认 openright 进入共享骨架。 |
| **D020** | `scrartcl[a4paper]` | article 式层级，A4 只作为纸张事实，不套用标准 article 页边距。 |
| **D024** | `scrartcl[a4paper,9pt]` | article 式层级并保留 KOMA 可接受的 9pt，不能回退成 10pt。 |
| **D034** | `scrartcl[twoside]` | article 式层级与双面页样式，不能因类名不以 book 结尾而变单面。 |
| **D037** | `memoir` | chapter 级、默认 letterpaper/10pt/onecolumn/openright/twoside，并使用 memoir 自有 book/part/chapter 结构。 |
| **D046** | `scrreprt` | chapter 级 report 变体；保留其默认开口和 KOMA 规则，不直接等同标准 report。 |
| **D226** | `memoir[article]` | 启用 memoir 的 `article` 模式：章仍存在，但章开篇、编号层级及 section 关联按 memoir 源码的 `ifartopt` 分支处理，不能简单改名为 article。 |
| **D236** | `mwrep` | 先解析真实 MW `mwrep.cls` 的 report/chapter 能力；本机未解析到类文件时保留类名和 Raw，给出缺失依赖诊断，不冒充 report。 |
| **D271** | `scrguide[english]` | 按真实 scrguide 继承 scrbook，英语只决定其 babel 主语言和手册包含文件；保留内部文档类的附加结构。 |
| **D272** | `scrguide[ngerman]` | 同 **D271**，主语言为 ngerman；不能仅把语言替换成 english 后编译。 |
| **D288** | `thesis[12pt,a4paper]` | 先定位该语料实际使用的 `thesis.cls`；在类来源未确定前只保留 12pt/A4 原文及 Raw，不猜成 book/report。 |
| **D289** | `tufte-book` | chapter 级书类，同时保留 tufte 的宽边距、边注和自有标题页/目录结构。 |
| **D290** | `tufte-handout` | article 式 handout，不得因有 `tufte-book` 支持而获得 chapter；边注布局与正文层级分别处理。 |

依据为 [KOMA-Script 手册](https://mirrors.ctan.org/macros/latex/contrib/koma-script/doc/scrguide-en.pdf)、[memoir 手册](https://mirrors.ctan.org/macros/latex/contrib/memoir/memman.pdf)、[MWCLS/CTAN](https://www.ctan.org/pkg/mwcls)、[Tufte-LaTeX/CTAN](https://www.ctan.org/pkg/tufte-latex)。真实定义还以 `C:\texlive\2025\texmf-dist\tex\latex\koma-script\scrbook.cls:117-149`、`C:\texlive\2025\texmf-dist\tex\latex\memoir\memoir.cls:668-700,2769-2797,3060-3149`、`D:\jeffg\下载\lineae-corpus-535-20261119\data\paper\ctan\ctan-koma-script\package\koma-script\doc\scrguide.cls:41-176` 为准。

**现状差异与窄范围。** `counter-profile.mjs:30-63` 和 `src\ui\style-presets.mjs:1-50` 只认 `book|report|ctexbook|ctexrep`；`src\editor\latex-codec.js:19-20,135-150` 会把其他类的章标题降级；`src\editor\typeset-pagination.js:406-439,794-800,973-1026` 又独立判断 book/report。只修改这些既有判断及 `latex\heading-numbering.mjs`、`latex\toc-model.mjs` 的 profile 输入，不在 UI 加类选择器。所有章级调用方读取同一 profile，未知类默认 Raw 而非 article。

**验证。** 对表中每类生成 part/章/节（无章类只生成 part/节）、前言/正文/后言和附录样本；编辑标题后检查导出层级不变。scrbook/scrreprt/memoir/tufte-book 与 ctexbook/ctexrep 对照章号、part、目录和分页，scrartcl/tufte-handout 与 article 对照可编辑性；所有文本样本执行中文、英文、混排 PDF 与源码往返。缺失的 mwrep/thesis 用依赖缺失分支验收，不伪造 PDF 成功。

### 3. 补齐 KOMA 基本纸张、字号、双面、栏数和语言选项

**逐项覆盖。** 下表所有选项均按 KOMA 手册的类选项和 typearea 章节处理；纸张方向只在类选项最后生效的顺序上求值，原始顺序不改。

| ID | 精确选项 | 行为与修复语义 |
|---|---|---|
| **D047** | `scrreprt[10pt,twoside,BCOR=12mm,DIV=calc]` | 10pt、双面；12mm 装订线与计算 DIV 交给 typearea 模型，章级骨架不被覆盖。 |
| **D060** | `scrbook[a4paper,oneside,DIV15,BCOR12mm]` | 旧式无等号 `DIV15`、`BCOR12mm` 由 typearea 的兼容解析识别，oneside 覆盖 scrbook 双面默认。 |
| **D116** | `scrartcl[11pt,a4paper,oneside]` | 11pt/A4/单面，版心由 KOMA 计算而非标准 article preset。 |
| **D123** | `scrartcl[twoside,DIV=15,BCOR=12mm]` | 双面、固定 DIV=15、12mm 装订线，页眉页脚左右位置随奇偶页变化。 |
| **D128** | `scrreprt[BCOR=8.25mm]` | 只增加 8.25mm 装订修正，其余 scrreprt 默认不变。 |
| **D224** | `memoir[10pt,letterpaper,oneside]` | memoir 10pt/letter 单面，覆盖默认 twoside，不进入 KOMA typearea。 |
| **D225** | `memoir[a4paper]` | memoir A4 stock，其余 memoir 默认保留。 |
| **D227** | `memoir[letterpaper]` | memoir letter stock，不能转换成 geometry 包选项写回。 |
| **D229** | `memoir[letterpaper,10pt,twoside,onecolumn,openright,final]` | 显式双面、单栏、章从 recto 开始、final 隐藏 draft 标记；逐项进入 memoir profile。 |
| **D230** | `memoir[oneside,12pt]` | memoir 单面 12pt，页眉和章开口不被 article 规则接管。 |
| **D248** | `scrartcl[11pt,a4paper,oneside,landscape]` | 11pt、A4 横向、单面；横向后重新计算 typearea。 |
| **D249** | `scrartcl[a4paper, landscape]` | A4 横向并保留逗号后的空格；与 **D254** 同语义、不同原文字节。 |
| **D250** | `scrartcl[a4paper, landscape, 12pt]` | A4 横向 12pt，字号改变后重新计算版心。 |
| **D251** | `scrartcl[a4paper,10pt]` | A4 10pt，使用 KOMA 原版心。 |
| **D252** | `scrartcl[a4paper,12pt]` | A4 12pt，验证字号相关的 DIV 选择。 |
| **D254** | `scrartcl[a4paper,landscape]` | A4 横向无多余空白形式；导出仍保持与 **D249** 不同的原始文本。 |
| **D255** | `scrartcl[a4paper,landscape,9pt]` | A4 横向 9pt，不能因 geometry 只认识 10/11/12pt 而回退。 |
| **D257** | `scrartcl[a5paper]` | A5 纸张，使用适合该纸张的 KOMA DIV 规则。 |
| **D258** | `scrartcl[a5paper,9pt]` | A5 9pt，页面尺寸和字体尺寸联合验收。 |

memoir 项依据 [memoir 手册的 class options/layout 章节](https://mirrors.ctan.org/macros/latex/contrib/memoir/memman.pdf)，KOMA 项依据 [scrguide-en.pdf 的 typearea 章节](https://mirrors.ctan.org/macros/latex/contrib/koma-script/doc/scrguide-en.pdf)；memoir 的默认值和选项直接见 `memoir.cls:570-700`。

**现状差异与窄范围。** `apps\web\latex\typeset-layout.mjs:179-250` 仅识别 10/11/12pt，双面只看显式选项或标准 book；`apps\web\latex\geometry.mjs:96-140` 不识别 KOMA 纸张别名、方向和 typearea；`columns.mjs` 只处理精确栏数。只在现有 geometry/layout/profile 增加规范化只读视图，不让序列化器重写类选项；memoir stock 与 KOMA paper 是不同字段。

**验证。** 每一行分别检查 PDF MediaBox、方向、正文 bbox、奇偶页边距、实际字号与栏数；至少用 scrartcl、scrbook、memoir 各做中文/英文/混排文字编辑和导出重编译，确认未插入 geometry，也未改变类选项。

### 4. 实现 typearea 的类选项和宏包选项，而非统一页边距近似

**逐项覆盖。** 固定 DIV、`calc`、`classic`、BCOR、页眉页脚行数和是否计入版心是不同维度；`pagesize` 控制输出介质尺寸，`areasetadvanced` 控制 `\areaset` 对 body/head/foot 的解释，均不能映射成一个 margin 数字。

| ID | 精确选项 | 行为与修复语义 |
|---|---|---|
| **D117** | `scrartcl[areasetadvanced]` | 开启 areaset advanced 分支；只有实际 `\areaset` 时才改变 head/foot 的定位解释，不能预先擅改版心。 |
| **D118** | `scrartcl[BCOR=12mm,DIV=calc,twoside]` | 计算 DIV、12mm 装订修正和双面联合求值。 |
| **D119** | `scrartcl[DIV=classic]` | 使用 classic 构造；纸张不支持时保留 XeLaTeX 的警告及回退结果，不静默换成固定 DIV。 |
| **D120** | `scrartcl[footlines=2.1]` | 以 2.1 行页脚高度参与 typearea 计算。 |
| **D121** | `scrartcl[pagesize=auto]` | auto 按当前输出驱动写入页面尺寸；XeLaTeX 下核对实际 MediaBox，不写 dvips special。 |
| **D122** | `scrartcl[paper=a4]` | KOMA A4 paper 键，区别于但等价于本步模型中的 `a4paper` 纸张事实。 |
| **D253** | `scrartcl[a4paper,headlines=2.1]` | A4 上以 2.1 行页眉参与版心计算。 |
| **D259** | `scrartcl[DIV=18,parskip=half]` | 固定 DIV=18 与半行段间距独立生效。 |
| **D260** | `scrartcl[DIV=8, pagesize=auto]` | DIV=8 与自动介质尺寸分别生效，保留空格。 |
| **D261** | `scrartcl[DIV=8, parskip=half, pagesize=auto]` | 同时验证 DIV、段间距和介质尺寸，不互相覆盖。 |
| **D263** | `scrartcl[headlines=2.1]` | 默认纸张上应用 2.1 行页眉。 |
| **D264** | `scrartcl[pagesize=auto, fontsize=12pt, DIV=9, parskip=half]` | 任意 12pt 字号、DIV=9、段间距和介质尺寸联合求值。 |
| **D265** | `scrartcl[paper=a5,pagesize]` | A5 paper 与无值 pagesize（默认 auto）联合生效。 |
| **D268** | `scrbook[DIV15,BCOR12mm]` | scrbook 上识别旧式 DIV/BCOR，章级开口和纸张默认不受破坏。 |
| **D270** | `scrbook[paper=6in:9in,10pt,twoside,pagesize=pdftex,openright,headings=twolinechapter,chapterprefix=true]` | 6in×9in 自定义纸、10pt、双面、pdftex 介质尺寸、recto 开口；双行章题与前缀在步骤 5 处理，组合 fixture 在本步也验证纸张。 |
| **D276** | `scrreprt[paper=a4, pagesize, DIV=20, english, headings=small,11pt, titlepage=false, numbers=noendperiod]` | A4、自动介质尺寸、DIV=20、英语、11pt；small headings、无标题页和编号末点规则在步骤 5 处理。 |
| **P140** | `typearea` | 在非 KOMA 类上独立计算版心；保留宏包而非假定类已加载。 |
| **P594** | `typearea[BCOR=8.25mm]` | 独立包应用 8.25mm BCOR。 |
| **P595** | `typearea[DIV=15]` | 独立包应用固定 DIV=15。 |
| **P596** | `typearea[DIV=15,BCOR=12mm]` | 固定 DIV 和 BCOR 联合应用。 |
| **P597** | `typearea[DIV=calc]` | 计算 DIV，不固定为 15。 |
| **P598** | `typearea[footlines=2.1]` | 独立包应用 2.1 行页脚。 |
| **P599** | `typearea[headinclude=false,footinclude=false, paper=landscape,paper=5cm:3cm]` | head/foot 不计入版心；按顺序先 landscape、后自定义 5cm×3cm，验证最终方向而不重排选项。 |
| **P600** | `typearea[headlines=2.1]` | 独立包应用 2.1 行页眉。 |
| **P601** | `typearea[paper=A4,pagesize]` | 大小写不敏感地识别 A4，介质尺寸默认 auto，原文不改大小写。 |
| **P1058** | `typearea[headinclude=false,footinclude=false, paper=A8,landscape]` | A8 后 landscape；head/foot 排除在版心外。 |
| **P1059** | `typearea[headinclude=false,footinclude=false, paper=A8,paper=landscape]` | 与 **P1058** 分开保留第二种合法方向写法，最终版面相同但源码 token 不变。 |

依据：[KOMA-Script typearea 官方文档](https://mirrors.ctan.org/macros/latex/contrib/koma-script/doc/scrguide-en.pdf)和 `C:\texlive\2025\texmf-dist\tex\latex\koma-script\typearea.sty:368-375,479-575,779-883,913-915,963-989,1348-1438,1668-1802`。

**窄范围。** 修改 `latex\geometry.mjs`、`latex\typeset-layout.mjs`、`latex\packages.mjs` 及分页布局的现有输入，增加 typearea 派生参数（纸张、DIV 模式、BCOR、head/foot lines/include、areasetadvanced、pagesize）而非第二套文档模型。几何编辑器写回时只改用户实际编辑的几何命令，不把派生 typearea 值物化成新类选项。`headheight=19.6pt` 不由本步吞掉。

**验证。** 每行用 XeLaTeX 输出 `\typeout` 的纸张、textwidth/height、oddsidemargin/evensidemargin、topmargin、headheight/foot 相关长度作机器 oracle，再对照 PDF bbox/MediaBox；有正文的行执行中英混排编辑往返。P599/P1058/P1059 必须检查最后的方向选项生效。

### 5. 对齐 KOMA 标题、段落、编号、标题页与可选标题三路语义

| ID | 精确选项 | 行为与修复语义 |
|---|---|---|
| **D074** | `scrbook[headings=optiontotocandhead]` | 章/节的可选参数同时用于 TOC 和页眉，必填参数用于正文标题；三者分别建模。 |
| **D182** | `artikel3[parskip=false, DIV=8, headings=normal, pagesize=auto]` | artikel3 本身不是 KOMA 类；先保留并诊断这些不被 artikel3 原生声明的选项，只有语料实际加载/转接 KOMA 时才按其真实定义求值，禁止把注释中的 `%{scrartcl}` 当类名。 |
| **D256** | `scrartcl[a4paper,parskip=half]` | A4 与 half 段间距；段落间增加垂直间距并取消通常首行缩进，不用空段落模拟。 |
| **D262** | `scrartcl[fontsize=12pt,parskip=half]` | KOMA 任意字号键与 half 段间距；12pt 不能序列化成标准 `12pt` 选项。 |
| **D266** | `scrartcl[parskip=false, DIV=8, headings=normal, pagesize=auto]` | 无段间距模式、DIV=8、正常大小标题和自动介质尺寸分别生效。 |
| **D267** | `scrartcl[parskip=half, pagesize=auto, version=last]` | half 段间距、介质尺寸及最新 KOMA 兼容行为；version 不变成宏包版本号。 |
| **D269** | `scrbook[headings=optiontohead]` | 可选参数只用于页眉，TOC 默认使用正文标题；不能复用 **D074** 的 TOC 文本。 |
| **D270** | 同步骤 4 全选项 | `headings=twolinechapter` 使章前缀与标题分行，`chapterprefix=true` 显示章名/编号前缀；与 openright、目录和页眉共同验收。 |
| **D275** | `scrreprt[a4paper,notitlepage,parskip=half]` | `notitlepage` 映射 titlepage=false，A4/half 段间距独立；不把标题页布尔值写到正文。 |
| **D276** | 同步骤 4 全选项 | `headings=small` 降低标题尺寸，`titlepage=false` 与 notitlepage 同向，`numbers=noendperiod` 去掉自动编号末点；english 由语言 profile 处理。 |
| **D124** | `scrbook[captions=topbeside]` | caption 放到浮动体顶部并启用旁置 caption 行为；正文标题模型不吞掉该选项，浮动体不支持部分 Raw 保留。 |
| **D125** | `scrbook[headheight=19.6pt]` | 固定页眉高度 19.6pt；与 typearea 行高推导分开，PDF 中核对页眉不重叠。 |
| **D273** | `scrlttr2[a4paper, 12pt, KOMAold]` | 旧式 `KOMAold` 兼容选项原样保留，按信件类实际警告/兼容分支处理；A4/12pt 不丢失。 |
| **D274** | `scrlttr2[a4paper, 12pt, KOMAold, sections]` | 在 **D273** 上增加 `sections` 旧式信件章节支持；不能映射成 scrartcl 章节。 |

依据：[KOMA-Script 的 headings、paragraph、title、numbering、captions 和 letter 章节](https://mirrors.ctan.org/macros/latex/contrib/koma-script/doc/scrguide-en.pdf)、[NTG classes/CTAN](https://www.ctan.org/pkg/ntgclass)，并对照 `scrartcl.cls:929,1081-1133` 与 `artikel3.cls:41-107`。D182 的真实文件首行以 `artikel3` 为准，行尾 `%{scrartcl}` 只是注释。

**现状差异与窄范围。** `latex\heading-numbering.mjs:6-108` 只有通用数字层级，`latex\toc-model.mjs:44-102` 只从 heading outline 和少量 `\addcontentsline` 构目录，`typeset-pagination.js:340-391` 从 DOM 猜页眉。扩展已有 heading source 模型以分别保存 body/TOC/mark 文本和 KOMA heading flags；parskip/titlepage/numbering/captions 作为 class profile 字段。不要在各渲染器分别推断可选参数。

**验证。** 对 **D074/D269** 使用不同的“正文标题/目录标题/页眉标题”，核对 PDF 三处文字；对 **D270/D276** 核对章前缀、换行和末点；对 **D124/D125** 核对浮动 caption 与页眉 bbox。每个有文字的选项组执行中文、英文、CJK–Latin 编辑和源码往返；D182 验证诊断与原文件 byte-identical。

### 6. 实现 tocbasic 的列表注册和 enablepatch，不把补丁当目录样式

| ID | 精确选项 | 行为与修复语义 |
|---|---|---|
| **P261** | `tocbasic` | 保留 tocbasic 的 TOC/list 注册、条目样式和 owner 机制；仅通用 outline 不足以宣称支持。 |
| **P585** | `tocbasic[enablepatch={chapter,listoffigure}]` | chapter patch 生效；单数 `listoffigure` 未注册为 patch，真实 XeLaTeX 发出 `unknown-patch` 警告并忽略它。保留原始单数，不静默改成复数，并与 **P586** 对照。 |
| **P586** | `tocbasic[enablepatch={chapter,listoffigures}]` | chapter 与 listoffigures 同时 patch，影响章间条目间距/列表起始，而非把章节加入目录。 |
| **P587** | `tocbasic[enablepatch=caption,tablecaptionabove]` | 这是 `enablepatch=caption` 与独立 `tablecaptionabove` 键，不是重复 enablepatch；当前 CTAN v3.46+ 中二者使普通 `\caption` 遵循表题在上。固定并记录宏包版本；本机 TeX Live 2025 的 v3.43 尚无该 caption 接口，须保留版本差异和真实日志，不伪造支持。 |
| **P588** | `tocbasic[enablepatch=chapter]` | 只 patch chapter，不隐式启用 listoffigures。 |
| **P589** | `tocbasic[enablepatch=chapter,enablepatch=listoffigures]` | 两次 enablepatch 累积生效，不得后值覆盖前值。 |
| **P590** | `tocbasic[enablepatch=listoffigures]` | 只 patch listoffigures，chapter 默认行为保留。 |

依据为 [KOMA-Script 官方手册的 tocbasic 章节](https://mirrors.ctan.org/macros/latex/contrib/koma-script/doc/scrguide-en.pdf)及真实实现 `C:\texlive\2025\texmf-dist\tex\latex\koma-script\tocbasic.sty:88-205`。手册虽在等价示例中写了单数 `listoffigure`，实现只声明 `listoffigures`，故 **P585** 必须验收警告和忽略结果，不能凭拼写直觉纠错；**P587** 的 caption patch 自 v3.46 才加入，不能以新版手册覆盖旧版实际行为。

**现状差异与窄范围。** `latex\toc-model.mjs:44-102` 没有列表注册和 patch 状态，`latex\packages.mjs` 丢选项。只扩展现有 TOC model 的列表条目、章节间距和 caption patch 元数据；未实现的 `\addtotoclist`、`\DeclareTOCStyleEntry` 等定义保持 Raw，其产生的手工条目不得凭空重建。

**验证。** 七个 fixture 各含两章、图目录和表，并记录 tocbasic 版本；比较 patch/no-patch 的 PDF 图目录间距、章首页及表 caption 位置，检查重复键无覆盖。**P585** 额外断言单数项的 unknown-patch 日志，**P587** 分别验收当前 CTAN 成功路径和 TeX Live 2025 的版本诊断。目录含中文、英文、混排标题，编辑后重跑 XeLaTeX 至稳定，核对页码、链接目标和源码选项完全不变。

### 7. 分离 scrlayer 图层、页样式、自动 marks 与边注列

| ID | 宏包/选项 | 行为与修复语义 |
|---|---|---|
| **P070** | `scrlayer-scrpage` | 用 KOMA layer page style 取代标准 headings 猜测；默认不自动改 marks，保留用户声明的页眉页脚命令。 |
| **P125** | `scrlayer-scrpage[automark]` | 自动按单双面和类层级设置章节 marks；scrartcl 用 section/subsection，书类用 chapter/section。 |
| **P571** | `scrlayer-scrpage[autooneside=false]` | 单面时关闭自动 oneside 特判，使 automatic/manual marks 行为按手册保留左右 marks；不能当成 automark=false。 |
| **P570** | `scrlayer` | 识别图层声明、page style 与层内容，未知声明 Raw 保留；不能仅复制最终页眉文字。 |
| **P250** | `scrlayer-notecolumn` | 保留 note column 的 layer、`\makenote` 和同步位置；正文可复用编辑，注记层不可安全编辑时 Raw，不当作普通 marginpar。 |

依据：[KOMA-Script scrlayer、scrlayer-scrpage、scrlayer-notecolumn 章节](https://mirrors.ctan.org/macros/latex/contrib/koma-script/doc/scrguide-en.pdf)。

**现状差异与窄范围。** `typeset-pagination.js:340-391` 只从少量 heading DOM 猜 marks，`typeset-layout.mjs:179-250` 只覆盖标准默认 page style，`packages.mjs` 丢 automark/autooneside。扩展已有分页页样式输入为 layer/page-style/mark 元数据，并让 **D013/D015/D034/D046/D047/D074/D125/D269/D270** 的类和标题选项参与同一计算；不新建页眉 UI，不将宏展平成静态文本。

**验证。** scrartcl 与 scrbook 各测无选项、automark、autooneside=false 的单双面奇偶页；中英文及混排章/节标题必须出现在正确页眉，章首页/plain 样式不错误继承。图层和注记列核对 PDF bbox/对象，编辑正文后导出重编译，宏包选项及 Raw 声明不变。

### 8. 处理 KOMA 辅助包的真实作用域

| ID | 宏包/选项 | 行为与修复语义 |
|---|---|---|
| **P569** | `scrextend[extendedfeature=title]` | 在非 KOMA 类启用扩展 title 功能，使 KOMA 标题命令可用；不把宿主类改成 scrartcl。 |
| **P996** | `scrextend` | 只提供默认可用的 KOMA 扩展命令，未显式启用的 title 特性不得自动开启。 |
| **P572** | `scrlfile` | 保留文件加载钩子及 class/package 替换、前后钩子语义；编辑器只处理实际主文档，未执行钩子产生的结构不伪造。 |
| **P997** | `scrhack` | 保留其对 listings、float、hyperref 等外部包与 KOMA 兼容补丁；不把补丁当成可见正文。 |
| **P998** | `scrtime` | 支持 `\thistime` 当前时间输出的只读预览/重编译；导出保留动态命令，不能固化成某次编译时间。 |

均依据 [KOMA-Script 相应官方章节](https://mirrors.ctan.org/macros/latex/contrib/koma-script/doc/scrguide-en.pdf)。

**窄范围。** 只改 `latex\packages.mjs` 的选项保留、 preamble/source Raw 识别和必要布局元数据；P569/P996 复用步骤 5 标题 source 模型，P572 不扩展为 TeX 执行器，P997 不复制第三方包实现，P998 不进入持久文本模型。

**验证。** 在标准 article 宿主分别验证 P569/P996 标题差异；scrlfile 用最小加载钩子检查源码安全回退，scrhack 检查 KOMA+listings 日志无回归，scrtime 比较两次 XeLaTeX 输出可变化而导出源码不变。正文和标题均做中文、英文、混排编辑往返。

### 9. 完成 memoir 自有选项、stock/trim、章节、matter、appendix 和目录页样式

| ID | 精确选项 | 行为与修复语义 |
|---|---|---|
| **D037** | `memoir` | 默认 memoir 书类骨架之外，还要支持 `\book`、part/chapter、chapter style、page style、目录及 front/main/back matter。 |
| **D058** | `memoir[...]` | 说明性占位原样保留；以无选项可编译对照验证默认 memoir 行为。 |
| **D071** | `memoir[openany]` | 章可在任意下一页开始，覆盖默认 openright；matter 的清页也按 memoir 分支。 |
| **D222** | `memoir[...*pt...]` | 字号占位原样保留；分别用 9pt/10pt/12pt 对照验证，不推断省略值。 |
| **D223** | `memoir[10pt,letterpaper,extrafontsizes]` | letter/10pt 并启用扩展字号集合，允许 memoir 的大号字体命令；不等于把正文改为扩展字号。 |
| **D224/D225/D227/D229/D230** | 步骤 3 的精确选项 | 本步把纸张、单双面、栏数、openright/final 与 memoir 章开口、stock layout 联动，而不是仅记录类选项。 |
| **D226** | `memoir[article]` | 按 `ifartopt` 的章开篇、matter、section 编号/计数器分支单独验收，不能套用普通 memoir，也不能套用 article。 |
| **D228** | `memoir[letterpaper,10pt,extrafontsizes]` | 与 **D223** 选项顺序不同但同语义；保留原顺序并验证扩展字号。 |
| **D231** | `memoir[showtrims]` | 显示裁切标记；stock 与 trimmed page 尺寸分离，MediaBox 不应被误当 trimmed text page。 |
| **D232** | `memoir[showtrims,a6paper,9pt,english]` | A6 stock、9pt、英语并显示裁切标记；验证 stock/trim 与语言共同生效。 |
| **D233** | `memoir[twocolumn...]` | 非法省略形式原样保留；以 `twocolumn` 对照验证 memoir 双栏和章/浮动体分页。 |

依据：[memoir 手册的 class options、stock/page layout、chapter/headings/TOC、front/back matter、appendix 章节](https://mirrors.ctan.org/macros/latex/contrib/memoir/memman.pdf)。真实源码 `memoir.cls:570-700` 给出默认与选项，`2799-2856` 给出带星/不带星 matter 及 float 计数器变化，`2961-3058` 给出 part，`3060-3243` 给出 chapter/TOC/mark，`4355-4448` 给出 appendix/appendices/subappendices，`11337-11341` 给出 vplace。

**现状差异与窄范围。** `counter-profile.mjs` 的通用 part/reset 不足，`heading-numbering.mjs` 不能表达 memoir appendix entry 类型和 chapter style，`toc-model.mjs` 没有 memoir 的 book/appendix 层级，`geometry.mjs` 没有 stock/trim，`typeset-pagination.js` 的 matter 正则和 book/report 判断不能表达 memoir 带星命令。扩展共享 profile 的 provider hooks：memoir 负责 chapter/part/book 样式、stock/trim、matter 页码和 secnumdepth、figure/table counter-within、appendix 状态与目录 entry 类型；标准共享层仍负责 AST、标签和源码 span。不得把 `\frontmatter` 等命令与同名环境混为一谈。

**验证。** 每个有效 ID 建最小 fixture；重点比较 openany/openright、article/默认、showtrims 开关、extrafontsizes 开关。front/main/back matter 分别测星号与非星号、roman/arabic 页码、secnumdepth、图表编号；appendix 测 `\appendix`、`appendices`、`subappendices`、目录和标签。目录多轮编译稳定；中文、英文、混排标题/正文/公式编辑后源码往返并再次生成 PDF。

### 10. 将 scrlttr2 作为信件类处理，不套用文章或书版

| ID | 精确选项 | 行为与修复语义 |
|---|---|---|
| **D061** | `scrlttr2` | 识别 letter、发件人/收件人变量、日期、主题、opening/closing、折叠标记和 LCO；正文文字复用编辑，信件事务字段保持 source-backed。 |
| **D126** | `scrlttr2[version=last]` | 使用最新信件兼容行为，保留版本键；不能将其当成 typearea 版本展示文本。 |
| **D127** | `scrlttr2[visualize]` | 显示信件字段可视化辅助，核对参考线/字段框但不把辅助线写成正文。 |
| **D273** | `scrlttr2[a4paper, 12pt, KOMAold]` | A4/12pt 与旧兼容模式联合；保留警告及原始拼写。 |
| **D274** | `scrlttr2[a4paper, 12pt, KOMAold, sections]` | 额外启用旧式 sections，标题仍可编辑但不转换成 scrartcl section 定义。 |

依据：[KOMA-Script scrlttr2 官方手册章节](https://mirrors.ctan.org/macros/latex/contrib/koma-script/doc/scrguide-en.pdf)。

**窄范围。** 在 class profile 增加 letter 能力，并在 `latex\blocks.mjs`、`latex\source-structure.mjs` 对 `letter` 及未支持变量/LCO 保留 Raw；`latex\text-environments.mjs` 只接管有安全文本边界的正文，不重建整封信件状态机。步骤 4 的 typearea 与步骤 7 的页样式可复用，但 chapter profile 必须关闭。

**验证。** 五个选项 fixture 均编译 XeLaTeX，核对地址、折页位置、主题、opening/closing、页脚与 visualize 辅助线；中文、英文、混排正文编辑往返后，变量和 LCO 原文不变。

### 11. 对其他书版/文章变体按真实类定义补齐差异

| ID | 类/选项 | 行为与修复语义 |
|---|---|---|
| **D182** | `artikel3[...]` | artikel3 是 NTG article 变体，具有自己的列表缩进、标题和页样式；未知 KOMA 选项按步骤 5 保留/诊断，不能借 KOMA 名义改类。 |
| **D236** | `mwrep` | 从 MWCLS 的真实 `mwrep.cls` 取得章节、标题和页样式；安装缺失时只安全保留并诊断。 |
| **D271/D272** | `scrguide[english/ngerman]` | 在 scrbook 继承之上保留手册专用语言、索引、交叉引用和 `\linclude` 结构；缺手册配套文件时报告完整依赖。 |
| **D288** | `thesis[12pt,a4paper]` | 先要求 fixture 随附实际 `thesis.cls` 或明确 CTAN 来源，再从其 `\LoadClass` 和重定义建立 profile；未决前 Raw。 |
| **D289** | `tufte-book` | 按真实类支持 chapter、对称/非对称边距、sidenote/marginnote、fullwidth 和标题/目录；宽边注区不是 typearea BCOR。 |
| **D290** | `tufte-handout` | article 层级、handout 标题和同样的边注布局；不得生成 chapter。 |

依据：[NTG classes](https://www.ctan.org/pkg/ntgclass)、[MWCLS](https://www.ctan.org/pkg/mwcls)、[KOMA-Script](https://www.ctan.org/pkg/koma-script)、[Tufte-LaTeX 及官方样例](https://www.ctan.org/pkg/tufte-latex)。D288 必须记录最终定位到的类 URL；`thesis` 是歧义类名，不能用 CTAN 上任意同名包替代语料依赖。

**窄范围。** 复用步骤 2 的 provider 接口，只在 provider 数据/窄解析分支和 Raw 边界增加类自有规则；tufte 的边注/fullwidth 若尚无安全编辑器则保留 Raw，不能临时映射为 blockquote。不得为让 PDF“看起来接近”而统一改成 article 页边距。

**验证。** 可获得的类从官方来源在隔离 fixture 中编译并记录版本/哈希；缺失类验证非破坏性诊断。每类测中英文与混排正文、标题、公式、目录及适用章节，编辑导出后原类名、选项和自有宏不变；tufte 额外核对边注与正文 bbox。

### 12. 保留并限定五个文档专用/版式宏包，不伪造通用支持

| ID | 宏包 | 真实作用与处理语义 |
|---|---|---|
| **P180** | `listpen` | floatrow 附属的列表 penalty 配置；识别 `\allowprelistbreaks`、`\allowpostlistbreaks`、`\allowitembreaks` 的可选级别及 `\RestoreSpaces`/`\RemoveSpaces`，`\newseparatedlabel`、`\newseparatedref`、`\makelabelseparator` 等未建模宏保持 Raw，不当成普通列表样式。依据 [floatrow/CTAN](https://www.ctan.org/pkg/floatrow) 与官方 `listpen.sty`。 |
| **P540** | `multivol` | 语料实际来自书籍项目本地 `multivol.sty`：Roman volume 计数器、`\makevolume`、front/main matter 重定义、跨卷页码保存、卷标题及 `\l@volume` 目录项必须按该文件求值；只在同一定义来源下识别，否则 Raw，不能用 CTAN 同名检索替代本地定义。 |
| **P733** | `bringhurst` | memman 只是指导读者把示例宏自行保存为 `bringhurst.sty`，本机与语料均未提供该文件；保留 `\usepackage{bringhurst}`，缺失时诊断并 Raw。不得与 memoir 内置的 bringhurst chapterstyle/headstyles 混同；fixture 随附真实 sty 时才按其定义求值。依据 [memoir/CTAN](https://www.ctan.org/pkg/memoir)。 |
| **P931** | `memlays` | memoir 手册 `doc-src` 的额外 layout 图宏，主要产生说明图，不是 memoir 通用页面引擎；保留 `\drawchapter`、`\chapterdiagram`、`\headerfooterdiagram`、`\drawheading` 等绘图宏 Raw。官方文件：[memlays.sty](https://mirrors.ctan.org/macros/latex/contrib/memoir/doc-src/memlays.sty)。 |
| **P932** | `memsty` | memoir 手册专用文档样式，加载多种包并定义手册 page style、TOC、示例环境和 layout 命令；只在完整手册依赖树中编译，不能全部摊平进正文 AST。官方文件：[memsty.sty](https://mirrors.ctan.org/macros/latex/contrib/memoir/doc-src/memsty.sty)。 |

本地证据为 `D:\jeffg\下载\lineae-corpus-535-20261119\data\books\github\open-source-property\cduan\multivol.sty:1-69`、`D:\jeffg\下载\lineae-corpus-535-20261119\data\paper\ctan\ctan-memoir\package\memoir\doc-src\memlays.sty`、`D:\jeffg\下载\lineae-corpus-535-20261119\data\paper\ctan\ctan-memoir\package\memoir\doc-src\memsty.sty`、`D:\jeffg\下载\lineae-corpus-535-20261119\data\paper\ctan\ctan-memoir\package\memoir\doc-src\memman.tex:32080-32105` 及 `C:\texlive\2025\texmf-dist\tex\latex\floatrow\listpen.sty:23-54`。

**窄范围。** 只增强 `packages.mjs`、`source-structure.mjs` 的包来源/定义归属和 Raw 边界；P180 可将已验证的 penalty 元数据提供给现有分页，P733 只有拿到真实本地 sty 才提供版式元数据，不另建通用包框架。P540/P931/P932 不支持内部绘图或文档维护命令时保留原文。

**验证。** 在各自原始语料依赖树中运行 XeLaTeX；P180 比较列表跨页及 label/ref，P540 比较真实卷册结构、跨卷页码和目录，P733 对缺失 sty 验证非破坏性诊断、对随附 sty 验证其真实版式，P931/P932 验证 memman 可编译且图宏不丢。可编辑正文做中文、英文、混排往返，包定义文件不修改。

### 13. 从真实定义实现三个环境，不能按名称猜容器

**E452 `articleside`。** 真实定义在 `D:\jeffg\下载\lineae-corpus-535-20261119\data\paper\ctan\ctan-tcolorbox\package\tcolorbox\tcolorbox.doc.magazine.tex:43-49`：`\newtcolorbox{articleside}[1][]{blanker,sidebyside,sidebyside gap=5mm,sidebyside align=top seam,parbox=false,righthand width=6cm,...,#1}`。按 [tcolorbox 官方手册的 magazine/sidebyside/box array 章节](https://mirrors.ctan.org/macros/latex/contrib/tcolorbox/tcolorbox.pdf) 处理可选键值、`\tcblower` 分界、右侧 6cm、续页 `goto/from` 链接和 box array；不得近似成两个 minipage。只修改 `latex\text-environments.mjs` 的 source-backed 参数/受保护子块边界及必要布局 provider，左右安全文本可复用 article 编辑，tcolorbox 键、finish 节点和 array 消费命令 Raw。四个实例含 `[after skip=6pt]`、`[before skip=5pt]` 均须往返。

**E705 `EnvFullwidth`。** 真实定义在 `D:\jeffg\下载\lineae-corpus-535-20261119\data\paper\ctan\ctan-exam\package\exam\exam.cls:5061-5070`：开始为 `\par\bigskip\vbox\bgroup`，清零 left/right skip，把 `\@totalleftmargin` 加入 `\linewidth` 后清零，结束 `\egroup\nobreak`。按 [exam 官方文档](https://mirrors.ctan.org/macros/latex/contrib/exam/examdoc.pdf) 和类源实现不可跨页 vbox、列表缩进重置与 bigskip/nobreak；它不是 fullwidth 包的可分页环境，也不是 memoir 环境。只在 exam 定义归属成立时建立有限文本容器，盒外参数和不能安全映射的列表保留 Raw，禁止普通跨页容器布局。

**E818 `vplace`。** memoir 真实定义在 `C:\texlive\2025\texmf-dist\tex\latex\memoir\memoir.cls:11337-11341`：可选参数默认 1，环境前 `\vspace*{\stretch{#1}}`、后 `\vspace*{\stretch{1}}`。按 [memoir 手册](https://mirrors.ctan.org/macros/latex/contrib/memoir/memman.pdf) 将比值解释为前后弹性垂直空间比例，不是居中、固定间距或 blockquote；在 memoir provider 中保存可选比值和前后 glue，正文复用现有编辑。样本 `D:\jeffg\下载\lineae-corpus-535-20261119\data\paper\ctan\ctan-memoir\package\memoir\doc-src\memman.tex:5160-5163` 与 `D:\jeffg\下载\lineae-corpus-535-20261119\data\paper\ctan\ctan-memoir\package\memoir\doc-src\memsty.sty` 中嵌套用例都需保留。

**共同验证。** 三个环境分别使用原始文档及最小可编译 fixture 生成 XeLaTeX PDF：E452 核对左右栏、gap、续页链接和可选 skip；E705 核对列表内全宽、不可跨页和 nobreak；E818 用 `[1]`、`[2]` 对照垂直 bbox 比例。各环境内放入中文、英文、CJK–Latin 混排和公式，编辑后导出重编译，检查定义、可选参数、分隔命令与 Raw 完全保留。

### 14. 全量 108 项矩阵与跨类回归终验

建立一张机器可检查的 fixture 清单，一行一个本块 ID，记录类/包/环境、精确选项、原始语料路径、官方依据、预期能力和 Raw 边界。清单不得合并掉 **D249/D254**、**D223/D228**、**P1058/P1059** 等等价但原文不同的项，也不得用有效对照替代 **D058/D222/D233** 的原文保留测试。总计断言 72 D + 33 P + 3 E = 108，且没有外来 ID。

按以下顺序执行：

1. 对 `apps\web\latex\counter-profile.mjs`、`geometry.mjs`、`typeset-layout.mjs`、`heading-numbering.mjs`、`toc-model.mjs`、`packages.mjs`、`text-environments.mjs`、`blocks.mjs` 和 `apps\web\src\editor\latex-codec.js`、`typeset-pagination.js`、`apps\web\src\ui\style-presets.mjs` 运行单测与浏览器集成测试；每个修复只触及上述对应窄路径及其测试。
2. 重跑 `D:\code\Lineae\tests\appendix.test.mjs`、`book-fixtures-browser.cjs`、`chinese-book-heading-browser.cjs`、`chinese-layout-profile.test.mjs`、`chinese-numbering.test.mjs`、`chinese-matrix-browser.cjs`、`style-presets.test.mjs`，确认 article/book/report、ctexbook/ctexrep 未退化。重点验证中文章名、part、matter、appendix、图表计数器、目录和页码不因新增 provider 改变。
3. 对全部可编译 ID 运行真实 XeLaTeX；目录、交叉引用和页眉稳定后再比较 PDF。文本覆盖中文、英文、CJK–Latin 混排，版面覆盖 A4/A5/A6/A8/letter/6in×9in/5cm×3cm、单双面、横纵向、单双栏、stock/trim、章开口和页样式。对缺失或歧义类、说明性占位和未支持内部宏，验收目标是原文与诊断，不允许伪造成功。
4. 每一类至少执行一次现有 article 编辑链的标题、正文、列表/公式编辑，再导出源码并重新编译；三个专用环境分别执行其安全文本编辑。逐字节比较未编辑区域，检查 CRLF/LF、注释、类/包选项和 Raw 不变。最后确认未新增 UI、未改 LuaLaTeX 路径。

完成标准不是“108 个样本都能显示”，而是每项均有与官方 XeLaTeX 行为一致的支持，或有可解释、无损、可诊断的安全边界；尤其不能将 scrbook/scrreprt/memoir 仅加进章级类名集合就宣称完成。

## Agent 执行要求

- 一次只完成一个无 bug、经过验证的子任务，再进入下一子任务。
- 不做本方案之外的额外修改。
- 必须完成整个大型工作流，不得缩水或只完成代表性样本。
- 每块结束后重新阅读 `D:\code\Lineae\docs\xelatex-documentclass-audit\workflow.md`，再继续下一块。
