# 逐步修复方案

实施基线固定为 PR **#56** 当前 head：`8f1a5f377d7048fdc6f500ebef473f60c3e3edc4`。不得回退 PR #50/#56 已完成的 ctex 声明、中文排版、目录数据、数学、CircuiTikZ、表格和保存保真能力。所有仓库路径均相对于仓库根目录；`D:\jeffg\Documents\大一\课程文件\普物实验二` 下的 `.tex` 只作为只读复现输入，不得修改原文件。

“修复”必须同时满足 XeLaTeX 语义、浏览器实际渲染和源码往返安全。不得仅凭 `computedStyle`、`document.fonts.check()` 或一张截图判定成功；现有 `test:regression` 全部通过但漏掉了本方案的缺陷，因此必须补足真实字体、真实 caption、真实页式和分页几何断言。

## 步骤 1：建立 PR #56 的独立失败基线，不改生产逻辑

**目标**：把节标题字体、节标题对齐、caption 数学、caption 多行/丢失、页码位置和目录整页搬移分别变成可重复的测试，避免不同文档类和页式互相混淆。

**允许修改范围**：只新增 `tests/fixtures/chinese/` 下的最小 fixture、`tests/pr56-*.test.mjs`、`tests/pr56-*.browser.cjs` 及必要的测试运行脚本；允许在 `package.json` 增加独立复现命令，并在后续步骤把已修复用例纳入 `tests/chinese-regression.mjs`。不得修改任何生产文件。

**最小修改方式**：

1. 固定使用现有 TeX Live 2025/XeLaTeX 对照环境。为 `article+\usepackage[UTF8]{ctex}`、`ctexart`、显式 `heading=true/false`、`scheme=plain` 分别生成标题坐标、实际嵌入字体和页码坐标；不能用 ctexart 的居中/headings 规则推导标准 article 的行为。
2. 标题浏览器基线不得再只检查父节点 `font-family`。使用 CDP `CSS.getPlatformFontsForNode` 或等价能力记录实际 `familyName/postScriptName/isCustomFont/glyphCount`，并分别记录中文编号和标题文字；同时保留 XeLaTeX `pdffonts` 与 PDF 坐标作为预期来源。
3. 建立字体延迟响应用例：测试代码不得主动调用 `document.fonts.load()` 替生产代码加载字体。分别覆盖 Regular/Bold、字体加载前后的度量失效和分页稳定；现有 `chinese-heading-face-browser.cjs` 的主动加载只能作为辅助诊断，不能作为通过条件。
4. 从真实文档提取最小 caption fixture：
   - Fano 文档的栅格图 caption：多个 `$...$`、`R_1`、`C_2`、`\mu\mathrm{F}`、`\mathcal{PT}`；
   - 实验 23/光信息处理的 TikZ caption：源码跨行、嵌套数学 braces、`a\times b\times c`、`\rho_a`；
   - 空 caption、纯文本、caption 在图片前/后、星号 caption、subfigure/wrapfigure；
   - 源码软换行、自动视觉换行、显式 `\\`/`\newline` 三种不同语义。
5. 每个 caption 基线分别记录：导入节点类型、caption 属性是否保留、公式节点/原始 `$` 的可见情况、行盒坐标、导出文本及二次导入结果。必须将“公式不渲染”和“TikZ caption 变成 `null` 并丢失”作为两个独立失败，不得合并成一个截图断言。
6. 页式基线至少覆盖 plain、headings、empty、fancyhdr、one/twoside、奇偶页、`\maketitle`、`\thispagestyle` 和重复 `\pagestyle` 的最后声明优先。普通样本应复现右上页码；DVD/论文模板中显式 `\fancyhead[RO,LE]{\thepage}` 的外侧页眉页码必须记录为正确行为，不能误报。
7. 目录基线包含：短目录留在标题后的当前页；高度“能放进空白页但放不进当前页剩余空间”的中等目录；真正跨多页的长目录；刚好越界；长条目换行；目录标题与首条目。除浏览器场景外，直接对分页规划器输入受控几何，稳定触发“整个 TOC virtual block 被搬到下一页”的分支。
8. 当前回归必须保持原有结果。新增复现命令在步骤 1 只允许因上述目标缺陷失败；每修完一项就把对应用例转入常规回归，最终不得保留 expected-failure 或被跳过的目标用例。

**验收**：每个目标缺陷都有确定、独立、可重复的失败证据；XeLaTeX 预期和浏览器实际值均可机器读取；生产代码零改动，外部测试文档零改动。

## 步骤 2：修正 heading 默认语义和标准 article 的 section 对齐

**目标**：修复标准 `article+ctex` 被错误当成 ctex 标题模式的问题，使其 section 默认靠左；同时保留 `ctexart` 和显式 `heading=true` 的居中标题，不做全局左对齐。

**允许修改范围**：仅 `apps/web/latex/chinese-profile.mjs` 的 heading 默认值/优先级解析，`tests/chinese-profile.test.mjs`、`tests/chinese-heading-browser.cjs` 和步骤 1 的标题对齐测试。不得修改 decoration、CSS、字体文件、分页或 caption。

**最小修改方式**：

1. 修正当前 `chinese-profile.mjs` 中由 `scheme === 'chinese'` 回推 `heading=true` 的逻辑。默认 heading 必须区分“ctex 文档类”和“标准类加载 ctex 宏包”：前者采用 ctex 标题格式，后者默认沿用标准类标题格式。
2. `scheme` 只负责中文方案及名称等自身语义，不得隐式改变标题对齐。documentclass/package options 和后续 `\ctexset` 的显式 `heading=true/false` 仍按源码顺序覆盖；class option 与 preamble 后改设置若存在 XeLaTeX 时序差异，必须分别对照，不得自行合并。
3. 标准 `article+ctex` 默认 section 不再输出 `data-heading-style=true`、居中变量和 Hei 标题模式；由标准标题路径产生左对齐。`ctexart` 与显式 `heading=true` 继续使用 ctex article section 的居中格式。
4. 保留 part/chapter/subsection/subsubsection、编号、afterindent、用户 format 覆盖的现有行为。本步不改这些组件，也不把 section 的 `align:'center'` 默认常量全局改成 left。
5. 修正测试中把所有中文 section 都写成 center 的错误预期；新增标准 article 左对齐、ctexart 居中、显式 heading=true 居中、显式 heading=false 的 XeLaTeX 对照，以及普通英文 article 零变化断言。

**验收**：标准 `article+ctex` 的 section 编号和文字从版心左侧按 XeLaTeX 坐标开始；ctexart/显式 heading=true 仍居中；data 属性、computed `text-align` 和 XeLaTeX 三者一致，原中文/英文标题回归全部通过。

## 步骤 3：修复标题内联 token 的实际 CJK 字体与自动加载

**目标**：消除“父标题声明 Hei、内部逐字 span 仍内联指定 Song”的字体分流，确保标题实际字形符合步骤 1 的 XeLaTeX 字体证据，并确保无需测试手工加载就能得到稳定字体。

**允许修改范围**：`apps/web/src/typesetting/paragraph-layout.js` 的标题 token 字体选择，必要时最小修改 `apps/web/src/editor/paper-behavior.js` 向标题布局传递已解析字体、`apps/web/latex/typeset-layout.mjs` 的字体字段传递，以及 `apps/web/src/editor/typeset-pagination.js` 的字体加载后失效/重测回调；修改 `tests/chinese-heading-face-browser.cjs`、步骤 1 字体测试并纳入 `tests/chinese-regression.mjs`。现有 FandolHei Regular/Bold 文件和 `@font-face` 已确认存在且 weight 匹配，本步不得重写它们，也不得修改对齐 CSS。

**最小修改方式**：

1. 标题布局生成逐字/标点 span 时，必须消费当前标题的 resolved CJK face，而不是始终使用正文全局 `cjkFont`。内联 `font-family` 与父标题声明必须一致；编号、中文文字、标点和用户格式切换分别检查。
2. 标准 `article+ctex` 的默认标准粗体标题按 XeLaTeX 实际字体验收；Fandol fontset 下不得为了迎合“黑体”字面描述而擅自改成 Hei。`ctexart`/显式 `heading=true` 的 Hei 路径必须使用实际 FandolHei Bold，显式 `\songti` 等用户覆盖继续使用对应字体。
3. 以步骤 1 的 `pdffonts` 为每类 fixture 的字体真值。浏览器断言实际 `postScriptName` 和中文字形 `glyphCount`，不能仅断言父节点 family 字符串包含 FandolHei，也不能把成功加载但未被标题使用视为通过。
4. 字体尚未加载时允许短暂 fallback，但不得把 fallback 宽度永久缓存。字体请求应由真实样式自动触发；`loadingdone`/既有 fonts ready 流程只使受影响度量缓存失效并重跑现有布局，分页稳定后不得持续跳动。
5. 增加 Regular/Bold、延迟字体响应、首次导入、二次导入、zoom/resize 和标题编辑测试。普通英文标题、正文 CJK 字体、`fontset=none` 和用户自定义字体不得被本步改写。

**验收**：无测试侧手工 `fonts.load()` 时，标题仍自动加载并使用 XeLaTeX 对应实际字体；稳定状态无 Song/Hei 错用、无系统 serif 替代、无合成粗体冒充目标字体；加载前后页码和标题位置最终稳定，相关旧测试与新增测试全部通过。

## 步骤 4：先修 figure/TikZ 多行 caption 的导入与往返数据安全

**目标**：在增加数学显示之前，先消除多行或嵌套 braces caption 被窄正则丢弃的问题，保证任何结构化编辑都不会比 Raw 节点更不安全。

**允许修改范围**：仅 `apps/web/latex/images.mjs` 的 caption/label 提取和移除范围、必要的完整往返保护，`tests/figures.test.mjs` 与步骤 1 的导入/导出测试。不得修改 NodeView、数学渲染、表格、分页或 TikZ 绘制逻辑。

**最小修改方式**：

1. 将 TikZ figure、栅格 fallback、wrapfigure、subfigure 和子图组中 `\caption(\*)?\{[^{}\r\n]*\}` 一类窄正则统一替换为现有平衡 group/source-structure 扫描。支持源换行、嵌套 braces、数学、注释和可选短标题，不执行任意 TeX 宏。
2. `tikzSourceFrom` 不再用正则猜测 caption 范围；从扫描得到的准确 command/group range 移除 caption 和 label，保留 TikZ 本体、其他命令、注释和原始 EOL。caption 在图前/图后、空 caption、星号 caption 均保持位置与编号语义。
3. 结构化 image/subfigures 返回前增加“序列化→重解析→caption/label/tikzSource 一致”的保护；无法完整表示的输入必须整体保留 Raw，禁止出现 `caption:null` 后仍导出结构化节点并静默丢源码。
4. 保持 Fano 五个数学栅格 caption 的原始字节和混合 EOL；不得借统一解析重排 figure 内其他命令。对 malformed、未闭合 group 和未知嵌套环境继续安全降级 Raw。
5. 逐一加入实验 23 与光信息处理中两个多行 TikZ caption 的独立往返断言，特别检查 `$a\times b\times c$`、`$\rho_a$`、`\rho_b` 和源换行均未丢失。

**验收**：所有目标 figure 导入后 caption 非空且等于原始参数内容，导出及二次导入逐字节/语义符合既有保真约定；TikZ 绘图源码不丢 caption 之外的内容；无法安全结构化的样本保持 Raw 且往返无损。

## 步骤 5：为图片、子图和表格 caption 接入安全的行内数学预览

**目标**：在保持 caption 原始 LaTeX 字符串为编辑/导出真值的前提下，渲染其中的行内公式，不再把 `$R_1$`、`$\mathcal{PT}$` 等直接显示为字面源码。

**允许修改范围**：新增一个小型 `apps/web/src/editor/caption-preview.js` 或等价共享模块；最小修改 `apps/web/src/editor/image-node.js`、`apps/web/src/editor/paper-behavior.js` 的 caption 创建/更新，必要时仅从 `apps/web/src/editor/math-node.js` 导出/复用现有静态数学渲染能力；可修改 caption 局部 CSS 和步骤 1/本步测试。不得改变 ProseMirror caption attribute/schema，不得把 MathNode 强塞进 block atom，不得修改导出器、表格加行或分页算法。

**最小修改方式**：

1. 共享预览解析器只识别 caption 所需的文本、`$...$` 与 `\(...\)` 行内数学片段，正确处理 escaped `\$`、嵌套 braces 和多个公式；未知命令保留为安全文本，不通过 `innerHTML` 注入源码。
2. 文本片段使用文本节点，数学片段复用现有 MathLive/数学静态渲染。普通文本、空 caption、编号、中文 caption 名称和 label 的 DOM 结构保持稳定；figure、subfigure、子图组和 table caption 共用同一预览实现。
3. 原始 caption 字符串仍是唯一编辑和序列化来源。编辑焦点进入时可显示原始源码编辑层，blur 后再生成格式化预览；不得从含 MathLive 的预览 `textContent` 反推 LaTeX，不得因聚焦/失焦丢失 `$`、braces 或反斜杠。
4. 保留现有 Enter/选择/ribbon 行为和 table caption widget 的稳定 key、epoch、DOM 身份。公式变化只更新预览内容，不重建无关表格或图片节点。
5. 测试覆盖纯文本、空 caption、单/多个公式、`\(...\)`、`R_{1}`、`\mu\mathrm{F}`、`\mathcal{PT}`、escaped dollar、非法未闭合数学，以及编辑后 blur、撤销/重做、导出和二次导入。Raw table/figure 继续保持原样，不在本步扩大导入能力。

**验收**：Fano 的真实图片 caption 中所有公式均以数学形式显示且无原始 `$...$` 残留，文本与公式顺序正确；编辑和导出仍得到原始 LaTeX；普通 caption 外观与既有 table caption 100 次加行生命周期测试无回归。

## 步骤 6：按渲染后内容修复 caption 自动多行、源码换行和显式换行

**目标**：修复当前用原始 LaTeX 字符串 canvas 宽度决定 single/multi 的错误测量，使含公式 caption、长 caption 和显式换行都按真实渲染结果布局。

**允许修改范围**：仅步骤 5 的共享 caption 预览模块、`image-node.js` 与 `paper-behavior.js` 的 caption 测量/更新、caption 局部 CSS 和对应浏览器/XeLaTeX 测试。不得修改 `paragraph-layout.js`、`optimum-paragraph.mjs`、通用分页器、图片/表格 schema 或加行命令。

**最小修改方式**：

1. 明确区分三种输入：普通源码换行按 TeX 软空白折叠；自动多行由可用宽度和渲染内容决定；显式 `\\`/`\newline` 生成真实换行。不得把源码中的每个换行都强制显示为 `<br>`，也不得继续显示字面 `\\`。
2. single/multi 判定改用渲染后 DOM 的实际内容宽度、label 宽度、column gap 和可用宽度，不再把 `$C_2=0.8\,\mu\mathrm{F}$` 的源码长度当视觉宽度。数学字体和 CJK 字体加载完成后再作最终测量。
3. 单行 caption 与多行 caption 的对齐、label 悬挂、后续行起始位置和上下 skip 按 XeLaTeX/caption 当前配置对照；不得用一个全局 `text-align:center` 让多行文本每行都居中，也不能改变既有 caption separator。
4. 保留现有 requestAnimationFrame 合并、epoch 和 stale callback 防护。测量与 DOM 写入分帧/分阶段执行，公式更新、resize、zoom、图片宽度变化和表格列宽变化后重新测量，但不能形成 ResizeObserver/layout 循环。
5. 覆盖短文本、长中文、长公式、文本与多个公式混合、源码跨行、显式换行、空 caption、caption 在图前/后、subfigure、table、窄栏和跨页场景。逐项记录行盒、caption 总高度和后续节点位置。

**验收**：源码软换行不错误强制换行，显式换行准确生效，自动多行无溢出/重叠/页缝穿透；single/multi 与实际视觉宽度一致，数学和字体加载后高度稳定；caption 内容、DOM 生命周期和导出往返继续通过。

## 步骤 7：区分标准类与 ctex 类页式，修正页码位置及声明优先级

**目标**：普通 `article+ctex` 恢复 plain 页式的页脚居中页码，同时保留 ctex 类/显式 heading=true 的 headings 页眉页码和用户 fancyhdr 设置。

**允许修改范围**：`apps/web/latex/typeset-layout.mjs` 的 pageStyle 默认值与显式声明解析、必要时 `apps/web/latex/chinese-profile.mjs` 只复用步骤 2 的 heading 事实、`apps/web/src/editor/page-furniture.mjs` 的同一声明优先级，以及 `tests/chinese-layout-profile.test.mjs`、`tests/page-furniture.test.mjs` 和页式浏览器测试。只有在坐标测试证明 CSS 本身仍有差异时，才允许最小修改 `apps/web/pages.css` 的 page-number 页式规则；不得删除 headings 的右上/外侧规则，不得改 TOC 或正文布局。

**最小修改方式**：

1. 修正当前凡 `scheme=chinese` 就默认 `headings` 的逻辑。标准 article/book/report 加载 ctex 宏包且未启用 heading 时沿用标准类 plain；ctex 文档类或显式 heading=true 才采用相应 ctex headings 默认。
2. `data-page-style` 继续由现有分页链路写入；plain 使用既有页脚居中，headings 按单面/双面及奇偶页放置，empty 不显示页码。不得为了当前样本把所有页码硬编码到底部居中。
3. 统一 `typeset-layout.mjs` 与 `page-furniture.mjs` 对多个 `\pagestyle` 的解析顺序，确保源码中最后一个有效声明优先；显式 `\pagestyle` 必须覆盖中文默认值，`scheme=plain` 不被 ctex 默认覆盖。
4. 保留 fancyhdr 十二槽位和 `\thispagestyle` 单页覆盖。DVD/论文模板中的 `\fancyhead[RO,LE]{\thepage}` 应在相应奇偶页外侧页眉显示，firstpage 的 fancy 空设置应抑制默认页码；这些不是本步要“修掉”的右上页码。
5. 为 plain/headings/empty、one/twoside、奇偶页、front/main/back matter、chapter 首页、`\maketitle`、显式最后声明和 fancy 混合场景建立页码坐标断言。

**验收**：实验 26、实验 23、光信息处理和 Fano 等未声明 fancy 的标准 article 样本均在页脚居中显示页码，不再跑到右上；ctex 类/headings 与 fancy 样本仍符合 XeLaTeX；页式单测、序列化测试和浏览器坐标测试全部通过。

## 步骤 8：把 TOC 分页从整块平移改为标题/条目级分页

**目标**：`\tableofcontents` 不再因为当前页剩余空间不足而整体搬到下一页；目录可利用当前页剩余空间，并在条目边界稳定跨页，同时保持目录页码映射和既有外观。

**允许修改范围**：`apps/web/src/editor/references.js` 仅为现有 TOC NodeView 暴露标题/条目测量接口，`apps/web/src/editor/typeset-pagination.js` 的 TOC 子项几何和视觉偏移，`apps/web/latex/typeset-layout.mjs` 中必要的 TOC 分页规划分支，以及 `tests/toc-page-browser.cjs`、`tests/toc-layout-browser.cjs` 和步骤 1 分页测试。若确需视觉间距补偿，只允许修改 `pages.css` 的 TOC 分页局部规则。不得改变 TOC atom/schema、toc-model、编号、点线、正文标题或 optimum-fit。

**最小修改方式**：

1. 不再把整个 `.toc-block` 仅压成一个 virtual block。复用同一 NodeView 内真实 `.toc-title` 和 `.toc-entry` 的矩形，为分页规划器提供按源码顺序排列的子项几何和条目边界。
2. `\tableofcontents` 自身不产生分页符。当前页至少能容纳目录标题和首条目时，从当前页开始；空间不足时只移动标题与首条目这一最小单元，不能把全部条目一起搬走。显式 `\newpage`/chapter 等既有 forceBreak 仍优先。
3. 后续条目按页剩余高度逐项放置，跨页只移动需要移动的条目并生成对应视觉间距/偏移；任何条目不得落入页缝、页眉页脚区或被 sheet 裁切。目录标题与首条目保持同页。
4. 长条目换行、条目恰好越界、单条目异常超高和真正多页目录必须有确定行为，不得无限重排或退回整块移动。必要时为异常超高条目提供保守降级，但不能丢条目或改变文本。
5. 分页后仍按 `data-heading-position`/源码锚点解析页码；TOC 自身导致后续标题页码变化时沿用现有多轮重测直至稳定，设置最大轮次诊断。字体加载、caption 高度变化、zoom/resize 后目录分页和页码同时收敛。
6. 保留滚动位置、focus 和局部更新。短目录、多页目录、目录位于文档中部、显式分页前后的目录均运行回归，普通非 TOC atom 的分页路径不得改变。

**验收**：算法级受控几何和浏览器中等目录均证明不再整块后移；短目录与 `\maketitle` 后正文按 XeLaTeX 利用当前页，长目录按条目跨页，标题不孤立、页码正确、无页缝穿透；原 TOC 数据、布局和页码映射测试全部通过。

## 步骤 9：执行真实文档与全量组合回归，清除临时绕行

**目标**：确认各步组合后仍满足用户场景和源码安全，而不是每个局部测试各自通过；完成完整构建、交互、排版和往返交付。

**允许修改范围**：只修改前面步骤已经涉及的文件和测试；若发现新问题，回到所属最小步骤修复，不在总验收阶段扩大重写或增加新功能。

**最小修改方式**：

1. 运行 `npm run build`、`npm run test:chinese`、`npm run test:regression`，以及新增 PR #56 测试、figures、page-furniture、TOC、caption/table 生命周期、字体延迟、分页幂等和原项目相关测试。不得遗漏当前未默认纳入 regression 的 heading-face 用例。
2. 对 `普物实验二` 下全部七个只读 `.tex` 逐一执行导入→渲染→导出→二次导入；记录节点类型、caption 保真、公式数量、页式、页码坐标、TOC 条目和分页结果。原文件不覆盖，导出到测试临时目录。
3. 对用户重点场景做浏览器实际验收：标准 article section 左对齐且实际字体正确；ctexart/heading=true 仍居中且 Hei 正确加载；Fano 图片 caption 数学正常；实验 23/光信息处理多行 TikZ caption 不丢失；普通样本页脚居中；DVD fancy 页码保持源码语义；目录不整体后移且多页稳定。
4. 做组合回归：标准类/ctex 类 × heading 默认/显式覆盖 × plain/headings/empty/fancy × 短/中/长目录 × 纯文本/数学/软换行/显式换行 caption × 字体延迟/resize/zoom。普通英文文档、CircuiTikZ、数学导入、表格加行和既有保存链不得回归。
5. 检查最终 diff 不包含无关格式化、依赖升级、测试手工字体加载替代生产加载、caption 丢源码的结构化降级、全局标题左对齐、全局页码底部居中、TOC 强制 break-before 或分页内核重写。
6. 汇总每步实际改动文件、测试命令、XeLaTeX/浏览器坐标和实际字体结果。任何仍失败或未执行的 fixture 都视为任务未完成，不能降低容差、删除断言或声称全部修复。

**验收**：全量构建和测试无失败、无控制台错误、无未解释坐标或字体差异；所有真实文档渲染与往返满足本方案，最终修改均落在对应步骤范围内。

# 交给执行 Agent 的强制流程（唯一附加 section）

1. **严格按步骤 1→9 顺序执行，每一步都是独立子任务。** 当前步骤的实现、最小测试、XeLaTeX 对照和相关回归全部跑通且没有 BUG 后，才能开始下一步；禁止并行乱改多个步骤，禁止先全部写完再统一调试。步骤 1 的新增用例必须因目标缺陷而失败，这是唯一允许的复现性失败；出现无关失败仍须先排查。
2. **单任务不得修改多余代码。** 每步开始前列出允许文件，结束后核对实际 diff；超出范围的重构、格式化、依赖升级和无关修复一律移出。确需扩大范围时，停止该步并说明技术必要性，不能用静默扩散代替论证。
3. **保持现有数据模型和渲染内核受控。** caption 继续以原始 LaTeX attribute 为真值，TOC 保留 atom 和 toc-model；不得重写 ProseMirror schema、三趟 optimum-fit、数学节点或通用分页器。分页只允许接入 TOC 子项几何和必要的最小规划分支。
4. **先保数据，再做外观。** 步骤 4 的多行 TikZ caption 往返未全部通过前，不得开始数学预览；任何无法安全表示的输入必须保留 Raw，严禁用 `caption:null`、丢注释、丢公式或重排用户源码换取界面渲染成功。
5. **字体测试不得制造假阳性。** 不得由测试主动加载字体后宣称自动加载正常，不得只看父节点 family 或 `document.fonts.check()`；必须检查实际 glyph/PostScript 字体，并区分标准粗体路径和 Hei 标题路径。
6. **不得偷工减料。** 本方案工作量很大，9 步必须全部完成；不得省略 ctex 类与标准类差异、显式 heading/pagestyle、fancy 奇偶页、TikZ/wrap/subfigure、数学 caption、多行测量、目录边界条件、字体加载后重测或真实文档往返。
7. **测试不得造假。** 不得删除失败断言、跳过目标用例、放宽到失去意义的容差、只测默认路径、以肉眼截图代替数值断言，或在尚有失败 fixture 时宣称完成。发现问题就回到所属最小步骤修复，并重跑此前全部相关测试。
8. **每一步留下可核对结果。** 记录改动文件、关键差异、运行的测试、XeLaTeX/浏览器对照和当前状态；下一步开始前再次确认工作区没有本步未解释的变化。
9. **流程必须做完整。** 只有步骤 9 的全量构建、原项目回归、真实文档、组合矩阵和交互稳定性均通过，任务才算完成；时间或上下文不足时保留当前已验证步骤和清晰状态，不得跳过中间步骤直接给最终结论。
10. **每做完一项任务，重新阅读一遍本文件。**
