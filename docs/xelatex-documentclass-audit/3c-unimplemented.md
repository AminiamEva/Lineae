# 块3C未实现 / 未验证项

本文件记录块3C实施过程中无法实现、未安装或保持 Raw 的项目，供后续修复。任何 `unavailable`、`raw-*` 或 `unimplemented` 都不等同于完成支持。

## 1. 本机 TeX Live 2026 不存在的文档类（10 项）

以下类在 2026-12 的本机 TeX Live 2026 中经 `kpsewhich <name>.cls` 均查无文件（为语料仓库本地类或路径式类名），浏览器不伪造 profile，不声称其版式：

- D007 `examjh`（`answers, nolegalese, 11pt`）
- D028 `examjh`（`noanswers, nolegalese, 11pt`）
- D030 `examjh`（`11pt,answers`）
- D036 `examjh`（`answers, nolegalese`）
- D045 `examjh`（`11pt`）
- D104 `examjh`（`11pt,noanswers`）
- D105 `examjh`（`answers`）
- D132 `../../jh/examjh`（`11pt,spaceforname`；路径式类名）
- D149 `answers`（`fleqn,twoside`）
- D216 `lab`（`rerun=always`）

行为：`isExamClass()` 为 false，`examClassProfile()` 返回 null，`typesetProfile()` 保持 `pageLayout.authoritative=false` 与 `paragraphContext.frame='display'`；选项原样留在源码并出现在 `unsupportedClassOptions`。若后续在 TeX 发行版或项目中获得真实类文件，需按块3C 的方式重新实测后单独补充。

## 2. 本机 TeX Live 2026 不存在的宏包（5 项）

- P249 `qhas`（—；语料本地包）
- P642 `answerjh`（—；语料本地包）
- P731 `bookans`（`single,write`；语料本地包）
- P732 `bookjh`（—；语料本地包）
- P1064 `usualjh`（—；语料本地包）

行为：`exercisePackageConfiguration()` 仍逐字报告声明、选项与源码范围，但 `availability='unavailable'`、`flags=['unavailable']`、`executable=false`；浏览器不尝试加载或模拟它们，也不解锁其环境（见第 6 节）。

## 3. 已安装但只读报告的宏包（13 行 / 7 个包）

- P049 `xsim`（—）
- P138 `probsoln`（—）
- P208 `xsim`（`use-files`）
- P270 `xsim`（`clear-aux`）
- P289 `exsheets`（—）
- P413 `exsheets-listings`（—）
- P609 `xsimverb`（—）
- P643 `answers`（—）
- P785 `exsheets`（`use-ref`）
- P979 `probsoln`（`usedefaultargs`）
- P1038 `texosquery`（—；角色 `utility`）
- P1072 `xsim`（`no-files`）

行为：本机 TeX Live 2026 中存在对应 `.sty`，`exercisePackageConfiguration()` 报告 `availability='installed'`、`flags` 含 `unimplemented`，保留首次有效加载、逐字 `optionsRaw`、范围、重复加载/冲突、忽略声明（条件/分组内加载）与 opaque 判定；但浏览器**不**执行 xsim/probsoln 的习题答案数据库与文件读写、exsheets-listings 题解列表、xsimverb、texosquery 系统查询，也不静态展开 `answers` 包的动态 `\Newassociation` 环境名。环境归属已在 `environment-definitions.mjs` 登记（`answers` 不授予任何块3C 环境）。

## 4. 占位符宏包行

- P784 `exsheets` 的选项为字面 `<options>`：这是语料模板占位符，不是可解析选项。`exercisePackageConfiguration()` 报告 `placeholder=true`、`flags=['placeholder','unimplemented']`、`executable=false`，选项原样保留；`environmentOwner()` 不因此加载解锁 `question`/`solution` 等环境（保持 Raw）。

## 5. 未验证/未建模的 exam 类选项

`exam-class.mjs` 的选项白名单只包含块3C 实际验证过的选项与组合：

- 字号：`10pt`、`11pt`、`12pt`（默认 10pt）。
- 纸张：`letterpaper`（默认）、`a4paper`。
- 方向/分栏：`oneside`（默认）、`twoside`、`onecolumn`（默认）、`twocolumn`。
- 不改变页面寄存器的考试功能选项：`addpoints`、`answers`/`noanswers`、`cancelspace`/`nocancelspace`、`solutionsreseteqcounter`/`nosolutionsreseteqcounter`（已纳入白名单且实测不改变页面寄存器）。
- 未列入白名单的选项（如 `foo`、`13pt`、`landscape`、`spaceforname`）使 `examClassProfile()` 返回 null，回退非权威路径并在 `unsupportedClassOptions` 报告，而不是猜测默认版式；实测中真实 exam 类会忽略未知选项（p14 的 `foo`），但实现仍选择拒绝以保持保守。
- exam profile 只描述字号、行距、缩进、版芯、栏宽/栏距、页边距与 geometry 寄存器；**不**建模题目编号、分值计算（`addpoints`）、答案打印（`\printanswers`）、`\question` 命令、`solution`/`solutionbox`/`TheSolution` 的打印/隐藏语义或积分表，也不改变 LuaLaTeX 渲染路径。

## 6. 保持 Raw 的 30 个环境

- 已安装包但未建模：E085 `tasks`（`tasks` 宏包所有者已登记，`\NewTasksEnvironment{tasks}{O{}D(){...}+b}` 未实现任务列表语义；`raw-unimplemented`）。
- 其余无本机标准提供者/未建模（`raw-document-custom`，文档自定义或本地类/包定义，其中 qhas/answerjh/bookans/bookjh/usualjh/answers.cls/examjh/LyryxMathStyle/open-logic/memman/tcolorbox/xsim 示例等来源均为文档本地）：E007 `answer`、E020 `hint`、E029 `exparts`、E033 `ex`、E053 `Mquestion`、E059 `sol`、E061 `prob`、E068 `exparts*`、E070 `problem`、E108 `exes`、E115 `exercises`、E266 `step`、E279 `ans`、E309 `exercisegroup`、E332 `procedure`、E373 `probtag`、E406 `Question`、E465 `exs`、E491 `texercise`、E507 `choice`、E526 `multiplechoice`、E624 `shortsolution`、E708 `examtitle`、E709 `exer`、E710 `exlist`、E772 `problemquote`、E792 `solutions`、E816 `verbexami`、E817 `verbexamii`。

以上环境均整块保持字节保真 Raw 并可往返；`environmentOwner()` 可能报告 `package`/`unresolved`，但 `text-environments.mjs` 未注册导入器，因此不会生成结构化节点。

## 7. 已支持环境的语义边界

- 18 个环境仅作为源保真 `blockquote` 容器：begin/end 字节（含 `[options]`、`{points}`、`{width}`、`<label>`、`[keys]` 等参数）完整保留在 `environmentSource`，正文可编辑；**不**重建题号、分值、答案打印、题目数据库或 `\NewQuSolPair` 自定义对的状态机。
- 所有者门控（`providerOnly`）：
  - exam 环境（`questions`/`parts`/`subparts`/`subsubparts`/`choices`/`oneparchoices`/`checkboxes`/`oneparcheckboxes`/`TheSolution`/`solutionbox`）仅在 `exam` 类下导入；`solution` 在 `exam` 类或有效加载 `xsim`/`exsheets` 时导入。
  - `exercise` 仅有效加载 `xsim` 时导入；`question`/`question*`/`solution*` 仅有效加载 `exsheets` 时导入；`defproblem`/`onlyproblem`/`onlysolution` 仅有效加载 `probsoln` 时导入。
  - `question*`/`solution*` 实际只由文档通过 `\NewQuSolPair` 建立（`exsheets.sty` 本机只定义 `question`/`solution`）；当前按 `shortcut:` 注释归属 exsheets 家族而不验证 preamble 的 `\NewQuSolPair` 声明，升级时机为 preamble pair 解析落地。
  - `probsoln.sty` 条件定义的无参数 `solution` 与 exam/xsim/exsheets 的 1 可选参数 `solution` 形态不同，保持 Raw。
  - 本地同名自定义定义（owner 为 `document`）、占位符加载（如 P784）、opaque 加载、重复加载冲突（如 `[use-ref]{exsheets}` 后再次加载）均不解锁环境，保持 Raw。
- 头部解析遇到未闭合组或畸形参数缺失（如 `solutionbox` 缺宽度组、`defproblem` 缺标签组、`question` 缺 `{points}` 组、未闭合花括号/可选组）时回退 Raw，不猜测参数边界。

## 8. 页面与排版模型的已知限制

- exam profile 只接入 XeLaTeX 路径，且仅在无 classGroup（非 KOMA/memoir 等组合类）与非中文方案时生效；LuaLaTeX 渲染行为未改动。
- `typesetProfile()` 中 exam 的 `paragraphIndent` 按 TeX pt 换算输出（如 10pt 类为 `14.9440pt`，对应实测 `15pt`）；`twocolumn` 时缩进取字号（10/11/12pt），栏宽为 `(textWidth - 10pt)/2`。
- 纸张标签与物理尺寸按 `readPageSetup()` 的类选项判定一致（默认 `letter`，`a4paper` 时为 A4，597.50787×845.04684pt）。
- 本文件与 `3c-acceptance-matrix.md` 中的实测值来自本机真实 XeLaTeX 2026 对 9 个受支持类/选项行及 9 个扩展选项组合（p00–p17 共 18 例）的页面寄存器探针输出，固化在 `tests/fixtures/xelatex-3c/measured.json`；探针脚本与临时日志为工作产物，未纳入仓库。未在本机重新运行 XeLaTeX 验证的行不应视为已验证。
