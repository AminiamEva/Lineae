# 块 2F：页面几何、章节样式、页眉页脚与目录——逐步修复方案

## 逐步修复方案

### 1. 先建立无损的包选项与页面语义输入层

- **目标**：让本块所有包先共享同一份“原始 token + 语义值 + 提供者”输入，再分别进入 geometry、标题、页家具和目录模型；语义分析可以 trim 键值两侧空白，但序列化不得重排、去重、展开宏或删除空项。无选项声明与未加载包必须不同。
- **窄代码范围**：优先扩展 `apps/web/latex/packages.mjs` 的包选项读取接口，并只在其现有调用方 `apps/web/latex/geometry.mjs`、`apps/web/latex/page-furniture.mjs`、`apps/web/latex/toc-model.mjs` 接入；不建立第二套前言解析器，不改 `apps/web/editor.mjs`，不新增 UI，不触碰 LuaLaTeX。保留 `apps/web/latex/document.mjs` 的前言边界。
- **权威行为**：[LaTeX2e 类与包指南](https://mirrors.ctan.org/macros/latex/base/clsguide.pdf)规定包选项、全局选项和键值展开由 TeX 处理；本块每项行为均以对应 CTAN 手册及真实 XeLaTeX 编译为准。浏览器可解析已出现的声明，却不能把 TeX 宏求值伪装成正则替换。
- **当前差异**：`packages.mjs` 目前主要收集包名；`geometry.mjs` 只用正则寻找第一个 `\usepackage[...]{geometry}` 和最后一个 `\geometry{...}`，会漏掉多个声明、注释边界和宏值；`page-furniture.mjs` 写回时会补包甚至改类选项。必须先固定“读不改正文、写只改用户目标”的协议。
- **验证**：用含注释、重复键、多个 `\geometry`、空白、尾随逗号、宏值和 CRLF 的前言做往返；导入→导出→再导入后模型相等，除用户明确编辑的目标片段外源字节不变。真实 XeLaTeX 保存 warning/error，非法驱动或未定义宏不得被记作成功。

### 2. 把 geometry 解为 TeX 尺寸、正文盒和页家具盒，而非四个 CSS margin

- **目标**：实现有序键值求值，产出 `\paperwidth/\paperheight`、`\textwidth/\textheight`、left/right 或 inner/outer、top/bottom、`headheight/headsep/footskip`、`marginparwidth/marginparsep`、`footnotesep`、栏间距及 oneside/twoside 所需数据；尺寸统一以 TeX sp/pt 计算，显示层再换算，保留 `true` 单位与未求值宏的诊断。
- **窄代码范围**：集中修改 `apps/web/latex/geometry.mjs` 的尺寸解析、`pageMetrics` 数据结构和写回保护，再在 `apps/web/latex/typeset-layout.mjs`、`apps/web/src/editor/typeset-pagination.js` 消费同一正文盒；`apps/web/pages.css` 只接收已经算好的变量，不自行猜 TeX 边距。`apps/web/latex/columns.mjs` 继续负责 1A 的栏数状态，本步只联合验证。
- **权威行为**：[geometry 官方手册](https://mirrors.ctan.org/macros/latex/contrib/geometry/geometry.pdf)定义纸张、body、total body、margin、auto-completion、`include*`/`ignore*`、`hdivide/vdivide`、ratio 和驱动；geometry 会依声明顺序补全未指定尺寸。`truein/truemm` 不受 magnification 缩放，`pdftex` 是驱动选择而非 XeTeX 的别名。
- **当前差异**：现有 `PAGE_PAPERS` 只有 a4/a5/letter/legal；`normalizeMargin` 只接受简单正数及 mm/cm/in/pt，其他值回退 2.2cm；`writePageSetup` 会把复杂布局压成四边距；`pageMetrics` 没有页眉页脚、旁注、奇偶内外侧或正文盒。现有 `tests/geometry-and-environments.test.mjs` 只证明若干选项被文本保留，并不证明其几何语义正确。
- **验证**：对每页 `\typeout` 上述 TeX 寄存器，结合 `pdfinfo -box`、PyMuPDF 页对象和 `pdftotext -bbox-layout` 比较纸张、正文首末基线、奇偶页、单双栏和页眉页脚位置。局部编辑一侧边距时，不得重写其余复杂键；英文、中文及 `中文 mixed Latin` 长段落都检查换行与分页。

### 3. 逐项落地 geometry 的纸型、统一 margin、h/vmargin 与四边距组合

以下每一项都按第 2 步共享的 [geometry 官方手册](https://mirrors.ctan.org/macros/latex/contrib/geometry/geometry.pdf)求值；同义输入共享算法，但每项保留自己的精确选项文本和独立回归样本。

- **P025** `geometry`：`margin=1in` 将水平和垂直四边距均设为 1in，再依 include 状态求正文盒；不得换算成当前硬编码的 2.2cm。
- **P041** `geometry`（无选项）：只加载包并采用类与包的默认布局；后续 `\geometry` 才可覆盖，不能因“无选项”而写死 letter 或强制 1in。
- **P062** `geometry`：`margin=2.5cm` 四边统一为 2.5cm；**P230** `a3paper,landscape` 使用 A3 并交换纸张宽高，正文重排而不是 CSS 旋转页面。
- **P231** `a4paper, margin=1in`、**P232** `a4paper,margin=1.15in`、**P233** `margin=1.05in`：分别采用 A4+1in、A4+1.15in、类默认纸张+1.05in，空白差异不得改变源码。
- **P296** `a4paper,margin=28mm`、**P297** `margin=1.25in`：按各自单位精确计算；**P425** `a4paper, top=24mm,bottom=24mm,left=26mm,right=26mm` 分别指定垂直 24mm、水平 26mm。
- **P426** `a4paper,centering,left=2cm,right=2cm,top=2.3cm,bottom=2.3cm`：`centering` 只参与自动边距分配，显式四边距仍须按顺序和最终值处理。
- **P427** `a4paper,inner=3cm,outer=3cm,top=4cm,bottom=4cm,pdftex`：先验证 inner/outer 的奇偶映射，再让 `pdftex` 选择 geometry 的 pdfTeX 驱动分支；记录该分支在 XeLaTeX 下的实际 primitive、纸张输出与日志，并与显式 `xetex` 对照，既不预设必然报错，也不静默换成 `xetex` 后声称完全等价。
- **P428** `a4paper,left=34mm,right=34mm,top=29mm,bottom=29mm`、**P429** `a4paper,margin=1in`、**P430** `a4paper,margin=2.5cm`、**P431** `a4paper,margin=2.6cm`、**P432** `a4paper,margin=24mm`、**P433** `a4paper,margin=27mm`：逐值计算 A4 正文盒，不能用“接近的预设”归并。
- **P434** `left=1.3in,right=1.3in,top=1.2in, bottom=1.3in`：四边独立且保留 bottom 前空格；**P435** `left=1in, right=1in, top=1.2in, bottom=1in, includefoot, headheight=13.6pt` 还要把 footer 纳入 total body，并按 13.6pt 页眉高度重新自动分配。
- **P436** `letterpaper, margin=1in`：显式 letter；**P437** `letterpaper,top=0.93in,bottom=0.89in,left=1.15in,right=1.15in,headheight=13pt,headsep=17pt` 使用全部非对称值，页眉高度与间距不得被吸收进 top。
- **P438** `margin = 1in`：键两侧空白仅为语法空白，语义同 1in 但写回保留；**P439** `margin={1.25in,1.25in}` 按 `{水平,垂直}` 两元素解释，不是非法字符串，也不是单一四边字符串。
- **P440** `margin=0.8 in`、**P445** `margin=1.2 in`：数字和单位间空格合法，解析后分别精确为 0.8in/1.2in，原文不正规化。
- **P441** `margin=0.85in`、**P442** `margin=1.02in`、**P443** `margin=1.0in`、**P444** `margin=1.15in`、**P446** `margin=1.9cm`、**P448** `margin=20mm`、**P449** `margin=26mm`、**P450** `margin=27mm`、**P452** `margin=2cm`、**P453** `margin=4cm`：各自按给定单位统一四边，测试覆盖很小、常规和很大正文盒，禁止四舍五入成几个 CSS 档。
- **P447** `margin=1in,marginparwidth=0.8in, marginparsep=0.1in`：除 1in 外边注宽 0.8in、间距 0.1in，并验证旁注是否落在正文总宽计算中；**P451** `margin=28mm,headheight=14pt` 同步覆盖页眉高度。
- **P454** `paperheight=10in, paperwidth=7in, hmargin=1in, vmargin=1.25in,`：自定义 7×10in 纸，水平 1in、垂直 1.25in，尾随逗号原样保留；**P455** `paperheight=11in, paperwidth=8.5in, outer=1.25in, inner=1.25in, bottom=1.4in, top=1.4in` 用内外侧与上下值。
- **P456** `textwidth=125mm, textheight=185mm`：固定正文宽高并由纸张和默认分配求外边距；**P457** `top=25mm,bottom=25mm,left=25mm,right=25mm` 四边 25mm。
- **P458** `top=3.75cm, bottom=3cm, left=3.5cm, right=3.5cm` 与 **P459** `top=3cm, bottom=3cm, left=2cm, right=2cm`：分别保留非对称垂直/水平值；**P460** `top=90pt,bottom=90pt,left=90pt,right=90pt` 以 TeX pt 而非 CSS px 求值。
- **P461** `total={6.25truein,9truein},centering`：total body 固定为 6.25×9 true inches，未指定的边距居中分配；`truein` 不做普通 in 的 magnification 近似。
- **聚焦验收**：本步每个 ID 至少有尺寸断言和源码往返；组合样本比较 MediaBox/CropBox、正文 x/y 坐标、奇偶页及栏宽。真实 XeLaTeX 编译失败项保留日志；成功项还须中文、英文和混排正文跨页，证明不是只调背景框。

### 4. 逐项落地 geometry 的 include/ignore、自动分配、纸张表达式与诊断选项

仍逐项使用 [geometry 官方手册](https://mirrors.ctan.org/macros/latex/contrib/geometry/geometry.pdf)；顺序补全、空 h/vdivide 槽位和 include 状态必须进入共享求解器，不能在渲染器里另写特例。

- **P150** `ignoreall, hmargin=1in, vmargin={.75in,1in},`：忽略页眉、页脚和旁注对 body 的占用，水平 1in，垂直上 .75in、下 1in，尾随逗号保留；**P078** 的 fullpage 不与本项混用。
- **P807** `a4paper`：只指定 A4，其余按类与 geometry 默认自动补全；**P808** `a4paper, left=5mm, top=5mm` 只固定左/上，其余由自动分配求解，不能默认四边都 5mm。
- **P809** `a4paper,left=2.25cm,right=2.25cm,top=2.5cm,bottom=2.5cm,nohead`：`nohead` 将 `\headheight` 和 `\headsep` 置为 0pt，再求正文盒，并非仅视觉隐藏页眉；**P810** `a4paper,top=3cm,bottom=3cm,left=3cm,right=3cm,marginparwidth=80pt` 同时求旁注宽。
- **P811** `hdivide={3.0cm,\breite,}, vdivide={2.2cm,,2.2cm}`：hdivide 为左 3cm、正文宽宏 `\breite`、右侧自动，vdivide 为上 2.2cm、正文高自动、下 2.2cm；从真实 TeX 定义取得 `\breite=160mm`，无法安全求值时保留源码并诊断。2F 在受支持的标准类中对照这些 geometry 配置，语料原文的 `scrartcl` 整体排版归 2B。
- **P812** `headheight=15pt,top=1in, bottom=0.75in, outer=0.65in, inner=0.85in` 与 **P813** `headheight=15pt,top=1in, bottom=0.75in, outer=0.75in, inner=0.75in`：分别计算非对称与对称内外侧，并检查 twoside 奇偶页。
- **P814** `hmargin=0.5in,vmargin=10pt`、**P815** `hmargin=1.25cm, vmargin=1.0cm`：两组分别设置左右相等、上下相等；**P816** `ignorehead, top=1in,` 只忽略 header，不能扩大解释成 noheadfoot。
- **P817** `inner=0.75in,outer=0.75in,top=1.0in, bottom=1.0in, footnotesep=.4in`：四边之外还要把 `\skip\footins`（正文底部到脚注文字顶部的间距）设为 0.4in，并纳入 TeX 页面垂直模型。
- **P818** `landscape`：只改变方向，纸张系列继承类/包状态；**P819** `left=1.5in, right=1.5in` 仅指定水平两边，垂直布局自动补全。
- **P820** `left=25mm, right=20mm, top=28mm, bottom=25mm, headheight=15pt, headsep=8mm, footskip=12mm`：联合正文、header 与 footer 坐标，任何一项都不得并入通用 margin。
- **P821** `left=2cm,right=2.5cm,top=2.5cm,bottom=2cm`、**P822** `letterpaper,top=2cm,bottom=2cm,left=3cm,right=3cm,marginparwidth=1.75cm`：分别验证非对称 A4 继承纸型和显式 letter+旁注。
- **P823** `margin=0.1cm, paperwidth=497pt, paperheight=40mm`：极端窄高自定义纸仍按 0.1cm 边距计算；**P824** `margin=0.25in`、**P825** `margin=0.5in`、**P826** `margin=0in`、**P827** `margin=1.0cm`、**P828** `margin=10mm`、**P829** `margin=1cm`、**P832** `margin=2.0cm`：各自统一四边，0in 是合法零值，不得因 falsy 回退默认。
- **P830** `margin=1cm,noheadfoot`、**P834** `noheadfoot,margin=0pt`：`noheadfoot` 等价于 `nohead,nofoot`，将 `\headheight/\headsep/\footskip` 置为 0pt；0pt margin 仍合法，且选项顺序不得改变源文本；**P831** `margin=1in,left=1.25in,right=1.25in` 先统一 1in，再由后续左右键覆盖水平边距，上下仍 1in。
- **P833** `margin=30truemm`：30 true mm 不受 magnification；**P835** `paperheight=11in, paperwidth=8.5in, outer=1in, inner=1in, bottom=1in, top=1in` 自定义 letter 尺寸加四边/内外侧。
- **P836** `papersize={16.446in,9.500in},margin=0in`、**P837** `papersize={160mm,80mm},noheadfoot,margin=10mm`、**P838** `paperwidth=16.252in, paperheight=9.50in, margin=0in, centering`：papersize 两槽分别为宽和高，centering 只处理自动剩余空间；保留小数尾零的源文本。
- **P839** `paperwidth=4.75in,paperheight=7.25in, textwidth=4.5in,textheight=6.5in, headsep=0.1in, footskip=0.15in, marginratio=1:1`：正文固定后用 1:1 分配剩余水平/垂直空间，同时保留 header/footer 尺寸。
- **P840** `pdftex` 与 **P841** `pdftex, marginparwidth=50pt`：`pdftex` 是 geometry 支持的互斥驱动选择，不等同于 XeLaTeX 的自动检测；两项都须忠实选择该分支并保存真实日志、primitive 可用性和纸张结果，既不预设失败，也不静默替换为 `xetex`。P841 还须独立验证 50pt 旁注宽，不能用布局数值掩盖驱动分支差异。
- **P842** `rmargin=2.4cm`：按 geometry 的 right margin 别名处理，只固定右侧；**P843** `showframe, top=2.5cm, left=3.5cm, bottom=2.5cm, right=2.5cm, includehead` 除求值外绘制与 XeLaTeX 对应的诊断框，includehead 将 header 纳入 body。
- **P844** `textwidth=7.5in,textheight=9.5in`：固定正文尺寸；**P845** `top=2.5cm` 只固定顶部；**P846** `top=2.5cm, bottom=1cm, outer=3.0cm, inner=1.5cm, heightrounded, marginparwidth=1cm, marginparsep=0.5cm` 还要把正文高度调整为整数行高的 geometry 规则并计算旁注。
- **P847** `top=2cm, bottom=2cm, left=3cm, right=2cm`、**P848** `top=2cm, bottom=3cm, left=4cm, right=4cm`、**P849** `top=2cm, bottom=3cm,right=1cm, left=1cm, headsep=26pt`、**P850** `top=3cm, bottom=3cm, left=4cm, right=2cm`、**P851** `top=3in, bottom=3in, left=3in, right=3in`：逐组按显式值求正文，P849 额外使用 26pt header separation，P851 检查超大边距导致的实际版面/错误。
- **P852** `verbose`：复现 geometry 将实际版面参数写入日志的诊断语义，不把 verbose 当成视觉选项，也不新增设置 UI；**P853** `width=6.5in,height=8.8in` 按 body width/height 求值，并尊重 include 状态，而非无条件当纸张尺寸。
- **聚焦验收**：对 include/ignore 做页眉页脚存在与不存在的交叉矩阵，对 `heightrounded` 比较整数行数，对 `showframe/verbose` 比较 PDF 框线和日志；`pdftex`、宏和极端尺寸以真实编译结果为准。局部编辑只替换目标 value，尾随逗号、宏和未知键原样保留。

### 5. 以相同正文盒校准 fullpage、vmargin、a4 与 changepage

- **目标与逐项语义**：**P078** `fullpage`（无选项）按 [fullpage 官方说明](https://ctan.org/pkg/fullpage)设置其满页正文并执行默认 `\pagestyle{plain}`，即无运行头、页脚居中页码；**P229** `fullpage`：`headings` 改为执行 `\pagestyle{headings}`，不可沿用无选项的页码/运行头。二者先于 geometry 类包计算，冲突时保留真实包加载顺序。
- **P156** `vmargin`（无选项）按 [vmargin 官方说明](https://ctan.org/pkg/vmargin)在加载时就采用 A4 portrait，并执行默认 `\setmarginsrb{35mm}{20mm}{25mm}{15mm}{12pt}{11mm}{0pt}{11mm}`，同时提供 `\setpapersize/\setmargins` 等接口；它不是“只加载而不改版面”，也不能套成 geometry 默认 margin，后续实际命令按调用顺序覆盖，未实现命令保持 Raw 和诊断。
- **P347** `a4`（无选项）按 [a4 包官方说明](https://ctan.org/pkg/a4)校准旧式 A4 版面，不能用“包名像纸型”替换为 `a4paper`；**P392** `changepage`（无选项）按 [changepage 手册](https://mirrors.ctan.org/macros/latex/contrib/changepage/changepage.pdf)支持实际 `adjustwidth`、奇偶页检查与局部边距，作用域结束必须恢复全局 geometry。
- **窄代码范围**：这些包只接入第 2 步版面 profile 和现有环境作用域；`blocks.mjs` 对 changepage 环境保留边界，`page-furniture.mjs` 复用 fullpage 页样式，不复制 geometry 全量解析。
- **验证**：对每种包分别编译无 geometry、先/后加载 geometry 的样本；比较正文盒、奇偶页、页码和局部环境前后坐标。中英文及混排段落跨 changepage 边界编辑后，环境外源码和布局不变。

### 6. 对齐 titlesec/sectsty 的章节标题形状、间距和分页约束

- **P1044 本地样式验收**：独立验收标准 titlesec 接口。项目缺少语料引用的 LyryxMathStyle.sty 时，源码问题列表报错并提示创建或上传，预览使用默认样式。本阶段不执行该项目的本地宏。

- **目标**：把标题的编号、文本、shape、label sep、before/after code、前后垂直间距、run-in/display 和分页惩罚建成语义，不只用固定 CSS 字体大小。**P110** `titlesec`（无选项）按 [titlesec/titletoc/titleps 官方手册](https://mirrors.ctan.org/macros/latex/contrib/titlesec/titlesec.pdf)启用 `\titleformat`、`\titlespacing` 等默认接口；**P251** `sectsty`（无选项）按 [sectsty 官方说明](https://ctan.org/pkg/sectsty)处理 `\sectionfont` 等字体声明，不能因无选项就认为无效果。
- **P259** `titlesec`：`sf,bf,compact,topmarks,calcwidth,pagestyles` 逐项表示无衬线、粗体、紧凑标题间距、top marks、按标题宽度计算和启用 pagestyles；它们与正文显式 `\titleformat` 组合，不能只选最后一个布尔值。**P258** `titleps`（无选项）按同一官方手册接入其 pagestyle/mark 接口，并与 fancyhdr 的实际加载顺序判定赢家。
- **P1044** `titlesec`：`explicit,sc,nobottomtitles` 分别要求标题正文由显式 `#1` 放置、默认小型大写、避免标题孤置页底；**P1045** `it` 为斜体标题默认，**P1046** `medium` 使用中等标题尺寸系列，**P1047** `raggedright` 使用右不齐标题。每项均据同一 [titlesec 手册](https://mirrors.ctan.org/macros/latex/contrib/titlesec/titlesec.pdf)，并允许局部 `\titleformat` 覆盖包默认。
- **窄代码范围**：新增语义只放在现有 heading 导入/profile 与分页接口，触及 `apps/web/latex/headings.mjs`、`apps/web/latex/blocks.mjs`、`apps/web/src/editor/latex-codec.js`、`apps/web/src/editor/typeset-pagination.js` 和必要的 `apps/web/pages.css` 变量；复用 article 的标题、文字、数学节点，不创建 titlesec 专用编辑器。`apps/web/src/ui/native-tex-preview.mjs` 当前把 titlesec 前言排除出“标准 article sections”路径，只有完整语义就绪后才能缩小这项保护。
- **验证**：display/run-in、星号、短标题、显式参数、中文粗体/斜体实际字形和标题后首段逐项测试；真实 PDF 比较编号与标题 bbox、字体、前后间距、分页及标题所在页。局部编辑标题文字不得丢 `\titleformat` 或把显式 `#1` 重复插入。

### 7. 用页作用域、marks 和奇偶槽位重建 fancy 页眉页脚与页码

- **目标**：**P050** `fancyhdr`（无选项）依 [fancyhdr 官方手册](https://mirrors.ctan.org/macros/latex/contrib/fancyhdr/fancyhdr.pdf)实现 fancy/plain、`\fancypagestyle`、`\fancyhead/\fancyfoot/\fancyhf`、旧式 `\lhead` 等、E/ O 与 L/C/R 槽、header/footer rule、`\leftmark/\rightmark`、`\thepage` 和 `\thispagestyle` 的单页局部性。运行头来自 TeX 页构建时的 marks，不是“DOM 中本页最后一个标题”。
- **P291** `fancyheadings`（无选项）依 [fancyheadings 官方条目](https://ctan.org/pkg/fancyheadings)识别旧接口及其兼容关系；若真实 XeLaTeX 仅由 fancyhdr 兼容提供，记录该提供者和弃用警告，不另造冲突实现。**P162** `lastpage`（无选项）依 [lastpage 手册](https://mirrors.ctan.org/macros/latex/contrib/lastpage/lastpage.pdf)通过多轮 `LastPage` label 提供末页引用，页总数不能靠当前 DOM 页数一次猜定。
- **P778** `emptypage`（无选项）依 [emptypage 官方说明](https://ctan.org/pkg/emptypage)让 `\cleardoublepage` 等产生的完全空白页使用 empty，不能误清空普通章节首页 plain；**P258** titleps 与 **P229** fullpage headings 的交互沿用本步统一页样式优先级。
- **窄代码范围**：以 `apps/web/latex/page-furniture.mjs` 和 `apps/web/src/editor/typeset-pagination.js` 为主，复用 1E 的引用/多轮 aux 记录和 1A 的章节页/单双面状态；`pageText` 不能再以删除未知命令作为正式文字模型，复杂 inline 保留 token。`writePageFurniture` 不应为只读导入自动添加 `twoside`；只有用户已执行对应编辑时才可改目标声明。
- **验证**：建立奇偶页、章节首页、命名 pagestyle、局部 thispagestyle、空白页、页码 Roman/Arabic 和 Page X of Y 矩阵；每页比较真实 PDF 页对象中的文本、坐标、页码与运行头。英文、中文、`第 2 章 Methods 方法` 的章节/节标题必须进入正确 mark，换页处比较 top/first/bottom mark 语义；局部编辑一个槽位不得改类选项或其他槽位。

### 8. 先完成 TOC/LOF/LOT 数据、多轮辅助文件与页码收敛，再谈引导点样式

- **目标**：标准 `\tableofcontents`、`\listoffigures`、`\listoftables` 使用前端条目模型，包含 `tocdepth/lofdepth/lotdepth`、短标题、星号、`\numberline`、`\addcontentsline`、`\addtocontents`、matter/appendix 和浮动标题来源；目录页码与 1E 的锚点/PageLabels/Annots 复用同一记录。验收以真实 XeLaTeX 生成的 `.toc/.lof/.lot` 为基准，预览运行时不要求执行 XeLaTeX 或读取外部辅助文件。
- **权威行为**：[LaTeX2e 源码](https://mirrors.ctan.org/macros/latex/base/source2e.pdf)及[标准类文档](https://mirrors.ctan.org/macros/latex/base/classes.pdf)定义 `\@starttoc`、`\addcontentsline`、目录深度和 l@ 条目；辅助文件在后续轮次读入，修改分页后必须重跑到稳定。
- **当前差异与窄范围**：`apps/web/latex/toc-model.mjs` 只自动生成 heading TOC，显式条目只收 toc，`addtocontents` 仅诊断；`apps/web/latex/counter-profile.mjs` 没有 lofdepth/lotdepth；`apps/web/latex/blocks.mjs` 只识别 tableofcontents，`apps/web/src/editor/latex-codec.js` 没有 LOF/LOT 节点；`apps/web/src/editor/references.js` 仅构建 TOC。应在这些现有入口补统一 list 模型，不新增 UI，不在本块重做 hyperref。
- **验证**：中文、英文和混排标题含数学、短标题、手工条目、图/表 caption、动态深度及附录，至少三轮 XeLaTeX 编译；记录 `.aux/.toc/.lof/.lot` 稳定哈希，将收敛后的条目顺序、文本、编号、页码和链接目标逐项与前端模型及 PDF 页对象对照。导入→导出→再导入保持手工控制命令，不能由当前渲染结果反向生成一堆静态条目。

### 9. 逐项实现 titletoc、tocloft、tocdata 的条目格式、引导点和分页

- **P184** `titletoc`（无选项）依 [titlesec/titletoc 官方手册](https://mirrors.ctan.org/macros/latex/contrib/titlesec/titlesec.pdf)处理 `\dottedcontents`、`\titlecontents` 及其星号变体：层级、左右缩进、above/below code、编号宽度、标题格式、leader、页码格式和 pagebreak 惩罚都属于条目语义。
- **P262** `tocloft`（无选项）依 [tocloft 官方手册](https://mirrors.ctan.org/macros/latex/contrib/tocloft/tocloft.pdf)处理 `\cft...` 的 TOC/LOF/LOT 标题、缩进、编号宽、leader、dot sep、页码宽/右缩进和条目分页；无选项表示接口可用，实际重定义才改变默认样式。
- **P591** `tocdata`（无选项）依 [tocdata 官方说明](https://ctan.org/pkg/tocdata)把作者等补充数据与目录条目关联，不得把这些文字混入标题或页码；**P360** appendix 的 `titletoc` 组合在第 10 步改变附录目录标签后，也必须经过这里的条目格式管线。
- **窄代码范围**：扩展 `toc-model.mjs` 的层级格式记录和 `references.js` 的条目排版，CSS grid/canvas 只作为实现手段；页码右栏和 leader 要根据实际字体字形测量，长条目允许真实换行，不得用固定背景点覆盖文字。`tests/pr56-toc.test.mjs` 的条目间分页基线必须保留。
- **验证**：对每级、LOF/LOT、无页码、无引导点、不同 dot sep、长中文/英文/混排标题和条目跨页做真实 PDF bbox 对照；目录自身页数变化后重跑到页码稳定。检查点不穿过字形、页码不重叠、条目间距与 PDF 坐标一致，不能只截图看“像 LaTeX”。

### 10. 处理 appendix、endnotes 对页面、标题和目录的副作用

- **目标**：**P188** `appendix`（无选项）依 [appendix 官方手册](https://mirrors.ctan.org/macros/latex/contrib/appendix/appendix.pdf)提供 appendices 环境及相关命令，包本身不自动启用所有可选页面/目录动作；继续复用 1A 的附录计数器，不把环境展开成永久 `\appendix`。
- **P274** `appendix`：`toc,page` 分别在附录条目前向目录加入 `\appendixtocname` 标题，并在 appendices 起点调用 `\appendixpage` 排入 `\appendixpagename`；chapter 类按 part 式独立页处理，无 chapter 类则按该类的 part 式正文标题处理，不能一律强制独立分页。**P360** `titletoc` 在每个目录附录条目前加 `\appendixname`；**P644** `title` 在每个正文附录标题前加 `\appendixname`。四项都按手册区分正文标题、目录标题、附录起始页与运行头，不能共用一个“显示 Appendix”布尔值。
- **P194** `endnotes`（无选项）依 [endnotes 官方说明](https://ctan.org/pkg/endnotes)将 note 内容延迟到 notes section，处理其标题、页码和目录条目；正文引用编号及注释文字仍由真实多轮数据决定。
- **窄代码范围**：限于 appendix/endnotes 的现有结构节点、heading-numbering、toc-model 和分页；不重做 1E 的 note 链接，不新增附录设置 UI。无法安全维护环境作用域时保持 Raw，但语义分析仍要阻止伪造目录条目。
- **验证**：分别编译每个选项及组合，比较附录首页、目录条目、标题文字、页样式与 notes 页；中文、英文、混排附录标题和 endnote 均做局部编辑与往返，检查辅助文件收敛及相邻正文不变。

### 11. 处理绝对定位、页面背景和页面颜色，不与正文盒混为一谈

- **P335** `textpos`：`absolute,overlay` 依 [textpos 官方手册](https://mirrors.ctan.org/macros/latex/contrib/textpos/textpos.pdf)以纸张原点绝对放置 textblock，overlay 不推动正文分页；模块单位、参考点和盒子参数都来自命令参数，不能按普通流式 section 排版。
- **P665** `background`：`pages=some` 依 [background 官方说明](https://ctan.org/pkg/background)只让显式标记的页面输出背景，未标记页不输出；**P959** `pagecolor`（无选项）依 [pagecolor 官方说明](https://ctan.org/pkg/pagecolor)接入实际 `\pagecolor` 状态与 PDF 页背景，不是把编辑器整个工作区染色。
- **窄代码范围**：`blocks.mjs`/Raw 环境边界、分页页对象和页面绘制层；textpos 坐标基于第 2 步纸张而非正文 margin，background/pagecolor 只改对应页对象，不新增颜色或定位 UI。未知背景命令完整保留。
- **验证**：奇偶页、横向、自定义 papersize、双栏及多页样本比较真实 PDF 的背景对象、文字坐标和页序；标记页前后页不串色。textblock 内中英文、混排文字局部编辑后只改目标盒子，导出再导入参数与 overlay 不变。

### 12. 让日期时间包只在实际标题、页眉或正文展开处产生文字

- **P237** `isodate`：`ngerman, num` 依 [isodate 官方说明](https://ctan.org/pkg/isodate)选择德语和数字日期格式，不能固定为浏览器 locale；**P410** `eukdate`（无选项）依 [eukdate 官方说明](https://ctan.org/pkg/eukdate)保留其英式日期及星期格式命令，只有宏被调用才产生文本。
- **P286** `datetime2`（无选项）依 [datetime2 官方手册](https://mirrors.ctan.org/macros/latex/contrib/datetime2/datetime2.pdf)采用默认区域和日期时间命令；**P761** `calc` 加载日期时间计算模块，不自行改变所有日期显示；**P762** `datesep=/,showzoneminutes=false` 设置日期分隔符并隐藏时区分钟，**P763** `datesep=/,showzoneminutes=false,useregional` 还启用区域模块，**P764** `en-GB,showdow` 选择 en-GB 并显示星期，**P765** `style=iso` 选择 ISO 默认样式。每项分别验证选项优先级和区域实际加载情况。
- **P1042** `time`（无选项）依 [time 官方条目](https://ctan.org/pkg/time)识别旧式时间命令与格式；与 datetime2 同文档时按真实宏冲突/覆盖日志处理，不擅自统一成 JavaScript 时间。
- **窄代码范围**：仅把解析结果接入现有受控 inline 文本/页家具 token，保留原宏及编译时钟语义；不新增日期 UI。对无法静态确定的当前时间，预览可标注动态值，但导出必须保留命令，不能固化成一次采样的字符串。
- **验证**：固定 XeLaTeX 可用日期或比较同一编译轮次输出，标题、fancy header、正文三处分别检查中文、英文、德语、en-GB、ISO 和混排；确认 PDF 字形、时区分隔符和星期文字，往返不换宏。

### 13. 区分 titlepages 示例、titling 扩展和标准标题页

- **P1043** `titlepages`（无选项）依 [titlepages 官方条目](https://ctan.org/pkg/titlepages)先核查语料中的真实提供者与用法：该项目主要提供标题页示例/样式，不应因包名自动发明一个通用 `\maketitle` 布局；未识别的具体示例命令保留 Raw。
- **P1048** `titling`（无选项）依 [titling 官方手册](https://mirrors.ctan.org/macros/latex/contrib/titling/titling.pdf)处理 `\thetitle/\theauthor/\thedate`、maketitle hooks 和 titlingpage，标准 titlepage、类 titlepage 选项与 titlingpage 不互相改名。
- **窄代码范围**：复用 1A 的 titlepage 导入/分页与 `apps/web/latex/document-metadata.mjs`，仅增加包提供者识别和必要 token 保留；不新增标题页编辑 UI，也不把 article 的文字/公式编辑能力复制成另一套节点。
- **验证**：三种标题页各自编译英文、中文、混排标题和作者，比较页码、页样式、分页、标题坐标和后续正文起始页；编辑元数据后 hooks 与宏不丢失，Raw 示例源不规范化。

### 14. 按真实定义处理 14 个自定义环境，禁止按名字猜章节

统一窄范围为 `apps/web/latex/blocks.mjs` 的环境分派、现有文本/列表/数学节点、`latex-codec.js` 的 Raw 往返及目录/页码接口。先定位提供者，再决定安全内部编辑；无法证明语义或参数边界时完整 Raw，不把环境名变成 section。真实语料根为 `D:/jeffg/下载/lineae-corpus-535-20261119/data`。

- **E015** `para`：在 FCLA `latex/chapintros/*.tex`、`latex/sections/*.tex` 中是承载整段文字和数学的容器；项目 `book` 前言及 `latex/styles/*.sty` 未找到对应 `\newenvironment{para}`，所以必须对完整构建链做实编译并保留“提供者未解析”诊断，不能根据拼写当 paragraph 或 theorem。普通段落内部文字/数学只有在容器边界和结束宏可安全保持时才开放，否则 Raw；官方环境调用规则以 [LaTeX2e 源码](https://mirrors.ctan.org/macros/latex/base/source2e.pdf)为准。
- **E103** `subsect`：真实定义在 `books/github/beezer-fcla/latex/styles/fcla-developer.sty:430-461`，`\newcommand{\subsect}[2]` 调用 `\FCLAsubsectionlevel`，后者构造星号 subsection、锚点、markright、TOC、label 和横线；`sections/DM.tex:21-340` 等把该双参数命令配合 `\begin{subsect}{EM}{Elementary Matrices}` 使用。必须按这个真实包装处理标题/目录/引用，不可导入成无参数 subsection，也不能丢掉结束边界；LaTeX 环境调用依据同一 [source2e](https://mirrors.ctan.org/macros/latex/base/source2e.pdf)。
- **E136** `subsec`：`paper/arxiv/arxiv-2611.24675/source/DualGTSums.tex:48-49` 的真实 `\newenvironment{subsec}[1]` 使用 `\vspace{\topsep}`、`\refstepcounter{equation}`、`\theequation.` 和斜体标题，结束再加间距。它是 equation 计数器环境，不是 subsection；编辑标题和正文时保留计数器/引用，行为以 [LaTeX2e 源码](https://mirrors.ctan.org/macros/latex/base/source2e.pdf)和真实 XeLaTeX 为准。
- **E142** `parag`：`paper/arxiv/arxiv-2611.20395/source/Indexed_local_Cartier_transform_modulo_p_n.tex:127-130` 使用 `\newtheorem{parag}[subsubsection]{}`，与 subsubsection 共享计数器，实际 `\begin{parag}\label{intro1}` 是 theorem-like 结构。按 [amsthm 官方手册](https://mirrors.ctan.org/macros/latex/required/amscls/doc/amsthdoc.pdf)及实际 theorem 提供者处理，不生成章节标题或重复编号。
- **E361** `subsections`、**E483** `sections`、**E677** `chapters`：三者真实定义都在 `books/gitlab/hefferon-toc/src/outline.tex:18-48`，分别包装 enumitem 的 enumerate，标签为层级数字、`Section \arabic*`、`\ctext*` 英文数字，并有间距和蓝色设置。依据 [enumitem 手册](https://mirrors.ctan.org/macros/latex/contrib/enumitem/enumitem.pdf)复用列表编辑，不创建 chapter/section/subsection、marks 或 TOC 条目。
- **E408** `showtitle`：`paper/ctan/ctan-memoir/package/memoir/doc-src/memsty.sty:935-938` 包装 `boxminipage`、`vplace`、`minipage`，是 memoir 文档展示标题的局部盒子，不是标准 title 环境。依 [memoir 手册](https://mirrors.ctan.org/macros/latex/contrib/memoir/memman.pdf)保留盒子和垂直定位，内部文本可编辑但不得触发 `\maketitle`。
- **E543** `textblock`：`paper/latex-examples/latex-examples-documents--tutorenschulung-abschlussreflexion/titlepage.tex:24-27,56-68` 实际参数形如 `{10}[0,0](4,2.5)`，提供者是 P335 的 textpos。依 [textpos 手册](https://mirrors.ctan.org/macros/latex/contrib/textpos/textpos.pdf)绝对定位，保留所有参数、单位与 overlay；不能变成普通缩进段落。
- **E722** `heading`：`books/gitlab/hefferon-linear-algebra/src/syllabus/syllabus.sty:7` 明确定义为 `\begin{center}` 加结束后的 `\medskip`，依 [LaTeX2e 源码](https://mirrors.ctan.org/macros/latex/base/source2e.pdf)复用 center 文本编辑，不生成 heading、编号、mark 或目录。
- **E727** `KeepFromToc`：`paper/ctan/ctan-memoir/package/memoir/memoir.dtx:19829-19851` 将 `\KeepFromToc` 定义为局部开关，使环境内非星号 `\listof...` 像星号形式一样不把自己的标题加入 TOC；`doc-src/memman.tex:13858-13879` 给出相同说明。依 [memoir 手册](https://mirrors.ctan.org/macros/latex/contrib/memoir/memman.pdf)实现局部目录副作用，不是通用“隐藏环境内所有章节”的开关。
- **E751** `mysection`：`paper/ctan/ctan-memoir/package/memoir/doc-src/memman.tex:15273-15293` 的示例定义开头执行 `\section{#1}`，向 TOC 写入 multicols 开始/结束；原文结束命令含 `\end{multocols}` 拼写。该出现位于 `lcode` 示例，不得当当前文档的真实章节执行，也不得静默修正拼写；依 [memoir 手册](https://mirrors.ctan.org/macros/latex/contrib/memoir/memman.pdf)识别示例上下文并 Raw 保留。
- **E761** `overlay`：`paper/ctan/ctan-seminar/package/seminar/doc/seminar-doc.tex:1163-1178` 中 `\begin{overlay}{<n>}` 位于说明/示例上下文，描述 semcolor 的第 n 层；不能据此给普通 XeLaTeX 文档发明全局 overlay 环境。依 [seminar 官方说明](https://ctan.org/pkg/seminar)确认提供者、示例 verbatim 边界和实际命令后保留 Raw，不与 textpos 的 overlay 选项合并。
- **E770** `prepareformargin`：`paper/ctan/ctan-koma-script/package/koma-script/doc/typearea-de.tex:155-184` 环境体含负 `\vskip` 和 `align*`，用于 KOMA-Script 文档图注旁的公式排版；它不是 typearea 的通用页面边距命令。依 [KOMA-Script 官方手册](https://mirrors.ctan.org/macros/latex/contrib/koma-script/doc/scrguide-en.pdf)及实际文档样式提供者保留局部垂直修正，无法解析定义时 Raw，不能改全局 geometry。
- **聚焦验收**：14 项逐一以原语料最小可编译上下文验证；标题、列表、定理、示例代码、绝对定位各有独立断言。每项做导入→导出→再导入和局部文字/公式编辑，环境参数、label、计数器、Raw 字节不变；真实 PDF 比较编号、字体、位置、目录和 mark，未解析提供者必须保留诊断而不是假通过。

### 15. 联合页面模型完成整体验收，不以单项测试代替真实排版

- **目标**：把 geometry 正文盒、单双栏/单双面、titlesec 标题、fancy 页家具、TOC/LOF/LOT 和自定义环境放进同一份分页输入，复用 article 已有的文字、行内/显示公式和标题编辑能力到 report/book 等类；不增加 UI，不修改 LuaLaTeX。
- **窄代码范围**：只做前述接口之间的连接，重点核对 `apps/web/latex/typeset-layout.mjs`、`apps/web/src/editor/typeset-pagination.js`、`apps/web/src/editor/references.js` 和 `apps/web/src/editor/latex-codec.js`；不重写 1A 的类骨架或 1E 的 hyperref。当前 `pageMarks` 只扫描 h1/h2/h3、TOC 最多三次重试、CSS 固定标题数值和 grid 引导点都只能视为现状，不能作为验收真值。
- **真实 XeLaTeX 矩阵**：article/report/book × oneside/twoside × onecolumn/twocolumn × portrait/landscape × 标准纸/自定义纸；组合 titlesec、titleps/fancyhdr、titletoc/tocloft、appendix 和局部 changepage。每组使用英文、中文、CJK–Latin 混排的章节标题、目录标题、图/表 caption、页眉页脚与正文，包含长标题、数学和缺字检查。
- **PDF 与稳定性**：多轮编译直到 `.aux/.toc/.lof/.lot` 及 LastPage 稳定；用 `pdfinfo -box`、`pdffonts`、`pdftotext -bbox-layout` 和 PyMuPDF 比较字体/实际 glyph、Unicode 文本、逐字坐标、MediaBox/CropBox、页数、页对象、Annots/Outlines/PageLabels。浏览器页对象与 PDF 同序，空白页、章节首页、运行头、页码和目录引导点逐页对齐；不能以 CSS 截图近似替代。
- **编辑与往返**：对每类代表样本只改一个标题字、一个页眉槽、一个 margin value 和一个目录相关短标题，分别断言最窄源码 diff；再做完整导入→导出→再导入，比较语义模型和非目标源字节。重跑真实 XeLaTeX 后分页和辅助文件再次稳定，article 既有文字/公式测试、`tests/geometry-and-environments.test.mjs`、`tests/page-furniture.test.mjs`、`tests/toc-model.test.mjs`、`tests/pr56-toc.test.mjs` 全部保留通过。

## Agent 执行要求

- 严格按步骤和每个子任务顺序执行；一个子任务的实现、聚焦测试、真实 XeLaTeX 对照和回归全部跑通且无 bug 后，才能开始下一个。
- 单任务不得修改范围外代码，不做额外功能、额外 UI、额外重构或 LuaLaTeX 修改。
- 完整执行上述大型矩阵、多轮辅助文件、真实 PDF、局部编辑和导入导出再导入流程，不得缩水、跳项或用视觉近似代替。
- 每完成一块后重新阅读 `docs/xelatex-documentclass-audit/workflow.md`，再开始下一块。
