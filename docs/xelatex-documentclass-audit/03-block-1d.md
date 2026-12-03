# 块 1D：局部编辑、参数保留与不透明源码逐步修复方案

## 逐步修复方案

1. **先统一不透明区域边界，保证复杂宏内容不影响相邻正文的安全编辑。**
   - **分类口径**：本块只使用三种支持级别。**常见最小编辑/布局**指当前源文件中的普通段落、文字标记、行内/展示公式沿用 article 已有编辑能力，并且只映射静态可证明的当前段落行盒参数；**仅参数**指只读取定位或局部排版直接需要的类/包名、字面选项和前导区上下文；**opaque** 指整个调用、定义或环境保持 Raw/Source，不在 JS 中解释其语义。分类限制的是富投影，不限制真实 XeLaTeX 在既有受信临时快照中执行；opaque 两侧的已支持正文保持可编辑，全部 opaque 项执行阶段一共用验收。全块共计 9 个常见最小编辑/布局、2 个仅参数、107 个 opaque，合计 118 个原 ID。
   - **目标与 ID 分类**：先保护注释、写文件和标签/编辑文件宏，再处理其他功能。下列每项均为 **opaque/Source**，不是待实现的 JS 语义：

     | ID | 原始项 | 选项 | 分类与局部行为 |
     |---|---|---|---|
     | P028 | `comment` | — | opaque/Source；包声明及注释体原样保留 |
     | P226 | `filecontents` | — | opaque/Source；不在 JS 中写文件 |
     | P068 | `catchfilebetweentags` | — | opaque/Source；不模拟标签抽取 |
     | P788 | `filebetweentags` | — | opaque/Source；不猜测本地 expl3 定义 |
     | P774 | `editfile` | — | opaque/Source；不模拟读入、替换或输出 |
     | E137 | `comment` | — | opaque/Source；仅确定安全词法范围，内部不可富编辑 |
     | E287 | `preamble` | — | opaque/Source；不把名字解释为前导区 |
     | E347 | `latexonly` | — | opaque/Source；不求值包含条件 |
     | E384 | `htmlonly` | — | opaque/Source；不在 JS 中丢弃正文 |
     | E444 | `thisone` | — | opaque/Source；不按名字推断 includecomment |
     | E458 | `countedcomment` | — | opaque/Source；不执行 before/after 或计数 |
     | E529 | `notthisone` | — | opaque/Source；不按名字推断 excludecomment |
     | E572 | `conditional` | — | opaque/Source；不求值条件 |
     | E618 | `redcomment` | — | opaque/Source；不复制字体、分组或钩子 |
     | E662 | `allversions*` | — | opaque/Source；不模拟全局赋值和保留列表 |

   - **标准边界**：标准 `comment` 的排除环境有整行起止约束，`includecomment`、`excludecomment`、`specialcomment` 和 `processcomment` 的真实行为由声明决定，见 [`comment` 手册](https://mirrors.ctan.org/macros/latex/contrib/comment/comment.pdf)；本块只利用可证明的字面边界保护源码，复杂或自定义 comment 环境一律 opaque。`filecontents`/`filecontents*` 的真实写入、生成头和 `overwrite` 行为交 XeLaTeX，见 [`filecontents` 手册](https://mirrors.ctan.org/macros/latex/contrib/filecontents/filecontents.pdf) 与 [`source2e`](https://mirrors.ctan.org/macros/latex/base/source2e.pdf)。P788、P774 以语料中的本地 `.sty` 为准，不编造 CTAN 别名或外部手册。
   - **真实源码差异**：`apps/web/latex/source-structure.mjs:2,44-104` 只把 verbatim/listing/minted 当字面环境；`apps/web/src/project/dependencies.mjs:14-15,46-52,115` 另外硬编码 comment/filecontents，但用首个 `indexOf` 结束；`apps/web/src/editor/project-zip.mjs:17-33` 又只屏蔽前三种代码环境。同一环境因此在富文本、资源定位和 ZIP 依赖中可能得到不同范围。`apps/web/latex/blocks.mjs:316-327,467-487,578-598` 已有未知块 Raw 和无效结构回退，`apps/web/src/editor/latex-codec.js:201` 已按 `attrs.source` 原样序列化，无需另建宏 AST。
   - **窄修改范围**：只在 `apps/web/latex/source-structure.mjs` 暴露不解释语义的 opaque 范围/屏蔽辅助，并让 `apps/web/src/project/dependencies.mjs`、`apps/web/src/editor/project-zip.mjs` 复用；`apps/web/latex/blocks.mjs` 仅接入必要的环境 Raw 边界。测试只扩 `tests/raw-source.test.mjs`、`tests/comment-editing.test.mjs`、`tests/project-dependencies.test.mjs`、`tests/latex.test.mjs`。不执行 comment 钩子，不分析本地宏定义，不跟进标签命令建立资源边。
   - **顺序验证**：先测范围扫描，再测 Raw 导入导出，最后测相邻段落局部 patch。逐项覆盖表内 15 个 ID，并回归未分配独立 ID 的 `filecontents*`；包含 LF、CRLF、混合 EOL、BOM、百分号、伪花括号、伪 `\begin{document}`、伪 input、未闭合环境及中文、English、`中文 English` 和公式。无法安全定界时仅最小可疑块退 Source 并给出 `opaque-unbounded` 诊断，不能猜结束位置；可定界的相邻普通段落仍可编辑。未修改内容导入—导出—再导入逐字节相同，Raw 内部不安全编辑拒绝，编译前后作者 `.tex/.sty` 和资源字节不变。

2. **只为当前文件提取 subfiles/standalone 的最小类与前导区上下文，不建立完整项目组合引擎。**
   - **目标与 ID 分类**：9 个 D 项均为 **常见最小编辑/布局**，即当前文件正文继续已有段落和公式编辑；其中类选项只做下表所列参数提取。P167、P332 为 **仅参数**，只保留包声明，不扩展包含语义。

     | ID | 文档类/宏包 | 原始选项 | 分类 | 提取上限 |
     |---|---|---|---|---|
     | D001 | `subfiles` | `../../../include/open-logic-section` | 常见最小编辑/布局 | 字面主文件路径及当前段落所需静态前导参数 |
     | D003 | `subfiles` | `../../../include/open-logic-chapter` | 常见最小编辑/布局 | 同上 |
     | D021 | `subfiles` | `../../include/open-logic-part` | 常见最小编辑/布局 | 同上 |
     | D286 | `subfiles` | `../../include/open-logic-section` | 常见最小编辑/布局 | 同上 |
     | D287 | `subfiles` | `../include/open-logic-part` | 常见最小编辑/布局 | 同上 |
     | D004 | `standalone` | `varwidth=true, border=2pt` | 常见最小编辑/布局 | 精确保留选项；不模拟裁剪或自然宽度 |
     | D026 | `standalone` | — | 常见最小编辑/布局 | 仅当前类/前导区上下文 |
     | D284 | `standalone` | `border=5mm` | 常见最小编辑/布局 | 精确保留 `5mm`；不模拟页框 |
     | D285 | `standalone` | `tikz` | 常见最小编辑/布局 | 精确保留 `tikz`；不复制 TikZ/multi 行为 |
     | P167 | `subfiles` | — | 仅参数 | 包名、原始声明和 source range |
     | P332 | `standalone` | — | 仅参数 | 包名、原始声明和 source range |

   - **标准边界**：subfiles 的主文件选项和 standalone 的选项语义分别见 [`subfiles` 手册](https://mirrors.ctan.org/macros/latex/contrib/subfiles/subfiles.pdf) 与 [`standalone` 手册](https://mirrors.ctan.org/macros/latex/contrib/standalone/standalone.pdf)，供原生 XeLaTeX 使用。这里不实现 `\subfile`、`\subfileinclude`、主从正文拼接、独立/主文档双模式、清页、crop、varwidth 或 TikZ 多页语义，也不把 standalone 包变成 input/include 组合规则。
   - **真实源码差异**：`apps/web/src/project/page-context.mjs:3-8` 对任何非项目主文件都直接采用 `project.mainFileId` 的前导区，既没有读取 subfiles 自己的主文件选项，也会把 standalone 当前文件错误套到全局主文件。`apps/web/latex/typeset-layout.mjs:179-250` 虽能提取类名和选项，却只按现有字号/字体/baseline 规则给未知类默认 profile，没有 subfiles 主前导区来源，也不应假装理解 standalone 页面选项。`apps/web/src/project/input-support.mjs:13-35` 会对任意完整被子文档自动注入 docmute，未识别已经由 subfiles/standalone 处理的声明。另一方面，`apps/web/src/project/reference-paths.mjs:6-24` 已有项目内字面相对路径解析，`apps/web/src/typesetting/rtex/project-snapshot.mjs:147-151` 对完整当前文档保持原源码，均须复用而非重写。
   - **窄修改范围**：只改 `apps/web/src/project/page-context.mjs`、`apps/web/src/project/reference-paths.mjs`、`apps/web/latex/typeset-layout.mjs` 和 `apps/web/src/project/input-support.mjs` 中上述分支；测试落在 `tests/project-composition.test.mjs`、`tests/project-input-support.test.mjs`、`tests/latex.test.mjs`、`tests/native-tex-project.test.mjs`。不改 `include-operations.mjs`，不增加 subfile/import 边，不改项目面板。
   - **最小修复**：仅当 subfiles 选项是项目内字面相对路径时，从当前文件目录取已属于项目的唯一主文件草稿，抽取其 `parseDocument(...).start` 与当前文件已有的静态局部声明，形成只读排版上下文；不递归展开主文件的 input/include/import，不读取宏生成路径，不把上下文写回任何文件。standalone 使用当前文件自己的前导区，`border`、`varwidth`、`tikz` 只作为保留参数。已有 subfiles/standalone 处理链不再被自动 docmute 改写；其余既有 input/include 行为不在本块扩大。缺失、多个候选、非字面、绝对或越界路径返回 `unresolved-context`/`unsafe-path`，不得静默改用无关的项目主文件。
   - **顺序验证**：先逐 ID 断言类名、选项原文和主文件路径，再验证当前文件的中英文、混排正文及数学邻接编辑只 patch 当前文件；随后验证撤销/重做、外部漂移拒绝、前导注释与 CRLF/BOM 不变。完整当前文件的 XeLaTeX smoke 继续使用原生类和包，日志只用于证明真实执行及诊断，不要求浏览器 PDF 文本、分页或页框对齐；每个未修改 fixture 均做逐字节往返。

3. **工具宏和条件宏全部默认 opaque，只收敛已有静态行盒参数映射。**
   - **目标与 ID 分类**：下列 21 项逐一分类为 **opaque/Source**。包可以在真实 XeLaTeX 中加载，但 patching、算术、字符串、条件、随机数、钩子和 key=value 副作用都不进入 JS。

     | ID | 宏包 | 原始选项 | 分类 |
     |---|---|---|---|
     | P042 | `etoolbox` | — | opaque/Source |
     | P056 | `needspace` | — | opaque/Source |
     | P061 | `calc` | — | opaque/Source |
     | P075 | `fp` | `nomessages` | opaque/Source |
     | P088 | `xspace` | — | opaque/Source |
     | P147 | `etex` | — | opaque/Source |
     | P211 | `afterpage` | — | opaque/Source |
     | P269 | `xpatch` | — | opaque/Source |
     | P295 | `fp` | — | opaque/Source |
     | P339 | `xstring` | — | opaque/Source |
     | P361 | `atveryend` | — | opaque/Source |
     | P906 | `intcalc` | — | opaque/Source |
     | P909 | `lcg` | `first=-1,last=1` | opaque/Source |
     | P1071 | `xkeyval` | — | opaque/Source |
     | P069 | `ifthen` | — | opaque/Source |
     | P306 | `ifluatex` | — | opaque/Source |
     | P307 | `ifpdf` | — | opaque/Source |
     | P308 | `iftex` | — | opaque/Source |
     | P309 | `ifxetex` | — | opaque/Source |
     | P607 | `xifthen` | — | opaque/Source |
     | P900 | `ifdraft` | — | opaque/Source |

   - **标准边界**：真实行为分别以 [`etoolbox`](https://mirrors.ctan.org/macros/latex/contrib/etoolbox/etoolbox.pdf)、[`calc`](https://mirrors.ctan.org/macros/latex/required/tools/calc.pdf)、[`xstring`](https://mirrors.ctan.org/macros/generic/xstring/xstring-en.pdf)、[`iftex`](https://mirrors.ctan.org/macros/generic/iftex/iftex.pdf)、[`ifthen`](https://mirrors.ctan.org/macros/latex/base/ifthen.pdf) 等实际安装版本为准。XeLaTeX 产生 PDF 不代表 `\ifpdf` 为真；本块不做引擎条件剪枝，不求值 draft/final，不执行 `\ifthenelse`，也不把 calc 中缀表达式变成 JS 算术。
   - **真实源码差异**：`apps/web/latex/blocks.mjs:467-487` 已支持 `\indent`/`\noindent` 并将未知命令 Raw 化，适合作为工具调用边界。`apps/web/latex/typeset-layout.mjs:144-165,179-250` 已读取静态 linespread、baselineskip、fontsize、font 和 indent；`apps/web/src/typesetting/paragraph-parameters.mjs:191-198` 已读取数字 penalty、tolerance 和 glue，但当前正则会扫描整段文本，尚未证明赋值不在条件、宏定义或无关作用域内。`apps/web/src/project/dependencies.mjs:9-13,28-56,97-103` 虽有既有 `\iffalse` 防误建边保护，却不是完整条件栈，不能据此宣布支持条件求值。
   - **窄修改范围**：只收紧 `apps/web/latex/typeset-layout.mjs`、`apps/web/src/typesetting/paragraph-parameters.mjs` 的现有 XeLaTeX 静态参数读取，并在 `apps/web/latex/blocks.mjs` 复用现有 paragraph attrs/Raw 回退；测试放入 `tests/raw-source.test.mjs`、`tests/latex.test.mjs`、`tests/native-paragraph-geometry.test.mjs`、`tests/project-dependencies.test.mjs`。不改通用包解析器，不改 `engine-profile.mjs` 的 Lua 分支，不新增表达式求值器。
   - **最小 DSL 上限**：只接受当前文件前导区或当前段落明确作用域内的直接字面量赋值，并映射到已有 `fontSize`、`lineHeight`、`paragraphIndent`、行宽、skip、indent 和整数 penalty 字段。可证明的形式限于无宏、无参数替换、无条件的 `\setlength`/直接 dimension 或整数赋值，以及已有 `\fontsize{数字}{数字}\selectfont`、`\linespread{数字}`；`em/ex` 只能使用已经确定的当前字体上下文。凡经过 etoolbox/calc/xstring/if*、本地宏包、循环、钩子或未知宏得到的值均不映射，保留 Raw 并给 `opaque-layout` 诊断。换行、宽度或分页由 XeLaTeX 决定，并按[阶段一共用 opaque 验收](03-block-1a.md#7-把特殊选项和复杂环境固定在-opaquesource-边界杜绝静默映射)核对受影响内容；只产生日志或副作用的零空间结构也要验收不额外占位。
   - **顺序验证**：先证明每个工具/条件 ID 的声明、选项和调用原样往返，再证明其中伪赋值不会污染当前段落 DSL；之后分别验证合法静态 linewidth/skip/indent/font/baselineskip/penalty 的最小映射，以及 opaque 两侧英文、中文、混排和公式仍能局部编辑。`fp` 的负号/等号/空格、`lcg` 的范围选项和全部条件两端均不得改写。适用的 XeLaTeX smoke 只核对真实日志、成功或真实错误及生成物隔离，不伪造 JS 分支输出。

4. **本地/自定义宏包只定位当前快照所需资源，包体及其定义全部 opaque。**
   - **目标与 ID 分类**：下列 63 项全部为 **opaque/Source**。除表中显式选项外均无选项；路径大小写、`../` 层数和选项空格必须保留。

     | ID | 本地包路径或裸名 | 选项 | 分类 |
     |---|---|---|---|
     | P053 | `../../../../sty/conc` | — | opaque/Source |
     | P054 | `../../../../sty/linalgjh` | — | opaque/Source |
     | P055 | `../linalgjh` | — | opaque/Source |
     | P072 | `linalgjh` | — | opaque/Source |
     | P076 | `directories` | — | opaque/Source |
     | P082 | `../../../../computingfonts` | — | opaque/Source |
     | P083 | `../../../../contentmacros` | — | opaque/Source |
     | P089 | `../../linalgjh` | — | opaque/Source |
     | P099 | `../clp_macros` | — | opaque/Source |
     | P112 | `../clp_multi_macrosS` | — | opaque/Source |
     | P113 | `../templates/myStyle` | — | opaque/Source |
     | P126 | `../../../sty/conc` | — | opaque/Source |
     | P127 | `../../../sty/linalgjh` | — | opaque/Source |
     | P133 | `../../../computingfonts` | — | opaque/Source |
     | P134 | `../../../contentmacros` | — | opaque/Source |
     | P137 | `myStyle` | — | opaque/Source |
     | P142 | `../../../../grammar` | — | opaque/Source |
     | P153 | `linlib` | — | opaque/Source |
     | P159 | `../templates/beamerthemekit` | — | opaque/Source |
     | P168 | `../dash` | — | opaque/Source |
     | P169 | `../presentation` | — | opaque/Source |
     | P170 | `../presentationfonts` | — | opaque/Source |
     | P193 | `clp_notes_header` | — | opaque/Source |
     | P222 | `clp_multi_macros` | — | opaque/Source |
     | P246 | `mystyle` | — | opaque/Source |
     | P247 | `pack` | — | opaque/Source |
     | P280 | `clp_problems_header` | — | opaque/Source |
     | P315 | `modbook` | `chapternotenums` | opaque/Source |
     | P333 | `styles/fcla-math` | — | opaque/Source |
     | P344 | `../../grammar` | — | opaque/Source |
     | P345 | `../clp_header` | — | opaque/Source |
     | P346 | `../sty/linalgjh` | — | opaque/Source |
     | P534 | `MathStyle` | — | opaque/Source |
     | P541 | `myInformation` | — | opaque/Source |
     | P542 | `mymacros_common` | — | opaque/Source |
     | P543 | `mymacros_english_paper` | — | opaque/Source |
     | P553 | `PaperStyle` | `long` | opaque/Source |
     | P560 | `preamble` | — | opaque/Source |
     | P602 | `unique` | `unq` | opaque/Source |
     | P615 | `../../../linalgjh` | — | opaque/Source |
     | P616 | `../../clp_macros` | — | opaque/Source |
     | P617 | `../../clp_multi_macrosS` | — | opaque/Source |
     | P618 | `../../stubs/tex/presentationfonts` | — | opaque/Source |
     | P619 | `../../templates/myStyle` | — | opaque/Source |
     | P620 | `../clp_multi_macros` | — | opaque/Source |
     | P621 | `../computingfonts` | — | opaque/Source |
     | P622 | `../ibl` | — | opaque/Source |
     | P751 | `conc` | — | opaque/Source |
     | P768 | `diffyqssetup` | — | opaque/Source |
     | P920 | `LyryxLinAlgStyle` | — | opaque/Source |
     | P921 | `LyryxMathStyle` | — | opaque/Source |
     | P942 | `modbook` | — | opaque/Source |
     | P946 | `mymacros` | — | opaque/Source |
     | P956 | `onlyforexternal` | — | opaque/Source |
     | P957 | `onlyformain` | — | opaque/Source |
     | P1001 | `shortcuts` | — | opaque/Source |
     | P1014 | `styles/elevenadjust` | — | opaque/Source |
     | P1015 | `styles/fcla-archetype` | — | opaque/Source |
     | P1016 | `styles/fcla-developer` | — | opaque/Source |
     | P1017 | `styles/fcla-switches` | — | opaque/Source |
     | P1018 | `styles/tenadjust` | — | opaque/Source |
     | P1019 | `styles/twelveadjust` | — | opaque/Source |
     | P1037 | `templates/beamerthemekit` | — | opaque/Source |

   - **标准边界**：`\usepackage`/`\RequirePackage` 的真实搜索和选项处理由 TeX 完成，见 [`source2e`](https://mirrors.ctan.org/macros/latex/base/source2e.pdf)。Lineae 不解析 `.sty/.cls` 为第二套富文本文档，不展开宏，不推导自定义环境，不把裸名一律改写成项目根路径，也不递归建立本地包依赖图。
   - **真实源码差异**：`apps/web/src/project/dependencies.mjs:116-144` 当前不把包声明建成资源边，但这不妨碍完整项目原生预览，因为 `apps/web/src/typesetting/rtex/project-snapshot.mjs:103-105,127-200` 已暂存全部项目成员，且字符串草稿优先于磁盘。真正缺口在 `apps/web/src/editor/project-zip.mjs:17-33` 与 `nativeAttachedSnapshot` 所用的依赖列表：只列 input/include/graphics/bibliography 时，当前单文件引用的已附加本地 `.sty` 可能不会进入快照。`apps/web/src/project/paths.mjs` 已把 `.sty/.cls` 当资源，无需改变其编辑权限。
   - **窄修改范围**：只扩 `apps/web/src/editor/project-zip.mjs` 的当前 TeX 字面资源列举和 `apps/web/src/project/reference-paths.mjs` 的 `.sty` 候选解析；完整项目快照继续原样使用 `apps/web/src/typesetting/rtex/project-snapshot.mjs`，只补 `tests/project-dependencies.test.mjs`、`tests/native-tex-project.test.mjs` 和 `tests/raw-source.test.mjs`。不为本地包增加组合节点、宏展开、包选项处理或 UI。
   - **最小修复**：仅从当前 `.tex` 的静态 `\usepackage`/`\RequirePackage` 声明定位已经附加或已经属于项目的字面 `.sty`；当前目录优先、既有项目根回退保持不变，歧义、缺失、动态和根外路径不读取并报告 `unresolved-resource`。本地包内容作为 opaque 原生输入进入快照，真实 XeLaTeX 决定语义。保存和导出不得自动补、删、改名或规范化这些声明。
   - **顺序验证**：先对 63 个 ID 逐项做精确路径/选项和 Source 往返断言，再做当前目录、根回退、大小写、同名歧义、缺失和越界测试；随后验证包含本地宏调用的文件中，两侧中英文、混排与公式邻接编辑只改调用外正文。原生 smoke 验证快照实际包含所选资源、真实宏包错误原样返回，且编译/保存/再导入后 `.tex`、`.sty` 和其他资源草稿逐字节不变；不要求解释包内每种宏或对照完整 PDF。

5. **import、占位符、模板参数和宿主绝对路径只保留并诊断，不扩大文件访问。**
   - **目标与 ID 分类**：下列 8 项全部为 **opaque/Source**；它们不产生可编辑的项目组合语义。

     | ID | 原始项 | 选项 | 分类与诊断 |
     |---|---|---|---|
     | P519 | `import` | — | opaque/Source；`unsupported-import`，不建立目录栈 |
     | P614 | `...` | — | opaque/Source；`placeholder-resource` |
     | P623 | `/home/moose/Downloads/LaTeX-examples/presentations/Bachelor-Final-Presentation/templates/myStyle` | — | opaque/Source；`external-absolute`，不读取 |
     | P624 | `/home/moose/GitHub/LaTeX-examples/presentations/Gute-Frage-Schluesselqualifikation/templates/myStyle` | — | opaque/Source；`external-absolute`，不读取 |
     | P625 | `\lablstpackages` | — | opaque/Source；`dynamic-resource`，不展开 |
     | P626 | `#1` | — | opaque/Source；`dynamic-resource`，不替换 |
     | P627 | `#2` | `#1` | opaque/Source；包名和选项都保留，不替换 |
     | P628 | `<<nameref>>` | — | opaque/Source；`template-resource`，不运行 noweb |

   - **真实源码差异**：`apps/web/src/project/include-operations.mjs:5-24` 只支持既有 input/include，没有 import 目录栈；本块不添加它。`apps/web/src/project/reference-paths.mjs:6-24,44-51` 已拒绝绝对路径和根外逃逸，并把反斜线、花括号、`#`、`%` 标 pending，但 `...` 与 `<<nameref>>` 仍可能被当成普通字面值。`apps/web/latex/packages.mjs:47-52` 会为包识别 trim/拆分声明，却没有路径状态；其导出写回应继续以原前导区为底，不得重排这些声明。
   - **窄修改范围**：只补 `apps/web/src/project/reference-paths.mjs` 的 placeholder/template 状态和 `apps/web/latex/packages.mjs` 的声明保留回归；测试放入 `tests/project-dependencies.test.mjs`、`tests/raw-source.test.mjs`、`tests/native-tex-project.test.mjs`。不改 `include-operations.mjs`，不实现 `\import`、`\subimport`、`\inputfrom`、`\subinputfrom`、`\includefrom` 或 `\subincludefrom`，不增加文件选择器。
   - **最小修复**：完整保留声明 source slice 和选项，未决项不生成资源边、不触发自动包注入；import 命令及参数留 Raw，由原生 XeLaTeX 在已有项目快照中处理。绝对路径即使宿主恰好存在也绝不读取或回写，越界 `..`、宏参数和模板标记同样失败关闭。诊断沿用现有 Source/项目问题与原生错误通道，不新增 UI。
   - **顺序验证**：逐 ID 验证 LF/CRLF、相邻注释、包名与选项原文，以及导入—导出—再导入字节相同；再验证相邻中文、English、混排和公式编辑不影响声明。使用适配器读取计数证明 P623/P624 没有宿主访问，使用缺失/动态路径证明没有猜测候选；真实 XeLaTeX 缺文件时保留其错误，不把失败改写成成功，也不转跑 LuaLaTeX。

6. **最后只贯通局部回写、字节保真、生成物隔离和全清单顺序回归。**
   - **目标**：将前述最小上下文和 opaque 范围接入现有 source projection；支持区域保持 article 式文字、粗斜体及行内/展示公式编辑，opaque 区域内部只读/Source，周围可证明安全的普通段落不跳过。保存只改当前编辑范围所属的源文件，不把继承前导区、组合显示文本或编译生成物写回作者文件。
   - **真实源码差异与复用边界**：`apps/web/src/editor/source-sync.js:38-95,150-217,220-262` 已有 source range、Raw 快照、最小区间 patch 和不安全编辑拒绝；`apps/web/src/project/include-document.mjs:85-111` 已有按文件聚合、倒序 patch、重复包含和漂移保护，本块不扩展其包含语义。`apps/web/src/main.js:2280-2289` 保存前仍经过 `projectInputSource`，必须证明第 2 步不会给 subfiles/standalone 留下标记注入。`apps/web/src/typesetting/rtex/project-snapshot.mjs:85-107,168-200` 保证快照不保存项目，`apps/desktop/src-tauri/src/tex_session.rs:585-616,647-680` 已在临时项目根暂存并运行，这些隔离边界只验证、不改写。
   - **窄修改范围**：若前面测试暴露回写缺口，只改 `apps/web/src/editor/source-sync.js` 的对应 Raw 邻接 patch 和 `apps/web/src/main.js` 的现有保存调用；`project-snapshot.mjs` 与桌面 Rust 不为本块新增功能。综合验证只扩上述既有测试及 `tests/project-composition.test.mjs`、`tests/project-input-support.test.mjs`、`tests/native-tex-project.test.mjs`，不增加“宏展开导出”。
   - **顺序验证**：严格先跑每步新增单元测试，再跑 `raw-source`、`comment-editing`、`latex`、`project-dependencies`、`project-composition`、`project-input-support`、`native-tex-project` 和受影响的既有回归；全部通过后才做端到端矩阵。矩阵逐一核销 9 个 D、99 个 P、10 个 E，检查分类恰好为 9 个常见最小编辑/布局、2 个仅参数、107 个 opaque，ID 不重复、不缺失，路径与选项和 `02-work-breakdown.md` 一致。
   - **统一验收**：每个 ID 至少有原始字节、Source/Rich 切换及明确分类断言；每个可局部编辑样本覆盖英文、中文、CJK–Latin 混排和公式，保存后除目标 source range 外字节不变，撤销/重做和外部漂移不产生错文件写入。每个未修改样本完成导入—导出—再导入逐字节比较，覆盖 LF、CRLF、适用的混合 EOL/BOM。真实 XeLaTeX 只在既有受信临时快照中做 smoke 和错误诊断，`filecontents` 等生成物只能留在快照/构建目录；编译、预览、保存、撤销后作者源码与资源字节一致。缺工具或原生编译失败要报告真实状态，不得跳过、伪造成功或以完整 PDF 对齐为验收条件。

## Agent 执行要求

- 严格按 1→6 顺序拆成顺序子任务；每次只执行当前步骤列出的窄文件范围，不改无关代码，不增加 UI，不修改任何 LuaLaTeX 专用逻辑、Lua native session 或 Lua 断言基线。
- 当前子任务必须完成实现、针对性测试、相关既有回归和适用的导入—导出—再导入逐字节验证，全部通过且无已知缺陷后才能开始下一步；不得跳过失败、放宽断言、删除语料或用“后续再修”推进。
- 不得合并、省略或抽样代替任一已分配 D/P/E ID、原始路径和选项；每项必须落入“常见最小编辑/布局、仅参数、opaque/Source”之一。opaque 是本方案的正式完成状态，不得借实现之名重新引入完整 TeX 语义。
- 每步先核对权威手册、实际 TeX Live 版本和对应语料定义，再改代码；P788、P774 及其他本地包以实际源文件为准。英文、中文、中英混排和数学都要测试，所有写回以原始字节和当前文件所有权为准。
- 禁止在 JS 中执行任意宏、展开 input/include/import、求值条件、实现 filecontents 写文件或解释本地 `.sty` 语义；禁止读取绝对路径、根外路径或扩大现有文件权限。真实语义和副作用只交既有受信 XeLaTeX 临时会话，生成物不得回写作者项目。
- 不恢复“完整 PDF 语义对齐”或“全套项目引擎”目标；验收只看局部编辑不跳、字节保真、最小静态 DSL、生成物隔离和明确诊断。真实 XeLaTeX 失败必须保留日志，不得伪造成功或改跑 LuaLaTeX。
- 完成整个工作流程，不走捷径；每完成一个分块后重新打开并阅读 `docs/xelatex-documentclass-audit/workflow.md`，核对下一步要求后才继续。
