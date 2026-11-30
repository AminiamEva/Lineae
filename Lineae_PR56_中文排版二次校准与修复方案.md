# 逐步修复方案

实施基线是当前工作树，而不是 PR #56 的原始 HEAD。必须保留现有全部未提交生产修改、测试和 fixture，不得 reset、checkout、回退或覆盖上一轮成果。`D:\jeffg\Documents\大一\课程文件\普物实验二` 下的 `.tex` 只作为只读输入，所有导出均写入测试临时目录。浏览器验收前先运行 `npm run build`，避免把旧 `apps/web/editor.mjs` 当成当前实现。

当前 `npm run test:pr56`、`npm run test:regression` 和七份真实文档的 `npm run test:real` 均已通过，说明本轮问题主要是测试缺少实际字体、行基线和几何断言，而不是上一轮功能全部失效。`npm run test:chinese` 曾在工具的 10 分钟上限处被终止，未取得完整结束状态，后续不得把它记为已通过，也不得仅凭超时认定生产回归。

本方案以相同 TeX Live 2025/XeLaTeX 输入为真值。旧方案把“Fandol fontset”当成了默认，这是不准确的，也是本轮标题字体回归的根源：`FandolSong-Bold` 只适用于显式 `fontset=fandol` 的 fixture——此时标准 `article+ctex` 默认标题以及 `ctexart`/显式 `heading=true` 的默认标题使用 `FandolSong-Bold`。七份真实文档均未写 fontset，`fontset=auto` 在 Windows 上选择 windows fontset，`\bfseries` 映射到 SimHei，故默认标题必须是 Hei 家族（Fano PDF 中 `OAVYHZ+SimHei` 的 26px 标题即证据）。修改标题字体时必须区分显式 `fontset=fandol` 与未声明 fontset 两种情形。Fano 截图中 title 与 TOC 的留白也已与同版本 XeLaTeX 坐标吻合，本方案只锁定它，不缩短正常间距。

## 步骤 1：建立当前工作树的四项视觉基线，不改生产逻辑

**目标**：把标题实际字体、title/TOC 间距、表格中文与数学的同行基线、caption 多行续行位置分别转成可重复的机器断言，区分真实缺陷与已经符合 XeLaTeX 的外观。

**允许修改范围**：只新增 `tests/fixtures/chinese/pr56-visual-*.tex`、对应 expected JSON、`tests/pr56-visual-*.browser.cjs` 和必要的 Node 测试；允许扩展 `tests/pr56-heading.browser.cjs`、`tests/pr56-toc.browser.cjs`、`tests/pr56-caption.browser.cjs`、`tests/table-caption-preview-browser.cjs`、`tests/pr56-real-documents.cjs`，并在 `package.json` 增加独立的 `test:pr56:visual` 命令。不得修改任何生产文件。

**最小修改方式**：

1. 标题新增显式替换式 `format` 最小 fixture：`format=\Large\songti`、`format=\Large\heiti`、`format=\Large\bfseries\songti`、`format=\Large\bfseries\heiti`，并保留现有默认 article、ctexart、heading=true 和显式居中粗体 fixture。每个 fixture 均由 XeLaTeX 记录对齐、字重和实际嵌入字体。
2. 浏览器标题继续使用 CDP `CSS.getPlatformFontsForNode` 或等价能力读取实际 `postScriptName/glyphCount`，不得只读父节点 `font-family`，不得由测试主动 `document.fonts.load()` 制造通过。默认 Song-Bold 与显式 Hei-Bold 应作为现状正确的特征测试；省略 `\bfseries` 的 Song/Hei Regular 且左对齐用例应在当前实现上失败。
3. 新增与 Fano 相同的 12pt、geometry、`\maketitle` 后紧跟 `\tableofcontents` fixture，记录日期、目录标题、首条目录的归一化文字基线坐标。现有参考距离为日期→目录 `56.251pt`、目录→首条 `35.253pt`，浏览器按缩放归一化后允许不超过约 `3pt` 的排版近似误差。
4. 表格直接提取 Fano 的 `arraystretch=0.7`、`booktabs`、`1000欧阻值/$\Omega$` 与纯数字同行场景，并补充 DVD 的上下标数学单元格、实验 26 的相邻数据行。逐单元格记录首行文字基线、行盒高度、数学矩形、规则位置和行顶坐标；不得把中文 ink box 的顶部当成基线。
5. 表格对照组包含纯中文、纯英文数字、CJK `th`、中文/英文/数学混排、多行单元格以及 `arraystretch=0.7/1/1.5`。当前 Fano 混排单元格与纯数字单元格约 `3px` 的同行基线差必须形成失败断言；普通 CSS 行盒与 TeX array strut 的绝对位置差另行记录，不能与相对错位混为一项。
6. caption 在现有 `lineRects` 收集基础上增加坐标断言：自动多行的每个续行左缘应回到 caption 容器左缘，而不是第一行正文列左缘。figure、table、subfigure/子图组分别覆盖，保留数学、源码软换行、显式 `\\`/`\newline`、空 caption 和长纯文本用例。
7. 所有测试先构建再启动浏览器；记录首次导入、二次导入、字体加载完成、zoom/resize 后的稳定结果。步骤 1 只允许已确认的标题替换式 format、表格基线/strut 和 caption 续行用例失败；默认标题与 title/TOC 间距特征测试应通过。

**验收**：四类现象均有独立、可重复的 XeLaTeX/浏览器坐标证据；真实缺陷测试能失败，已正确行为不会被误报；生产代码零改动，外部真实文档零改动。

## 步骤 2：修正替换式标题 format 的 normalfont 与对齐继承语义

**目标**：修复显式 `format` 省略 `\bfseries` 或 `\centering` 时错误继承默认粗体/居中的问题，同时保持当前默认标题的实际字体、对齐和自动加载不变。

**允许修改范围**：仅 `apps/web/latex/chinese-profile.mjs` 的 heading `format` 合成逻辑，以及步骤 1 的标题 fixture、Node/浏览器字体测试和 `tests/chinese-profile.test.mjs`。不得修改 `paragraph-layout.js`、`paper-behavior.js`、`typeset-pagination.js`、标题 CSS、字体文件或分页器。

**最小修改方式**：

1. 按 ctex 实际执行语义处理 `format`：它是默认格式的替换，不是在默认 `\Large\bfseries\centering` 上追加用户命令。应用显式 `format` 前先建立 `\normalfont` 对应的正常字重、正常字形、正常 CJK family 和无默认居中状态，再按源码顺序应用用户声明。
2. `nameformat`、`numberformat`、`titleformat` 继续在 `format` 之后按各自语义叠加；不得把它们的局部覆盖错误升级为整段格式重置。beforeskip、afterskip、indent、afterindent、name 和编号配置不受本步影响。
3. 显式 `\mdseries/\bfseries`、`\upshape/\itshape`、`\songti/\heiti`、`\raggedright/\centering/\raggedleft` 仍由最后有效声明决定。显式 `fontset=fandol` 下 normal family 与 bold family 不得混用；其他 fontset 至少保持原有结果并运行现有字体套件。
4. 未声明 `format` 的默认分支按 fontset 区分：显式 `fontset=fandol` 时标准 article+ctex 保持左对齐 Song-Bold、ctexart/heading=true 保持居中 Song-Bold；未写 fontset（auto→Windows）时上述默认标题均使用 Hei 家族（浏览器内为 FandolHei-Bold，对应 PDF 的 SimHei）；显式居中粗体 `\heiti` 保持 FandolHei-Bold。不得用 Song-Bold 覆盖未声明 fontset 的真实文档。
5. 浏览器分别检查编号与标题文字的实际 glyph、PostScript 名称、字重、对齐和系统 fallback；运行首次导入、编辑、二次导入、延迟字体响应和 resize，确认本步没有破坏现有自动加载与重测。

**验收**：`format=\Large\songti/\heiti` 无 `\bfseries` 时得到 XeLaTeX 对应的 Regular 字体和左对齐，显式粗体/居中仍正确；所有默认标题实际字体与修改前一致，相关 Node、CDP glyph 和延迟加载测试全部通过。

## 步骤 3：锁定 title/TOC 的正常 XeLaTeX 间距，不修改生产样式或分页

**目标**：防止把 Fano 截图中的正常留白误删，同时证明短目录没有 spacer/translate 叠加，长目录的分页补偿仍只在实际跨页处发生。

**允许修改范围**：只修改步骤 1 的 title/TOC fixture、`tests/pr56-toc.browser.cjs`、必要的 TOC 坐标测试和真实文档报告字段。生产修改范围为零；不得修改 `pages.css`、`references.js`、`typeset-pagination.js`、`typeset-layout.mjs` 或 `#document-meta`。

**最小修改方式**：

1. 在同一 fixture 上记录 title、author、date、TOC 标题和首条目的归一化基线，不仅比较元素外框。对约 159% 的截图缩放和浏览器 zoom 先归一化，再与 XeLaTeX 的 `56.251pt`、`35.253pt` 对照。
2. 短目录且所有条目在第一页时，断言每个 `.toc-page-gap` 高度为零、TOC 无正 `translate`，date 前不存在由隐藏 layout command 产生的额外高度。
3. 保留中等、长、remainder、wrap 目录测试。仅在条目实际跨页时允许对应条目前的 spacer 获得高度；标题与首条目保持同页，后续块不得重复累计 `naturalGap`。
4. 连续重排、字体延迟加载、zoom/resize 和二次导入后，间距与分页结果必须收敛。不得通过缩小 `.toc-block` margin、`.toc-title` margin 或 `#document-meta` gap 让截图“更紧凑”。
5. 将 Fano 的标题/TOC 坐标加入真实文档报告，使以后能区分正常 LaTeX 垂直节奏与分页回归。

**验收**：title/TOC 坐标与 XeLaTeX 在既定容差内，短目录零补偿、长目录补偿位置正确，原 TOC 条目、页码和分页测试全部通过；本步 diff 不含生产文件。

## 步骤 4：修复表格混排单元格的同行首基线错位

**目标**：消除 MathLive 撑高行盒后，`vertical-align:top` 导致中文/数学单元格与同行纯文本数字产生约 `3px` 基线差的问题；不通过移动中文字体或修改列宽掩盖。

**允许修改范围**：仅 `apps/web/pages.css` 的文档表格 `td/th` 垂直对齐规则，以及步骤 1 的表格基线浏览器测试。不得修改 CJK decoration、字体度量、MathLive、表格 schema、列宽、booktabs padding、arraystretch 数值传递或分页器。

**最小修改方式**：

1. 在 `.document-page .ProseMirror` 的排版表格作用域内，让 `td/th` 使用与 LaTeX array 行盒一致的首行 baseline 对齐，不再沿用编辑表格通用的 `vertical-align:top`。不要全局改变非排版编辑器或其他 UI 表格。
2. 以步骤 1 的 Range/行盒坐标为准，对同一 `tr` 的纯中文、纯英文数字、CJK header 和含 MathLive 单元格比较首基线；允许不超过 `1px` 的归一化误差，不能再让数学单元格独立形成更高行盒后把其他单元格顶到另一条基线。
3. 覆盖 Fano 的 `1000欧阻值/$\Omega$`、DVD 的上下标数学、实验 26 的纯文本数据行，以及 `arraystretch=0.7/1/1.5`。验证切换倍率不会重新引入相对错位。
4. 多行单元格只要求首行基线按 array 语义对齐，后续行不得重叠；本步不顺便实现尚未支持的 `p/m/b` 列垂直语义，也不把所有单元格改成 `middle`。
5. 运行 table caption 生命周期、100 次加行、列宽、booktabs、longtable 和分页选择测试，确认 baseline 改动没有重建 widget、改变水平布局或引发滚动跳动。

**验收**：所有目标同行的首基线一致，Fano 的约 `3px` 相对错位归零，纯文本与 CJK header 不回归，数学、中文、列宽和表格交互保持正常；若仍有统一的整体 strut 偏差，交给步骤 5，不在本步添加中文专用位移。

## 步骤 5：校准表格 array strut 的绝对位置和规则间距

**目标**：在同行基线已经一致后，消除普通 CSS ascent 与 TeX `0.7\baselineskip` array strut 之间仍存在的整体绝对位置差，并确保普通 table float、atomic tabular、longtable 和 `th` 使用同一套行高语义。

**允许修改范围**：仅 `apps/web/src/editor/typeset-pagination.js` 现有表格 strut/baselineAdjust 计算和生成规则，以及步骤 1 的表格几何测试、现有 table pagination/reflow/idempotency 测试。除非测试证明步骤 4 的选择器遗漏，否则不得再改 CSS；不得修改通用段落分页、表格加行、列模型、字体或数学组件。

**最小修改方式**：

1. 扩展现有只从第一个 `td p` 取样、只写 `td` 选择器的实现，使普通 table float、atomic tabular、longtable 的 `td/th` 都进入同一 strut 计算。保留 longtable section 的 `baselineAdjust` 与可见行几何一致，不得只修屏幕可见表格而破坏分页副本。
2. 每行仍以 TeX 的共同 array strut 为目标，不得按每个单元格不同 ascent 分别随机平移。数学确实高于普通 strut 时允许按 TeX 行盒规则增高，但同一行必须共享首基线；普通文本行按 baseline skip 的 70% ascent 校准。
3. 使用当前表格实际 `arraystretch`、字号和行高计算，不把 Fano 的 `0.7` 或某个像素偏移硬编码为全局常量。普通 table、longtable、`th`、混排数学和多行单元格分别记录规则顶部到首基线、相邻行基线差和行总高。
4. 保留 booktabs 的 toprule/midrule/bottomrule above/below padding，规则间距只能出现一次；实验 26 同组相邻数据行的 XeLaTeX 基线差约 `12.330pt`，跨 midrule 的额外间距单独验收。
5. 检查表格分页前后、重复表头、最后行 depth、缩放、resize 和二次导入，确保 strut 修正幂等，不在每轮 pagination 累积 `top` 或 padding。
6. 本步只处理已测得的 strut 偏差；不得顺带重写 MathLive 行高、全局 line-height 或 `p/m/b` 列支持。若步骤 4 后某项已符合 XeLaTeX，则为其添加锁定断言而非制造额外位移。

**验收**：目标表格首基线绝对位置、相邻行距和规则间距均与 XeLaTeX 在约 `1px` 归一化容差内，步骤 4 的同行对齐仍为零差；普通/长表格分页稳定，booktabs 不重复加距，表格交互与既有回归全部通过。

## 步骤 6：把自动多行 caption 改为全宽 inline 行盒

**目标**：修复 figure、table 和子图组的多行 caption 被 Grid 两列限制的问题，使标签与正文参与同一全宽行盒，续行回到 caption 左缘，同时保留单行居中、数学预览和显式换行语义。

**允许修改范围**：生产代码仅 `apps/web/pages.css` 中 figure、table、subfigure/子图组的 caption 局部规则；测试可修改 `tests/pr56-caption.browser.cjs`、`tests/table-caption-preview-browser.cjs`、子图 caption 测试和真实文档报告。不得修改 `caption-preview.js`、`image-node.js`、`paper-behavior.js`、caption attribute/schema、数学渲染或分页器。

**最小修改方式**：

1. 对 `[data-caption-style="multi"]` 的 figure figcaption、`.table-caption-widget` 和 `.document-subfigures-caption` 取消两列 Grid 布局，改为块级容器中的 inline label + inline text。label 的间距继续使用现有 `--caption-label-sep`，不得丢失编号、separator 或语言名称。
2. 自动多行正文使用全宽行盒和 XeLaTeX 对应的 justification；后续行从容器左缘开始，不能继续对齐第一行正文起点。单个 caption 的总宽度、上下 skip、caption 在图前/图后的顺序不变。
3. `[data-caption-style="single"]` 的居中 flex、baseline 对齐和 nowrap 保持原样；空 caption、无编号 caption 和短 caption 不得被本步改成左对齐多行样式。
4. 显式 `\\`/`\newline` 与自动续行分开验收。短显式换行 fixture 按 XeLaTeX 的实际逐行居中坐标处理，不得把自动多行统一居中，也不得把源码普通换行强制显示为 `<br>`。
5. 继续消费现有渲染后 Range 测量和 `applyCaptionStyle`，不改原始 LaTeX attribute 的聚焦/blur 编辑真值。数学公式仍由现有只读 MathLive 预览显示，不能从预览 `textContent` 反推源码。
6. 对 Fano 数学 caption、实验 23/光信息处理 TikZ caption、长纯文本、窄子图、table 和子图组记录每一行的 `left/right/top`。自动续行左缘与 caption block 左缘误差不超过 `1px`，并显式断言它不等于旧正文列左缘。
7. 运行数学高度、字体延迟、resize/zoom、caption 编辑、撤销/重做、导出/二次导入和 table caption DOM 生命周期测试；不得出现 ResizeObserver/layout 循环、原始 `$...$` 回显或 widget 重建。

**验收**：figure/table/subfigure 自动多行续行均使用全宽且与 XeLaTeX 坐标一致，单行与显式换行保持各自语义；数学、caption 原文、DOM 身份和导出往返无回归，本步生产 diff 仅含 caption 局部 CSS。

## 步骤 7：执行真实文档、完整构建与组合回归

**目标**：确认各项最小修改组合后仍符合真实文档和 XeLaTeX，不以局部测试通过代替完整交付，也不把尚未运行或超时的命令记为成功。

**允许修改范围**：只修改前面步骤已经涉及的文件和测试；若发现新问题，回到所属最小步骤修复，不在总验收阶段增加新功能或重写无关模块。

**最小修改方式**：

1. 先运行 `npm run build`，再运行 `npm run test:pr56:visual`、`npm run test:pr56`、`npm run test:regression`、`npm run test:chinese` 以及本轮涉及的 figures、caption、table、TOC、heading-face、pagestyle 和分页幂等测试。`test:chinese` 必须给予足够执行时间并确认进程正常结束；若分段编译 fixture，最终仍须覆盖完整清单。
2. 对 `普物实验二` 下全部七个只读 `.tex` 执行导入→渲染→导出→二次导入，保留现有字节保真、节点、caption、数学、页式、页码和 TOC 断言，并新增本轮标题 glyph、title/TOC 坐标、表格基线/strut、caption 续行坐标报告。
3. 浏览器重点验收：Fano 默认标题实际 Song-Bold 不被误改；显式替换式 format 的 Regular 用例正确；Fano title/TOC 留白保持参考值；Fano/DVD/实验 26 表格同行基线和行距正确；Fano 与 TikZ 多行 caption 续行回到全宽左缘。
4. 做组合回归：默认/显式 heading format × Song/Hei × Regular/Bold × 首次/延迟字体；短/长 TOC × zoom/resize；普通/数学/多行单元格 × arraystretch × booktabs × 普通/longtable；single/multi/显式换行 caption × figure/table/subfigure。
5. 保留普通英文文档、ctex 页式、fancy 页码、CircuiTikZ、表格 100 次加行、选择/滚动和保存链回归。真实课程原文件不得被覆盖，测试导出只能位于临时目录。
6. 检查最终 diff：不得包含默认标题强改 Hei、缩短 title/TOC 正常间距、中文专用 `top/translate`、全局表格 `vertical-align:middle`、caption schema 重写、通用分页内核重写、无关格式化或依赖升级。
7. 汇总每一步实际修改文件、测试命令、XeLaTeX/PDF 与浏览器归一化坐标、实际字体和退出状态。任何失败、超时、跳过或未执行的目标用例都视为任务未完成，不能降低容差或删除断言后宣称完成。

**验收**：完整构建和全部相关测试正常结束且无失败，七份真实文档的视觉几何与往返均通过，无控制台错误、无持续重排、无未解释字体或坐标差异，最终修改均落在对应步骤范围内。

# 交给执行 Agent 的强制流程（唯一附加 section）

1. **严格按步骤 1→7 顺序执行，每一步都是独立子任务。** 当前步骤的实现、最小测试、XeLaTeX 对照和相关回归全部跑通且没有 BUG 后，才能开始下一步；禁止并行乱改多个步骤，禁止先全部写完再统一调试。步骤 1 已确认缺陷的复现性失败是唯一允许保留到对应修复步骤的失败。
2. **不得回退或覆盖当前工作树。** 上一轮未提交修改、测试、fixture 和构建产物均需保留；每步开始前核对 `git status`，遇到不属于自己的意外变化先停止并查明来源，严禁用 reset、checkout 或覆盖文件消除问题。
3. **单任务不得修改多余代码。** 每步开始前列出允许文件，结束后核对实际 diff；超出范围的重构、格式化、依赖升级和无关修复一律移出。确需扩大范围时，停止该步并说明技术必要性，不能静默扩散。
4. **以 XeLaTeX 真值区分缺陷和主观观感。** 默认 Fandol 标题 Song-Bold 与 Fano title/TOC 留白已经匹配参考，不得为迎合截图感受而改动；标题只修替换式 format，表格只修行盒/strut，caption 只修 multi 布局。
5. **字体与几何测试不得制造假阳性。** 不得由测试主动加载字体后宣称自动加载正常，不得只看 computed family、截图或 ink box；必须检查实际 glyph/PostScript 字体、文字基线和归一化行盒坐标，并区分相对错位与整体 strut 偏差。
6. **保持数据模型和既有生命周期。** caption 继续以原始 LaTeX attribute 为真值，表格保持现有 ProseMirror schema、稳定 key、epoch、DOM 复用和分页结构；不得为了视觉修复丢公式、丢 caption、重建无关节点或改变源码。
7. **不得偷工减料。** 七步必须全部完成；不得省略显式 format 的 Regular/Bold 组合、title/TOC 零补偿断言、Fano/DVD/实验 26 表格、arraystretch/booktabs/longtable、figure/table/subfigure caption、字体延迟、缩放、二次导入或真实文档往返。
8. **测试不得造假。** 不得删除失败断言、跳过目标用例、放宽到失去意义的容差、只测默认路径、以肉眼截图代替数值断言，或在仍有失败、超时、未执行 fixture 时宣称完成。发现问题就回到所属最小步骤修复，并重跑此前全部相关测试。
9. **每一步留下可核对结果。** 记录改动文件、关键差异、运行命令、实际退出状态、XeLaTeX/浏览器对照和当前状态；下一步开始前再次确认工作区没有本步未解释的变化。每做完一项任务，重新阅读一遍本文件。
10. **流程必须做完整。** 只有步骤 7 的全量构建、原项目回归、真实文档、组合矩阵和交互稳定性均通过，任务才算完成；时间或上下文不足时保留当前已验证步骤和清晰状态，不得跳过中间步骤直接给最终结论。
