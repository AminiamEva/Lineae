# 阶段 2 块 2A：AMS 文档类、定理与证明修复方案

## 逐步修复方案

### 1. 锁定基线、证据与修改边界

本块只处理 XeLaTeX 的 35 个文档类行、8 个宏包行和 182 个环境行。XeLaTeX 改变引擎与字体输入方式，不改变 AMS/amsthm/thmtools/ntheorem 的计数器、标题和 QED 协议；不得把 LuaLaTeX 分支、ctex 字体逻辑或新 UI 带入本块。先以阶段 1A 的类 profile/分页、1B 的 amsmath 编号、1E 的 counter-label-reference 协议为依赖，不在本块另建一套公式或引用系统。

官方依据（实施时保留 URL 与版本，不能用环境名替代文档证据）：

- AMS 三类及类选项、标题页、摘要、章节和运行头：[AMS `amsclass.pdf`](https://mirrors.jlu.edu.cn/CTAN/macros/latex/required/amscls/doc/amsclass.pdf)。本地核对文本来自 `D:\jeffg\下载\lineae-corpus-535-20261119\data\paper\ctan\ctan-amsthm\package\amscls\doc\amsclass.pdf` 及同包 `amsclass.dtx`。
- amsthm 声明、样式、共享/父级计数器、星号、可选标题、交换编号和 proof：[AMS `amsthdoc.pdf`](https://mirrors.tuna.tsinghua.edu.cn/CTAN/macros/latex/required/amscls/doc/amsthdoc.pdf)，并逐项对照同目录 `amsthdoc.tex`、`thmtest.tex`。
- thmtools 与 restate：[thmtools 官方手册](https://mirrors.aliyun.com/CTAN/macros/latex/contrib/thmtools/doc/thmtools-manual.pdf)，本地可读源为 `D:\jeffg\下载\lineae-corpus-535-20261119\data\paper\ctan\ctan-thmtools\package\thmtools\doc\thmtools-manual.tex` 和 `source\thm-restate.dtx`。
- ntheorem：[ntheorem 官方手册](https://mirrors.hit.edu.cn/CTAN/macros/latex/contrib/ntheorem/ntheorem.pdf)，本地源为 `D:\jeffg\下载\lineae-corpus-535-20261119\data\paper\ctan\ctan-ntheorem\package\ntheorem\ntheorem.dtx`。
- `intlimits` 的积分上下限语义以 [amsmath 官方手册](https://mirrors.tuna.tsinghua.edu.cn/CTAN/macros/latex/required/amsmath/amsldoc.pdf) 为准；自定义盒子环境另查 [tcolorbox](https://ctan.org/pkg/tcolorbox)、[mdframed](https://ctan.org/pkg/mdframed)、[comment](https://ctan.org/pkg/comment) 的 CTAN 文档。

当前差距必须按真实代码修复，而不是重写编辑器：

- `D:\code\Lineae\apps\web\latex\theorem.mjs` 只有七个固定小写环境，`theoremParts` 的 `[a-z]+` 和单行 `[^]]*` 无法处理大小写、星号、连字符、嵌套可选参数及真实 preamble 声明。
- `D:\code\Lineae\apps\web\latex\blocks.mjs` 仅把上述七类导入 `theoremBlock`，内部遇 Raw 就整块退化；其余环境由 `rawNode` 保留。保留 Raw 安全网，但让已证明语义的声明进入结构模型。
- `D:\code\Lineae\apps\web\src\main.js` 的 `theoremBlock` 只有 `kind/title`；`D:\code\Lineae\apps\web\src\editor\latex-codec.js` 也仅由这两个属性重建环境，无法保留复杂头参数、包装参数、QED 和 restate。
- `D:\code\Lineae\apps\web\pages.css` 固定标题、斜体和 `□`，只递增 `data-theorem="theorem"`；这与共享计数器、无编号、`\the...` 重定义、`\swapnumbers`、thmmarks 均不一致。
- `D:\code\Lineae\apps\web\latex\document-numbering.mjs` 没有 theorem counter，`D:\code\Lineae\apps\web\latex\counter-profile.mjs` 的 `chapters` 不含 `amsbook`；`heading-numbering.mjs` 因而会把 amsbook 错走为无 chapter 类。
- `D:\code\Lineae\apps\web\latex\document-metadata.mjs` 只支持 `title/author/date`；`D:\code\Lineae\apps\web\latex\packages.mjs` 丢弃包选项、仅为 proof 自动补 amsthm，并会替七个名字自动插入 `\newtheorem`，可能覆盖文档真实定义。
- 保留并复用 `D:\code\Lineae\apps\web\src\editor\source-sync.js`、`native-text\containers.mjs`、`paper-behavior.js`、`references.js`、`typeset-pagination.js` 和 `D:\code\Lineae\apps\web\latex\reference-commands.mjs` 的现有编辑、引用、分页入口，不新增面板或按钮。

每个子步骤均先加最小单元回归，再跑已有 article/book/report 测试；未通过不得进入下一步。Raw 降级必须逐字往返，不得为了“可预览”而改源、吞掉参数或伪造编号。

### 2. 先完成 AMS 类 profile 和 35 个 D 行

在 `counter-profile.mjs` 的类 profile 中加入 `amsart/amsbook/amsproc`：默认 `10pt,letterpaper,portrait,twoside,onecolumn,final,leqno,centertags`；amsbook 有 chapter 且默认 openright，amsart/amsproc 无 chapter。a4paper 除纸张尺寸外还采用 AMS 的 textheight 规则，不能套用 article 的几何参数。纸张、字号和 oneside/twoside 给 `typeset-pagination.js`；公式侧只把 tag/limit 选项交给 1B 的 amsmath profile，不复制公式排版实现。

`leqno` 是 AMS 默认，`reqno` 改为右侧；`centertags` 是默认，`tbtags` 对多行公式把左侧编号放首行、右侧编号放末行；`intlimits` 只改变积分类算子的上下限位置。`a4`/`letter` 不是当前手册声明的 `a4paper`/`letterpaper` 同义写法：AMS 未识别选项走 `\input{<option>.thm}`，所以保留原选项和真实 XeLaTeX 的成功/缺文件结果，不能静默改写源。

| ID | 必须实现的 profile 与验收语义 |
|---|---|
| D011 | `amsart[11pt]`：11pt，其余 AMS 默认；验证首/后续页运行头、默认左编号和居中 tag。 |
| D018 | `amsart[12pt]`：12pt 字号表及行距，不套 article 字号。 |
| D022 | 无选项 `amsart`：10pt、letterpaper、twoside、leqno、centertags 的完整默认基线。 |
| D025 | `amsart[11pt,reqno]`：11pt，公式号右置，其他默认不变。 |
| D029 | `amsart[11pt,a4paper]`：11pt、A4 及 AMS A4 文本高度。 |
| D038 | `amsart[11pt, a4paper]`：去选项空白后与 D029 同语义，但源码选项原样保留。 |
| D048 | `amsart[10pt]`：显式 10pt 与默认基线一致。 |
| D049 | `amsart[a4paper,10pt]`：A4+10pt；选项顺序不造成重复初始化。 |
| D053 | `amsart[11pt,letterpaper,reqno]`：11pt、letter、右编号。 |
| D054 | `amsart[12pt,reqno]`：12pt、右编号。 |
| D062 | `amsart[12pt,a4paper]`：12pt、A4。 |
| D063 | `amsart[a4paper,11pt]`：与 D062 同语义，保留原顺序。 |
| D075 | `amsart[11pt,centertags,oneside]`：显式居中 tag、单面页边距和运行头位置。 |
| D076 | `amsart[11pt,reqno,a4paper]`：11pt、A4、右编号三者同时生效。 |
| D077 | `amsart[12pt, letter]`：12pt；`letter` 按 AMS 未识别选项的 `.thm` 装载规则实测，不伪造别名。 |
| D078 | `amsart[12pt, reqno]`：空白归一化后与 D054 同语义。 |
| D079 | `amsart[a4,reqno,11pt]`：11pt、右编号；`a4` 按 `.thm` 规则处理并报告缺文件，不擅自改成 a4paper。 |
| D080 | `amsart[a4paper]`：默认 10pt + A4。 |
| D081 | `amsart[a4paper,11pt,twoside]`：A4、11pt、显式双面及奇偶页运行头。 |
| D082 | `amsart[leqno,10pt]`：10pt、显式左编号，与默认左编号一致。 |
| D083 | `amsart[leqno,12pt]`：12pt、左编号。 |
| D084 | `amsart[letter, reqno,11pt]`：11pt、右编号；`letter` 同 D077 的真实装载/报错语义。 |
| D085 | `amsart[reqno]`：默认 10pt、letter、双面，仅 tag 改右。 |
| D135 | `amsart[11pt,a4paper,leqno]`：11pt、A4、左编号。 |
| D136 | `amsart[11pt,leqno,oneside]`：11pt、左编号、单面。 |
| D137 | `amsart[11pt,letterpaper]`：11pt、显式 letter。 |
| D138 | `amsart[12pt,leqno]`：12pt、左编号。 |
| D139 | `amsart[12pt,twoside]`：12pt、显式双面。 |
| D140 | `amsart[a4paper, 11pt]`：空白归一化后与 D063 同语义。 |
| D141 | `amsart[a4paper,11pt,oneside]`：A4、11pt、单面。 |
| D142 | `amsart[intlimits,tbtags,reqno]`：默认 10pt；积分上下限、首/末行 tag、右编号分别验收，不能互相覆盖。 |
| D143 | `amsart[leqno]`：其余默认，仅显式确认左编号。 |
| D144 | `amsart[oneside]`：默认 10pt、letter、左编号，单面分页与页头。 |
| D145 | 无选项 `amsbook`：chapter 层级、默认 openright、双面空白页无页眉页码、front/main/back matter 和 AMS 默认公式选项。 |
| D148 | 无选项 `amsproc`：无 chapter 的会议论文类；采用 amsproc 自己的标题/作者尺寸、 topskip 和首页样式，不能等同 amsart。 |

在 `heading-numbering.mjs` 与 `headings.mjs` 复用现有 part/chapter/section/subsection/subsubsection 解析和 star/短标题/label 支持。AMS 短标题只用于运行头，目录仍取完整标题；星号章节仍按 AMS 规则进入目录但不编号。amsbook 的 chapter 重置、附录和 matter 必须同时修正公式/图表重置，不只修标题文字。

### 3. 完成 AMS 标题页、作者地址、摘要与运行头

窄改 `document-metadata.mjs`、`blocks.mjs` 和现有 metadata/text codec，不新增 UI：

1. 保留现有 article 的 title/author/date 编辑。对 AMS 增加有序 frontmatter 记录：`title[短标题]`、多个 `author[短作者]`、`address/curraddr/email/urladdr[作者]`、`thanks`、`date`、`dedicatory`、`translator`、`subjclass`、`keywords`。每个命令保留原参数和 source span；不得把多个作者拼成一个不可逆字符串，也不得把地址错误放到标题页作者行。
2. amsart/amsproc 地址由类在文末输出，摘要在 `\maketitle` 前收集并由标题命令输出；源码保持摘要位于 `\maketitle` 前。amsbook 使用其书名页/frontmatter 规则，不套 amsart 首页。现有“编辑 title 自动补 `\maketitle`”只在确无标题命令且适合该类时执行，不得在摘要之前插入而破坏 AMS 顺序。
3. `\maketitle` 以短作者/短标题初始化左右运行头；无作者时按 AMS 规则以短标题补另一侧。章节命令更新 left/right mark，`myheadings` 只接受显式 `\markboth/\markright`，星号标题不提供编号。运行头内容中的数学、中文和 `\\` 必须保持源码，不直接用 HTML 大写转换破坏 CJK–Latin 或数学。
4. 首页、奇偶页、章开页和空白页接入 `typeset-pagination.js`。不追求浏览器 CSS 复刻全部 TeX 盒子的内部实现，但页序、页头文本、页码和可编辑正文必须与真实 XeLaTeX PDF 一致；无法确定的出版专用 logo/宏保持 Raw。

验收夹具同时含中文标题“连续函数的性质”、英文标题 `Continuity and Limits`、混排 `CJK–Latin：定理 Theorem 1`、两位作者及各自地址/邮箱、摘要内中文/英文/公式。编译至少两轮，对照 PDF 首页、文末地址、目录、奇偶页运行头及源码往返。

### 4. 用真实 preamble 声明替换七环境白名单，落实 8 个 P 行

在 `theorem.mjs` 增加按源码顺序的声明解析结果：环境全名（区分大小写并允许 `*`、`-`）、显示标题、样式、是否编号、自有/共享计数器、父级重置、交换编号、声明来源及原始参数。解析 `\newtheorem` 两种互斥可选参数、`\newtheorem*`、`\theoremstyle`、九参数 `\newtheoremstyle`、`\swapnumbers`、thmtools `\declaretheorem(style)` 与 ntheorem 对应声明。可选参数解析必须按花括号/方括号嵌套扫描，不用正则截断 `\cite[p.~37]{...}` 或数学标题。

| ID | 包级修复语义 |
|---|---|
| P007 | `amsthm`：实现 plain/definition/remark、声明顺序、共享/父级编号、星号、可选 note、proof/QED；AMS 类已内置其功能，不重复插包。 |
| P081 | `thmtools`：解析 `name/style/sibling(numberlike,sharenumber)/numberwithin(parent,within)/numbered=yes,no,unless unique/headformat/qed`；未知键走扩展解析或 Raw，不静默忽略。 |
| P183 | `thm-restate`：识别 `restatable[note]{env}{command}`、星号变体及重放命令，编号和 label 按第 8 步处理。 |
| P320 | `ntheorem[framed,amsmath,thmmarks,hyperref]`：保留四项选项；启用 framed 样式支持、amsmath 兼容、自动定理尾标和 hyperref 锚点，不能只删选项后继续用 amsthm 样式。 |
| P327 | `saetze-schmoeger`：这是语料本地 ntheorem 样式，不是独立 CTAN 包；按实际文件逐项加载声明，原源 URL 为 `http://mitschriebwiki.nomeata.de/data/saetze-schmoeger.sty`，不联网伪安装。 |
| P639 | `amsthm[exercise]`：官方 `thmtest.tex` 先用 filecontents 生成 `exercise.thm` 再加载；解析其 normal body、冒号 headpunct，不得把 exercise 当成内建固定样式。 |
| P955 | 无选项 `ntheorem`：使用其标准 `\newtheorem`、theoremstyle/bodyfont/separator 规则；未启用 thmmarks 时不自动加符号。 |
| P1040 | `thmdef-key`：手册定义为 thmtools 遇未知 `key` 时尝试加载 `thmdef-<key>` 的扩展机制，不是可凭名称实例化的定理；保留动态装载结果，缺扩展或 hook 不可判定则 Raw。 |

修改 `packages.mjs`：保留包名和原选项；只有编辑器新建、且确实无声明的七类基础环境才沿用现有补声明能力。导入文档已有 `\newtheorem/\declaretheorem/\renewtheorem` 或本地包时，不再自动插同名声明。对 `saetze-schmoeger` 等本地包只读取导入上下文已有的 `.sty/.cls`，浏览器拿不到定义时保留 Raw，绝不按名称生成近似定义。

### 5. 扩展同一 theoremBlock、codec 与 source-sync，不增加 UI

1. `main.js` 继续使用现有 `theoremBlock` 和正文容器。节点保留 `kind`（精确环境名）与可编辑 `title`，另保存为无损往返所必需的原始终止参数/source span；样式、编号、计数器等从当前文档声明上下文计算，避免在每一节点复制易失真的完整 preamble。
2. `blocks.mjs` 以声明解析结果调用 `theoremParts`，而非查固定 `theoremNames`。正文中的段落、列表、公式、label 继续递归；仅把不能理解的局部命令 Raw 化，不因此丢掉整个环境中其他可编辑文本。环境嵌套深度和现有 Raw 安全限制保持不变。
3. `latex-codec.js` 保留原始 begin 参数、环境名、end 和换行；只替换实际编辑的 title/body span。复杂可选标题、thmtools key-value、tcolorbox 两个mandatory参数和 restatable 三个参数不得塞入现有单一方括号标题。
4. `source-sync.js`、`native-text\containers.mjs`、`paper-behavior.js` 复用 article 已验证的段落原生文本编辑、中文 proof decoration 和局部 source-sync。标题与正文均支持中文、英文和 CJK–Latin；标题含数学或不可安全映射的宏时仅正文可编辑，标题 Raw 保真。
5. `pages.css` 删除“所有 proof 固定方框”和“只有 theorem 递增”的假设，使用计算后的 `data-*` 呈现声明标题、编号、样式和交换顺序。未知样式采用中性容器，不以环境名猜斜体。

### 6. 把定理编号、label、引用和交换编号接入阶段 1E

在 `document-numbering.mjs` 中消费声明记录：进入可编号定理时执行一次等效 `\refstepcounter`；共享计数器只递增共享目标一次，自有计数器按 within 父级重置，星号/`numbered=no` 不递增。解析简单可证明的 `\renewcommand{\theenv}`、`\numberwithin`、alias counter；遇到动态宏、条件计数或 `numbered=unless unique` 时利用多轮编译结果或 Raw/只读编号，不能猜测。

label 记录必须保存环境、实际 counter、显示值和 hyperref/cleveref 锚点类型。共享计数器的 lemma/proposition/corollary 可显示不同名称但引用同一序列；与 equation 共享时也使用同一序列。无编号定理后的 `\label` 不伪造新锚点，遵循 TeX “最近 refstep counter”的结果。`Raw` 对 label target 的现有清理语义要由定理结构化路径避免，而不能全局关闭。

`\swapnumbers` 只改变其后声明的 NAME/NUMBER 顺序；thmtools `headformat=swapnumber` 同样处理。星号定理没有可交换的编号。测试 `tests/document-numbering.test.mjs`、`tests/references.test.mjs` 至少覆盖：section 内编号、chapter 内编号、三种环境共享、与 equation 共享、静态 A/BHV/DH、Alph、星号、空 `\the...`、swapnumbers、label/ref/autoref/cleveref，以及编辑前文后仅受影响编号和锚点更新。

### 7. 定理样式、可选标题和 proof QED 作为同一语义链验收

- plain/definition/remark 分别采用声明时的 head/body 字体与间距；九参数 `\newtheoremstyle` 和 thmtools `spaceabove/spacebelow/bodyfont/headfont/notefont/headpunct/postheadspace/headindent/headformat/notebraces/qed` 按可用键映射。ntheorem 的 nonumberplain/nonumberbreak、break、framed 及 `\theorembodyfont/\theoremseparator` 不得被 amsthm 默认值覆盖。
- 可选 theorem note 显示在标题规定位置并保留嵌套 `\cite`、数学、中文、英文及混排；空标题与无标题不同。thmtools 的 `name/label/continues/restate` key-value 不能当普通 note 全显式打印。
- amsthm `proof[标题]` 默认标题 Proof，可由可选标题替换，结束自动 QED。`\qedhere` 把符号放进当前公式/列表并抑制重复尾标；`\qedsymbol` 重定义、`\pushQED/\popQED`、ntheorem `\theoremsymbol` 和包装环境按各自作用域处理。
- 对不能确定的自定义 QED 宏，保留局部 Raw 并不加浏览器自动方框。验收必须含普通段落结尾、display math 内 `\qedhere`、列表结尾、自定义 `\qedsymbol`、proof 可选中文/英文/混排标题，以及 proof 内可编辑正文和公式。

### 8. 单独完成 thmtools restate 的编号与源码保真

`restatable[note]{theorem}{firsteuclid}` 原环境正常编号一次并保存正文/内部公式编号；`\firsteuclid*` 重放同一内容与编号，不再次推进 theorem/equation 序列。手册规定星号环境与星号命令决定 label 重定向方向：常见的无星原环境加星号重放命令使引用和 hyperref 指向原环境；反向组合则相反。保留当前 section 不同时的原编号，不用当前 section 重算。

在 AST 中把 restatable 作为现有 theoremBlock 外的薄包装参数，而不是新 UI 节点；重放命令作为引用型块只读预览，源编辑仍回到定义。定义正文只存一份，重放不复制可编辑副本。未知宏生成、嵌套浮动体或无法判定的 restate hook 保持 Raw。测试两次重放、两次以上 XeLaTeX 编译、内部 equation/label、不同章节重放、源码零 diff 和 PDF 锚点。

### 9. 182 个 E 行逐项落地：定义证据优先，非定理不冒充定理

以下路径均相对于 `D:\jeffg\下载\lineae-corpus-535-20261119\data`。证据缩写：`AMS-TEST` = `paper\ctan\ctan-amsthm\package\amscls\doc\thmtest.tex`；`THM-DOC` = `paper\ctan\ctan-thmtools\package\thmtools\doc\thmtools-manual.tex`；`LOCAL-SET` = `paper\latex-examples\latex-examples-documents--analysis-i\saetze-schmoeger.sty`；`OPENLOGIC` = `books\github\openlogic\open-logic-envs.sty`（enderton 变体另读其本地文件）；`CLP` = `books\github\clp2\latex\textbook\clp_boxes_theorems.sty`；`FCLA` = `books\github\beezer-fcla\latex\styles\fcla-developer.sty`；`LYRYX` = `books\github\selinger-linear-algebra\styles\LyryxLinAlgStyle.sty`；`TCB` = `paper\ctan\ctan-tcolorbox\package\tcolorbox`。arXiv 证据路径省略的前缀均为 `paper\arxiv\<编号>\source\`。

“声明驱动”表示在该文档真实声明上执行第 4–8 步，不建立跨文档的全局名字表；“容器保真”表示保留自定义 begin/end/参数和 Raw wrapper，只开放已证明安全的正文文本编辑。任何同名的另一份定义仍须独立解析。

| ID | 环境 | 语料定义证据与落实语义 |
|---|---|---|
| E001 | proof | AMS/amsthm 及 FCLA、Stacks 等均有不同定义；逐文档解析可选标题和 QED，不能全局固定 Proof+方框。 |
| E003 | lemma | CLP 为 `[theorem]` 共享，Stacks 可按 subsection；声明驱动。 |
| E014 | definition | 既有标准 theorem，也有 FCLA 三参数非定理环境；先辨识定义，后者容器保真。 |
| E017 | example | diffyqs 为 section 内编号，FCLA 为三参数盒子；声明驱动或容器保真。 |
| E023 | theorem | 标准自有/within 声明与 FCLA 三参数环境并存；不得默认独立计数器。 |
| E024 | remark | CLP 共享 theorem，其他文档可独立/星号；声明驱动。 |
| E026 | proposition | diffyqs 共享 theorem，Stacks 在 subsection 重置；声明驱动。 |
| E038 | defn | OPENLOGIC `sibling=thm`、definition/enderton 样式；接入共享计数器。 |
| E040 | eg | CLP 自定义环境显式 `\refstepcounter{theorem}` 并绘图；保留 TikZ wrapper，同时让计数副作用进入编号模型。 |
| E049 | prop | OPENLOGIC 共享 thm；其他文档可共享 equation，按声明处理。 |
| E051 | corollary | 多文档为 theorem/thm 共享或 thmtools sibling；声明驱动。 |
| E055 | thm | OPENLOGIC `numberwithin=chapter`，其他文档不同；声明驱动并重置。 |
| E057 | lem | OPENLOGIC plain/enderton 样式且 `sibling=thm`。 |
| E069 | Example | `arxiv-2611.20282\canonical_metrics_partII_arXiv-v1.tex` 共享大写 Theorem；区分大小写。 |
| E079 | satz | LOCAL-SET 是 chapter 内 framed theorem，其他语料可为自定义参数盒子；逐定义处理。 |
| E081 | slogan | Stacks 是 comment 隐藏环境，另有共享计数器声明；隐藏与定理两种语义均不得按名字猜。 |
| E082 | explain | OPENLOGIC 空 wrapper/说明容器，不是定理；容器保真、正文可编辑。 |
| E084 | cor | OPENLOGIC `sibling=thm`；AMS-TEST 亦共享 thm。 |
| E086 | beweis | LOCAL-SET ntheorem nonumberbreak，尾标为黑方块；其他本地包可无尾标，按作用域处理。 |
| E091 | rem | OPENLOGIC remark 独立无编号样式或 arXiv 共享 thm；声明驱动。 |
| E096 | marker | TCB `tcolorbox.doc.s_main.sty` 的文档提示盒，不是 theorem；盒子容器保真。 |
| E102 | beispiel | LOCAL-SET nonumberbreak 且清空白尾标，不能因名称编号。 |
| E110 | df | `books\gitlab\hefferon-proofs\ibl.cls` 在条件分支中可定义为 Definition 或 Answer、共享 ex；保留实际分支。 |
| E111 | situation | Stacks 在 subsection 重置，其他 arXiv 共享 definition；声明驱动。 |
| E116 | Lemma | `arxiv-2611.20282` 共享大写 Theorem；标题与 counter 分开。 |
| E122 | outcome | LYRYX 以 `\newtcolorbox` 定义 Outcomes 列表盒，不是 theorem；容器保真，不递增 theorem。 |
| E133 | Remark | `arxiv-2611.20282` 共享 Theorem；区分于小写 remark。 |
| E138 | Theorem | `arxiv-2611.20282` 自有 counter、section 内重置，并供多个大写环境共享。 |
| E139 | beispiele | LOCAL-SET 包装 beispieleX+enumerate/liste；保留列表 wrapper，内层无编号语义。 |
| E140 | Proposition | `arxiv-2611.20282` 共享 Theorem。 |
| E152 | Corollary | `arxiv-2611.20282` 共享 Theorem；其他文档可共享 thm。 |
| E154 | beweise | LOCAL-SET 包装 beweis+liste；只在正确外层结尾产生一次 QED。 |
| E156 | Explain | KOMA-Script 文档类的说明环境，非 theorem；容器保真。 |
| E158 | RMK | `arxiv-2611.21205\Hochschild-arXiv.tex` 共享 rmk，并含 alias/reset 和自动引用名。 |
| E166 | defish | OPENLOGIC 为 oframed 或普通段落 wrapper，非计数定理；容器保真。 |
| E169 | conjecture | 可共享 theorem，也可 section 内自有 counter；声明驱动。 |
| E173 | Prop | `arxiv-2611.21205` 通过 prop alias 共享 Thm；锚点类型为 Proposition。 |
| E175 | warning | CLP 共享 theorem 且 definition 样式；不是浏览器 warning 控件。 |
| E180 | Definition | `arxiv-2611.20282` 共享 Theorem，definition 样式。 |
| E181 | theo | `arxiv-2611.21108\antoinescommands.tex` 共享 equation；其他文件可共享 prop，按源解析。 |
| E185 | note | CLP 共享 theorem；AMS-TEST 自定义 note 样式时按九参数声明。 |
| E187 | introduction | FCLA 语料只有环境用法，未找到可证明的环境定义；Raw 容器保真，不猜为章节或定理。 |
| E189 | property | FCLA 实际还有三参数 `\property` 宏和 hypertarget/label 用法；环境边界及三参数原样保留，不伪造计数器。 |
| E190 | Thm | `arxiv-2611.21205` 为 section 内主 counter，alias 环境共享它。 |
| E191 | Conditions | xstring 文档中为可选缩进的 list，不是定理；列表容器保真。 |
| E192 | dfn | 多 arXiv 文件共享 thm，另有空 `\thermk` 类变体；声明驱动。 |
| E194 | notn | 可独立或共享 thm 的 Notation；按真实声明与 cleveref 名称处理。 |
| E195 | rmk | 可共享 thm，也可把 `\thermk` 重定义为空；空编号不显示伪“1”。 |
| E197 | definition* | arXiv 有真正 `\newtheorem*`，LOCAL-SET 又是 plaindefinition* 包装；逐文档解析，缺目标定义则 Raw。 |
| E204 | bemerkung | LOCAL-SET nonumberplain、冒号分隔，无编号。 |
| E214 | lemm | `arxiv-2611.21108` 共享 equation。 |
| E218 | maintheorem | 有的源把显示值固定为 A，有的用 Alph；读取 `\themaintheorem`，不能当普通 arabic。 |
| E227 | statute | open-source-property 的 statutelevel/list 环境，非 theorem；保留列表与 counter 副作用。 |
| E232 | notation | Hefferon 等共享 theorem；其他文档可星号无编号，声明驱动。 |
| E234 | Def | `arxiv-2611.21205` 经 def alias 共享 Thm，另有 section 内自有定义；按源处理。 |
| E238 | defi | 多源共享 thm/theorem/prop；共享目标不能由名字决定。 |
| E246 | sometheorem | TCB `tcolorbox.doc.theorems.tex` 的 `\newtcbtheorem[use counter from=mytheo]`；保留盒子参数与共享编号。 |
| E269 | Coro | `arxiv-2611.21205` 经 coro alias 共享 Thm。 |
| E270 | digress | OPENLOGIC 空说明 wrapper，非 theorem；正文可编辑容器。 |
| E278 | vereinbarung | LOCAL-SET nonumberplain、冒号分隔、无编号。 |
| E291 | caveat | 目标源可有空 `\thecaveat` 的 theorem，也有 memoir 文档自定义环境；逐定义，空编号不递增展示。 |
| E293 | claim | 可共享 theorem/definition，也可独立 counter；声明驱动。 |
| E294 | construction | 多源共享 thm/theorem；definition 样式与共享编号。 |
| E297 | restatable | `THM-DOC` 与 `thm-restate.dtx` 的包装环境；执行第 8 步，不当普通新定理。 |
| E301 | Construction | `arxiv-2611.23899\deformhigher25_corrected__1_.tex` 共享大写 Theorem。 |
| E306 | axiom | CLP 为 theorem 共享；LOCAL-SET 为 nonumberbreak framed 且共享 satz，按文档冲突定义分别处理。 |
| E307 | BDef | pst-plot 文档的语法定义盒，声明来自其外部文档类；没有完整定义证据时 Raw，绝不当定理。 |
| E308 | conj | CLP 共享 theorem；其他源可能 section 内独立，声明驱动。 |
| E321 | exm | `arxiv-2611.23451\preamble.tex` 共享 thm，definition 样式。 |
| E326 | theoremletter | `arxiv-2611.20282` 自有 counter 且 `\Alph`，不是 section arabic。 |
| E328 | coro | 可共享 theorem、prop 或 equation；按真实可选共享参数处理。 |
| E329 | erinnerung | LOCAL-SET nonumberplain，无编号、冒号。 |
| E333 | reading | OPENLOGIC 是 paragraph 标题 wrapper，非 theorem；容器保真。 |
| E343 | folgerung | LOCAL-SET break 样式并共享 satz，正常编号。 |
| E349 | recollection | `arxiv-2611.23061\style.tex` 共享 theorem。 |
| E350 | recommended | memoir 文档样式的 shaded/list 环境，非 theorem；容器保真。 |
| E371 | folgerungen | LOCAL-SET break 样式并共享 satz；与 folgerung 同序列。 |
| E374 | remark* | `arxiv-2611.23061\style.tex` 明确 `\newtheorem*`，无编号且不 refstep。 |
| E377 | tfae | Hefferon 的 tfaecount 列表，不是定理；保留 item counter 与列表编辑。 |
| E378 | wichtigesbeispiel | LOCAL-SET 共享 satz，break/framed 上下文按声明顺序。 |
| E380 | conv | OPENLOGIC remark 样式、无共享键；读取该文件自定义 `\the...` 规则。 |
| E388 | Rem | `arxiv-2611.24183\main.tex` 共享 Thm。 |
| E403 | exmp | 可在 subsubsection 重置或共享 theorem；声明驱动。 |
| E407 | remarks | Stacks 在 subsection 重置，Hefferon 共享 theorem；声明驱动。 |
| E414 | theoremintro | `arxiv-2611.24675\DualGTSums.tex` 自有 counter 并重定义为 Alph。 |
| E415 | THM | `arxiv-2611.24495\m-step_hom.tex` 独立 Theorem，不与相似大小写 thm 合并。 |
| E416 | thmmain | `arxiv-2611.21866\main.tex` 自有 counter、Alph、cleveref 名称。 |
| E417 | thmparts | Hefferon `enumerate` 子列表；保留 label/ref 格式，不递增 theorem。 |
| E419 | alglemma | `arxiv-2611.24183` 共享 Thm。 |
| E421 | assumption | 多源共享 thm/theorem，definition 样式。 |
| E426 | hilfssatz | LOCAL-SET nonumberbreak，无编号；其他源另解析。 |
| E431 | mytheo | TCB `tcolorbox.doc.s_snippet.sty` 的 `\NewTcbTheorem`，section 内编号，mandatory title/marker 与自动 label 均保留。 |
| E445 | wichtigerhilfssatz | LOCAL-SET 共享 satz。 |
| E457 | Conjecture | `arxiv-2611.20282` 共享 Theorem；其他源可共享 thm。 |
| E460 | defn-prop | `arxiv-2611.24215\main.tex` 含连字符及 aliascnt；完整保留环境名和 alias/reset。 |
| E469 | intro | OPENLOGIC 是说明 wrapper；`arxiv-2611.24361` 又把它作为介绍定理 counter，必须按文档分派。 |
| E470 | intro-theorem | `arxiv-2611.24361\theta-sing.tex` 共享 intro，连字符环境名。 |
| E472 | motivation | LOCAL-SET nonumberplain，无编号、冒号。 |
| E475 | Notation | 可经 alias 独立命名或共享 Theorem；读取各自声明。 |
| E479 | Proof | `latex-examples-documents--diskrete-mathematik--handout\Handout.tex` 的 thmtools proof 样式、名称 Beweis；处理样式 QED。 |
| E480 | propertylist | FCLA 属性列表容器，无 theorem 声明证据；Raw wrapper，内部 property 参数不丢失。 |
| E493 | theoremD | 多个 arXiv 源明确星号、固定标题 Theorem D；无编号。 |
| E494 | thmABC | `arxiv-2611.23061\style.tex` 自有 counter 且 Alph。 |
| E496 | unnumberedremark | `arxiv-2611.21569\paper_II.tex` 明确星号，无编号。 |
| E497 | warn | `arxiv-2611.23451\preamble.tex` 共享 thm。 |
| E498 | YetAnotherTheorem | TCB `\newtcbtheorem[use counter from=Definition]`；保留盒子与 Definition 共享序列。 |
| E502 | algcorollary | `arxiv-2611.24183` 共享 Thm。 |
| E504 | ax | `ibl.cls` 为 chapter 内 Axiom，amsmath testmath 又为独立声明；声明驱动。 |
| E505 | bezoutproof | Hefferon 自定义空 wrapper 或条件 comment；正文可见性由实际定义决定，不能强制 QED。 |
| E517 | euclidproof | Hefferon 通过 comment 的 include/exclude 或 `\let...\comment` 定义；隐藏时保持 Raw，不显示伪证明。 |
| E531 | propo | `arxiv-2611.24186\main.tex` 共享 theo。 |
| E537 | schreibweisen | LOCAL-SET nonumberplain，无编号。 |
| E546 | trick | CLP `\newboxedtheorem`、counter `trk`、可选标题；保留盒子样式和独立计数。 |
| E556 | Ahlfors | AMS-TEST 明确星号，固定标题 Ahlfors' Lemma。 |
| E557 | algtheorem | `arxiv-2611.24183` 共享 Thm。 |
| E559 | behauptung | `programmierparadigmen\shortcuts.sty` 的 ntheorem nonumberplain，无编号。 |
| E560 | beispieleX | LOCAL-SET nonumberbreak，无编号；供 beispiele 包装。 |
| E561 | bemerkungen | LOCAL-SET 包装 bemerkungenX+liste；保留 wrapper，不另增 counter。 |
| E568 | bvhtheorem | `arxiv-2611.24582\arxiv_submission.tex` 自有 counter，显示固定 BHV，cleveref 仍称 Theorem。 |
| E569 | celemma | 同源星号 Chung--Erdős Lemma，无编号。 |
| E573 | corollaire | 可在 subsubsection 重置，也可为自定义 paragraph 环境；逐定义处理。 |
| E575 | dhtheorem | 同源自有 counter，显示固定 DH。 |
| E579 | eigenschaften | LOCAL-SET nonumberbreak 虽声明 `[satz]` 也不产生编号；不得盲目 refstep。 |
| E582 | euclid | THM-DOC `numbered=no,name=Euclid's Prime Theorem`，无编号。 |
| E583 | exa | 多源共享 thm/theorem，definition 样式。 |
| E587 | fundamental | `arxiv-2611.24158\TropenOrbitsE.tex` 在 section 内编号，标题全大写来自声明。 |
| E588 | gallagherthm | `arxiv-2611.24582` 星号 Gallagher's Theorem，无编号。 |
| E592 | intro-conjecture | `arxiv-2611.24361` 共享 intro，连字符名。 |
| E593 | intro-corollary | 同源共享 intro，与 intro-theorem 同序列。 |
| E597 | literaturetheorem | `arxiv-2611.24934\PaperStyle.sty` 自有 counter、Alph。 |
| E604 | myexample | TCB core-options 文档的 `\newtcolorbox` 示例盒，不必是 theorem；按实际盒定义容器保真。 |
| E605 | myitemthm | `arxiv-2611.21437\main.tex` 空显示标题的 numbered theorem，并供 myitem 包装；保留编号与 wrapper。 |
| E606 | mytheo* | TCB 明确为 mytheo 的无编号变体，参数个数不同且不自动 label；不能按 amsthm 星号声明重写。 |
| E608 | namedtheorem | `arxiv-2611.21990\main.tex` 一 mandatory 参数包装 namedtheoreminner，动态标题。 |
| E609 | namedtheoreminner | 同源星号定理，标题来自 `\namedtheoremname`；无编号并保留动态标题。 |
| E613 | pfclaim | `arxiv-2611.24480\main.tex` 把 qedsymbol 改为 Diamond 后包装 proof[Proof of Claim]；局部 QED 作用域。 |
| E617 | properties | xsim 手册类的选项说明 list，不是数学 theorem；容器保真。 |
| E620 | rema | `arxiv-2611.21108` 共享 equation。 |
| E621 | satz* | LOCAL-SET 在 nonumberbreak 后 `\renewtheorem{satz*}{Satz}`，无编号并继承实际 ntheorem 规则。 |
| E628 | styledtheorem | THM-DOC `style=mystyle`，该样式含 `qed=\qedsymbol`；应用自定义头尾而非通用方框。 |
| E638 | theorem* | 一个源把 `theorem*` 当普通 numbered 名，另一个源用 `\newtheorem*`；必须看声明，星号字符本身不决定编号。 |
| E639 | theoremA | 有的源为星号固定 Theorem A，另一个源用 Alph 自有编号；逐文档处理。 |
| E640 | theoremB | 相关 arXiv 源星号固定 Theorem B，无编号。 |
| E641 | theoremC | 相关 arXiv 源星号固定 Theorem C，无编号。 |
| E642 | theoremE | `arxiv-2611.20829` 星号固定 Theorem E，无编号。 |
| E643 | theoremF | 同源星号固定 Theorem F，无编号。 |
| E644 | theoremH | `arxiv-2611.21010\Singular_LeBrun_Transform.tex` 星号固定 Theorem H。 |
| E645 | theoremJ | 同源星号固定 Theorem J。 |
| E646 | theoremQ | 同源星号固定 Theorem Q。 |
| E647 | thmdescription | Hefferon description list，非 theorem；保留 descriptionlabel 与参数。 |
| E652 | Warning | `arxiv-2611.23899` 的 `[Theorem]` 位于标题后，是 within 而非共享；两种可选参数位置不可混淆。 |
| E653 | wichtigebemerkung | LOCAL-SET 共享 satz。 |
| E654 | wichtigedefinition | LOCAL-SET 共享 satz。 |
| E663 | alternativtheorem | mdframed 官方示例以多行 `\newmdtheoremenv` 定义；保留 framed 样式、可选 note 和实际 counter。 |
| E664 | antheo | TCB 示例 `\newtcbtheorem[use counter from=theo]`；共享 theo 和盒子 mandatory 参数。 |
| E665 | anwendung | LOCAL-SET 共享 satz。 |
| E674 | bthm | AMS-TEST 使用九参数 break 样式，编号定理，标题 B-Theorem。 |
| E679 | churchsthesis | Hefferon `computing.cls` 共享 theorem。 |
| E681 | claim* | 明确星号环境按无编号处理；异常可选参数或无法编译的源保持原样并报告 XeLaTeX 错误。 |
| E686 | corsw | AMS-TEST 在 `\swapnumbers` 后共享 thmsw；显示“编号 Corollary”顺序。 |
| E689 | defin | `arxiv-2611.24186` 共享 theo，definition 样式。 |
| E702 | eigenschaftenNoCounter | LOCAL-SET nonumberbreak，无编号；名称只是辅助证据，样式才是依据。 |
| E707 | Ex | seminar 文档自定义示例环境/宏，非标准 theorem；声明不完整时 Raw。 |
| E723 | hilfssatz* | Analysis-I 有用法但 LOCAL-SET 未声明该环境；Raw 保真并让真实 XeLaTeX 报告未定义，不自动创建。 |
| E731 | lemsw | AMS-TEST 在 swapnumbers 后共享 thmsw；与 corsw 同序列。 |
| E737 | mainthm | `arxiv-2611.24717\10_Aut0_PSV.tex` 星号 Main Theorem，无编号。 |
| E739 | merkregel | `latex-examples-documents--analysis-i\mathe.sty` 的实际 ntheorem 声明，按当前样式处理。 |
| E745 | myconjecture | zref-clever 文档中 section 内自有 counter，并带引用类型设置。 |
| E750 | myproposition | 同源共享 mytheorem，引用名称为 Proposition。 |
| E753 | mytheorem | 同源 section 内自有 counter，是 myproposition 的共享目标。 |
| E755 | notat | `arxiv-2611.24186` 明确星号 Notation，无编号。 |
| E756 | note* | memoir 文档样式的 mandatory-title 自定义环境，不是 `\newtheorem*`；容器保真。 |
| E757 | oldthm | newtx 文档中 section 内旧定理声明，按 plain 样式和重置处理。 |
| E767 | plaindefinition | LOCAL-SET nonumberbreak，无编号，并供 definition 包装。 |
| E768 | plaindefinition* | LOCAL-SET 的 definition* 指向它但未找到对应声明；保持 Raw/未定义错误，不补造环境。 |
| E771 | pro | 多源共享 theorem/thm；声明驱动。 |
| E774 | proofof | LYRYX 一 mandatory 参数包装自定义 proof 宏与 endproof；保留标题参数和实际 QED，不改写为 amsthm proof。 |
| E775 | propdef | `arxiv-2611.24183` 共享 Thm，标题 Proposition-Definition。 |
| E794 | spezialfall | Analysis-II 正文中共享 satz，声明驱动。 |
| E805 | theoremS | THM-DOC `numberwithin=section`；restate 后仍保留原 section 编号。 |
| E806 | thmsw | AMS-TEST section 内自有 counter 且 swapnumbers，是 corsw/lemsw 的共享目标。 |
| E813 | varthm | AMS-TEST 星号+custom citing 样式，空显示名、全部标题来自 note；不得附加编号或默认 Theorem。 |

### 10. 全量文本、PDF 与源码回归，确认没有回退 article

按依赖顺序扩展现有测试，不另造测试体系：

1. `D:\code\Lineae\tests\document-numbering.test.mjs`、`references.test.mjs`、`book-report.test.mjs`：覆盖 AMS 默认/选项、章节、运行头、全部计数器形态、共享/within/星号/swap/restate 和引用锚点；同时断言 article/book/report 原有结果不变。
2. `D:\code\Lineae\tests\text-environments.test.mjs`、`source-text-environments.cjs`：逐类抽样所有 E 表语义，验证导入→编辑正文/可选标题→导出 source span 零漂移；复杂 wrapper 和未知定义必须 Raw 零 diff。
3. `D:\code\Lineae\tests\chinese-abstract-proof-browser.cjs`：扩展为 AMS 中文摘要、中文 proof 标题、英文摘要/证明、CJK–Latin 混排定理 note 与正文；继续使用现有浏览器原生编辑，不增加 UI。
4. `D:\code\Lineae\tests\compat-matrix.test.mjs` 与 `D:\code\Lineae\tests\tex-reference\`：加入本块真实语料代表夹具及声明片段。每个 D/P 行至少由一个编译夹具覆盖，每个 E 行由其真实定义类别和表列代表源覆盖；无法编译的原语料要记录同一原始 XeLaTeX 错误，不得通过篡改定义“修绿”。
5. 所有文本夹具均含中文、英文、CJK–Latin 混排，至少各一例放在标题、可选 note、正文、摘要和运行头；数学文本另含共享编号公式及 `\qedhere`。真实 XeLaTeX 至少两轮（restate/交叉引用按 log 提示继续至稳定），保存源码前后 diff、PDF 文本/页数/编号/锚点对照和错误日志。
6. 最后跑现有完整 XeLaTeX 回归与文章编辑浏览器测试，确认没有改 LuaLaTeX 文件或行为、没有新增 UI、Raw 文档逐字不变。225 行逐行建立“声明证据→AST/Raw 路径→编号/QED→源码往返→PDF 结果”的验收记录，任何一行失败都回到对应最小步骤修复后重跑。

## Agent 执行要求

- 逐个子任务验证无 bug 再下一步。
- 不改额外代码。
- 完成整个大型流程不缩水。
- 每块后重读 `workflow.md`。
