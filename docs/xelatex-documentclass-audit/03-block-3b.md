# 块3B：幻灯片、出版商与其他专用文档类

## 逐步修复方案

### 1. 先固定专用类/包的边界，并建立逐项验收矩阵

- **目标**：在阶段 1A（只读类/包选项视图）与 1E/2F（中文与辅助文件边界）基础上，为块3B 的 48 个文档类 ID、11 个宏包 ID、30 个环境 ID 建立唯一验收行：明确哪些类/包在本机 TeX Live 2026 真实存在、哪些是语料项目本地文件、哪些只能保持 Raw。浏览器只做静态源码解析与只读 provider 报告，不探测 TeX 安装、不执行 TeX、不抓取 ORCID 或外部资源。
- **权威行为**：[LaTeX2e 类与包指南](https://mirrors.ctan.org/macros/latex/base/clsguide.pdf)规定 `\documentclass`/`\usepackage` 的选项与加载顺序；各专用类以本机实际类文件为准：beamer（`beamerbaseframe.sty`、`beamerbaseframecomponents.sty`、`beamerbaselocalstructure.sty`、`beamerbasecolor.sty`）、`IEEEtran.cls`、`elsarticle.cls`、`europasscv.cls`、`revtex4-1.cls`、`letter.cls`、`llncs.cls`、`aastex701.cls`、`apa6e.cls`、`powerdot.cls`、`protocol.cls`、`seminar.cls`；宏包以 `floatrow/fr-fancy.sty`、`floatrow/fr-longtable.sty`、`contract/contract.sty`、`preprint/authblk.sty`、`orcidlink/orcidlink.sty` 为准。无法由已安装类/包或项目内真实定义证明的 TeX，不在浏览器中求值。
- **当前差异**：`apps/web/latex/packages.mjs` 的 `packageConfiguration()` 已保留原始选项、范围、重复加载与冲突，但块3B 的 11 个包没有专用只读视图；`apps/web/latex/typeset-layout.mjs` 只覆盖标准类、KOMA、memoir、letter/scrlttr2、AMS/ctex 等类族，13 个已安装专用类全部落入回退；`apps/web/latex/environment-definitions.mjs` 只登记 europasscv 类环境，beamer 与 contract 环境没有所有者；`text-environments.mjs` 只把 `letter` 绑定 scrlttr2，没有 beamer 环境。
- **窄代码修改范围**：新增纯函数模块 `apps/web/latex/specialized-classes.mjs` 保存 13 个已安装类的实测 profile；只在 `typeset-layout.mjs` 与 `counter-profile.mjs` 接入该 profile 与选项支持判定；只在 `packages.mjs` 增加块3B 只读 provider 视图；只在 `environment-definitions.mjs` 登记 beamer/contract 所有者，在 `text-environments.mjs` 增加 beamer 环境与 `letter` 类的源保真容器。不改 LuaLaTeX 渲染路径，不新增编辑 UI。
- **验证**：`tests/block-3b-step1.test.mjs` 从 `02-work-breakdown.md` 的块3B 小节机械提取 48/11/30 行，核对 `tests/fixtures/xelatex-3b/acceptance.json` 的 ID、名称、逐字选项与唯一性；用真实 XeLaTeX 2026 对 51 个类/选项组合打印页面寄存器，结果固化在 `tests/fixtures/xelatex-3b/measured.json`。本机 `kpsewhich` 显示 13 个类与 5 个包存在，16 个类与 5 个包不存在；不存在项标为 `unavailable`，不伪造版式。全部 89 行状态见 `3b-acceptance-matrix.md`，限制见 `3b-unimplemented.md`。

### 2. 为 13 个已安装专用类建立实测 profile 并接入页面/段落上下文

- **目标**：逐项覆盖 31 个受支持的类选项行（另 1 行 D201 为占位符、16 行为 `unavailable`）：beamer 13 行（D010/D012/D014/D019/D032/D033/D040/D098/D183/D184/D185/D186/D187）、IEEEtran 2 行（D057/D108）、elsarticle 2 行（D101/D202，及 D201 占位符）、europasscv 2 行（D102/D203）、revtex4-1 2 行（D246/D247）、seminar 3 行（D277/D278/D279）、aastex701（D134）、apa6e（D150）、letter（D217）、llncs（D218）、moderncv（D235）、powerdot（D239）、protocol（D240）。每类按实测提供字号（normal/baseline/indent）、纸张与方向、版芯宽高、栏宽/栏距、左右/上页边距、页脚、twocolumn/twoside 与 geometry 寄存器（headHeight/headSep/footSkip/topSkip/columnSep）。
- **权威行为**：以本机 TeX Live 2026 类文件实际行为为准：beamer 字号/比例表（8–20pt、4:3/16:9/16:10/14:9/5:4/3:2/14:1/20:13 及三位数字比例）、IEEEtran 的 technote 9/10pt 与常规 10/11/12pt 分支、elsarticle 的 1p/3p/5p 三版式与非 jtype 模式、europasscv 的 `nodocument` 12pt 分支、powerdot 的精确 `size/style/display/paper` 组合、seminar 的 `article` 模式与 `landscape/slidesonly` 模式、protocol 的 `a4paper,twoside` 组合等。论文类模板的版式为类文件硬编码，不能按标准 article 公式猜测。
- **当前差异**：此前这些类在 `typesetProfile()` 中得到 `classSizeAuthoritative=false`、`paragraphContext.frame='display'` 与 `unsupportedClassOptions`，浏览器预览使用通用默认版式。`counter-profile.mjs` 的 `supportedOption()` 也只认识标准/KOMA/memoir/AMS/ctex 类选项。
- **窄代码修改范围**：`specialized-classes.mjs` 提供 `isSpecializedClass`/`specializedOptionSupported`/`specializedClassProfile`；`typeset-layout.mjs` 在 `classGroup` 为空且非中文方案时优先采用专用 profile（字号、metrics、pageLayout、geometry、FRAME_CLASSES），其余类路径保持原样；`counter-profile.mjs` 的 `supportedOption()` 委托专用类选项判定。任一未知/未验证选项使 `specializedClassProfile()` 返回 `null`，回退到原有“非权威”路径并在 `unsupportedClassOptions` 报告，绝不带入猜测版式。
- **验证**：`tests/block-3b-classes.test.mjs` 对 31 个受支持 D 行逐一比较 profile 与 `measured.json` 的 paperw/paperh/textw/texth/parindent/baselineskip/columnsep/footskip/fps/linewidth/oddsidemargin/evensidemargin/topmargin/headheight/headsep/twocolumn/twoside（容差 0.02pt；51 例整体实测最大误差 < 0.001pt），并验证 `typesetProfile()` 的 `pageLayout.authoritative=true`、`paragraphContext.frame='class'`、纸张标签与 `readPageSetup()` 一致；同时验证 16 个缺失类、D201 占位符、未知选项（如 `foo`、`13pt`、`bigger`、`aspectratio=foo`）与非法组合（IEEEtran 9pt 无 technote、elsarticle 1p+11pt、europasscv nodocument 无 12pt、powerdot 缺 display 等）均回退为非权威且不产生错误版式。

### 3. 区分只读宏包 provider 与可结构化环境，其余保持 Raw

- **目标**：覆盖 11 个宏包 ID 与 30 个环境 ID。宏包只提供只读 provider 报告：保留首次有效加载、逐字 `optionsRaw`、源码范围、重复加载与选项冲突、忽略声明（条件/分组内加载）、opaque 选项与占位符判定；并按本机 TeX Live 2026 固定 `availability`（`installed`/`unavailable`）。环境部分只把证据充分且结构简单的 8 个环境接入源保真容器：beamer 的 `frame`/`block`/`alertblock`/`exampleblock`/`columns`/`column`/`beamercolorbox`，以及 `letter` 类与 scrlttr2 共用的 `letter`；其余 22 个环境保持整块 Raw。
- **权威行为**：beamer 类在类文件中定义上述环境（`\newenvironment<>{columns}[1][]`、`\newenvironment<>{beamer@columnenv}[2][...]`、`\newenvironment{beamercolorbox}[2][]`、`block/alertblock/exampleblock` 各带一个标题参数、`frame` 支持 `<>` 覆盖规格、`[options]` 与 0–2 个标题/副标题组）；`letter.cls` 与 `scrlttr2` 定义 `letter` 环境；`contract.sty:331` 定义 `contract` 环境。`frame` 的覆盖规格、标题组与选项只保存在环境边界，不重建幻灯片/覆盖层渲染。
- **当前差异**：`packages.mjs` 没有块3B 包视图；`environment-definitions.mjs` 没有 beamer/contract 所有者，`environmentOwner()` 对 `frame` 等返回 `unresolved`；`text-environments.mjs` 对 beamer 环境返回 `null`，整块落入 Raw。
- **窄代码修改范围**：`packages.mjs` 新增 `SPECIALIZED_PACKAGE_PROVIDERS` 与 `specializedPackageConfiguration()`（只读，不改写声明）；`environment-definitions.mjs` 在 `CLASS_ENVIRONMENTS` 增加 beamer 7 个环境、在 `PACKAGE_ENVIRONMENTS` 增加 `contract`；`text-environments.mjs` 为 `letter` 增加 `letter` 类，增加 7 个 beamer 条目及 `overlaySpec`/`argumentsUpTo` 解析（仅接受字面 `<...>`，遇宏/换行/花括号回退 Raw）。未建模环境不加入 `TEXT_ENVIRONMENTS`。
- **验证**：`tests/block-3b-step1.test.mjs` 验证 11 个 P 行逐字通过 provider 视图读取、角色/可用性/标记一致、条件或分组内声明进入 `ignoredDeclarations`、重复加载与冲突保留、opaque 选项不执行；验证 `environmentOwner()` 优先级（本地定义 > 有效包加载 > 类 > 内核），beamer 环境仅在 beamer 类下归类、contract 仅在有效加载时归包、条件加载不解锁；验证 8 个受支持环境导入为 `blockquote` 源保真范围、嵌套 columns/column 结构、正文单点编辑只改该文本、畸形 beamer 头部回退 Raw；其余 22 个环境在对应类上下文（含 europasscv 与 contract）整块 Raw、导出字节一致且再次导入相等。

### 4. 收口未实现项、全量回归与验收矩阵

- **目标**：把 3B 的“已实现/不可用/Raw”边界写清楚，避免把缺失类、只读包或未建模环境误当成已支持；确保新增专用类/profile、选项判定、包视图与环境解析不回归标准类、KOMA/memoir/AMS/ctex、块2B/2C/3A 与现有环境测试。
- **权威行为**：未安装的类/包不能由浏览器猜测；证实的类/包行为才可进入 profile；环境结构仅限可由公开定义直接证明的 begin/end 源保真容器；Raw 是安全边界而非待办占位。
- **当前差异**：块3B 尚无 `03-block-3b.md`/验收矩阵/未实现清单；已补齐实现与测试，但仍有不可用项与只读项需文档化。
- **窄代码修改范围**：只新增/更新 `docs/xelatex-documentclass-audit/03-block-3b.md`、`3b-acceptance-matrix.md`、`3b-unimplemented.md` 与 `tests/fixtures/xelatex-3b/acceptance.json`、`measured.json`，不改块3A/2B 清单语义。
- **验证**：运行 `node --test tests/block-3b-step1.test.mjs tests/block-3b-classes.test.mjs` 与既有环境/类/回归测试套件，全部通过；`npm run build` 重新生成 `apps/web/editor.mjs`；确认 `.tmp/` 探针、`tests/fixtures/environments/build/` 与无关文件未进入提交。未实现与限制逐项列在 `3b-unimplemented.md`。
