# 可视化一致性核查：Lineae 与 XeLaTeX 逐页对照

本记录对应 PR #191 分支上的 XeLaTeX 版式回归修复。方法：从语料 `lineae-corpus-535-20261119/data` 选取 10 份不含未实现语法、结构不复杂的 `.tex`，用本机 TeX Live 2026 XeLaTeX 编译 PDF，用 Playwright 渲染 Lineae DOM，把 DOM 元素坐标归一为 PDF pt 后与 PyMuPDF 抽取的文本词框、绘图框逐页比较；差异同时看 PDF 页面截图与 DOM 截图。

## 最终 10 份样本

| 样本 | 类/要点 | 页数 | 结果 |
| --- | --- | --- | --- |
| `paper/ctan/ctan-fontenc/package/base/small2e.tex` | article，普通段落与标题 | 1 | 位置全部吻合 |
| `paper/latex-examples/latex-examples-documents--table-minimal/table-minimal.tex` | article，`table` + `\caption` | 1 | 标题位置吻合（sweep 对 caption 文本拆分的差异为伪差异） |
| `paper/latex-examples/latex-examples-math--strange-signs/strange-signs.tex` | 9pt 光学字号、数组、行内数学 | 1 | 表格缩进、标题与表格间距吻合；行内数学累计宽差约 2pt |
| `paper/latex-examples/latex-examples-documents--vs-helfer-zettel/vs-helfer-zettel.tex` | `[h]` 浮动表格、页脚 | 1 | 浮动表格位置、缩进、页脚剪裁吻合 |
| `paper/tex-stackexchange/texse-18924/question.tex` | article + `\maketitle` + TOC | 2 | 标题页与目录版式吻合；仅 hyperref 链接注解差异，见下 |
| `paper/tex-stackexchange/texse-184780/question.tex` | `description`/`item` 标签数学域 | 1 | 标签与容器的间距吻合 |
| `paper/tex-stackexchange/texse-71664/question.tex` | article + `colorlinks` hyperref + 脚注 | 2 | 目录标题与条目位置、分页吻合；仅 hyperref 链接颜色差异，见下 |
| `paper/tex-stackexchange/texse-6098/question.tex` | report + 局部重定义 `\backmatter` | 2 | TOC 与章节编号（宏遮蔽）吻合；仅 hyperref 链接注解差异，见下 |
| `paper/tex-stackexchange/texse-86054/question.tex` | article + enumitem `noitemsep` | 1 | 条目位置吻合，残差约 0.25pt |
| `paper/tex-stackexchange/texse-74126/question.tex` | scrartcl 单段文字 + `\LaTeX{}` | 1 | 坐标与换行一致（仅文本 token 边界差异） |

## 选取与排除记录

原候选与追加候选中排除的文件及原因：

- `math-speech`：德语 babel 文本出现 XeLaTeX 断词（`Zufallsva-`/`multiva-`），而本仓库只实现英语断词词典，非英语在 `paragraph-parameters.mjs` / `paragraph-layout.js` 显式设 `hyphenation:'none'`（未实现功能）；另有 `align` 多列间距与行末断点差异。用 `texse-74126` 替换。
- `texse-38868`：行间公式本身吻合，但截图里编辑器存在选中高亮/拖拽把手等 UI 覆盖，不适合作为像素对照样本。
- `texse-28333`：`figure` 内的 `\rule` 未实现（按 raw 源码显示）。
- `texse-89115`：源码 `table[H]` 缺 `float` 包，XeLaTeX 编译失败。
- `texse-20575`：行间数学抽取时被拆行，无法稳定逐词比较。
- 其余候选（fractions、sample2e、amsart-template、texse-32951、contributorguide、subeqn、mathe-reis、prove-transform、table-multi、thmtest、texse-247681/278727/23499/109900 等）：编译失败或含其他未实现宏包/语法，未采用。

## 本轮发现并修复的问题

各项均以 LaTeX2e 类文件、KOMA/memoir/ams 文档或真实 XeLaTeX 输出为依据，修复集中在共享排版模型和渲染层，没有新增编辑 UI。

- **TOC 标准类排版与分页**：按标准类 `\l@section`/`\l@subsection` 的缩进与基线重建 TOC 条目几何；`.toc-block` 条目的高度测量与 `pageStartAdjustment` 使目录标题、条目起始位置与分页与 XeLaTeX 一致（`apps/web/src/editor/typeset-pagination.js`、`references.js`、`toc-model.mjs`、`typeset-layout.mjs`、`pages.css`）。
- **局部 `\frontmatter`/`\mainmatter`/`\backmatter` 宏遮蔽**：若导言区对这三个命令有本地定义且为纯计数器指令，则在 XeLaTeX 下按 `counterDirective` 保留源码拼写并执行其展开内容（`blocks.mjs`、`counter-directive.js`、`latex-codec.js`、`document-numbering.mjs`、`heading-numbering.mjs`、`toc-model.mjs`），新增单元测试覆盖。
- **plain array tabular 模型**：`tabular` 列规则与间距按 LaTeX 数组模板计算（新增 `apps/web/src/editor/plain-tabular-rules.js` 及 `tests/plain-tabular-rules.test.mjs`），配合 9pt 光学字号修正 strange-signs 的表格缩进和标题间距。
- **enumitem 水平列表长度求解**：按 enumitem 原语求标签宽度与 `leftmargin` 等长度，修复 `list-numbering.mjs` 的长度的步进、`typeset-layout.mjs` 求解器和 `texLengthPx` 的单位换算，`noitemsep` 条目位置误差降到 0.25pt 内。
- **`description`/`item` 标签数学域容器内边距**：`pages.css` 修正容器间距（texse-184780）。
- **标题与正文间距**：KOMA `parskip` 的 headingSkip、XeLaTeX 标题附加动态间距、通用首标题 topskip、KOMA 标题输出跳过、KOMA/scrartcl 页脚页码；这些共同修正 scrartcl/report 首页与续页起始位置（`typeset-layout.mjs`、`typeset-pagination.js`）。
- **数学排版**：MathLive 嵌套括号 `scanSmartFence()` vendor 修正（`math-node.js`），`align` 内部嵌套方括号不再截断；行内数学 CSS 边距、行间数学垂直间距、分数在列表/行内中的间距修正（`pages.css`、`typeset-layout.mjs`、`paragraph-layout.js`）。
- **表格与浮动体**：table-minimal 的 caption 位置、`[h]` 浮动表格的间距/缩进/页脚剪裁已按类文件与实测修正（`typeset-pagination.js`、`typeset-layout.mjs`）。
- **`\maketitle` 元数据**：无 `\maketitle` 的 scrartcl 文档中 math-speech 的 meta 隐藏；texse-18924 标题页 meta 垂直间距修正。

## 已知剩余差异（超出版式范围）

- **hyperref 链接样式未接入渲染**：`packages.mjs` 能解析 `colorlinks`/`hidelinks`/`linkcolor`/`pdfborder`（`hyperrefAppearance`），但渲染层尚未应用。因此 texse-71664 的 `colorlinks=true` 目录条目在 XeLaTeX PDF 中为红色、在 Lineae 中为黑色；texse-6098、texse-18924 默认 hyperref 在 PDF 查看器中画出的红色矩形是 link annotation（`page.get_links()`），并非内容绘图，Lineae 不绘制链接注解框。目录条目文本、缩进、基线与分页本身一致。这属于链接外观/导航样式，不影响排版几何；记录为未实现功能，后续单独接线。
- **断词**：仅英语（`english-hyphenation.mjs`）；非英语语言显式关闭断词，故不选含非英语断词的样本。
- **sweep 伪差异**：PDF 文本抽取会拆分 caption 前缀（`Table 1:`）、数学公式和行末连字符；CSS 伪元素生成的 bullet（`•`）与目录引导点不在 DOM 文本节点中，脚注 walker 不覆盖脚注内容；这些条目在截图中一致。

## 复检

最终 10 份样本经 `npm run build` 后从头重跑 sweep 与截图核对，未发现新的版式差异。相关单元测试（`typeset-layout`、`book-report`、`plain-tabular-rules` 等 37 项）、浏览器回归（`toc-layout-browser`、`maketitle-date-browser`、`block-2c-step10-browser`、`xe-inline-math-depth-browser`）与 2A/2B 验收（2 项 + 72 项）全部通过。`math-editing-browser.cjs` 在纯 `<math-field>` 焦点夹具处报 MathLive `onBlur` 空引用；在干净的 HEAD 工作树复现同一报错，属于本分支之前已有的测试/依赖问题，与本次改动无关。
