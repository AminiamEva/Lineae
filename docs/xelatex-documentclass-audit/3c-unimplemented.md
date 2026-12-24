# 3C 未实现 / 未验证项

本文件记录块 3C 当前分支已完成到哪一步、哪些语义仍不可实现或尚未取得外部 XeLaTeX 证据。`Raw` 保真、`npm run build` 成功或单个主文档编译成功都不等于对应语义完成。

## 1. 已实现并已有测试

### 归属层（步骤 1）

- `apps/web/latex/exercise-environments.mjs` 读取并保留 `\DeclareExerciseType`、`\NewQuSolPair`、`\NewLstQuSolPair`、`\Newassociation`、`\NewTasks*`、`\NewEnviron` 的提供者、原始名字、参数形态、星号/自定义对、逐字/外部捕获、条件状态和原始源字节。
- `environment-definitions.mjs` 把声明合并到 `loaded.exerciseDeclarations`，并让 exercise 归属先于通用环境表；文档/类/样式定义和定理优先。
- `custom-environments.mjs` 区分 `document`、`recognized-raw`、`unresolved`。
- `counter-profile.mjs` 只登记 exercise 提供者身份和原始选项。
- D/P/E 覆盖清单固定为 19/18/48；`tests/exercise-environment-ownership.test.mjs` 校验 ID、选项拼写、placeholder、相对类读取失败和同名提供者隔离。
- 练习宏包的导入使用首次生效的加载声明。占位参数、非字面参数、仅在条件或组内加载的声明和真正的 LaTeX 选项冲突会保留精确源码。后续加载只要求已生效的选项时，仍可原位编辑。

### exam/examjh（步骤 2、步骤 3）

- `questions` → `\question` → `parts` → `\part` → `subparts` → `\subpart` → `subsubparts` → `\subsubpart` 已作为源保留嵌套列表导入，保留条目命令、可选分值、`\label`、数学和未编辑字节。
- `\CorrectChoice`/`\correctchoice` 与 `\choice` 在四种选择环境中分别保存；`solution` 的可选空间、`TheSolution`、`solutionbox` 分别保存。
- `documentNumbers` 已重放四级编号、标签和可计算的 exam 分值总计，并对无法计算的分值保留原拼写、标记未解析。
- exam/examjh 选项按源码顺序解析 `answers`/`noanswers`、`addpoints`、`cancelspace`、字号；D132 相对类只有实际文件可读时才开放结构。
- `exam` 2.704 的 Letter/A4、10/11/12 pt、单双栏和双面布局按原生寄存器生成。页面设置使用相同参数，显式 `geometry` 选项优先。未知类选项和未验证的本地变体沿用显示回退。
- `tests/block-3c-classes.test.mjs` 用原生测量值验证 XeLaTeX 和 LuaLaTeX 的编辑排版。题号、分值、答案和选项布局由现有 `exam-questions` 源码及 PDF 测试验证。

### xsim / exsheets / probsoln / qhas（部分）

- xsim 默认 `exercise`/`solution`、`\DeclareExerciseType` 自定义对、`use-files`/`no-files`/`clear-aux` 状态、外部正文文件写入与再次编译已有实现和测试。
- exsheets 默认 `question`/`solution`、`\NewQuSolPair` 自定义对、`[options]{points}` 两种可选参数、`<options>` placeholder、`use-ref` 状态、exsheets-listings 的 `.lst` 写入已有源容器/状态和外部 XeLaTeX 测试。
- probsoln `defproblem` 的 `[n][default args]{label}[option]`、`onlyproblem`/`onlysolution`、`showanswers`/`usedefaultargs` 状态和 `\useproblem` 的确定重用已有源容器/状态和 PDF 测试。
- qhas 本地定义可读取；`question`/`Mquestion` 作为源保留文本容器，`documentNumbers` 在定义匹配时重放双计数器、subsection 重置和自动 `q:` 标签。
- 测试：`tests/xsim-environments.test.mjs`、`tests/xsim-external-files-pdf.test.mjs`、`tests/exsheets-environments.test.mjs`、`tests/exsheets-environments-pdf.test.mjs`、`tests/probsoln-source.test.mjs`、`tests/probsoln-conditions-pdf.test.mjs`、`tests/qhas-ownership.test.mjs`。

## 2. 仍未实现

以下项目不能以 Raw 字节保真或主文档一次编译成功代替完成。

### 步骤 4（xsim 完整语义）

- `document-numbering.mjs` 尚未完整实现 xsim 的 `exercise`/`solution` 编号、`print`/`use`、集合、普通/`bonus-points` 属性和标签引用；当前只有部分公共文本容器和外部文件验收。
- 自定义 `\NewTasks`/`multiplechoice` 的条目级任务列表未完全接入现有列表编辑；部分仍是源文本容器。
- `xsimverb` 只验证了原语源保留和隔离目录生成文件，未完成浏览器源码/history 测试和 `final` 已存在/不存在文件两分支的完整对照。

### 步骤 5（exsheets 完整语义）

- `question`/`solution` 的 `print`/`use` 状态尚未进入 `document-numbering` 的编号/选择/保存解答重放。
- `\printsolutions` 的 all/section/chapter/selective、`use-ref` 多轮 aux 引用稳定过程未实现。
- `lstquestion`/`lstsolution` 在浏览器仍为 Raw；尚未复用 `codeBlock`/`serializeListing` 编辑逐字正文。
- `multiplechoice` 的实际 `\NewTasks` 任务条目编辑未完整实现。

### 步骤 6（probsoln 完整语义）

- `document-numbering.mjs` 尚未建立 probsoln 数据集、唯一标签、默认参数、解答标记和 `\foreachproblem`/`\foreachsolution` 的只读重用投影。
- `fragile` `.vrb` 文件、随机加载、外部数据库、筛选、交互缺参尚无完整隔离 XeLaTeX 验收。
- 当前实现覆盖定义/条件源容器和确定 `\useproblem` 的 PDF 示例，但不等于完整 probsoln 数据库执行支持。

### 步骤 7（answers / examjh sol / Hefferon）

- `\Newassociation` 源环境仍保持 Raw；尚未接入现有源码/代码编辑。
- `examjh` 的直接 `sol`、`answer` 生成 `answers.tex`、目标环境参数、钩子和重编译未实现完整源/外部流验收。
- Hefferon `exercises`、`ans`、`exparts`/`exparts*`、`\recitem`、推荐/谜题标记和 `expartscount` 未完成定义驱动编辑与外部 PDF 验收。
- `bookans.tex`/`bookans` 单/双流、`write`/`nowrite`、`answerjh` 标签超链接未完整验证。

### 步骤 8（qhas 完整语义）

- qhas `hint`/`answer`/`solution` 仍为 Raw；尚未接入源码/代码编辑，也未完成 `hints.foo`、`answers.foo`、`solutions.foo` 的完整字节、关闭/再次输入、日志和 PDF 验收。
- `\questionheader`/`\blankheader` 写入外部流的标题、目录项和链接未重建。
- CLP1/2/3/4 的并行定义差异、盒子坐标和分页未分别验收。

### 步骤 9（本地包装和执行依赖）

- `verbexami`/`verbexamii`、`texercise`、`exlist`、`exes`、`problemquote`、`exercisegroup`、`procedure`、`probtag` 等本地环境尚未全部完成定义驱动编辑或 PDF 验收。
- D216 `lab` 的 `rerun=always` 仅保留原始选项和本地声明不匹配诊断；pythontex 重跑链未执行。
- P1038 `texosquery` 的 shell-escape/Java 查询未执行；P1064 `usualjh` 只按缺失依赖处理。
- 未实现 `tests/exercise-local-environments.test.mjs`、`tests/exercise-local-environments-pdf.test.mjs`、`tests/exercise-execution-boundaries.test.mjs`、`tests/exercise-local-source-history.browser.cjs`。

### 步骤 10、11（覆盖矩阵和端到端）

- 未新增 `tests/exercise-corpus-coverage.test.mjs` 把 19D/18P/48E 的每个 ID 指向实现测试、Raw 原因和外部证据。
- 未新增 `tests/exercise-source-roundtrip.test.mjs`、`tests/exercise-source-history.browser.cjs`、`tests/exercise-presentation.browser.cjs`、`tests/compare-exercise-pdf.mjs`。
- 未执行浏览器光标/选区/IME/撤销重做、隐藏解答编辑、延迟/失败/乱序外部结果、最后有效呈现保留等验收。
- 未完成所有支持环境的原始/重建 XeLaTeX PDF 文本、字形、坐标、分页全面比较。

## 3. 验证范围

PR：[#214](https://github.com/AminiamEva/Lineae/pull/214)。

已运行并通过：

- `npm run build`
- 3C 聚焦单元测试：`exercise-environment-ownership`、`exam-questions`、`xsim-environments`、`exsheets-environments`、`probsoln-source`、`qhas-ownership`、`environment-definitions`、`custom-environments`、`source-block-roundtrip`
- 真实 XeLaTeX PDF/外部文件测试：`exam-questions-pdf`、`xsim-external-files-pdf`、`exsheets-environments-pdf`、`probsoln-conditions-pdf`
- PR CI：`windows / project` 已运行全量 `node --test tests/*.test.mjs` 并通过；`web / linux`、`windows / editing`、`windows / layout`、`desktop / windows`、homepage/donate/native 浏览器与 geometry 任务全部通过，`CI Gate` 为 success。
- `Contributor licence check` workflow 在本分支提交上出现 `startup_failure`，未生成 job 或日志；这不是测试失败，也不属于本 PR 的代码路径，需仓库维护者检查该 `pull_request_target` workflow 的仓库配置。

未运行或未完成：

- 浏览器 3C 专门 history/presentation 测试（见步骤 10、11 的未实现项）。
- 步骤 7—11 的 Hefferon、answers、qhas 外部流、pythontex/texosquery 授权执行和全部 PDF 对照。
- 未重启产品服务器；只验证构建产物生成和 PR CI。

## 4. 关键限制

- 现行 `qhas`、Hefferon、answers 等语料实现只用于行为研究和读取，不把未审查许可的上游实现复制进 Lineae。
- `Raw` 是源保真的局部安全表示，不代表对应标准功能的浏览器或 XeLaTeX 语义已经实现。
- 本文件中的“通过”仅指所列测试范围；不表示 03-block-3c.md 的 11 个步骤全部完成。
