# 块3D：盒子、边框与着色内容块

## 逐步修复方案

### 1. 建立宏包选项、库加载和环境提供者的完整事实层

**目标**

先把18个宏包声明及其原始选项转换为可审计的提供者信息，再开放任何盒子结构。保留选项顺序、空格、大小写和宏表达式；区分核心包、可选库、手册本地样式以及只提供命令的包。环境名只有在当前文档实际加载的包、类或本地定义能够拥有它时才有效，不能由名称相似度授予语义。

**权威行为与样本证据**

- 以 [framed手册](https://mirrors.sjtug.sjtu.edu.cn/ctan/macros/latex/contrib/framed/framed.pdf)、[mdframed手册](https://mirrors.sjtug.sjtu.edu.cn/ctan/macros/latex/contrib/mdframed/mdframed.pdf)、[stackengine手册](https://mirrors.sjtug.sjtu.edu.cn/ctan/macros/latex/contrib/stackengine/stackengine.pdf)、[tcolorbox手册](https://mirrors.sjtug.sjtu.edu.cn/ctan/macros/latex/contrib/tcolorbox/tcolorbox.pdf)、[fancybox上游源码](https://mirrors.sjtug.sjtu.edu.cn/ctan/macros/latex/contrib/fancybox/fancybox.sty)、[ascmac手册](https://mirrors.sjtug.sjtu.edu.cn/ctan/macros/latex/contrib/ascmac/ascmac.pdf) 和 [xcoffins手册](https://mirrors.sjtug.sjtu.edu.cn/ctan/macros/latex/contrib/l3experimental/xcoffins.pdf) 为标准行为依据；最终仍以同一 TeX Live 版本的真实 XeLaTeX 编译结果为准。
- `tcolorbox` 的库选项不是可互换的别名。`most` 在所查手册中排除 minted、documentation 和 xparse；`many` 只列入手册指定的六个库；`poster`、`listings`、`skins`、`raster`、`magazine` 分别选择不同能力。
- `mdframed` 的 `framemethod` 接受手册规定的 default/tex/latex/none/0、tikz/pgf/1、pstricks/ps/postscript/2 等别名，但不能据此把任意宏值当成字面方法。语料 `mdframed.dtx` 在不同生成示例中分别把 `\Loadedframemethod` 定义为 `default`、`TikZ`、`PSTricks` 或 `tikz`，必须读取当前项目的实际值。
- `stackengine` 和 `xcoffins` 在本块只有命令语义，没有被分配的标准环境；不得为了让清单“全部支持”而虚构环境。`fancybox` 也不拥有本块后述两个 memoir  boxed-verbatim 环境。
- `tcolorbox.doc.s_main` 与 `tcolorbox.doc.s_snippet` 是 tcolorbox 手册的本地样式模块，不是可脱离手册任意套用的公共盒子库。外部资料仅用于行为研究，不复制其实现；任何后续代码复用都须另做许可审查。

**当前源码对照**

`apps/web/latex/packages.mjs:53-69` 的 `readOptionList` 已能保留原始选项切片并进行分组感知的逗号解析；`apps/web/latex/environment-definitions.mjs:20-27` 却只把核心 `tcolorbox`/`tcolorbox*` 登记为本块相关包环境，`:347-371` 虽读取 `\tcolorboxenvironment`、`\newtcolorbox` 和 `\renewtcolorbox`，但没有把库选项转成渲染能力。`apps/web/latex/colors.mjs:81-100` 目前仅把 tcolorbox 当作启用 xcolor 表达式的依据，并不等于已经实现 skin、边框或裁剪。当前差距是事实元数据和能力门禁，而不是缺少一套按名字猜测的渲染器。

`apps/web/src/ui/native-tex-preview.mjs:1-40` 当前接入 rtex/LuaLaTeX 管线，`apps/web/src/typesetting/engine-profile.mjs:9-44` 也只给 XeLaTeX 声明浏览器布局、把原生最终编译交给 LuaLaTeX；Lineae 没有可复用的原生 XeLaTeX→XDV→xdvipdfmx 路径。因此本块所有“Raw+编译”统一表示“应用内保持 source-faithful Raw，真实 XeLaTeX 只在明确受信任的隔离测试目录中作为外部参考/oracle 运行”。外部 PDF、XDV 和日志只是测试证据，不进入产品预览、发布或导出；浏览器结构化结果始终非权威。不得把外部参考成功称为 Lineae 原生编译成功，也不得以隐含的 4D 后端或未授权进程填补此边界。

**代码修改范围**

- 仅扩展 `apps/web/latex/environment-definitions.mjs` 的包/选项到环境能力映射，记录库集合、定义来源、参数形态、逐字捕获、写文件、外部编译和内部实现标记。
- 仅在 `apps/web/latex/packages.mjs` 复用现有选项读取结果补充语义视图，不改写 `optionsRaw`，不规范化原始顺序；在 `apps/web/latex/colors.mjs` 只补充实际加载关系所需的颜色上下文，不在此处画盒子。
- 新增 `tests/box-environment-ownership.test.mjs`，并扩展 `tests/environment-definitions.test.mjs` 的同名定义、包未加载、库未加载和本地样式夹具；真实 XeLaTeX 只由这些隔离测试显式启动，输出限测试临时目录，不修改 `native-tex-preview.mjs`、桌面进程/IPC 或产品执行策略。

**18个宏包逐项覆盖与处置**

| ID | 宏包 | 原始选项 | 标准 XeLaTeX 行为、当前差距与计划处置 |
|---|---|---|---|
| P052 | `framed` | — | 提供可跨页的 frame/shade/leftbar 系列；当前没有对应结构化容器。第3步仅对定义、颜色、几何和分页均可验证的普通正文/数学子集结构化，其余 Raw+编译。 |
| P093 | `tcolorbox` | — | 无库选项时只拥有核心能力；当前仅被登记为包提供者，没有盒子排版。第5步建立核心白名单，不能由 `most` 的行为反填此行。 |
| P154 | `tcolorbox` | `most` | 加载手册列出的广泛库集合但不是无限制的“全部”；当前未区分库。保留 `most`，逐项按实际库和已验证子集分派，未建模能力 Raw+编译。 |
| P243 | `mdframed` | `framemethod=\Loadedframemethod` | 值是宏表达式而非方法名；当前没有值解析或方法门禁。原样保存表达式，仅在当前定义可静态且唯一解析时选择对应方法，否则 Raw+编译。 |
| P255 | `stackengine` | — | 提供短/长堆叠命令；短堆叠保持固定项目间距，长堆叠保持固定基线间距，锚点保留基线。当前无本块环境实现，本块不虚构环境，也不把堆叠宽度猜成普通段落宽度。 |
| P256 | `tcolorbox` | `poster` | 选择 poster 库，盒子作为 TikZ 命名节点放置；当前没有 poster 坐标模型。保留库身份，poster 系列按第8步 Raw+编译边界处理。 |
| P290 | `fancybox` | — | 上游提供框架变体、盒装内容和灵活 verbatim 机制，但不定义本块的 `boxedverbatim`/`fboxverbatim`。当前无本块结构化环境；不得把 memoir 环境错误归给此包。 |
| P313 | `mdframed` | — | 默认方法、默认间距和自动分页由包决定；当前没有 mdframed 结构。第4步实现可证明的默认子集，不能用其他行的圆角和间距作为默认。 |
| P535 | `mdframed` | `roundcorner=5pt, skipabove=10pt, skipbelow=10pt` | 圆角是长度，两个 skip 是盒外垂直间距，不等于内边距或分段 skip；当前未建模。逐字保留三个选项，按实际方法验证圆角与外部间距。 |
| P645 | `ascmac` | — | 提供 `itembox` 等手册定义的环境，`itembox` 带可选对齐和必选标题；当前没有 ascmac 提供者。第10步先解决与 tcolorbox 手册同名 `itembox` 的归属，再决定结构化或 Raw。 |
| P926 | `mdframed` | `framemethod=tikz` | 明确选择 TikZ 绘制方法；当前没有方法分派。只有所用手绘路径、线型和分页均能由结构化路径准确表达时才开放，否则 Raw+真实 XeLaTeX。 |
| P927 | `mdframed` | `framemethod=tikz,xcolor=true` | 同时选择 TikZ 方法并请求 xcolor；手册说明 xcolor 已加载时给定选项可被忽略，不能重复加载或改写选项。当前只具备有限颜色上下文，须按首次加载状态验证。 |
| P1032 | `tcolorbox` | `listings` | 选择 listings 库，涉及正文写入 listing 文件再输入/排版；当前没有该执行语义。第6步保留精确 Raw 边界并用隔离编译验证，不伪造文件结果。 |
| P1033 | `tcolorbox` | `many` | 选择 skins、breakable、raster、hooks、theorems、fitting，而非 `most` 的同义词；当前未记录这些能力。各环境仍按第5至第9步的具体门禁处理。 |
| P1034 | `tcolorbox` | `skins,raster,magazine` | 三个独立库分别影响皮肤、栅格和盒数组；当前未区分。保持顺序和拼写，raster 交第7步，magazine 交第8步，skin 不自动获得结构。 |
| P1035 | `tcolorbox.doc.s_main` | — | 手册本地文档样式，含 `boxTcbKey` 等文档键环境；当前没有本地包语义。只按实际样式定义识别文档标记，不注册成公共盒子环境。 |
| P1036 | `tcolorbox.doc.s_snippet` | — | 手册本地样式会写入并输入 preamble 片段，并声明若干带编号或 listing 的盒子；当前没有文件和计数器语义。按实际定义分派，执行效果只用真实编译验证。 |
| P1067 | `xcoffins` | — | 当前上游属于 l3experimental；coffin 保存内容、尺寸、poles 和动态 handles，join 可扩展或保留父包围盒。当前无对应环境，本块不虚构环境支持。 |

**验证**

- 对18行分别做声明解析和导入—导出固定点测试，断言选项字节、顺序、重复项、注释和宏表达式不变；特别检查 `framemethod=\Loadedframemethod` 不被改写为 `tikz`。
- 建立包未加载、库未加载、本地重定义和同名不同提供者反例；不能读取本地样式时，相关环境必须 Raw 且字节不变。
- 用真实 XeLaTeX 日志核对库加载、首次 xcolor 加载和 method 选择，不以浏览器颜色或节点类型作为 TeX 行为证据。

### 2. 复用 source-backed 容器建立唯一的盒子编辑与编译回退边界

**目标**

为后续可支持环境建立一个共享的、可从权威 `.tex` 重建的内部表示：完整保存 begin/end、参数、选项和受保护片段，只对能够由现有段落、文字、行内/展示数学及其他已支持节点无损表示的正文开放富文本。盒子外观、内容编辑、分页和外部 XeLaTeX 参考验证必须绑定同一份源，不增加第二文档模型、撤销栈、产品编译会话或盒子编辑 UI。

**权威行为与样本证据**

framed、mdframed 和 tcolorbox 都不是“给 div 加 border”即可表达的 HTML 容器。TeX 的内容宽度、基线、height/depth、内外间距、框线、标题、上/下部分、分页首段/中段/末段以及浮动或 TikZ 上下文会共同改变输出。编译 XeLaTeX 是最终视觉依据；浏览器结构化视图只有在文本、字形、坐标、基线、分页和路径均可核对时才可声称对齐。

**当前源码对照**

`apps/web/latex/text-environments.mjs:19-22` 已要求新增环境复用同一 source-backed patch 格式；`apps/web/latex/blocks.mjs:1793-1807` 的 opaque 分支把未知环境保留为 Raw 并隔离周围正文，`:1886-1895` 也对非法结构及专用导入失败回退 `rawNode`。`apps/web/src/editor/latex-codec.js:353-356` 已通过 `serializeTextEnvironment(...) ?? node.attrs.environmentSource.source` 序列化 `environmentSource`，`apps/web/src/editor/source-sync.js:25-28` 已明确富文本只是权威源码投影，`apps/web/src/editor/native-text/containers.mjs:51-56` 已能发现这类容器的正文范围。应扩展这些路径，而不是新建平行盒子系统。

**代码修改范围**

- 在 `apps/web/latex/text-environments.mjs` 增加内部盒子描述和严格准入函数，在 `apps/web/latex/blocks.mjs` 只接入该函数；保存原始源区间、参数区间、可编辑正文区间和 protected Raw 子节点。
- 在 `apps/web/src/main.js` 扩展现有 blockquote/environmentSource 节点的属性和 DOM 标记，继续复用 ProseMirror transaction、selection、history 和 source-faithful Raw 展示；不增加控件，也不把外部 oracle PDF 接入该展示。
- 在 `apps/web/src/editor/latex-codec.js`、`apps/web/src/editor/source-sync.js` 复用局部补丁序列化，编辑后必须重新导入并核对节点和原文区间；不能验证时拒绝该富文本补丁并保留源。
- 在 `apps/web/src/editor/environment-layout.mjs` 和 `apps/web/src/editor/typeset-pagination.js` 只消费经过验证的盒子几何/分页数据；没有完整数据时不输出近似“已对齐”状态。
- 新增 `tests/text-box-container.test.mjs`、`tests/text-box-roundtrip.test.mjs` 和 `tests/fixtures/xelatex-3d/shared/`。

**结构化准入不变量**

- 提供者、实际定义、参数数量、库选项和每个使用中的键都已知；任何一个未知键若会影响外观或正文捕获，整个受影响环境 Raw。
- 未编辑导入—导出字节完全相等；编辑只替换获得所有权的正文区间，不触碰选项、注释、标题参数、`\tcblower`、verbatim 或文件边界。
- 普通正文可含受保护的 Raw 子块，前提是该子块不改变外层捕获语义；逐字、全局存储、外部化和内部 TikZ scope 不允许拆成普通富文本。
- Raw+编译表示“应用内源保真 Raw，外部隔离测试以真实 XeLaTeX 为视觉参考”，不是模拟执行或产品编译成功。外部参考失败或陈旧只更新测试证据，不改变应用 Raw 或最后有效的非权威结构化展示；不得用近似浏览器图或外部 oracle PDF 冒充当前原生结果。

**验证**

- 用同一最小盒子分别放入中文、英文和中英混排正文及行内/展示数学，核对 CJK/拉丁字形、标点挤压、空格、换行、基线、盒宽和分页；再测试长段落跨页。
- 在支持的正文内测试输入、退格、选区、IME、数学编辑、撤销/重做和离开环境；确认 article 已有行为在 book、memoir、KOMA-Script 及其他实际类上下文中不被全局禁用。
- 对畸形边界、未知命令、嵌套不支持环境和偏移漂移断言整环境或相应受保护块 Raw，周围 article 正文仍可编辑。

### 3. 实现 framed 的 shaded、shaded* 与 leftbar 可验证子集

**目标**

在 framed 实际加载且没有本地重定义时，支持普通正文/数学的阴影背景和左边条；准确保留 `\FrameRule`、`\FrameSep`、`\OuterFrameSep`、`\FrameCommand` 以及跨页首/中/末段差异。不能表达的重定义、浮动/脚注/marginpar 丢失风险、多栏分页交互或复杂装饰保持 Raw+编译。

**权威行为与样本证据**

依据 [framed手册](https://mirrors.sjtug.sjtu.edu.cn/ctan/macros/latex/contrib/framed/framed.pdf)：`framed` 是可跨页的 `\fbox` 类区域，框边位于页边距；`shaded` 通过 `\colorbox{shadecolor}` 着色，阴影会伸入边距，而 `shaded*` 将阴影边缘放在页边距；`leftbar` 在左边距绘制粗竖线。`\MakeFramed` 和 first/middle/last frame command 决定分段输出，不能将三个环境折叠成同一 CSS 背景。手册还明确列出浮动、脚注、边注、页眉项以及 multicol/页面平衡的限制。

**当前源码对照**

当前 `PACKAGE_ENVIRONMENTS` 没有 framed，`TEXT_ENVIRONMENTS` 没有这三个环境；`colorContext` 可求值部分颜色，却没有 `shadecolor` 到盒子背景的完整生命周期。现状 Raw 是安全基线，但不能把“颜色可求值”误当成 framed 已支持。

**代码修改范围**

- 在 `apps/web/latex/environment-definitions.mjs` 登记 framed 提供者和相关声明状态，在 `apps/web/latex/text-environments.mjs` 增加三个环境的共享导入配置。
- 新增 `apps/web/latex/framed-box.mjs`，只负责 framed 参数、颜色和首/中/末段几何；在 `apps/web/src/editor/environment-layout.mjs`、`typeset-pagination.js` 消费该结果。
- 新增 `tests/framed-environments.test.mjs`、`tests/framed-environments-pdf.test.mjs` 及对应 `tests/fixtures/xelatex-3d/framed/`。

**逐项覆盖与处置**

| ID | 环境 | 标准行为与计划处置 |
|---|---|---|
| E245 | `shaded` | framed 拥有、`shadecolor` 可解析且正文/分页可验证时结构化；同名本地定义或 TikZ 文档中的其他拥有者必须按实际定义处理，不能套用 framed。 |
| E596 | `leftbar` | 只建立粗竖线、缩进和跨页段的模型；普通正文/数学可编辑，任何自定义 FrameCommand 或无法对齐的分页 Raw+编译。 |
| E623 | `shaded*` | 保留星号并单独实现与 `shaded` 不同的边缘位置；禁止去掉星号后复用非星形输出。 |

**验证**

- 对三种环境分别比较原始与重建 XeLaTeX PDF 的背景/规则路径、文本坐标、页边距、跨页首中末段和颜色；`shaded` 与 `shaded*` 必须有一组能显示边缘差异的对照。
- 中文、英文、中英混排分别覆盖短行、自动换行、标点、数学、页尾拆分；检查左边条不会挤错正文基线或改变中英文字距。
- 编辑正文和公式后验证源码固定点、单次撤销、重做及未编辑选项字节不变；重定义和未知颜色样本必须保持 Raw。

### 4. 实现 mdframed 默认/TikZ 方法的可证明核心，并保留 PSTricks 边界

**目标**

支持 mdframed 普通正文/数学的可验证子集，严格区分盒外 `skipabove`/`skipbelow`、内边距、split skip、框线和圆角；根据解析后的 framemethod 选择实现。浮动或 minipage 中自动 `nobreak`、复杂单线/多线样式、PSTricks 阴影和无法准确复现的 TikZ 路径保持 Raw+编译。

**权威行为与样本证据**

[mdframed手册](https://mirrors.sjtug.sjtu.edu.cn/ctan/macros/latex/contrib/mdframed/mdframed.pdf) 定义了自动跨页 `mdframed` 环境及局部 key-value 选项。default 方法支持一条线，TikZ/PSTricks 方法才提供更丰富的 inner/middle/outer line；`roundcorner` 是长度，`skipabove`/`skipbelow` 是外部垂直间距。跨页部分有不同 first/middle/last 边框，浮动/minipage 上下文会自动禁止拆分。PSTricks 在 XeLaTeX 下还依赖实际驱动链，不能用浏览器阴影冒充。

**当前源码对照**

Lineae 当前没有 mdframed 提供者、选项求值或跨页边框模型；`xeLengthSp` 和颜色上下文只能提供基础量值，不能证明圆角、阴影和方法别名正确。`custom-environments.mjs` 的真实定义优先原则应继续作为 `myshadowbox` 的门槛。

**代码修改范围**

- 新增 `apps/web/latex/mdframed-box.mjs` 处理方法别名、宏值解析结果、几何和准入；在 `environment-definitions.mjs`、`text-environments.mjs` 登记并调用。
- 在 `apps/web/src/editor/environment-layout.mjs` 和 `typeset-pagination.js` 增加 mdframed 几何/分段消费，不修改通用段落算法。
- 在 `apps/web/latex/custom-environments.mjs` 只登记经实际 owner 验证的 `myshadowbox` Raw 结果。
- 新增 `tests/mdframed-environments.test.mjs`、`tests/mdframed-environments-pdf.test.mjs` 和 `tests/fixtures/xelatex-3d/mdframed/`。

**逐项覆盖与处置**

| ID | 环境 | 标准行为与计划处置 |
|---|---|---|
| E231 | `mdframed` | 包拥有且所有使用中的选项属于已验证子集时结构化；分别覆盖默认、宏解析、圆角/外部间距、TikZ 和 TikZ+xcolor，未知或 PSTricks 选项 Raw+编译。 |
| E752 | `myshadowbox` | 语料实际来自 mdframed 的 PSTricks 示例并带 shadow 选项，不是 tcolorbox 环境；保留整个环境 Raw+真实 XeLaTeX，不用 tcolorbox skin 或 CSS 阴影替代。 |

**验证**

- 对五种分配到的包选项形态分别编译，核对方法选择、盒外间距、内边距、圆角半径、规则粗细、分段边框和 xcolor 首次加载行为。
- 中文、英文、中英混排正文各含多段、数学和跨页样本；比较多字体基线、行距、框内换行、页间拆分及 `nobreak` 上下文。
- 验证正文/数学编辑、选区、IME、撤销/重做和源往返；`myshadowbox` 只接受真实编译结果，且编辑其 Raw 源码不改变其他正文。

### 5. 支持核心 tcolorbox 与定义可验证的声明盒子

**目标**

实现核心 `tcolorbox` 的普通正文/数学子集，包括可选参数、上下部分和可求值的核心几何/颜色键；再让实际 `\newtcolorbox` 声明复用同一路径。自动编号、cleveref/zref-clever 标签、特殊 number format 或任何增强 skin 只有在对应语义完整时才可结构化，否则 Raw+编译。

**权威行为与样本证据**

[tcolorbox手册](https://mirrors.sjtug.sjtu.edu.cn/ctan/macros/latex/contrib/tcolorbox/tcolorbox.pdf) 规定核心环境接受可选 options，正文可由 `\tcblower` 分成 upper/lower；`\newtcolorbox` 的参数和初始化选项会影响每个实例。手册不同章节的 `mybox` 有普通、enhanced、fitting、beamer、listing 和不同参数数量的多种定义，因此它不是一个标准环境。`pabox`、`pabox2`、`phbox` 和 `mybluebox` 还涉及计数器、标签类型或自定义编号格式，不能只画外框。

**当前源码对照**

`environment-definitions.mjs:359-371` 已保存 new/renew tcolorbox 的来源和参数，但 `text-environments.mjs` 没有核心盒子导入器；`custom-environments.mjs:93-100` 对 `myfigure`、`picturebox` 保持 Raw 是正确的保守先例。`document-numbering` 能处理既有定理/引用，却没有这些手册盒子的声明规则，不能默认编号已正确。

**代码修改范围**

- 新增 `apps/web/latex/tcolorbox-core.mjs`，只解析核心语法和经逐项 PDF 验证的白名单键；在 `environment-definitions.mjs` 补充库门禁，在 `text-environments.mjs` 接入 source-backed upper/lower 区间。
- 在 `apps/web/src/main.js`、`latex-codec.js`、`source-sync.js` 仅扩展现有环境节点以保存 options、声明参数和 `\tcblower` 的原始字节；标题等未开放参数继续受保护。
- 在 `apps/web/latex/document-numbering.mjs`、`counter-profile.mjs` 只添加由实际声明证明的编号/标签规则；无法证明时阻止结构化而非显示猜测编号。
- 新增 `tests/tcolorbox-core.test.mjs`、`tests/tcolorbox-declarations.test.mjs`、`tests/tcolorbox-core-pdf.test.mjs` 和对应 fixtures。

**逐项覆盖与处置**

| ID | 环境 | 标准行为与计划处置 |
|---|---|---|
| E046 | `tcolorbox` | 核心包/库拥有且键、正文、上下部分和分页均属于已验证子集时结构化；遇到未建模 skin、hook、overlay、外部化或逐字内容则 Raw+编译。 |
| E132 | `mybox` | 没有唯一标准含义；逐一读取当前文档的实际定义和参数，只在它完全落入核心白名单时复用核心路径，其余定义 Raw+编译，禁止全局别名。 |
| E476 | `pabox` | tcolorbox snippet 样式与 zref-clever 文档存在不同定义，含节相对编号或 label type；按 owner 和声明验证，编号/引用未完整建模的定义 Raw+编译。 |
| E743 | `mybluebox` | 手册定义含自动节相对编号和 cleveref 名称；只有核心外观、计数器和引用同时通过才结构化，否则 Raw+编译。 |
| E763 | `pabox2` | 与另一个 `pabox` 共享计数器但使用不同 label type；保留独立名字和标签语义，不能用普通 `pabox` 替代。 |
| E765 | `phbox` | 手册 snippet 样式中的自动编号盒子带自定义 freestyle number format；编号格式未精确实现前 Raw+编译。 |

**验证**

- 核心键逐个建立最小 XeLaTeX 对照，覆盖宽度、内外间距、框线、背景/文字颜色、标题、upper/lower、空正文和跨页；未列入白名单的键必须 Raw。
- 对每个自定义声明使用“原定义匹配”和“同名定义改变”成对测试，并核对编号、标签类型、引用文本及源代码定义不被重写。
- 中文、英文、中英混排分别放入 upper、lower 和可编辑标题子集，加入数学和长段落，比较字形、标点、换行、基线和分页；编辑后检查撤销/重做和局部补丁。

### 6. 明确 listing、fitting 与 externalization 的 Raw+编译及信任边界

**目标**

准确保留需要逐字捕获、临时/listing 文件、迭代字体拟合或外部编译的环境，不把正文导入普通富文本，不在应用内静默写文件或启用 shell escape。真实 XeLaTeX 只在受控测试目录显式执行以验证标准行为；产品保持明确的 Raw 源或非权威结构化预览，外部参考 PDF 不作为应用内编译结果展示。

**权威行为与样本证据**

依据 [tcolorbox手册的 listings、fitting、external 章节](https://mirrors.sjtug.sjtu.edu.cn/ctan/macros/latex/contrib/tcolorbox/tcolorbox.pdf) 及上游 `tcblistingscore.code.tex`、`tcbmagazine.code.tex`：`tcblisting` 将正文写入 listing 文件后输入/排版，`tcboutputlisting` 只保存正文供以后使用；`tcbexternal` 和由 `\newtcbexternalizetcolorbox` 生成的 `extcolorbox` 写 snippet、外部编译并包含 PDF，真正外部编译要求 `-shell-escape`。编号盒、交叉引用盒和 breakable 盒有手册规定的外部化限制。`fitting` 是手册本地 `\newtcolorbox`，依赖固定尺寸和迭代字体拟合，不是全局标准环境；`mycbox` 来自 `\newtcblisting`。

**当前源码对照**

现有 `codeListing`/`listingSource` 能服务普通代码环境，但不能证明 tcolorbox 的 catcode、写文件、输入顺序和生成 PDF 语义；Raw 节点能保源，却没有理由据此宣称 listing 或 external 已执行。生产路径不得为了预览自动开启 shell escape。

**代码修改范围**

- 仅在 `apps/web/latex/environment-definitions.mjs` 记录捕获/文件/外部化/拟合能力和实际声明，在 `apps/web/latex/blocks.mjs` 明确将这些形态保留为 Raw。
- 在 `apps/web/latex/custom-environments.mjs` 登记 `fitting`、`mycbox` 的 owner-file 校验和 Raw 原因；不修改编译器权限，不新增执行按钮或状态 UI。
- 新增 `tests/tcolorbox-execution-boundaries.test.mjs` 与隔离的 `tests/fixtures/xelatex-3d/execution/`；真实外部编译只存在于测试命令且显式记录参数。

**逐项覆盖与处置**

| ID | 环境 | 标准行为与计划处置 |
|---|---|---|
| E160 | `tcblisting` | 正文写 listing 文件并输入/排版；整个环境 Raw+编译，不能当普通段落或直接等同于 `lstlisting`。 |
| E376 | `tcboutputlisting` | 只保存正文到配置的 listing 文件，本身不证明产生可见 listing；Raw+编译并核对文件副作用。 |
| E442 | `tcbexternal` | 标记内容供外部编译并包含生成结果；Raw+可信编译，应用不得隐式 shell escape。 |
| E518 | `extcolorbox` | 由声明生成的 externalized tcolorbox，参数含名称及盒子选项；按实际声明 Raw+编译，禁止伪造生成 PDF。 |
| E519 | `fitting` | 手册本地固定尺寸、迭代 fit 盒子；定义匹配仍因拟合/尺寸语义保持 Raw+编译。 |
| E744 | `mycbox` | `tcolorbox.doc.s_snippet` 中的 `\newtcblisting` 环境，具有 listing/file 语义；不是普通彩色正文盒，Raw+编译。 |

**验证**

- 在隔离目录用真实 XeLaTeX 比较 listing 文件字节、输入顺序、生成 snippet/PDF、交叉引用和最终 PDF；无 shell escape 时必须观察到预期失败/回退，不能报告执行成功。
- 逐字样本覆盖空格、Tab、反斜杠、 `%`、`#`、中文、英文、中英混排和 UTF-8 字节；fitting 样本另用三种文字检查固定高度、字体大小和溢出。
- 验证 Raw 源码编辑、撤销/重做和周边正文/数学编辑；确认任何浏览器编辑都不会触发外部命令或改写未授权项目文件。

### 7. 对简单 raster 建立受限结构，对 TikZ clipping 保持 Raw+编译

**目标**

只在所有子盒、列宽、行距和分页都属于可验证子集时，结构化普通 raster/itemize 及其 boxed 包装；复杂对齐、跨页、嵌套或未知键整体 Raw。四个 clipping 环境是 TikZ scope/path 操作，不作为普通正文容器开放。

**权威行为与样本证据**

[tcolorbox手册 raster 和 skins 章节](https://mirrors.sjtug.sjtu.edu.cn/ctan/macros/latex/contrib/tcolorbox/tcolorbox.pdf) 规定：`tcbraster[options]` 排列所包含盒子，`tcbitemize[options]` 是以 `\tcbitem` 分隔的特例；`tcboxedraster[raster options]{box options}` 与 `tcboxeditemize` 在内层 raster/itemize 外再包一个 tcolorbox。`tcbclipinterior`、`tcbclipframe`、`tcbinvclipframe`、`tcbcliptitle` 分别建立相对 interior、frame、frame 外侧或 title 路径的 TikZ 裁剪 scope，不是四种背景色。

**当前源码对照**

当前没有 raster 子项区间、raster 几何或内外盒组合模型，也没有 TikZ 路径裁剪实现。`environmentSource` 可保护子块，但不能因此推断栅格已支持；TikZ 相关工作必须遵守真实编译和路径保真边界。

**代码修改范围**

- 新增 `apps/web/latex/tcolorbox-raster.mjs`，只解析简单 raster、`\tcbitem` 和 boxed 包装的源区间；在 `text-environments.mjs`、`blocks.mjs` 接入，任何子项不受支持时返回整环境 Raw。
- 在 `apps/web/src/editor/environment-layout.mjs`、`typeset-pagination.js` 只增加已证明的栅格度量；不为 clipping 写 CSS 近似。
- 在 `environment-definitions.mjs` 将四个 clipping 名称标为库提供的 TikZ scope，并明确 Raw。
- 新增 `tests/tcolorbox-raster.test.mjs`、`tests/tcolorbox-raster-pdf.test.mjs` 与 clipping fixtures。

**逐项覆盖与处置**

| ID | 环境 | 标准行为与计划处置 |
|---|---|---|
| E159 | `tcbitemize` | 仅在 `\tcbitem` 边界、每项核心盒子和栅格几何全部可验证时结构化；否则 Raw+编译。 |
| E229 | `tcbraster` | 简单普通盒子栅格可进入受限结构；不等宽、高度平衡、复杂跨页或未知栅格键 Raw+编译。 |
| E490 | `tcboxedraster` | 精确保留 raster options 与 box options 两组参数；只有内外层同时受支持才结构化。 |
| E802 | `tcboxeditemize` | 保留外层盒与内层 `\tcbitem` 语义，不能序列化成普通 itemize；未完整验证时 Raw+编译。 |
| E353 | `tcbclipinterior` | interior 路径 TikZ clipping scope；Raw+真实编译。 |
| E362 | `tcbclipframe` | frame 路径 TikZ clipping scope；Raw+真实编译。 |
| E443 | `tcbinvclipframe` | frame 外侧的反向 clipping scope；不能与正向 frame clip 互换，Raw+真实编译。 |
| E541 | `tcbcliptitle` | title 路径 clipping scope；Raw+真实编译。 |

**验证**

- raster 用不同列数、空项、长项、嵌套数学、页尾和内外盒参数对照真实 PDF 的列边界、行高、基线和分页；一个失败子项不得导致其他子项被错误重写。
- 四种 clipping 分别比较 PDF 路径和可见区域，特别验证反向裁剪；不能用最终截图相似代替路径/坐标核对。
- 所有可编辑栅格项及编译回退样本均含中文、英文、中英混排和数学；验证局部编辑、撤销/重做、源码固定点与 Raw 降级。

### 8. 保留 poster、posterboxenv、magazine 盒数组和内部 coverage 的执行语义

**目标**

本块不为绝对定位 poster、临时文件捕获、全局盒数组或内部覆盖环境伪造结构化编辑。完整源保留并依靠真实 XeLaTeX 得到位置、节点、数组检索和 coverage 输出；周围普通文章文字和公式继续可编辑。

**权威行为与样本证据**

[tcolorbox手册 poster/magazine 章节](https://mirrors.sjtug.sjtu.edu.cn/ctan/macros/latex/contrib/tcolorbox/tcolorbox.pdf) 和上游 `tcbposter.code.tex` 表明：`tcbposter` 创建 TikZ picture，poster box 是命名节点；`posterboxenv[options]{placement}` 是 `\posterbox` 的环境形式，正文可含 verbatim，内部使用临时文件捕获。`boxarraystore{name}` 将捕获内容全局追加到命名盒数组，之后由检索命令输出，类似全局 `lrbox`，不是“立即显示的盒子”。`tcbposter@coverage` 初始是内部空环境，`coverage` 会把它重定义为增强外层 tcolorbox，`no coverage` 又恢复空包装；它不是公共编辑环境。

**当前源码对照**

当前没有 TikZ poster 坐标、节点依赖、临时捕获、全局数组或 coverage 重定义模型。仅把名称加入 `PACKAGE_ENVIRONMENTS` 会错误地把执行语义变成普通容器，因此这些名称应有显式 Raw 事实记录而不是结构支持。

**代码修改范围**

- 在 `apps/web/latex/environment-definitions.mjs` 记录 poster/magazine 库、环境参数、临时捕获、全局存储和内部标记；在 `blocks.mjs` 保持整环境 Raw。
- 在 `apps/web/latex/custom-environments.mjs` 只对实际内部定义做证据校验，不将 `tcbposter@coverage` 暴露成公共容器。
- 新增 `tests/tcolorbox-poster-magazine.test.mjs` 和 `tests/fixtures/xelatex-3d/poster-magazine/`，不修改生产编译执行策略。

**逐项覆盖与处置**

| ID | 环境 | 标准行为与计划处置 |
|---|---|---|
| E203 | `tcbposter` | TikZ picture 与命名节点绝对放置；Raw+编译，不能用普通文档流或 CSS 网格替代。 |
| E240 | `posterboxenv` | posterbox 的环境形式，带 placement 且可捕获 verbatim；Raw+编译并保留参数和正文。 |
| E398 | `boxarraystore` | 全局追加命名盒数组、之后检索输出；Raw+编译，不能在当前位置虚构可见正文。 |
| E803 | `tcbposter@coverage` | 含 `@` 的内部实现环境，随 coverage/no coverage 改变定义；始终作为内部 Raw 边界，不注册公共编辑语义。 |

**验证**

- 用真实 XeLaTeX 比较 poster 节点坐标、尺寸、跨栏行列放置、命名节点依赖、`sequence` 的部分盒放置、coverage 开关、盒数组追加顺序和后续检索结果；核对临时文件而非只看最终截图。`tcbposter` 是单页绝对定位容器，另加跨页长内容负例，证明它不会像普通栅格或 breakable 盒一样自动流向后续页面。
- poster 文本、verbatim 捕获和盒数组内容分别包含中文、英文、中英混排与数学，检查字体、基线和节点测量。
- 断言这些环境导入—导出字节不变，Raw 编辑可撤销，且其前后的普通正文/公式仍使用现有编辑路径。

### 9. 按真实手册定义处理增强 skin、目录示例和文档键环境

**目标**

把一次性增强皮肤、复杂 TikZ 路径和文档标记与核心盒子分开。它们在本块保持 Raw+编译，除非未来另有完整 TikZ/分页实现；不能因为名字含 box 或定义来自 tcolorbox 手册就开放普通正文结构。

**权威行为与样本证据**

[tcolorbox手册](https://mirrors.sjtug.sjtu.edu.cn/ctan/macros/latex/contrib/tcolorbox/tcolorbox.pdf) 及实际上游文档源显示：`testbox` 使用 gradient、shadow、borderline、underlay、watermark 和 clipped finish；`flipbox` 使用 enhanced skin 与 flip title；`mygreenbox` 使用 enhanced borderlines 和扩大几何；`myblock` 是 breakable beamer skin 且带必选标题；`freebox` 为 unbroken/first/middle/last 分别写 TikZ 路径并加水印；`rainbow` 是 breakable text-marker skin 和渐变框。`boxTcbKey` 则由 `tcolorbox.doc.s_main` 的 `\tcbmakedocSubKey{boxTcbKey}{tcb/boxtitle}` 生成，是文档键标记而非通用盒子。

**当前源码对照**

`custom-environments.mjs` 目前没有这些 3D 条目，未知定义会 Raw，这是安全现状；但不能只按名称加入 `structured` 映射。现有颜色求值和核心盒子路径均不覆盖 TikZ finish、路径、皮肤目录或文档索引副作用。

**代码修改范围**

- 仅在 `apps/web/latex/custom-environments.mjs` 增加带 ownerFile、定义特征和 Raw 原因的审计项，在 `environment-definitions.mjs` 提供必要的手册本地库身份。
- 不修改通用 TikZ、颜色或分页模块；不为这些条目新增 UI 或渲染器。
- 新增 `tests/tcolorbox-custom-raw.test.mjs` 和 `tests/fixtures/xelatex-3d/custom-skins/`，每个名称都加入同名异义反例。

**逐项覆盖与处置**

| ID | 环境 | 标准行为与计划处置 |
|---|---|---|
| E315 | `testbox` | 手册 technical 章节的本地增强盒，含多层绘制和裁剪；Raw+编译。 |
| E453 | `boxTcbKey` | 手册主样式生成的 box-title 键文档标记；保留文档语义，Raw+编译，不当彩色正文盒。 |
| E586 | `freebox` | 高度定制的 breakable 盒，首/中/末/不分页路径和水印各异；Raw+编译。 |
| E716 | `flipbox` | enhanced skin 与翻转标题组合；Raw+编译。 |
| E742 | `myblock` | breakable beamer skin 且带必选标题；Raw+编译，不丢失标题参数。 |
| E746 | `mygreenbox` | enhanced borderlines 与放大几何；Raw+编译，不能只用绿色边框近似。 |
| E781 | `rainbow` | 本地 breakable text-marker skin 和渐变路径；Raw+编译。 |

**验证**

- 分别编译每个真实上游定义，比较框线路径、渐变、阴影、标题位置、水印、文档键输出和分页首中末段；一个皮肤的通过不能证明另一个皮肤。
- 在正文、标题和可分页长文本中分别放中文、英文、中英混排与数学，检查基线、换行、字体拟合和裁剪。
- 对所有条目验证真实定义匹配、定义改变即 Raw、源往返和 Raw 编辑撤销；不将文档索引/键标记副作用伪造成正文文本。

### 10. 修复 ascmac、memoir、floatrow、KOMA-Script、thmtools 与项目自定义环境的归属和回退

**目标**

处理剩余17个环境时以其真实提供者为依据。复用现有浮动、定理和 framed 组合只在完整语义已验证时开放；本块不新增通用自定义浮动、shadethm/thmbox、ascmac 或 TikZ 引语模型，因此相应复杂组合保持 Raw+编译。特别防止把 float 当文本盒、把 memoir verbatim 归给 fancybox，或把 ascmac 与 tcolorbox 的 `itembox` 合并。

**权威行为与样本证据**

- [ascmac手册](https://mirrors.sjtug.sjtu.edu.cn/ctan/macros/latex/contrib/ascmac/ascmac.pdf) 的 `itembox` 接受 `[l]` 等可选对齐和必选标题，建立在 screen 类盒装机制上；tcolorbox technical 文档另有同名本地 tcolorbox，二者无共同标准定义。
- [memoir手册](https://mirrors.sjtug.sjtu.edu.cn/ctan/macros/latex/contrib/memoir/memman.pdf) 规定 `qframe` 用于 quotation/adjustwidth 等缩进上下文的贴合边框；`fboxverbatim` 给不可分页逐字内容加紧密框架，`boxedverbatim` 允许分页并有规则、钩子和行号。memoir `memsty.sty` 还组合出 `shadecode`、`shadefigure` 和 `shadetable`。
- [floatrow手册](https://mirrors.sjtug.sjtu.edu.cn/ctan/macros/latex/contrib/floatrow/floatrow.pdf) 与上游 `frsample04.tex` 表明 `textbox` 来自 `\DeclareNewFloatType`，`textbox*` 是其宽/星形浮动形式，不是普通框。[KOMA-Script手册](https://mirrors.sjtug.sjtu.edu.cn/ctan/macros/latex/contrib/koma-script/doc/scrguide-en.pdf) 的 `remarkbox` 是带计数器、placement 和列表文件的自定义浮动示例；`QuellcodeRahmen` 是 `addmargin*`、minipage 与水平规则的本地组合。
- [thmtools手册](https://mirrors.sjtug.sjtu.edu.cn/ctan/macros/latex/contrib/thmtools/doc/thmtools-manual.pdf) 明确给出 `BoxI`/`BoxII` 的 `\declaretheorem[shaded=...]` 以及 `boxtheorem L`、`boxtheorem M`、`boxtheorem S` 的 `thmbox=L/M/S` 声明；环境名中的空格是真实名称。它们还依赖 shadethm/thmbox，不是普通 tcolorbox。
- `shadequote` 没有独立 CTAN 标准语义；[LaTeX-examples 上游项目](https://github.com/MartinThoma/LaTeX-examples) 的 `documents/bachelor-proposal/mystyle.sty` 定义其可选作者对齐 `[l]`、必选作者参数，并组合 `snugshade`、`quote`、TikZ 开/闭引号和作者格式。只按该实际项目定义验证。

**当前源码对照**

`environment-definitions.mjs` 已能收集部分 float/theorem 声明，`blocks.mjs:129-137` 只让非 opaque 的字面浮动声明进入既有类型集合；这并不表示任意正文浮动已可导入。现有 `theoremBlock` 可编辑普通定理正文，却没有 shadethm/thmbox 外观；`TEXT_ENVIRONMENTS` 没有 ascmac、memoir 这些组合环境。应保留现有真实定义优先和 Raw 回退，不用全局名称表绕过它。

**代码修改范围**

- 在 `apps/web/latex/environment-definitions.mjs` 只补充本步实际声明的识别和名称保真；在 `custom-environments.mjs` 登记 ownerFile、参数、组合链和 Raw 结果。
- `qframe` 若进入结构化，仅复用第3步 `framed-box.mjs` 和 `text-environments.mjs`，增加 quotation/list 上下文的宽度校准；不在本步实现其他新渲染器。
- 对现有 theorem/float 导入器只在 `apps/web/latex/blocks.mjs` 增加防止误接管的 Raw 门禁；不扩展 `theorem.mjs`、图片或表格模型去猜测本步复杂组合。
- 新增 `tests/box-other-providers.test.mjs`、`tests/box-other-providers-pdf.test.mjs` 和 `tests/fixtures/xelatex-3d/other-providers/`。

**逐项覆盖与处置**

| ID | 环境 | 标准行为与计划处置 |
|---|---|---|
| E273 | `remarkbox` | KOMA-Script/tocbasic 示例自定义浮动，含计数器、placement 和 list 文件；本块整环境 Raw+编译，只验证不被当作普通盒子。 |
| E312 | `shadefigure` | memoir `memsty.sty` 的 figure + centering + shaded 组合；浮动与阴影组合未完整建模，Raw+编译。 |
| E316 | `textbox*` | floatrow 样本声明的星形/宽浮动；保留星号，Raw+编译，不改写成 `textbox` 或普通框架。 |
| E325 | `textbox` | `\DeclareNewFloatType{textbox}{...}` 创建的浮动；Raw+编译，不能按名称当文本容器。 |
| E346 | `itembox` | ascmac 拥有时保留可选对齐和必选标题并 Raw+编译；若实际 owner 是 tcolorbox 手册本地定义，则只能走第5步的声明门禁，二者禁止串用。 |
| E375 | `shadetable` | memoir `memsty.sty` 的 table + centering + shaded 组合；Raw+编译。 |
| E562 | `boxedverbatim` | memoir 的可分页 boxed verbatim，含规则、钩子和可选行号；Raw+编译，不归给 fancybox，不导入普通富文本。 |
| E563 | `BoxI` | thmtools/shadethm 声明，背景 Lavender、textwidth 12em，并有定理头/编号；Raw+编译直至完整定理与 shadethm 模型存在。 |
| E564 | `BoxII` | thmtools/shadethm 声明，Lavender 规则、2pt 规则宽和 RGB 白背景；Raw+编译，不能与 `BoxI` 共用猜测样式。 |
| E565 | `boxtheorem L` | `\declaretheorem[thmbox=L]` 的真实带空格环境名；Raw+编译并精确保留 L 与空格。 |
| E566 | `boxtheorem M` | `\declaretheorem[thmbox=M]` 的真实带空格环境名；Raw+编译，不与 L/S 变体合并。 |
| E567 | `boxtheorem S` | `\declaretheorem[thmbox=S]` 的真实带空格环境名；Raw+编译并保留可选定理注释。 |
| E622 | `shadecode` | memoir 文档样式中 shaded、小型 verbatim 和基线/缩进处理的组合；Raw+编译并保存逐字字节。 |
| E714 | `fboxverbatim` | memoir 的不可分页紧密框架 verbatim；Raw+编译，不归给 fancybox，也不能套用可分页 `boxedverbatim`。 |
| E778 | `qframe` | memoir/framed 的 quote/list 兼容框架；只有普通正文/数学、缩进宽度和分页均通过第3步验证时结构化，否则 Raw+编译。 |
| E779 | `QuellcodeRahmen` | KOMA-Script 文档本地 `addmargin*` + minipage + 水平规则组合；Raw+编译，保留大小写和组合参数。 |
| E788 | `shadequote` | 项目本地可选对齐、必选作者、snugshade/quote 和 TikZ 引号组合；Raw+编译，不注册全局标准环境。 |

**验证**

- 对每个真实 owner 编译最小样本：浮动检查 placement、计数器、caption/list 文件和星形宽度；定理检查头、编号、注释、规则/背景；verbatim 检查字节、行号、框架和分页；组合环境检查缩进、minipage、规则和 TikZ 引号。
- 在浮动正文、定理正文、引语、作者、标题及 verbatim 可见字形中分别覆盖中文、英文和中英混排；逐字环境同时核对原始 UTF-8/空白字节，不能套用普通中英断行规则。
- `qframe` 的结构化样本另做正文/数学编辑、IME、选区、撤销/重做和源码固定点；其余 Raw 样本验证周围正文仍可编辑，定义不匹配时不得降级为猜测结构。

### 11. 完成全块 XeLaTeX、源码、编辑和构建验收

**目标**

把前10步的能力门禁和 Raw 回退作为一个整体验收，确认没有漏项、重复项、跨包串义或“浏览器看起来相似即视为支持”。最终视觉以编译 XeLaTeX 为准，结构化正文继续使用 article 已有文字/公式编辑能力，Raw 项的未解决限制必须明确保留在测试和交付报告中。

**代码修改范围**

- 只新增/完善 `tests/box-3d-coverage.test.mjs`、`tests/box-3d-editing.test.mjs`、`tests/box-3d-pdf.test.mjs` 及 `tests/fixtures/xelatex-3d/`；发现生产缺陷时返回拥有该因果机制的步骤做最小修复，不在验收步骤堆叠补丁。
- 运行相关现有测试和 `npm run build`，确认预期服务使用更新后的 `apps/web/editor.mjs`；不直接手改生成 bundle，不增加编辑 UI。
- 用脚本从本文件逐项表格提取标识，与 `02-work-breakdown.md` 的块3D原表比较：必须恰好18个宏包标识、53个环境标识，集合完全相等且无重复，名称、选项、大小写、星号、`@` 和空格完全一致。

**验证**

- 在每个支持的盒子及每个 Raw+编译家族的外部隔离测试中执行真实 XeLaTeX，比较文本、字形、坐标、基线、分页、框线/背景/裁剪路径和适用时的生成文件；保留外部参考 PDF、重建 PDF、日志和参数，不能以单张最终截图代替过程证据，也不能把这些产物当作应用原生输出。
- 中文、英文、中英混排必须有独立夹具，覆盖普通段落、标题/可选参数中已开放的文字、数学、长文本换行和页拆分；verbatim/listing 另核对 catcode、空白和字节，不错误要求普通断行。
- 做快速连续编辑、选区与 IME、撤销/重做、导入—导出—再导入固定点；另向外部 oracle 注入延迟、失败和乱序完成，断言其只更新测试证据，应用可见 Raw/非权威结构化状态、选区和历史不变。产品保留最后有效结构化展示并拒绝陈旧结果，不展示外部 oracle PDF，也不用轮询或 blanket rerender 掩盖错误。
- 回归运行 `environment-definitions`、`environment-boundaries`、`environment-evidence`、`custom-environments`、`text-environments`、`text-environment-container`、`source-block-roundtrip` 及相关分页/颜色/数学测试，确认其他 documentclass 下现有 article 正文和公式编辑没有被全局门禁破坏。
- 最终报告逐项列出结构化支持、应用 Raw、外部 XeLaTeX 参考证据、实际执行过的平台、未测试路径和失败项；Raw 回退或外部参考成功不能冒充原生结构/编译支持，构建成功也不能代替 PDF 和编辑验证。

## Agent 执行要求

- 严格按第1步到第11步顺序工作；每个子任务先完成目标范围内的实现、聚焦回归、真实 XeLaTeX 对照和源码/编辑验证，确认能够跑通且无已知 BUG 后才能进入下一步。失败后回到 owning boundary 重新诊断，不在后续步骤叠加绕过补丁。
- 单任务只修改该步明确列出的代码和测试，不做无关重构、格式化、依赖升级或新编辑 UI，不修改只读语料；发现跨步问题时记录并返回相应步骤处理。
- 必须完成整个工作流程和全部71行，不得删去困难环境、把自定义名称当全局别名、把库选项当同义词、把 Raw 当结构支持，或以截图、构建成功、少数样例代替完整验证。
- 遇到逐字捕获、写文件、外部编译、TikZ 路径、全局数组或无法证明的定义时，诚实保留 Raw+编译边界；不得静默 shell escape、伪造生成文件或降低源保真要求。
- 最后运行全部相关现有检查与构建，逐项报告已实现、已编译、已测试、未验证和仍属 Raw 的真实状态；只要仍有未完成或失败项，就不得宣称整个块完成。
