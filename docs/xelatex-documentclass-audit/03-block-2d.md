## 逐步修复方案

1. **先固定共同契约、真实基线和测试矩阵，再改任何表格语义。**
   - **范围**：只扩展 XeLaTeX 的表格导入、现有 Table AST、源码局部回写和排版；保留 article 的普通表格与单元格公式编辑，不增加 UI，不改 LuaLaTeX。本块全部 30 个 P/E 条目的清单选项均为“无选项”；环境自身的必选/可选参数属于语法而非清单外扩展。
   - **现有入口**：`apps/web/latex/blocks.mjs` 在 `importBlock()` 中分派 longtable、tblr、tabularx 和普通 tabular，未知环境由 `rawNode()` 保真；`apps/web/src/editor/latex-codec.js` 的 `raw` 分支原样返回 `node.attrs.source`，Table 分支优先调用源码投影；`apps/web/latex/tblr.mjs` 的 `group()`、`delimiters()`、`importSourceTable()`、`serializeSourceTable()` 已提供分组/注释/数学/嵌套环境保护、单元格范围和“验证失败即回退原文”的基础，应复用而不是另建规范化整表重写器。
   - **基线差距**：`apps/web/latex/tables.mjs` 的 `parseTable()` 仍按物理换行切行并 `trim()`，`serializeTable()` 会规范化源码；`apps/web/latex/table-spans.mjs` 与 `apps/web/latex/tabularx.mjs` 已分别承担旧式和源码投影式跨列/跨行。先让新能力进入后者及共同扫描器，不能把物理行扫描继续扩散。
   - **共同源码测试**：新增 `tests/block-2d-tables.test.mjs`；每项至少覆盖 LF/CRLF、行内注释、嵌套分组中的 `&`/`\\`、数学中的分隔符、未编辑整份源码固定点、只编辑一个单元格时其它字节不变、危险结构编辑拒绝并回退原文，以及“导入→导出→再导入”后 AST、可见文本和源码均稳定。
   - **共同文本/PDF 测试**：新增 `tests/fixtures/chinese/block-2d-*.tex` 和对应 XeLaTeX 提取结果；所有含文本单元格的适配器都放 `中文单元格`、`English cell`、`中文 English α` 与现有 `$E=mc^2$` 公式单元格。真实运行 XeLaTeX（需多轮的宏包运行到稳定），用 pdftotext bbox、字形/字体信息及 pdftocairo 路径比较字符、基线、单元格/表格边界、规则、颜色、跨页位置；浏览器测量沿用 `tests/pr56-visual-table.browser.cjs`、`tests/pr56-table-pagination.browser.cjs` 和 `tests/compare-wrap-pdf.mjs` 的坐标方法，不以截图目测或 DOM 存在代替 PDF 对齐。
   - **Raw 边界**：未识别定义、未求值宏、任意 TeX 执行语义或尚未适配的装饰必须保留 Raw；Raw 只承诺字节保真，不显示成普通 Table 来冒充 XeLaTeX 视觉支持。

2. **先统一 array 列说明 AST 和求值边界：P018 array（无选项）。**
   - **标准行为**：官方 [array 手册](https://mirrors.ctan.org/macros/latex/required/tools/array.pdf) 规定 `l/c/r` 为自然宽列，`p/m/b{width}` 分别为顶、中央、底对齐的段落盒；`>{decl.}`、`<{decl.}` 在单元格前后插入声明，`@{decl.}` 替换列间材料并取消通常列间距，`!{decl.}` 只替换竖线位置而保留通常间距，`|` 产生规则，`*{n}{spec}` 重复列说明；还支持 `w/W`、`\newcolumntype`（含参数和递归定义）、`\extrarowheight`、`\arraybackslash`、`\firsthline/\lasthline`。这些规则同样支撑后续扩展，不能按第一个字母猜列。
   - **当前差异**：`apps/web/latex/tabularx.mjs` 的 `parseColumns()` 只保存有限 `X/l/c/r/p`、`>` 和 `@` 等；`widthCSS()` 只会有限 `\textwidth` 倍数或直接尺寸。`apps/web/latex/table-spans.mjs` 的 `columnSpecs()` 虽识别部分 `pmb/@!></*`，但旧 `tables.mjs` 把 `p/m/b` 都变成左对齐且只保存宽度。`apps/web/pages.css` 又统一 `width:100%`、`vertical-align:top`，无法表达自然宽和盒基线。
   - **窄修改范围**：在 `apps/web/latex/tabularx.mjs` 将列说明扫描提成同文件内的完整 token 描述（原始范围、前后材料、规则、宽度、垂直/水平对齐、重复展开来源）；在 `apps/web/latex/table-spans.mjs` 只保留兼容旧调用所需的视图，不再各自猜列；在 `apps/web/src/editor/tabularx-extension.js` 的 `syncTabularxWidths()` 与 `apps/web/pages.css` 的表格选择器中按列元数据设置自然宽/固定宽及 p/m/b 对齐。尺寸求值接入既有页面尺寸数据，不执行任意宏。
   - **顺序**：先列说明固定点与拒绝测试，再自然宽、段落宽、声明和列间材料，再 `\newcolumntype` 的安全定义展开与循环/深度上限，最后 `w/W`、首尾规则及行高参数；任何未知 token 都使对应精确适配器失败并走 Raw，而不是丢弃。
   - **验证**：逐列比较中文、英文、混排的自然宽和换行，检查 `\tabcolsep/\extracolsep`、`@{}`/`!{}`、竖线宽度与颜色；局部修改声明覆盖单元格和未覆盖单元格各一例，确认注释、原始列说明和公式不被重写。

3. **在完整列说明之上修正 tabularx：P043 tabularx（无选项）与 E123 tabularx。**
   - **标准行为**：官方 [tabularx 手册](https://mirrors.ctan.org/macros/latex/required/tools/tabularx.pdf) 给出 `\begin{tabularx}{width}[pos]{preamble}`；它与 tabular* 参数相同，但通过反复试排调整 X 列宽达到总宽，而不是增加列间伸缩。默认 X 转为 `p{求得宽度}`，可由 `>{\raggedright\arraybackslash}X`、`\newcolumntype`、`\tabularxcolumn` 改变；多个 X 通常等宽，也允许保持总系数的 `\hsize` 权重。自然列过宽时 TeX 不给负 X 宽，而警告并可能超宽；嵌套 tabularx 的内层须分组。
   - **当前差异**：`apps/web/latex/tabularx.mjs` 的 `parseTabularx()` 已有位置、宽度、源码范围和局部 patch，但 `widthCSS()` 保留表达式不等于 TeX 求值；`apps/web/src/editor/tabularx-extension.js` 的 fixed layout/colgroup 和“剩余宽度均分”没有试排收敛、过宽回退、`\tabularxcolumn` 或权重语义。`apps/web/latex/typeset-layout.mjs` 的 `block.atomicTable` 路径把 tabularx 当原子盒是正确起点，不能为求宽而允许其跨页。
   - **窄修改范围**：只改 `apps/web/latex/tabularx.mjs` 的目标宽与 X 元数据、`apps/web/src/editor/tabularx-extension.js` 的测量/迭代函数，以及 `apps/web/pages.css` 中 `data-tabularx` 的宽度约束；调用仍由 `blocks.mjs` 和 `latex-codec.js` 的现有 tabularx 分支进入。
   - **顺序**：先求出目标宽和非 X 列、规则、`@/!`、列间距的固定贡献；再用浏览器真实字体做自然宽与换行测量，迭代共同 X 宽到总宽稳定，加入最大轮数和变化阈值；实现正权重、`\tabularxcolumn` 的已解析 p/m/b 形式、过宽时与手册一致的非负限制及可见溢出。无法求值宽度、定义或副作用声明时保留 Raw。
   - **验证**：用 250pt/300pt、单/多 X、带权 X、X 中 `\multirow`、`\multicolumn`、过宽自然列、嵌套分组表做 PDF 总宽和每列左右边界比较；只改正文中文/英文/混排单元格，确认重新求宽后其它源码不变，导出再导入不累积空格或尺寸。

4. **统一跨列/跨行占位槽与组合语义：P064 multirow（无选项）。**
   - **标准行为**：官方 [multirow 手册](https://mirrors.ctan.org/macros/latex/contrib/multirow/multirow.pdf) 给出 `\multirow[vpos]{nrows}[bigstruts]{width}[vmove]{text}`：正/负行数分别向下/向上覆盖，允许分数；vpos 为 c/t/b，width 的 `*` 表自然宽、`=` 表当前定义列宽，vmove 再垂直微调，显式宽度会产生可换行段落盒。组合 `\multicolumn` 时必须把 `\multirow` 放在内层；其余覆盖行对应槽留空，否则内容会重叠。
   - **当前差异**：`apps/web/latex/table-spans.mjs` 的 `spanningCell()`/`wrapCell()` 只处理受限数字及 `{n}{*}{...}`；`apps/web/latex/table-spans.mjs` 的 `placeRow()` 已有 `occupied` 占位槽，`apps/web/latex/tabularx.mjs` 已保存 `rowspanRange` 并提供结构 patch，但仍非完整可选参数、负/分数行数、宽度与偏移求值。普通 `tables.mjs` 路径和通用序列化不能完整保留组合包装。
   - **窄修改范围**：扩展 `apps/web/latex/tabularx.mjs` 的 span token 解析和行占用矩阵，令 `apps/web/latex/table-spans.mjs` 消费同一逻辑描述；结构命令继续在 `insertTableSource*()`、`mergeTableSource*()`、`splitTableSource*()` 中验证 patch，不改 UI 命令名称。
   - **顺序**：先建立逻辑列坐标与空占位槽，再实现 `\multicolumn` 对局部列说明/规则的覆盖，再实现 multirow 全参数和正/负覆盖，最后处理 `\multicolumn{...}{...}{\multirow...}` 组合、跨页边界与颜色；合并/拆分只有在重新解析后占据完全相同槽位才提交。
   - **验证**：覆盖普通 tabular、tabularx、longtable 中 2×2 合并、向上跨行、显式宽/`=`/`*`、vmove、空槽和非空冲突；逐页核对内容只出现一次、列边界和规则不穿错槽。编辑合并单元格内中文、英文、混排和公式后，其它空槽、注释、行列分隔符逐字节不变。

5. **把规则解析为带范围、层级和几何的列表：P014 booktabs、P863 hhline、P546 nccrules（均无选项）。**
   - **标准行为**：官方 [booktabs 手册](https://mirrors.ctan.org/macros/latex/contrib/booktabs/booktabs.pdf) 规定 `\toprule/\midrule/\bottomrule` 的可选厚度、默认参数和上下间距，`\cmidrule[wd](trim){a-b}` 的列范围及左右裁剪，`\addlinespace`、`\specialrule`、`\morecmidrules` 的不同叠放规则；它也说明 longtable/colortbl 兼容。官方 [hhline 手册](https://mirrors.ctan.org/macros/latex/required/tools/hhline.pdf) 的 `- = ~ | : # t b` 与 `*{n}{...}` 决定每列单/双/空横线及与竖线相交方式，并非一条全宽 border。官方 [nccrules 手册](https://mirrors.ctan.org/macros/latex/contrib/ncctools/doc/nccrules.pdf) 的 `\dashrule[raise]{h-pattern}{v-pattern}` 将奇偶尺寸解释为实段/空隙，`\dashrulefill` 按可用宽度及 leader 类型填充；本块只接入表格单元格中的规则，非表格脚注规则不在此扩张。
   - **当前差异**：`apps/web/latex/tables.mjs` 把行规则当字符串，`blocks.mjs` 仅以正则推断少数 `booktabs/borderMode`；`apps/web/latex/tabularx.mjs` 的规则支持比旧路径完整但仍不能表达 hhline 的逐列交叉、nccrules 的实段/空隙及所有 booktabs 间距。`pages.css` 的单元格网格 border 不能代替这些几何。
   - **窄修改范围**：在 `apps/web/latex/tabularx.mjs` 的规则扫描处生成规则 token（源范围、命令、厚度、上下距、起止逻辑列、trim、dash 模式、颜色），在 `apps/web/src/editor/tabularx-extension.js`/`apps/web/pages.css` 的表格规则层绘制；普通 tabular 的旧 `rules` 字段只作兼容投影，序列化仍保留原文。
   - **顺序**：先 booktabs 全宽/局部规则与 trim，再 hhline 按展开后的逻辑列和跨列覆盖范围生成交叉段，最后 nccrules 的单元格 dash/fill；规则参与行高与 longtable 分页，不得在单元格 padding 之外另加一次厚度。
   - **验证**：XeLaTeX PDF 路径逐条比较规则中心、厚度、长度、间距和交点；包含相邻 `\cmidrule`、双线、空列、跨列覆盖、彩色背景、中文/英文/混排同行。局部编辑相邻单元格时规则原文和坐标不变，未识别规则整表 Raw。

6. **让 colortbl 成为规则之下、内容之上的绘制层：P144 colortbl（无选项）。**
   - **标准行为**：官方 [colortbl 手册](https://mirrors.ctan.org/macros/latex/contrib/colortbl/colortbl.pdf) 依赖 array/color，`\columncolor` 在列声明中生效，`\rowcolor`、`\rowcolors` 控制行及交替序列，`\cellcolor` 覆盖当前单元格；颜色面板的左右 overhang 依赖列间材料，规则和颜色有明确叠放/优先级，不能把背景简单限制在文字 bbox。
   - **当前差异**：1F 已有 xcolor `table` 组合与基础颜色衔接，但 `apps/web/latex/tabularx.mjs` 的 `declaration()` 仅识别有限样式，`apps/web/pages.css` 默认 border-collapse 与统一 padding 不能可靠表达 overhang；`apps/web/src/editor/typeset-pagination.js` 的普通续页表头只复制文本/宽/对齐/字重，颜色会丢失。
   - **窄修改范围**：在 `apps/web/latex/table-styles.mjs` 保留现有颜色作用域解析，在 `apps/web/latex/tabularx.mjs` 把行/列/单元格优先级及 overhang 写入元数据，在 `apps/web/pages.css` 用独立背景层而非破坏编辑单元格布局；续页克隆在 `typeset-pagination.js` 使用完整区段节点而非重建纯文本。
   - **顺序**：先单表单列/行/单元格覆盖，再交替行作用域和 `@{}`/`!{}` overhang，再 multirow/multicolumn 面板、booktabs/hhline/dash 规则叠放，最后跨页克隆；任何未识别颜色命令保持 Raw。
   - **验证**：PDF 比较颜色值、面板 bbox、规则可见部分和中文/英文/混排文字；跨页每页首行与末行颜色均与 XeLaTeX 一致。局部改字不改色，改一个 `\cellcolor` 单元格内容不触发改色源码。

7. **完善 longtable 的多轮列宽、区段与 TeX 分页：P047 longtable（无选项）与 E146 longtable。**
   - **标准行为**：官方 [longtable 手册](https://mirrors.ctan.org/macros/latex/required/tools/longtable.pdf) 定义 `[l/c/r]` 水平位置（不是 tabular 的 t/b/c 盒位置）、`\endfirsthead/\endhead/\endfoot/\endlastfoot`、caption/continued caption 和 `\LTcapwidth`；分页只在行边界或规则处，不会在 p 列行内部断页，`\\*` 禁止该处分页，跨 chunk 的宽 multicolumn 需多轮 aux 收敛。`LTchunksize` 不改变分页结果。
   - **当前差异**：`apps/web/latex/tabularx.mjs` 的 `parseColumnTable(...,'longtable')` 已保存四区段，却把列说明限制为 `l/c/r/|` 和数字 `p{...}`，并拒绝所有 `\caption/\kill/\noalign`；`apps/web/latex/typeset-layout.mjs` 的 `planTableRows()` 只按 DOM 行高和预留表尾决定断点，未表达 `\\*`、penalty、规则断点和多轮宽收敛。`typeset-pagination.js` 已能克隆完整 longtable 区段，应保留而不是改用普通合成表头。
   - **窄修改范围**：解除 `tabularx.mjs` 的临时列说明白名单并接入第 2 步 AST，扩展现有 `sections`/caption 元数据；在 `typeset-layout.mjs` 给行增加禁止断点/规则边界/区段归属，在 `typeset-pagination.js` 只调整 longtable 测量和区段复制。`apps/web/src/main.js` 的 `PaperTableView.syncEnvironment()` 继续提供 `data-longtable` 与 `lineaeSections`。
   - **顺序**：先完整列说明和 caption，再四区段及规则，再多轮全局列宽，再 penalty/`\\*`/不可拆行/超大行，最后首末页表头表尾组合；普通 tabular 仍是不可拆原子盒，不能为了共用代码而允许跨页。
   - **验证**：构造跨三页、首末区段不同、表头含富文本/数学/颜色、跨列宽内容在不同 chunk、p 列多行、`\\*`、`\hline` 断点和超大行 fixture；XeLaTeX 多轮后与浏览器逐行比较页号、y 坐标、表头/表尾出现次数与列边界。只改正文一个单元格，四区段、caption、aux 相关源码和 CRLF 注释不变；再导入保持分页。

8. **实现单元格内嵌套小表和 strut/间距：P084 makecell、P277 bigstrut、P581 tabls（均无选项）。**
   - **标准行为**：官方 [makecell 手册](https://mirrors.ctan.org/macros/latex/contrib/makecell/makecell.pdf) 说明 `\makecell`/`\thead` 创建一列嵌套 tabular，支持星号、t/b/c 与 l/r/c 或 `{p{...}}` 等列说明，`\rothead`、`\gape/\Gape`、`\makegapedcells` 还会改变旋转或垂直间距；不能只把 `\\` 换成 `<br>`。[multirow/bigstrut 手册](https://mirrors.ctan.org/macros/latex/contrib/multirow/multirow.pdf) 的 `\bigstrut`、`\bigstrut[t/b]` 分别增加行盒高/深并参与 multirow 计数。官方 [tabls 手册](https://mirrors.ctan.org/macros/latex/contrib/tabls/tabls.pdf) 的 `\tablinesep/\arraylinesep` 根据实际内容避免相接，`\extrarulesep` 在线上下增加空间，`\hline[extra]` 另加间距；它不是固定 padding。
   - **当前差异**：`apps/web/latex/tblr.mjs` 的 `cellInline()` 只接受 inline/数学/有限分组，不能把 makecell 的嵌套表格语义变成段落；`apps/web/latex/typeset-layout.mjs` 和 `pages.css` 使用 DOM 行高/固定 padding，尚无 strut、高/深测量和 tabls 动态最小间距。
   - **窄修改范围**：在 `apps/web/latex/tblr.mjs` 的单元格导入处增加受控嵌套 cell-box 描述，在 `apps/web/latex/tabularx.mjs` 记录 strut 和间距声明，在 `apps/web/src/editor/tabularx-extension.js` 用不可编辑但可定位的单元格内部视图呈现，不新增节点编辑 UI；序列化仍指向整个原始 cell range。
   - **顺序**：先 makecell/thead 的对齐与行断，再旋转和 gape，再 bigstrut 与 multirow 计数，最后 tabls 按内容高/深和规则求行高；遇到任意重定义或不能确认的嵌套环境保留 Raw。
   - **验证**：PDF 比较每行基线、盒高/深、规则距离、旋转文本 bbox；三种语言各做单/多行、显式 p 宽、带 bigstrut 的跨行组合。编辑 makecell 内文字和公式只 patch 其精确子范围，不展开或规范化宏。

9. **斜线表头必须有真实线条和分区布局：P128 diagbox、P331 slashbox（均无选项）。**
   - **标准行为**：官方 [diagbox 手册](https://mirrors.ctan.org/macros/latex/contrib/diagbox/diagbox.pdf) 支持二/三参数、一/二条斜线，`width/height/innerwidth/dir/leftsep/rightsep` 等键控制几何和 NW/NE/SW/SE 方向；其 slashbox 兼容命令也只是近似兼容。官方 [slashbox 手册](https://mirrors.ctan.org/macros/latex/contrib/slashbox/slashbox.pdf) 支持 `\slashbox`、`\backslashbox`、单元格内 `\\`、可选宽度和 `[l/r/lr]` 去除假定 `\tabcolsep`；指定宽小于自然宽时无效。
   - **当前差异**：现有 Table 单元格只能显示文字与统一 border，`tables.mjs`/`tabularx.mjs` 未建立斜线命令的源范围、文字分区、盒宽和列宽反作用；把两个参数直接拼成文本或画固定 45° 线都不等价。
   - **窄修改范围**：在 `apps/web/latex/tabularx.mjs` 的 cell 内容解析中识别这两个包的完整参数及范围，在 `apps/web/src/editor/tabularx-extension.js` 为已识别 cell-box 添加 SVG 线条与定位文本层；尺寸计算复用第 2/3 步的列宽与字体测量，序列化继续走 `tblr.mjs` 的原始 cell range。
   - **顺序**：先 slashbox 两个方向和自然宽，再 diagbox 二/三分区、四方向及显式尺寸，最后处理 `@{}`、跨列、颜色和编辑重测；未知 key 或 pict2e 任意覆盖代码走 Raw。
   - **验证**：PDF 路径比较斜线端点、线宽、文本锚点、自然/指定列宽和 `@{}` 边界；中文、英文、混排分别进入上下/三分区并编辑其中一个分区，另一分区与全部其它源码保持不变。

10. **接入 arydshln 的虚线几何与加载顺序：P213 arydshln（无选项）。**
   - **标准行为**：官方 [arydshln 手册](https://mirrors.ctan.org/macros/latex/contrib/arydshln/arydshln.pdf) 规定列说明 `:` 为竖虚线、`;{dash/gap}` 指定形状，`\hdashline/\cdashline` 对应横线/局部横线，`\dashlinedash/\dashlinegap` 控制默认 4pt 模式；它要求在 array、longtable、colortbl 之后加载，并规定 `\arrayrulecolor`、`\dashgapcolor` 与交叉处的行为。
   - **当前差异**：`apps/web/latex/tabularx.mjs` 的 `parseColumns()` 会把未知 `:`/`;` 当作失败或无关 token，没有 dash 规则模型；`apps/web/latex/document.mjs` 的前导区虽保留宏包顺序，但表格适配器没有把“已加载且顺序有效”作为能力条件，不能只看环境名启用。
   - **窄修改范围**：复用第 5 步规则 token，在 `tabularx.mjs` 增加 `:`/`;`/dash/gap 和可选参数，在 `apps/web/src/editor/tabularx-extension.js` 绘制真实 dash 段；由 `blocks.mjs` 传入已解析的宏包上下文，但不改通用 TeX 执行器。
   - **顺序**：先默认竖/横虚线，再局部范围、自定义模式和双线交点，再颜色、multirow/multicolumn、longtable 分页，最后验证加载顺序无效时 Raw。
   - **验证**：PDF 比较每段起止、dash/gap、gap 颜色、与背景/实线的交点以及跨页重复；三种文本与公式不影响线型，单元格局部编辑不改变列说明和规则源码。

11. **nicematrix 使用独立覆盖层模型，不能降级为普通 Table 外观：P201 nicematrix（无选项）。**
   - **标准行为**：官方 [nicematrix 手册](https://mirrors.ctan.org/macros/latex/contrib/nicematrix/nicematrix.pdf) 的 NiceTabular/NiceArray 等环境在 array/amsmath 基础上增加 `\Block{i-j}`、`\CodeBefore/\CodeAfter`、h/v/hv 规则、xdots 和 TikZ 绘制；背景、块内容和 dotted leaders 的层序与几何由包管理，并可与 colortbl 或 X 宽配合。
   - **当前差异**：`apps/web/latex/blocks.mjs` 对这些环境最终返回 Raw；现有 `importSourceTable()` 只会把单元格变成 paragraph，既没有 Block 二维占用，也没有 CodeBefore/CodeAfter 或 PGF/TikZ 节点坐标。直接复用普通 Table 会丢掉覆盖层并造成虚假“已支持”。
   - **窄修改范围**：新增窄适配器 `apps/web/latex/nicematrix.mjs`，只复用 `tblr.mjs` 的扫描/源范围与 `tabularx.mjs` 的列描述；在 `apps/web/src/editor/nicematrix-extension.js` 将表格网格与 SVG 覆盖层分离，在 `blocks.mjs` 的分派和 `latex-codec.js` 的序列化中各增加一个具名分支；未识别环境、键或 TikZ 代码仍走原 Raw。
   - **顺序**：先无覆盖层 NiceTabular/NiceArray 的源码投影，再 Block 及跨槽，再规则/颜色/dotted leaders，再 CodeBefore/CodeAfter 已支持绘制原语和 X 宽；每一层都先保存原文并验证局部 patch，覆盖层不进入文本 AST 的可编辑内容。
   - **验证**：XeLaTeX 真实 PDF 比较 Block 中心/边界、 dotted leader 端点、背景/规则/文字层序和 TikZ 线坐标；中文、英文、混排及数学位于普通格与 Block 中，编辑文字只改源格，导出再导入后覆盖层和分页不漂移。

12. **补齐定义驱动的特殊列与定界符：P405 dcolumn、P406 delarray、P282 collcell（均无选项）。**
   - **标准行为**：官方 [dcolumn 手册](https://mirrors.ctan.org/macros/latex/required/tools/dcolumn.pdf) 的 `D{sep.tex}{sep.dvi}{places}` 在数学模式按小数分隔符对齐；负 places 以分隔符前缘居中，正数限制小数位，`left.right` 指定左右位数，空/无整数/无小数项也须对齐。官方 [delarray 手册](https://mirrors.ctan.org/macros/latex/required/tools/delarray.pdf) 允许 `\begin{array}[t]({cc})` 一类隐式 `\left/\right`，空定界符用 `.`，t/b/c 不能只在外层套数学定界符。官方 [collcell 手册](https://mirrors.ctan.org/macros/latex/contrib/collcell/collcell.pdf) 用 `>{\collectcell\macro}...<{\endcollectcell}` 收集完整单元格并作为宏参数，末列也有效，嵌套 tabular 必须分组。
   - **当前差异**：第 2 步前这些 token 都没有完整 AST；`cellInline()` 会处理可见文字，却不知道 D 列把输入分隔符替换为输出数学表达式，也不知道 delarray 定界符影响整体基线；collcell 若只显示参数文本就漏掉用户宏产生的框、图形或格式。
   - **窄修改范围**：在 `apps/web/latex/tabularx.mjs` 的列 AST 中分别增加 D 参数、成对 delimiter 和 collect/endcollect 处理器引用；D 的对齐放入 `tabularx-extension.js` 的列测量，delarray 复用现有数学节点渲染但保持源环境，collcell 仅对静态已知宏定义建立 cell-box；`blocks.mjs` 不执行用户宏。
   - **顺序**：先 D 的输入/输出分隔符与数字宽度，再 delarray 成对/空定界符及 t/b/c，最后 collcell 与 `\newcolumntype` 组合；用户宏未知、非纯展示或有副作用时 Raw，不能仅显示其参数冒充执行结果。
   - **验证**：PDF 比较小数点锚点、正负数、空单元格、中文/英文/混排 `\multicolumn` 表头，以及定界符高度/基线和已知 collcell 宏的盒边界；局部编辑数字或已知宏参数后只改对应单元格，未知宏保持字节固定点。

13. **threeparttable 将标题、表体、表注绑定到同一测量宽度：P257 threeparttable（无选项）、E648 threeparttable、E632 tablenotes。**
   - **标准行为**：官方 [threeparttable 手册](https://mirrors.ctan.org/macros/latex/contrib/threeparttable/threeparttable.pdf) 规定环境含 caption、tabular/tabular*/tabularx 等表体及 tablenotes，三者宽度相同，环境自身不浮动，可再置于 table；可选 t/b/c 控制垂直放置。`\tnote{a}` 与 `\item[a]` 由作者手动对应，tablenotes 可有 para/flushleft/online/normal 布局参数。
   - **当前差异**：`apps/web/latex/table-floats.mjs` 只识别普通 table float 与内部 tabular，`apps/web/latex/blocks.mjs` 对 threeparttable 没有分派；现有 Table attrs 的 caption/label 不保存表注、tnote 关系和共同宽度。若只导入内部 tabular，会丢掉非浮动外壳和表注。
   - **窄修改范围**：在 `apps/web/latex/table-floats.mjs` 增加 threeparttable 容器解析和原始子范围，在 `apps/web/latex/tblr.mjs` 的 source-table metadata 中保存 caption/notes/tnote 范围，在 `apps/web/src/main.js` 的既有表格 NodeView 中用非编辑装饰容器显示表注；`latex-codec.js` 以原子源码投影序列化整个容器。
   - **顺序**：先 caption+tabular+tablenotes 的共同自然宽，再 tabularx 目标宽与 notes 宽度，再 tnote 标记和四种 notes 布局，最后与 table 浮动/跨页限制组合；结构无法一一对应时整个容器 Raw，不拆出可编辑表体。
   - **验证**：PDF 比较标题、表体、表注左右边界及标记上下关系，包含三种语言、重复 tnote、公式和两种表体宽度；局部编辑表格单元格或表注文字只改其范围，再导入不改变共同宽度。

14. **tabu 与 longtabu 分别实现非跨页/跨页策略：P582 tabu（无选项）与 E633 tabu。**
   - **标准行为**：官方 [tabu 手册](https://mirrors.ctan.org/macros/latex/contrib/tabu/tabu.pdf) 定义 `tabu`、`tabu to dimen`、`tabu spread dimen` 及 longtabu；`X[coef,align,type]` 支持系数、l/c/r/j、p/m/b 与数学形式，负系数可从计算宽缩到自然宽，spread 是相对自然宽增量；还定义 `\tabulinesep`、`\extrarowsep`、`\rowfont`、扩展竖线和颜色。手册明确其补丁依赖旧内部接口，XeLaTeX 验证必须固定实际可用版本，不能假定它等同 tabularx。
   - **当前差异**：当前 `blocks.mjs` 没有 tabu 分派，现有 tabularx 的单一 X 均分、longtable 区段和样式元数据都不能直接表达 spread、负系数、justified、动态行距与 longtabu 的组合；把 `tabu` 改名为 `tabularx` 会破坏源码和布局。
   - **窄修改范围**：新增 `apps/web/latex/tabu.mjs` 作为 `parseColumnTable()` 的薄环境适配层，保留 `to/spread`、X 选项和 long 标志；在 `tabularx-extension.js` 的测量函数中增加 tabu 策略分支，分页复用 longtable 的行计划但不复用其区段语法；`blocks.mjs`/`latex-codec.js` 各加具名分支。
   - **顺序**：先自然宽 tabu，再 to/spread 和正/负系数 X，再 p/m/b、对齐、行字体/间距/颜色，最后 longtabu 跨页；TeX 实际编译失败的版本组合记录为环境限制并保留 Raw，不伪造预览。
   - **验证**：PDF 比较自然/to/spread 总宽、各 X 系数和负系数收缩、行距/颜色及 longtabu 分页；三种文本、混排断行和公式均覆盖，局部编辑后重算宽度但保留原 X 选项、注释和行尾。
   - **复验**。TeX Live 2025 的 tabu v2.9 会忽略无 X 列时的 `spread` 增量。`block-2d-tabu-spread.tex` 的两张表分别写 `spread 0pt` 和 `spread 20pt`，两张 PDF 表的宽度一致，Lineae 按自然宽显示并原样保存声明。使用 `node --test tests/block-2d-step14-pdf.test.mjs` 与 `node tests/block-2d-visual-table.browser.cjs` 验证宽度、样式、跨页和源码回退。带 X 列的编译限制见第 19 步。

15. **xtab 的环境外区段声明必须进入同一源码投影：P610 xtab（无选项）与 E446 xtabular。**
   - **标准行为**：官方 [xtab 手册](https://mirrors.ctan.org/macros/latex/contrib/xtab/xtab.pdf) 的 xtabular 自动跨页，前置 `\tablefirsthead`、`\tablehead`、`\tablelasthead`、`\tabletail`、`\tablelasttail` 控制不同页面；`\topcaption/\bottomcaption/\tablecaption` 不能换写为内部 `\caption`。它通过逐行估测剩余空间拆分内部 tabular，可能需手调和多轮编译，mpxtabular 还按页放 minipage 以支持脚注。
   - **当前差异**：`parseColumnTable()` 只认识 longtable 的环境内 `\end...` 区段，`typeset-layout.mjs` 也只接收该结构；`blocks.mjs` 将前置声明和环境拆成独立块，若只导入 xtabular 会丢失声明归属和持续作用域。
   - **窄修改范围**：在 `apps/web/latex/document.mjs` 的块边界解析中为紧邻 xtabular 的有效声明建立组合块范围，在 `apps/web/latex/tabularx.mjs` 增加 xtab 适配元数据，在 `typeset-layout.mjs`/`typeset-pagination.js` 复用 section copies 但区分 first/continuation/last head 与 tail；源码 patch 必须覆盖组合块而非只改环境。
   - **顺序**：先无 caption 的 xtabular 与五区段，再 last page 特殊头和尾，再前置 caption/label 与作用域，最后 mpxtabular 每页脚注；声明缺失、作用域歧义或置于 table float 内时保留 Raw。
   - **验证**：至少三页且首/续/末区段不同，PDF 比较每页区段、caption 页位置、正文行页号及脚注归属；只改正文中文/英文/混排单元格时前置声明和其他块字节不变，导出再导入不重复区段。
   - **复验与作用域复现**。用 `block-2d-xtabular.tex`、`block-2d-xtabular-caption.tex`、`block-2d-mpxtabular.tex` 生成真实 PDF 后，运行 `node tests/block-2d-pagination.browser.cjs` 核对跨页区段、标题与脚注。删去标题用例中第二张表的 `\tablelasthead{Last …}` 后连续编译三轮，第 4 页会沿用第一张表的 `Final` 表头。TeX Live 2025 的 `xtab.sty` 会全局保存续头、末头、续尾和末尾。Lineae 需要这四项在相邻声明中可确认，缺失时整段保留源码。首头在环境结束时清空，可以省略。显式空首头表示首段无表头。

16. **tabbing 是实现“制表位行”，不是伪装成 tabular：E174 tabbing。**
   - **标准行为**：CTAN [LaTeX 环境参考](https://mirrors.ctan.org/info/latex2e-help-texinfo/latex2e.pdf) 规定 `\=` 设置制表位、`\>` 前进，`\kill` 隐藏定义行，并有 `\+`/`\-`、`\pushtabs/\poptabs` 等制表位栈及行命令；tabular 自动求列宽，而 tabbing 由作者设定制表位，始于无缩进新段落、宽至 `\linewidth`，可跨页。
   - **当前差异**：`apps/web/latex/blocks.mjs` 无 tabbing 分派；Table AST 的列说明、`syncTabularxWidths()` 的 colgroup 和 `planTableRows()` 的 longtable 区段都不能表达逐行动态制表位、隐藏 `\kill` 行和栈。按 `&` 解析或直接显示普通表格均错误。
   - **窄修改范围**：新增 `apps/web/latex/tabbing.mjs` 解析制表位/行/栈及源范围，映射为现有块级容器内的可编辑行段而非 Table；在 `apps/web/src/editor/tabbing-extension.js` 用绝对制表位测量呈现，在 `typeset-layout.mjs` 只添加普通行断点；`latex-codec.js` 增加对应源码投影分支。
   - **顺序**：先 `\=`/`\>`/`\\`/`\kill`，再缩进和栈命令，再其它重音/特殊行命令，最后跨页；未知命令整个环境 Raw，不把制表位当列宽永久保存。
   - **验证**：PDF 比较制表位 x 坐标、隐藏行不存在、无首段缩进、行页号和跨页后制表位；三种语言及公式位于不同 tab 段，局部编辑一段不改变 `\kill` 行、制表位声明和其它段源码。
   - **复验**。用 `node tests/chinese-xelatex.spec.mjs --fixture block-2d-tabbing` 生成参考 PDF，再运行 `node tests/block-2d-pagination.browser.cjs`。测试覆盖隐藏定义行、制表位栈恢复、禁止断开的行以及跨页坐标。`Prefix\hspace{6pt}Label\'Body` 与右侧 `Right\hspace{4pt}Edge` 验证左标签和右对齐会移动整个字段，保留字段内部的间距。

17. **desctabular 只按已找到的 scrguide.cls 定义适配：E176 desctabular。**
   - **真实定义**：CTAN [KOMA-Script 的 scrguide.cls](https://mirrors.ctan.org/macros/latex/contrib/koma-script/doc/scrguide.cls) 中，`\newenvironment{desctabular}[1][c]` 调用 `\start@desctab{\descdefaultindent}` 后进入 `\tabular[#1]{lp{\descwidth}}`，自动加 `\toprule/\bottomrule`；`\descdefaultindent` 默认 2em，`\descwidth=\linewidth-4\tabcolsep-\descdefaultindent`，`\labelwidth=\linewidth-2\tabcolsep`。`\nentry` 先产生跨两列的 p 盒标题和 `\\*`，再产生缩进说明行；`\entry` 增加 `.5\baselineskip`，`\pentry/\pventry/\mentry/\ventry/\feentry/\oentry` 还展开索引、引用和文档专用格式。外部语料实际定义位于 `D:\jeffg\下载\lineae-corpus-535-20261119\data\paper\ctan\ctan-koma-script\package\koma-script\doc\scrguide.cls`，代表调用在同目录 `common-footnotes-de.tex`。
   - **当前差异**：该环境不是通用 KOMA-Script 文档类环境，当前 `blocks.mjs` 对它 Raw 是安全行为；普通 `parseTable()` 既不会加定义中的规则/宽度，也不会执行 `\entry` 家族。按名称改成两列普通表格会漏掉每条目两行、禁止断点、动态宽度及索引副作用。
   - **窄修改范围**：新增 `apps/web/latex/desctabular.mjs`，仅在当前文档实际类/样式定义与上述 token 结构一致时启用；复用 `tblr.mjs` 扫描与 `tabularx.mjs` 列宽，另存 entry 宏产生的双行和 `\entry` 额外距。`blocks.mjs` 传入定义上下文，`latex-codec.js` 以原环境名序列化，任何定义差异均返回 null 让 Raw 接管。
   - **顺序**：先纯 `\nentry/\entry` 的两行语义与动态宽度，再各已解析包装宏的可见输出和不可编辑索引/引用副作用标记，再可选 c/t/b 和 booktabs 几何；不执行索引写文件，不把引用未知项编造成文本，无法完整确认时 Raw。
   - **验证**：使用语料同一 scrguide.cls 真实 XeLaTeX 编译，PDF 比较标题跨列宽、说明缩进、顶底规则、条目间距和禁止断点；中文/英文/混排分别进入标题与说明。局部编辑说明只 patch `\entry` 第二参数，导出再导入不改变定义、索引宏和其它条目。

18. **extabular 没有已证实定义时维持 Raw，并保留未来定义驱动入口：E712 extabular。**
   - **核查结论**：E712 来自 tcolorbox 文档 `tcolorbox.doc.external.tex` 的演示。该文件用 `\newtcbexternalizeenvironment{extabular}{tabular}` 定义本地名称。TeX Live 2025 的 `tcbexternal.code.tex` 证实这个包装器接收外部任务名，按任务名写入源码并使用外部编译结果。缺少这份本地定义时，名称本身没有规定任何表格语义。外部化执行超出本步骤，实际演示及未知定义均保持 Raw。
   - **当前差异/处理**：`apps/web/latex/blocks.mjs` 的 `rawNode()` 与 `apps/web/src/editor/latex-codec.js` 的 `raw` 分支已满足原文保真，本项不新增解析器、不修改 CSS、不映射到 tabular；若后续输入文档给出 `\newenvironment{extabular}`，只能按那份真实定义另建窄适配器，未知定义继续 Raw。
   - **验证**：加入含 `\begin{extabular}`、中文、英文、CJK–Latin 混排、数学、`&`、`\\`、注释和 CRLF 的保真用例，断言导入节点为 Raw、源码逐字节固定、导出再导入仍为一个 Raw；不得出现普通表格 DOM 或声称 PDF 几何已对齐。

19. **最后做跨组合与完整回归，不用单包通过代替整体验收。**
   - **组合 fixture**：同一 XeLaTeX 文档覆盖 array 声明+colortbl+booktabs、tabularx+multirow+multicolumn、longtable+arydshln+hhline、threeparttable+tabularx、makecell+bigstrut+tabls、diagbox/slashbox、dcolumn+delarray+collcell、nicematrix 覆盖层、tabu/longtabu、xtab、tabbing、已定义 desctabular 与未知 extabular Raw。每项都包含中文、英文、CJK–Latin 混排；表格公式继续使用现有 MathLive 单元格编辑，不把公式文本化。
   - **实现限制与复现**（下列文件默认在 [`tests/fixtures/chinese`](../../tests/fixtures/chinese) 下。编译采用 TeX Live 2025，在仓库根目录运行 `node tests/chinese-xelatex.spec.mjs --fixture <文件名去掉 .tex>`。）
     - **宏包组合在 XeLaTeX 中报错**。编译 [`block-2d-tabls-makecell.tex`](../../tests/fixtures/chinese/block-2d-tabls-makecell.tex)，`tabls` 后加载时 `\makecell` 在 `\@seesize` 处失败。Lineae 保留整个表格源码。在 [`block-2d-combinations.tex`](../../tests/fixtures/chinese/block-2d-combinations.tex) 的正文末尾插入下面的表格可复现 `\tabuendlongtrial` 报 `Incompatible list can't be unboxed`。互换 `tabu` 和 `arydshln` 的加载顺序仍失败。[独立 `longtabu` 用例](../../tests/fixtures/chinese/block-2d-tabu-longtabu.tex) 可编译，且实测这里两种加载顺序均可编译。

       ```latex
       \begin{longtabu} to 230pt {l c r}
       中文长表 & English longtable & Mixed 中文 $p+q$ \\
       Mixed 中文 & English body & 中文 \\
       \end{longtabu}
       ```

     - **`tabu` 的 X 列**。分别打开 [`block-2d-tabu-negative.tex`](../../tests/fixtures/chinese/block-2d-tabu-negative.tex)、[`block-2d-tabu-spread-x.tex`](../../tests/fixtures/chinese/block-2d-tabu-spread-x.tex) 和 [`block-2d-tabu-longtabu-x.tex`](../../tests/fixtures/chinese/block-2d-tabu-longtabu-x.tex)，可复现负系数、`spread` 加 X 列及 `longtabu` 加 X 列的源码回退。对应编译失败日志保存在 `expected-errors/`。X 列的 `m/b` 垂直对齐也按源码回退，可打开 [`block-2d-tabu-vertical.tex`](../../tests/fixtures/chinese/block-2d-tabu-vertical.tex) 验证。
     - **`xtab` 作用域和列宽**。打开 [`block-2d-xtabular.tex`](../../tests/fixtures/chinese/block-2d-xtabular.tex)，分别把列声明 `p{87pt}p{92pt}` 改成 `ll`、移除续页头尾声明，或将声明和环境放入 `table` 浮动体内。当前可视导入只覆盖能确认相邻声明归属及固定列宽的情况。TeX 会按每段表格重新求自然列宽，普通跨页表复用的全表列宽无法代替它。
     - **`desctabular` 的外部定义和引用**。单独打开 [`block-2d-desctabular.tex`](../../tests/fixtures/chinese/block-2d-desctabular.tex) 时，缺少实际 `scrguide.cls`，应看到保真的源码块。把样本与语料的原版 `scrguide.cls` 一起作为项目打开可验证正例。在同一项目把 `\pventry` 换为依赖标签的 `\pentry`、`\ventry` 或 `\feentry`，可复现引用无法静态求出时的回退。
     - **`nicematrix` 中的任意 TikZ 路径**。打开 [`block-2d-nicematrix-blocks.tex`](../../tests/fixtures/chinese/block-2d-nicematrix-blocks.tex)，把 `\CodeAfter` 中的 `--` 换成 `to[bend left]`。现有适配支持声明式矩形和直线，遇到曲线或未知绘图命令会保留整个环境的源码。
     - **`extabular` 外部编译**。打开 [`xelatex-extabular.tex`](../../tests/fixtures/xelatex-extabular.tex)，保留源码，无普通表格。语料中的真实生成命令见第 18 步。可用 `node --test --test-name-pattern=extabular tests/block-2d-tables.test.mjs` 检查原样往返。
   - **组合坐标复验**。在仓库根目录运行 `node tests/chinese-xelatex.spec.mjs --fixture block-2d-combinations`，再运行 `node tests/block-2d-pagination.browser.cjs`。使用同一份 [`block-2d-combinations.tex`](../../tests/fixtures/chinese/block-2d-combinations.tex)，分别走 TeX Live 2025 和 Lineae 的 XeLaTeX 分页路径。PDF 坐标保存在 [`expected/block-2d-combinations.json`](../../tests/fixtures/chinese/expected/block-2d-combinations.json)。两边均为三页。测试同时核对原有页号、独立公式数组的位置、可编辑单元格及撤销。
     - **第 2 页 `arydshln`**。在 `\begin{document}` 前加 `\tracingoutput=1\showboxbreadth=50\showboxdepth=9`，查看第二次出页的盒。`arydshln.sty` 的 `\adl@LTdraw` 对只有续头和末尾的页执行 `\vsplit`，分走两个区段。`\adl@@vl` 随后在末尾下方产生左右两行竖线绘制盒，每行深 24.4 TeX pt，合计 48.8 pt。把长表列格式改为 `p{76pt}p{90pt}`，可复现无竖线时额外深度为零。组合断言校验每段虚线的横坐标和两端纵坐标，也校验后一张 `threeparttable` 的首个单元格。
     - **第 3 页 `NiceTabular`**。在组合文档的宏包加载顺序下，`nicematrix.sty` 的单行跨列块用 PGF 的 `short` 节点定位。此例的右侧锚点随下一单元格的文本右沿变化。将块后面的 `English cell` 缩成 `I`，重新编译三轮即可观察块的水平位移。测试校验块内首字和第二行 `Center`。
     - **第 3 页 `tabbing`**。LaTeX 的 `\tabbing` 通过 `\trivlist` 在 `xtabular` 之后使用 `\topsep+\partopsep`，此例为 10 TeX pt。测试校验首行两列和次行首列的文字坐标。
     - **容差与范围**。上述文本坐标容差为横向 0.5 CSS px、纵向 1 CSS px，末页虚线端点纵向为 0.3 CSS px。覆盖的是该组合中已知有差异的坐标。任意 PGF 锚点、绘图命令和本地宏展开仍受上面的实现限制。
   - **源码回归**：扩展现有 `tests/tabularx.test.mjs`、`tests/dual-engine/longtable-sections.test.mjs`，并由 `tests/block-2d-tables.test.mjs` 遍历所有新 fixture；分别验证未编辑字节固定、单元格内单字符编辑、合并/拆分/增删行列的精确 patch、危险编辑拒绝、撤销后范围仍正确，以及导入→导出→再导入无 AST/源码漂移。旧 article 普通 tabular、表格内公式、注释和混合 EOL 测试不得删除或放宽。
   - **视觉/分页回归**：新增 `tests/block-2d-visual-table.browser.cjs` 和 `tests/block-2d-pagination.browser.cjs`，读取 XeLaTeX 生成的独立 PDF 坐标，逐项断言字形/文本、基线、表格与单元格 bbox、列宽、跨行跨列占用、规则/斜线/虚线/颜色、表头表尾、断点与页数；普通表保持原子盒，可跨页环境只在合法边界分页。Raw 用例只验收保真，不用普通表格截图补齐“通过”。
   - **完成顺序**：先扫描和源码固定点，再列宽/跨槽，再规则/颜色，再分页/区段，再独立覆盖层和自定义环境；每一步修复其调用方与测试后再组合，最终重跑现有表格、article 文字/公式和全部新 XeLaTeX PDF 回归。

## Agent 执行要求

- 每个子任务都必须完成对应源码、交互与真实 XeLaTeX PDF 验证，确认无 bug 后才能进入下一步；失败先修复当前根因，不带着失败继续。
- 不做本方案以外的额外修改，不增加 UI，不改 LuaLaTeX，不顺手重构无关代码。
- 完整执行上述大型流程，不缩小 fixture、语言组合、局部编辑、往返或分页验证范围。
- 每块完成后重新阅读 `docs/xelatex-documentclass-audit/workflow.md`，再继续下一块。
