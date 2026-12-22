# 块3B未实现 / 未验证项

本文件记录块3B实施过程中无法实现、未安装或保持 Raw 的项目，供后续修复。任何 `unavailable`、`raw-*` 或 `unimplemented` 都不等同于完成支持。

## 1. 本机 TeX Live 2026 不存在的文档类（16 项）

以下类在 2026-12 的本机 TeX Live 2026 中经 `kpsewhich <name>.cls` 均查无文件（部分为语料仓库自带类或私有模板），浏览器不伪造 profile，不声称其版式：

- D106 `firmenci`（—）
- D107 `FPSAC2027`（`submission`）
- D109 `iso9000p`（`a4paper,twoside`）
- D112 `protokol`（`a4paper,twoside`；与已安装的 `protocol` 类不同）
- D129 `sn-jnl`（`pdflatex,sn-mathphys-num,iicol`）
- D130 `titlescreen`（—）
- D197 `checkin`（—）
- D200 `computing`（—）
- D212 `gedichte`（—）
- D213 `ibl`（—）
- D214 `ieice`（`paper`）
- D234 `minutes`（`a4paper,twoside`）
- D238 `poetry`（—）
- D280 `sn-jnl`（`pdflatex,sn-mathphys-num`）
- D281 `SNmult`（`graybox`）
- D283 `stacks-project`（—）

行为：`isSpecializedClass()` 为 false，`specializedClassProfile()` 返回 null，`typesetProfile()` 保持 `pageLayout.authoritative=false` 与 `paragraphContext.frame='display'`；选项原样留在源码并出现在 `unsupportedClassOptions`（无选项时为空）。若后续在 TeX 发行版或项目中获得真实类文件，需按块3B 的方式重新实测后单独补充。

## 2. 本机 TeX Live 2026 不存在的宏包（5 项）

- P051 `deslides`（—）
- P073 `present`（—；语料中为 Hefferon 仓库本地包）
- P899 `ibltext`（—；`ibl` 类的配套本地包）
- P977 `presentation`（—；语料中为项目本地 `presentation.sty`）
- P1029 `syllabus`（—；语料中为 Hefferon 仓库本地包）

行为：`specializedPackageConfiguration()` 仍逐字报告声明、选项与源码范围，但 `availability='unavailable'`、`flags` 含 `unavailable`；浏览器不尝试加载或模拟它们。

## 3. 已安装但只读报告的宏包（6 项）

- P178 `fr-fancy`
- P224 `contract`
- P275 `authblk`（—）
- P362 `authblk`（`affil-it`）
- P423 `fr-longtable`
- P958 `orcidlink`

行为：本机 TeX Live 2026 中存在对应 `.sty`，`specializedPackageConfiguration()` 报告 `availability='installed'`、`flags` 含 `unimplemented`，保留首次有效加载、逐字选项、范围、重复加载/冲突、忽略声明与 opaque 判定；但浏览器**不**实现 floatrow 浮动体版式、合同排版、`authblk` 作者/通讯地址重排或 ORCID 图标/链接抓取。`contract` 环境归属已在 `environment-definitions.mjs` 登记为 package owner，但环境导入器未实现（见下）。

## 4. 占位符文档类行

- D201 `elsarticle` 的选项为字面 `<options>`：这是语料模板占位符，不是可解析类选项。`classDeclaration()` 将其列为 `unsupportedClassOptions=['<options>']`，`typesetProfile()` 回退为非权威版式，声明保持 Raw。

## 5. 未验证/未建模的类选项

专用类的选项白名单只包含块3B 实际验证过的选项与组合：

- beamer：`bigger`、`smaller` 不在白名单；`aspectratio` 仅接受已测比例表与三位/四位数字比例；未知选项（包括 beamer 自身会吞掉的未知选项）在本实现中使 `specializedClassProfile()` 返回 null，回退非权威路径，而不是猜测默认版式。D186 `demo` 已实测并按默认版式处理。
- IEEEtran：`9pt` 必须搭配 `technote`；`technote` 仅支持 9/10pt；其余未列入白名单的 IEEEtran 选项不支持。
- elsarticle：`1p/3p/5p` 要求 10pt、不得同时声明 `letterpaper` 或 `review`；非 jtype 模式的 `review` 要求 10pt；未列入白名单的选项不支持。
- europasscv：`nodocument` 要求 `a4paper` 与 `12pt`；非 `nodocument` 模式只接受 10pt；未知选项不支持。
- powerdot：只接受精确的已测 `size=10pt,letterpaper,landscape,display=slidesnotes` 组合（可附加白名单内无尺寸影响选项）；缺任一必需键即回退。
- protocol：必须同时给出 `a4paper,twoside`；seminar：`article` 模式选项须全部属于已测 article 集合，幻灯片模式需 `landscape` 或 `slidesonly`，两者不得混用；其他组合回退。
- 所有专用类的未知选项都会回退为非权威并在 `unsupportedClassOptions` 报告，不会静默套用默认版式。

## 6. 保持 Raw 的 22 个环境

- 类专用但未建模：E320 `ecvitemize`、E402 `europasscv`（europasscv 类专用，已登记类归属但不重建简历/列表语义）。
- 包提供但未建模：E367 `contract`（`contract` 包所有者已登记，未实现合同排版语义）。
- 其余无本机标准提供者/未建模（文档自定义或出版商专用）：E143 `credit`、E148 `editorial`、E313 `slide`、E344 `framed`、E354 `blockarray`、E412 `steckbrief`、E440 `slide*`、E467 `graphicalabstract`、E468 `highlights`、E501 `acknowledgments`、E553 `ack`、E574 `coverpages`、E595 `lecture`、E603 `mybeamer`、E610 `nameparts`、E671 `biosketch`、E685 `contribution`、E687 `cvcolumns`、E724 `infoaddress`。

以上环境均整块保持字节保真 Raw 并可往返；`environmentOwner()` 可能报告 `class`/`package`/`unresolved`，但 `text-environments.mjs` 未注册导入器，因此不会生成结构化节点。

## 7. 已支持环境的语义边界

- beamer `frame`/`block`/`alertblock`/`exampleblock`/`columns`/`column`/`beamercolorbox` 与 `letter` 仅作为源保真 `blockquote` 容器：begin/end 字节（含 `<overlay>`、`[options]`、标题/副标题、列宽等参数）完整保留在 `environmentSource`，正文可编辑；**不**渲染幻灯片页面、主题配色、覆盖层动画、分栏并排 CSS、标题/副标题版式或 `fragile` 代码块特殊语义。
- `letter` 环境仅允许 `letter` 类与 scrlttr2；在 article 等其他类下保持 Raw。`letter.cls` 的收件人/信头命令不重建状态机。
- beamer 头部解析遇到 `<...>` 内含反斜杠/花括号/换行、未闭合组或缺失必要参数时回退 Raw，不猜测参数边界。

## 8. 页面与排版模型的已知限制

- 纸张标签与物理纸张：elsarticle 的 `1p/3p/5p` 在真实 XeLaTeX 中物理纸张为 A4，但 `pageLayout.paper` 仍按类选项/默认 `letter` 标签记录，以与 `readPageSetup()` 的类选项判定和 class frame 门控保持一致；`paperWidth/paperHeight` 记录真实物理尺寸（A4，597.50787×845.04684pt）。需要依赖纸张标签的逻辑（如 class frame 启用条件）应与 `readPageSetup()` 结果对比，而不能仅凭物理尺寸猜测。
- 专用类只提供字号、行距、版芯、栏距、页边距与 geometry 寄存器；`namedFontSizes()` 仍只使用标准 12/11/10pt 表，不提供 beamer 17.28pt 等专用 named size 表；标题样式（`headings`）、摘要布局（`abstractLayout`）与专用数学版式未为这些类建立专门模型，沿用通用路径。
- 仅 XeLaTeX 路径接入专用 profile；LuaLaTeX 渲染行为未改动。
- 本文件与 `3b-acceptance-matrix.md` 中的实测值来自本机真实 XeLaTeX 2026 对 51 个类/选项组合的 `PROBE` 寄存器输出，固化在 `tests/fixtures/xelatex-3b/measured.json`；探针脚本与日志为临时工作产物，未纳入仓库。未在本机重新运行 XeLaTeX 验证的行不应视为已验证。
