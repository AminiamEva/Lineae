# 块 3F：扩展数学、符号与科学排版——逐步修复方案

## 逐步修复方案

### 1. 先建立包版本、选项所有权、字体许可与 XeLaTeX 对照的共同输入层

- **目标与范围**：只扩展 `apps/web/latex/packages.mjs`、`apps/web/src/typesetting/engine-profile.mjs`、`apps/web/src/typesetting/font-measurement.mjs` 及本块测试所需的只读 fixture 接口；让后续每个包消费同一份有序声明、首次加载选项、加载顺序和版本信息，不另建前言解析器。
- **当前差距**：`readOptionList`、`packageDeclarations`、`packageConfiguration` 和 `packageOptions` 已保留原始选项、空项、分组、重复加载及 option-clash 信息，但 `dependencies`/`resolvePackages` 没有本块的科学排版 provider；`mathFontContract` 只识别 `unicode-math`、`mathspec`、`stix2`，且明确说明浏览器不能读取 OpenType MATH 参数、已声明字体也未由当前绘制栈实际使用；`xeMathLayout12` 仅是有限的 12pt Computer Modern 路径。
- **XeLaTeX 参照与修复**：以 [LaTeX 用户指南](https://www.latex-project.org/help/documentation/usrguide.pdf)、各包固定版本手册和实际 corpus 前言为准，把包名大小写、原始选项字符串、首次加载所有权、依赖覆盖和命令冲突作为语义输入；siunitx、mathalpha/mathalfa、自定义 `mathe`/`pbsifont` 不得只按名字合并。建立“可编辑且可排版 / 仅保源 Raw / 明确诊断”的能力判定。逐字体记录来源、版本、版权和许可证；[LPPL](https://www.latex-project.org/lppl/)、GPL、SIL OFL 或字体自带条款必须分别核查，TeX Live 可安装不等于可复制、转换或捆绑，未获同意不得复制受限字体资产。
- **验证与门槛**：为每个后续步骤建立同一最小 XeLaTeX/PDF oracle：记录实际包版本和完整前言，比较 PDF 字体、glyph 轮廓、advance、italic correction、math axis、rule、script scale、delimiter growth、基线及页面坐标，而非只比较 Unicode 或截图。固定正常、粗体、斜体、script/scriptscript、行内/显示和长行样本；含文字处必须有中文、英文、中英混排。任何未知命令、缺失字体、未实现参数或编译错误都保持原始 LaTeX Raw，不得静默替换。后续每一步都要先证明导入—导出逐字节保源，再证明支持范围内的窄编辑经 ProseMirror transaction 可 undo/redo；article 下已有文字和公式编辑能力在加载这些包时不得回归，也不增加编辑 UI。

### 2. 分离 script/calligraphic 字母与 bm 的字体族、缩放和数学类别

- **目标与覆盖**：P017 `mathrsfs`（无选项）；P046 `bm`（无选项）；P311 `mathalfa`，选项原样为 `cal=boondoxo`；P386 `calrsfs`（无选项）；P408 `dutchcal`（无选项）；P529 `mathalfa`，选项原样为 `scr=boondox`；P530 `mathalpha`，选项原样为 `cal=zapfc, calscaled=1.15, scr=boondox`。
- **代码范围与现状**：在 `apps/web/latex/math-symbols.mjs`、`apps/web/src/editor/math-node.js`、`apps/web/latex/math-environments.mjs` 和字体测量层增加按 provider 分派的字母命令描述；当前静态 `mathSymbols` 无加载门控，`main.js` 还把字母名批量注册为公式命令，MathLive 的 `\mathscr` 识别不能区分这些字体。
- **XeLaTeX 参照与修复**：依据 [mathrsfs 说明](https://mirrors.ctan.org/macros/latex/contrib/jknappen/mathrsfs.rme)、[bm 手册](https://mirrors.ctan.org/macros/latex/required/tools/bm.pdf)、[mathalpha 手册](https://mirrors.ctan.org/macros/latex/contrib/mathalpha/doc/mathalpha-doc.pdf)、[calrsfs 手册](https://mirrors.ctan.org/macros/latex/contrib/calrsfs/calrsfs.pdf) 和 [DutchCal 说明](https://mirrors.ctan.org/fonts/dutchcal/README) 实现：`mathrsfs` 提供 RSFS `\mathscr` 而不改写 `\mathcal`；`calrsfs` 改写 `\mathcal`；DutchCal 的普通和粗体花体各用其字体；`mathalfa.sty` 只是向 `mathalpha` 转发选项。`cal=boondoxo` 选择较不倾斜的 BOONDOX `cal`，`scr=boondox` 独立选择 BOONDOX `scr`，`cal=zapfc` 选择 Zapf Chancery，`calscaled=1.15` 只缩放 `cal`，不得误缩放 `scr`。`bm` 的 `\bm`、既有 `\boldsymbol` 及公开声明接口要保留原子类别、相邻间距、上下标和可用粗体字体的选择/poor-man’s-bold 行为；覆盖所有受支持的字母、希腊字母、符号和运算符，而非仅 A–Z。
- **验证**：逐命令对照所有大写/小写和粗体可用字形，测三个数学尺寸、连排 italic correction 与行内/显示坐标；特别验证 P530 的 1.15 仅作用于 `cal`，多个 alphabet 包同载时遵循真实加载顺序和 TeX math-family 限制。BOONDOX、`urwchancal`、DutchCal/ESSTIX 派生字体分别检查许可。每个可编辑样本验证 MathLive 往返不改成 `\mathcal` 或 Unicode 字母，undo/redo 恢复同一来源；不能取得准确字体度量时保留 Raw，不画通用花体冒充。

### 3. 对齐 double-blackboard 字母、括号及小写希腊扩展

- **目标与覆盖**：P067 `bbm`（无选项）；P103 `dsfont`（无选项）；P240 `mathbbol`，选项原样为 `bbgreekl`；P367 `bbold`（无选项）。
- **代码范围与现状**：只扩展上述数学字母/分隔符 provider、MathLive 源保护及字体度量；`math-symbols.mjs` 当前没有 `\mathbbm`、`\mathds`、`\bbalpha` 等真实 provider 模型，通用 `\mathbb` 映射无法区分 bbm、doublestroke 和 bbold。
- **XeLaTeX 参照与修复**：依据 [bbm 说明](https://mirrors.ctan.org/fonts/cm/bbm/README)、[dsfont/doublestroke 文档](https://mirrors.ctan.org/fonts/doublestroke/dsdoc.pdf)、[mathbbol 说明](https://mirrors.ctan.org/macros/latex/contrib/jknappen/mathbbol.rme) 和 [bbold 文档](https://mirrors.ctan.org/fonts/bbold/bbold.pdf)，分别实现 bbm 的 `\mathbbm`/`\mathbbmss`/`\mathbbmtt` 全套可用字符，dsfont 的 `\mathds` 及其实际支持的数字、字母和 `\mathds{1}` 形式，以及 bbold/mathbbol 对 `\mathbb` 的不同占用。`bbgreekl` 必须增加 `\bbalpha`…`\bbomega` 的真实小写黑板希腊字母（包括上游 `\bbespilon` 拼写），并保留 `\Lbrack`、`\Rbrack`、`\Langle`、`\Rangle`、`\Lparen`、`\Rparen`、`\Eins`；不可用字符不能补成普通 Unicode double-struck 字符。
- **验证**：逐 slot 对照字形、字体编码、normal/bold 可用性、宽度和括号随 `\left/\right` 增长后的轴心；检查 bbm 的 roman/sans/typewriter 三套和 mathbbol 与普通 `\mathbb` 冲突。验证含数字、希腊字母和上下标的源往返、局部编辑与 undo/redo；缺字或包冲突时显示与 XeLaTeX 相同的诊断能力并保持 Raw。

### 4. 单独实现 stmaryrd 默认全集与 only 选项的精确闭包

- **目标与覆盖**：P058 `stmaryrd`（无选项）；P576 `stmaryrd`，选项原样为 `only,mapsfrom,heavycircles,lightning,bigbox`。
- **代码范围与现状**：在包选项解析后增加 stmaryrd 声明集合和 `stmry` 字体度量，不改其他数学包；当前静态符号表既不按包门控，也不能表示“只声明被选命令”。
- **XeLaTeX 参照与修复**：以 [stmaryrd 手册](https://mirrors.ctan.org/fonts/stmaryrd/stmaryrd.pdf) 为完整清单，覆盖默认包的关系、二元运算、否定、定界符、箭头、长箭头和大运算符及其 normal/bold 字体，不遗漏 var/heavy 对应形式。P576 中 `only` 改变声明逻辑；`mapsfrom` 同时选择 `\mapsfrom` 与 `\mapsfromchar`，`heavycircles` 选择相关 `varo...`/`\varbigcirc` 并执行文档规定的 heavy/var 与普通圆圈运算符交换，`lightning` 和 `bigbox` 只选择对应项。最终只暴露实际依赖闭包，不得在 `only` 下悄悄恢复默认全集。
- **验证**：用“默认有而 only 无”的反例和 P576 每个已选/未选命令对照编译结果；比较圆圈交换、mapsfrom 拼接、箭头连接、粗体、script size 和定界符轴心。检查与 amssymb、MnSymbol 等同名命令的加载顺序；所有支持的源形式做往返和 undo/redo，未声明命令保持 Raw/诊断而非猜测为形近符号。

### 5. 为 mathabx、MnSymbol、yhmath、cmll、esint 建立完整符号与重音清单

- **目标与覆盖**：P101 `mathabx`（无选项）；P164 `MnSymbol`（无选项）；P210 `yhmath`（无选项）；P749 `cmll`（无选项）；P780 `esint`（无选项）；P941 `MnSymbol`，选项原样为 `retainmissing`。
- **代码范围与现状**：新增这些 provider 的符号、运算符、箭头、定界符和重音元数据及对应度量，不改共享 TeX 原子规则；当前 `math-symbols.mjs` 的 AMS 风格清单没有这些字体对标准命令的替换、mathabx 的第三族扩展或 MnSymbol 的兼容合成规则。
- **XeLaTeX 参照与修复**：以 [mathabx 测试/符号文档](https://mirrors.ctan.org/fonts/mathabx/mathtest.pdf)、[MnSymbol 手册](https://mirrors.ctan.org/fonts/mnsymbol/MnSymbol.pdf)、[yhmath 手册](https://mirrors.ctan.org/fonts/yhmath/yhmath.pdf)、[cmll 手册](https://mirrors.ctan.org/fonts/cmll/cmll.pdf) 和 [esint 手册](https://mirrors.ctan.org/macros/latex/contrib/esint/esint-doc.pdf) 逐条生成公开命令清单，涵盖所有普通/变体关系、否定、二元运算、大运算、箭头、harpoons、括号和积分；mathabx 要保留其字族对既有符号的覆盖，MnSymbol 要保留默认 `\mathcal=mnsy` 及标准符号重定义。P941 的 `retainmissing` 禁止上游用 textcomp、eufrak、规则、overlay 和别名伪造缺失符号，不能复用 P164 的兼容合成结果。yhmath 覆盖扩展 `\widetilde`/`\widehat`、`\widering`、点号及其他公开符号；cmll 覆盖全部线性逻辑命令与文字模式形式；esint 覆盖全部闭合、双重、三重、方形及变体积分和 limits/nolimits。
- **验证**：每条清单项至少有一次 PDF glyph/类别/advance 对照，每类再测否定斜线、粗体、上下标和相邻原子；重音覆盖不同宽度与嵌套，积分覆盖行内/显示、上下限和微分间距，可生长定界符覆盖所有尺寸。P941 必须断言默认合成命令与 retainmissing 的差异，而非画相同形近图。逐项验证保源、局部编辑、undo/redo；不支持组合保持 Raw。

### 6. 保留 latexsym 与 wasysym 的旧编码、文本/数学双模和符号类别

- **目标与覆盖**：P071 `latexsym`（无选项）；P108 `wasysym`（无选项）。
- **代码范围与现状**：在 `apps/web/latex/math-symbols.mjs` 与 `apps/web/latex/inline.mjs` 增加两个包的独立 provider；当前内核/AMS 静态表和 `textCommands` 的固定 Unicode 映射既未门控，也不能表达 wasysym 文本符号的专用字体。
- **XeLaTeX 参照与修复**：以 LaTeX base 的 [latexsym 源与文档入口](https://ctan.org/pkg/latex-base) 和 [wasysym 手册](https://mirrors.ctan.org/macros/latex/contrib/wasysym/wasysym.pdf) 为准，完整覆盖 latexsym 的 `lasy` 符号（含 `\mho`、`\Join`、方框/菱形、leadsto、square subset/superset 和三角关系等）及 normal/bold 选择；wasysym 覆盖全部数学关系、运算、箭头、积分、天文/占星、生肖、电学、音系和文本符号，保留 `\wasysym` 的文本/数学模式要求、命令变体及与 AMS 同名命令的真实优先级。不能用另一个包或当前系统 Unicode 字体的相似图案替代 wasy 字形。
- **验证**：逐 slot 比较 glyph、类别、间距和模式，特别检查 `\mho`/`\ohm`、`\Join`、积分、否定和文本符号在中文、英文、中英混排句子中的基线、换行与前后间距。文本命令经 `latex-codec.js` 序列化仍为原命令；公式命令经 MathLive 不标准化成 AMS 名称，undo/redo 和 article 普通段落编辑不回归。

### 7. 实现 braket、colonequals 与 mleftright 的参数文法和真实定界间距

- **目标与覆盖**：P030 `braket`（无选项）；P223 `colonequals`（无选项）；P245 `mleftright`（无选项）。
- **代码范围与现状**：只增加这三组参数化数学命令及原子构建；`supportedMathBody` 目前主要检查分隔符、分组和少数内层环境，未知命令可能进入 MathLive 后被规范化，尚没有上述参数/星号文法。
- **XeLaTeX 参照与修复**：依据 [braket 手册](https://mirrors.ctan.org/macros/latex/contrib/braket/braket.pdf)、[colonequals 手册](https://mirrors.ctan.org/macros/latex/contrib/oberdiek/colonequals.pdf) 和 [mleftright 手册](https://mirrors.ctan.org/macros/latex/contrib/mleftright/mleftright.pdf)：覆盖 braket 的 `\bra`、`\ket`、`\braket`、`\set` 及大写可缩放形式、星号/竖线数量和嵌套参数，不把多个竖线合并；colonequals 覆盖所有冒号等号、近似、sim 等双向命名变体和 `\ratio`，保留各字符的拼接顺序与关系原子间距；mleftright 实现 `\mleft`/`\mright` 与 `\left`/`\right` 的差异，消除的只能是 TeX 的 inner atom 额外间距，不能擅自改变普通 `\left`。
- **验证**：对 braket 的 0/1/2 个参数和竖线、可伸缩长式、colonequals 每个公开命令及 mleftright 的嵌套/缺失定界诊断逐项对照 PDF；测关系两侧、script size、数学轴和相邻运算符。星号、空参数及不配对形式均往返保源，安全形式可编辑并 undo/redo，无法无损表示的形式保持 Raw。

### 8. 对齐可延伸箭头、旧箭头与四类 cancel 的构造几何

- **目标与覆盖**：P175 `extarrows`（无选项）；P219 `cancel`（无选项）；P552 `old-arrows`，选项原样为 `new`。
- **代码范围与现状**：在数学命令描述和布局层加入箭头/覆盖线构造，让 old-arrows provider 消费第 1 步的首次加载选项与加载顺序，不增加编辑 UI；当前 `packages.mjs` 只能保留 P552 的 `new` 和通用 option-clash 信息，`math-symbols.mjs` 只有普通箭头，没有 old-arrows 的普通命令/`\var...` 双套映射，也没有本块可延伸箭头和 cancel 线条的提供者模型，MathML/CSS 的通用斜线不能证明与 XeLaTeX 一致。
- **XeLaTeX 参照与修复**：依据 [extarrows 测试文档](https://mirrors.ctan.org/macros/latex/contrib/extarrows/extarrows-test.pdf)、[cancel 手册](https://mirrors.ctan.org/macros/latex/contrib/cancel/cancel.pdf) 和 [old-arrows 手册](https://mirrors.ctan.org/fonts/old-arrows/doc/old-arrows.pdf) 第 4.3–4.4 节及表 1–14，覆盖 extarrows 全部 `\xlong...`、`\xLong...`、等号、双向箭头、harpoons、hook/mapsto 形式及可选下标注/必带上标注；`\cancel`、`\bcancel`、`\xcancel`、`\cancelto{value}{expression}` 保留线方向、线宽、外接盒、目标值位置和数学模式。P552 的 `[new]` 必须让普通命令保持旧式 Computer Modern 箭头、相应 `\var...` 命令使用新式箭头；`[old]` 则相反，普通命令保持新式、相应 `\var...` 命令使用旧式。按手册逐命令建立这两套映射，覆盖短/长箭头、双向、hook/mapsto、amsmath 的 over/under 与可延伸箭头、mathtools 可延伸箭头、stmaryrd 的 mapsfrom 及联合提供的 xmapsfrom；不得用一个反向交换所有字形的开关，不得混淆 `\varinjlim`/`\varprojlim` 与 `[new]` 的 `\varvarinjlim`/`\varvarprojlim`，也不得为没有新旧差异的四个 harpoon 命令虚构 `\var...` 形式。`new` 与 `old` 互斥，old-arrows 必须后于 amsmath、mathtools、stmaryrd 和 lmodern 加载；依赖缺失或顺序不符时保留 XeLaTeX 诊断及 source-faithful Raw，不能回退为反向映射。
- **验证**：用空、短、长、中文、英文和中英混排标注测箭头最小长度、延伸段、箭头尖端、上下标注基线；cancel 测窄/宽/高式、嵌套分数和四个命令的线端坐标。old-arrows 对 `[new]` 与 `[old]` 分别逐对比较普通命令和对应 `\var...` 命令的 PDF glyph 轮廓、字体/编码、advance 与拼接：`[new]` 必须断言普通=旧式、var=新式（至少直接检查 `\to` 为旧式且 `\varto` 为新式），`[old]` 必须断言普通=新式、var=旧式；再以同一受映射命令在两种选项下的轮廓差分作反例，防止两套字形同时接反。另行检查 `\varinjlim`/`\varprojlim` 与 `\varvarinjlim`/`\varvarprojlim`、不变 harpoons、amsmath/mathtools/stmaryrd 可用条件和非法加载顺序。保留每个可选参数和空白，局部编辑复用 article 的 ProseMirror transaction/history，undo/redo 后重新计算几何且恢复完全相同来源，不受旧缓存影响。

### 9. 按真实字体实现 upgreek 与 sansmath 的作用域和选项

- **目标与覆盖**：P265 `upgreek`（无选项）；P328 `sansmath`（无选项）；P603 `upgreek`，选项原样为 `Symbol`；P995 `sansmath`，选项原样为 `EULERGREEK`。
- **代码范围与现状**：在数学字体 contract 中增加局部 math version、希腊字母编码和进入/退出作用域；当前 `xeMathLayout12` 只支持有限 Computer Modern 原子，既没有 Euler/Adobe Symbol 的直立希腊字母，也不能恢复 `\sansmath` 前后字体。
- **XeLaTeX 参照与修复**：依据 [upgreek 手册](https://mirrors.ctan.org/macros/latex/contrib/was/upgreek.pdf) 和 [sansmath 手册](https://mirrors.ctan.org/macros/latex/contrib/sansmath/sansmath.pdf)：P265 默认使用 Euler Roman 的 `\upalpha`…`\upomega`、大写 `\Upgamma`…`\Upomega` 及文档列出的 variant 别名；P603 `Symbol` 改用 Adobe Symbol 的 `U/psy/m/n` 编码，不得沿用 Euler slot 或普通 Unicode upright Greek。`sansmath` 在加载时捕获 `\sfdefault`，实现 `\sansmath`、`\unsansmath`、环境/分组作用域和 script sizes；默认保留文本 sans 字体没有的 CM symbol/letter 字形，P995 大写 `EULERGREEK` 同时包含小写 `eulergreek` 行为并把大写 Greek 映射到 Euler，连字限制按手册保留。
- **验证**：逐 Greek/variant 比较两种 provider 的轮廓、slot、斜体修正和粗体可用性；在分组、环境、行内/显示、上下标中进入和退出 sans math，验证恢复普通数学以及大写/小写 Greek 的 P995 差异。含中文、英文和混排的 `\text{...}` 同时检查字体继承与断行；源往返和 undo/redo 不得丢失作用域命令，缺字保持 Raw。

### 10. 修复相对字号、点号、tensor、autobreak 与 scalerel 的递归布局

- **目标与覆盖**：P105 `relsize`（无选项）；P129 `mathdots`（无选项）；P334 `tensor`（无选项）；P363 `autobreak`（无选项）；P568 `scalerel`（无选项）。
- **代码范围与现状**：只扩展数学布局上下文（当前尺寸、样式、基线和断行点）及这些命令的参数描述；`font-measurement.mjs` 当前不能提供这些包所需的递归样式和 MATH 参数，`math-environments.mjs` 也没有对应源文法。
- **XeLaTeX 参照与修复**：依据 [relsize 手册](https://mirrors.ctan.org/macros/latex/contrib/relsize/relsize-doc.pdf)、[mathdots 手册](https://mirrors.ctan.org/macros/generic/mathdots/mathdots.pdf)、[tensor 手册](https://mirrors.ctan.org/macros/latex/contrib/tensor/tensor-doc.pdf)、[autobreak 手册](https://mirrors.ctan.org/macros/latex/contrib/autobreak/autobreak.pdf) 和 [scalerel 手册](https://mirrors.ctan.org/macros/latex/contrib/scalerel/scalerel.pdf)，覆盖 relsize 的 `\relsize`、`\smaller`/`\larger`、可选级数、数学/文本形式及嵌套；mathdots 的全部点号命令按后续 token 和实际位置修正，而非统一拉高；tensor 的 `\tensor`、`\indices`、`\nuclide`、星号及左右上下标列保留空位、顺序和对齐；autobreak 只在合法关系/运算点分行并保留缩进、括号和编号；scalerel 覆盖 `\scalerel`、`\stretchrel`、`\scaleobj`、`\scaleleftright`/`\stretchleftright`、星号形式、`\ThisStyle`/`\SavedStyle` 和参数个数限制。
- **验证**：relsize 与 scalerel 测多层嵌套、script style、宽高约束和基线；tensor 用左右多列、空槽、核素和星号比较每个 index 的坐标；mathdots 用逗号、关系、积分和末尾 token 比较；autobreak 用长中英文注释和不同行宽比较断点及编号。所有可选/星号形式保源，编辑后重排且 undo/redo 恢复布局；无法完整展开的可执行参数保持 Raw。

### 11. 对齐 nicefrac/units、polynom、faktor、mathenv 与 steinmetz 的专门结构

- **目标与覆盖**：P102 `nicefrac`（无选项）；P264 `units`（无选项）；P325 `polynom`（无选项）；P414 `faktor`（无选项）；P531 `mathenv`（无选项）；P1012 `steinmetz`（无选项）。
- **代码范围与现状**：在现有块/行内导入和数学结构中增加 narrowly scoped 的分数、多项式、商式、方程数组和相量节点或保源容器；`blocks.mjs` 的未知环境 Raw 和 `math-environments.mjs` 的固定内层环境集合目前不能表示这些结构。
- **XeLaTeX 参照与修复**：以 [units/nicefrac 手册](https://mirrors.ctan.org/macros/latex/contrib/units/units.pdf)、[polynom 手册](https://mirrors.ctan.org/macros/latex/contrib/polynom/polynom.pdf)、[faktor 手册](https://mirrors.ctan.org/macros/latex/contrib/faktor/faktor.pdf)、mdwtools 的 [mathenv 入口](https://ctan.org/pkg/mdwtools) 和 [steinmetz 手册](https://mirrors.ctan.org/macros/latex/contrib/steinmetz/steinmetz.pdf) 为准：实现 nicefrac 的可选字体命令与分子/分母斜分式，units 的 `\unit`、`\unitfrac` 所有可选参数和单位间距；polynom 的 `\polylongdiv`、`\polyhornerscheme`、`\polyset` 键值及除法步骤、符号和列对齐；faktor 的分子/分母斜线和可选形式；steinmetz 的 `\phase` 及可选角度。`mathenv` 必须保留 mdwtab 驱动的 `eqnarray`、`eqnarray*`、`eqnalign`、`eqlines`、`eqlines*`、`spliteqn`、`spliteqn*` 的列模板、glue、编号和 `fleqn`/`leqno` 行为，不能替换成 amsmath `align`。
- **验证**：中英文及混排的单位文字检查断行、字体和基线；polynom 检查缺项、负号、商/余数及每个中间行；mathenv 检查星号、编号、对齐列和页面坐标；faktor/nicefrac/steinmetz 检查行内/显示、嵌套和角度。只有完整文法和布局均可逆的节点开放已有编辑；`\polyset`、mdwtab 或可执行参数未覆盖时整个结构 Raw，禁止部分展开后丢失语义。

### 12. 用专用字体与文本规则实现科学文本符号，而非 Unicode 形近替代

- **目标与覆盖**：P091 `gensymb`（无选项）；P288 `eurosym`（无选项）；P469 `hieroglf`（无选项）；P769 `dingbat`（无选项）；P783 `eurosym`，选项原样为 `official`；P901 `ifsym`（无选项）；P962 `pbsi`（无选项）；P969 `phaistos`（无选项）；P1009 `skull`（无选项）。
- **代码范围与现状**：扩展 `apps/web/latex/inline.mjs` 的 provider-aware 文本命令、`math-symbols.mjs` 的数学 skull 和字体测量/序列化；当前 `textSymbols` 把 degree、Celsius、micro、ohm、euro 等固定成 Unicode，没有 gensymb/eurosym/ifsym 等字体和模式语义。
- **XeLaTeX 参照与修复**：依据 [gensymb 手册](https://mirrors.ctan.org/macros/latex/contrib/gensymb/gensymb.pdf)、[eurosym 说明](https://mirrors.ctan.org/fonts/eurosym/README)、[hieroglf 手册](https://mirrors.ctan.org/fonts/archaic/hieroglf/hieroglf.pdf)、[dingbat 手册](https://mirrors.ctan.org/fonts/dingbat/dingbat.pdf)、[ifsym 文档](https://mirrors.ctan.org/fonts/ifsym/ifsym.ps)、[BrushScript/pbsi 说明](https://mirrors.ctan.org/fonts/brushscr/README)、[Phaistos glyph 表](https://mirrors.ctan.org/fonts/archaic/phaistos/var/glyphTable.pdf) 与 [skull 包元数据](https://ctan.org/pkg/skull)：gensymb 完整实现 `\degree`、`\celsius`、`\perthousand`、`\micro`、`\ohm` 的文本/数学行为；eurosym 区分默认 generic 与 P783 `official` 的 `\euro` 轮廓，并覆盖 `\EUR{...}` 的金额位置/间距、bold/slanted 和字体替代；dingbat/ifsym 覆盖手册全部装饰、手势、天气、天文、计时等公开命令及参数；pbsi 实现 `\bsifamily` 的 BrushScript 文本选择；Phaistos 覆盖全部 `\PH...` 命令和 LPH 编码；`\skull` 是数学符号且字体只有一个实心骷髅 glyph。hieroglf 覆盖 `pmhg` 字体选择、转写输入、cartouche/数字等公开结构，若活动字符和可执行转写不能无损编辑则 Raw。
- **验证**：逐字体逐命令比较轮廓、编码、advance、上下偏移和文本/数学模式；euro 必须区分 generic 与 official，Phaistos/skull 不得用 emoji，hieroglf 不得转成普通 Unicode 象形字。中文、英文和中英混排段落逐项检查字体回退、行距、标点和断行；`latex-codec.js` 往返保留命令，局部文字编辑和 undo/redo 不破坏字体作用域。每套字体单独核查许可，不可用时保留 Raw 和明确诊断。

### 13. 把 mathtext、mathe 与 pbsifont 限定为版本化或文档所有的可执行语义

- **目标与覆盖**：P242 `mathtext`（无选项）；P312 `mathe`（无选项）；P963 `pbsifont`（无选项）。
- **代码范围与现状**：使用 `environment-definitions.mjs` 已有的递归 class/style 读取思路及 `packages.mjs` 的文档上下文，不建立按名字全局启用的“标准包”；当前没有这三个 provider。corpus 的 `mathe.sty` 是三套德文讲义自带的可执行样式，`pbsifont.sty` 来自 Hefferon 项目，均不是 CTAN 同名通用数学符号包。
- **XeLaTeX 参照与修复**：`mathtext` 当前没有可核验的 CTAN 规范手册；仅由 [历史 TeX 讨论](https://tug.org/mail-archives/fptex/1999-June/000374.html) 和 [TeX Live 历史提交](https://tug.org/pipermail/tex-live-commits/2016-June/000119.html) 可确认其用于数学模式中的西里尔文本及必须先于 `fontenc` 加载，不能据此虚构完整命令/字体合同。只有找到与 corpus 相同、许可清晰的源并用 XeLaTeX 固定版本对照后才支持；否则整段保持 Raw，此研究限制不得隐藏。P312 按实际文档拥有的 `mathe.sty` 解析其 `latexki`、babel、T1、AMS、stmaryrd、ntheorem、pstricks、mathtools、dsfont、hyperref 等副作用和宏定义，未建模的可执行展开保持 Raw，不全局注入这些宏。P963 依据 [上游 pbsifont.sty](https://gitlab.com/jim.hefferon/linear-algebra/-/raw/master/src/sty/pbsifont.sty)：预先由命令行定义的 `\pbsifont` 优先，包选项 `yes` 可启用 pbsi，无选项默认关闭并把 `\bsifamily` 设为 `\relax`；本行没有 `yes`，不得擅自视为启用，外部定义未知时也不得猜。
- **验证**：每个 corpus 文档绑定其真实 style 字节和前言，证明同名文件不会串用；mathtext 的加载顺序、P312 的宏/定理副作用、P963 的未定义外部开关、默认关闭和显式外部定义三类上下文分别比较 XeLaTeX 日志与 PDF。任何宏展开、活动字符或条件分支未完整支持时，导入导出仍逐字节相同且保持 Raw；不能为了“可编辑”而执行任意 TeX 或复制 corpus 源文件到仓库。

### 14. 完整实现 physics 的参数解析、星号、定界符和四个选项状态

- **目标与覆盖**：P558 `physics`（无选项）；P970 `physics`，选项原样为 `arrowdel`；P971 `physics`，选项原样为 `italicdiff`；P972 `physics`，选项原样为 `notrig`。
- **代码范围与现状**：在 `math-environments.mjs`、`math-node.js` 和专用布局描述中实现 physics 的完整公开文法，不能只添加几个导数符号；当前没有 physics provider，MathLive 对相似命令的接受会覆盖源语义，且现有 `xeMathOptions` 只处理 amsmath 积分上下限。
- **XeLaTeX 参照与修复**：以 [physics 手册](https://mirrors.ctan.org/macros/latex/contrib/physics/physics.pdf) 为命令全集，覆盖自动/手动 `\quantity`/`\qty` 与圆/方/花/角括号、绝对值、范数、evaluation bar、commutator/anticommutator、向量符号、运算符、quick quad text、普通/偏导数、微分、Dirac bra-ket、matrix/smallmatrix 及所有星号、可选参数和嵌套形式；保留包对同名命令的覆盖警告及 amsmath/xparse 依赖。P558 默认 `trig,uprightdiff,bolddel`；P970 `arrowdel` 把 `\vnabla` 改为带箭头的粗体 nabla，并影响 gradient/divergence/curl；P971 `italicdiff` 把微分 d 改为数学斜体并影响 `\dd`、`\dv`、偏导及相关形式；P972 `notrig` 禁止 trigbraces 重定义三角运算符，但不能删除普通算子。
- **验证**：按手册命令表逐项测每种定界符、星号、空/可选参数、嵌套和错误输入；导数比较阶数、混合偏导、微分间距，bra-ket 比较竖线自适应，矩阵比较所有定界符和 script size。四种选项分别断言 `\vnabla`、d 和 trig 的差异；中英文及混排 `\text`、向量名称和 quick quad text 检查字体。MathLive 不支持的精确形式必须 Raw，支持形式保留原参数并验证光标、选择、IME、undo/redo，不得保存为语义较弱的 Unicode 或通用分数。

### 15. 先完成 siunitx 默认核心文法、数字/单位解析和字体继承

- **目标与覆盖**：P086 `siunitx`（无选项）。先只实现当前固定参考版本的默认行为，为下一选项步骤建立基线。
- **代码范围与现状**：新增 siunitx 数字、单位、quantity、angle、complex、list/range/product 和表格对齐的解析/布局边界，并接入 `inline.mjs`、`math-environments.mjs` 和 `latex-codec.js`；当前固定 Unicode 的 degree/micro/ohm 不解析数字或单位，MathLive 也不能保存 `\SI`/`\si` 的语义。
- **XeLaTeX 参照与修复**：以 [siunitx 当前手册](https://mirrors.ctan.org/macros/latex/contrib/siunitx/siunitx.pdf) 和 [代码手册](https://mirrors.ctan.org/macros/latex/contrib/siunitx/siunitx-code.pdf) 为准，同时记录 corpus 可能来自 v2 的版本边界。完整覆盖 `\num`、`\ang`、`\qty`/`\quantity`、`\unit` 及 v2 `\SI`/`\SIlist`/`\SIrange` 等兼容接口、`\numlist`/`\numrange`、`\qtylist`/`\qtyrange`、`\numproduct`/`\qtyproduct`、complex 和 tabular `S` 列；实现符号、比较符、指数、不确定度、分组、输出小数点、前缀、幂、`\per`、qualifier、literal unit、文本/数学 mode 和公开 `\sisetup` 键的依赖。XeLaTeX/fontspec 下 micro、Ohm、degree、Celsius、Angstrom 的实际 Unicode/文本与数学回退按源码处理，不能一律换成当前 CJK 字体。
- **验证**：为数字每一类 token、每个标准 SI 前缀/基本与导出单位、二进制单位、每个命令可选参数建立表格；比较输出文字、字形、group separator、指数、单位乘积、负幂、基线和 `S` 列小数点坐标。中文、英文和中英混排分别测普通/粗体/斜体/等宽与 sans/serif 继承、行内/显示、长行断行。所有原始命令和 `\sisetup` 保源；仅在完整支持的范围内开放已有文本/公式编辑，并验证 undo/redo，其他键和未知单位 Raw。

### 16. 逐项实现八条 siunitx 选项行的 v2/v3 差异及组合顺序

- **目标与覆盖**：P203 `siunitx`，选项原样为 `binary-units=true`；P253 `siunitx`，选项原样为 `locale=DE,per=slash`；P330 `siunitx`，选项原样为 `binary-units = true`；P574 `siunitx`，选项原样为 `binary-units,group-separator={,}`；P1006 `siunitx`，选项原样为 `binary-units=true,detect-weight=true, detect-family=true`；P1007 `siunitx`，选项原样为 `locale=DE`；P1008 `siunitx`，选项原样为 `locale=DE,group-minimum-digits={3}`。P086 的无选项基线也要参与组合回归。
- **代码范围与现状**：只扩展上一部的 siunitx 选项状态机，不复制前言解析；必须原样区分 P203 与 P330 的空格、P574 的无值 `binary-units` 和分组逗号、P1006 第二项后的前导空格。当前 Lineae 虽能保留这些字符，但没有 siunitx 版本化语义。
- **XeLaTeX 参照与修复**：仍以上述 siunitx 手册及其 v2 release/emulation 为参照，按实际安装版本编译判定。v3 中 `binary-units` 是 removed option（只警告，不应当作 v2 加载配置）；v2 的 true/无值会在 begin document 加载 binary definitions。`locale=DE` 设置逗号小数、`\cdot` 指数乘积和 `\,` 单位间乘积；`group-minimum-digits={3}` 改分组阈值，`group-separator={,}` 将实际分组符设为逗号。v3 默认 `per-mode=power`，slash 对应 `per-mode=symbol`，但旧键 `per=slash` 不是可任意当作原生 v3 键的同义写法；必须保留 P253 在目标 v3 下的 unknown-key 诊断，或在使用真实 v2 release 时实现旧行为，不能静默“修正”源。v3 对 `detect-weight=true`/`detect-family=true` 的 deprecated 映射分别涉及 text series/family 的 reset 与 text-to-math 传播；v2 则是布尔检测。逐行按源码顺序组合，不能用排序后的键覆盖。
- **验证**：八行各自建立 v2 与当前 v3 的预期日志/PDF 矩阵，明确哪一行在哪版警告或报错；比较 binary unit 是否可用、123/1234/12345 的分组、逗号小数与逗号分组并存、slash 与负幂、粗体/sans 中英混排数字单位。任何版本不支持的行仍保源并显示真实能力限制，不得用无警告的成功预览掩盖 XeLaTeX 失败；局部设置、重复加载、option clash、源往返和 undo/redo 均覆盖。

### 17. 以 mhchem v4 的完整化学文法而非普通上下标实现 \ce 与 \pu

- **目标与覆盖**：P933 `mhchem`，选项原样为 `version=4`。
- **代码范围与现状**：在 `math-environments.mjs`、`inline.mjs` 和专用科学排版布局中实现 `\ce`/`\pu` 文法及源保护；当前 MathLive 会把化学式当普通数学，无法保留反应箭头、化学键、状态和电荷的区别。
- **XeLaTeX 参照与修复**：依据 [mhchem 手册](https://mirrors.ctan.org/macros/latex/contrib/mhchem/mhchem.pdf) 固定 version 4 文法，完整覆盖元素/基团、化学计量数、上下标、同位素、氧化态、正负电荷、括号/嵌套、状态符号、沉淀/气体、单双三键及共振形式、各类反应/平衡/可逆箭头及上下参数、`\ce` 的文本和数学模式、转义文本、字体微调和 `\pu` 的物理单位解析。文本模式负电荷的 en dash、空格和连字符规则按包实现，不能先交给通用数学 parser 再猜测。
- **验证**：按手册每类语法和边界错误建立编译样本，测同位素/电荷位置、键长、箭头长度和上下中英文标注、复杂分子换行、文本/数学字体与坐标；中文、英文和混排转义文本必须检查字体回退与间距。源中的空白、转义、括号、可选箭头参数逐项往返，局部编辑、光标/选择和 undo/redo 不改成普通 `_`/`^`；不支持或无效文法保持 Raw，不丢弃错误。

### 18. 让 hpstatement/rsphrase 保留语言、日期、变体和错误语义

- **目标与覆盖**：P470 `hpstatement`（无选项）；P865 `hpstatement`，选项原样为 `date=2021-01-01`；P993 `rsphrase`（无选项）。
- **代码范围与现状**：在文本命令 provider 和文档语言/包选项状态中实现 `\hpsetup`、`\hpnumber`、`\hpstatement`、`\rsnumber`、`\rsphrase`；`inline.mjs` 没有这类带双可选参数、状态和历史日期的命令，不能用静态短语表塞入普通文本。
- **XeLaTeX 参照与修复**：以 [mhchem bundle 手册及源入口](https://ctan.org/pkg/mhchem) 为准，hpstatement 的两个可选文本参数、mandatory statement ID、`.0`/`.1` 和嵌套 variant、enhancement、替换文本与当前语言均须保留；P470 使用默认不限日期，P865 把 `2021-01-01` 转为截止日，同一 ID 在引入/删除日期前后可选择不同文本。rsphrase 默认 `strict`，实现其可选参数和空参数的状态行为、严格/适配措辞、English/Danish/French/German/Italian/Spanish 及语言别名/旧德语警告。未知 ID、不支持语言和无短语必须保留 XeLaTeX 错误或警告，不得输出空白。短语文本的来源和许可与宏代码分开核查，不因公开可见就复制再分发。
- **验证**：选择日期边界前后的 H 语句、所有 variant 和自定义替换文本对照 PDF；R 语句逐语言、组合编号、连续空调用和 unknown-ID 比较。中文、英文和中英混排上下文检查短语实际语言的字体、断词、连字符和行距，不能误用中文断行规则。每次语言或日期改变后使旧结果失效；完整源往返、局部编辑与 undo/redo 不改变 ID/参数，未建模语句保持 Raw。

### 19. 按 Hefferon 的真实类定义恢复 display 与三种 tape 环境

- **目标与覆盖**：E080 `display`；E104 `tapesequencetable`；E151 `tapesequence`；E487 `tapesequencetable_withinstruction`。
- **代码范围与现状**：只在 `custom-environments.mjs`、`environment-definitions.mjs`、`blocks.mjs` 增加定义哈希/owner 验证和 source-backed 容器；当前 `custom-environments.mjs` 没有这些项，默认 Raw 是正确底线，`PACKAGE_ENVIRONMENTS` 也不能按名字全局放行。
- **XeLaTeX 参照与修复**：以 Hefferon 上游 [computing.cls](https://gitlab.com/jim.hefferon/toc/-/raw/master/src/computing.cls) 和 [contentmacros.sty](https://gitlab.com/jim.hefferon/toc/-/raw/master/src/contentmacros.sty) 及 corpus 的 `answers.cls` 为准。E080 在 `computing.cls`/`answers.cls` 中是 list 包装，不是标准 display math：`\if@fleqn` 时 `\leftmargin=\mathindent`，否则用零 margin 的居中 list，并保留两个类的间距差异及 `contentmacros.sty` 的另一定义。E151 包装 display 并把 `\arraystretch` 设为 2.25；E104 是 `tabular[t]{r|c}`，自动产生 `Step`/`Machine` 表头及 `\\[-1ex] \hline`；E487 是 `tabular[t]{r|cc}` 和 `Step`/`Machine`/`Instruction`。只有 owner 文件和 begin/end 定义精确匹配才赋予结构，其他文档中的同名 `display` 不合并。
- **验证**：分别编译 fleqn/非 fleqn、computing/answers/contentmacros 三个 owner 变体，比较 margin、居中、list glue、arraystretch、竖线、表头和 baseline；tape 表测空行、多行数学、长英文/中文/混排 Instruction 和跨页。源容器必须保留 begin/end、参数和内部 `\\`，支持的文本/公式编辑复用 article 路径且 undo/redo 还原整个来源；owner 不匹配或布局未覆盖时保持 Raw。

### 20. 按定义处理 grammar、displayedsteps 与 derivation 的 list/tabular 几何

- **目标与覆盖**：E141 `grammar`；E205 `derivation`；E401 `displayedsteps`。
- **代码范围与现状**：为 `custom-environments.mjs` 添加精确 owner/verifier，并在已有 list、tabular 和 source-backed container 中实现这些纯结构包装；当前未登记这些名字，不能将 `grammar` 猜成数学环境或将 `derivation` 猜成定理。
- **XeLaTeX 参照与修复**：E141/E401 以 Hefferon [grammar.sty](https://gitlab.com/jim.hefferon/toc/-/raw/master/src/grammar.sty) 为准：`grammar` 是 raggedright 加 2em left margin、负 item/list-paragraph indent 和指定 glue 的自定义 list，必须同时支持 `\synt`、`\str`、`\produces`、`\derives`、`\syntaxor`、`\othersyntax`；`displayedsteps` 是另一套 raggedright list，含 right margin/parsep 和 `\initialstep`，二者不可共用参数。E205 以 [Open Logic Project 上游](https://openlogicproject.org/) 及 corpus 的三个实际定义为准，均包装 `trivlist`+`\item`+三列 `@{}rll@{}` tabular；`open-logic-envs.sty` 与 `open-logic-book-envs.sty` 使用 `tabular[b]`，Enderton 版本省略 `[b]`，必须保留该 baseline 差别。
- **验证**：grammar 测产生式、替代分支、长中英文和混排、缩进及 ragged-right 断行；displayedsteps 测首步/后续步和段落间距；derivation 测三列、空列、长公式、多行及 `[b]`/无 `[b]` 的相对基线。逐项验证辅助命令不遗漏、源 begin/end 与内部参数往返、编辑/undo/redo 和 owner 不匹配 Raw；不得把 list 转成普通段落或把 tabular 转成空格对齐。

### 21. 将 cns 与 compres 绑定到各自共享计数器的 theorem 定义

- **目标与覆盖**：E339 `cns`；E340 `compres`。
- **代码范围与现状**：只使用 `environment-definitions.mjs` 已能解析的 `\newtheorem` shared-counter 信息和现有 theorem/source-backed 容器，在 `custom-environments.mjs` 加 owner 校验；当前没有这两个环境，Raw 默认不能变成按名字创建的标题。
- **XeLaTeX 参照与修复**：E339 在 corpus `arxiv-2611.23451/source/preamble.tex` 及其 [arXiv 文档记录](https://arxiv.org/abs/2611.23451) 中定义为 `\newtheorem{cns}[thm]{Construction}`，打印名固定为 Construction 并共享 `thm` 计数器；覆盖无标题、可选标题如 `[Relative Overcategory]`、label/ref 和正文。E340 在 `arxiv-2611.21506/source/gst_terao_1718.tex` 及其 [arXiv 文档记录](https://arxiv.org/abs/2611.21506) 中定义为 `\newtheorem{compres}[theorem]{Computational result}`，打印名固定为 Computational result 并共享 `theorem` 计数器，覆盖 label 与正文。`arxiv`/`arxiv_1` 重复副本不是新语义；不同文档的计数器名不能统一。
- **验证**：与前后同计数器定理一起编译，验证编号序列、可选标题标点、label/ref、分页和中文/英文/混排正文；两种 owner 文件互换时必须回退 Raw。保留可选标题中的括号/数学、label 位置和原始环境，复用现有定理文本/公式编辑并验证 transaction、undo/redo，不增加新 UI。

### 22. 对 MD、function、math-function、mymath 保留文档宏与可执行示例边界

- **目标与覆盖**：E184 `MD`；E186 `function`；E600 `math-function`；E749 `mymath`。
- **代码范围与现状**：扩展 `environment-definitions.mjs` 对文档类/version 和外部宏文件的识别，并在 `custom-environments.mjs` 登记结果；默认仍由 `blocks.mjs` 生成 Raw。不能把这些名字加入全局环境别名，也不能执行任意 TeX 来“预览”。
- **XeLaTeX 参照与修复**：E184 的 corpus owner 是 [seminar 手册](https://mirrors.ctan.org/macros/latex/contrib/seminar/doc/seminar-doc.pdf) 所对应文档的 `tvz-user.sty`，`\def\MD` 依赖 `\NotNested`、`\Ex`、活动 catcode、`\MainFont`/`\Main`，`\endMD` 又是 `\endEx`；这是可执行文档标记，未完整建模前始终 Raw，其他 arXiv 的 cyan bold `MARK:` 同名定义不得合并。E186 以 LaTeX3 [l3doc.dtx](https://raw.githubusercontent.com/latex3/latex3/main/l3kernel/l3doc.dtx) 为准，只对真实 l3doc/version 识别 mandatory comma-separated function names、`EXP`/`rEXP`/`TF`/`pTF`/`noTF`、added/updated/label 等版本化键及与 `syntax` 的配对；实际正文、可选形式、无参数示例、注释 `.dtx` 示例和 verbatim 必须区分，不能当数学函数。E600 以 PGF 上游 [pgfmanual-en-macros.tex](https://raw.githubusercontent.com/pgf-tikz/pgf/master/tex/latex/pgf/doc/pgfmanual-en-macros.tex) 为准：一个 mandatory signature，经 `\extractmathfunctionname` 提取名字，包装 `pgfmanualentry`，生成 hypertarget/index，内部可用 `\mathcommand`；只有完整 owner 与副作用可建模时才结构化，否则 Raw。E749 是 [tcolorbox 手册](https://mirrors.ctan.org/macros/latex/contrib/tcolorbox/tcolorbox.pdf) 文档 `dispExample` 内临时 `\newtcolorbox{mymath}{ams gather*,...}` 示例，必须同时保留定义和示例边界，不得全局注册或把代码与生成结果渲染两次。
- **验证**：E184 比较活动字符和嵌套示例的原始字节；E186 比较 mandatory/optional/no-argument/commented/verbatim 各变体及版本不支持键；E600 比较签名标题、`\mvar`、`\mathcommand`、列表缩进与索引副作用；E749 比较 `gather*`、颜色、tcolorbox 和 dispExample 的代码/结果边界。中文、英文和混排说明文字均检查；不能无损表示时只做 Raw 往返测试，不开放猜测性编辑，任何结构化编辑都必须 undo/redo 到完全相同源。

### 23. 完成跨包冲突、整文档发布与全矩阵验收，不以单项成功代替 XeLaTeX 对齐

- **目标与范围**：只整合前述 provider 和现有 ProseMirror/typesetting 发布边界；检查真实 corpus 代表文档及 article 对照，不新增其他功能或编辑 UI。
- **当前差距与修复**：`blocks.mjs` 的 `importBlock`/`importBlocks` 已能把未知环境和数学降为 Raw，`latex-codec.js` 能序列化 Raw/source-backed 节点，但单个命令成功不代表完整文档一致。需要把包版本、首次加载选项、字体合同、命令覆盖顺序和环境 owner 一起传给导入、编辑、排版；任何不完整语义优先 Raw。保留最后一个有效完整展示直到兼容替换就绪，数学编辑不得等待 TeX 才接受输入，过期渲染结果不得覆盖新源。
- **验证与覆盖**：机械核对本块恰好 70 个包行和 13 个环境行，所有无选项与带选项字符串逐字匹配；对每个 provider 的完整公开命令清单做覆盖审计，而非每包只挑一个例子。联合测试 mathalpha/stmaryrd/MnSymbol/physics/siunitx/mhchem 的加载顺序和冲突、字体缺失、延迟/失败/乱序渲染、快速连续编辑、长文档和中英混排。每篇代表文档先比较 XeLaTeX 日志和 PDF 的字体/glyph/坐标，再比较 Lineae；Raw 项必须逐字节导出，可编辑项测试文本、公式、光标、选择、IME、undo/redo，并确认未加载包时不会泄漏命令。运行相关既有测试和 `npm run build`，确认实际服务器加载更新后的 `apps/web/editor.mjs`；仍未取得 mathtext 完整权威合同、无合法字体度量或未支持的执行语义必须明确列限，不得宣称完全对齐。

## Agent 执行要求

- 严格按 1–23 顺序执行。每一步先复现该步最小差异并确认参考 XeLaTeX 版本，再修改该步列出的代码；该步的实现、聚焦回归、源往返、undo/redo 和 XeLaTeX/PDF 对照全部完成且无已知 BUG 后，才能进入下一步。不得以“后续步骤会处理”为由跳过当前项。
- 单任务不修改多余代码，不顺手重构无关模块，不增加编辑 UI，不修改 corpus 源文档，不把 Raw 默认改成猜测性结构。发现前置步骤缺陷时先回到所属边界修复并重跑受影响矩阵，不在后续层叠加补丁。
- 每包必须覆盖其公开 math alphabet、symbol、operator、delimiter、arrow、accent、cancellation、tensor、physics、siunitx、mhchem 文法及分配到的全部选项和交互；每个环境必须覆盖本方案列出的 owner 和变体。字体/glyph/advance/italic correction/math axis/rule/script/delimiter/baseline/坐标均与编译 XeLaTeX 比较，Unicode 相似、MathLive 能识别或最终截图相近都不算证据。
- 所有含文字路径都执行中文、英文和中英混排检查，尤其是 siunitx、hpstatement/rsphrase、mhchem、units/nicefrac 和文本符号；所有可编辑路径复用 article 已有 transaction/history，并检查源保留、光标、选择、IME 和 undo/redo。失败、缺字、未知/自定义/可执行语义保持 source-faithful Raw，不能静默丢语义。
- 在复制、转换或捆绑任何字体和短语数据前完成版权、许可证和归属核查；权利不清或需另行同意时停止该资产复用并保留 Raw。研究局限、未测平台/回退和未完成项必须如实报告。
- 每完成一个分块必须重新打开 `workflow.md` 阅读第 9–14 行，并核对本方案所有要求。完整执行相关测试、构建和实际 bundle 验证，不得省略流程、减少样本或把计划中的验证写成已经通过。
