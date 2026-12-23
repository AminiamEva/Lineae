# 可视化一致性核查 3F 后复检：Lineae 与 XeLaTeX 逐页对照

本记录对应 block 3F 完成后的版式回归复检。工作区为 `codex/xelatex-block-3c`，含 3F 合并后的代码；语料只读访问 `lineae-corpus-535-20261119/data/paper`。本机使用 TeX Live 2025 的 XeLaTeX 编译，Playwright 渲染 Lineae DOM，把页面、行、词、表格单元格、目录引导点等坐标统一到 PDF bp 后与 PyMuPDF 的文本/绘图结果逐页比较；不修改语料文件。

## 最终 10 份样本

| 样本 | 类/要点 | 页数 | 复检结果 |
| --- | --- | --- | --- |
| `paper/ctan/ctan-fontenc/package/base/small2e.tex` | article，标题、引号、破折号、段落 | 1 | 行数/换行/坐标一致；仅本机 XeLaTeX 默认画布为 A4，见“剩余差异” |
| `paper/latex-examples/latex-examples-documents--table-minimal/table-minimal.tex` | scrartcl，booktabs 浮动表格、caption、行内公式 | 1 | 正文和表格单元格文本与 PDF 一致；caption 残差约 1.16pt，规则盒见下 |
| `paper/tex-stackexchange/texse-18924/question.tex` | article，titlepage、TOC、分页 | 3 | 页数、标题、目录与正文坐标一致 |
| `paper/tex-stackexchange/texse-184780/question.tex` | report，fleqn、geometry、description、数学标签 | 1 | 文本与公式框位置一致 |
| `paper/tex-stackexchange/texse-6098/question.tex` | report，TOC、局部 `\backmatter` 计数器重置 | 3 | 页数、章标题、目录条目一致；章标签为 CSS 生成内容 |
| `paper/tex-stackexchange/texse-74126/question.tex` | scrartcl，普通段落、`\LaTeX{}` 标志 | 1 | 行数、换行、坐标一致 |
| `paper/tex-stackexchange/texse-86054/question.tex` | article，enumitem `noitemsep` | 1 | 条目位置一致 |
| `paper/tex-stackexchange/texse-21899/question.tex` | article，首个子元素为 amsmath `align`，含 `\nonumber`/`\label` | 1 | 公式行距、后续段落基线一致 |
| `paper/tex-stackexchange/texse-38868/question.tex` | article，显示公式 | 1 | 公式框与正文位置一致 |
| `paper/tex-stackexchange/texse-119919/question.tex` | article，enumerate、列表标签 | 1 | 列表条目位置一致 |

抽样时优先选取 1–3 页、单文件、无外部图片依赖、只使用已实现语法的文件；德语的 `strange-signs`、`vs-helfer-zettel` 等旧样本在本机因 TeX Live 2025 未安装 `ngerman.ldf` 而无法编译，未纳入本轮。

## 本轮发现并修复的问题

### 1. 页码基线随页面文本内容漂移

`layout-geometry.js` 的 `lineBoxAscent(element)` 用页面 `textContent` 前 64 字符测行框。MathLive 的 `math-field` 会把占位/内部源文本带进 `textContent`，行框 ascent 被抬高，`typeset-pagination.js` 计算 `footerDescent` 时得到 0，页码整体上移 2.19pt。`texse-21899`、`texse-38868`、`texse-18969` 都受影响。

修复：`lineBoxAscent` 支持显式采样文本；页码与页脚基线改用 `lineBoxAscent(page, '1')`，不再读取整页文本。复检后普通 article、scrartcl 的页码基线均回到 PDF 的 702.63bp 附近（`texse-21899` 702.64bp）。

### 2. book 类 `headings` 页眉页码位置错误

`pages.css` 对 `headings` 页式使用硬编码 `inset:30mm`；标准 book 类的 `\topmargin`、`\headheight`、`\headsep` 与 article 不同，页码比 XeLaTeX 高约 11.1pt。`typeset-layout.mjs` 的 `pageLayout` 也没有把标准类/AMS 类的头部尺寸传给渲染层。

修复：

- 在 `typeset-layout.mjs` 给 `pageLayout` 附加非枚举的 `headHeight`/`headSep`（保持既有 profile 快照对象形状不变），来源为标准类尺寸、KOMA 寄存器或 AMS 的 8pt/14pt。
- `typeset-pagination.js` 在 class frame 下写入 `--page-head-height`、`--page-head-sep`，并按 `bodyTop - headSep` 计算 `--page-header-number-top`。
- `pages.css` 的 `headings` 页码改用该变量。

`texse-119319` 的 book 偶数页页码基线从 94.78bp 改为 105.87bp，与 PDF 的 105.87bp 一致。

### 3. 首个子元素为显示公式/对齐环境时的垂直间距

`texse-21899` 的首个 `align` 被放在页面正文顶部：MathLive 字段顶到 body top，后续 `ref` 段落基线比 PDF 高 26.3pt。原因是 `texDisplayPlacement` 只给 `\[`/`displaymath` 的 first-child 设置 `\topskip`，对齐环境还缺少 `\abovedisplayskip` 与 `\openup\jot` 的首行偏移；同时 MathLive `aligned` 行距按 1.2 倍行高生成，比 amsmath 的 12pt+3pt 小。

修复：

- first-child 的显示环境在 `below`/`above` 计算中补齐 `\topskip + \abovedisplayskip + \openup\jot`；普通 `equation`/`\[` 仍只取 `\topskip`。
- `math-field-style.js` 对 `align/alignat/flalign/gather/multline/aligned/...` 设置 MathLive `arraystretch = (lineHeight + 3pt) / lineHeight`，复现 `\openup\jot` 的行距。

复检后 `texse-21899` 的 `ref` 基线差 0.24pt；首行 `align` 的 `ref` 残差按行内容约 1.48pt（见剩余差异）。

### 4. 连续标题的 before-skip 被重复计入

article 的 `\section` 紧跟 `\subsection` 时，XeLaTeX 的 `\@startsection` 在 `\if@nobreak` 下跳过下一标题的 before-skip；Lineae 只对 H1→H1 做了这个判断，H1→H2 仍加了 before-skip，`\section`→`\subsection` 基线间距比 PDF 大 4.1pt。

修复：`typeset-pagination.js` 将判定推广为“任意 H1–H3 紧跟另一个 H1–H3”。`scratch` 复检从 4.1pt 降到约 1.0pt 残差。

### 5. 单列浮动页首行未应用 `\topskip`

含 `[ht]` 表格/图片的 `scrartcl` 文档（`table-minimal`）中，首段所有文本比 PDF 低 1.04pt；去掉浮动后该偏移消失。`planFloatColumn` 的正文首项没有应用双栏路径已经使用的 `startInset`，浮动输出把第一行放在 `marginTop` 而不是 `\topskip` 调整后的行盒位置。

修复：`typeset-pagination.js` 单列浮动正文对首行段落计算 `startInset = topSkip - origin - (block.top + lineBoxAscent - virtualLine.top)`。`table-minimal` 的正文和表格单元格文本现与 PDF 一致（首词基线 95.15→95.15）；float 探针还加入了 `tests/xe-page-parity-browser.cjs`。

## 诊断性核对

- **TOC 引导点**：用 article 的 `\section`/`\subsection` 临时文档（不写入语料）核对。PDF 首个点 x=244.76bp、间距 7.752bp；Lineae 首点 x=244.75bp、间距约 7.746bp，点和段尾位置一致。`texse-18924`/`texse-6098` 的 TOC 标题、编号、条目和页码位置也逐行一致。
- **book 页眉**：`texse-119319` 偶数页页码基线与 COMPUTED `(1in + \topmargin + \headheight)` 的 PDF 值一致。
- **表格**：`table-minimal` 的表头、三行数据、行内公式和 caption 文本基线已对齐；booktabs 规则盒仍有残差，见下。
- **公式**：`texse-38868` 的显示公式框、`texse-184780` 的 `\mathbf` 标签、`texse-21899` 的 `align` 两行均与 PDF 框/基线一致。

## 剩余差异与留给后续 agent 的顽固问题

以下问题在本轮已定位，但修复成本超过普通版式问题，或属于已记录的能力边界；未在十个样本里静默绕过。

1. **无 paper 选项时的 PDF 画布尺寸**：本机 XeLaTeX 对 `\documentclass{article}` 输出 A4 页面（595.28×841.89bp），而 LaTeX 类代码默认 `letterpaper`，Lineae 使用 Letter（612×792bp）。正文坐标、换行和页数一致，但页面外框尺寸不同；`small2e`、`texse-86054`、`texse-21899`、`texse-38868`、`texse-119919` 均可见。需要产品层面决定是否跟随本机 XeTeX 的 A4 默认，而不是类文件默认。
2. **booktabs 表格盒**：`table-minimal` 的 caption 基线比 PDF 高约 1.16pt；PDF 上/下规则覆盖的表盒高度比 DOM 表格元素高约 2.5pt。文本位置已对齐，问题集中在规则厚度/外侧盒几何；表格渲染内核稳定，未在本轮改动。
3. **连续标题 1.0pt 残差**：`\section`→`\subsection` 仍差约 1.0pt，可能与 `\addvspace` 的 glue 合并和 CSS 边距折叠的差异有关。
4. **首行对齐环境的 1.48pt 残差**：`align` 作为首个子元素时，`F=ma` 行与 `E=mc^2` 行得到不同的 TeX 盒高，MathLive 只按统一行距计算；`texse-21899` 差 0.24pt，临时 `F=ma` 样本差 1.48pt。需要按行内容建模对齐环境的上下深度，而不是只调行距。

语料中因未实现/不适合本轮而排除的典型项（供后续定位）：

- `texse-10850`（`minimal` + siunitx）：行内数学没有生成 `math-field`，`v_{initial} = \SI{1000}{m/s}` 以文本形式出现。
- `texse-119319`（book + `\renewcommand\labelitemi`）：正文级 `\renewcommand` 作为 Raw 可见内容参与排版，后续列表整体下移。
- `texse-18969`（listings + `beramono`）：`basicstyle=\ttfamily` 使用 Bera Mono，而 Lineae 回退到 Latin Modern Mono，列表内 x 坐标累计偏差最大约 12.7pt。
- `texse-32401`（book + `\footnotemark[1]`）：整段回退 Raw，未按脚注/脚注标记排版。
- `texse-4902`（`\interlinepenalty=10000` + geometry + lipsum）：不可断行段落没有被移到下一页，且该页脚注位置与 TeX 插入规则不同。
- `texse-29593`（`\setlength{\topmargin}{0in}`）：正文和页码整体比 PDF 低约 16.9pt，标准类的长度赋值未生效。
- `texse-34844`（正文前 `\newcommand`）：自定义宏没有展开，宏名以文本显示。
- `texse-71664`（hyperref `colorlinks`）：链接颜色仍是既知未实现项，不影响文本几何；本轮未纳入十个样本。
- 德语语料（`strange-signs`、`vs-helfer-zettel`、`siunitx-pixel` 等）：本机 TeX Live 2025 缺 `ngerman.ldf`，XeLaTeX 无法编译，非 Lineae 问题；旧 PR #191 的 TeX Live 2026 环境可编译。

## 验证

- `npm run build` 通过，`apps/web/editor.mjs` 已更新；本机当前没有 8000 端口服务，测试均使用临时只读静态服务加载新 bundle。
- 新增 `tests/xe-page-parity-browser.cjs`，覆盖页码基线、book 页眉、首行 align、连续标题和浮动首行五个回归点。
- 运行通过：`tests/typeset-layout.test.mjs`、`tests/book-report.test.mjs`、`tests/toc-model.test.mjs`、`tests/pr56-heading.test.mjs`（54 项），`tests/toc-layout-browser.cjs`、`tests/pr56-toc.browser.cjs`、`tests/maketitle-date-browser.cjs`、`tests/block-2c-step10-browser.cjs`、`tests/xe-inline-math-depth-browser.cjs`、`tests/block-2e-step7.browser.cjs`、`tests/block-2e-step8.browser.cjs`、`tests/table-floats.test.mjs`、`tests/pagination-idempotency-browser.cjs`、新增的 `tests/xe-page-parity-browser.cjs`。
- `tests/pr56-pagestyle.browser.cjs` 的 `pr56-pagestyle-book` 仍报 page 2 无页码；已在未应用本轮改动的干净 HEAD 上复现同一失败（视口 1000px 时第二页为未挂载 placeholder，测试本身未滚动/放大视口），与本轮改动无关。
