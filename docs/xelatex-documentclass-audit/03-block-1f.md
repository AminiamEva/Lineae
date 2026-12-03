# Block 1F：常见环境最小编辑布局、局部参数与 opaque 边界修复方案

## 逐步修复方案

1. **先冻结 56 个原 ID 的分级和真实定义，再动渲染；不按环境名猜语义，也不建立通用宏包框架。** 本步只建立聚焦 fixture、处置清单和现有 Raw 行为测试，复用 `apps/web/latex/source-structure.mjs` 的平衡扫描与 `apps/web/latex/blocks.mjs` 的 `rawNode()` 回退；不新建通用 `environment-definitions`、颜色、picture 或宏展开框架。内核语义以 [LaTeX2e](https://tug.org/texinfohtml/latex2e.html) 和 [source2e](https://mirrors.ctan.org/macros/latex/base/source2e.pdf) 为准，自定义环境只承认当前文档实际可取得的类、样式或导言区定义。三种处置的含义固定为：**常见最小编辑布局**是只让下述常见安全形式复用现有文字、公式、表格或图片编辑；**仅参数**是只把明确识别的局部外观/行盒参数接到现有布局，不承诺环境完整语义；**opaque** 是整个相关环境或命令保留 Raw/Source，按[阶段一共用 opaque 验收](03-block-1a.md#7-把特殊选项和复杂环境固定在-opaquesource-边界杜绝静默映射)保真并采用 XeLaTeX 的实际排版空间。

   | ID | 条目 | 处置 | 本块的窄边界 |
   |---|---|---|---|
   | E005 | `enumerate` | **常见最小编辑布局** | 默认编号、嵌套、现有可安全表示的 `label/start` 与局部列表参数；复杂定义转 Source。 |
   | E009 | `center` | **常见最小编辑布局** | 内核 trivlist 对齐、前后 glue、零段落缩进及局部段落参数。 |
   | E011 | `itemize` | **常见最小编辑布局** | 默认项目符号、嵌套、现有安全 `label` 与局部列表参数。 |
   | E021 | `tabular` | **常见最小编辑布局** | 现有表格 UI 的常见 `l/c/r/p`、位置、间距和源码局部编辑；重点是 p 列真实 `\linewidth`。 |
   | E034 | `figure` | **常见最小编辑布局** | 保留现有单图、caption、label、placement、alignment UI 和局部行盒参数；不实现输出例程。 |
   | E041 | `quote` | **常见最小编辑布局** | 两侧缩进、段落不额外缩进、局部 skip/font/baselineskip/penalty。 |
   | E054 | `table` | **常见最小编辑布局** | 保留现有 table wrapper、caption、label、placement、centering、arraystretch UI；不实现浮动队列。 |
   | E064 | `description` | **常见最小编辑布局** | 平衡读取 `\item[...]`、标签盒、默认缩进和局部列表参数。 |
   | E066 | `minipage` | **常见最小编辑布局** | 常见位置/宽度/高度参数、独立 `\linewidth`、内部段落编辑和原子盒基线。 |
   | E106 | `picture` | **opaque** | 不建坐标图形后端，不增加绘图 UI；整个环境 Raw/Source。 |
   | E113 | `quotation` | **常见最小编辑布局** | 两侧缩进且内部段落保留 parindent，区别于 quote。 |
   | E135 | `verse` | **opaque** | 本块不复刻诗歌悬挂、行命令和跨页规则；整个环境 Raw/Source。 |
   | E162 | `figure*` | **常见最小编辑布局** | 仅作为现有 figure UI 的包装例外保留局部内容编辑；不要求双栏完整输出。 |
   | E200 | `flushleft` | **常见最小编辑布局** | 内核 trivlist、raggedright 参数及前后 glue，不是单纯 CSS 左对齐。 |
   | E201 | `flushright` | **常见最小编辑布局** | 内核 trivlist、raggedleft 参数及前后 glue。 |
   | E228 | `table*` | **常见最小编辑布局** | 仅保留现有 table UI 的局部内容/属性编辑；不承诺双栏浮动位置。 |
   | E257 | `tabular*` | **常见最小编辑布局** | 常见显式总宽、位置和可安全求值的 `\extracolsep`；其余列材料转 Source。 |
   | E263 | `samepage` | **仅参数** | 只投影内核各项 penalty；不是不可跨页盒子，超页和复杂输出由 XeLaTeX 决定。 |
   | E272 | `list` | **opaque** | 不建立完整两参数列表解释器；整个环境 Raw/Source。 |
   | E327 | `centering` | **仅参数** | 声明分组只改对齐相关 skip/parfill/parindent 等，不添加 center 的 trivlist glue。 |
   | E382 | `fullwidth` | **opaque** | 不区分名称猜测 fullwidth 包或 tufte，也不实现奇偶页全宽输出；Raw/Source。 |
   | E393 | `altverse` | **opaque** | 不复刻 verse 包的交替缩进；Raw/Source。 |
   | E400 | `color` | **仅参数** | 仅对现有可表达的常见颜色建立分组状态；不支持的颜色模型使整个环境 Raw/Source。 |
   | E429 | `lrbox` | **opaque** | 不模拟寄存器、声明不可见和 `\usebox` 输出；相关环境 Raw/Source。 |
   | E477 | `patverse` | **opaque** | 不复刻 indentpattern；Raw/Source。 |
   | E486 | `sloppypar` | **仅参数** | 只应用 `\sloppy` 的 tolerance/emergency stretch 等段落参数并恢复边界。 |
   | E495 | `trivlist` | **opaque** | 不把任意 trivlist 当普通 ul，也不实现通用内核列表；Raw/Source。 |
   | E513 | `doubleline` | **opaque** | 语料 `tcolorbox.doc.coreoptions.tex:3226-3232` 是局部 `\newtcolorbox`，本块不实现盒子后端。 |
   | E534 | `raggedleft` | **仅参数** | 仅声明分组的右对齐参数，不额外引入列表 glue。 |
   | E535 | `raggedright` | **仅参数** | 仅声明分组的左对齐参数，不额外引入列表 glue。 |
   | E540 | `spacing` | **仅参数** | 只对已确认 setspace 定义应用显式 baselinestretch 及受影响行盒；不完整复刻包。 |
   | E578 | `doublespace` | **仅参数** | 只应用当前类字号对应的包定义 baselineskip；不扩展为完整 setspace。 |
   | E602 | `minipage*` | **opaque** | 语料没有可直接假定的内核定义；未找到精确定义时不得当作 minipage。 |
   | E672 | `blue` | **opaque** | 语料中是自定义 tcolorbox，不是 xcolor 颜色环境。 |
   | E675 | `center*` | **仅参数** | 仅当 `LyryxMathStyle.sty:210-217` 精确定义为 `\bgroup\centering`/`\egroup` 时投影 centering；其它定义 Raw。 |
   | E719 | `fullpage` | **opaque** | 未解析到当前文档定义时保持 Raw，不凭 fullpage 名称改页面几何。 |
   | E721 | `green` | **opaque** | 语料中是自定义 tcolorbox，不按颜色名渲染。 |
   | E759 | `orange` | **opaque** | 同上，保留盒子源码，不伪造橙色外观。 |
   | E782 | `red` | **opaque** | 同上，不按名称套颜色。 |
   | E807 | `tightcenter` | **仅参数** | 仅当 memoir 文档样式给出该 `trivlist` 及 `topsep=0.25\onelineskip` 时应用这些参数；不是通用 memoir 环境。 |
   | E814 | `varwidth` | **opaque** | 不实现自然宽度收缩，也不当作 minipage；Raw/Source。 |
   | E820 | `yellow` | **opaque** | 语料中是自定义 tcolorbox；Raw/Source。 |
   | P011 | `xcolor` | **仅参数** | 保留声明，只延续现有常见前景/背景色能力；不建完整 xcolor 模型。 |
   | P015 | `color` | **仅参数** | 保留声明，只延续现有常见颜色能力；未支持命令保持 Source。 |
   | P065 | `xcolor[dvipsnames]` | **仅参数** | 原样保留选项，仅消费现有投影已支持的常见颜色，不复制完整命名色表。 |
   | P119 | `xcolor[table]` | **仅参数** | 只保留现有常见表格颜色和所有已识别行盒参数，不实现完整 colortbl。 |
   | P185 | `xcolor[hyperref,svgnames]` | **仅参数** | 保留两个选项；`hyperref` 不触发新包行为，颜色仍受现有常见外观边界限制。 |
   | P267 | `xcolor[dvipsnames,table]` | **仅参数** | 保留组合声明和现有常见表格外观，不扩展完整命名色/colortbl。 |
   | P283 | `color[usenames,dvipsnames]` | **仅参数** | 保留旧式选项；旧式按名称定义命令若无现有安全投影则 opaque。 |
   | P337 | `xcolor[svgnames]` | **仅参数** | 保留选项，只支持现有常见颜色路径。 |
   | P338 | `xcolor[x11names]` | **仅参数** | 保留选项，不复制完整 X11 色表。 |
   | P605 | `xcolor[table,x11names]` | **仅参数** | 保留组合声明和现有常见表格外观，其余 Source。 |
   | P606 | `xcolor[usenames,dvipsnames,svgnames,table]` | **仅参数** | 保留全部选项，不注入重复包；只接现有常见颜色/表格外观。 |
   | P964 | `pdfrender` | **opaque** | 不实现 TextRenderingMode、描边、隐藏或 XeLaTeX 回退排版；受影响命令/块保留 Source。 |
   | P1068 | `xcolor[usenames]` | **仅参数** | 保留被现代 xcolor 忽略的选项，不因此获得 dvipsnames。 |
   | P1073 | `xxcolor` | **opaque** | 不实现 colormixin、注册栈或 PGF alternate extension；相关结构 Raw/Source。 |

   每项都要有可执行归类断言；后续步骤不得把“仅参数”扩成完整宏包支持，也不得把 opaque 的源码显示算作视觉一致。

2. **只扩展现有 source-backed 环境投影，作为所有可编辑局部内容的共同安全层。** 范围限于 `apps/web/latex/text-environments.mjs`、`apps/web/latex/blocks.mjs`、`apps/web/src/editor/latex-codec.js`、`apps/web/src/editor/source-sync.js`、`apps/web/src/main.js` 及 `tests/text-environments.test.mjs`、`tests/source-text-environments.cjs`。当前 `importTextEnvironment()` 只接收 abstract/center/可选 quote，`serializeTextEnvironment()` 已保存完整原文、子块范围、节点快照和 Raw 保护位；只增加本方案明确需要的 quote、quotation、flushleft、flushright、minipage 等分派和元数据，不另造第二套补丁格式。安全编辑仍只替换对应原文范围；节点数变化、Raw 子块受改、非规范源、未知定义或不能判断边界的结构一律回退 Source，不能整篇规范化。公共声明读取只识别会影响当前行盒的明确参数（indent、left/right skip、parskip/topsep/itemsep 等、font、baselineskip、penalty），保留其原始范围并恢复环境边界；未知命令若可能改变布局，不得静默忽略后宣称对齐。验证 CRLF、注释、嵌套、空环境、undo、局部正文/行内及展示公式编辑、邻块不变、Document 与分片 Source 同步；公共投影本身不得改变现有 abstract/center/quote 的 PDF 行坐标。

3. **修复三种常见列表的最小编辑布局和局部几何：E005、E011、E064。** 范围限于 `apps/web/latex/blocks.mjs`、`apps/web/latex/list-numbering.mjs`、`apps/web/src/editor/latex-codec.js`、`apps/web/src/typesetting/paragraph-layout.js`、`apps/web/src/typesetting/paragraph-parameters.mjs`、`apps/web/pages.css`、`apps/web/src/editor/typeset-pagination.js` 和现有列表测试。依据 source2e 与当前 documentclass 的真实标签定义，保留默认四层编号/项目符号、计数器隔离、description 标签字体、平衡的 `\item[...]` 和现有安全 label/start 功能；不得把无选项内核列表改写成 enumitem，也不得丢掉已有 enumitem 编辑。用当前 profile 和局部 `leftmargin/labelwidth/labelsep/itemindent/rightmargin/listparindent`、`topsep/partopsep/itemsep/parsep/parskip`、font/baselineskip 及 item/begin/end penalty 驱动现有行布局与分页，替换 `pages.css` 的固定缩进、8pt/4pt 猜测和 description 零 `dd` 缩进。宽标签可溢出标签盒，partopsep 只在相应垂直模式加入；本步不实现 E272/E495 或任意自定义列表。测试含四层嵌套、空项目、多段、宽/多行标签、展示公式及环境结束恢复；英文、中文、CJK–Latin 混排长项目逐行核对 marker x、首行/续行 x、baseline、行高、项距与允许的项间分页，并验证局部编辑后几何和源码均稳定。

4. **在现有段落断行器中实现常见引用/对齐环境及明确的参数型环境。** 常见最小编辑布局只覆盖 E041 `quote`、E113 `quotation`、E009 `center`、E200 `flushleft`、E201 `flushright`；范围为 `text-environments.mjs`、`pages.css`、`apps/web/src/typesetting/paragraph-layout.js`、`paragraph-parameters.mjs`、分页文件和对齐测试。quote 与 quotation 必须区分内部 parindent；center/flushleft/flushright 保留 trivlist 的 topsep 等 glue，并把 leftskip/rightskip/parfillskip/parindent/finalhyphendemerits 和 `\\[glue]` 送入当前 TeX token/glue/断行路径，不能继续由 `paragraph-layout.js` 对非 justify 段落直接绕过断行器。仅参数项在同一步接入：E327 `centering`、E534 `raggedleft`、E535 `raggedright` 只改声明参数；E486 `sloppypar` 只改断行容差；E263 `samepage` 只改分页 penalty；E675 `center*` 和 E807 `tightcenter` 只在第 1 步的真实定义完全匹配时分别投影 centering 和指定 topsep，定义不符立即 opaque。E540 `spacing`、E578 `doublespace` 只把实际包定义产生的局部 baselineskip 及已知 display skip 接入现有 profile，不实现 float/footnote 的全套 setspace 内部规则。英文长词与连字、中文标点禁则、CJK–Latin 当前段落断行都要用真实 XeLaTeX PDF 比较逐行文本、左右缘、baseline、块高和环境前后 glue；补测环境结束恢复、局部文字/公式编辑、samepage 可断与不可断边界，以及超过一页时不把 samepage 当原子盒。

5. **只为 E066 `minipage` 增加常见原子行盒，不顺带实现其它盒环境。** 范围限于现有 text-environment 容器、`apps/web/src/typesetting/paragraph-layout.js`、`apps/web/src/editor/typeset-pagination.js`、`apps/web/pages.css` 和 minipage 聚焦测试。按内核参数顺序读取 `[outer-pos][height][inner-pos]{width}`，安全求值绝对尺寸及当前 `\textwidth`/`\linewidth`/`\columnwidth` 的常见比例；内部建立独立 linewidth、list depth、parindent、parskip、font、baselineskip 和 penalty 作用域，输出按基线对齐且不在预览中拆分的盒子。保留文字、行内/展示公式和已支持子环境的局部编辑；脚注收集、复杂嵌套、无法求值尺寸或高度语义不完整时整个 minipage opaque。E602 `minipage*`、E814 `varwidth`、E429 `lrbox` 仍严格 Raw/Source，不共享名称推断、不模拟 varwidth 收缩或 lrbox 寄存器。英文、中文、CJK–Latin 混排短/长内容用真实 XeLaTeX PDF 比较内部断行、baseline、盒宽高和相邻正文位置；局部改字/公式后重测稳定性，超高或复杂跨页情形只明确交给 XeLaTeX，不伪造浏览器分页。

6. **复用现有表格源码投影，补齐 E021 `tabular`、E257 `tabular*` 的常见最小布局，尤其修正 p 列 linewidth。** 范围限于 `apps/web/latex/tables.mjs`、`apps/web/latex/tabularx.mjs`、`apps/web/latex/tblr.mjs`、`apps/web/src/editor/latex-codec.js`、`apps/web/src/editor/source-sync.js`、`apps/web/src/main.js`、表格段落布局/CSS 和现有 table/source 浏览器测试。不要继续扩展 `tables.mjs` 的物理行切分与整表 canonical 重写；用 `tabularx.mjs` 已有的平衡 `&`/`\\` 扫描、单元格范围和 `tblr.mjs` 的 `importSourceTable()`/`serializeSourceTable()` 保护未编辑字节。常见安全子集保留自然宽 `l/c/r`、段落宽 `p{...}`、可求值的 tabular* 总宽/`\extracolsep{\fill}`、`[t/c/b]`、`\tabcolsep`、`\arraystretch`、现有 rule/`@{}` 外观及字体/skip/penalty；`m/b`、复杂 `>/<!` 材料、自定义列或不能确认的装饰不猜测，必要时整表 opaque。p 列必须把扣除列间距、rule 和 wrapper 后的实际内容宽度作为当前 `\linewidth` 交给同一 TeX 段落断行器，嵌套 minipage/tabular 也继承正确局部宽度；自然宽列不得被统一 CSS 100% 强行换行。tabular/tabular* 继续作为原子盒，复杂跨页由 XeLaTeX 最终输出，不新增拆表例程。英文、中文、CJK–Latin 混排的多行 p 单元格、行内公式和 tabular* 用真实 XeLaTeX PDF 比较逐行文本、baseline、行高、单元格/表格 bbox、rule 和相对正文基线；编辑一个单元格后其它源码、列宽和邻近行盒保持稳定。

7. **figure/table 只是现有编辑 UI 的常见例外，不实现完整浮动体输出例程。** 覆盖 E034 `figure`、E162 `figure*`、E054 `table`、E228 `table*`，范围限于 `apps/web/latex/images.mjs`、`apps/web/latex/table-floats.mjs`、现有 figure/table NodeView、必要的段落布局/分页文件及 `tests/figures.test.mjs`、`tests/source-figures.cjs`、`tests/table-floats.test.mjs`、`tests/table-float-attrs.test.mjs`、`tests/source-table-floats.cjs`。`figureParts()`、`serializeSourceFigure()`、`parseTableFloat()`、`serializeSourceFloat()` 已能局部补丁 path、width、caption、label、placement、alignment、arraystretch 等属性，应保留这些能力及复杂正文 Raw 保护，只补当前 UI 已支持内容中的 indent、skip、font、baselineskip、caption 断行和已知 penalty 参数。不得新建 deferred queue、同类排序、float fractions、float page 或双栏 starred 输出算法；预览只承诺源位置附近及现有局部行盒，复杂跨页、延迟和最终页位由导出的 XeLaTeX 处理，不能宣称页号一致。测试选择无队列歧义的单个常见 figure/table，分别用英文、中文、CJK–Latin 混排 caption/正文比较真实 XeLaTeX PDF 的局部断行、baseline、高度和可比较的盒位置；caption/label/placement/公式/文字局部编辑、undo 和 Source 同步后不得退化。多浮动体排队、跨栏放置及不能安全解析的包装只做原样保留与明确降级，不设视觉对齐断言。

8. **颜色只保留现有常见外观和局部行盒参数，不建立完整 color/xcolor/colortbl 引擎。** 覆盖 P015、P011、P065、P337、P338、P1068、P185、P283、P119、P267、P605、P606 与 E400，范围限于 `apps/web/latex/packages.mjs`、`apps/web/latex/inline.mjs`、`apps/web/src/editor/latex-codec.js`、现有 `table-styles.mjs`/表格投影及聚焦测试，不新建通用 `colors.mjs`。包声明读取只保存原名、原始选项和顺序，供现有 textStyle/Table 外观判断；继续支持当前可安全表示的常见 HTML 前景/背景色及已有表格样式，导出优先保留原命令，不把未编辑规范全局 HTML 化。dvipsnames/svgnames/x11names 只影响已有投影确实认识的颜色，不复制色表；P1068 的 usenames 不开启 dvipsnames，P185 的 hyperref 不擅自加载 hyperref，P283 的旧式命名命令没有安全支持时 opaque。带 table 的四个组合只接现有常见行/列/单元格背景、rule 外观及 arraystretch、font、baselineskip、p 列 linewidth 等行盒参数，不实现 `\rowcolors` 全状态机、完整 overhang/绘制顺序或 option clash 通用求解。E400 只在颜色规范已由现有路径支持时建立局部分组，退出恢复；其它模型整体 Raw。每个 P ID 都验证原声明和组合不丢失；支持的三语言样本用真实 XeLaTeX PDF 比较文字行坐标及非抗锯齿内部像素，未支持形式执行共用 opaque 保真、诊断及权威占位验收。

9. **把剩余罕见环境及 pdfrender/xxcolor 固定为显式 opaque 范围，不为凑视觉支持部分解析。** 本步原则上只补 `blocks.mjs` 的保守分派（若现有 Raw 已正确则不改生产代码）、Raw 测试和真实定义 fixture。环境项为 E272 `list`、E495 `trivlist`、E135 `verse`、E393 `altverse`、E477 `patverse`、E106 `picture`、E382 `fullwidth`、E429 `lrbox`、E814 `varwidth`、E602 `minipage*`、E719 `fullpage`、E513 `doubleline`、E672 `blue`、E721 `green`、E759 `orange`、E782 `red`、E820 `yellow`；包项为 P964 `pdfrender`、P1073 `xxcolor`。其中 E675/E807 定义不匹配时也走同一回退。完整环境或受影响命令必须作为保护单位，禁止只抽取其中一段文字形成“半排版”；Document 区域仅显示 `Not rendered`。验证导入→导出逐字固定点、CRLF/注释/嵌套边界、Source 编辑和再次导入稳定、Raw 标记、权威几何及相邻分页；保留全部 ID。

10. **最后做 56 项覆盖和组合回归，不把窄边界重新扩大。** 原则上只改聚焦 fixture/测试，发现缺陷回到最早拥有该行为的步骤修根因。逐项对照 `02-work-breakdown.md` 的 14 个 P ID 和 42 个 E ID，确认每项恰有“常见最小编辑布局 / 仅参数 / opaque”结论及对应测试。组合至少覆盖列表+quote+center、minipage+p 列 tabular、figure/table+局部 caption/表格参数、现有常见颜色+表格，以及 opaque 邻接可编辑段落；所有可编辑组合都跑英文、中文、CJK–Latin 混排，检查当前段落断行、baseline、行高/块高、环境边界及局部编辑后稳定性。真实 XeLaTeX PDF 比较沿用 `tests/compare-wrap-pdf.mjs` 的文本/页码一致、宽度和左缘误差小于 1px、相对 baseline 误差小于 0.5px 门槛，但 figure/table 不拿被本方案排除的队列页位作断言，opaque 执行共用的权威几何与分页断言。始终复跑 article 及相关实际 documentclass 的文字、行内公式、展示公式、undo、Document/分片 Source 同步；不新增 UI，不改 LuaLaTeX。

## Agent 执行要求

- 严格按上述编号顺序把每一步再拆成可验证的小任务；完成一个子任务立即运行其聚焦单测、源码往返、浏览器编辑测试，以及该分类要求的真实 XeLaTeX PDF 对比，保存实际命令与结果。存在失败、已知缺陷、未解释差异或仅为“暂时跳过”的断言时，不得进入下一步，也不得放宽阈值、删除用例或把 Raw 称为已排版来通过。
- 每次改动只触及当前步骤列出的生产文件和对应测试/fixture；不得顺手重构、增加 UI、增加未要求的依赖、改动 LuaLaTeX 或处理其它审计块。发现跨步骤问题先回到拥有该行为的最早步骤修根因，再重跑其后全部相关验证。
- 常见最小编辑布局必须完成所承诺安全子集的解析、渲染、段落/盒参数、序列化和 Source 局部编辑链路；仅参数项只验证明确列出的参数、作用域恢复和受影响行盒，不得宣称完整环境/宏包语义；opaque 验证字节保真、明确状态及 XeLaTeX 权威占位。三者不得互相冒充验收结果。
- 每个含可编辑文字的步骤都要验证英文、中文和 CJK–Latin 混排的当前段落断行、baseline、高度和至少一个环境边界或局部分页情形，并在局部编辑后重测；始终运行现有 article 文字、行内公式、展示公式、撤销/Source 同步回归，在本步骤实际涉及的其它 documentclass 中确认同等编辑能力。原有可编辑节点不得退化为 Raw。
- 56 个原 ID 一个不能少，但也不得借“完整工作流”恢复被本方案明确排除的完整 list/trivlist、verse、varwidth/lrbox/picture/fullwidth、float 输出例程、xcolor/colortbl、pdfrender 或 xxcolor 复刻。完成本块后重新阅读 `docs/xelatex-documentclass-audit/workflow.md`，核对顺序、真实 XeLaTeX、中英文/混排、无新增 UI 和单块纪律；最终 diff 只包含本步骤允许的实现与测试文件，不混入无关修改。
