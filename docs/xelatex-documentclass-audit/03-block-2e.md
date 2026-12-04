# 阶段 2、块 2E：图形、浮动体、标题与子图

本方案只覆盖工作分解中本块的 76 个宏包项与 46 个环境项。实现必须沿用 1F 已建立的 source-backed 容器、局部源码补丁和 Raw 保真边界，并消费 1E 的计数器、标签与引用结果；不得另造一套脱离源码的图片或引用模型。标准行为以 LaTeX2e、各宏包官方手册及 XeTeX 图形驱动为准，自定义环境以当前文档实际加载的类、宏包和本地定义为准。无法完整求值的宏、条件定义、外部写流或复合环境一律保留 Raw，不能按名称猜测。

## 逐步修复方案

1. **先建立文档作用域内的包选项和环境归属，再扩展现有解析器。** 在 `D:\code\Lineae\apps\web\latex\packages.mjs:6-67` 保留 `\usepackage` 的完整有序选项，不再让 `declaredPackages` 只返回包名、`resolvePackages` 仅按名称去重；记录声明位置、实际 XeLaTeX driver、重复加载及 option clash。在 `D:\code\Lineae\apps\web\latex\blocks.mjs:316-547` 的环境分派前，由当前 owner file 解析类、包和本地 `\newenvironment`、`\NewDocumentEnvironment`、`\newfloat` 等定义；未知定义继续走 Raw。包配置进入 source-backed AST，但不为这些配置增加 UI。权威依据为 [LaTeX2e 源码](https://ctan.org/pkg/latex)、[graphicx](https://ctan.org/pkg/graphicx)、[caption](https://ctan.org/pkg/caption)、[floatrow](https://ctan.org/pkg/floatrow) 和 [subfig](https://ctan.org/pkg/subfig) 手册。

   - **P008 `graphicx`（无选项）** 和 **P116 `graphics`（无选项）** 分开建模：前者启用 keyval 形式的 `\includegraphics`，后者保留 graphics 的经典接口；XeLaTeX 未显式选 driver 时选择 `xetex`，不能硬编码为 `pdftex`。依据 [grfguide](https://mirrors.nju.edu.cn/CTAN/macros/latex/required/graphics/grfguide.pdf) 与 [XeTeX graphics driver](https://ctan.org/pkg/xetex)。
   - **P196 `graphicx[pdftex]`**、**P300 `graphicx[pdftex,final]`**、**P466 `graphics[dvips]`**、**P858 `graphicx[dvips]`** 必须原样保留显式 driver；`final` 只覆盖 draft 行为，不把 `pdftex` 变成 `xetex`。若真实 XeLaTeX 日志证明该组合不能使用，导入与导出仍保真，结构化预览标为不受支持而非静默换 driver。依据同上 grfguide 的 driver 与 draft/final 章节。
   - **P467 `graphicx[draft]`** 不载入图像内容而保留图框和文件名的草案语义；**P857 `graphicx[demo]`** 使用演示占位矩形，二者都不能在导出时删除。所有无选项包也保留原始声明，导入—导出不得擅加 `pdftex`。

2. **把资源解析改为 XeLaTeX 路径和扩展名规则，复用项目资源层。** 修改范围限定在 `D:\code\Lineae\apps\web\src\editor\project-assets.js:14-18`、`D:\code\Lineae\apps\web\src\project\reference-paths.mjs:1-52` 与 `D:\code\Lineae\apps\web\latex\images.mjs:310-321`：从引用文件目录开始，依次应用 `\graphicspath`、当前文件相对路径、`\DeclareGraphicsExtensions` 顺序及 `\DeclareGraphicsRule` 类型规则；动态路径保留源码与 pending 状态。浏览器可解码格式和 XeTeX 可载入格式必须分别校验，缺图、歧义图和动态路径不得变成成功的 TeX 排版结果。依据 [grfguide 的路径、扩展名和 rule 章节](https://mirrors.nju.edu.cn/CTAN/macros/latex/required/graphics/grfguide.pdf)。

   - **P859 `grffile`（无选项）** 启用其扩展文件名处理，包括多空格、多点名称等兼容规则，但不能借此绕过真实文件存在性和 XeTeX driver 类型检查；路径原文始终用于导出。依据 [grffile 手册](https://ctan.org/pkg/grffile)。
   - **P146 `epsfig`（无选项）** 只作为旧 `\epsfig` 接口到 graphics 键的兼容层，按宏包映射处理，不把它当成另一种浮动环境；不支持的旧键保留 Raw。依据 [epsfig](https://ctan.org/pkg/epsfig)。
   - 测试覆盖无扩展名唯一命中、多候选歧义、显式扩展名优先、owner file 不在项目根目录、`\graphicspath` 多目录、空格与多点文件名、缺资源和导入后再导出。每项同时核对 XeLaTeX `.log` 的实际选中文件，不能只检查 DOM 图片是否出现。

3. **用一个 TeX box 几何层统一尺寸、裁剪和旋转，替换 CSS 视觉等价猜测。** 在 `D:\code\Lineae\apps\web\latex\images.mjs:224-307,469-570` 用花括号感知的 keyval 扫描替代 `raw.split(',')`/`split('=')`，完整保存 `width`、`height`、`totalheight`、`scale`、`keepaspectratio`、`angle`、`origin`、`trim`、`clip`、`viewport`、`bb` 及未知键。`D:\code\Lineae\apps\web\src\editor\image-node.js:590-718` 只负责把几何结果映射到 NodeView，不再用 CSS transform 的显示矩形冒充 TeX 的 width/height/depth、基线和旋转后 bbox。不能安全局部 patch 的键继续回退 Source/Raw，禁止整篇重写。依据 [grfguide](https://mirrors.nju.edu.cn/CTAN/macros/latex/required/graphics/grfguide.pdf)。

   - **P135 `adjustbox`（无选项）** 在共享盒几何层上支持其缩放、最大尺寸、trim/clip、valign、raise 等键；**E392 `adjustbox`** 是一般内容盒环境，不等于 `\includegraphics`，内部任意 TeX 内容未完整支持时保留 Raw。依据 [adjustbox 手册](https://ctan.org/pkg/adjustbox)。
   - **P465 `graphbox`（无选项）** 为 graphicx 增加对齐等键，键值进入同一有序 keyval AST，不能在序列化时丢弃 align 或其参数。依据 [graphbox 手册](https://ctan.org/pkg/graphbox)。
   - 尺寸计算严格区分自然尺寸、单轴缩放、双轴拉伸和 `keepaspectratio` 的等比缩放；`trim` 顺序为 left/bottom/right/top，`clip` 决定可见区域而非简单改变资源文件；`viewport`/`bb` 与 trim 不可混为同一字段。角度旋转同时更新盒基线、可见 bbox 和后续行距。
   - 对中文图内文字、英文图内文字和 CJK–Latin 混排图分别生成真实 XeLaTeX PDF；比较原图与旋转/裁剪后图像 bbox、基线、页号以及相邻正文行位置，DOM 截图只作辅助。

4. **建立 caption 公共段落模型，再逐项接入精确包选项。** 将 `D:\code\Lineae\apps\web\src\editor\caption-preview.js:19-118` 的纯文本/MathLive token 预览扩为可保存 inline 源码、标签、短标题、强制换行与段落参数的组件；`D:\code\Lineae\apps\web\pages.css:128-155,310-318` 仅保留宿主样式，不再以 flex 单行判断替代 TeX 的 `singlelinecheck`。`D:\code\Lineae\apps\web\latex\images.mjs:70-137` 和 `D:\code\Lineae\apps\web\latex\table-floats.mjs:33-196` 共用 caption spans，局部修改 caption、短标题、label 时只替换对应源码范围。所有选项的行为依据 [caption 官方手册](https://mirrors.pku.edu.cn/ctan/macros/latex/contrib/caption/caption.pdf)。

   - **P024 `caption`（无选项）** 使用类和包的默认 label、分隔符、skip、段落及 single-line 规则，不预填 article 以外的样式。
   - **P387 `caption[font=normal,labelfont=bf,labelsep=quad]`**：正文恢复正常字体，标签粗体，标签后插入 quad 空白。
   - **P388 `caption[font=small,labelfont=bf,labelsep=period,justification=centerlast]`**：小字号、粗体标签、句点分隔，多行段落末行居中。
   - **P389 `caption[font=small,labelfont=bf,labelsep=period,justification=justified,singlelinecheck=no]`**：小字号、粗体标签、句点分隔、两端对齐，并关闭单行特例。
   - **P390 `caption[font=small,labelfont=bf,labelsep=period,justification=raggedright,singlelinecheck=no]`**：相同标签设置下使用左对齐不齐右，且单行也走普通段落路径。
   - **P391 `caption[labelsep=newline]`**：标签与正文之间换行，不能把该换行折叠成普通空格。
   - **P737 `caption[font={small,color=lredblack},labelfont=bf,labelsep=period,singlelinecheck=no]`**：小字号并应用已定义的 `lredblack` 颜色，粗体标签、句点分隔、关闭单行特例；颜色未定义时保留配置并报告真实 TeX 错误，不猜颜色。
   - **P738 `caption[font=small,justification=centerlast]`**：小字号和末行居中，其余标签设置继承当前作用域。
   - **P739 `caption[font=small,labelfont=bf,labelsep=period,justification=justified,singlelinecheck=no]`**：与 P389 相同的排版语义仍作为独立原始声明保存，不去重改写用户导言区。
   - **P740 `caption[font=small,labelfont=bf,labelsep=period]`**：小字号、粗体标签、句点分隔，保留默认 singlelinecheck 与默认 justification。
   - **P741 `caption[font=small,labelfont=bf,labelsep=period,singlelinecheck=no]`**：仅额外关闭单行特例，不能从 P389/P739 继承它们局部文档中的 justification。
   - **P742 `caption[format=hang,font=bf]`**：悬挂格式，续行按标签宽度缩进，`font=bf` 作用于 caption 字体作用域。
   - **P743 `caption[labelfont={bf},textfont={it}]`**：标签粗体、正文斜体，花括号是 keyval 值的一部分，不能被逗号拆分器破坏。
   - **P744 `caption[labelfont=sl,font=small,width=0.9\textwidth]`**：标签斜体、小字号，caption 段落盒宽为当前 `\textwidth` 的 0.9 倍，而不是把图片宽度改成 90%。
   - **P220 `caption2[bf,footnotesize]`** 按旧 caption2 兼容接口解释粗体标签与 footnotesize 字号；若由新版 caption 的兼容模式接管，保留原包名和选项，不能导出为另一个包。依据 [caption2 历史包说明](https://ctan.org/pkg/caption2) 与 caption 手册的 compatibility 章节。
   - **P1053 `topcapt`（无选项）** 提供 `\topcaption`，显式实现标题置于对象顶部的间距和计数语义；不能靠交换 DOM 节点伪造 label/list 顺序。依据 [topcapt 手册](https://ctan.org/pkg/topcapt)。

5. **先统一主从计数器和列表项，再实现子图布局。** 扩展 `D:\code\Lineae\apps\web\latex\document-numbering.mjs:3-53`，让 figure/table、自定义类型、subfigure/subtable 及 continued float 都由同一计数器总线产生编号；修复 `D:\code\Lineae\apps\web\src\editor\image-node.js:189-278,654` 固定 `(a)` 的假设。`D:\code\Lineae\apps\web\src\editor\references.js:108-143` 只消费 1E 的真实 label/page/reference 结果。LOF/LOT 条目保存长标题、短标题、条目级别和页码，`\ref`、`\subref`、`\pageref`、`\listoffigures`、`\listoftables` 在浮动重排后重新收敛。依据 [subcaption](https://ctan.org/pkg/subcaption)、[subfig 手册](https://mirrors.pku.edu.cn/ctan/macros/latex/contrib/subfig/subfig.pdf) 和 [subfigure](https://ctan.org/pkg/subfigure)。

   - **P109 `subcaption`（无选项）** 与 **E222 `subfigure`** 配套：环境的可选垂直对齐和必填宽度决定子盒，`\subcaption` 同时影响子计数器、子引用及列表项；主 caption 与子 caption 的先后顺序保持源码语义。
   - **P087 `subfigure`（无选项）** 使用旧包的 `\subfigure` 命令和兼容性计数规则；**P1028 `subfigure[hang]`** 额外启用悬挂子标题。旧包不与 subcaption/subfig 合并成同名配置。
   - **P166 `subfig`（无选项）** 支持 `\subfloat`、`\subref`、主从 caption 及 continued float 的默认行为；**P577 `subfig[caption=false]`** 禁止它加载/配置 caption，因而不能擅自应用 caption 包键；**P578 `subfig[config=altsf]`** 必须解析实际 `altsf` 配置文件及其作用域，找不到或含不可求值宏时保留 Raw 配置。
   - **P1020 `subfig[format=default,justification=centerlast,labelfont=up,captionskip=5pt]`**：默认格式、末行居中、直立标签、标题间距 5pt。
   - **P1021 `subfig[format=hang]`**：子标题采用悬挂缩进，其他参数保持继承值。
   - **P1022 `subfig[justification=centerlast]`**：只改子标题段落末行居中。
   - **P1023 `subfig[justification=centerlast,captionskip=7pt,farskip=0pt]`**：末行居中，caption skip 为 7pt，对象远离 caption 一侧的 farskip 为 0pt。
   - **P1024 `subfig[justification=justified,font=rm]`**：子标题两端对齐并使用罗马字体族。
   - **P1025 `subfig[justification=raggedright,singlelinecheck=no,captionskip=7pt]`**：左对齐、关闭单行特例、caption skip 为 7pt。
   - **P1026 `subfig[labelfont=bf,textfont={sl,bf},lofdepth,lotdepth]`**：子标签粗体，子标题正文同时应用斜体和粗体，并允许子级条目进入 LOF/LOT；列表深度必须真实影响输出。
   - **P1027 `subfig[position=top,nearskip=10pt,lofdepth,lotdepth]`**：子 caption 位于对象顶部，近侧间距 10pt，同时启用子级 LOF/LOT 条目；position 改变的是盒序与 skip 方向，不只是 CSS align-self。
   - 子图解析不再用 `D:\code\Lineae\apps\web\latex\images.mjs:370-412` 的全局正则跨越嵌套环境；按平衡环境抽取对象、caption、label 和 separator。多个 `\hfill`、自定义间距、换行、空子图、续图及中英混排短标题均纳入回归。

6. **实现通用浮动类型声明和 `H`，但保留未知自定义环境。** 依据 [float 手册](https://ctan.org/pkg/float)、[newfloat 手册](https://ctan.org/pkg/newfloat) 和 [here 手册](https://ctan.org/pkg/here)，在 `D:\code\Lineae\apps\web\latex\table-floats.mjs:33-196` 抽出供 figure/table 共用的浮动描述，而不是复制另一套表格解析器。描述至少含类型名、placement、计数器、列表扩展名、caption 位置和源码 spans；无法求值的声明保留 Raw。

   - **P027 `float`（无选项）** 支持 `\newfloat`、`\floatstyle`、`\restylefloat`、`\floatplacement` 及非浮动 `H`；`H` 不是内核 `h` 的同义词，前者禁止进入 deferred queue。
   - **P547 `newfloat`（无选项）** 支持 `\DeclareFloatingEnvironment` 的类型、placement、文件扩展名及 within/name 等声明参数，声明顺序和与 caption 的集成保持有效。
   - **P862 `here`（无选项）** 的当前版本只是加载 float 的兼容壳，提供非浮动 `H`；导出仍保留 here 包名，不能擅自改写成 float。
   - 每个新类型独立决定计数器和列表文件；同名计数器或列表扩展名是有意的共享，不可仅凭环境名强制新建 figure/table 编号。

7. **在 1F 基线上补齐 LaTeX 输出例程，不再按文档流平移浮动体。** 主要修改 `D:\code\Lineae\apps\web\src\editor\typeset-pagination.js:732-971` 与 `D:\code\Lineae\apps\web\latex\typeset-layout.mjs:316-355`：为每页构造正文、top floats、正文文本、bottom floats 和 float page 区域；按源码顺序维护各类型 deferred queue，逐一尝试 `h/t/b/p` 和默认 fps。实现 `\topnumber`、`\bottomnumber`、`\totalnumber`、`\topfraction`、`\bottomfraction`、`\textfraction`、`\floatpagefraction`、各类 float separation 与栏高约束；`!` 只放宽手册规定的限制，不意味着“永远放这里”。放置失败保留队列，`\clearpage`、章节/文档结束按规则冲刷。权威依据为 [LaTeX2e 输出例程源码](https://ctan.org/pkg/latex) 与 [float 参数说明](https://ctan.org/pkg/float)。

   - 普通 figure/table 沿用 1F 的源码容器，不重复导入结构；本步只把它们接入队列、float page、计数器时刻和真实页码。caption 的计数与 label 绑定到实际浮动实例，而不是 DOM 首次遍历序号。
   - **P148 `floatpagestyle`（无选项）** 按手册把 `\floatpagestyle` 指定的 page style 应用于 float page，不能用普通正文页样式替代。CTAN 当前无独立包页，依据 [floatrow 官方手册的 floatpagestyle 说明](https://mirrors.nju.edu.cn/CTAN/macros/latex/contrib/floatrow/floatrow.pdf)。
   - 分页迭代必须同时稳定浮动位置、行盒、页码引用和 LOF/LOT 页码；检测到循环时保留最近稳定源码并报告未收敛，不通过无限增页掩盖错误。

8. **单列队列稳定后接双栏星号浮动及位置修正包。** 双栏页分别维护栏队列和跨栏队列，星号浮动按 LaTeX 输出例程跨页宽排版；不得把星号环境缩成当前栏。依据 [LaTeX2e](https://ctan.org/pkg/latex)、[stfloats](https://ctan.org/pkg/stfloats)、[dblfloatfix](https://ctan.org/pkg/dblfloatfix)、[dpfloat](https://ctan.org/pkg/dpfloat) 与 [fewerfloatpages](https://ctan.org/pkg/fewerfloatpages) 手册。

   - **P1013 `stfloats`（无选项）** 启用双栏底部跨栏浮动等修正，按加载顺序覆盖内核行为；只在内核基线通过后接入。
   - **P766 `dblfloatfix`（无选项）** 应用其双栏浮动位置和顺序修正，不与 stfloats 的效果简单相加；组合加载时以真实 XeLaTeX 对照为准。
   - **P787 `fewerfloatpages[trace]`** 使用较少 float page 的构造策略，`trace` 输出诊断而非视觉样式；预览可采用其放置结果，导出保留 trace，测试同时保存日志。
   - **P770 `dpfloat`（无选项）** 提供可置于两个浮动内的 `fullpage`/`leftfullpage` 整页内容环境，以组成左右相邻双页；`leftfullpage` 从偶数页开始并满足 facing 约束，不能把两个实例合并成一个普通 `p` 浮动。
   - **P324 `placeins`（无选项）** 实现 `\FloatBarrier`，冲刷屏障前应处理的浮动但不等同于无条件 clearpage；**P131 `placeins[section]`** 另在 section 边界自动插入屏障，并保留宏包对上述/下述 section 的处理规则。依据 [placeins 手册](https://ctan.org/pkg/placeins)。
   - 测试至少覆盖连续大图、top/bottom 数量耗尽、fraction 拒绝、`!`、float page、clearpage、屏障、双栏顶部/底部跨栏队列和引用页码二次收敛。

9. **把绕排实现为段落行盒约束，而非一个浮动 CSS 包装。** 在现有 `D:\code\Lineae\apps\web\latex\images.mjs:337-467` 与 `D:\code\Lineae\apps\web\src\editor\image-node.js` 的 wrap 数据上记录行数、左右/内外侧、overhang、宽度、垂直修正和是否允许移动；`D:\code\Lineae\apps\web\src\editor\typeset-pagination.js` 为每一段生成逐行可用宽度。权威依据为 [wrapfig](https://mirrors.nju.edu.cn/CTAN/macros/latex/contrib/wrapfig/wrapfig-doc.pdf)、[floatflt](https://ctan.org/pkg/floatflt)、[picins](https://ctan.org/pkg/picins) 和 [cutwin](https://ctan.org/pkg/cutwin)。

   - **P077 `wrapfig`（无选项）** 与 **E298 `wrapfigure`** 支持可选行数、位置、overhang 和宽度；小写/大写位置按手册决定是否允许移动，宽度 0pt 等特例不得被浏览器固有尺寸替代。
   - **P1066 `wrapfig[verbose]`** 只增加计算日志，不改变默认绕排几何；导出保留 verbose，测试检查日志且不把它当布局选项。
   - **E819 `wrapfloat`** 是 wrapfig 的通用 `{类型}{位置}{宽度}` 环境；类型必须由 float/wrapfig 的实际声明解析，可进入相应浮动类型与 caption 系统，未知类型 Raw。
   - **P791 `floatflt[vflt]`** 选择宏包默认的奇数页右侧、偶数页左侧；该选项与内部默认相同，但环境级 `r/l/p/v` 仍可覆盖。floating figure/table 的间距、绕排行数与 caption 不走 wrapfig 参数猜测。依据 [floatflt 官方 dtx](https://mirrors.tuna.tsinghua.edu.cn/CTAN/macros/latex/contrib/floatflt/floatflt.dtx)。
   - **P973 `picins`（无选项）** 的 `\parpic` 依段落形状和图片盒计算缩进，不能在缺少段落上下文时全局居中。
   - **P759 `cutwin`（无选项）** 是窗口/切口段落塑形，不是带 caption 的标准浮动；其 cut 行区间与左右窗口尺寸未知时保持 Raw。
   - 使用真实 XeLaTeX PDF 对比每一受影响正文的文本、行 bbox 和页号，图片左右缘及宽度误差小于 1px，相邻相对 baseline 误差小于 0.5px；另测绕排跨页、短段落、列表段落与多绕排相邻情形。

10. **区分盒旋转、旋转浮动和 PDF 页面旋转。** 共用第 3 步的旋转盒几何，但页面属性必须进入分页输出。依据 [rotating 手册](https://ctan.org/pkg/rotating)、[lscape](https://ctan.org/pkg/lscape) 和 [pdflscape](https://ctan.org/pkg/pdflscape)。

   - **P106 `rotating`（无选项）** 提供旋转盒和 sideways 浮动；**P182 `rotating[figuresright]`** 改变 sideways 浮动的朝向规则，不能只旋转预览而不更新 bbox；**P566 `rotating[chatter]`** 启用宏包诊断输出，布局保持同一选项体系。
   - **E254 `rotate`**、**E288 `turn`** 和 **E334 `sideways`** 都旋转内容盒，不自动创建 figure、不修改 PDF 纸张方向；角度与 origin 对基线和外部尺寸的影响必须一致。
   - **E304 `sidewaysfigure`**、**E409 `sidewaystable`** 是单栏旋转浮动，仍参与对应类型队列、编号和 LOF/LOT；**E439 `sidewaysfigure*`**、**E625 `sidewaystable*`** 是双栏跨栏形式，进入星号队列而非普通栏队列。
   - **P199 `lscape`（无选项）** 的 **E471 `landscape`** 在独立页面范围旋转内容并交换可用文本尺寸，不能仅旋转单张图；**P323 `pdflscape`（无选项）** 在同名环境上增加 PDF 页面旋转属性。E471 必须按实际加载包判断提供者，二者都未加载时 Raw/未定义错误，不能默认猜成 pdflscape。
   - PDF 对照需分别读取内容字形矩阵和页面 `/Rotate` 等属性；页面看似横置不足以证明 lscape 与 pdflscape 等价。

11. **实现 sidecap 的侧标题盒与奇偶页规则。** 修改 caption 公共布局而非 `D:\code\Lineae\apps\web\pages.css` 单纯加 margin。依据 [sidecap 官方手册](https://mirrors.cloud.tencent.com/CTAN/macros/latex/contrib/sidecap/sidecap.pdf)。

   - **P252 `sidecap`（无选项）** 提供默认侧标题布局；**E264 `SCfigure`** 与 **E351 `SCtable`** 分别保留 figure/table 计数和列表语义，对象与标题组成一个浮动盒。
   - **P1002 `sidecap[innercaption,ragged]`**：caption 位于靠正文内侧，`ragged` 依内外位置选择相应不齐边方向。
   - **P1003 `sidecap[margincaption,ragged,centerbody]`**：caption 放入页边距区域，采用 ragged 对齐，主体居中；必须检查可用 margin 宽度，不可覆盖正文。
   - **P1004 `sidecap[outercaption,raggedright]`**：caption 位于外侧，正文固定 raggedright，不随奇偶页改成 raggedleft。
   - **P1005 `sidecap[outercaption,wide,raggedright]`**：在外侧左不齐基础上启用 wide 宽度分配，允许对象/标题按手册伸入边距。
   - **E785 `SCfigure*`** 是双栏宽版本，侧标题和对象作为一个跨栏浮动计算；奇偶页 facing、内外侧与 caption 宽度均以最终页码复算。

12. **最后接入 floatrow 的组合布局，精确处理全部声明值。** floatrow 同时影响对象、caption、侧标题、脚注、子行和列表，故必须在 caption、子图和输出例程稳定后实现。修改范围限于公共 float AST、caption 布局与 `D:\code\Lineae\apps\web\pages.css:1675-1700` 的宿主呈现，不新建 UI。全部键依据 [floatrow 官方手册](https://mirrors.nju.edu.cn/CTAN/macros/latex/contrib/floatrow/floatrow.pdf)。

   - **P160 `floatrow`（无选项）** 提供默认 floatsetup；**E147 `floatrow`** 将多个对象组成一行并分配列宽，**E149 `subfloatrow`** 生成有子编号/子引用的一行，**E128 `captionbeside`** 与 **E538 `sidecaption`** 建立旁置 caption，四者均不另造计数器体系。
   - **P416 `floatrow[font=small,captionskip=5pt,footskip=.5\skip\footins,footnoterule=fullsize,floatrowsep=qquad,capbesidesep=quad,capbesideposition=inside,facing=yes,floatHaslist=yes,doublefloataswide=yes]`**：小字号、caption 间距 5pt、float foot 间距为 `\skip\footins` 的一半、全尺寸脚注规则、行分隔 qquad、侧标题分隔 quad、侧标题在内侧且随 facing 页奇偶变化；浮动类型进入相应列表，双栏浮动按 wide 处理。该 dimen 表达式不能用固定 px 代替。
   - **P792 `floatrow[font={small,sf},footskip=.5\skip\footins,footnoterule=limited,captionskip=5pt,margins=raggedright,objectset=raggedright,capbesidesep=qquad,floatrowsep=quad,capbesideposition=inside,facing=yes]`**：小号无衬线字体、半 footins 间距、limited 脚注规则、5pt caption 间距、边距和对象均左不齐、侧标题间距 qquad、行间距 quad、内侧且 facing。
   - **P793 `floatrow[font=small,captionskip=5pt,capbesideframe=yes]`**：小字号、5pt 标题间距并绘制 capbeside frame；frame 所占几何必须进入总盒尺寸。
   - **P794 `floatrow[font=small,footskip=.5\skip\footins,capbesidesep=quad,floatrowsep=quad]`**：小字号、半 footins 脚注间距、侧标题和行分隔均为 quad。
   - **P795 `floatrow[font=small,footskip=.65\skip\footins,capbesideposition=inside,footnoterule=limited,margins=centering,captionskip=5pt,facing=yes,capbesidesep=quad,floatrowsep=quad]`**：小字号、0.65 footins 间距、内侧侧标题、limited 脚注规则、居中边距、5pt caption 间距、facing、quad 侧标题与行分隔。
   - **P796 `floatrow[font=small,style=plaintop,captionskip=5pt]`**：小字号并采用 plaintop 样式，使 caption 位于对象上方，标题间距 5pt。
   - **P797 `floatrow[footskip=4pt,objectset=centering]`**：float foot 间距 4pt、对象居中；**P798 `floatrow[footskip=4pt,objectset=centering,capbesidesep=quad]`** 另外增加 quad 侧标题分隔，其余设置不从其他文档继承。
   - floatrow 对 wrapfig、rotating 和子图的集成只在对应基础语义已支持时组合；不支持的 `floatfoot`、复杂 frame 或动态 setup 保持 Raw。中文、英文和 CJK–Latin 混排 caption 必须分别验证侧盒换行、基线和页位置。

13. **按真实定义处理剩余自定义环境，建立“可证明才结构化”的登记测试。** 下列路径均为本块语料的真实定义来源；它们覆盖同名但不同义的风险。实现时在 owner file 作用域匹配完整定义，而不是把这些名字加入全局别名表。标准包行为仍引用前述官方手册，复合包依据 [tcolorbox](https://ctan.org/pkg/tcolorbox)、[TikZ](https://ctan.org/pkg/pgf)、[tufte-latex](https://ctan.org/pkg/tufte-latex) 和 [AASTeX](https://ctan.org/pkg/aastex)。

   - **E048 `efig`**、**E124 `nfig`**、**E150 `wfig`**、**E525 `mfig`** 在 `D:\jeffg\下载\lineae-corpus-535-20261119\data\books\github\clp3\latex\textbook\clp_boxes_theorems.sty:198-240` 分别是 lrbox、0.8/0.6/1.0/0.9 `\textwidth` minipage 与 center/TikZ node 的组合；它们不是标准 figure 浮动，TikZ/minipage 全链未支持前保持 Raw。**E484 `sfig`** 在 `D:\jeffg\下载\lineae-corpus-535-20261119\data\books\github\clp1\latex\textbook\clp_boxes_theorems.sty:125-140` 由 boxed-theorem 生成器定义为 0.8 文本宽、共享 `fig` 计数的盒环境，也不能改名成普通图片。
   - **E126 `myfig`** 是 `figure[h!t]` 加 tcolorbox frame/centering，**E261 `mywrapfig`** 是 `wrapfigure[#1]{r}{#2}` 加 tcolorbox frame，**E296 `mywrapfigsimp`** 是无 caption 的简化 wrapfigure 且忽略额外 HTML 尺寸参数；定义见 `D:\jeffg\下载\lineae-corpus-535-20261119\data\books\github\diffyqs\diffyqssetup.sty:324-350`。前两者只有 tcolorbox 与对应浮动均完整支持时才结构化，否则 Raw；第三者可在精确定义无损展开后复用 wrapfigure。
   - **E798 `tablehere`** 在 `D:\jeffg\下载\lineae-corpus-535-20261119\data\books\gitlab\hefferon-toc\src\computing.cls:1064-1067` 由 `\newfloat{tablehere}{H}{lof}` 声明，默认 H 且共享 LOF 文件，应按声明元数据处理。**E631 `tablefigure`** 与 **E144 `fig`** 在同文件 `1098-1128` 还会操作 theorem 计数器并在结束部分生成 caption/label；若 theorem 联动未建模，整体 Raw，不能只保留可见 caption。
   - **E215 `minimizetable`** 在 `D:\jeffg\下载\lineae-corpus-535-20261119\data\books\gitlab\hefferon-toc\src\contentmacros.sty:421-427` 仅设置 small、tabcolsep、arraystretch 并包装 tabular；它是行内表格而非浮动体，可在表格能力覆盖该列说明时结构化。
   - **E271 `gallery`** 在 `D:\jeffg\下载\lineae-corpus-535-20261119\data\paper\latex-examples\latex-examples-documents--gallery\gallery.tex:20-32` 只是 center 环境，`\galleryimage` 才是 adjustbox/includestandalone 组合；gallery 本身不编号、不进入 LOF，内部命令未支持时 Raw。
   - **E345 `graphics`** 在 `D:\jeffg\下载\lineae-corpus-535-20261119\data\books\github\beezer-fcla\latex\sections\TSS.tex:311` 附近是带标题/标识参数的 TikZ diagram 容器，与 graphics 宏包无关，保持 TikZ/Raw 归属。
   - **E341 `ctab`** 在 `D:\jeffg\下载\lineae-corpus-535-20261119\data\paper\ctan\ctan-amsthm\package\amscls\amsdtx.dtx:977-1006` 由 amsldoc 类定义为居中 trivlist 中的 tabular，并先用 `arrayargpatch` 处理活动 `|`；它是文档辅助表格而非浮动体，只有保留 catcode 修补和列表间距时才结构化，否则 Raw。依据 [amscls 官方源码](https://ctan.org/pkg/amscls)。
   - **E509 `ctabular`** 是 memoir 的可跨页连续表格，依据 `D:\jeffg\下载\lineae-corpus-535-20261119\data\paper\ctan\ctan-memoir\package\memoir\doc-src\memman.tex:20615-20714` 与 [memoir 官方手册](https://ctan.org/pkg/memoir)：可选 `l/c/r` 控制水平位置而非 tabular 的垂直对齐，默认居中；不自动重复表头，不能当作普通原子 tabular 或长表头模型。
   - **E521 `inlinetable`** 在 `D:\jeffg\下载\lineae-corpus-535-20261119\data\paper\ctan\ctan-biblatex\package\biblatex\doc\examples\80-style-reading.tex:20-22` 是 `trivlist`、footnotesize、item 的局部包装，不是浮动体；保留列表间距和内部 tabularx。
   - **E601 `maxwidth`** 在 `D:\jeffg\下载\lineae-corpus-535-20261119\data\books\github\openlogic\sty\open-logic.sty:37-40` 是 center 加 `adjustbox{max width=\textwidth}`，按最大宽度且只缩小不放大的盒规则处理。
   - **E527 `myfigure`** 在 `D:\jeffg\下载\lineae-corpus-535-20261119\data\paper\ctan\ctan-tcolorbox\package\tcolorbox\tcolorbox.doc.initoptions.tex:329-334` 是 `blend into=figures` 的 newtcolorbox，含 float=htb、capture=hbox、title 和 every float；完整 tcolorbox 混合浮动未实现前 Raw。
   - **E766 `picturebox`** 在 `D:\jeffg\下载\lineae-corpus-535-20261119\data\paper\ctan\ctan-tcolorbox\package\tcolorbox\tcolorbox.doc.skins.tex:1372-1382` 以 enhanced skin 的 overlay 按盒宽高插图并裁剪，正文叠在图上；不能简化为 documentImage。
   - **E655 `writefigure`** 在 `D:\jeffg\下载\lineae-corpus-535-20261119\data\paper\ctan\ctan-memoir\package\memoir\doc-src\memman.tex:26282-26294` 把环境内容写入外部 stream 并生成 begin/end figure；它是代码生成环境，必须 Raw，不能执行写文件或当作当前页浮动。
   - **E599 `marginfigure`** 在 `D:\jeffg\下载\lineae-corpus-535-20261119\data\paper\ctan\ctan-tufte-latex\package\tufte-latex\sample-handout.tex:141-165` 是 tufte margin 浮动，可带垂直 offset 和 caption/label；仅当类页边距与 margin float 均支持时结构化，否则 Raw。
   - **E691 `deluxetable*`** 与 **E795 `splitdeluxetable*`** 在 `D:\jeffg\下载\lineae-corpus-535-20261119\data\paper\ctan\ctan-aastex\package\aastex\aastex701-sample.tex:420-466` 使用 AASTeX 的 digitalasset、tablewidth、tablecaption、tablehead、startdata 等命令，后者还以列说明 `B` 指定拆分点；完整 AASTeX 语义未覆盖时均 Raw。
   - **E720 `graphicbytext`** 在 `D:\jeffg\下载\lineae-corpus-535-20261119\data\books\github\hefferon-linear-algebra\src\sty\present.sty:143-160` 是 beamer columns、savebox、带 valign=t 的图像和旁侧正文列组合；不是 figure 浮动，columns/savebox 未完整支持时 Raw。依据 [beamer 官方手册](https://ctan.org/pkg/beamer)。
   - **E539 `sidewaystextbox`** 与 **E485 `sidewaystextbox*`** 在 `D:\jeffg\下载\lineae-corpus-535-20261119\data\paper\ctan\ctan-floatrow\package\floatrow\fr-sample.tex:638-659,770-834` 是 floatrow/rotating 示例组合，可含 emptyfloatpage、side caption、ContinuedFloat 和 floatfoot；归属该复合定义，星号按示例宽形式处理，不能用普通 sidewaysfigure 代替。
   - 登记测试逐个实例断言三种结果之一：完整结构化并局部可编辑、保留可识别外层但内部 opaque、或完整 Raw。任何解析失败不得丢 begin/end、参数、注释、label 或环境正文。

14. **用真实 XeLaTeX 固定点验收，保留 article 现有编辑能力。** 先扩充 `D:\code\Lineae\tests\figures.test.mjs`、`D:\code\Lineae\tests\table-floats.test.mjs`、`D:\code\Lineae\tests\table-float-attrs.test.mjs` 和 `D:\code\Lineae\tests\caption-preview.test.mjs` 的单元覆盖，再复用 `D:\code\Lineae\tests\source-figures.cjs`、`D:\code\Lineae\tests\image-layout-browser.cjs`、`D:\code\Lineae\tests\table-caption-lifecycle-browser.cjs` 的浏览器生命周期；`D:\code\Lineae\tests\fixtures\academic-figures.json` 只能作为既有 fixture，另加覆盖本块全部键与放置情形的真实语料子集。不得把 `D:\code\Lineae\apps\web\editor.mjs` bundle 当作源文件修改。

   - **局部编辑链**：caption、短标题、label、placement、includegraphics 键、图形路径和子图内容经 `D:\code\Lineae\apps\web\src\editor\source-sync.js:31-36,76-97,247-255` 与 `D:\code\Lineae\apps\web\src\editor\latex-codec.js:121-247` 只补丁对应 span；无关导言、注释、空行和复杂正文逐字节不变。失败时回退 Raw/Source，禁止 canonical 重写整篇。
   - **固定点链**：对每个样例执行导入、导出、再导入，比较 AST、可编辑属性和第二次导出；再修改一个属性重复整条链。undo/redo、图片替换、表格行编辑、caption DOM 身份和 article 现有单图/表格编辑测试不得回退。Raw 样例则要求两次导出均与原始源码一致。
   - **PDF 几何链**：同一源码用真实 XeLaTeX 编译，不以 LuaLaTeX 代替；从 PDF 提取每行文本、字形/行 bbox、baseline、图像和浮动体 bbox、页号及页面旋转属性。中文、英文、CJK–Latin 混排分别覆盖普通 caption、长/短 caption、单行与多行、子 caption、侧 caption、图中文字和 LOF/LOT；xeCJK glue、标点禁则、Latin 断词和数学 inline 均参与比较。
   - **放置收敛链**：比较 figure/table 页位置、top/bottom/p 区域、星号跨栏页、deferred queue 冲刷、wrap 行盒以及引用和列表页码；复用 `D:\code\Lineae\tests\compare-wrap-pdf.mjs` 的正文文本/页号一致、宽度与左缘 `<1px`、相对 baseline `<0.5px`、float bounds 各分量 `<1px` 门槛。caption 行数和换行点也必须一致，不能只比较截图观感。
   - **顺序门禁**：资源与盒几何通过后才验 caption；caption 和计数器通过后才验子图/列表；单栏队列通过后才验双栏与修正包；绕排、旋转、sidecap、floatrow 各自通过后才验复合自定义环境。任何一步失败都回到对应窄模块修复，不以跳过 PDF、删除困难 fixture 或放宽阈值完成本块。

## Agent 执行要求

- 每个子任务都必须运行其单元、浏览器、局部源码和真实 XeLaTeX PDF 验证；确认无 bug、无既有回归后才能进入下一步。
- 不做本方案以外的额外修改，不增加 UI，不修改 LuaLaTeX，不增加无关依赖、抽象或配置。
- 完整执行大型导入—导出—再导入、局部编辑、单双栏浮动队列及中英混排 PDF 流程，不缩水、不抽样替代全量门槛。
- 本块每个阶段结束后及最终收尾时重读 `D:\code\Lineae\docs\xelatex-documentclass-audit\workflow.md`，重新核对范围与验收约束。
