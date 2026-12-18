# 块3A未实现 / 未验证项

本文件记录块3A实施过程中暂时无法实现、无法验证或保持 Raw 的项目，供后续修复。
每完成一步会更新本文件；任何“未验证”都不等同于成功。

## 第 1 步：边界与基线

### 已完成验证

- 真实 XeLaTeX 基线（`tests/bib/block-3a-baseline.mjs`，证据目录
  `tests/bib/block-3a/evidence/baseline-4Zbaay/`）：
  - 工具：XeTeX 3.141592653-2.6-0.999997 (TeX Live 2025)、Latexmk 4.86a、
    BibTeX 0.99d (TeX Live 2025)、biber 2.20、pdfinfo/pdftotext/pdffonts/pdftoppm 25.02.0。
  - 英文、中文（ctex/Fandol 回退为 SimSun+SimHei）、中英混排各 1 页均编译成功（退出码 0）。
  - 验证了 PDF 文本抽取（`pdftotext -enc UTF-8 -layout`）、字体清单（`pdffonts`，
    中文样本含 SimSun/SimHei，英文含 LMRoman/CMMI）、坐标/分页抽取（`pdftotext -bbox-layout` 解析出 1 页）。
- 环境工具选型修复：`tests/bib/compile/lib/tools.mjs` 的 `pdftotext` 探测优先选择支持
  `-bbox-layout` 的 Poppler 版本（TeX Live 25.02.0），不再误选 Git Bash 自带的 xpdf 4.00；
  文本抽取统一加 `-enc UTF-8`；版本号过滤 Perl locale 警告。

### 保持 Raw / 待后续步骤

- 111 个 P ID 与 12 个 E ID 当前均为 `pending` 或带标记的 Raw 候选，尚未声称任何
  块3A语义已支持（各步完成后更新 `3a-acceptance-matrix.md`）。
- P368、P947 的字面 `...` 为占位符，永远不可执行。
- P630 `acro` `accsupp` 是版本敏感项，需在第 11 步按本机 acro 版本确认。
- P782 `europasscv-bibliography` 为类专用项，需在第 9 步结合 europasscv 类验证。
- E196 `bibexample`、E236 `bibsample`、E399 `citations`、E670 `bibitemlist` 为文档/自定义候选，默认保持 Raw。

### 已知语料路径差异（环境限制，非代码缺陷）

- 第 2 步计划提到的语料路径 `data/paper/books/gitlab/hefferon-linear-algebra/src/bib/bib.tex`
  在本机语料中不存在（实际存在 `data/books/gitlab/hefferon-linear-algebra/`）；后续步骤执行时
  将按实际路径查找并记录，若仍找不到则标为未验证。
- 真实 corpus 根目录：`${LINEAE_CORPUS}`（`data/books/...`、
  `data/paper/...`）。

## 第 2 步：标准 `thebibliography`（E107）

### 已完成验证

- 单元/集成回归：`tests/reference-environments.test.mjs`、`tests/references.test.mjs`、
  `tests/xelatex-references.test.mjs` 新增标准环境导入、精确字节往返、单条编辑拼接、
  malformed/嵌套不闭合/局部重定义保持 Raw、默认/显式标签、重复/缺失/多键引用、
  ProseMirror 撤销/重做测试，全部通过。
- 真实 XeLaTeX（TeX Live 2025）最小样本：`numeric`（数字默认标签、显式非数字标签、
  多键、缺失键、重复键）、`chinese`（中文/英文/中英混排条目）、`elsarticle` 上下文，
  重跑到 `.aux` 稳定；解析 `.aux` 的 `\bibcite` 标签与 `bibliographyEntries` 对齐，
  校验 PDF 文本、字体和每条 bbox；未生成 `.bbl/.blg`，日志无 BibTeX/Biber 调用。
- 语料与模板验收：`tests/bib/block-3a-step2.mjs` 对语料
  `${LINEAE_CORPUS}/data/books/gitlab/hefferon-linear-algebra/src/bib/bib.tex`
  （122 条，article 与 elsarticle 包装上下文）以及 `elsarticle-template-num.tex`、
  `-harv.tex`、`-num-names.tex` 分别真实 XeLaTeX 重跑至 `.aux` 稳定，校验 PDF 文本、
  字体、bbox、无外部后端产物和源码往返；证据报告：
  `tests/bib/block-3a/evidence/step2-20261216/step2-report.json`。

### 未实现 / 已知限制（待后续修复）

- 最宽标签宽度：导入时保存在 `environmentParameters[0]` 与
  `listVariant.widestLabel`，但浏览器分页/标签栏布局尚未按该参数计算物理宽度
  （尤其是 `\makebox[2em][c]...` 这类宏参数）；真实 PDF 宽度以 XeLaTeX 为准。
  需要后续在布局/分页所有者中接入，当前未修改步骤 2 范围外的文件。
- 浏览器中显式标签与默认标签的列表排版仍沿用现有列表渲染；`\@biblabel` 添加的
  方括号/间距未在浏览器预览中按标准类完整复现（真实 XeLaTeX PDF 已验证）。
- 编辑条目正文时，未修改条目与所有源码字节保持不变；但被编辑条目的正文会按其
  AST 规范写法写回（例如 `\ ` 写为 `\space{}`、`\emph` 写为 `\textit`），
  非标准/未知正文构造仍保持 Raw。
- 重复 `\bibitem` 键在模型中标记为 `ambiguous`，不自动采用 TeX 的“后者覆盖”语义。
- elsarticle 的 authoryear / num-names 类级引用与标签排版由 natbib/类定制（例如
  harv 书目不显示标签、num-names 显示数字而非显式标签字符串）；当前标准模型只保留
  原始显式标签用于标准类，相关类级语义留待第 3 步 natbib 及后续处理，源码往返与
  真实 XeLaTeX 编译已验证。
- 语料 `bib.tex` 中含未知/不支持的正文宏（如 `\dash`、`\Dash`、`\&`、`\url`、
  重音等）的 16 个条目正文保持 Raw；条目边界与源码字节不丢失，但这些条目的正文需在
  源码模式编辑。

## 第 3 步：传统 BibTeX 管线的 cite 与 natbib（P122、P181、P316、P397、P544、P545、P948、P949；P947 Raw）

### 已完成验证

- 单元/集成回归：`tests/references.test.mjs`、`tests/bib/tex-citations.test.mjs`、
  `tests/ui/citation-library.test.mjs` 新增/扩展了包选项与样式配置解析、natbib 命令参数
  （可选前后注、星号）精确扫描与源码往返、cite 默认排序/压缩/间距、natbib 数字模式的
  sort/compress 独立组合、author-year/citet/citep/notes/中文条目、`\bibcite` 数字标签、
  引用库条目驱动预览且不修改编辑事务、ProseMirror 撤销/重做测试；相关 88 项测试全部通过。
- 真实外部验收：`tests/bib/block-3a-step3.mjs`，证据报告
  `tests/bib/block-3a/evidence/step3-20261216/step3-report.json`。
  - 工具版本：XeTeX 3.141592653-2.6-0.999997 (TeX Live 2025)、BibTeX 0.99d (TeX Live 2025)、
    Poppler pdfinfo/pdftotext/pdffonts 25.02.0；样式文件通过 `kpsewhich` 确认存在
    （`unsrt.bst`、`plainnat.bst`、`unsrtnat.bst`）。
  - 流程：每个案例真实执行 `xelatex → bibtex → xelatex → xelatex`（直到 `.aux` 稳定），
    记录每次命令退出码、`.aux/.bbl/.blg`、BibTeX 退出码、`kpsewhich` 样式路径及
    `.bcf` 不存在；检查 PDF 文本、字体清单、`pdftotext -bbox-layout` 引用/书目坐标、
    源码命令往返。10 个案例（8 个有效 ID + article unsrt 文本/数学基线 + P947/未知样式/
    未知宏 Raw 边界）全部 PASS，每个有效案例 3 次 XeLaTeX 后 `.aux` 稳定、BibTeX 退出 0。
  - 覆盖语义：cite 默认 `[1–7]` 压缩、`[1–3, 7]` 顺序、逗号 thin space 与 `\cite` 前间距
    自动调整；`noadjust` 仅关闭引用前自动间距（实测 `Word[1–3, 7]` 对比默认
    `Word [1–3, 7]`，已有空格 `Word \cite` 保持）。natbib `numbers` 保留引用顺序，
    `numbers,sort` 排序不压缩，`numbers,sort&compress` 排序并压缩三连及以上；默认
    `plainnat` 与 `authoryear` 为方括号/逗号，`round` 为圆括号/分号；`\citet`、`\citep`、
    `\citeauthor`、`*` 全作者列表、前后可选注、中文与中英混排作者/条目均有真实 PDF 核对。
  - P947：字面 `...` 配置返回 `supported:false, executable:false`，不产生引用模型，
    `parseDocument` 保留原始 `\usepackage[...]{natbib}` 与 `\citep{one}` 源码；
    `\citetalias`、`\citetext`、`\mycite`、`\bibliographystyle{customstyle}` 均保持
    source-faithful Raw 往返。
  - 关于 PDF 文本抽取差异：cite.sty 的 `\citepunct` 是 `,` 加 `0.13em ± 0.1em` 可伸缩
    thin space，Poppler `pdftotext` 在不同行伸展下可能抽取为 `, ` 或 `,`；验收对 cite
    案例允许逗号后空格有无（不改变引用前空格的严格区分），模型/单元测试仍断言精确输出。

### 未实现 / 已知限制（待后续修复）

- 浏览器预览模型不执行 BibTeX、不读取 `.aux/.bbl/.bst`；书目样式只识别
  `plain`、`alpha`、`abbrv`、`unsrt`、`plainnat`、`abbrvnat`、`unsrtnat`，其他样式
  （如 `elsarticle-harv`、`IEEEtran`、自定义 `.bst`）保持原有原始键回退，不猜测标签。
- 浏览器中的数字标签仅在已有手写 `thebibliography` 显式标签，或 `unsrt`/`unsrtnat`
  的现有 `data-unsrt-citations` 引用顺序编号可用时显示；其他数字样式（例如 `plain`
  或未提供 `.bib`/`.aux` 编号时）仍回退为保守显示，不会伪造 BibTeX 编号。
- author-year 预览依赖项目 `.bib` 的简化字段解析（拆分 `and`、取末姓、单/双/三作者
  规则），未实现 BibTeX 姓名花括号、`others`、姓名消歧、后缀、重音/大小写规则及
  年份后缀（如 1843a）；natbib 样式 `plain`/`alpha`/`abbrv`/`unsrt` 在真实 natbib
  缺作者元数据时的 `(author?)`/数值细节未在浏览器建模中猜造，必要命令返回 null 保留
  原始键。
- 仅建模 cite/natbib 的常规命令与最多两个可选注（单注为后注，双注为前注/后注）；
  `\bibpunct`、局部 `\bibitem`/引用宏重定义、`\nocite`、`\citetext`、`\citetalias`、
  `\citepalias`、星号 `\citeyear`/`\citenum` 及未知命令保持 Raw。
- cites 包选项 `verbose` 按本机 cite.sty 源码（当前为空操作）接受但不改变排版；
  `nobreak` 仅记录为已识别的可执行选项，浏览器不建模断行惩罚；`.bst` 标题大小写
  由真实 BibTeX 生成（例如 plain/unsrt 的句首大写），浏览器不模拟该转换。
- 浏览器 preview 的 NodeView 仍只做展示，不新增设置 UI，不修改 `.bib` 面板或
  `citation-library.js` 编辑事务；PDF 对比以外部验收脚本为准。

## 第 4 步：biblatex 前端、Biber/BibTeX 后端与局部作用域（P100、P172、P173、P217、P276、P368–P383；E170、E437）

### 已完成验证

- 单元/集成回归：`tests/environment-definitions.test.mjs`、`tests/reference-environments.test.mjs`、
  `tests/references.test.mjs`、`tests/bib/tex-citations.test.mjs` 110/110 通过。新增
  biblatex 配置模型（样式、后端、选项冲突、占位/opaque/datamodel 门控）、
  refsection/refsegment 提供者与文档局部重定义优先级、作用域嵌套源码精确往返和
  ProseMirror 编辑/撤销/重做隔离测试。
- 真实外部验收：`tests/bib/block-3a-step4.mjs`，证据报告
  `tests/bib/block-3a/evidence/step4-20261216/step4-report.json`。
  - 工具版本：XeTeX 3.141592653-2.6-0.999997 (TeX Live 2025)、biblatex 3.20、
    Biber 2.20、BibTeX 0.99d (TeX Live 2025)、Poppler pdfinfo/pdftotext/pdffonts 25.02.0。
  - 19 个有效 P ID（P100、P172、P173、P217、P369–P383）全部 PASS：真实执行声明的
    Biber 或 BibTeX（P374/P377 走真实 BibTeX，生成 `main-blx.bib`/`.blg`，无 `.bcf`；
    P377 `.blg` 含 BibTeX 0.99d 与 biblatex.bst），多轮 XeLaTeX 至 `.aux` 稳定，
    保存 `.bcf/.bbl/.blg/.aux/.log`、命令/退出码/日志，检查 PDF 文本、字体/glyph、
    引用与书目 bbox。中文/英文/中英混排样本（P375/P376）核对 PDF 文本、字体与坐标；
    P375 对原件与 parseBib/serializeBib 往返后的 PDF 文本、去子集前缀字体和 bbox 对比一致。
  - 语义覆盖：alphabetic/authoryear/authortitle/numeric 样式；姓名截断与 initials；
    sorting=nyt 与 defernumbers；URL/DOI/ISBN/eprint 可见性；backref 页码；block=space
    间距几何；reading 的 annotation/abstract；natbib 兼容 `\citep`；Latin-1 字节读取。
  - 语料 `10-references-per-section.tex`、`11-references-by-section.tex`、
    `12-references-by-segment.tex` 真实 Biber/XeLaTeX 验证 E170/E437 差异：refsection
    标签局部无后缀而 refsegment 标签全局带 a/b 后缀，section 书目仅含本 section 条目。
  - P276 `style=apa`：`kpsewhich biblatex-apa.sty` 与 `apa.bbx` 均不存在，报告 UNVERIFIED，
    未退回普通 author-year，浏览器配置 `styleSupported:false`、`styleMode:null`。
  - Raw 边界：P368 字面 `...`、未知 datamodel、缺失样式、未知引用宏 `\myparencite/\mycite`
    均保持源码忠实 Raw/不可执行；嵌套 refsection/refsegment 内局部编辑与撤销不改变
    其他作用域源码；article 文本/行内/显示数学与 biblatex 联合回归通过。

### 未实现 / 已知限制（待后续修复）

- P276 biblatex-apa 因本机 TeX Live 2025 未安装该样式及依赖而未能真实编译；需安装
  biblatex-apa 后重跑验证，不能以通用 author-year 代替。
- 浏览器预览不执行 Biber/BibTeX、不读取 `.bcf/.bbl`；`biblatexCitation()` 始终
  `supported:false`/`formatSupported:false`，`formatCitation` 返回 null，不伪造标签。
  `main.js` 的资源加载尚未按 refsection/refsegment 作用域拆分提供给引用预览，
  当前只保留既有资源门控。DOM `parseHTML` 未额外恢复作用域属性，作用域编辑以
  ProseMirror schema/transaction 路径验收。真实标签、排序、回引等以 XeLaTeX+Biber/
  BibTeX PDF 为权威参照。

## 第 5 步：biblatex 排序、编码、标签与索引选项（P670–P687）

### 已完成验证

- 单元/集成回归：`tests/references.test.mjs` 增加 18 个选项配置的独立解析测试
  （style/styleMode/optionValues/backend/executable/supported=false/formatCitation=null），
  以及未知 encoding 值保留、`style=alphabetic-verb` 不伪造引用；67/67 通过。
  生产改动仅为 `apps/web/src/editor/references.js` 的 `BIBLATEX_STYLES` 识别表补充
  `alphabetic-verb`、`authoryear-icomp` 配置识别（仍不输出浏览器引用排版）。
- 真实外部验收：`tests/bib/block-3a-step5.mjs`，证据报告
  `tests/bib/block-3a/evidence/step5-20261216/step5-report.json`。
  - 工具版本：XeTeX 3.141592653-2.6-0.999997 (TeX Live 2025)、Biber 2.20、
    BibTeX 0.99d (TeX Live 2025)、Poppler pdfinfo/pdftotext/pdffonts 25.02.0。
  - 18 个有效 P ID（P670–P687）全部 PASS：真实 Biber + 多轮 XeLaTeX 至 `.aux`
    稳定，检查 `.bcf/.bbl/.blg/.log`、PDF 文本/字体/bbox，逐项验证
    sorting=ynt/nty/nyt/none、authoryear-icomp 的 `\citep`/ibid/natbib、numeric
    maxbibnames/maxcitenames 与 doi/isbn 可见性、backref 页码、defernumbers 延迟编号、
    indexing/indexing=cite 写出的 `.idx/.ndx/.tdx`、safeinputenc、sortlocale 与
    alphabetic-verb/alphabetic defernumbers 标签。
  - 语料样本 `16`–`22`、`40`–`42`、`91`、`94` 全部真实 XeLaTeX+Biber 重跑并核对：
    前缀数字/字母标签、子书目过滤、混合 author-year/numeric、多索引与子项索引、
    alphabetic/alphabetic-verb 与自定义字母模板、引用排序 ynt 与书目 refcontext nyt
    不同、labelprefix/refcontext/refsection 组合。
  - 编码与日志路径：P674 `bibencoding=ascii` 真实日志出现 Biber `Reading ascii
    input as UTF-8` 与 biblatex `Data encoding 'ascii' specified`；P675 utf8 日志
    `Data encoding 'utf8' specified` 与 Biber UTF-8 bbl 写出；P680 ctexart 上下文
    日志 `Assuming data encoding 'utf8'`。P674/P675/P680 另以非法 UTF-8 字节
    0xFF 经真实 Biber 验证：Biber 2.20 退出 0 并以 U+FFFD 替换写入 `.bbl`
    （三种配置均记录实际行为，未伪称解码失败报错）。
  - locale：报告记录系统 `Intl` locale `zh-CN`、`LANG=LC_ALL=C.UTF-8`、Biber 2.20；
    P684 `sortlocale=auto` Biber 日志实际模板 locale `en-US`，P685 `sortlocale=de`
    日志 locale `de`；P671 `sortlocale=de_DE` 日志 locale `de_DE`，并核对
    Alpha < Älpler < Beta。
  - 中文/英文/混排样本均核对 PDF 文本（含 中文题名）、字体清单（SimSun + LMRoman）
    与强制的 bbox 中文行；P674 ASCII-only 样本确认无 CJK 字体。
  - Raw/往返/历史/article 回归：未知 `bibencoding=unknown-encoding` 与 `\mycite`/
    `\myparencite` 保持原始源码与 Raw 往返、不产生浏览器模型；含第 5 步选项的
    引用编辑/撤销/重做经 ProseMirror history 验证，源码与兄弟引用/前言不变；article
    文本、行内/显示数学、引用与 backref 回归 PASS。

### 未实现 / 已知限制（待后续修复）

- 浏览器预览仍不执行 Biber/BibTeX、不读取 `.bcf/.bbl`；`biblatexCitation()` 始终
  `supported:false`/`formatSupported:false`，`formatCitation` 返回 null，不伪造
  biblatex 标签、排序、回引或索引输出。`BIBLATEX_STYLES` 仅用于识别配置 styleMode。
- Biber 2.20 实际把 `bibencoding=ascii` 当 UTF-8 输入读取；非法 UTF-8 字节被替换为
  U+FFFD 且退出 0，没有强制拒绝失败路径。验收如实记录该行为，不把非法字节自动
  转码/修复为合法文本；若后续需要严格失败，应依赖 Biber/上游版本或显式校验。
- P680 `safeinputenc` 仅在本机 TeX Live 2025 + ctexart 可执行上下文验证并记录
  日志；其他输入编码/旧 biblatex 版本行为未验证。
- 索引仅验收 biblatex 写出的 `.idx/.ndx/.tdx` 条目；本步未单独执行 makeindex/xindy，
  不宣称索引排序/格式化工具已由测试执行或 PDF 索引为权威结果。示例 22 的
  imakeidx 自动行为不作为 makeindex 验收证据。
- 示例 21 在 XeLaTeX + babel 下因 biblatex 3.20 `autolang=hyphen` 对
  german/french/spanish 缺 hyphenation patterns 产生未配对的 `\end{hyphenrules}`
  错误；验收副本仅在 preamble 为这三个语言名添加指向 english hyphenation 的
  `l@...` 别名（报告中记录 `adapted:true`），未修改语料原文件。
- `sortlocale=auto` 的 Biber 默认解析为本机 `en-US`，与系统 `zh-CN` 不同；浏览器
  不模拟 locale 排序。
- P672 与 europasscv 类及 `europasscv_bib_en.tex` 的联合验收留待第 9 步。

## 第 6 步：biblatex 作者-标题/作者-年份/verbose 与数据模型（P688–P717）

### 已完成验证

- 单元/集成回归：`tests/references.test.mjs`、`tests/bib/tex-citations.test.mjs`
  增加 Step 6 样式/选项配置、自定义 `.dbx` 资源识别与父括号引用组参数测试；
  89/89 通过。生产改动限于 `references.js` 的样式表/datamodel 门控、
  `reference-commands.mjs`/`inline.mjs`/`tex-citations.mjs` 的 `\cites` 前导圆括号注
  以及 `main.js` 的项目资源传递；仍不执行 Biber 或生成浏览器引用排版。
- 真实外部验收：`tests/bib/block-3a-step6.mjs`，证据报告
  `tests/bib/block-3a/evidence/step6-20261216/step6-report.json`。
  - 工具版本：XeTeX 3.141592653-2.6-0.999997 (TeX Live 2025)、biblatex 3.20、
    Biber 2.20、BibTeX 0.99d (TeX Live 2025)、Poppler pdfinfo/pdftotext/pdffonts/
    pdftoppm 25.02.0；系统 Intl locale=zh-CN、LANG=LC_ALL=C.UTF-8。
  - 30 个有效 P ID（P688–P717）全部 PASS：真实 Biber + 多轮 XeLaTeX 至 `.aux`
    稳定，记录命令/退出码、`.bcf/.bbl/.blg/.aux/.log`、PDF 文本、字体/glyph 与 bbox；
    覆盖 authortitle/authoryear 的 comp/ibid/icomp/tcomp/terse/ticomp、
    sortcites/sorting=ynt、日期/时间/纪元/circa/uncertain、自定字母模板、
    labelnumber/defernumbers、debug/draft、latin1+ascii、subentry、reading、
    verbose 全部变体及源码格式保留。
  - 官方语料 32 个示例（`30`–`32`、`40`–`42`、`50`–`53`、`60`–`66`、`70`–`76`、
    `80`–`82`、`91`、`93`–`96`，含 `94-labelprefix.tex`）全部真实 XeLaTeX+Biber
    重跑并断言文本/稳定；示例 `74` 仅因本机缺 babel-german，在内存验收副本中
    以 babel-american 替代完整 preamble 语言声明，语料原文件未改动（报告记录
    `adapted:true`）。
  - 数据模型：P698/P699 将项目实际提供的 `93-nameparts.dbx`/`95-customlists.dbx`
    交给真实 Biber 加载并核对姓氏/共作者输出；另运行缺失 `.dbx` 子用例，观察到
    biblatex 3.20 仅日志 `file '...dbx' not found`、XeLaTeX/Biber 退出 0 并回退基础
    数据模型。验收记录该上游回退并明确拒绝接受为支持（`upstreamFallbackAccepted:false`），
    浏览器配置同样 `datamodelSupported:false`、不执行 TeX。
  - P704 `bibencoding=latin1,texencoding=ascii`：Biber 生成 ASCII-only `.bbl`，
    重音字符以 LaTeX 转义（如 `family={M\"{u}ller}`、`\field{title}{\"{U}ber die Analyse}`），
    PDF 正确呈现 Jörg Müller / Über die Analyse；该组合下无 CJK 字体。
  - P702/P703：真实 PDF 可见 debug/draft 样式内容；浏览器 `styleMode:null`、
    `formatSupported:false`、`formatCitation(...)===null`，不模拟样式标题。
  - 中文/英文/中英混排条目均核对 PDF 文本、字体/glyph 与引用/书目 bbox；
    Raw 边界覆盖 P368 占位符、未知跟踪选项 `tracking=unknown`、未知宏
    `\mycite/\trackcite/\seenote/\mycites`、E236 `bibsample` 环境（整块 Raw）、
    畸形 `\cites` 保持源码精确往返；ProseMirror 引用编辑/撤销/重做保持兄弟节点与
    preamble 不变；article 正文/数学/引用/书目回归 PASS。

### 未实现 / 已知限制（待后续修复）

- 浏览器预览不执行 Biber/BibTeX、不读取 `.bcf/.bbl`；`biblatexCitation()` 始终
  `supported:false`/`formatSupported:false`，`formatCitation` 返回 null，不模拟
  任何 biblatex 样式标签、ibid、排序或日期格式；样式配置仅用于识别与能力描述。
- 自定义 `.dbx` 仅作为显式项目资源识别，不在浏览器执行其中 TeX/数据模型规则；
  上游 biblatex 对缺失 `.dbx` 的回退成功不被验收视为支持，真实项目缺失文件仍应
  由编译器日志/用户处理，不得伪造自定义字段输出。
- P704 latin1/ascii 仅在本机 Biber 2.20 下验证；未验证其他 Biber/biblatex 版本的
  编码约束，也未在该组合下声明 CJK 输出能力。
- 示例 74 的 babel-american 替代仅为内存验收适配（本机 TeX Live 2025 缺
  german.ldf），不改变语料与用户源文件；其他 Babel 语言组合未验证。
- 本地 P698/P699 测试条目与官方示例 `93`/`95` 的精简场景不同；官方示例使用其
  自带 `.dbx` 与 `biblatex-examples.bib` 验证，未表示通用自定义数据模型执行器。
- 引用模型仍不实现 refsection/refsegment 作用域拆分后的浏览器资源加载，也不新增
  引用历史/样式编辑 UI。

## 第 7 步：biblatex-chicago（P191、P718–P730）

### 已完成验证

- 生产改动仅在 `apps/web/src/editor/references.js`：增加 Chicago 样式映射/配置识别
  （`authordate`、`authordate-trad`、`authordate16`、`notes`、`notes16`、
  `authordate-trad16` 等及其 void/选项语义）、未知样式或选项冲突时不可执行且保持
  Raw、未知选项/跟踪宏/自定义环境保持源码忠实；浏览器仍不执行 Biber/XeLaTeX，
  `supported:false`/`formatSupported:false`、`formatCitation` 返回 null，不伪造
  Chicago 脚注、短注、ibid、noteref 或书目格式。
- 单元/集成回归：`tests/references.test.mjs` 等增加 Chicago 模式/选项、冲突与 Raw
  边界测试；源码往返、ProseMirror 引用编辑撤销/重做、article 文本/行内与显示数学
  回归通过。
- 真实外部验收：`tests/bib/block-3a-step7.mjs`，证据报告
  `tests/bib/block-3a/evidence/step7-20261216/step7-report.json`，0 failures。
  - 工具版本：XeTeX 3.141592653-2.6-0.999997 (TeX Live 2025)、Latexmk 4.86a、
    biber 2.20、BibTeX 0.99d (TeX Live 2025)、Poppler pdfinfo/pdftotext/pdffonts/
    pdftoppm 25.02.0；系统 `Intl` locale `zh-CN`、`LANG=LC_ALL=C.UTF-8`。
  - 14 个有效 P ID 全部 PASS：6 个本地案例（默认/P191、P718 authordate-trad、
    P721 authordate、P724 authordate16、P725 notes、P726 notes short）真实执行
    Biber + 多轮 XeLaTeX 至 `.aux` 稳定（每个 3 次 XeLaTeX，Biber 退出 0），记录
    命令/退出码、`.bcf/.bbl/.blg/.aux/.log`、PDF 文本、字体/glyph、分页与 bbox；
    8 个官方语料样本（P719–P720、P722–P723、P727–P730）全部真实重跑并核对差异：
    authordate/authordate-trad/authordate16 的标题大小写、引号、DOI/URL、页码与
    书目格式差异；notes/notes short 的完整脚注与短注；页码压缩
    （`433–60`、`168–79`、`425–46`）；annotation 条目（P720/P722/P728）；
    P729 noteref 交叉注（`see § 1, n. 6` 等）；P721/P718 等本地中文/英文/中英
    混排条目与 P723/P730 官方中文条目的文本、字体（KaiTi/SimSun/LMRoman/
    GentiumPlus/ShanHeiSun）与 bbox 行核对。
  - URL 断行：P722/P723/P728/P730 确认 PDF 中 URL 实际跨行断开；P729 样本声明
    `cmsbreakurl` 但其 PDF 不输出 URL，因此该样本未独立验证 URL 断行行为，仅验证
    其余 noteref/脚注/书目语义。
  - Raw 边界：同文档重复 Chicago 声明只采用首个有效配置且其余源码不丢；选项冲突
    使配置不可执行、不泄漏 authordate；缺失/未知 style 返回 `styleSupported:false`、
    `executable:false`；未知选项保留源码但不伪造格式；注释/verbatim 中声明不生效；
    `cmscustom` 环境与 `\cmsunknown` 自定义宏、未知跟踪选项保持 Raw 精确往返；
    源码编辑/撤销/重做不改变兄弟引用与 preamble。
  - P724 `authordate16` 独立识别与真实旧版格式（`doi:...` 与页码），不静默映射为
    当前 `authordate`；upstream 版本未安装时不得回退近似样式。
  - 已确认官方样本/语料未改动，全部适配仅发生在临时验收副本内存中：
    P719/P720/P722/P723 因本机 TeX Live 2025 缺 `german`/`french` Babel 语言，
    将 preamble 的 `[german,french,american]` 适配为 `[american]`（P723 保留原
    中文 `\babelfont[chinese-hant]{rm}{bsmi00lp.ttf}` 与 `\babeltags{zh=chinese-hant}`）；
    P728 因本机安装的 `cmsdocs.sty` 第 113 行含多余 `\show\@theenvalue` 导致中止，
    在 `\usepackage{cmsdocs}` 前以 `\makeatletter\n\let\show\relax\n\makeatother`
    等效中和（仅内存副本，语料原文件未改，语义内容/书目未改）。

### 未实现 / 已知限制（待后续修复）

- 浏览器预览不执行 Biber/BibTeX/XeLaTeX、不读取 `.bcf/.bbl`，不实现 Chicago 脚注
  追踪、短注、ibid、noteref 或书目样式输出；只识别并门控配置，`formatCitation`
  返回 null；真实 PDF 以外部 XeLaTeX+Biber 为权威。
- 浏览器不模拟 Chicago 的标题大小写转换、引号/标点细节、页码压缩、annotation、
  中文/英文姓名与 et al 规则、URL 断行或字体选择；相关视觉语义仅在真实 PDF 验收
  中核对。未新增设置/noteref/refsection UI，也未修改 `.bib` 面板或 citation-library
  编辑事务。
- 缺失/未知 Chicago style、选项冲突、未知选项值/跟踪宏、文档私有环境（如
  `cmscustom`）与自定义宏保持源码忠实 Raw；不会以普通 biblatex 样式近似或丢弃源码。
- 官方样本验收依赖本机 TeX Live 2025 的 Babel 语言与 `cmsdocs.sty` 限制，采用了
  上述仅内存适配；其他 TeX Live 版本、完整 Babel 多语言组合或修复后的
  `cmsdocs.sty` 未在本机验证。
- P729 样本 PDF 无可见 URL，因此 P729 的 `cmsbreakurl` 断行未独立验证；仅在
  P722/P723/P728/P730 验证了 URL 跨行输出。
- 未使用测试侧 `document.fonts.load()` 或任何伪造/跳过断言；外部编译工具仅在验收
  进程中执行，浏览器/单元测试从不调用 TeX 或声称工具成功。

## 第 8 步：amsrefs 直接数据与 BibTeX 互操作（P357–P359、P636–P638；E396、E397）

### 已完成验证

- 生产改动：`apps/web/latex/environment-definitions.mjs` 仅按 amsrefs 提供者注册 E396
  `bibdiv` / E397 `biblist` 及选项门控；`apps/web/latex/blocks.mjs` 导入 amsrefs
  `\bib` 条目的 key/type/字段，未知字段、坏字段、未知宏/可执行内容和占位选项保持
  source-faithful Raw；`apps/web/src/editor/latex-codec.js` 按已记录字段值范围无损写回；
  `apps/web/src/editor/references.js` 复用条目键、显式标签、重复键歧义和引用位置作为
  回引数据。未修改 `citation-library.js`、`.bib` 面板或新增 UI；浏览器不调用 TeX 工具。
- 单元/集成回归：`tests/environment-definitions.test.mjs`、
  `tests/reference-environments.test.mjs`、`tests/references.test.mjs` 104 项通过；
  覆盖 amsrefs 选项/提供者门控、直接条目导入与源码精确往返、字段编辑保留兄弟字段/
  注释/数学、未知字段/宏/占位符 Raw、ProseMirror 撤销/重做等。
- 真实外部验收：`tests/bib/block-3a-step8.mjs`，证据报告
  `tests/bib/block-3a/evidence/step8-20261216/step8-report.json`，0 failures、24 项 PASS。
  - 工具版本：XeTeX 3.141592653-2.6-0.999997 (TeX Live 2025)、Latexmk 4.86a、
    BibTeX 0.99d (TeX Live 2025)、Poppler pdfinfo/pdftotext/pdffonts 25.02.0。
  - P357/P636/P637/P638 各自独立运行直接 `\bib`、`.ltb`(`\bibselect`) 与实际 BibTeX
    三条工作流；每个样本多轮 XeLaTeX 至 `.aux` 稳定（至少 3 次 XeLaTeX）。仅 BibTeX
    工作流记录真实 `bibtex main` 退出 0、`.bbl` 含 `\bib` 条目和 `\bibstyle{amsra|amsrn}`；
    直接数据和 `.ltb` 工作流断言未调用 BibTeX，直接数据以 `.aux` `\bibcite` 稳定为据。
  - 三个工作流对 P357/P636/P637/P638 的 PDF 文本、字体签名与 bbox 布局对比全部一致：
    字母标签（`[KG94]`、`[Li01]`、`[Zha21]`）、`abbrev` 缩写（`D. E. Knuth and
    R. L. Graham`、`M. Li`、`X. Zhang`）与短刊名（`J. Number Theory`）、默认数字标签
    `[1]`/`[2]`/`[3]`、`backrefs` 回引 `↑1, 2` 及 hyperref 颜色链接均在 PDF 中核对，
    并检查中文（`集合论`/`科学出版社`）、中英混排题名及字体（LMRoman/CMMI/中文字体）。
  - P358 `[alphabetic,abbrev,lite]` 直接样本核对 `[KG94]/[Li01]/[Zha21]`、缩写与
    `J. Number Theory` 短刊名，PDF 无回引箭头；真实语料
    `arxiv-2611.22992/.../Generators_of_derived_category_and_toric_Frobenius_morphism.tex`
    完整编译通过，核对 `References`、`[AKMW02]`/`[Ach15]`/`[And25]`、
    `Int. Math. Res. Not.`、`Journal of the American Mathematical Society` 与 `↑25, 26`
    回引、`\bibstyle{amsra}`、LMRoman/CMMI 字体。
  - P359 `nobysame` 直接样本核对相邻重复作者均显示
    `Donald E. Knuth and Ronald L. Graham`（2 次），对照组（无 `nobysame`）仅显示 1 次
    且出现重复作者省略规则；真实语料
    `arxiv-2611.24675/.../DualGTSums.tex` 完整编译通过，核对 `References`、
    `[1] G. W. Anderson, Log-algebraicity`、`[2] G. W. Anderson, W. D. Brownawell`、
    `\bibstyle{amsrn}`。该语料加载 `lmodern`，数学字体为 `LMMathItalic` 而非 CMMI，
    报告按实际字体断言。两条真实语料对应的重复 `data/paper/arxiv/...` 路径经 sha256
    确认内容一致，仅作去重，不产生新语义。
  - 浏览器边界与历史：构造的 `bibdiv`/`paragraph`/`biblist`/注释/数学/中英混排源码
    导入→导出字节一致、再导入结构相等；修改条目标题字段后仅拼接字段值，保留兄弟字段、
    `% leading comment`、`label={[K]}` 与相邻 `\noindent Section text $z^2$. % keep`；
    坏字段（`unknown={B}`）、未知宏（`\MR{123}`）和占位 amsrefs 选项保持整块 Raw；
    ProseMirror history 撤销/重做恢复字段且不改变兄弟源码；article 文本、行内/显示数学、
    引用与书目回归 PASS。

### 未实现 / 已知限制（待后续修复）

- 浏览器不执行 XeLaTeX/BibTeX，也不读取外部 `.ltb`、`.bib`、`.bbl` 或 `.aux`；`.ltb`
  (`\bibselect`) 与 BibTeX 互操作只在外部验收进程中真实运行，浏览器不解析这些外部
  条目、不生成 BibTeX 标签，也不模拟字母标签排序、`abbrev`、`nobysame` 或 `backrefs`
  排版；真实 PDF 以 compiled XeLaTeX 为权威。
- 浏览器引用预览使用直接 `\bib` 条目中记录的显式字段/标签与引用节点位置提供标签和
  回引数据；没有显式 `label` 的 amsrefs 条目不按 amsrefs 字母标签规则猜测标签，
  回引仅表示引用位置列表，不复制 hyperref 页码箭头样式。
- 直接 `\bib` 字段解析保持严格：不支持的字段名、包含未知/可执行宏或未转义 `%`/
  通配展开的值、以及占位选项整块保持 Raw；语料中若出现此类条目，在编辑器内以 Raw
  编辑，不影响 XeLaTeX 原文编译。字段局部编辑只拼接已记录值范围；结构性增删条目或
  字段不猜测重写，保留原源码。
- 未新增 amsrefs 专用设置/编辑 UI，未修改 `.bib` 面板或 `citation-library.js` 编辑事务；
  未验证 .ltb/BibTeX 在浏览器内导入或将外部数据变成结构化节点的能力。

## 第 9 步：jurabib、europasscv-bibliography 与 hicite（P523、P782、P864；E196）

### 已完成验证

- 生产改动仅限 `apps/web/latex/packages.mjs` 的 provider 声明/配置视图、
  `apps/web/latex/environment-definitions.mjs` 的类作用域环境/宏包声明，以及
  `apps/web/src/editor/references.js` 的配套提供者隔离与 biblatex 可执行门控；
  修复 `declaredDocumentClass()` 对 `\\documentclass` 的识别（忽略注释/选项、
  大小写归一）。未修改 `citation-library.js`、`.bib` 面板或新增 UI；浏览器不调用
  TeX 工具，不伪造 jurabib/hicite/europasscv 引用标签。
- 单元/集成回归：`tests/references.test.mjs`、`tests/environment-definitions.test.mjs`、
  `tests/block-3a-step1.test.mjs` 97/97 通过；覆盖 P523 jurabib 声明/选项、
  `commabeforerest` 与 biblatex 冲突、hicite 法律模型/与 natbib 冲突、
  europasscv 类匹配 + P672 biblatex + `europasscv-bibliography` 可执行与类不匹配/
  缺少 biblatex/注释 `\documentclass` 拒绝、`bibexample`/`\readingcite`/`\defcitegroup`
  保持 Raw、结构化 `\cite[\S~12]{kkstrr}` 往返及 ProseMirror 撤销/重做。
- 真实外部验收：`tests/bib/block-3a-step9.mjs`，证据报告
  `tests/bib/block-3a/evidence/step9-20261216/step9-report.json`，0 failures。
  - 工具版本：XeTeX 3.141592653-2.6-0.999997 (TeX Live 2025)、BibTeX 0.99d
    (TeX Live 2025)、biber 2.20、Latexmk 4.86a、Poppler 25.02.0；
    hicite 语料包版本 `2022/07/20 Legal citation formatting and management`。
  - P523：从 `jurabib/docs/english/jbendoc.tex` 与 `german/jbgerdoc.tex` 提取可编译
    子例并真实执行 XeLaTeX+BibTeX（3 次以上 XeLaTeX 至 `.aux` 稳定），核对法律引用
    标点/短标题/多作者（`Kodal/Krämer, StrR, § 12`、`Kodal/Krämer, ZW`、
    `Kodal/Krämer/Bassenge, StrR, § 12`、`Kodal/Krämer, § 12` 单作品省略短标题）与
    书目格式（`Kodal, Kurt/Krämer, Joachim: ...`、`5th edition`、页码/§），英文/德文
    及中文/中英混排可见文本、字体（KaiTi/SimSun/LMRoman/CMMI）与 bbox 均核对；
    `.bbl/.blg/.aux/.log` 与 BibTeX 步骤记录。article 回归验证普通 `article` +
    `jurabib` + `\cite[\S~12]{kkstrr}` 与数学公式。
  - P782：原样复制语料 `europasscv/example/europasscv_bib_en.tex` 及
    `europasscv_bib.bib`（含 P672 biblatex 选项、`\documentclass{europasscv}`、
    `europasscv-bibliography`、`\bibliography`），真实执行 XeLaTeX→Biber→XeLaTeX×2；
    核对 PDF 文本 `This is a citation to my PhD Thesis [1].`、`PUBLICATIONS`、
    条目、TeXGyreHeros 字体与 bbox，`pdftohtml -xml` 记录 `<b>K. M. Smith Testington</b>`
    等粗体高亮；另派生中文/中英混排与 xeCJK/SimSun + P672 配置用例，核对
    `Citation [1, 2].`、`张三`、`中文书目`、`中文出版社`、SimSun 与粗体高亮。
    浏览器断言仅 europasscv 类 + P672+csquotes+europasscv-bibliography 类匹配时配置
    可执行且 `formatCitation` 为 null，article 类或缺少 biblatex 时拒绝。
  - P864：计划路径 `data/paper/open-source-property/sample/book.tex` 在语料中不存在，
    实际路径 `data/books/github/open-source-property/sample/book.tex` 存在并完整复制到
    临时目录（排除 book.pdf，记录 SHA 一致）；从 Makefile/aux/blg/源码判定后端为
    `none`，记录依赖文件检查（仓库提供 `hicite.sty`、`modbook.sty`、`editfile.sty`、
    `multichoice.sty`；本机缺 `histrings.sty`、`hisort.sty`、`hiabbrev.sty`），随后用
    仓库 TEXINPUTS 真实执行 XeLaTeX，退出码 1 且日志为
    `! LaTeX Error: File 'histrings.sty' not found.`。报告列入 `unverified`（非 PASS），
    不替换或近似包；浏览器仅声明 `hicite-legal` 模型/与 natbib 冲突，不猜测
    author-year 排序/标签，`bibexample` 及未知法律宏保持 Raw。
  - 浏览器检查：jurabib 与 biblatex 配置冲突为扁平 `{provider, conflictsWith}` 且
    不可执行；hicite 引用家族不支持且不产生浏览器预览；europasscv 类/环境仅在匹配
    类下归属；`bibexample` 即使局部定义也整块 Raw；`sample/book.tex` 导入/序列化
    字节级往返一致；ProseMirror 编辑/撤销/重做保留 Raw 兄弟节点与中文文本。

### 未实现 / 已知限制（待后续修复）

- P864 `hicite` 未验证：本机 TeX Live 2025 缺 `histrings.sty`、`hisort.sty`、
  `hiabbrev.sty`，导致 `hicite.sty`/`modbook.sty` 加载失败，无法得到真实 PDF 法律
  引用排版/字体/标点证据。需安装缺失依赖后重跑 `tests/bib/block-3a-step9.mjs`
  并核对 `journalfonts,italcase` 实际输出；在此之前 P864 标记 `unverified`，
  不得当作支持或回退成普通 author-year。计划中的 corpus 路径
  `data/paper/open-source-property/sample/book.tex` 不存在，使用实际路径
  `data/books/github/open-source-property/sample/book.tex`。
- 浏览器不执行 XeLaTeX/BibTeX/Biber，不读取 `.bbl/.aux`；jurabib 的
  `citationConfiguration` 为 null，不生成 author-year/法律标签预览，仅提供 provider
  声明、选项与冲突信息；hicite 仅声明法律引用模型/冲突，不猜测普通 author-year；
  europasscv-bibliography 仅在 europasscv 类 + P672 biblatex 配置下作为配套声明
  可执行，浏览器不伪造文献标签或表格书目排版，类外/缺少 biblatex 时不可执行。
- jurabib 历史法律包与 biblatex/natbib 不合并；`\cite`/`\cite[...]` 等可证明常规
  引用仍走现有 `tex-citations.mjs`/`reference-commands.mjs`/`references.js` 路径，
  `\readingcite`、`\defcitegroup` 及 `bibexample` 等类/法律专用宏或文档环境无完整
  语义时保持 source-faithful Raw，不丢弃原文。
- 未修改 `citation-library.js` 或 `.bib` 面板，未新增法律引用设置 UI；结构化引用
  （如 `\cite[\S~12]{kkstrr}`）编辑/撤销/重做仅覆盖既有普通 cite 节点路径，
  Raw 法律宏/环境不参与结构化编辑。

## 第 10 步：makeidx、index、imakeidx 与真实 makeindex/xindy 闭环（P085、P518、P520；E637；联合 P677–P679）

### 已完成验证

- 生产改动：`apps/web/latex/environment-definitions.mjs` 增加 `theindex` 的类/宏包归属与选项有效性；`apps/web/latex/reference-commands.mjs` 将 `\index` 纳入精确源范围命令；`apps/web/latex/blocks.mjs` 与 `apps/web/src/editor/latex-codec.js` 仅对可证明归属的 `theindex` 做结构化导入/无损写回；`apps/web/src/editor/references.js` 增加 `indexConfiguration`/`indexEntries`/`Index` 静态视图。未新增索引编辑 UI，未修改 `citation-library.js` 或 `.bib` 面板；浏览器不调用 TeX/makeindex/xindy，不生成或声称分页正确的索引。
- 单元/集成回归：`tests/environment-definitions.test.mjs`、`tests/references.test.mjs`、`tests/block-3a-step1.test.mjs` 覆盖 makeidx/index/imakeidx 归属与选项、标准类回退、`imakeidx[original]` 回退、依赖 `\makeindex` 的声明、未知选项/条件声明/分组声明/多索引宏包/占位符/局部覆盖的 `unresolved` 或 Raw 边界、`\index` 往返编辑/撤销/重做，以及正文/数学回归。
- 真实外部验收：`tests/bib/block-3a-step10.mjs`，证据报告
  `tests/bib/block-3a/evidence/step10-20261216/step10-report.json`，0 failures，`unverified` 为空。
  - 工具版本：XeTeX 3.141592653-2.6-0.999997 (TeX Live 2025)、biber 2.20、BibTeX 0.99d、makeindex 2.17、xindy 2.5.1、texindy 1.13、Poppler 25.02.0。
  - 每个用例在全新临时目录编译，预先写入陈旧产物并设置 epoch 时间戳；依次执行 XeLaTeX/所需后端/索引工具/后续 XeLaTeX 直至 `main.aux` 与索引输出内容连续稳定；记录 `.idx/.ind/.ilg/.log` 的完整内容、大小、哈希、新鲜时间戳及陈旧哨兵已被覆盖。自动 `imakeidx` 路径使用 `-shell-escape` 并逐文件核对日志 `runsystem(...)...executed.`；手动路径显式传入 `-o/-t`。
  - P677 + P085：语料 `20-indexing-single.tex` + biber + makeindex；核对 `.idx`/`.ind`/`.ilg`、索引标题与排序、`Piccato, Pablo, 1, 5`、`Almendro, José L., 2` 等 PDF 文本行、LMRoman 字体与 bbox。
  - P678 + P520：语料 `21-indexing-multiple.tex` 适配 babel 语言别名后执行三个 makeindex 流程（`.idx/.ind`、`.ndx/.nnd`、`.tdx/.tnd`）；核对 Subject/Name/Title Index 标题、多索引条目与页码 `1, 5` 及 PDF 文本/字体/bbox。
  - P679 + P518：语料 `22-indexing-subentry.tex` 走 `imakeidx` 自动 makeindex，核对 `name-title.idx/.ind/.ilg` 与 `year-title.idx/.ind/.ilg`、`runsystem` 日志、`\subitem` 与 PDF 双栏视觉顺序、子项缩进层次（Knuth/Computers、Aristotle/De Anima）、字体与 bbox。
  - P085：article + makeidx + `\makeindex` + 自定义 `\indexname`；makeindex 英文字母条目排序 `apple < Beta < Ranged < Zebra`、`@\textbf{Beta}!Subentry` 子项、`|(`/`|)` 范围生成 `Ranged, 1--2`（PDF `1–2`）、`.ind` 中 `\&` 转义还原核对、陈旧哨兵覆盖。
  - P518：ctexart + `imakeidx[xindy,noautomatic]` + 显式 `name=zh,title={中文索引}`；手动 texindy 中文/中英混排条目，核对 Unicode `.idx`、`.ind` 条目与视觉顺序（按 bbox 页/栏/y 坐标，而非扁平抽取顺序）、PDF 标题/页码行与 SimSun 字体。
  - P520：ctexart + `index` + 两个 `\newindex`（Mixed Subject Index/Names Index）；手动 texindy 分别生成 `.ind/.nnd`，核对中英文/混排条目、标题、页码行与 SimSun。
  - E637 自定义边界：memoir + makeidx 真实编译并生成有效索引 PDF；浏览器 `environmentOwner('theindex')` 仍为 `unresolved`，整块 `theindex` 保持 Raw 往返，`indexConfiguration` 仅静态声明且 `executed/sorted/paginated` 全为 false。
  - 浏览器检查：`indexConfiguration` 对 makeidx/imakeidx/index/自定义标题/多索引/未知选项的静态配置与 `externalTool` 未执行标记；`indexEntries` 的写入与结构化块分离；`refs.Index` 节点；可证明 `theindex` 导入/序列化字节往返；memoir/局部覆盖/格式错误/`\item[...]`/前置文本/`\index*{}`/空参数/未闭合/`\myindex`/畸形选项保持 Raw；ProseMirror 编辑/撤销/重做保持正文、数学与索引块。
  - 正文/数学回归：article+amsmath+makeidx 中英混排、行内/行间数学公式编译 PDF 核对文本、数学字体（CMMI）与索引生成。

### 未实现 / 已知限制（待后续修复）

- 浏览器只做静态分析：不执行 XeLaTeX/makeindex/xindy，不读取 `.idx/.ind/.ilg/.log`，不证明排序/页码/分页正确，也不生成最终 `theindex` 预览；编辑仅覆盖 `\index` 源码范围与可证明结构块的 Raw 保留，不提供索引面板或专用编辑 UI。
- `theindex` 结构化仅允许可证明归属：标准文类（article/report/book/extarticle/extreport/extbook/ctexart/ctexrep/ctexbook）、独立 `index` 或 `imakeidx`；`imakeidx[original]` 回退标准类。memoir 等自定义文类、局部 `\renewenvironment{theindex}`/局部定义、同时加载多个索引宏包、占位符/不可执行/未知/条件/分组声明、空或畸形/`\item[...]`/前置内容不可证明时整环境保持 Raw。
- `\index` 仅识别规范平衡参数形式（含可选排序选项），星号、空参数、未闭合、未知宏（如 `\myindex`）或畸形选项保持 Raw，不猜测或丢弃。
- 本机 xindy 的 `.ilg` 不记录输入文件名，只记录输出与 `Building indexentry-tree` 等条目；验收按实际内容核对，不伪造输入文件名检查。makeindex 默认输出记录名可能与 `-o` 同名冲突，验收显式使用 `-t` 指定日志；自动 `imakeidx` 需要 `-shell-escape`，禁用或缺少工具时不能自动生成。
- 实际排序/分组依赖 makeindex 与 xindy 语言规则：makeindex 英文大小写不敏感且按 ASCII 规则排序；xindy 中文/混排按 `-L`/`-C utf8` 规则分组（可能先出现默认分组再拉丁字母组）。浏览器不模拟这些排序或页码合并规则，仅给出原始条目与声明。
- 本步未验证其他 locale/自定义 xindy 模块、splitindex 分批合并、复杂 `\index` 排序/格式化语法（如 encapsulator 全组合）及 memoir 之外的自定义 `theindex` 排版；这些仍保持 Raw/未声称支持。

## 第 11 步：acronym 与 acro 首用状态、列表和版本敏感语义（P348、P630；E554）

### 已完成验证

- 生产改动：`apps/web/latex/packages.mjs` 固定 acronym 1.50（2025/01/17）与 acro 3.8（2022/04/01）版本能力；`apps/web/latex/environment-definitions.mjs` 将 E554 `acronym` 归属到 acronym 包并保留 local/class/unresolved 优先级；新增 `apps/web/latex/acronyms.mjs` 解析环境声明、命令状态、acro 声明/模板/使用次数与列表；`apps/web/latex/blocks.mjs`、`inline.mjs`、`latex-codec.js`、`references.js`、`source-sync.js`、`main.js` 接入结构化 acronym/acronymList 节点、无损序列化、撤销投影与顺序状态；未新增编辑 UI，浏览器不执行 TeX，不读取 `.aux`。
- 单元/集成回归：`tests/block-3a-step11.test.mjs` 17/17 通过；覆盖 P348/E554 归属与 1.50 固定、P630 acro 3.8 `accsupp` 无加载/属性支持且不改写、环境重复 `\acro` 行/最宽标签/序列化、首用/后续/星号/短/长/全/复数/大小写/reset/逐 ID 状态、acro 声明/template/single/minimal-usage/alt/foreign/复数覆盖/use/reset/列表过滤与排序、acronym 拒绝 acro 专有命令、ActualText 属性接受但 `accsupp=` 属性 Raw、失败段落回滚状态、未知/畸形/混合归属 Raw、中文/英文/混排可见文本、源码投影编辑/撤销、article 文本/数学与列表共存。
- 真实外部验收：`tests/bib/block-3a-step11.mjs`，证据报告 `tests/bib/block-3a/evidence/step11-20261216/step11-report.json`，0 failures，`unverified` 为空。
  - 工具版本：XeTeX 3.141592653-2.6-0.999997 (TeX Live 2025)、Poppler 25.02.0；`kpsewhich` 固定 acronym.sty `\ProvidesPackage{acronym}[2025/01/17`（v1.50）与 acro.sty 2022/04/01 v3.8（记录路径、版本行与 SHA-256）。
  - 语料 `acronyms-example.tex`：仅移除本机不可用的 `babel` `ngerman` 加载行（保留全部 acronym 声明/使用，记录原始/适配 SHA）；真实 XeLaTeX 2 轮至 `.aux` 稳定，核对 45 条重复 `\newacro`、`\acronymused{KDE}`、日志 `acronym 2025/01/17 v1.50`、首用全称/后续短形、列表 45 行与 LMRoman 字体/bbox。
  - 语料 programmierparadigmen `Abkuerzungen.tex`：以最小 scrbook/acronym 包装真实章节文件，2 轮至 `.aux` 稳定，核对 16 条 `\newacro`、德语变音条目、AST/DEA 可见文本与 PDF 字体。
  - 自建 acronym 命令用例：覆盖首用/后续/星号/短/长/全/复数/大写/reset/逐 ID 状态、`[WIDEST]` 最宽标签、中英混排条目；真实 PDF 可见文本与浏览器模型逐项一致；另用不同 widest 标签对照，证明描述 bbox xMin 随最宽标签移动。
  - 自建 acro 用例：覆盖声明/template/single/minimal-usage/星号/复数/reset/列表过滤排序（`single=true,minimal-usage=1` 时仅输出 usage>1 的条目）与中文/英文/混排；真实 PDF 文本与浏览器模型一致；`short-acc/long-acc` 接受为结构化属性且源码不重写。
  - ActualText 对照：同一可见源分别不带/带 `short-acc={SPOKEN},long-acc={LONG SPOKEN}` 两轮 XeLaTeX；`pdftotext` 抽取分别为可见全称/短形 vs `LONG SPOKEN`/`SPOKEN`（记录差异），而 `pdftoppm -r 72 -gray` 渲染 PGM SHA-256 完全一致，证明 ActualText 改变抽取文本而非可见 glyph。
  - P630 语料 `exsheets_en.tex`：原文件真实 XeLaTeX 失败并保留日志 `File 'libertinehologopatch.sty' not found`（不替换依赖）；从原 preamble 精确抽取 `\usepackage[accsupp]{acro}` 与三个 `\DeclareAcronym` 复现 acro 3.8 日志：`Package acro Warning: Unknown option `accsupp'` 与 `! Package acro Error: You tried to set the property `accsupp' ... This property does not exist`，无页面输出；P630 保持 Raw/版本敏感，不跨版本声称历史行为。
  - 浏览器/历史/回归：`browser` PASS（P348/E554 模型、重复行、P630 Raw、无 `short-acc` 改写）；`history` PASS（acronym 源码投影修改散文并精确撤销、acro `\acreset{api}` 零宽节点无损往返、article 文本/数学+列表模型）；article 真实 XeLaTeX 编译核对 acronym 全称/列表与数学公式。

### 未实现 / 已知限制（待后续修复）

- 浏览器只做源码静态分析和可见文本预览，不执行 XeLaTeX、不读取 `.aux`，因此不证明多轮使用状态/分页/列表最终排版与 compiled TeX 逐像素一致；可见输出以外部真实 XeLaTeX PDF 为权威。
- acronym/acro 仅支持已证明的精确语法子集：未声明 ID、未知/不支持属性（含 acro `format`/`pdfstring` 等非本步属性与 `accsupp=`）、畸形参数/环境、同时加载冲突、局部/类重定义或未解析归属整块保持 Raw；不猜测或丢弃源码。
- acro `\printacronyms` 目前仅支持无参数精确形式；带可选参数/自定义模板等保持 Raw。acronym 的 `\acfi/\acfip/\acsu/\aclu/\acused` 等未建模命令保持 Raw；`\acuse` 仅 acro 接受。
- acro ActualText 属性在浏览器模型中接受并保留源码，但浏览器预览不模拟 PDF ActualText 抽取差异（仅显示可见文本）；真实差异由外部 PDF 对照验证。P630 `accsupp` 历史 TeX Live 未安装，无法跨版本验证；本机结论仅针对 acro 3.8。
- 语料 `acronyms-example.tex` 的 `babel ngerman` 在本机 TeX Live 2025 不可用，证据用例仅移除该语言加载行；未修改语料文件。
- 未新增 acronym/acro 声明或列表编辑 UI，未修改 `.bib` 面板/`citation-library.js`；结构编辑仅通过既有 Raw/原子节点与源码投影完成。

## 第 12 步：glossaries、glossaries-extra 与真实 makeglossaries/makeindex/xindy 闭环（P462、P463、P464、P855、P856；E636）

### 已完成验证

- 生产改动：`apps/web/latex/glossaries.mjs` 解析提供者/版本（固定 glossaries 4.56 2025/03/03、glossaries-extra 1.57 2025/03/04）、选项语义、条目声明、使用命令/plural/首用与 reset/unset 状态、列表生成及正文 print 命令；`apps/web/latex/packages.mjs`、`environment-definitions.mjs` 固定版本能力与 E636 `theglossary` 归属；`apps/web/latex/blocks.mjs`、`inline.mjs`、`src/editor/latex-codec.js`、`references.js`、`source-sync.js`、`main.js` 接入结构化 glossary/glossaryList 节点、无损序列化、源码投影撤销与列表延迟终结（`finalizeGlossaryLists`，支持列表出现在使用之前的文档）。未新增 glossaries 编辑 UI，未修改 `.bib` 面板/`citation-library.js`；浏览器不执行 TeX/makeglossaries/makeindex/xindy，不读取 `.glo/.gls/.aux`。
- 单元/集成回归：`tests/block-3a-step12.test.mjs` 14/14 通过；覆盖提供者/版本/选项组合与冲突、E636 归属及局部/memoir/显式 Raw、综合命令/plural/状态/reset/unset/glsaddall、索引部分与 addall、sort=use 与默认顺序、P855 nonumberlist 属性与标点、P856 xindy/toc/section 与默认 chapter 标题、P464 postpunc 分号/none/默认、print 命令缺失声明/未支持选项/外部加载/正文 input/未支持路由、未支持属性/局部宏/畸形/未声明 Raw、中英混排、源码投影编辑/撤销/数学回归、相邻行内数学不污染声明扫描、print 位于使用之前时列表行仍汇总全篇使用。
- 真实外部验收：`tests/bib/block-3a-step12.mjs`，证据报告 `tests/bib/block-3a/evidence/step12-20261216/step12-report.json`，0 failures；`unverified` 记录下列限制。
  - 工具/版本：XeTeX 3.141592653-2.6-0.999997 (TeX Live 2025)、makeglossaries 4.56、makeindex 2.17、xindy 2.5.1、Poppler 25.02.0；`kpsewhich` 固定 glossaries.sty `2025/03/03 v4.56`、glossaries-extra.sty `2025/03/04 v1.57` 及 SHA-256。每个用例在全新临时目录编译，核对 `.glo/.gls/.glg/.ist/.xdy/.aux/.log` 新鲜度与 `.aux` 稳定，真实 XeLaTeX 前/后轮次执行 makeglossaries。
  - P462：真实 xelatex+makeglossaries+makeindex，PDF 文本/bbox `API Application Programming Interface. 1`、`Apple fruit. 1`，`.gls` 含 `\begin{theglossary}` 与条目，浏览器产物行 `[api,apple,cli]`。
  - P463：默认与 `[sort=use]` 两版真实 PDF 列表顺序差异与浏览器行顺序均核对。
  - P855：有/无 `nonumberlist` 对照，编号版含 `. 1`、nonumberlist 在 `.` 后结束且 `.glo` 仍保留 location；浏览器 `numberList` 与标点不变。
  - P464：`postpunc=;`、`postpunc=none` 与默认三版真实 PDF 对照；实测 glossaries-extra 1.57 默认为无标点（如 `Apple fruit 1`），与 glossaries 默认 `.` 不同，模型按实测修正。
  - P856：report 类 `[xindy,toc,section=section]` 真实 makeglossaries 调用 xindy、生成 `.xdy`、`.aux` 含 `\contentsline {section}{Glossary}`、PDF 标题与首用可见，浏览器 indexing xindy/toc/section 与源码 `\printglossaries%` 保留。
  - P856 语料配置核对：计划引用的 `texse-18483/question.tex` 使用 `xunicode,xltxtra,accsupp` 与局部 `\acUSA` 宏，并非 `xindy,toc,section=section`；实际配置位于 `activation-functions/main.tex` 第 70 行。该完整语料是 pdfTeX 导向，在本机 XeLaTeX 下因 `\pdfoutput=1` 未定义控制序列预期失败（不替换包/不改语料）；证据使用精确同配置的最小 article 文档 + 原 `glossary.tex` 真实编译，核对 acronym、glossary 列表、`.aux` TOC 条目与 xindy；浏览器对原主文件给出 invalid `external-definitions-unresolved`/未解析 Raw，对精确配置给出 xindy 模型。
  - 中文/英文/混排：ctex + glossaries 真实 XeLaTeX+makeglossaries 编译，核对 PDF 可见文本、SimSun/拉丁字体与浏览器显示及 4 行列表。
  - E636：生成 `.gls` 的 `\begin{theglossary}/\end{theglossary}` 边界核对；包拥有时结构化，局部 `\renewenvironment{theglossary}` 返回 `glossary-owner-unresolved` 整块 Raw，显式作者环境保持 Raw。
  - 正文/数学回归：article + 行内/行间数学 + 词汇表真实编译与结构模型一致；`history` 投影编辑/撤销保留 `\gls{api}`、`\gls{beta}`、`\glsreset{api}`、数学及 print title，零宽节点无损往返。
  - 浏览器/语料检查：arxiv 19 条 inline `\newglossaryentry`、8 个索引使用、列表位于所有使用之前但最终 8 行、`List of Notations` 标题保留、相邻数学 Raw 不污染声明；write-math `\loadglsentries` 外部定义保持 Raw；Pflichtenheft `nonumberlist` 与正文 `\input{Glossar}` 为 externalContent 且 print 保持 Raw；texse `unresolved-glossary-macro:acUSA` 保持 Raw。

### 未实现 / 已知限制（待后续修复）

- 浏览器只做源码静态分析：不执行 XeLaTeX/makeglossaries/makeindex/xindy，不读取 `.glo/.gls/.aux`，不证明最终排序、页码/位置、分页或生成列表排版与 compiled TeX 一致；可见列表仅显示模型行，不伪造页码。
- 外部加载的词汇表定义（`\loadglsentries`）与正文 `\input`/`\include` 引入内容不读入浏览器模型；相关 print 命令保持字节保真 Raw，相关上下文标记 `externalContent`/`external-definitions-unresolved`。
- 未支持的 glossaries 选项/属性/路由、字段内局部宏、条件/分组/局部声明、未声明 ID、畸形或未闭合参数保持 Raw，不猜测或丢弃源码；`theglossary` 仅在可证明 glossaries/glossaries-extra 拥有时结构化，局部覆盖/显式作者环境/未解析归属（含 memoir）保持 Raw。
- xindy 中文/混排排序规则未精确建模：浏览器行顺序为确定性键顺序，不是 xindy 排序模拟；证据中中文用例使用默认 makeindex 路由，xindy 仅用英文 P856 验证路由与产物。多提供者组合冲突、复杂样式/模板/自定义 glossary type 等未声称支持。
- P856 计划语料引用与实际配置不符（texse-18483 vs activation-functions main.tex），且 activation-functions 完整源在 XeLaTeX 下因 `\pdfoutput` 预期失败；真实证据使用同配置最小文档+原 glossary.tex。未修改语料文件，未新增 glossaries UI。

## 第 13 步：收口文档专用、自定义、占位、畸形和过时项目（E196、E236、E399、E670；复核 E636/E637、P368/P947、P630、P191）

### 已完成验证

- 生产改动：`apps/web/latex/environment-definitions.mjs` 仅在合并类/样式文件定义时保留 `origin === 'document'` 的局部定义优先级，防止已加载的类/样式文件覆盖当前文档局部 `\newenvironment`/`\renewenvironment`；`environmentOwner()` 继续按 local/class/package/unresolved 顺序归属。未修改 `blocks.mjs`、`latex-codec.js`、`packages.mjs` 的既有 Raw/占位/版本敏感边界，未新增 UI，浏览器不调用 TeX/外部工具。
- 单元/集成回归：`tests/block-3a-step13.test.mjs`、`tests/environment-definitions.test.mjs`、`tests/parser-robustness.test.mjs`、`tests/source-block-roundtrip.test.mjs` 90 项通过：
  - E196 `bibexample`、E236 `bibsample`、E399 `citations`、E670 `bibitemlist` 局部定义整块 Raw；导入→导出字节一致、再导入模型相等、源码投影编辑只改正文且保留 Raw、ProseMirror history 撤销/重做逐字节恢复且不改前后正文。
  - 语料证据（只读、不改原文）：`jbendoc.tex`/`jbgerdoc.tex`（latin1 保留字节）、biblatex `50–53-style-authoryear*.tex`、`ltx3info.tex` 均由文档局部 `\newenvironment` 拥有；`ltnews01.tex` 由同目录 `ltnews.cls` 类文件定义拥有（origin `ltnews.cls`）；首个环境片段均整块 Raw 且通过往返/再导入/投影/历史检查。
  - E636/E637/E670 memoir 边界：合成 `memoir.cls` 经 `readFile` 提供定义时三环境均为 document/`memoir.cls` 且整块 Raw，glossary 上下文为 `glossary-owner-unresolved`；无类文件时 `theindex`/`bibitemlist` 为 unresolved、`theglossary` 为 package 但实测仍整块 Raw；`memman.tex` 中三者仅出现在 `lcode` 代码示例上下文，片段保持 Raw 字节且不被误解析为结构环境。
  - P368/P947：字面 `...` 保留 `optionsRaw:'...'`、`placeholderOptions:['...']`、`placeholder:true`、`executable:false`、`backend:null`，`citationConfiguration` 不可执行且 reason 为 placeholder，`formatCitation` 返回 null，biblatex `refsection` 归属 unresolved，源码声明与正文 `...` 原样保留并支持投影/历史。
  - P630：acro 固定版本 3.8（2022/04/01），`accsupp` 加载选项与属性仍不支持、`accsuppRewrite:false`；`createAcronymContext` 返回 `acro-options-unsupported`；源码、声明属性和正文投影/历史不改写；语料 `exsheets_en.tex` 的 `\usepackage[accsupp]{acro}` 与 `accsupp = ...` 属性保留（未改写、未替换包）。
  - P191：合成文档重复活动声明 `biblatex-chicago` 两次时 `loads.length=2`、`repeatedLoads.length=1`、`optionClashes.length=1`，配置保留首次有效 `chicago-notes`（`styleSource:'default'`）且不可执行、`backend:null`；两个声明、`\verb` 内联示例和 `verbatim` 示例源码全部保留并支持投影/历史；语料 `biblatex-chicago.tex` 活动前言无 provider（内联示例不被当作加载），全文导入/导出保留示例字符串。
  - 反例：未闭合环境、非法参数、未知宏、注释、CRLF（Raw 节点精确 CRLF 字节）、自定义 `\newenvironment` 与 `environmentDepth:33` 深度超限均保持整块 Raw/字节，不崩溃、不丢内容。
- 静态验收脚本：`tests/bib/block-3a-step13.mjs`，证据报告
  `tests/bib/block-3a/evidence/step13-20261216/step13-report.json`，19 cases，0 failures；记录 11 个语料文件 SHA-256/出现次数/片段哈希、所有者、配置/能力字段、投影/历史结果与 `browser` 检查。报告明确 `externalToolsExecuted:false`、`pdf.status:'not-applicable'`，本步无可支持的可见输出，未伪造 PDF 成功。

### 未实现 / 已知限制（待后续修复）

- 本步目标均为文档内私有环境、占位或版本敏感项，按设计保持整块 Raw/不可执行，不提供浏览器可见渲染；因此没有把文档类私有定义移植为通用预览，也未声称新的 XeLaTeX/PDF 视觉证据。真实 PDF 行为仍取决于原文档类及完整依赖。
- P630 `accsupp` 仅对应当前本机 TeX Live 2025 的 acro 3.8（2022/04/01）；未验证其他 acro/TeX Live 历史版本的 accsupp 行为，也不据此改写 `accsupp` 为 `short-acc`。
- 语料 `biblatex-chicago.tex` 活动前言未加载 `biblatex-chicago`，内联示例仅作源码保留证据；重复活动声明的“首次有效配置”结论来自合成文档测试。
- 语料 `memman.tex` 中 `theindex`/`theglossary`/`bibitemlist` 仅出现在 `lcode`/正文说明上下文，且语料不含 `memoir.cls`；memoir 类文件归属以合成 `readFile` 边界验证，未声称从语料恢复了 memoir 类定义。
- CRLF 整篇文档的既有段落序列化仍按规范化 LF 分隔符写回（本次未改动段落序列化器）；本步仅保证 Raw 环境节点及片段保留原始 CRLF 字节，整篇混合/CRLF 字节级保存限制仍存在。
- 深度超限的 Raw 判定已测试；但既有深层嵌套文本环境 `serialize()` 的指数级耗时属于本步范围外的既有问题，未在本次修复。

## 第 14 步：全量回归、验收聚合与逐项能力表

### 已完成验证

- 生产语义未改动，未新增 UI，未触碰 LuaLaTeX。仅修复第 14 步真实验收暴露的测试/验收工具缺陷：
  - `tests/bib/verify-xelatex.mjs`：Windows 上 Node v24.14.1 的 `fs.cpSync` 复制中文目录路径会静默以退出码 127 终止；改为递归 `mkdirSync`/`readdirSync`/`copyFileSync` 复制，使 `--acceptance` 能实际运行全部验收夹具。
  - 两个中文验收夹具 `tests/bib/acceptance/bibtex-crlf-中文/main.tex`、`tests/bib/acceptance/biblatex-中文/main.tex`：由 `article`+`fontspec` 改为 `\documentclass[UTF8,fontset=fandol]{ctexart}`；原夹具虽编译结束但缺少 CJK 字形（Missing character），PDF 抽取文本不含期望中文。`tests/bib/acceptance.test.mjs` 增加夹具显式选择 CJK 字体的回归断言。
- 全量重跑证据目录：`tests/bib/block-3a/evidence/step14-20261216/`，包含 `rerun-summary.log`、`stepN.log`、`stepN-report.json`（N=2..13）、baseline-run、`unit-tests.log`、`build.log`、`verify-xelatex.log`、`verify-xelatex/acceptance-report.json`、`verification-metadata.json`、`step14-report.json`、`capability-table.md`。所有步骤/聚合命令退出码均为 0。
  - 第 1 步基线：PASS 3（en/zh/mixed）。
  - 第 2–13 步状态记录（按报告实际执行）：step2 PASS 5；step3 PASS 10；step4 PASS 26、UNVERIFIED 1（P276）；step5 PASS 37；step6 PASS 67；step7 PASS 17；step8 PASS 24；step9 PASS 7、UNVERIFIED 1（P864）；step10 PASS 10；step11 PASS 10；step12 PASS 11；step13 PASS 21、not-applicable 1（按设计无 PDF，`externalToolsExecuted:false`、`pdf.status:'not-applicable'`）。
  - 相关既有测试：`node --test tests/block-3a-step1.test.mjs tests/block-3a-step11.test.mjs tests/block-3a-step12.test.mjs tests/block-3a-step13.test.mjs tests/environment-definitions.test.mjs tests/parser-robustness.test.mjs tests/source-block-roundtrip.test.mjs tests/reference-environments.test.mjs tests/references.test.mjs tests/xelatex-references.test.mjs tests/bib/tex-citations.test.mjs tests/bib/*.test.mjs tests/ui/citation-library.test.mjs`，exit 0，489 tests / 489 pass / 0 fail；日志 `unit-tests.log` SHA-256 `519e840037f79961db1246a3a25e780f7acd98f820e55440a8e0ccd0c8f49135`。
  - `npm run build`，exit 0，esbuild Done in 600ms；`apps/web/editor.mjs` 6,882,987 bytes，SHA-256 `5d2181992f2e2699300faf2e355da3be9f77a1cbb539344b5a144291bc0fed65`；`build.log` SHA-256 `6d2b8208bfd3efa557e1ab76a72a87c32b83a2d78626e8fa20a68b4ae5c4ae5b`。未启动 web 服务，因此未做运行中服务的 bundle 提供验证。
  - `node tests/bib/verify-xelatex.mjs --acceptance --out=tests/bib/block-3a/evidence/step14-20261216/verify-xelatex`，exit 0；6 个用例全部 PASS（bibtex/biblatex 的 `.bbl` 与 PDF 文本一致，bibtex-crlf-中文、biblatex-中文、duplicate-key 预期失败、missing-resource 预期失败）；报告 SHA-256 `da61df9da533327d4316e9cd67ecdf8dbd4984d70437faea09a9fdbe8d999f93`，日志 SHA-256 `5b94786f0adc6dae22dd2fbb6a8fea2ebf36a98ef4ca1b2a8cd157a9e21c6ce5`。
  - 验收聚合：`node tests/bib/block-3a-step14.mjs --evidence=tests/bib/block-3a/evidence/step14-20261216 --out=tests/bib/block-3a/evidence/step14-20261216/step14-report.json`，exit 0，`PASS: step 14 acceptance (123 IDs, 0 errors)`。
- 逐项能力表（123 个唯一 ID = 111 P + 12 E，逐项绑定对应步骤 PASS 与 PDF 文本/font/bbox 证据，不使用同包另一选项覆盖失败 ID）已写入 `docs/xelatex-documentclass-audit/3a-acceptance-matrix.md` 的“第 14 步最终逐项能力表”，并由 `step14-report.json` 的 `capabilities` 与 `capability-table.md` 机器可读记录：
  - 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据：113 项。
  - 有意 Raw：8 项（placeholder 2：P368/P947；version-sensitive 1：P630；class-specific 1：P782，仅 europasscv 类内另有真实 PDF 证据且类外不视作可执行；document-custom 4：E196/E236/E399/E670）。
  - 未验证及原因：2 项（P276 biblatex `style=apa` 本机缺 biblatex-apa.sty/依赖；P864 hicite `journalfonts,italcase` 本机缺 histrings/hisort/hiabbrev；未替换包、未猜渲染）。
- 证据完整性：各步骤报告保留可重复的命令、退出码与 stdout/stderr 日志（如 `steps`/`xelatexSteps`）、多轮收敛（`xelatexRuns`/`auxStable`）、适用辅助产物（`.tex/.bib/.aux/.bbl/.bcf/.blg/.idx/.ind/.ilg/.glo/.gls/.glg`）、产物新鲜度字段、PDF 抽取文本/字体/bbox 及 `step14-report.json` 计算的稳定 SHA-256（逐用例字段哈希、报告/日志/构建产物哈希）。实际工具版本记录在 `step14-report.json` 的 `externalTools.toolVersionsByStep`（如 XeTeX 3.141592653-2.6-0.999997 (TeX Live 2025)、Biber 2.20、BibTeX 0.99d、Latexmk 4.86a、Poppler 25.02.0；LuaLaTeX 仅版本探测，未编译/未验证）。

### 未实现 / 已知限制（待后续修复）

- 浏览器/HTML 预览仍只做静态语义与 DOM 验证，不执行 XeLaTeX/BibTeX/Biber/makeindex/xindy/makeglossaries，不读取运行产物，也不具备 shell-escape 或真实外部工具执行能力；最终视觉权威仍是 compiled XeLaTeX PDF。
- P276、P864 因本机依赖缺失保持“未验证及原因”，未通过替换宏包或退回相近样式伪造通过；后续需在具备对应 `.sty` 实测版本的环境重跑第 4/9 步。
- 有意 Raw 项及其边界（包括 P782 类外、P630 当前 acro 3.8 版本边界、E636/E637/E670 memoir/局部覆盖边界、P368/P947 占位符）不提供猜测渲染；其真实行为属于原文档类/宏包上下文。
- 第 13 步为静态边界验收，按设计无 PDF 证据；未声称新的 XeLaTeX 视觉结果。
- 本轮未启动 web 服务验证实际服务的 `editor.mjs`；未提交或推送任何更改。
