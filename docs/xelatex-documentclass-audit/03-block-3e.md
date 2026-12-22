# 块 3E：算法、代码与字面量环境——逐步修复方案

## 逐步修复方案

### 1. 先建立“提供者—捕获边界—可编辑等级”输入层，未知语义一律无损 Raw

- **目标与覆盖**：为 `01-corpus-inventory.md` 中本块全部 **17 个 P 项和 31 个 E 项**建立同一份来源记录：环境精确名称（含大小写和星号）、实际 class/style/package 提供者、参数、包选项、局部重定义、原始 begin/end/body 字节、换行风格和安全等级。标准包只有在真实加载后才提供环境；本地定义优先，但位于示例代码内的定义不得成为外层文档定义。可静态且无损维护的结构才可进入现有文本、数学或代码节点；未知、任意 TeX 执行、写文件、延迟引用、shell-escape、外部工具和 PDF JavaScript 全部保持 source-faithful Raw。
- **权威行为**：[LaTeX2e 源码](https://mirrors.ctan.org/macros/latex/base/source2e.pdf)、[LaTeX 环境及参数接口](https://mirrors.ctan.org/macros/latex/base/usrguide.pdf)和 [verbatim 官方手册](https://mirrors.ctan.org/macros/latex/required/tools/verbatim.pdf)共同说明普通环境与逐字捕获环境的读入方式不同；字面量 body 不能先按注释、数学或控制序列解释。真实语义以受控样本的 XeLaTeX 编译和 PDF 为准，不以环境名相似性推断。
- **当前差异**：`apps/web/latex/source-structure.mjs` 的 `literalEnvironments` 只有 `verbatim`、`verbatim*`、`lstlisting`、`minted`，`literalEnvironmentClose` 因而不是通用捕获器；`apps/web/latex/code-listing.mjs:23-49` 只接受 `lstlisting` 和不带星号的 `verbatim`，且只解释简单 `language`；`apps/web/latex/environment-definitions.mjs:20-52` 尚无本块 package-environment 注册。`apps/web/latex/blocks.mjs` 没有算法导入器，但其 `rawNode` 和 `environmentOwner` 已分别提供无损降级与定义归属边界，不应另建平行状态系统。
- **窄代码范围**：只扩展 `source-structure.mjs` 的提供者驱动捕获表、`environment-definitions.mjs` 的本块定义登记、`packages.mjs` 的声明/选项读取，以及 `blocks.mjs` 到现有节点的分派；继续使用 `apps/web/src/main.js` 的 Raw atom 和 `apps/web/src/editor/latex-codec.js` 的 Raw 序列化。不增加设置面板、环境选择器或其他编辑 UI，不改 LuaLaTeX，不在预览进程写语料文件或启动编译器、Python、Pygments、JavaScript。
- **聚焦验证**：先为每个 ID 建立一条“提供者、出现路径、支持等级”断言，再测 LF/CRLF、UTF-8、tab、空 body、body 内 `\begin`/`$`/`%`/反斜杠、看似结束标记但并非合法独立结束行的文本及未闭合输入。未编辑导入→导出必须保留 Raw 源；导入→导出→再导入达到字节或既定分隔符不动点。每项明确记录是结构化排版、有限安全子集还是 Raw，禁止把 Raw 的通用样式宣称为 XeLaTeX 对齐。

### 2. 对齐 verbatim、upquote 与 alltt，区分纯字面量和仍执行 TeX 命令的环境

- **目标与覆盖**：**P031** `verbatim`（无选项）覆盖 **E022** `verbatim` 与 **E815** `verbatim*`；**P1063** `upquote`（无选项）只改变适用的逐字文本中 ASCII 单引号和 grave accent 的实际字形，不改源码字符；**E365** `alltt` 单独建模。E022 保留已有正文编辑，E815 只有在完整星号语义可维护时才从 Raw 升级；alltt 中可安全维护的文字和 `\(...\)`/`\[...\]` 数学复用现有节点，未知命令、`\input` 或不可维护分组保持 Raw。
- **权威行为**：[verbatim 官方手册](https://mirrors.ctan.org/macros/latex/required/tools/verbatim.pdf)说明该包重实现 `verbatim`/`verbatim*`：逐行、保持空格，星号形式显示可见空格，结束标记捕获有严格限制；默认长行不是 CSS 式自动换行。[upquote 官方手册](https://mirrors.ctan.org/macros/latex/contrib/upquote/upquote.pdf)说明其在 verbatim 中使用直单引号和 grave accent 字形。[LaTeX 官方 alltt 手册](https://mirrors.ctan.org/macros/latex/base/alltt.pdf)明确 alltt 类似 verbatim，但 `\\`、`{`、`}` 保持通常含义，`$` 仍是普通美元符号，数学须用 `\(...\)` 或 `\[...\]`。
- **当前差异**：E022 已由 `code-listing.mjs` 进入 `codeBlock`，E815 在 `tests/parser-robustness.test.mjs:169-184` 中被明确断言为 Raw；`apps/web/src/main.js:305-324` 的 `LanguageCodeBlock` 只保存 `listingSource`，没有 alltt 结构。`apps/web/pages.css:635` 的 `pre[data-raw] { white-space:pre-wrap; ... }` 会擅自软换行，`apps/web/src/typesetting/paragraph-layout.js:777-784` 只对现有 code/Raw verbatim 做特殊处理，尚未表达 TeX 的 overfull line、可见空格、字体字形和 alltt 行内命令。
- **窄代码范围**：扩展 `code-listing.mjs` 的星号 verbatim profile 和原位序列化，必要时在 `blocks.mjs` 为 alltt 使用现有受控 block/inline 容器；`latex-codec.js` 只序列化对应结构，不把 alltt 伪装成普通 lstlisting。字体、空格和行盒在现有 typesetting/profile 与 `paragraph-layout.js` 接口中处理，`pages.css` 仅消费语义 class；upquote 由包状态选择字形，绝不替换导出的 `'`/反引号字符。
- **聚焦验证**：逐项覆盖三个 P/E 家族，样本含连续/首尾空格、空行、tab、`$x$`、`%`、`\alpha`、ASCII 引号、中文、English 和 `中文 mixed Latin 123`。对真实 PDF 比较逐行基线、可见空格、长行是否越界、实际 `pdffonts` 字形和文本坐标；alltt 另测字体命令、分组和数学。编辑一个字符或公式后只改 body 对应字节，环境名、星号、CRLF 不变，并验证撤销/重做恢复源、光标和结构；不支持的 alltt 命令必须仍 Raw。

### 3. 先把 listings 建成有序样式与 token 流，再扩展可编辑 lstlisting

- **目标与覆盖**：**P044** `listings`（无选项）与 **E044** `lstlisting` 必须支持语言/dialect、标识符和注释 token、关键字样式、行列来源以及 caption/label，而不是只保留一段等宽文本。解析 `\lstset`、环境可选参数、语言默认值和命名 style 的作用域与覆盖顺序；保留原始 key/value 字节、重复键、TeX 分组和未知键。只有全部影响可见结果且能安全序列化的配置才进入结构化路径，其余 Raw。
- **权威行为**：[listings 官方手册](https://mirrors.ctan.org/macros/latex/contrib/listings/listings.pdf)规定语言定义、dialect、`\lstset`、`\lstdefinestyle`、环境局部选项、caption/label、行号及 token 样式；局部配置不是简单取最后一个正则匹配。listings 在 TeX 内排版，语言高亮不等于可忽略空格、转义或字体上下文。
- **当前差异**：`code-listing.mjs` 的 `optionFields` 虽能保护分组逗号，但只把拼写简单的单个 `language` 变成语义，重复/复杂 language 使整体 Raw；其他选项仅原样携带而没有渲染语义。`apps/web/src/editor/latex-codec.js:267-274` 能通过 `serializeListing` 写回已有 codeBlock，但 fallback 会生成普通 `lstlisting`；`packages.mjs:29` 只有按 `\begin{lstlisting}` 推断 listings 依赖的规则，尚无样式作用域模型。
- **窄代码范围**：在 `apps/web/latex/` 现有 package/environment 配置接口中增加 listings 有序 profile，在 `code-listing.mjs` 消费该 profile，并由 `blocks.mjs` 输出带完整源映射的 codeBlock 或 Raw；渲染复用 `LanguageCodeBlock` 和现有字体测量，不增加语言选择 UI。`latex-codec.js` 继续调用原位序列化，未编辑或无法理解的选项绝不能被重排、去重或丢弃。
- **聚焦验证**：每个受支持语言至少有关键字、字符串、行/块注释、转义字符和混合大小写样本；检查全局→命名 style→局部环境选项的优先级、重复键和 dialect。用 XeLaTeX PDF 的文本、字体、颜色、caption、label 和每行 bbox 校准，而非只检查 DOM class。语言或 body 的局部编辑必须产生最窄源码 diff，caption 中中文、英文、混排与数学仍可使用既有编辑和撤销/重做。

### 4. 逐项实现 listings 的空格、tab、断行、框线、行号和 TeX 转义，并以真实 XeLaTeX 处理 CJK 限制

- **目标与覆盖**：在 P044/E044 的同一 profile 中实现 `tabsize`、`showspaces`、`showtabs`、`keepspaces`、`columns`、`gobble`、`breaklines`、`breakatwhitespace`、`prebreak`/`postbreak`、`numbers`、`stepnumber`、`firstnumber`、`numberstyle`、`numbersep`、`xleftmargin`/`xrightmargin`、`frame`、`framerule`、`backgroundcolor`、`captionpos`、`escapechar`、`escapeinside`、`mathescape`、`texcl` 和 `literate`。未被完整支持的组合保持 Raw，不能默默退回“部分选项也能看”。
- **权威行为**：同一 [listings 官方手册](https://mirrors.ctan.org/macros/latex/contrib/listings/listings.pdf)规定 tab 默认停在 9、17、25…列，`breaklines` 与 `breakatwhitespace` 是不同机制，星号/可见空白和行号/框线各有独立布局；`escapeinside` 在分隔符间回到 LaTeX。手册还明确传统 extended-character 处理不覆盖中文等多字节编码，UTF-8 扩展字符通常需逃回 LaTeX；因此浏览器能读 UTF-8 并不证明 XeLaTeX 能同样排版，必须以本机实际 XeLaTeX 成功、警告、缺字或失败为准。
- **当前差异**：现有 `code-listing.mjs` 除 language 外没有这些键的语义；`pages.css` 的通用 `pre-wrap` 会同时混淆普通代码换行、Raw 占位和 listings 的可配置断行，也无法表达固定 tab stop、续行符号、左右行号或框线。`paragraph-layout.js` 只有粗粒度中断规则，普通 article 的 CJK 自动换行不能直接套入字面量 token 流。
- **窄代码范围**：只扩展第 3 步 listings profile、`apps/web/src/typesetting/paragraph-layout.js` 的受控字面量行盒接口、分页器可识别的号码/框线/续行对象及 `pages.css` 对应语义样式。TeX 转义中的普通文字和数学复用已有 inline 引擎；未知宏、任意可执行定义或不能安全维护的 `literate`/escape 组合整体 Raw，不在浏览器求值 TeX。
- **聚焦验证**：建立逐键及组合矩阵：空格与 tab 混合、不同 tabsize/columns、无断行/任意断行/仅空白断行、长短行号、跨页框线、caption 在上/下、数学转义和注释转义。每项含 ASCII、中文、English、`中文 mixed Latin` 与长 token；真实 PDF 比较断点、续行符号、列位置、行号、框线、颜色和 overfull 日志。直接 CJK 若失败，应保留相同源与失败诊断，不得用浏览器“成功”掩盖 native 失败；往返和 undo/redo 不得把 escape 内数学转成永久文本。

### 5. 按 fancyvrb 的真实环境类型和局部定义排版，保存/写文件功能不在本步开放

- **目标与覆盖**：**P115** `fancyvrb`（无选项）覆盖 **E075** `Verbatim`、**E650** `Verbatim*`、**E454** `BVerbatim`，以及在能够证明 fancyvrb 为实际提供者时的 **E163** `LVerbatim`。**E528** `MyVerbatim` 只按所属文档的 `\DefineVerbatimEnvironment` 展开：fancyvrb 手册示例的 gobble、左侧行号、numbersep、frame=lines 和 framerule，以及调用处的 `numbers=none`/framerule 覆盖必须按顺序生效；LaTeX `usrguide` 中同名但不同的 verbatim-capture 定义不得复用该 profile。**P415** `fancyvrb-ex`（无选项）只登记其示例环境提供者，具体捕获/排版副作用在第 12 步保持 Raw。
- **权威行为**：[fancyvrb/fancyvrb-ex 官方手册](https://mirrors.ctan.org/macros/latex/contrib/fancyvrb/doc/fancyvrb-doc.pdf)规定 Verbatim 是普通流式环境，BVerbatim 把内容放入 TeX box（宽度与 baseline 可选，部分 framing 参数不适用），LVerbatim 放入 restricted horizontal/LR mode；星号设置 showspaces。`obeytabs`、`tabsize`、`showtabs`、`gobble`、行号、frame、baselinestretch 与 `commandchars` 均按该手册；`\DefineVerbatimEnvironment` 的默认选项可被实例选项覆盖。
- **当前差异**：`source-structure.mjs` 不识别大小写形式 `Verbatim`、`Verbatim*`、`BVerbatim`、`LVerbatim`，`environment-definitions.mjs` 没有 fancyvrb 注册，也没有 `\DefineVerbatimEnvironment` 的归属模型。故这些环境只能走普通/Raw 路径；通用 Raw CSS 不能表示 BVerbatim 盒、LR 限制或 fancyvrb 的行号/框线，更不能区分同名 MyVerbatim 的两个定义。
- **窄代码范围**：在 `environment-definitions.mjs` 增加 fancyvrb/fancyvrb-ex 提供者及自定义 verbatim 定义读取，在 `source-structure.mjs` 注册由这些定义产生的捕获边界，在 `blocks.mjs` 和现有 code/盒模型中表达 Verbatim/BVerbatim/LVerbatim；序列化仍保存原 begin 参数和 body。`commandchars`、`codes`、`formatcom` 等只在完全由现有安全文字/数学能力覆盖时投影，未知宏或执行语义 Raw；不新增 fancyvrb 选项 UI。
- **聚焦验证**：E075/E650/E454/E163/E528 各自独立样本覆盖 showspaces/showtabs、obeytabs 开关、tabsize、gobble、行号、frame、boxwidth、baseline 和实例覆盖；MyVerbatim 两种真实定义分别断言，禁止跨文档串用。中文、英文和混排逐字行比较实际字形、宽度、基线、盒对齐、行号和框线；BVerbatim 长行、跨页限制与 LVerbatim 对齐同 PDF 对照。局部 body 编辑、导入导出再导入和 undo/redo 保留精确大小写、星号、选项和 CRLF。

### 6. minted 与 minted2 只做无损捕获和明确诊断，不伪造 Pygments 结果

- **目标与覆盖**：**P079** `minted`（无选项）及 **P939** `minted2`（无选项）必须识别各自真实版本/提供者、语言必需参数和可选键值，完整保留 `minted` 环境及相关自定义环境的源码。P939 在语料 tcolorbox 文档中明确用于 legacy minted v2.9 兼容，不得解释成新语言或任意“第二版高亮器”。由于它们依赖 verbatim 临时捕获、外部 Python/Pygments/latexminted 及相应 shell-escape 安全边界，浏览器结构化编辑路径保持 Raw；不得生成近似高亮后声称与 XeLaTeX 对齐。
- **权威行为**：[minted 官方手册](https://mirrors.ctan.org/macros/latex/contrib/minted/minted.pdf)说明代码被捕获后传给 Python/Pygments，再读回 LaTeX；当前版本与 v2 在可执行程序、缓存、编码和选项上存在差异。手册还列出 `breaklines`、`showspaces`、tab/obeytabs、`escapeinside` 等格式键以及 XeLaTeX 写 tab 时的特殊注意事项。[tcolorbox 官方手册](https://mirrors.ctan.org/macros/latex/contrib/tcolorbox/tcolorbox.pdf)及语料 `tcolorbox.doc.listings.tex:77-89` 是 minted2 兼容选择的直接依据。
- **当前差异**：`source-structure.mjs` 虽把 `minted` 列为字面量，但 `code-listing.mjs` 不接收它，`tests/parser-robustness.test.mjs:179-184` 明确验证 minted 为 Raw。这是必要的安全降级，不是已完成的 minted 排版；`pages.css` 的 Raw `pre-wrap` 既没有 Pygments token 颜色，也没有 minted 的断行、行号或缓存语义。Lineae 当前没有可信的静态规则可从语言名推出与 Pygments 版本一致的输出。
- **窄代码范围**：只补 `source-structure.mjs` 对参数行和严格结束边界的捕获、`environment-definitions.mjs` 的 minted/minted2 提供者记录，以及 `blocks.mjs`/Raw 诊断所需的版本信息；保留 `latex-codec.js` 的 Raw 原样输出。不增加 shell-escape 开关、运行按钮、Python 依赖或编辑 UI，不自动执行用户文档，不把 listings 高亮器替代成 minted。
- **聚焦验证**：P079 与 P939 分别用可信、人工编写的最小 XeLaTeX fixture 记录真实版本、日志和 PDF，仅作外部参照；浏览器测试不得 spawn 进程、写缓存或访问网络。样本含 UTF-8 中文、English、混排、tab、空格、`breaklines`、行号和 escape 分隔符，断言导入→导出→再导入源不变、Raw undo/redo 可用、结束标记不会提前截断。若原生编译因缺少 Pygments、shell-escape 或版本不匹配失败，保留失败事实；Raw 占位样式不得计作视觉验收通过。

### 7. 先实现 algorithm 浮动体、caption、计数器与算法目录，再接入具体伪代码语言

- **目标与覆盖**：**P037** `algorithm`（无选项）与 **E167** `algorithm` 的外层模型必须包括浮动位置参数、caption/短 caption、label、编号、跨页/跨栏行为和 `\listofalgorithms`。外层 algorithm 与内部伪代码环境分派解耦：body 可包含 E177、普通文字/数学或其他已支持结构；未知 body 保留 Raw。`\listofalgorithms` 复用既有目录/多轮引用管线，不能从当前 DOM 页码一次猜出。
- **权威行为**：[algorithms 官方手册](https://mirrors.ctan.org/macros/latex/contrib/algorithms/algorithms.pdf)定义 algorithm 浮动体、默认 ruled/plain/boxed 样式、caption、计数器按 part/chapter/section 等分层及 `.loa` 算法目录；浮动参数遵循 LaTeX float 机制，额外 `[H]` 只有实际 float 提供者存在时才可使用。最终 caption 位置、编号和页码以多轮 XeLaTeX 收敛后的 PDF/aux/loa 为准。
- **当前差异**：`blocks.mjs` 和 `latex-codec.js` 没有 algorithm 浮动节点或算法目录映射，`environment-definitions.mjs` 也没有 P037 提供者；现有 `codeBlock` 无法容纳 caption、浮动和伪代码行结构。项目已有 float、counter、reference/TOC 边界可复用，不能另写只在本块有效的静态编号器。
- **窄代码范围**：在 `environment-definitions.mjs` 注册 P037/E167，在 `blocks.mjs` 增加外层浮动容器分派，在 `latex-codec.js` 保存 begin 的可选位置参数、caption 源和 body；编号接入现有 `counter-profile.mjs`/references，`\listofalgorithms` 接入已有 list 模型和分页。仅在已有节点可容纳安全 body 时开放 caption/文字/数学编辑，不新增 algorithm 属性 UI。
- **聚焦验证**：覆盖空/有位置参数、caption 在允许位置、短 caption、label 前后、多个算法、章节分层、单双栏、不同 float 提供者和 LOA 多轮收敛。caption 使用中文、English、`算法 2：Mixed Latin 方法` 和数学，比较 PDF 的编号、标题字体、横线、浮动页、页码、LOA 条目与链接。编辑 caption 或内部数学只改目标 token，位置参数/label/body 不变；undo/redo 后计数器、目录和源码一起恢复。

### 8. 用 provider-aware 行树实现 algorithmicx/algpseudocode，并区分原始 algorithmic

- **目标与覆盖**：**P633** `algorithmicx`（无选项）提供核心行/块机制；**P048** `algpseudocode`（无选项）提供常用 pseudocode 关键字；**P120** `algpseudocode`：`noend` 只省略 end 关键字，不删除块结构。**E177** `algorithmic` 必须先判断由 algorithmicx 系还是 algorithms bundle 的原始 algorithmic 提供，二者命令拼写与关键字不能混猜。覆盖 `\State`、`\Procedure`/`\EndProcedure`、`\While`/`\EndWhile`、条件/循环、`\Comment`、可选行号步长、行 label 和引用，以及文档自定义 `\algnewcommand` 的可证明子集。
- **权威行为**：[algorithmicx 官方手册](https://mirrors.ctan.org/macros/latex/contrib/algorithmicx/algorithmicx.pdf)定义 algorithmic 环境、行号、块命令、注释、文本/数学内容和 algpseudocode 布局；`noend` 改变打印而非语法树。[algorithms 官方手册](https://mirrors.ctan.org/macros/latex/contrib/algorithms/algorithms.pdf)是原始 algorithmic 的对应参考。只有加载 algorithmicx 核心不能假定所有 algpseudocode 关键字已存在。
- **当前差异**：`blocks.mjs` 没有 E177 的行树导入，`environment-definitions.mjs` 未登记三种包，现有 codeBlock 把所有行当等宽字面文本，无法表达行号只作用于语句、嵌套缩进、注释、数学和 label/reference。`packages.mjs` 也没有相应提供者/冲突判断。
- **窄代码范围**：在 `environment-definitions.mjs` 注册 provider，在 `blocks.mjs` 以现有结构事务构建受控 algorithm-line/block 数据，在 `latex-codec.js` 按原命令和空白序列化；渲染与分页复用 algorithm 外层及现有 inline 数学/reference。不要为每条伪代码命令建立编辑器插件或 UI；未知自定义命令、无法确定参数边界的行或任意宏执行保留整个必要外层 Raw。
- **聚焦验证**：P048/P120/P633 各自编译，E177 两种提供者分别测试；使用语料 `texse-29429/question.tex` 的 Procedure/State/While/EndWhile/EndProcedure/Comment、数学和行 label 作为最小提取样本。检查 `[1]`、其他步长、嵌套、空行、长语句续行、注释与 noend；中文/英文/混排语句和注释比较行号、关键字字体、缩进、续行悬挂及引用。逐行文字/数学编辑后命令和块边界不变，完整往返与 undo/redo 保持行树、编号和引用一致。

### 9. 逐 ID 对齐 algorithm2e 的五种精确选项组合及其行/块/编号语义

- **目标与覆盖**：**P349** `algorithm2e`：`linesnumbered,ruled` 使用行号及 ruled 外层；**P350** `ruled,lined,linesnumbered` 还启用 lined 块竖线；**P351** `ruled,linesnumbered` 不含 lined/vlined；**P352** `ruled,noend,linesnumbered,algosection` 另省略 end 关键字并按 section 编号；**P353** `ruled,vlined` 使用带小横线收尾的 vlined 块线，且不能凭空添加 linesnumbered。每项保留给定选项顺序和大小写，支持实际出现的 `\KwIn/\KwOut`、条件、循环、函数、注释、分号、`\nllabel`、caption/label 与 LOA。
- **权威行为**：[algorithm2e 官方手册](https://mirrors.ctan.org/macros/latex/contrib/algorithm2e/doc/algorithm2e.pdf)规定 ruled 在外层顶部/底部画线并把 caption 放在算法开头；lined 在块 start/end 间画竖线，vlined 再加小横线；noend 不打印 end 关键字；linesnumbered 默认并不给所有注释和 KwInput/KwInOut 行编号；algosection 按 section 编号。局部 `\SetAlgo...`、`\DontPrintSemicolon` 等还须按作用域覆盖包默认。
- **当前差异**：Lineae 没有 algorithm2e provider、行树、块线或选项模型；第 7 步的 algorithms 外层只能共享通用浮动/caption/list 接口，不能把 algorithm2e 的 ruled/lined/vlined 简化成 algorithms 的同名 CSS。P352 的计数器和 P353 的无行号也证明不能共用一个布尔预设。
- **窄代码范围**：复用第 7/8 步的外层、行树和引用接口，在 `packages.mjs` 保留 algorithm2e 精确选项，在 `blocks.mjs`/`latex-codec.js` 增加 algorithm2e 命令和局部样式状态，在分页/绘制层增加块竖线、小横线、行号与 ruled caption 对象。处理与 algorithm/algorithmicx 同载时的真实定义冲突和加载顺序；未识别的自定义 `\SetKw...` 或宏保持 Raw，不新增算法样式 UI。
- **聚焦验证**：五个 P 项必须有独立最小 fixture 和 PDF，不得只测一个“代表组合”；另做嵌套 if/for/while、空块、长注释、输入输出、跨页、章节重置和局部 SetAlgo 覆盖。逐项比较横线位置、caption、行号例外、end 是否存在、lined/vlined 差别、section 编号、缩进和分号；中文、英文、混排关键字参数和注释含数学。对每个 ID 做源码 no-op、局部文字/数学编辑、再导入和 undo/redo，包选项顺序、行 label 与未编辑命令字节不变。

### 10. 只为已证明安全的直接包装环境开放结构化路径

- **目标与覆盖**：**E036** `lcode` 的真实定义在 memoir `doc-src/memsty.sty:504-512`，是带紧凑垂直间距、`\small`、baseline 和首行缩进调整的 verbatim 包装，不是 listings；**E423** `computercode` 在 `bookjhconcrete.sty:635-642` 包装 verbatim、`\small` 和结束后的 `\pagebreak[2]`。**E045** `lstcode` 与 **E348** `lstoutput` 在 KOMA-Script `scrguide.cls:2217-2222` 由 `\lstnewenvironment` 定义，分别使用 KOMA/output style、`\ttfamily\codesize` 并接收实例 listings 选项。四者必须按各自 owner 和参数实现，不设全局同名别名。
- **权威行为**：直接定义以上述只读语料文件为证据；逐字部分依 [verbatim 官方手册](https://mirrors.ctan.org/macros/latex/required/tools/verbatim.pdf)，listings 部分依 [listings 官方手册](https://mirrors.ctan.org/macros/latex/contrib/listings/listings.pdf)，文档类上下文分别参照 [memoir 官方手册](https://mirrors.ctan.org/macros/latex/contrib/memoir/memman.pdf)和 [KOMA-Script 官方手册](https://mirrors.ctan.org/macros/latex/contrib/koma-script/doc/scrguide-en.pdf)。包装环境的 begin/end 额外间距、字体和分页惩罚都是可见语义，不得剥成裸 body。
- **当前差异**：`environment-definitions.mjs` 虽能递归读取本地 class/style 并记录定义，但没有把 lcode/computercode 分类为 literal wrapper，也没有读取 `\lstnewenvironment` 生成 E045/E348 的 style 继承；`source-structure.mjs` 因静态集合而无法捕获它们。若仅按名称把它们加入集合，会遗漏 `\codesize`、KOMA/output style 和 computercode 的分页行为。
- **窄代码范围**：扩展 `environment-definitions.mjs` 的精确 owner 定义解析和派生环境 profile，扩展 `source-structure.mjs` 的定义驱动 literal 标记；E036/E423 复用第 2 步 verbatim，E045/E348 复用第 3/4 步 listings，并在 `blocks.mjs` 保留包装参数。任何定义未解析、owner 不匹配、样式未定义或附加宏不安全时保持 Raw；不为这些语料专用名称增加通用 UI。
- **聚焦验证**：从原定义制作不改语料的最小测试 fixture，四项逐一比较真实 PDF 的字体大小、baseline、首行缩进、前后间距、分页、listings style 和实例覆盖。body 含 `$`、`%`、反斜杠、tab、中文、English 与混排，确认 lcode/computercode 不执行这些内容，而 lstcode/lstoutput 只按 listings escape 规则解释。编辑 body/安全选项后 begin/end、owner 和样式定义不变，往返与 undo/redo 通过；仅名字相同的其他文档仍 Raw。

### 11. 把“名字像代码”但实际为数学、minipage 或普通文本的环境送回正确结构

- **目标与覆盖**：**E256** `strings` 在 `linalgjh.sty:248` 是 `\arraycolsep=.222em` 加 `\begin{array}[t]`，必须走数学数组；**E265** `source` 在 `thmtools-manual.tex:81-85` 是 `0.61\linewidth` 的顶层 minipage，与另一个 result minipage 配合，本身不逐字化；**E530** `noverb` 在 `comment.tex:12-18` 是 flushleft、parskip 局部调整的普通格式化文本；**E793** `SourceCodeFrame` 的示例定义包装 `addmargin*`、minipage 和水平线，本身也不使内容 verbatim。不得把这四项塞进 codeBlock。
- **权威行为**：真实定义是首要证据，普通环境/盒/数组规则依 [LaTeX2e 源码](https://mirrors.ctan.org/macros/latex/base/source2e.pdf)；E256 的数组数学依既有数学引擎及对应文档定义，E265/E530/E793 的盒子、flushleft 和间距按各自包装命令求值。KOMA 示例中的 SourceCodeFrame 定义可参照 [KOMA-Script 官方手册](https://mirrors.ctan.org/macros/latex/contrib/koma-script/doc/scrguide-en.pdf)，但出现在 `lstcode` 展示源码中的 begin/definition 只是字面示例，不是活动结构。
- **当前差异**：`blocks.mjs` 对未知环境的 Raw 降级能避免直接猜错，却尚未把这些真实定义导向现有 array/minipage/flushleft 结构；若只为本块扩充静态 `literalEnvironments`，strings/source/noverb/SourceCodeFrame 都会被错误吞成代码。`environment-definitions.mjs` 的 owner 信息必须成为分派条件，而非只用于显示诊断。
- **窄代码范围**：只在 `environment-definitions.mjs` 记录定义类型，并由 `blocks.mjs` 复用已有数学、minipage/盒子和普通段落导入；`latex-codec.js` 保存原 begin/end 与包装参数。E793 先检查定义是否处于活动前言/class/style 层；展示代码中的环境仍属于外层 literal body。无法安全维护盒子或局部命令时 Raw，不新增数学或盒子 UI。
- **聚焦验证**：E256 用矩阵行、`&`、`\\`、上下标及中英文字符串比较 array 列和 baseline；E265 用代码与 result 并排样本比较 0.61 linewidth 和内部结构；E530 用多段中文、English、混排检查 ragged-right 与 parskip；E793 检查 minipage/addmargin/横线及示例上下文。逐项做局部文字/公式编辑、undo/redo、导入导出再导入，断言没有改变环境类别，也没有把示例中的伪定义提升为活动定义。

### 12. 捕获写文件、外部化、外部高亮和可执行内容全部保持 Raw，并验证没有副作用

- **目标与覆盖**：**E364** `VerbatimOut` 写外部文件；**E536** `SaveVerbatim` 保存供 `\UseVerbatim` 等以后使用；**E134** `sourcecode` 在 xsim/cnltx 类中经 `\XSIMfilewritestart*` 写 `\jobname.tmp` 再由 listings/tcolorbox 读入；**E381** `fulldocumentlisting` 是 tcolorbox 的 compilable listing，运行 pdflatex 并冻结/插入 PDF；**E682** `code` 用 XSIM 临时文件再 `\lstinputlisting`；**E711** `exmyownlisting` 以给定文件名外部化示例；**E725** `insDLJS` 涉及可执行 PDF JavaScript；**E733** `lstquestion` 由 exsheets-listings 写 jobname 相关 `.lst`、维护内部计数器并嵌入 question/solution；**E748** `myjava` 是 tcolorbox+minted/Pygments 环境；**E754** `myverbatim` 用 `\tcbverbatimwrite` 写 `\jobname_myverb.tex` 后供 `\input`。**P415** `fancyvrb-ex` 的 Example/CenterExample/SideBySideExample 同时涉及捕获和排版输出。以上全部保持完整 Raw。
- **权威行为**：[fancyvrb 手册](https://mirrors.ctan.org/macros/latex/contrib/fancyvrb/doc/fancyvrb-doc.pdf)明确 VerbatimOut 写文件、SaveVerbatim 延迟恢复，fancyvrb-ex 生成代码与输出示例；[tcolorbox 手册](https://mirrors.ctan.org/macros/latex/contrib/tcolorbox/tcolorbox.pdf)、[xsim 手册](https://mirrors.ctan.org/macros/latex/contrib/xsim/xsim-manual.pdf)和 [exsheets 手册](https://mirrors.ctan.org/macros/latex/contrib/exsheets/exsheets_en.pdf)说明相应 externalization、临时文件和示例机制。语料定义还给出具体文件名、参数与计数器，不能因最终某处显示代码就把捕获环境当普通可见块。
- **当前差异**：Raw 是当前正确安全等级，但 `source-structure.mjs` 尚不能保证这些自定义名字的 body 不被普通 TeX lexer 拆分，`environment-definitions.mjs` 也未记录其副作用类型。仅看到 `\lstinputlisting` 的最终显示而导入成 codeBlock 会丢失写文件、question 包装或后续引用；对 insDLJS 做任何“预览执行”更不可接受。通用 Raw CSS 只是源占位，不是这些环境的 XeLaTeX 视觉复现。
- **窄代码范围**：只在 `environment-definitions.mjs` 增加精确 owner/副作用分类，在 `source-structure.mjs` 增加定义驱动的 opaque capture，在 `blocks.mjs` 明确 Raw 分派；继续使用 `main.js` 已有 Raw source atom 和 `latex-codec.js` 原样输出。不得增加运行、编译、外部化、JS、shell-escape 或 Pygments 调用，不得自动创建输出文件，不新增编辑 UI。
- **聚焦验证**：每个 ID 用原语料最小片段检查完整 begin 参数、body 和 end 的无损往返，包括文件名、花括号、星号、UTF-8、CRLF、tab 和类似 `\end` 的普通文本。浏览器测试用进程/文件系统监视证明没有 spawn、写入、网络或 JS 执行；Raw 的现有源编辑与 undo/redo 不改变未目标字节。可信 fixture 的外部 XeLaTeX 结果可用于记录参照或失败日志，但不执行不受信任语料，也不把 Raw 占位计为视觉一致。

### 13. 对未解析提供者和同名冲突保持可审计 Raw，不以猜测补齐矩阵

- **目标与覆盖**：**P980** `programsp`（无选项）在 `texse-34934/question.tex` 与 `\normalbaroutside` 同现，但已检查的语料定义和可用的权威资料不足以确定其语义；**E163** `LVerbatim` 在 seminar 文档中处于旧 `\documentstyle[12pt]{tvz-user}`、tvz-hax/tvz-user/fancybox 依赖链，不能仅因 fancyvrb 在别处定义同名环境就认定该文档由 fancyvrb 提供；**E658** `Xverbatim` 在 pst-plot 文档中由 pst-doc 链使用，但扫描范围内未找到定义；**E773** `programlisting` 在 FCLA `RREF.tex:475-489` 出现，附近注释称 XML cutover 时不支持，FCLA latex/styles 中未找到定义。这些具体出现保持 Raw，只有后续找到精确 owner 并能实编译验证时才可按其真实定义另行实现。
- **权威行为**：通用环境归属依 [LaTeX2e 源码](https://mirrors.ctan.org/macros/latex/base/source2e.pdf)；seminar、pst-plot 和 fancyvrb 的背景资料分别见 [seminar CTAN](https://ctan.org/pkg/seminar)、[pst-plot CTAN](https://ctan.org/pkg/pst-plot)与 [fancyvrb 手册](https://mirrors.ctan.org/macros/latex/contrib/fancyvrb/doc/fancyvrb-doc.pdf)，但这些链接不能证明本语料的未解析 owner。P980 不得根据“program”字样或 bar 命令发明语义，E773 也不得根据 body 像伪代码就套用 algorithmicx。
- **当前差异**：`environment-definitions.mjs` 对未知 owner 保持 Raw 的原则正确，但本块需要防止后续注册表把 `LVerbatim` 等名字全局绑定到 fancyvrb，覆盖文档真实类链；`source-structure.mjs` 对未知名称还未必能给出完整 opaque 边界。E528 的多个 MyVerbatim 定义和本步 E163 都说明全局名称表不足以决定语义。
- **窄代码范围**：只完善 `environment-definitions.mjs` 的未解析诊断和 owner 优先级、`source-structure.mjs` 的安全整块保留，以及 `blocks.mjs` 的 Raw 路径；不增加任何 P980/E658/E773 的猜测渲染，不修改语料来“补齐”定义，不新增 UI。若 owner 以后由项目文件真实提供，也必须先通过第 1 步安全分级和对应标准包步骤，不能自动获得编辑能力。
- **聚焦验证**：四项分别断言当前语料仍为 Raw、no-op 导出字节稳定、未知 owner 有准确诊断，且不会被其他文档的同名定义改变。对 seminar/pst-doc/FCLA 的依赖读取失败要保留明确原因，不伪造编译成功；中文、English、混排及数学样式字符只按字面源保存。若未来解析成功，新增 fixture 必须证明定义文件、加载顺序、XeLaTeX PDF 和最窄往返 diff，否则本步验收仍是安全 Raw。

### 14. 把字面量行盒和算法对象接入统一分页，消除通用 pre-wrap 近似

- **目标与覆盖**：将前述标准环境的字体、空格/tab、行号、框线、caption、块线、数学 escape 和浮动状态接入同一 TeX 行盒/分页模型；普通 article 的文字和公式编辑能力继续适用于安全的 caption、伪代码语句、alltt 和自定义容器。Raw 占位必须与已支持排版在语义样式上明确区分。快速连续编辑时保留最后有效展示，结果按文档版本发布，过期测量不得覆盖新状态，也不能为等待 TeX 而阻塞输入。
- **权威行为**：各包手册定义其局部语义，[LaTeX2e 源码](https://mirrors.ctan.org/macros/latex/base/source2e.pdf)和受控 XeLaTeX PDF 定义最终行盒、基线、分页与浮动结果；浏览器 CSS 只是实现手段。Compiled TeX 是最终视觉参照，原生失败不能由 fallback 成功掩盖，Raw 安全降级不能冒充已经视觉对齐。
- **当前差异**：`apps/web/pages.css:635` 对所有 Raw pre 使用固定 `12px/1.5 monospace`、padding 和 `pre-wrap`，只是占位；`apps/web/src/typesetting/paragraph-layout.js:777-784` 只给现有 code 和 Raw verbatim 特殊中断，其他字面量/算法对象没有相应行盒。`apps/web/src/main.js` 的 codeBlock/Raw HTML 能保存源，但保存源不等于渲染语义完整。
- **窄代码范围**：只连接前述 profile 与 `paragraph-layout.js`、`apps/web/src/editor/typeset-pagination.js`、现有 float/reference/page 对象和 `pages.css` 语义 class；不得用 blanket rerender、固定延时、动画或透明度掩盖状态错误，不重写其他块页面几何。无新 UI、无 LuaLaTeX 改动，Raw 源 atom 和已有 ProseMirror 历史仍是唯一编辑/撤销所有者。
- **聚焦验证**：用 `pdffonts`、`pdftotext -bbox-layout`、PyMuPDF 页对象和真实 XeLaTeX 日志比较字形、逐行基线、x/y、颜色、规则、号码、caption、浮动页和分页；覆盖中文、English、`中文 mixed Latin`、长 token、超长行、跨页算法及双栏。观察快速编辑、延迟/失败渲染和乱序完成的可见状态序列，验证不闪空、不发布旧结果且可继续输入。每个结构化环境做光标、选择、IME（适用时）、undo/redo；Raw 则验证源稳定且没有虚假成功状态。

### 15. 用完整 ID 矩阵、源码不变量和真实 PDF 做最终验收

- **目标与覆盖**：按本文件顺序完成全部 17 个 P 项和 31 个 E 项后，逐 ID 检查 provider、参数/选项、支持等级、聚焦 fixture、PDF 证据、往返和 undo/redo，不允许以同包另一样本替代精确 ID。结构化支持项追求逐字坐标、字体和页对象对齐；按安全要求保留 Raw 的项以源保真、零副作用和明确未实现对齐状态验收。保留 article 既有文字、公式输入及已支持 lstlisting/verbatim 编辑，不因新 provider 破坏其他 documentclass。
- **权威行为**：最终真值为相同 TeX Live 版本、相同引擎和可信 fixture 的多轮 XeLaTeX 输出；各步 CTAN/上游手册为语义依据，真实语料定义决定自定义环境。算法 aux/loa、label/reference 和分页须运行到稳定；native error/warning、缺字和外部工具缺失均如实记录。
- **当前差异**：`tests/code-listing-browser.cjs` 只覆盖现有 lstlisting/verbatim 的编辑、语言变化、原生编辑、往返和 undo/redo；`tests/parser-robustness.test.mjs:109-184` 只覆盖少量选项、CRLF、紧凑 verbatim 及若干 Raw 降级，尚无 17×31 的 provider/视觉矩阵。现有 Raw CSS 和窄测试不能证明本块完成。
- **窄代码范围**：只新增/扩展上述模块对应的聚焦单元、浏览器和 XeLaTeX 对照测试，运行现有 parser/code-listing、相关浮动/引用/分页回归及 `npm run build`；若适用确认服务使用更新后的 `apps/web/editor.mjs`。测试 fixture 放在项目既定测试位置，只读访问 `D:/jeffg/下载/lineae-corpus-535-20261119`，绝不修改语料；不为验收新增产品 UI。
- **聚焦验证**：先运行未编辑全语料导入→导出→再导入，检查源保留和未知项不升级；再对每一可编辑类别只改一个文字、公式或 body 字符，断言最窄 diff、历史撤销/重做和重编译稳定。真实 PDF 对全部支持项做中英混排和缺字检查，对 Raw 项断言没有进程/写文件/网络/JS 副作用。汇总每项成功、失败、Raw 原因及未测环境；任一跳项、只靠截图、忽略 native 失败或改变无关源码都不得签收本块。

## Agent 执行要求

- 严格按第 1→15 步及每一步内子任务顺序执行；一个子任务的实现、聚焦测试、真实 XeLaTeX 对照、往返和 undo/redo 全部跑通且无 bug 后，才能开始下一个。
- 单任务不得修改范围外代码，不做额外功能、额外编辑 UI、额外重构或 LuaLaTeX 修改；不修改语料文档，不执行不受信任代码，不以任何理由静默启用 shell-escape、外部工具或 JavaScript。
- 完整执行 17 个 P 项、31 个 E 项、精确选项组合、中英文及混排、真实 PDF、多轮辅助文件、Raw 零副作用、局部编辑和导入导出再导入流程，不得缩水、跳项、用名称猜测或用视觉近似代替。
- 每完成一块后重新阅读 `docs/xelatex-documentclass-audit/workflow.md`，再开始下一块。
