# 块 1B：核心数学与 amsmath 家族 XeLaTeX 局部对齐修复方案

## 逐步修复方案

1. **先冻结“常见最小编辑/布局、仅参数、opaque”三级边界，64 个原 ID 一项不漏。** 本块只保留现有 MathLive/原生数学已经能编辑的常见结构，以及当前段落的局部行盒；目标是可编辑内容在局部修改后保持行宽、基线、高度、display skip 和编号占位稳定，不是复刻宏包或整份 PDF。以下分类是本块唯一能力口径，后续测试和支持矩阵必须逐项沿用：
   - **常见最小编辑/布局——宏包（7 项）**：P001 `amsmath`、P002 `amssymb`、P009 `mathtools`、P010 `amsfonts`、P171 `amstext`、P187 `amsbsy`、P272 `amsopn`。只覆盖现有目录和编辑器已经接受的符号、`\text`、字体包装、粗体与算子输入；不因这些包而补全其全部命令、字体或内部语义。
   - **常见最小编辑/布局——环境（31 项）**：E002 `equation*`、E004 `align*`、E006 `equation`、E013 `bmatrix`、E028 `matrix`、E030 `array`、E031 `cases`、E032 `aligned`、E037 `pmatrix`、E042 `align`、E056 `eqnarray*`、E065 `alignat*`、E067 `smallmatrix`、E071 `multline*`、E077 `split`、E090 `displaymath`、E101 `gathered`、E117 `vmatrix`、E145 `gather*`、E171 `psmallmatrix`、E239 `eqnarray`、E323 `multline`、E330 `gather`、E338 `alignat`、E430 `math`、E449 `alignedat`、E584 `flalign*`、E629 `subarray`、E651 `Vmatrix`、E673 `Bmatrix`、E715 `flalign`。其中 E171 仅在它确为 mathtools 标准环境且现有编辑路径接受时走本级；否则按 opaque 回退，不根据名字猜定义。
   - **仅参数——宏包（5 项）**：P038 `amscd`、P212 `amssymb[psamsfonts]`、P354 `amsfonts[psamsfonts]`、P356 `amsmath[leqno]`、P635 `amsmath[intlimits]`。只读取能直接影响当前局部行盒或编号占位的选项/度量，不实现宏包全貌。
   - **仅参数——环境（6 项）**：E157 `pNiceMatrix`、E165 `CD`、E281 `cases*`、E314 `subequations`、E514 `empheq`、E616 `pNiceArray`。这些环境不进入新的结构化编辑模型；能由当前 XeLaTeX 结果确定局部几何时只取最小参数，否则转 opaque。
   - **opaque——宏包（3 项）**：P121 `amsxtra`、P355 `amsgen`、P640 `amsymb`。前两者不扩展内部命令或 generic functions；P640 不得改写为 `amssymb`，保留声明及 XeLaTeX 诊断。
   - **opaque——环境（12 项）**：E008 `mymatrix`、E012 `mat`、E043 `linsys`、E058 `amat`、E060 `vmat`、E087 `absmatrix`、E114 `impeqn`、E130 `pmat`、E188 `mysmallmatrix`、E206 `aligncolondecimal`、E318 `case`、E589 `impsubeqn`。这些自定义矩阵、对齐或定理式数学环境统一 Source 保真，不做定义展开和语义猜测。

   本步只建立测试清单，不改生产代码。官方 [amsmath](https://mirrors.ctan.org/macros/latex/required/amsmath/amsldoc.pdf)、[mathtools](https://mirrors.ctan.org/macros/latex/contrib/mathtools/mathtools.pdf)、[amsfonts](https://mirrors.ctan.org/fonts/amsfonts/doc/amsfndoc.pdf) 文档仅用于辨认常见结构和参数名称，不再作为完整复刻范围。验收先核对数量为 7+5+3=15 个 P 行、31+6+12=49 个 E 行，且 64 个 ID 无重复、无遗漏。

2. **收窄共享识别，保证常见结构可编辑、内部结构不冒充顶层 display、其余内容明确 opaque。** 范围仅限 `apps/web/latex/blocks.mjs`、`apps/web/latex/math-environments.mjs`、`apps/web/src/editor/native-math/document.mjs`、`apps/web/src/editor/latex-codec.js` 及其直接源码测试，复用 `sourceStructure`、`mathBlock` 和现有 Raw，不新增 AST 节点。当前 `math-environments.mjs:1-6` 错把 `math` 当独立 display，`blocks.mjs:347-365` 又把 `split`、`aligned`、矩阵等内部结构直接导入为顶层数学块，`native-math/document.mjs:74-83` 使用第三份环境名单；应以同一份保守分类修正这些入口。E430 `math` 保持行内，E090 `displaymath`、equation/align 及本块列出的常见多行 display 才进入显示路径；aligned/split/gathered/矩阵只在外层数学中编辑，独立出现且不合法时不自动补 display。E514 `empheq` 不再因名字出现在 standalone 正则中就获得结构编辑能力。

   未闭合、嵌套归属不明、参数不受支持或不在“常见最小”清单中的环境，沿用 `blocks.mjs:487` 的 Raw 与 Source 编辑，不改环境名、不吞注释、不自动补包。`packages.mjs` 只维持常见已支持结构的现有依赖推导，不能为了让 opaque 样本“通过”而改写前导区。测试覆盖 `$...$`、`\(...\)`、`math`、`displaymath`、equation/align、内部 aligned/矩阵、嵌套与跨行环境、星号、注释、CRLF 和非法输入；断言导入—无编辑导出字节不变，opaque 的支持状态明确为 Source，而不是仅断言“成为 mathBlock”。

3. **保留 equation、align 与常见 display 的现有编辑，稳定局部行盒和编号占位。** 覆盖步骤 1 中的 E002、E004、E006、E042、E056、E065、E071、E090、E145、E239、E323、E330、E338、E584、E715，以及作为内部盒的 E032、E077、E101、E449。范围仅限 `math-environments.mjs` 的现有行列切分/注记恢复、`native-math/source.mjs` 已支持的行列操作、`math-node.js` 的现有编号 DOM 和 `source-sync.js` 的局部补丁；不得另写 TeX 对齐引擎。继续复用 `mathEditorSource`/`mathDocumentSource` 保留原环境、可选参数、`\\[间距]`、注释、`label`、`tag`、`tag*`、`notag` 和 `nonumber`，局部编辑只改目标源码范围。MathLive 的 aligned 近似可用于编辑，但不得宣称已经复刻 alignat 列组、flalign 全宽伸展、multline 首末行或 eqnarray 三列的全部 TeX 语义；最终局部位置由现有行盒测量或 XeLaTeX 结果校正。

   编号只复用 `document-numbering.mjs:36-42` 和 `numberedMathRows` 的现有近似占位：未编辑行、显式 tag 和 label 的占位保持稳定，P356 只决定占位左右侧；不新增完整 TeX 计数器、章节重置、`parentequation`、全局 `\ref` 状态或宏展开。E314 `subequations` 在步骤 5 仅提取当前可用占位/行盒，包装源码保持原样。测试聚焦短行、长行、过宽行、逐行注记和增删一行前后当前段落的行宽、基线、高度及编号区域；未编辑行的占位不得跳动，撤销/重做和 IME 输入不得改写相邻环境。无需为这些环境建立全局分页或完整 PDF 像素对齐。

4. **只保留已有常见矩阵和数学命令编辑，不补罕见结构的 AST。** 覆盖 E013、E028、E030、E031、E037、E067、E117、E171、E629、E651、E673，以及 P001、P002、P009、P010、P171、P187、P272 已被 `command-catalog.mjs`、`math-symbols.mjs`、MathLive 或 `native-math/source.mjs` 接受的命令。范围仅限这些现有入口及其测试：六种普通定界矩阵和 cases 继续复用 `native-math/source.mjs:464-499` 的模板/局部编辑；smallmatrix、array、subarray、psmallmatrix 仅在当前 MathLive 路径确实支持时保留编辑，原生投影返回 `supported:false` 时不得强行造节点，直接回退 Source。不得为 `MaxMatrixCols`、任意列说明、完整 nicematrix 线型或自定义矩阵另建解析器。

   `\mathbb`、`\mathfrak`、已有 AMS 符号、`\text`、现有粗体包装和算子沿用当前命令目录与字体映射；不承诺 P002/P010 的全套字形、P187 的三重 `\pmb`、P272 的全部声明语义，也不把 P121/P355 的内部命令补进目录。P212/P354 的 `psamsfonts` 不在此模拟字体，只在步骤 5 接收可确定的字号/基线度量。测试以“当前支持的最小样本”为准：编辑单元格或普通符号后只产生局部补丁，矩阵行高、列宽、基线和外层段落高度不无故跳动；不支持的命令明确降级并字节保真，不要求所有宏包命令都能 MathLive 编辑或得到相同 PDF 字形。

5. **为“仅参数”项建立保守的局部参数通道，无法确定时立即 opaque。** 范围仅限 `apps/web/src/typesetting/paragraph-parameters.mjs`、`apps/web/latex/typeset-layout.mjs`、`apps/web/src/editor/typeset-pagination.js`、`apps/web/src/editor/math-node.js` 的现有参数消费点，以及 `apps/web/src/typesetting/rtex/paragraph-geometry.mjs`、`warm-rows.mjs`、`frame-stream.mjs` 的已有 engine 行盒/帧更新接口；不新增设置项、UI、通用宏展开器或分页器。允许保留的参数只有当前段落实际需要的 `linewidth`、四个 display skip、font/size/`baselineskip`、行盒 top/bottom/baseline，以及现有分页模型能消费的 penalty/keep 提示。值只能来自直接可解析的字面量、现有布局 profile 或同一源码 revision 的 XeLaTeX 行盒；宏、计数器、条件分支、运行时重定义和跨段状态无法确定时不得猜测。

   P212/P354 只接收 engine 已确定的尺寸，不模拟 AMS PostScript 字体；P356 只传编号占位侧别，P635 只传当前行内/显示积分的 limits 提示。P038/E165 不绘制 amscd 箭头，E157/E616 不解析 nicematrix 全语法，E281 不复刻 cases* 文本列，E514 不解析 empheq markup；它们有可信局部行盒时只占位测量，没有则 opaque。E314 只保留现有显式编号/标签占位和子显示行盒，不实现 subequations 字母计数或全局引用。`\displaybreak`、`\allowdisplaybreaks`、`\\*` 等也只作为已有局部 keep/penalty 提示或保留源码，不实现 TeX 全文档分页语义。

   近似编辑帧可继续显示，但只能由 `nativeFrameStream`/`warmRows` 已验证的同 owner、同 context、同 engine generation 的 XeLaTeX 结果平滑替换；`paragraph-geometry.mjs:102-142` 对 approximate/歧义行盒的拒绝规则不得放松。测试断言参数缺失、冲突或 stale revision 时安全回退，engine 帧替换不跳 caret、不改源码、不重复叠加高度；只比较当前段落行盒，不验收整篇分页。

6. **把复杂扩展和自定义环境明确交给 opaque/Source 与 XeLaTeX。** 对步骤 1 的 12 个 opaque 环境，以及所有无法取得可信局部参数的 E157、E165、E281、E314、E514、E616，复用 `blocks.mjs` 的 `rawNode`、`source-sync.js` 的源码边界和现有 Source 编辑，不读取语料定义去生成专用 AST，也不凭 `mat`、`case`、`impeqn` 等名字推断矩阵、编号或定理语义。P121 `amsxtra`、P355 `amsgen` 只表示其未被现有模型支持的命令内容 opaque，不要把整篇文档或前导区变成 Raw；P640 `amsymb` 保留原名及 XeLaTeX 缺包诊断，绝不静默替换。

   opaque 单元应是能保持源码归属的最小完整环境/公式，前后普通中英文段落仍走现有 paragraph/source 路径。验证原始字节、注释、混合 EOL、前导区和相邻内容完整往返，局部 Source 编辑只改目标范围。按[阶段一共用 opaque 验收](03-block-1a.md#7-把特殊选项和复杂环境固定在-opaquesource-边界杜绝静默映射)用可编译样本核对行内及展示公式占位和相邻断行；未定义环境走编译失败验收。保留已有 MathLive/AST 支持边界。

7. **统一当前段落中 CJK–Latin–数学邻接的断行、基线和 display 边界。** 范围仅限 `apps/web/src/typesetting/paragraph-layout.js`、`paragraph-parameters.mjs`、`apps/web/src/editor/typeset-pagination.js`、`apps/web/latex/typeset-layout.mjs`、`math-node.js` 和现有公式 CSS，不修改 xeCJK/fontspec 所属块，不改 LuaLaTeX。复用 `paragraph-layout.js:184-200` 的 CJK/math glue 和 `paragraph-parameters.mjs:78-129` 已解析的 `cjkMath`，把行内数学视为当前段落已有原子盒，修正中文 `$x$` English、English `$x$` 中文、CJK–Latin–math 连续邻接时的胶水与可断点；不另建数学内 CJK 字体系统，无法确定的字体度量使用 engine 行盒或明确近似状态。

   display 的 short/long 判定必须使用前行**最后一个局部行盒**的右缘与当前 `linewidth`，不能继续沿用 `typeset-pagination.js:653-672` 对前行所有文字矩形取最大 right 的近似；四个 skip 只使用步骤 5 可确定的值。保留 `blocks.mjs:517-521` 的 `afterDisplay` 语义，区分公式后有无空行，并记录当前显示的高度、深度、基线和局部 keep/penalty 提示。内部 aligned/split/gathered 和矩阵仍作为单个数学盒，不在本块实现行间全局拆页。

   扩展 `tests/fixtures/chinese/math-mixed.tex`、`cjkmath.tex` 及现有 paragraph/native-math 测试，覆盖中文、英文、中英混排与数学相邻，长/短前行、多行前行、公式后单双空行、10/11/12pt 和直接字面量 skip。验收只看当前段落的断行位置、行宽、baseline、top/bottom、高度、编号占位与连续局部编辑不跳动；近似帧到 engine 帧不得累积偏移，不把整页或整篇 PDF 一致性作为本块门槛。

8. **用同一张 64 项矩阵完成局部验收，防止降级漏项或能力虚报。** 范围仅限前述模块已有测试、`tests/display-math-blocks.test.mjs`、`tests/native-math-source.test.mjs`、`tests/native-math-warm-pages.test.mjs`、`tests/tex-compat-parse.test.mjs`、`tests/compat-matrix.test.mjs` 和上述中英 fixture；扩展而不是替换现有断言。每个“常见最小编辑/布局”ID 至少有一个导入—局部编辑—导出或明确既有能力保留用例，并覆盖相邻段落局部几何；每个“仅参数”ID 至少有参数接受、参数不足回退和 stale/approximate 帧测试；每个 opaque ID 至少有字节保真和 Source 支持等级断言。E171 分别记录标准 mathtools 环境和定义不明环境的证据，两种情况均按保真回退 Source 验收，原 ID 只计一次。

   最终在 article/report/book 的现有复用路径各跑一组中文、英文和 CJK–Latin–math 邻接样本，验证当前段落及 opaque 影响的断行和分页，不增加文档类骨架、完整计数器或全局引用验收。常见结构可用最小 XeLaTeX 行盒/坐标作基准，仅参数项只核对其度量来源与降级，opaque 项还要验字节保真、明确状态和权威占位。支持矩阵必须如实写 structured/parameter-only/opaque，不能用“导入成 mathBlock”或一次完整 PDF 渲染冒充编辑能力；全矩阵核对 64/64 后才算本块完成。

   本次验收保留原清单 64 个 ID。实际支持为 structured 36、parameter-only 2、opaque 26。E171 的标准定义已通过 TeX Live 2025 的 XeLaTeX 编译，随附 MathLive 0.108.0 和原生编辑器均无可编辑路径。E629 的最小样本同样回退 Source。P356 和 P635 有字面量参数通道。P038、P212、P354 及 6 个仅参数环境在缺少可信 XeLaTeX 行盒时回退，预导言中的宏包声明保留原样。现有 rtex 实时帧由 LuaLaTeX 生成，浏览器校准与本机 XeLaTeX 行盒基准分别验证。

## Agent 执行要求

- 严格按步骤 1 到 8 顺序完成；每一步再拆成可验证的小子任务，每个子任务完成后立即运行对应源码、局部行盒与 XeLaTeX 参数测试，确认无已知 bug、无回归后才进入下一子任务，当前步骤全部通过后才进入下一步。
- 单任务只修改该步骤列出的窄范围及被它直接破坏的测试/fixture；不做无关重构，不增加新 UI，不修改 LuaLaTeX，不抢先实现其他块职责，不用静默改包名、猜自定义环境或 Raw 丢弃内容来制造“通过”。
- 必须完成整个工作流并逐项核对 64 个 ID，但不得把任务重新扩大为完整宏包、MathLive/AST、TeX 计数器、宏展开、自建全局分页引擎或 PDF 复刻；常见项验证局部编辑与行盒，仅参数项验证最小参数和回退，opaque 按共用规则验源码保真、排版状态和权威占位。遇到不完整支持必须如实记录，不能把近似或未实现对齐写成完成。
- 每完成一个块后重新打开并通读 `docs/xelatex-documentclass-audit/workflow.md`，核对该块要求与 ID；本块结束后也要复读 workflow.md，再开始后续块。
