# 块3C：练习、考试、题目与解答

## 逐步修复方案

### 1. 先建立“提供者 + 定义 + 参数语法”的归属层，禁止按环境名猜测

**目标**

在2A的声明解析和2C的源保留容器之上，为考试、练习与解答建立统一而保守的归属判定。一个名字只有在当前文档实际加载的类、包或本地定义能提供该语义时才可结构化；同名定理、本地列表、逐字写文件环境、文档示例环境和未知定义必须走各自已有路径或Raw。此步只建立事实模型和回归基线，不提前开放富文本编辑。

**权威行为与样本证据**

- `exam` 2.704的权威入口为 [CTAN包页](https://ctan.org/pkg/exam)、[examdoc.pdf](https://mirrors.ctan.org/macros/latex/contrib/exam/examdoc.pdf) 和 [上游源码目录](https://ctan.org/tex-archive/macros/latex/contrib/exam)。语料 `data/paper/ctan/ctan-exam/package/exam/examdoc.tex` 中的 `questions`、`parts`、`choices`、`solution` 才是exam语义。
- `xsim` 0.21的权威入口为 [CTAN包页](https://ctan.org/pkg/xsim)、[xsim-manual.pdf](https://mirrors.ctan.org/macros/latex/contrib/xsim/xsim-manual.pdf) 和 [cgnieder/xsim](https://github.com/cgnieder/xsim/)。`exercise`/`solution` 是默认预定义对，其他名字必须来自 `\DeclareExerciseType` 等实际声明。
- `exsheets` 0.21k的权威入口为 [CTAN包页](https://ctan.org/pkg/exsheets)、[exsheets_en.pdf](https://mirrors.ctan.org/macros/latex/contrib/exsheets/exsheets_en.pdf) 和 [上游源码目录](https://ctan.org/tex-archive/macros/latex/contrib/exsheets)。手册里的 `question*`/`solution*` 来自 `\NewQuSolPair`，`multiplechoice` 来自 `\NewTasks`，均不是全局别名。
- `probsoln` 3.05、[answers](https://ctan.org/pkg/answers) 2.16、[xsimverb源码](https://mirrors.hust.edu.cn/CTAN/macros/latex/contrib/xsim/xsimverb.sty)、[exsheets-listings源码](https://mirrors.sustech.edu.cn/CTAN/macros/latex/contrib/exsheets/exsheets-listings.sty) 和 [texosquery](https://ctan.org/pkg/texosquery) 必须分别识别；它们不能被折叠成“答案环境”。
- 语料中的 `exer`、`Question`、`step`、`exs` 有定理声明；`probtag` 是OpenLogic对 `prob` 的本地包装；`verbexami`/`verbexamii` 是memoir文档的本地逐字示例；`texercise` 是tcolorbox文档环境。名字相似不构成支持证据。
- 外部资料仅用于行为研究。尤其 [arechnitzer/CLP1](https://github.com/arechnitzer/CLP1) 的 `qhas.sty` 带CC BY-NC-SA许可，[Hefferon Linear Algebra](https://gitlab.com/jim.hefferon/linear-algebra) 也有其自身许可；未经单独许可审查不得把其实现复制进Lineae。

**当前差距**

`apps/web/latex/environment-definitions.mjs` 已能读取文档、类和包的定义并保留选项，但 `PACKAGE_ENVIRONMENTS` 对 `probsoln` 仅知道 `textenum`，没有exam、xsim、exsheets等提供者。`apps/web/latex/blocks.mjs` 的真实定义优先和未知环境Raw回退是正确基础；`apps/web/latex/custom-environments.mjs` 也已禁止仅凭名字开放结构。当前缺少的是3C提供者与声明语法的事实输入，而不是另一套按名称匹配的导入器。

**代码修改范围**

- 仅扩展 `apps/web/latex/environment-definitions.mjs` 的提供者元数据和声明提取，记录提供者、原始环境名、参数形态、是否为星形/自定义对、是否涉及条件、外部文件或逐字捕获；不把未知命令展开成猜测语义。
- 仅在 `apps/web/latex/custom-environments.mjs` 增加必要的审计结果映射，使“已识别且可普通编辑”“已识别但必须Raw”“定义不足必须Raw”可区分；未知名字仍返回Raw。
- 在 `apps/web/latex/counter-profile.mjs` 只登记类和包身份及原始选项，不在此步伪造计数器或分值。
- 新增聚焦测试 `tests/exercise-environment-ownership.test.mjs`，复用 `tests/environment-definitions.test.mjs` 的本地类/包加载夹具方式。

**覆盖与处置清单**

- 本步覆盖全部 **19个D、18个P、48个E** 的归属判定；后续步骤给出逐项语义和编辑处置。
- 立刻固定的反例：E709 `exer`、E266 `step`、E406 `Question`、E465 `exs` 在实际定理声明下继续走2A定理路径；E816 `verbexami`、E817 `verbexamii`、E491 `texercise` 在本步先保持Raw，分别交第9步实现源码/代码或正文编辑及PDF验收；E018 `question`、E016 `exercise`、E070 `problem` 等同名项必须按当前文档定义分派。
- P784的字面 `<options>` 标为文档占位符；P1064 `usualjh` 在定义缺失时标为未解析本地包；二者均不得变成可执行配置。
- 参数不配对、环境边界残缺等 **malformed（语法畸形）** 输入单独标记并保持Raw，不自动修补；D216目前只能确认本地选项声明不匹配，未经XeLaTeX日志不得进一步断言为语法畸形。

**验证**

- 为每个提供者建立“同名但不同定义”的成对测试：exam的 `questions` 与xsim示例自定义 `questions`、xsim/exam/probsoln/qhas的 `solution`/`answer`、定理 `question` 与exam `question` 不得串用。
- 对无法读取的相对类、包或声明，断言导入—导出字节完全相等且节点为Raw；不得仅断言“没有崩溃”。
- 跑现有 `environment-definitions`、`environment-boundaries`、`environment-evidence`、`custom-environments` 和 `source-block-roundtrip` 测试，确认2A/2C行为未回归。

### 2. 支持exam/examjh的选项保真与四级题目结构，分离编号、引用和分值

**目标**

在确认类身份后，支持exam及其本地 `examjh` 包装中的 `questions` → `\question` → `parts` → `\part` → `subparts` → `\subpart` → `subsubparts` → `\subsubpart` 普通文本/数学结构。保留可选分值参数、显式编号设置、标签与引用；不能可靠解析的嵌套或自定义命令保留Raw，不阻断其余文档编辑。

**权威行为与样本证据**

依据 [exam 2.704手册](https://mirrors.ctan.org/macros/latex/contrib/exam/examdoc.pdf) 及 [手册源码](https://mirrors.aliyun.com/CTAN/macros/latex/contrib/exam/examdoc.tex)：

- 四级标题自动编号，编号样式和缩进可分别定制；`\question`、`\part`、`\subpart`、`\subsubpart` 均可带可选分值。
- `addpoints` 启用总分和评分表等分值核算，并把分值参数限制为数字和 `\half`；未启用时允许更自由的点值文字。分值显示位置、`\pointname`、`\pointpoints`、`\marginpointname`、`\marksnotpoints` 与是否累计总分是相互关联但不同的状态。
- `11pt`/`12pt` 是标准字号类选项，选项顺序不改变原始源码意义；导入导出必须保留原始顺序和拼写。
- `examjh.cls` 是本地类：加载exam、透传其他选项，另行声明 `spaceforname` 和 `nolegalese`，并定制题目钩子。D132的 `../../jh/examjh` 必须按文档位置解析，不能改成全局 `examjh`。
- [exam.cls 2.704源码](https://mirrors.bfsu.edu.cn/CTAN/macros/latex/contrib/exam/exam.cls) 先以 `\newif\ifprintanswers`、`\printanswersfalse` 建立默认隐藏状态，再明确声明 `\DeclareOption{answers}{\printanswerstrue}` 和 `\DeclareOption{noanswers}{\printanswersfalse}`；因此二者是已证实的互补选项，而非仅手册推断。`examjh` 将未自行声明的选项透传给exam，D028、D104必须显式得到 `printanswers=false`，且不得出现未知选项诊断。

**当前差距**

`apps/web/latex/document-numbering.mjs` 能重放定理、列表、标签和引用，但没有exam四级题目计数器、可选点值或分值总计；`apps/web/latex/counter-profile.mjs` 没有exam/examjh配置。`apps/web/src/editor/latex-codec.js` 的现有列表序列化不知道 `\question`/`\part` 标记，也没有exam答案状态。当前把整段留Raw虽然安全，却不能编辑普通题干。

**代码修改范围**

- 在 `apps/web/latex/counter-profile.mjs` 增加exam/examjh的最小类配置：原始选项、答案打印布尔状态、分值核算开关、四级计数器及标签格式；按源码顺序重放 `answers=true`、`noanswers=false`，初值为false。保留 `noanswers` 的原始拼写和位置，不标为未证实，也不改写成另一个选项。
- 在 `apps/web/latex/text-environments.mjs` 和 `apps/web/latex/blocks.mjs` 增加仅由exam提供者触发的层级识别与精确参数解析；发现本地重定义时让真实定义优先。
- 在 `apps/web/src/main.js` 复用现有块、列表项、文本和数学节点及其按键/选区行为，只增加保存exam源标记、层级和可选参数所需的属性；不创建考试编辑面板或新UI。
- 在 `apps/web/src/editor/latex-codec.js` 扩展现有source-backed列表序列化，逐字恢复 `questions/parts/subparts/subsubparts`、四种条目命令和分值参数；不要新写整篇文档序列化器。
- 在 `apps/web/latex/document-numbering.mjs` 接入四级计数器、`\label`/`\ref` 和分值合计，分值不能参与计算时显示未解析状态并保留源，不以0代替。
- 新增 `tests/exam-questions.test.mjs`、`tests/exam-questions-pdf.test.mjs` 及 `tests/fixtures/xelatex-3c/exam/`。

**D/E覆盖与处置**

| ID | 原始类与选项 | 本步处置 |
|---|---|---|
| D044 | `exam` — `addpoints` | 支持普通结构；启用分值核算，保留选项 |
| D056 | `exam` — `answers` | 支持普通结构；答案可见性交第3步 |
| D103 | `exam` — `12pt` | 支持普通结构；保留字号选项 |
| D204 | `exam` — 无选项 | 支持普通结构；默认不打印答案、不启用addpoints |
| D205 | `exam` — `12pt,addpoints` | 支持普通结构；顺序原样保留 |
| D206 | `exam` — `12pt,addpoints,answers` | 支持普通结构；同时验证分值与答案状态 |
| D207 | `exam` — `addpoints,12pt` | 与D205分别建夹具，禁止归一化选项顺序 |
| D208 | `exam` — `answers,12pt` | 支持普通结构；答案状态交第3步 |
| D209 | `exam` — `cancelspace` | 支持普通结构；答题空间交第3步 |
| D007 | `examjh` — `answers, nolegalese, 11pt` | 读取实际本地类后支持exam结构；保留三项原始拼写和本地页眉差异 |
| D028 | `examjh` — `noanswers, nolegalese, 11pt` | 本地类透传给exam；显式 `printanswers=false`，隐藏exam解答并保留原始选项顺序 |
| D030 | `examjh` — `11pt,answers` | 本地类；保留顺序并启用exam答案打印 |
| D036 | `examjh` — `answers, nolegalese` | 本地类；无11pt时不得套用11pt |
| D045 | `examjh` — `11pt` | 本地类；默认不打印exam解答 |
| D104 | `examjh` — `11pt,noanswers` | 与D028同样显式隐藏答案；不因顺序变化丢失选项或误报未知选项 |
| D105 | `examjh` — `answers` | 本地类；启用exam答案打印，外部 `sol` 仍交第7步 |
| D132 | `../../jh/examjh` — `11pt,spaceforname` | 相对本地类；解析成功才支持结构，页眉空格不是解答空间 |
| E062 | `questions` | exam拥有时支持；xsim自定义拥有时交第4步，其他定义Raw |
| E018 | `question` | exam在本步只处理 `\question` 条目命令，不虚构 `question` 环境；E018的同名环境按xsim/exsheets/qhas/实际定理或本地定义分派 |
| E083 | `parts` | exam拥有时支持，不能与Hefferon `exparts` 混同 |
| E441 | `subparts` | exam拥有时支持 |
| E630 | `subsubparts` | exam拥有时支持 |

**验证**

- 对每个D行建立最小可编译XeLaTeX样本，至少含两级题目、普通/半分/文字分值、跨页题目、`\label`/`\ref`；对 `noanswers` 断言答案文本不出现且日志没有未知选项诊断，并用 `answers,noanswers` 与 `noanswers,answers` 对照验证按顺序后者获胜；D028、D104另核对默认隐藏与显式隐藏的PDF一致。
- 比较原始与重建XeLaTeX PDF的文本、字形、坐标和分页；另外核对题号、层级缩进、分值位置与总计。D132必须同时验证相对类读取和 `spaceforname` 页眉坐标。
- 中文、英文、中英混排分别出现在题干、四级子题和点值标签中；检查标点、基线、换行、跨页及点值单复数。
- 在每个支持环境内执行现有article正文和数学编辑，验证选区、撤销/重做、源码固定点和未编辑字节不变；本地类无法读取时整环境Raw且字节不变。

### 3. 完成exam答案、选项、答题空间与分值显示的独立语义

**目标**

在第2步题目结构内支持普通文本/数学解答和选择题列表，准确区分“打印答案”“条件忽略正文”“保留答题空间”和“显示/累计分值”。不为了显示隐藏答案而修改源码，也不把空白空间当成答案可见性。

**权威行为与样本证据**

依据 [exam 2.704手册](https://mirrors.ctan.org/macros/latex/contrib/exam/examdoc.pdf)：

- 类选项 `answers` 等价于 `\printanswers`，`noanswers` 等价于 `\noprintanswers`，默认亦为不打印；它们控制 `solution` 等解答正文、`\CorrectChoice` 强调和 `\answerline`。不打印时 `solution` 正文被忽略，但带可选空间参数时仍可留下空白、线、点线或网格。
- `cancelspace` 仅在不打印解答时忽略五类解答环境的可选空间参数；打印解答时无效，也不取消用户自行写的 `\vspace`。
- `solutionbox` 必须有一个花括号尺寸参数，框无论答案是否打印都出现；不打印时仅空框，打印时正文进框。它不使用 `TheSolution`，尺寸过大/过小造成的版面行为不能当成普通段落。
- `TheSolution` 是exam用于解答输出的可重定义环境，不是 `solutionbox` 的同义别名。
- `choices`/`checkboxes` 逐项排版，`oneparchoices`/`oneparcheckboxes` 尽量同行排列；`\CorrectChoice` 的视觉强调受答案打印状态控制。选项布局、正确性、答案可见性必须分别保存。

**当前差距**

Lineae没有exam答案状态到导入/编号/渲染的传递，也没有四种选择题环境的布局模型。`apps/web/src/editor/source-sync.js` 已明确富文本只是权威源码投影，可避免为隐藏解答另建文档；当前缺口是序列化和状态语义，而不是新增编辑界面。

**代码修改范围**

- 在 `apps/web/latex/text-environments.mjs`、`apps/web/latex/blocks.mjs` 为exam拥有的解答和四种选择环境增加精确参数/条目解析；只有正文能由现有文本数学节点完整表示时才结构化。
- 在 `apps/web/src/main.js` 复用现有source-backed容器和列表项，保存原始环境名、可选/必选参数、`\choice` 或 `\CorrectChoice` 标记；隐藏解答仍在编辑投影中可选择和撤销，不新增“显示答案”按钮。
- 在 `apps/web/src/editor/latex-codec.js` 精确恢复解答和选项边界、参数与标记；不可表示的框命令、复杂网格或逐字内容保留局部Raw并走现有源码编辑及XeLaTeX PDF验收。自定义 `TheSolution` 按实际重定义接到普通源容器，只有定义不足时才保持Raw并阻断对应完成项。
- 在 `apps/web/latex/counter-profile.mjs` 和 `apps/web/latex/document-numbering.mjs` 只补充答案打印、答题空间和正确选项状态，不把这些状态混入计数器值。
- 扩展上一步测试并新增 `tests/exam-solutions-choices-pdf.test.mjs`。

**E/D覆盖与处置**

| ID | 环境或关联选项 | 本步处置 |
|---|---|---|
| E010 | `solution` | exam拥有且正文为普通文本/数学时支持；xsim、exsheets、probsoln、qhas分别交后续步骤 |
| E355 | `choices` | exam拥有时支持逐选项结构；xsim示例中的自定义环境交第4步 |
| E404 | `oneparchoices` | exam拥有时支持并验证同行布局 |
| E433 | `oneparcheckboxes` | exam拥有时支持并验证复选框及同行布局 |
| E678 | `checkboxes` | exam拥有时支持并验证逐项复选框 |
| E544 | `TheSolution` | 默认exam定义支持普通正文；本地重定义按实际参数/pre/post实现源容器并做PDF验收，定义不足才阻断 |
| E791 | `solutionbox` | 精确保留必选尺寸；普通正文可编辑，复杂框命令走局部源码编辑，框体行为必须通过独立XeLaTeX PDF验收 |
| D056、D206、D208 | `answers` | 比较打印/不打印解答及 `\CorrectChoice`，不改源切换状态 |
| D209 | `cancelspace` | 分别比较有/无 `answers`、有无可选空间、显式 `\vspace` |
| D044、D205、D206、D207 | `addpoints` | 验证点值标签、半分、总计与选项布局互不被误当作答案空间 |

**验证**

- 对 `answers` 开/关制作同源对照，断言PDF中答案文本的出现/消失、正确选项强调、可选答题空间和 `solutionbox` 空框/有内容框均符合XeLaTeX；分页和坐标也必须比较。
- 为四种选择环境构造短选项、长选项、中文选项、英文选项、中英混排选项和数学选项，覆盖自动换行、跨行、正确选项、页尾以及点值标签。
- 对 `TheSolution` 与 `solutionbox` 分别编译，禁止用一个环境的通过结果代替另一个。
- 在题干、选项、提示性文字、答案和点值标签中做正文/数学编辑；逐项验证源码往返、单次撤销恢复、重做、隐藏解答编辑后不改变答案选项，Raw样本始终字节不变。

### 4. 支持xsim普通正文、文件模式与xsimverb的源码/外部编译边界

**目标**

识别xsim默认 `exercise`/`solution` 和实际声明的自定义练习对。`no-files`（含当前默认）的普通文本/数学复用现有源保留容器；`use-files` 同样保存可编辑正文及文件模式，逐字正文复用现有代码/源码编辑而非丢弃。显式区分打印、使用、计数、属性、分值、集合与外部正文文件。浏览器不伪造 `.tex` 辅助正文的写入、清空或 `final` 禁写结果；这些执行效果必须在隔离目录由真实XeLaTeX生成并回读验收，Raw仅是逐字/执行体的富文本编辑边界，不是该标准功能的终态。

**权威行为与样本证据**

依据 [xsim 0.21手册](https://mirrors.ctan.org/macros/latex/contrib/xsim/xsim-manual.pdf)、[手册源码](https://mirrors.sustech.edu.cn/CTAN/macros/latex/contrib/xsim/xsim-manual.tex) 和 [上游仓库](https://github.com/cgnieder/xsim/)：

- 默认对为 `exercise`/`solution`，默认 `exercise/print=true`、`solution/print=false`。隐藏解答不是删除源码。
- 自0.20起 `no-files` 是默认：正文进入 `exercise-body`/`solution-body` 属性，但不支持逐字材料。`use-files` 将正文逐字写入 `\jobname-类型-id-exercise|solution-body.tex` 后按需输入。
- `clear-aux` 改变辅助信息稳定过程，可能需要更多编译；`final` 禁止重写正文文件。它不是答案可见性选项。
- 每个练习都有内部 `id`；`print=false` 可隐藏但仍编号/使用，`use=false` 对属性、选择和核算影响更深。集合会改变计数推进时点，不能用“当前是否可见”推断编号。
- `points` 与 `bonus-points` 是独立练习属性和总计，单复数标签可语言化；它们不是exam点值语法。
- `\DeclareExerciseType` 可声明自定义环境对、计数器、标题和模板。`xsim.various.tex` 中的 `answer`、`exercise`、`hint`、`problem`、`question`、`solution`，以及其他样本中的 `shortsolution`、`questions`、`exercises`、`solutions`、`examtitle` 都只能按实际声明识别。
- [xsimverb.sty](https://mirrors.hust.edu.cn/CTAN/macros/latex/contrib/xsim/xsimverb.sty) 的 `\XSIMfilewritestart`/`\XSIMfilewritestop`、`\XSIMsetfilebegin(X)`、`\XSIMsetfileend(X)` 和 `\XSIMgobblechars` 提供逐字写文件、行尾/制表符处理、gobble和写入钩子；`use-files` 初始为false，`no-files` 是其反向选择。源码还明确规定 `final` 在文件已存在时禁止重写、不存在时仍写入，因此不能用“final一律不写”或一次内存编译代替文件验收。

**当前差距**

当前 `environment-definitions.mjs` 不提取 `\DeclareExerciseType`，编号模块没有xsim属性、分值和集合状态，编辑器没有xsim容器。`apps/web/src/typesetting/rtex/project-snapshot.mjs` 只负责暂存已有项目输入，不会证明xsim在编译中新生成的正文文件已写对。把所有xsim环境都当可见段落会错误展示默认隐藏解答；把所有自定义名当默认别名会破坏同名本地定义；只做Raw字节断言则遗漏 `use-files`/`xsimverb` 的标准行为。

**代码修改范围**

- 在 `apps/web/latex/environment-definitions.mjs` 提取 `\DeclareExerciseType` 的环境对和参数，并读取样本实际 `\NewTasks`、`NewDocumentEnvironment` 及普通列表/容器声明，记录 `no-files`/`use-files`、逐字捕获、条目命令、参数和模板证据；在 `apps/web/latex/text-environments.mjs` 和 `blocks.mjs` 对正文可完整投影的环境开放普通编辑，文件模式只增加属性，不改变源边界。
- 在 `apps/web/latex/counter-profile.mjs` 保存xsim/xsimverb包选项及print/use/points/bonus-points等状态；在 `document-numbering.mjs` 实现无集合计数、标签和分值属性。集合执行与随机选择若不能从确定输入重放，保留源命令并交由外部XeLaTeX参照，不猜测结果。
- 在 `apps/web/src/main.js` 与 `apps/web/src/editor/latex-codec.js` 复用现有 `environmentSource`、文本/数学和代码/源码编辑：普通 `use-files` 正文可编辑，逐字捕获保持精确字节和原有源码历史；不增加xsim专用UI，不把生成文件写回用户项目。
- 新增 `tests/xsim-environments.test.mjs`、`tests/xsim-environments-pdf.test.mjs`、`tests/xsim-external-files-pdf.test.mjs` 与 `tests/fixtures/xelatex-3c/xsim/`。最后一项在隔离临时目录运行真实XeLaTeX，逐个比较生成的 `*-exercise-body.tex`/`*-solution-body.tex`、辅助文件、日志和PDF，并覆盖 `clear-aux` 多轮编译及 `final` 已存在/不存在文件两分支；生成物不得写入语料或用户项目。

**P/E覆盖与处置**

| ID | 包/环境 | 本步处置 |
|---|---|---|
| P049 | `xsim` — 无选项 | 按当前默认 `no-files` 支持最小普通正文子集；默认隐藏solution |
| P208 | `xsim` — `use-files` | 普通正文按文件模式编辑，逐字正文走现有源码/代码编辑；真实生成文件、重读和PDF由外部XeLaTeX验收 |
| P270 | `xsim` — `clear-aux` | 保留选项；无文件普通正文可编辑，辅助文件清理与稳定过程由真实多轮XeLaTeX验证 |
| P609 | `xsimverb` — 无选项 | 识别写文件原语、gobble和钩子；逐字节保留并支持现有源码编辑，以隔离XeLaTeX生成物和PDF验收，不伪装成普通段落 |
| P1072 | `xsim` — `no-files` | 支持最小普通正文子集；逐字内容属于xsim该模式不支持的输入，保留Raw并以真实XeLaTeX诊断/结果验收，不改写成use-files |
| E016 | `exercise` | 默认xsim对可支持；实际定理走2A，本地普通定义交第9步，不能继承xsim属性 |
| E010 | `solution` | 默认xsim对可支持且默认不打印；其他提供者不得继承此规则 |
| E007、E020、E018、E070 | `answer`、`hint`、`question`、`problem` | 仅在样本实际 `\DeclareExerciseType` 声明且满足无文件普通正文条件时支持；qhas/定理/本地定义另行分派 |
| E062、E115、E792 | `questions`、`exercises`、`solutions` | 仅按样本实际自定义声明处理；不能自动当exam环境或xsim默认别名 |
| E624 | `shortsolution` | 按 `xsim.texwelt-23968.tex` 的实际 `NewDocumentEnvironment` 参数/pre/post实现普通源容器，模板视觉由XeLaTeX PDF验收 |
| E708 | `examtitle` | 按xsim示例实际自定义定义实现普通文本/数学容器；不是exam类内建标题，未解析同名定义才阻断 |
| E507 | `choice` | 按xsim示例实际普通定义实现容器/列表及条目；没有证据证明是exam `\choice` 条目，禁止套用exam语义 |
| E085 | `tasks` | 由实际tasks声明拥有时实现 `\task` 源保留列表，保存参数/星号并验证换行；自定义声明由同一定义驱动路径处理 |
| E355 | `choices` | xsim样本按各自实际列表/任务定义实现条目和正文编辑，不套用exam语义；每个代表定义分别做PDF验收 |
| E526 | `multiplechoice` | 按xsim/exsheets样本实际 `\NewTasks` 声明实现任务列表，保存条目、参数和配置，不是全局命令 |

**验证**

- 分别对P049、P1072、P270、P208构造同源练习/解答；核对默认/显式无文件、辅助文件多次编译和外部正文文件的差异。P208与P609的完成条件包括实际执行外部文件用例并检查生成字节、再次输入和PDF；工具缺失或断言失败只能报告该子任务未完成，不能退回“仅Raw通过”后进入第5步。
- 对 `print/use`、计数器、标签引用、普通与bonus分值、集合前后编号制作XeLaTeX PDF对照，比较文本、字形、坐标和分页；默认隐藏solution不得出现在参考PDF正文中。
- 题干、提示、答案、选项及中英文点值标签均加入中文、英文和混排；在支持子集内测试正文/数学编辑、撤销、重做和源码固定点。
- 对E624、E708、E507、E085、E355、E526逐个保留实际声明夹具，验证参数、条目、正文编辑和原始/重建PDF；同名不同声明不得共用结果，声明无法读取时对应项未完成而不是以未知Raw通过。
- `use-files`、逐字和 `xsimverb` 分别断言未编辑字节固定点及编辑后只变化目标正文；未知模板和无法解析的自定义可执行环境保持Raw。外部文件是否成功只以隔离XeLaTeX的实际生成物为准，不由节点分类或主文档一次编译成功推断。

### 5. 处理exsheets题目/解答、引用选项、占位符和listings扩展

**目标**

支持exsheets默认 `question`/`solution` 及有实际 `\NewQuSolPair` 声明的普通文本/数学子集，保留题号、条件、引用和分值语义。`exsheets-listings` 的默认/声明式lst对复用现有逐字代码编辑，`.lst` 写入与 `\lstinputlisting` 由真实XeLaTeX验收；`<options>` 占位符和无法确认的自定义任务环境必须明确标记，不进入猜测渲染。

**权威行为与样本证据**

依据 [exsheets 0.21k手册](https://mirrors.ctan.org/macros/latex/contrib/exsheets/exsheets_en.pdf)、[手册源码](https://mirrors.hust.edu.cn/CTAN/macros/latex/contrib/exsheets/exsheets_en.tex) 和 [exsheets-listings.sty](https://mirrors.sustech.edu.cn/CTAN/macros/latex/contrib/exsheets/exsheets-listings.sty)：

- `question` 语法为 `\begin{question}[options]{points}`，两个参数均可省略；普通/bonus点值含 `1+1`、`+3`、`!3` 等形式，`!3` 可打印但不计入总分。
- `print=false` 隐藏题目但仍分配ID、编号并保存解答；`use=false` 则完全排除ID访问和解答保存。答案隐藏、条件纳入和ID/计数不是同一件事。
- `solution` 跟随题目保存且默认不原地打印，`solution[print]` 可原地打印；`\printsolutions` 只打印调用时已知的已保存解答，并有all/section/chapter/selective形式。
- `use-ref` 为按section/chapter打印解答增加基于引用的选择，需按真实辅助引用稳定过程验证。
- `question*`/`solution*` 是手册通过 `\NewQuSolPair` 创建的自定义对，不能对所有exsheets文档默认开放。
- `exsheets-listings` 加载exsheets和listings，`\NewLstQuSolPair` 默认生成 `lstquestion`/`lstsolution`，正文写入 `\jobname-exN.lst` 或 `\jobname-solN.lst` 后由 `\lstinputlisting` 输入，属于外部文件行为。
- P784的 `\usepackage[<options>]{exsheets}` 是手册语法占位，不是真实键值；必须原样保留，不解析为一个名为 `<options>` 的有效功能。

**当前差距**

当前没有exsheets参数解析、题目ID、保存解答、点值或引用选择支持，也没有把 `\NewLstQuSolPair` 接到现有 `codeBlock`/`serializeListing` 的逐字源边界。若复用exam逻辑会同时错误处理参数、隐藏题目和点值；若按星号名字设全局别名会覆盖用户定义；只保留lst对Raw而不运行 `.lst` 用例则不能验收这个标准扩展。

**代码修改范围**

- 在 `apps/web/latex/environment-definitions.mjs` 提取 `\NewQuSolPair` 和 `\NewLstQuSolPair` 的身份、七个参数及默认 `lstquestion`/`lstsolution` 对；普通对与lst对不得共用正文解析器。
- 在 `apps/web/latex/text-environments.mjs`、`apps/web/latex/blocks.mjs` 实现exsheets两种可选参数的保守解析和普通正文导入；lst对只在声明精确匹配时复用 `code-listing.mjs` 的逐字边界。自定义模板作为opaque定义属性保存并以XeLaTeX PDF验收，普通正文仍可编辑；只有参数无法逐字保存或非声明式同名未知环境才保持Raw并阻断对应完成项。
- 在 `apps/web/latex/counter-profile.mjs`、`document-numbering.mjs` 分开记录print/use、ID、计数、分值/bonus/不计总分和引用选择；`\printsolutions` 的all/section/chapter/selective及 `use-ref` 按辅助引用重放，不能确定时保留源命令并以外部多轮XeLaTeX为参照，不猜测结果。
- 在 `apps/web/src/main.js`、`apps/web/src/editor/latex-codec.js` 复用现有文本容器、`codeBlock` 和 `serializeListing`，允许修改普通正文或lst代码而精确保留环境参数与pre/post/listings配置，不新增exsheets UI。
- 新增 `tests/exsheets-environments.test.mjs`、`tests/exsheets-environments-pdf.test.mjs`、`tests/exsheets-listings-external-pdf.test.mjs` 与 `tests/fixtures/xelatex-3c/exsheets/`。lst测试在隔离目录核对 `\jobname-exN.lst`、`\jobname-solN.lst` 的编号、字节和再次输入后的PDF。

**P/E覆盖与处置**

| ID | 包/环境 | 本步处置 |
|---|---|---|
| P289 | `exsheets` — 无选项 | 支持最小普通question/solution子集；默认保存而不原地打印solution |
| P784 | `exsheets` — 字面 `<options>` | 手册占位符而非可编译选项；保留原文和Raw分类，另在测试副本替换为合法选项做外部参照，绝不改写原语料 |
| P785 | `exsheets` — `use-ref` | 普通正文可编辑；实现引用选择并以多轮XeLaTeX的aux引用和PDF为验收依据 |
| P413 | `exsheets-listings` — 无选项 | 默认及声明式lst对走现有逐字代码编辑；`.lst` 生成、编号和回读由隔离XeLaTeX实测，非普通文本Raw终态 |
| E018 | `question` | exsheets拥有且参数/正文可表示时支持；exam和定理同名环境不共享此规则 |
| E010 | `solution` | exsheets拥有时支持保存/打印状态；不与exam/xsim/probsoln混用 |
| E780 | `question*` | 仅实际 `\NewQuSolPair` 声明驱动；未声明时Raw |
| E790 | `solution*` | 仅实际配对声明驱动；未声明时Raw |
| E526 | `multiplechoice` | 按手册实际 `\NewTasks` 声明实现任务列表、条目和参数编辑；与第4步共用实现并做独立PDF验收 |
| E085 | `tasks` | 若由实际任务声明拥有则与第4步共用同一列表实现，不另造一套 |

**验证**

- 对无参、仅选项、仅点值、双参数、bonus和 `!` 点值做语法矩阵；对print/use分别核对ID、题号、解答保存与PDF可见性。
- 对 `\printsolutions` 的调用前后位置及 `use-ref` 多次XeLaTeX编译，比较文本、字形、坐标、分页和引用值；all/section/chapter/selective各路径均为本步验收项，未跑到即不得进入第6步。
- P784做原文字节固定点测试并保留占位符分类；P413除代码编辑、撤销/重做和源码固定点外，必须核对实际 `.lst` 文件及最终PDF，不把一次主文档编译成功写成外部文件往返成功。
- 中文、英文、中英混排覆盖问题、答案、选择和点值标签；支持环境内测试正文/数学编辑、撤销/重做、引用稳定及源码固定点，Raw环境只读源字节不变。

### 6. 实现probsoln数据库、条件与确定性重用，执行型路径外部验收

**目标**

实现probsoln的问题定义、答案条件和确定性数据库重用：`defproblem` 保存带参数的非即时打印定义，`onlyproblem`/`onlysolution` 按 `showanswers` 条件排版，`solution` 只负责自身格式。定义及直接条件正文均复用现有文本/数学编辑；`\useproblem`、`\foreachproblem`、`\foreachsolution` 对文档内确定数据可重放，参数与 `#1`…`#9` 不改写权威源码。外部加载、随机选择、交互缺参和 `fragile` 临时文件不以静态猜测代替TeX执行，必须以隔离XeLaTeX的数据库结果、生成文件和PDF验收。

**权威行为与样本证据**

依据 [probsoln 3.05 CTAN页](https://ctan.org/pkg/probsoln)、[probsoln.pdf](https://mirrors.ctan.org/macros/latex/contrib/probsoln/probsoln.pdf) 和 [probsoln.dtx](https://mirrors.hit.edu.cn/CTAN/macros/latex/contrib/probsoln/probsoln.dtx)：

- `answers`/`noanswers`、`\showanswers`、`\hideanswers` 控制 `showanswers`，其中 `\showanswersfalse` 和 `noanswers` 是默认；`onlyproblem` 仅在隐藏答案时显示，`onlysolution` 仅在显示答案时显示，属于条件排版。`defproblem` 内的 `onlysolution` 还会把该问题标记给 `\foreachsolution`，不能只保存可见文本。
- `defproblem` 的语法为 `\begin{defproblem}[n][default args]{label}[option]`，把问题存入数据集供以后重用，不等于立即排版。
- `usedefaultargs` 使 `\foreachproblem` 中 `\thisproblem` 使用定义时提供的默认参数。
- `useproblem`、`foreachproblem`、`foreachsolution`、`loadallproblems`、`loadselectedproblems`、`loadexceptproblems` 和随机加载器执行数据库重用/选择；随机或外部数据库结果不可凭空推导。
- `fragile` 将逐字材料写临时 `.vrb` 文件；单独 `solution` 主要是格式环境，只有配合 `onlysolution` 或答案条件才产生答案抑制。

**当前差距**

`environment-definitions.mjs` 对probsoln仅登记 `textenum`；`document-numbering.mjs` 没有问题数据集、默认参数、条件或确定性重用，`text-environments.mjs`/`main.js`/`latex-codec.js` 也没有非打印定义容器。现有Raw回退虽能保字节，却既没有实现标准条件环境，也不能验证 `usedefaultargs`；后续exam/xsim/exsheets支持仍不得误吞同名 `solution`。

**代码修改范围**

- 在 `apps/web/latex/environment-definitions.mjs` 补充 `defproblem`、`onlyproblem`、`onlysolution`、`solution` 的提供者身份，精确读取 `[n][default args]{label}[option]`，并标记数据集、默认参数、是否含解答、fragile和外部加载命令；参数畸形时保持Raw，不自动修复。
- 在 `apps/web/latex/text-environments.mjs`、`apps/web/latex/blocks.mjs` 增加三种源保留容器：非即时打印的数据库定义、按状态显示的条件正文和普通 `solution` 格式正文。直接定义/条件中的普通文本数学可编辑；`fragile` 正文复用现有源码/代码编辑，随机或交互命令保持源命令节点。
- 在 `apps/web/latex/counter-profile.mjs` 按选项及 `\showanswers`/`\hideanswers` 顺序保存 `showanswers`（默认false）和 `usedefaultargs`；在 `document-numbering.mjs` 建立按定义顺序的数据集、标签唯一性、参数/默认参数及解答标记，重放确定性的 `\useproblem`、`\foreachproblem`、`\foreachsolution` 与条件分支。重用结果是只读投影，编辑只回到唯一定义源，避免双重所有权；外部/随机/交互结果不猜测。
- 在 `apps/web/src/main.js`、`apps/web/src/editor/latex-codec.js` 保存定义头、可选参数、条件环境边界和 `#1`…`#9` 标记，复用现有文本/数学/源码编辑与ProseMirror history；不新增数据库或答案UI，不把定义位置误当作PDF中的即时正文。
- 新增 `tests/probsoln-source.test.mjs`、`tests/probsoln-conditions-pdf.test.mjs`、`tests/probsoln-database-pdf.test.mjs` 和 `tests/probsoln-external-pdf.test.mjs`，覆盖确定重用、外部加载/筛选、固定种子随机、交互缺参的外部参照及 `.vrb` 文件；外部用例全部在隔离临时目录运行。

**P/E覆盖与处置**

| ID | 包/环境 | 本步处置 |
|---|---|---|
| P138 | `probsoln` — 无选项 | 默认 `showanswers=false`；实现定义、条件和文档内确定重用，外部/随机/逐字执行由XeLaTeX参照验收 |
| P979 | `probsoln` — `usedefaultargs` | 原样保留；`\foreachproblem` 使用定义默认参数，缺参且无默认时交外部交互参照，不猜值 |
| E248 | `defproblem` | 非即时打印的源保留定义容器；解析标签、参数和默认值，正文可编辑并供确定重用 |
| E250 | `onlyproblem` | 普通正文可编辑；仅 `showanswers=false` 时进入排版投影 |
| E251 | `onlysolution` | 普通正文可编辑；仅 `showanswers=true` 时进入排版投影，并登记 `foreachsolution` 标记 |
| E010 | `solution` | probsoln拥有时实现 `\solutionname` 格式且正文可编辑；不自行隐去，也不继承其他提供者规则 |

**验证**

- 用 `prob-easy2.tex`、`prob-mixed.tex`、`prob-newdata.tex`、`prob-probspaces2.tex`、`prob-verb.tex` 和 `sample6.tex` 的最小化片段覆盖定义、重用、默认参数、空参数和逐字内容；中文、英文、中英混排分别进入定义、条件正文、参数和 `\solutionname`。
- 对show/hideanswers与onlyproblem/onlysolution做真实XeLaTeX对照，比较文本、字形、坐标和分页；对确定 `\useproblem`/两种foreach、默认参数、外部加载/筛选和固定种子随机分别核对展开文本与顺序，对 `.vrb` 核对实际文件字节。
- 定义和条件路径执行正文/数学编辑、导入—导出—再导入固定点及单次撤销/重做；重用投影的命中只定位到定义源。fragile和不可解析命令保持字节不变，周围article正文/数学仍可编辑。
- 外部数据库、交互缺参和固定种子随机的完成以实际XeLaTeX结果为准；无法运行即保持本步未完成，不得以Raw分类或静态截图声称支持。

### 7. 实现answers关联、examjh的sol及Hefferon可读列表，外部流由XeLaTeX验收

**目标**

把answers风格的 `\Newassociation` 外部文件语义与exam答案显隐彻底分开，同时实现实际本地定义允许的安全编辑。关联源正文使用现有逐字源码/代码编辑，普通 `exercises`、`ans`、`exparts`/`exparts*` 使用现有文本、数学和列表编辑；直接出现且定义可读的 `sol` 也可结构化。文件写入、钩子、目标环境包装、超链接展开和再次输入不由浏览器伪造，必须在隔离目录用真实XeLaTeX核对生成文件与PDF。Raw只用于定义缺失或无法精确保存的执行体，不再是这些标准关联和列表的终端处置。

**权威行为与样本证据**

依据 [answers 2.16 CTAN页](https://ctan.org/pkg/answers)、[answers.pdf](https://mirrors.ctan.org/macros/latex/contrib/answers/answers.pdf)、[answers.dtx](https://mirrors.bfsu.edu.cn/CTAN/macros/latex/contrib/answers/answers.dtx) 及Hefferon上游 [answerjh.sty](https://gitlab.com/jim.hefferon/linear-algebra/-/raw/master/src/sty/answerjh.sty)、[bookans.sty](https://gitlab.com/jim.hefferon/linear-algebra/-/raw/master/src/sty/bookans.sty)、[bookjh.sty](https://gitlab.com/jim.hefferon/linear-algebra/-/raw/master/src/sty/bookjh.sty)、[examjh.cls](https://gitlab.com/jim.hefferon/linear-algebra/-/raw/master/src/sty/examjh.cls)：

- `\Newassociation{xxx}{yyy}{zzz}` 定义源环境 `xxx`，把内容包进目标环境 `yyy` 并写入符号句柄 `zzz`；默认输出 `zzz.tex`，`\Opensolutionfile{zzz}[www]` 可改为 `www.tex`。源码明确以 `Filesave`/verbatim逐字捕获正文，并自动写入目标环境的参数、开始和结束标记。
- `nosolutionfiles` 禁用文件输出并改为当前位置输出；`\Opensolutionfile`、`\Closesolutionfile`、`\Readsolutionfile`、`\Writetofile`、`Filesave` 都是流操作。未打开句柄或禁用文件时文件操作无效，不能仅凭关联声明推断实际生成文件。
- 本地 `examjh.cls` 定义 `\newenvironment{sol}{\question}{}` 和 `\Newassociation{answer}{sol}{answers}`，并在文档开始写入完整答案文档的导言/钩子、在结束时关闭 `answers.tex`。因此 `answer` 是逐字源，`sol` 是带 `\question` 的目标环境；二者都不是exam内建 `solution` 别名，生成目标中的题号也不能在源位置直接猜出。
- `bookans.sty` 的 `single`/`double`、`write`/`nowrite` 控制一个或两个流及是否打开写入；`single,write` 的默认文件是 `bookans.tex`，`\recommended` 可切换推荐题流。它声明 `answer`→`ans`，并把 `exercises` 定义为带 `\item`、`\recitem`、推荐/谜题标记及计数器的 `exerciselist` 包装，故练习列表本身可以编辑，答案捕获和流切换则须保留执行语义。
- `answerjh.sty` 以 `[single,nowrite]` 加载bookans；其答案文件处理路径把 `ans` 重定义为带一个必选标签的 `answerlist`，标签含 `\hyperref`/`\hypertarget` 和条件分支。`exparts` 用 `\partsitem` 产生垂直 `(a)` 列表，`exparts*` 用同一命令产生手动断行的行内 `(a)` 列表；它们共享 `expartscount` 但不是exam `parts`。
- `bookjh.sty` 是进一步输入 `bookjhconcrete.sty` 的本地加载器，不应被误当成独立练习环境定义。D149的 `answers` 是Hefferon TOC目录中的**本地文档类**，加载 `book[twoside,fleqn]` 和本地资源；P643的 `answers` 则是CTAN包，两者不得合并。

**当前差距**

当前解析器没有关联声明、目标参数和流状态，也没有这些本地类/列表的所有权资料；`text-environments.mjs`、`blocks.mjs` 尚未把精确可读列表接到现有容器。将其当普通隐藏段落会丢失逐字捕获、外部文件、目标包装、计数器和超链接；将D149当answers包会丢失整个本地类定义；只验证Raw字节又不会发现 `exparts*`、推荐题流或生成答案文档的错误。

**代码修改范围**

- 在 `apps/web/latex/environment-definitions.mjs` 读取 `\Newassociation`、`exercises`、`ans`、`sol`、`exparts`/`exparts*` 及实际本地类/包定义，记录源环境、目标环境/参数、句柄、当前文件、逐字捕获、列表条目命令和条件超链接；无法加载相对依赖时明确保持未解析。
- 在 `apps/web/latex/text-environments.mjs`、`apps/web/latex/blocks.mjs` 实现定义驱动的源保留列表/容器：`exercises` 保存 `\item`/`\recitem` 和推荐、谜题标记，`ans` 保存必选标签和普通正文，`exparts`/`exparts*` 分别保存垂直/行内模式及 `\partsitem`，直接 `sol` 保存其 `\question` 语义。普通正文使用现有文本数学节点；关联源和 `Filesave` 正文使用现有逐字源码/代码节点，不以富文本重新折行。
- 在 `apps/web/latex/counter-profile.mjs` 保存answers/bookans选项、句柄打开状态和D149本地类身份，保留 `single,write` 与 `fleqn,twoside` 原始顺序；在 `document-numbering.mjs` 重放可确定的 `exercisecounter`、`answerlistcounter`、`expartscount`、目标 `\Currentlabel` 和直接 `sol` 题号。由章节钩子、外部aux或生成文件决定的结果保留为执行状态，不猜值。
- 在 `apps/web/src/main.js`、`apps/web/src/editor/latex-codec.js` 扩展现有 `environmentSource`、列表和源码序列化，确保只编辑目标正文或条目，声明、钩子、星号、标签和分隔字节不变；由 `answer` 生成的 `sol` 投影只读，编辑回到唯一关联源，不新增答案流UI。
- 新增 `tests/answers-associations.test.mjs`、`tests/hefferon-local-environments.test.mjs`、`tests/answers-external-streams-pdf.test.mjs` 和 `tests/hefferon-local-environments-pdf.test.mjs`；流测试使用隔离临时目录，逐个比较生成字节、再次输入、日志和PDF，不写回语料或用户项目。

**D/P/E覆盖与处置**

| ID | 类/包/环境 | 本步处置 |
|---|---|---|
| P643 | `answers` — 无选项 | 解析关联及流操作；源正文走现有逐字源码编辑，普通目标定义可结构化，实际生成/关闭/回读文件由隔离XeLaTeX验收 |
| P731 | `bookans` — `single,write` | 原样保留单流写入选项；实现 `exercises` 列表和标记，`answer` 逐字源可编辑，`bookans.tex` 及推荐题切换由外部参照验收 |
| P732 | `bookjh` — 无选项 | 递归读取实际本地加载链；命中的普通容器复用既有实现，未解析依赖保持明确Raw并阻断对应完成项 |
| P642 | `answerjh` — 无选项 | 保留 `single,nowrite` 加载事实；实现带标签的 `ans` 及两种 `exparts` 普通编辑，超链接/外部book.aux结果用XeLaTeX参照 |
| D149 | `answers` — `fleqn,twoside` | 按本地类加载book及资源，保留原始选项并支持已有正文/数学编辑；类版面与自定义环境分别做XeLaTeX PDF验收，不套用CTAN包语义 |
| D007、D028、D030、D036、D045、D104、D105、D132 | 各 `examjh` 变体 | 保留第2/3步exam状态；本步实现 `answer` 逐字源和直接 `sol` 容器，生成 `answers.tex` 的完整文档、`\question` 与重编译由XeLaTeX验收 |
| E007 | `answer` | answers/examjh/bookans拥有时使用关联逐字源码编辑；qhas交第8步，xsim自定义普通正文交第4步，禁止共享显隐规则 |
| E059 | `sol` | 直接手写且定义可读时支持带 `\question` 的普通正文；关联生成结果只读并回源编辑，绝不设为全局exam `solution` 别名 |
| E279 | `ans` | 实现一个必选标签、answerlist正文、计数和超链接属性；标签可精确保留而正文可编辑，外部引用由PDF/日志验收 |
| E029 | `exparts` | 实现垂直 `\partsitem` 列表与 `expartscount`；不能套exam `parts` |
| E068 | `exparts*` | 实现行内手动断行 `\partsitem` 列表并保留星号；分别验证间距、断行和编号 |
| E115 | `exercises` | bookans拥有时实现练习列表、`\item`/`\recitem` 和推荐/谜题状态；xsim自定义声明交第4步，未知定义不猜测 |

**验证**

- 用实际 `examjh.cls` 的三个副本分别核对定义，不能假设完全相同；验证D132相对路径和D149本地类身份，比较原始/重建PDF的正文、题号、选项顺序、文本、字形、坐标和分页。
- 对 `\Newassociation`、打开/关闭/读取流、`single,write` 与 `single,nowrite` 在隔离目录运行真实XeLaTeX，逐项比较 `answers.tex`、`bookans.tex` 的生成字节、目标环境和参数、再次输入日志及PDF；P731下推荐/普通答案进入同一 `bookans.tex`，另以 `double` 对照验证两个物理文件的分流，不能混淆两种模式。未实际执行则第7步不得完成。
- E029/E068分别验证垂直和行内列表，E115验证 `\item`/`\recitem`、推荐与谜题标记，E279验证必选标签和双向链接；中文、英文、混排用于题干、答案、各部分、编号和链接文字。
- 对列表、直接目标和关联源分别执行正文/数学或现有源码编辑、单次撤销/重做及导入—导出—再导入固定点；生成投影不产生第二编辑所有权，周围article正文/数学保持可编辑。任何外部写文件成功结论都必须有实际文件和重编译证据。

### 8. 实现qhas双计数器、自动标签、普通题目与三个外部流边界

**目标**

为CLP题库的 `qhas.sty` 建立本地包归属和实际行为实现：`question`/`Mquestion` 都推进双计数器并产生自动标签，普通正文可编辑；`Mquestion` 精确保留tcolorbox包装，`hint`/`answer`/`solution` 使用现有逐字源码/代码编辑。三个流及其标题/链接前缀由真实XeLaTeX生成并回读验收，不把外部流误作普通答案显隐，也不以Raw字节测试代替标准功能验收。CLP1/2/3/4的并行文件分别读取，不把一个版本当所有版本。

**权威行为与样本证据**

- 上游 [arechnitzer/CLP1](https://github.com/arechnitzer/CLP1) 的 [qhas.sty](https://raw.githubusercontent.com/arechnitzer/CLP1/master/latex/problembook/qhas.sty) 与语料定义一致：建立 `GlobalQCounter`、`QCounter`，二者均随subsection重置；`GlobalQCounter` 的显示形式含section.subsection.question，`QCounter` 用于题目局部编号。
- `question` 和 `Mquestion` 都依次 `\refstepcounter` 两个计数器并写入 `\label{q:\theGlobalQCounter}`，可选参数只决定是否打印 `($\ast$)`，不是任意标题文本。`Mquestion` 另外以固定tcolorbox选项包裹正文；计数、自动标签、星标和盒子样式是不同语义。
- `hint`、`answer`、`solution` 先向各自流写入指向当前 `q:` 标签的 `H-`/`A-`/`S-` 前缀，再通过newfile的 `\writeverbatim` 把正文分别写入 `hints.foo`、`answers.foo`、`solutions.foo`。它们在定义时打开流，不是简单在主PDF中显示/隐藏富文本。
- `\questionheader`/`\blankheader` 还向三个流写入章节标题、目录项和跳转链接，所以只串接正文不能重建实际文件。外部文件路径、读取时机和条件均须由实际文档及真实编译决定。
- 上游许可仅作研究识别，不把qhas源码复制进Lineae实现。

**当前差距**

当前没有qhas提供者、双计数器、自动 `q:` 标签或newfile流支持；普通 `question` 也没有源保留容器。通用answers处理不能覆盖qhas，因为目标文件、自动标签、题目前缀、流标题和题目盒子均不同；把 `Mquestion` 整体留Raw会无谓放弃可编辑的普通题干。

**代码修改范围**

- 在 `apps/web/latex/environment-definitions.mjs` 登记实际读取到的qhas定义、双计数器、可选星标、固定盒子配置及三个外部流，不内置脱离定义的“qhas兼容模式”；不同CLP版本的定义哈希和差异进入测试事实。
- 在 `apps/web/latex/text-environments.mjs`、`apps/web/latex/blocks.mjs` 为精确匹配的 `question`/`Mquestion` 增加源保留容器，正文复用普通文本数学节点；`Mquestion` 的盒子定义作为不可猜测的 opaque 属性保存，正文仍按同一容器编辑。三个写文件环境复用现有逐字源码/代码节点，不重排正文。
- 在 `apps/web/latex/document-numbering.mjs` 仅在定义匹配时重放 `GlobalQCounter`/`QCounter`、subsection重置、自动 `q:` 标签和 `\ref`/hyperref；在 `counter-profile.mjs` 保存题目星标和流前缀状态。外部文件中的标题、当前标签及页码引用由XeLaTeX结果校准，不静态猜测。
- 在 `apps/web/src/main.js`、`apps/web/src/editor/latex-codec.js` 保存环境参数、盒子边界和逐字正文的精确字节；正文或代码修改只产生一个ProseMirror history事务，派生流预览只读且编辑回到源环境，不新增qhas UI。
- 新增 `tests/qhas-ownership.test.mjs`、`tests/qhas-questions-pdf.test.mjs`、`tests/qhas-source-history.browser.cjs` 和 `tests/qhas-external-streams-pdf.test.mjs`；最后一项在隔离目录核对三个 `.foo` 文件的完整字节、再次输入、日志和PDF。

**P/E覆盖与处置**

| ID | 包/环境 | 本步处置 |
|---|---|---|
| P249 | `qhas` — 无选项 | 读取实际本地定义；实现普通/盒子题目、双计数器和标签，三个逐字流走现有源码编辑并由XeLaTeX实测 |
| E018 | `question` | qhas拥有时支持普通正文、可选星标、双计数器和自动标签；与exam/exsheets/定理分派隔离 |
| E053 | `Mquestion` | 支持与 `question` 相同的正文和计数语义，精确保留tcolorbox属性；盒子视觉以XeLaTeX PDF为准 |
| E020 | `hint` | qhas拥有时逐字写入 `hints.foo`；正文可源码编辑，完整前缀、标题和回读由外部验收，不是xsim提示别名 |
| E007 | `answer` | qhas拥有时逐字写入 `answers.foo`；与answers/bookans/xsim路径隔离 |
| E010 | `solution` | qhas拥有时逐字写入 `solutions.foo`；不套用exam/xsim/exsheets/probsoln显隐规则 |

**验证**

- 对中文、英文、中英混排题目、星标、提示、答案、解答和数学内容做真实XeLaTeX对照，检查双计数器、subsection重置、`q:` 引用、盒子边框/文本坐标和分页；分别运行语料涉及的CLP版本，不能相互代替。
- 在隔离目录核对 `hints.foo`、`answers.foo`、`solutions.foo` 的完整生成字节，包括 `H-`/`A-`/`S-` 前缀、`\questionheader`/`\blankheader` 标题、目录命令和正文；关闭后再次输入并比较PDF，缺任一项则第8步未完成。
- 同名 `question`/`solution` 在exam、exsheets、xsim、probsoln和qhas样本之间交叉导入，断言没有状态串扰；派生流只读并回源编辑。
- 普通/盒子题干和逐字流分别验证目标编辑、光标/选区、单次撤销/重做和源码固定点；周围article文本/数学仍可编辑，未编辑的环境、宏和分隔字节不变。

### 9. 实现可读本地包装/列表，并为执行依赖和未解析输入建立显式验收边界

**目标**

完成剩余本地类/包和自定义环境的逐项实现或有据可查的阻断处置。实际定理、带参包装、普通列表/引用容器和tcolorbox中的普通正文分别复用既有定理、列表、文本数学和opaque配置；memoir逐字环境复用源码/代码编辑。pythontex、texosquery等外部程序不在浏览器执行，以隔离且明确授权的XeLaTeX工具链验收。D216选项不匹配和P1064缺失包必须给出确定诊断及外部参照路径，不能把“本地”“自定义”本身当作永久Raw理由。

**权威行为与样本证据**

- D216的 [lab.cls](https://gitlab.com/jim.hefferon/linear-algebra/-/raw/master/src/lab/lab.cls) 是Hefferon本地类，加载book并透传选项；其声明的是无值 `rerun`，用于向pythontex传递重跑行为。D216字面 `rerun=always` 与该声明不等价，必须保留原文并由真实XeLaTeX日志判定诊断/版面，不能自动规范化成 `rerun`。
- [texosquery 1.7](https://ctan.org/pkg/texosquery) 及 [上游仓库](https://github.com/nlct/texosquery) 提供依赖Java/shell-escape的操作系统查询，不提供练习环境。查询结果依赖外部进程和授权模式，不能由静态正文投影伪造。
- P1064 `usualjh` 在Hefferon proofs样本中被加载，但当前语料检索未找到对应 `usualjh.sty`；没有定义就没有可实现语义。当前输入只能作为缺失依赖验收，若外部环境提供该文件，则必须读取同一版本定义后回到第1步实现，而非猜测为 `bookjh`。
- E373 `probtag` 在OpenLogic多个本地env文件中以 `\newenvironment{probtag}[1]{\begin{prob}}{\end{prob}}` 包装 `prob`，有一个参数，可实现为保留参数的定理包装，而不是独立题目原语。
- E710 `exlist`、E108 `exes` 来自Hefferon proofs本地 `testtext.sty`；E772 `problemquote` 来自Hefferon TOC本地定义。按实际 `\newenvironment`/列表参数重建后，普通正文和条目可以编辑，pre/post定义必须逐字保留。
- E816/E817是memoir文档的本地逐字示例，富文本不能替代逐字捕获，但现有源码/代码编辑可以安全修改其正文。E491 `texercise` 是tcolorbox文档示例；盒子配置和普通正文应分层保存，盒子最终视觉由XeLaTeX决定。
- E309 `exercisegroup`（Beezer FCLA）、E332 `procedure`（Selinger）、E033 `ex`、E061 `prob` 等均须以各自父文档实际定义为准。实际为定理就走2A；实际为普通包装/列表就实现对应源容器；定义含不可表示执行逻辑时保留执行命令并走源码编辑和外部PDF验收，不设全局语义。

**当前差距**

`environment-definitions.mjs` 能报告定义不足，但当前计划尚未把可读的本地包装和列表交给已有容器，也未为shell-escape、pythontex和缺失包设置完成门。`custom-environments.mjs` 的Raw/structured/opaque审计应继续以实际定义为条件；Raw可保护无法表示的片段，却不能代替对可读普通正文、列表和逐字正文的编辑实现。

**代码修改范围**

- 在 `apps/web/latex/environment-definitions.mjs` 和 `apps/web/latex/custom-environments.mjs` 读取并锁定每个来源的定义文本、参数个数、星号、条目命令、pre/post源码和外部执行标记；同一E ID的不同代表定义分别保留，不做名称级全局注册。
- 在 `apps/web/latex/text-environments.mjs`、`apps/web/latex/blocks.mjs` 将可读的普通包装、引用/分组和列表接到现有 `environmentSource` 与列表容器；E373复用2A `theoremBlock` 并保存一个必选参数，E108/E710保存条目与标签，E772/E309/E332保存定义边界和普通正文，E491把盒子配置作为opaque属性而正文仍可编辑。无法完整表示的定义保持Raw，但须有该具体定义的语法/执行证据和对应外部验收用例。
- 在 `apps/web/src/main.js`、`apps/web/src/editor/latex-codec.js` 为E816/E817及外部程序片段复用现有源码/代码编辑和history；其余支持容器复用文本/数学事务。不得执行shell命令、自动补全缺失包、改写未知选项或新增本地环境UI。
- 在 `apps/web/latex/counter-profile.mjs` 保留D216原始 `rerun=always` 和“本地声明不匹配”诊断；在 `document-numbering.mjs` 只重放有确定定理/列表/标签依据的编号。P1038保留包加载和查询源，不在普通测试开启shell-escape。
- 新增 `tests/exercise-local-environments.test.mjs`、`tests/exercise-local-environments-pdf.test.mjs`、`tests/exercise-execution-boundaries.test.mjs` 和 `tests/exercise-local-source-history.browser.cjs`；执行型PDF测试使用隔离目录、固定环境和明确授权，缺失包测试保存实际错误日志。

**D/P/E覆盖与处置**

| ID | 项 | 明确分类与处置 |
|---|---|---|
| D216 | `lab` — `rerun=always` | 原样保留并支持类内已有正文/数学编辑；真实XeLaTeX确定选项诊断，pythontex源码可编辑，重跑结果由隔离授权工具链验收，不伪造成功 |
| P1038 | `texosquery` — 无选项 | 识别为OS查询而非练习包；查询命令保持源码编辑，shell-escape/Java结果只能由隔离授权XeLaTeX参照，普通编辑路径不执行外部命令 |
| P1064 | `usualjh` — 无选项 | 当前输入因定义文件缺失而阻断；保持Raw、原选项和确定性缺失依赖诊断，并比较外部XeLaTeX错误；一旦提供定义必须回到第1步实现，禁止猜定义 |
| E033 | `ex` | 按Selinger等实际定义走2A定理或普通源容器；正文可编辑，其他执行逻辑保留并做对应外部PDF验收 |
| E061 | `prob` | OpenLogic/Selinger等定义分别处理；定理走2A，普通包装实现源容器，E373包装复用同一归属而不复制状态 |
| E108 | `exes` | 读取Hefferon精确定义后实现源保留列表/容器，条目、标签和普通正文可编辑；PDF验证本地间距与编号 |
| E309 | `exercisegroup` | 实现Beezer定义驱动的分组/包装容器，普通正文可编辑，定制pre/post作为opaque定义保存；执行型细节由XeLaTeX PDF验收 |
| E332 | `procedure` | 实现Selinger等实际定义的参数和普通容器/列表；定义含不可表示执行体时走现有源码编辑及外部参照，不猜全局过程语义 |
| E373 | `probtag` | 实现带一个必选参数的 `prob` 定理包装，复用2A编号/引用和文本数学编辑，不建立第二计数器 |
| E491 | `texercise` | 保存tcolorbox配置并支持普通正文/数学编辑；完整盒子执行不在浏览器伪造，以真实XeLaTeX边框、文本坐标和分页验收 |
| E710 | `exlist` | 按Hefferon精确定义实现列表、条目和标签；与E108分别保留来源及参数，不互相套版式 |
| E772 | `problemquote` | 实现Hefferon TOC实际引用/包装容器，普通正文可编辑并逐字保留pre/post定义，PDF核对缩进和间距 |
| E816 | `verbexami` | memoir本地逐字示例；复用现有源码/代码编辑，真实XeLaTeX核对逐字输出，不转普通段落 |
| E817 | `verbexamii` | 与E816分别保存定义和逐字正文，分别做编辑、固定点及PDF验收 |
| E266 | `step` | ArXiv样本中的定理声明；走2A，不设为步骤列表 |
| E406 | `Question` | ArXiv样本中与Theorem共享计数器的定理；走2A，大小写不与 `question` 合并 |
| E465 | `exs` | ArXiv样本中与 `thm` 或 `equation` 共享的定理；按实际声明走2A |
| E709 | `exer` | `thmtest.tex` 的 `\newtheorem{exer}{Exercise}`；走2A |
| E016、E018、E070 | `exercise`、`question`、`problem` | 在相应ArXiv/thmtools样本中若实际为定理则走2A；包提供者路径只在实际加载时生效 |

**验证**

- 为表中每个E ID保留至少一个来源夹具、定义摘要和行为断言；特别测试 `probtag` 参数、大小写 `Question`、共享计数器定理、E108/E710条目、E772引用缩进和两个memoir逐字环境。
- 中文、英文、中英混排分别进入普通包装、列表条目、定理、盒子及逐字正文；比较原始/重建XeLaTeX PDF的文本、字形、坐标和分页，不能用通用article结果替代本地定义结果。
- D216运行真实XeLaTeX保存 `rerun=always` 的实际日志和版面，再在隔离授权环境运行pythontex重跑链；P1038另行运行明确授权的shell-escape/Java参照。工具或授权缺失时对应执行子任务保持未完成，不得以Raw保真宣告完成。
- P1064先断言Lineae与外部XeLaTeX都给出缺失 `usualjh.sty` 的可诊断失败且源码不变；若参考环境实际能找到包，则该前提被推翻，必须补入同版定义和实现测试，不能继续以“未找到”通过。
- 所有支持容器执行目标编辑、光标/选区、单次撤销/重做、导入—导出—再导入固定点及周围article正文/数学回归；执行体和逐字节点只走已有源码编辑，未编辑字节保持不变。

### 10. 汇总85项覆盖矩阵，逐项锁定实现与外部验收完成门

**目标**

在代码实现收尾前做一次独立覆盖审计，确保不是只支持常见 `question`/`solution` 而遗漏选项变体或自定义别名。矩阵中的“支持”表示对应步骤的普通文本/数学或现有源码编辑已经实现；“外部执行边界”表示浏览器只负责源保真编辑，但必须用真实XeLaTeX生成物/PDF完成验收；“阻断”只用于占位符、定义缺失或明确不兼容，并须附诊断和外部参照路径。Raw可以是这些路径的局部节点表示，但任何分配项都不能仅凭Raw分类或字节固定点宣告完成。

**权威行为与当前差距**

本步不再引入新语义，权威依据仍为第1—9步列出的CTAN/上游资料和实际本地定义。当前Lineae没有专门的3C测试套件，因此必须以ID而不是仅以环境名统计覆盖；同一个E ID在不同文档有不同定义时，至少保留各代表归属的测试。

**代码修改范围**

- 只修改前述步骤已经列出的模块，不增加覆盖矩阵运行时状态或新UI。
- 新增 `tests/exercise-corpus-coverage.test.mjs`，把D/P/E的ID、原始类/包/环境名、精确选项、预期提供者、实现节点、Raw具体原因、外部参照用例和完成证据写入测试数据；测试 fixtures 放在 `tests/fixtures/xelatex-3c/`。
- 若矩阵发现遗漏，只回到拥有该语义的现有模块修复，不在测试里硬编码绕过。

**完整D清单（19项）**

- `examjh`：D007 `answers, nolegalese, 11pt`；D028 `noanswers, nolegalese, 11pt`；D030 `11pt,answers`；D036 `answers, nolegalese`；D045 `11pt`；D104 `11pt,noanswers`；D105 `answers`。
- 相对本地类：D132 `../../jh/examjh` — `11pt,spaceforname`。
- `exam`：D044 `addpoints`；D056 `answers`；D103 `12pt`；D204无选项；D205 `12pt,addpoints`；D206 `12pt,addpoints,answers`；D207 `addpoints,12pt`；D208 `answers,12pt`；D209 `cancelspace`。
- 其他本地类：D149 `answers` — `fleqn,twoside`；D216 `lab` — `rerun=always`。
- 结论：19项均须有夹具及第2/3/7/9步要求的实现证据；D149按本地类正文和版面验收，D216另需选项日志及pythontex执行边界验收，任何一项未实测都不得把对应D标为完成。

**完整P清单（18项）**

- `xsim`：P049无选项；P208 `use-files`；P270 `clear-aux`；P1072 `no-files`。
- 其他xsim家族：P609 `xsimverb` 无选项。
- `exsheets`：P289无选项；P784字面 `<options>`；P785 `use-ref`；P413 `exsheets-listings` 无选项。
- `probsoln`：P138无选项；P979 `usedefaultargs`。
- 本地/答案家族：P249 `qhas` 无选项；P642 `answerjh` 无选项；P643 `answers` 无选项；P731 `bookans` — `single,write`；P732 `bookjh` 无选项。
- 其他：P1038 `texosquery` 无选项；P1064 `usualjh` 无选项。
- 结论：18项均保留原始选项并有实现或明确阻断路径。P208/P270/P413/P609/P138/P979/P643/P731/P249/P1038的生成文件、条件、外部选择或授权执行必须实测；P784只在测试副本替换占位符做合法选项参照，原文仍验收固定点；P1064当前以双方一致的缺失依赖诊断为阻断验收，若参考环境提供包则必须回到定义实现，均不得以Raw保真代替完成。

**完整E清单（48项，按ID顺序）**

| ID | 环境 | 代表归属与最终处置 |
|---|---|---|
| E007 | `answer` | xsim普通自定义正文可编辑；answers/examjh/bookans/qhas走关联或newfile逐字源码编辑，并分别完成生成文件/PDF验收 |
| E010 | `solution` | exam/xsim/exsheets/probsoln分别实现各自格式和条件；qhas走逐字源码编辑及 `solutions.foo` 外部验收，禁止全局别名 |
| E016 | `exercise` | xsim默认普通正文和属性按第4步实现；定理走2A，其他本地普通定义走源容器 |
| E018 | `question` | exam条目、xsim/exsheets普通题目、qhas普通/星标题目及2A定理分别实现并交叉隔离 |
| E020 | `hint` | xsim声明式普通正文可编辑；qhas逐字正文可源码编辑并完成 `hints.foo` 生成/回读/PDF验收 |
| E029 | `exparts` | Hefferon垂直 `\partsitem` 列表、计数器和正文编辑；非exam parts |
| E033 | `ex` | 按实际定义走2A或本地普通源容器；具体执行细节由对应XeLaTeX PDF验收 |
| E053 | `Mquestion` | qhas普通正文、星标、双计数器和标签可编辑，tcolorbox配置opaque保存并以PDF验收 |
| E059 | `sol` | examjh直接源支持带 `\question` 正文；关联生成结果只读回源编辑，并完成 `answers.tex` 重编译 |
| E061 | `prob` | 本地定理走2A，普通包装走定义驱动源容器；被E373复用，不复制状态 |
| E062 | `questions` | exam内建层级或xsim实际自定义对分别实现；严格分派 |
| E068 | `exparts*` | Hefferon行内 `\partsitem` 列表和星号边界可编辑，独立验证断行/编号；非exam星形变体 |
| E070 | `problem` | xsim自定义、2A定理或本地普通容器按实际定义实现 |
| E083 | `parts` | exam层级；仅exam拥有时支持 |
| E085 | `tasks` | 实际任务声明驱动源保留列表和 `\task` 编辑，版式/参数由PDF验收 |
| E108 | `exes` | Hefferon精确定义驱动的本地列表/容器，条目、标签和正文可编辑 |
| E115 | `exercises` | bookans列表、`\item`/`\recitem` 和推荐/谜题标记可编辑；xsim自定义对另走第4步 |
| E248 | `defproblem` | probsoln非即时打印数据库定义容器，标签/参数/默认值及正文可编辑并供确定重用 |
| E250 | `onlyproblem` | probsoln普通条件正文可编辑，仅 `showanswers=false` 排版并做双分支PDF验收 |
| E251 | `onlysolution` | probsoln普通条件正文可编辑，仅 `showanswers=true` 排版并登记foreach标记 |
| E266 | `step` | 定理声明；2A |
| E279 | `ans` | answerjh带必选标签的answerlist，正文、计数和链接属性可编辑，外部引用由PDF/日志验收 |
| E309 | `exercisegroup` | Beezer定义驱动的分组/包装容器，正文可编辑，opaque pre/post及版式由PDF验收 |
| E332 | `procedure` | Selinger等实际参数和普通容器/列表按定义实现；执行体走源码编辑和外部参照 |
| E355 | `choices` | exam内建选择列表按第3步实现；xsim自定义按实际列表/容器定义实现，绝不共享语义 |
| E373 | `probtag` | OpenLogic带一个参数的 `prob` 定理包装，复用2A正文、编号和引用 |
| E404 | `oneparchoices` | exam同行选项；支持最小子集 |
| E406 | `Question` | 定理声明；2A，保留大小写 |
| E433 | `oneparcheckboxes` | exam同行复选项；支持最小子集 |
| E441 | `subparts` | exam层级；支持最小子集 |
| E465 | `exs` | 定理声明；2A |
| E491 | `texercise` | tcolorbox配置opaque保存，普通正文/数学可编辑；盒子边框、坐标和分页由XeLaTeX验收 |
| E507 | `choice` | xsim示例自定义普通容器/列表按实际定义实现；非exam条目，不猜全局语义 |
| E526 | `multiplechoice` | `\NewTasks` 等声明驱动任务列表，条目/参数可编辑并做PDF验收 |
| E544 | `TheSolution` | exam可重定义输出环境；默认普通正文可编辑，本地精确定义按实际容器实现 |
| E624 | `shortsolution` | xsim示例 `NewDocumentEnvironment` 按实际参数实现普通源容器，模板细节由PDF验收 |
| E630 | `subsubparts` | exam第四级；支持最小子集 |
| E678 | `checkboxes` | exam逐项复选；支持最小子集 |
| E708 | `examtitle` | xsim示例自定义普通容器按实际定义实现；非exam内建标题 |
| E709 | `exer` | amsthm定理；2A |
| E710 | `exlist` | Hefferon精确定义驱动的列表、条目和标签可编辑，与E108分别验收 |
| E772 | `problemquote` | Hefferon本地引用/包装容器，正文可编辑，pre/post和缩进间距由PDF验收 |
| E780 | `question*` | exsheets `\NewQuSolPair` 自定义普通题目；声明驱动 |
| E790 | `solution*` | exsheets `\NewQuSolPair` 自定义解答；声明驱动并验证保存/打印状态 |
| E791 | `solutionbox` | exam必选尺寸框和普通正文可编辑；独立验证空框/有内容框，不套TheSolution |
| E792 | `solutions` | xsim示例实际自定义对/容器按第4步实现；非全局解答集合命令 |
| E816 | `verbexami` | memoir本地逐字示例；现有源码/代码编辑及真实XeLaTeX逐字PDF验收 |
| E817 | `verbexamii` | 与E816分别实现源码/代码编辑、固定点及逐字PDF验收 |

**验证**

- 测试启动时断言D/P/E集合大小分别严格为19/18/48、ID无重复无遗漏、选项字符串逐字匹配；环境名按ID核对，而不是只按名字去重。每项还必须指向前述步骤的实现测试和完成证据，禁止只登记分类。
- 每条普通编辑路径至少有导入、导出、目标编辑、撤销/重做、编号/引用和真实XeLaTeX PDF验证；每条逐字/外部执行路径至少有现有源码编辑、history、生成文件字节、再次输入和PDF验证；只有局部Raw的项也必须证明其余分配语义已由这些路径覆盖。
- 分类为“本地”“自定义”“占位符”“未解析”“条件”“外部文件”“逐字”“shell-escape”的项必须在测试输出中保留具体原因和验收结果，不能以一个泛化unsupported吞掉原因。P784/P1064等阻断项按第5/9步的专门参照标准验收；任何必需用例缺失或失败都使对应ID及第10步保持未完成。

### 11. 以源码固定点、真实XeLaTeX PDF和现有编辑行为完成整体验收

**目标**

完成3C的端到端验收，并保留最后一个有效呈现直到兼容替换就绪。验收对象不只是最终截图，还包括快速编辑、隐藏答案、引用多轮编译、外部文件失败、条件切换和过期渲染结果。第1—10步列出的普通编辑、生成文件、条件、随机/数据库、引用和授权执行用例都是完成门；任何未经实测或失败的路径必须使对应子任务保持未完成并如实列出，不能退回Raw保真后宣称整体验收通过。

**权威行为与当前差距**

编译XeLaTeX PDF是最终视觉参照；浏览器编辑投影不能替代它。当前 `apps/web/src/ui/native-tex-preview.mjs:1-40` 的原生预览是 rtex/LuaLaTeX，`apps/web/src/typesetting/engine-profile.mjs:9-44` 只给XeLaTeX提供浏览器排版而由LuaLaTeX承担原生最终通道，故本步所有“真实XeLaTeX/编译/PDF”均指在可信隔离测试目录中运行外部XeLaTeX→XDV→xdvipdfmx所得的测试真值，不是当前产品原生XeLaTeX输出；这些PDF/XDV/log不得进入产品预览、发布或导出。本块不新增进程或后端，也不以4D为隐含前置条件。`apps/web/src/editor/source-sync.js` 已规定富文本只是权威源码投影，`projectBlocks` 必须验证精确拼写后才允许替换；`apps/web/src/editor/latex-codec.js` 的Raw序列化返回原始 `attrs.source`。这些是验收必须保护的现有契约。当前没有3C专门浏览器/PDF测试，也不能把模板目录中的 `course-exam-zh` 当作解析或渲染支持证据。

**代码修改范围**

- 只允许为修复验收暴露的3C问题修改第1—10步已列模块；表现层继续复用现有浏览器结构化呈现和 `apps/web/src/main.js` 的文本数学编辑，不新增编辑UI、原生XeLaTeX进程或LuaLaTeX路径。
- 新增 `tests/exercise-source-roundtrip.test.mjs`、`tests/exercise-source-history.browser.cjs`、`tests/exercise-presentation.browser.cjs` 和 `tests/compare-exercise-pdf.mjs`；复用 `tests/compare-wrap-pdf.mjs`、`tests/source-mode-undo-browser.cjs`、`tests/standalone-source-history.test.mjs` 的既有方法。
- fixtures只放 `tests/fixtures/xelatex-3c/`；外部文件测试在隔离临时目录进行，不污染语料或仓库。

**覆盖与验收标准**

- 对第10步全部19D、18P、48E执行覆盖审计。支持项测试普通中文、英文、中英混排题干、提示、答案、选择及点值标签，含行内/展示数学、长段落、标签引用和跨页。
- 原始文档导入再导出必须字节相等；仅修改一个题干或解答字符时，其他环境、注释、宏、选项顺序和分隔字节不变；再次导入达到固定点。
- 在每种支持的源保留环境中使用现有article正文与数学编辑，测试光标、选区、输入、撤销/重做；隐藏解答和非即时打印定义也可编辑且撤销恢复原文。逐字、外部流和执行体使用已有源码/代码编辑并测试同一history契约，派生文件/重用投影只读且回源编辑。
- 对exam答案/分值/空间、xsim print/use/文件模式、exsheets print/use/引用、probsoln条件/参数/确定重用、answers/qhas/bookans外部流及Hefferon本地列表分别验证对应语义，不能用单一“答案开/关”测试代替，也不能用主文档一次编译成功代替生成物和回读检查。
- 所有支持的视觉路径必须与原始XeLaTeX和重建XeLaTeX PDF比较：提取文本及字形、检查文本和关键规则的坐标、比较分页；差异需定位到语义或明确记录的渲染近似，不能只比较截图观感。
- 在浏览器中快速连续编辑，并向外部分离测试/oracle进程注入延迟、失败与乱序完成，确认其结果不改变应用中的Raw/结构化文档状态、选区或history；应用继续保留最后一个有效结构化呈现，hit-testing/选区与之保持一致，不空白闪烁，也不得把迟到的外部PDF当成产品输出。不得靠任意延时或重试掩盖。
- 运行相关现有测试、`npm run build`，确认预期服务器实际提供更新后的 `apps/web/editor.mjs`；只有在获得授权时才重启服务。记录XeLaTeX、PDF工具、浏览器和平台版本。

**外部文件与条件路径的完成门**

- 只有在隔离目录实际运行并检查生成文件完整字节、关闭/再次输入、所需多轮编译、日志及最终PDF后，才可报告相应外部文件路径已验证；否则对应ID和本步均保持未完成。“仅验证源码Raw保真，外部文件行为未测试”可以是中间报告，不能是完成结论。
- 条件分支必须分别编译并检查正文、计数器、标签和分页；`use=false`、all/section/chapter/selective打印、随机数据库、默认参数、外部加载/筛选、推荐题切换和引用多轮等第4—8步列出的分支均为必跑项，缺一项就明确阻断对应完成状态。
- `texosquery`/shell-escape、pythontex、逐字捕获、listings写文件不得因主文档其余部分成功而被宣称支持；源码/代码编辑与外部执行分别验收，工具或授权缺失时执行子任务未完成。P1064只按第9步验收当前缺失依赖的确定诊断；若外部XeLaTeX能加载 `usualjh`，必须补定义并实现，不能继续以未解析Raw通过。

## Agent 执行要求

- 严格按步骤顺序工作：**完整实现并验证一个子任务后，才能开始下一个子任务**；发现前置假设被XeLaTeX证据推翻时，停止扩展并回到拥有该语义的边界重新诊断。
- 每次只修改该步骤列出的最小范围，不做无关重构、格式化、依赖升级或顺手修复；不实现LuaLaTeX，不新增编辑UI，不复制许可未审查的外部实现。
- 不得为提高“支持率”猜测环境含义。未知定义、占位符、未解析本地包、条件编译、数据库选择、逐字捕获、外部文件和shell-escape必须保持source-faithful，但Raw只是局部安全表示：分配的普通语义必须实现，执行语义必须完成本计划的外部参照验收；只有第5/9步明确允许的占位符或缺失依赖可按其专门阻断标准验收。
- 完整走研究、最小复现、实现、回归测试、源码往返、撤销/重做、真实XeLaTeX PDF文本/字形/坐标/分页比较和浏览器呈现验证的流程，不跳步，不以构建成功代替行为正确。
- 每步结束都核对19D、18P、48E覆盖矩阵中的相关项；同一环境名的不同提供者必须分别测试，所有选项保留原始顺序和拼写。任一分配ID只有Raw分类、字节固定点或“未测试”结论而没有前述实现/外部参照证据时，不得进入下一步。
- 最终报告必须区分已实现、已构建、已测试、已在目标环境验证的状态，并诚实列出未测试的外部文件、条件编译、shell-escape、随机/数据库路径及任何未解决的本地定义；这些遗漏同时是对应子任务和整体验收的未完成项。不得把Raw回退、源码保真或部分子集描述成完整TeX执行支持，也不得在未运行必备用例时报告本计划已完成。
