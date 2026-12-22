# 块3C逐项验收矩阵

来源：`tests/fixtures/xelatex-3c/acceptance.json`（与 `02-work-breakdown.md` 块 3C 逐字核对）。

状态标记：supported = 对应步骤已实现并验证（浏览器预览限制见 `3c-unimplemented.md`）；unavailable = 本机 TeX Live 2026 无该类/包，源码逐字保留且不伪造版式；raw-placeholder = 字面占位符，保持 Raw；raw-unimplemented = 只读 provider 或已登记归属但未建模语义，保持 Raw；raw-document-custom = 文档/自定义环境，保持 Raw。

## 文档类（19 个 D ID）

| ID | 文档类 | 选项（逐字） | 探针 | 步骤 | 状态 | 标记 | 备注 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| D007 | `examjh` | `answers, nolegalese, 11pt` | — | 2 | unavailable | unavailable | 本机 TeX Live 2026 无 examjh.cls（语料 Hefferon 项目类）；不伪造 profile。 |
| D028 | `examjh` | `noanswers, nolegalese, 11pt` | — | 2 | unavailable | unavailable | 本机 TeX Live 2026 无 examjh.cls（语料 Hefferon 项目类）；不伪造 profile。 |
| D030 | `examjh` | `11pt,answers` | — | 2 | unavailable | unavailable | 本机 TeX Live 2026 无 examjh.cls（语料 Hefferon 项目类）；不伪造 profile。 |
| D036 | `examjh` | `answers, nolegalese` | — | 2 | unavailable | unavailable | 本机 TeX Live 2026 无 examjh.cls（语料 Hefferon 项目类）；不伪造 profile。 |
| D044 | `exam` | `addpoints` | p01 | 2 | supported | — | addpoints 不改变页面寄存器；采用 exam 默认 letter 10pt 版芯。 |
| D045 | `examjh` | `11pt` | — | 2 | unavailable | unavailable | 本机 TeX Live 2026 无 examjh.cls（语料 Hefferon 项目类）；不伪造 profile。 |
| D056 | `exam` | `answers` | p02 | 2 | supported | — | answers 不改变页面寄存器。 |
| D103 | `exam` | `12pt` | p03 | 2 | supported | — | 12pt：parindent 18pt、baselineskip 14.5pt。 |
| D104 | `examjh` | `11pt,noanswers` | — | 2 | unavailable | unavailable | 本机 TeX Live 2026 无 examjh.cls（语料 Hefferon 项目类）；不伪造 profile。 |
| D105 | `examjh` | `answers` | — | 2 | unavailable | unavailable | 本机 TeX Live 2026 无 examjh.cls（语料 Hefferon 项目类）；不伪造 profile。 |
| D132 | `../../jh/examjh` | `11pt,spaceforname` | — | 2 | unavailable | unavailable | 路径式类名 ../../jh/examjh 不在本机 TeX Live 2026；不伪造 profile。 |
| D149 | `answers` | `fleqn,twoside` | — | 2 | unavailable | unavailable | 本机 TeX Live 2026 无 answers.cls（语料 Hefferon 项目类）。 |
| D204 | `exam` | — | p00 | 2 | supported | — | 默认 exam：letter 纸张、1in 左右边距、headheight/headsep 15pt、footskip 29pt。 |
| D205 | `exam` | `12pt,addpoints` | p04 | 2 | supported | — | 12pt,addpoints 与 12pt 相同。 |
| D206 | `exam` | `12pt,addpoints,answers` | p05 | 2 | supported | — | 12pt,addpoints,answers 与 12pt 相同。 |
| D207 | `exam` | `addpoints,12pt` | p06 | 2 | supported | — | 选项顺序不影响版式。 |
| D208 | `exam` | `answers,12pt` | p07 | 2 | supported | — | answers,12pt 与 12pt 相同。 |
| D209 | `exam` | `cancelspace` | p08 | 2 | supported | — | cancelspace 不改变页面寄存器。 |
| D216 | `lab` | `rerun=always` | — | 2 | unavailable | unavailable | 本机 TeX Live 2026 无 lab.cls。 |

## 宏包（18 个 P ID）

| ID | 宏包 | 选项（逐字） | 角色 | 步骤 | 状态 | 标记 | 备注 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| P049 | `xsim` | — | exercise | 3 | raw-unimplemented | unimplemented | 本机已安装；只做只读 provider 报告，不执行习题/答案数据库语义。 |
| P138 | `probsoln` | — | exercise | 3 | raw-unimplemented | unimplemented | 本机已安装；只做只读 provider 报告，defproblem 系列环境为源保真容器。 |
| P208 | `xsim` | `use-files` | exercise | 3 | raw-unimplemented | unimplemented | 本机已安装；use-files 逐字保留；只读 provider。 |
| P249 | `qhas` | — | exercise | 3 | unavailable | unavailable | 本机 TeX Live 2026 无 qhas.sty（语料本地包）；声明逐字保留。 |
| P270 | `xsim` | `clear-aux` | exercise | 3 | raw-unimplemented | unimplemented | 本机已安装；clear-aux 逐字保留。 |
| P289 | `exsheets` | — | exercise | 3 | raw-unimplemented | unimplemented | 本机已安装；只读 provider 报告，question/solution 源保真容器。 |
| P413 | `exsheets-listings` | — | exercise | 3 | raw-unimplemented | unimplemented | 本机已安装；只做只读 provider 报告，不重建题解列表环境。 |
| P609 | `xsimverb` | — | exercise | 3 | raw-unimplemented | unimplemented | 本机已安装；只做只读 provider 报告。 |
| P642 | `answerjh` | — | exercise | 3 | unavailable | unavailable | 本机 TeX Live 2026 无 answerjh.sty（语料本地包）。 |
| P643 | `answers` | — | exercise | 3 | raw-unimplemented | unimplemented | 本机已安装；只读 provider 报告，动态 \Newassociation 环境名不静态展开。 |
| P731 | `bookans` | `single,write` | exercise | 3 | unavailable | unavailable | 本机 TeX Live 2026 无 bookans.sty（语料本地包）。 |
| P732 | `bookjh` | — | exercise | 3 | unavailable | unavailable | 本机 TeX Live 2026 无 bookjh.sty（语料本地包）。 |
| P784 | `exsheets` | `<options>` | exercise | 3 | raw-placeholder | placeholder, unimplemented | 字面 <options> 为占位符，不是可解析选项；provider 标记 placeholder、unimplemented 且不可执行。 |
| P785 | `exsheets` | `use-ref` | exercise | 3 | raw-unimplemented | unimplemented | 本机已安装；use-ref 逐字保留。 |
| P979 | `probsoln` | `usedefaultargs` | exercise | 3 | raw-unimplemented | unimplemented | 本机已安装；usedefaultargs 逐字保留。 |
| P1038 | `texosquery` | — | utility | 3 | raw-unimplemented | unimplemented | 本机已安装；只读 provider 报告，不执行系统查询。 |
| P1064 | `usualjh` | — | exercise | 3 | unavailable | unavailable | 本机 TeX Live 2026 无 usualjh.sty（语料本地包）。 |
| P1072 | `xsim` | `no-files` | exercise | 3 | raw-unimplemented | unimplemented | 本机已安装；no-files 逐字保留。 |

## 环境（48 个 E ID）

| ID | 环境 | 步骤 | 状态 | 标记 | 备注 |
| --- | --- | --- | --- | --- | --- |
| E007 | `answer` | 3 | raw-document-custom | document-custom | 无本机标准提供者（answers 类动态关联或文档自定义）；整块环境保真 Raw。 |
| E010 | `solution` | 3 | supported | — | exam 类 / xsim / exsheets 共享的 1 可选参数解答容器；probsoln 的条件 solution 无参数，保持 Raw。 |
| E016 | `exercise` | 3 | supported | — | xsim 默认 exercise 环境；1 个可选参数与正文源保真。 |
| E018 | `question` | 3 | supported | — | exsheets question 环境；可选 [opts] 与可选 {points} 组留在环境边界。 |
| E020 | `hint` | 3 | raw-document-custom | document-custom | 无本机标准提供者（qhas/memsty 等本地定义）；整块环境保真 Raw。 |
| E029 | `exparts` | 3 | raw-document-custom | document-custom | answers.cls/answerjh 本地类定义（本机不可用）；整块环境保真 Raw。 |
| E033 | `ex` | 3 | raw-document-custom | document-custom | 无本机标准提供者；整块环境保真 Raw。 |
| E053 | `Mquestion` | 3 | raw-document-custom | document-custom | qhas 本地包定义（本机不可用）；整块环境保真 Raw。 |
| E059 | `sol` | 3 | raw-document-custom | document-custom | examjh 本地类定义（本机不可用）；整块环境保真 Raw。 |
| E061 | `prob` | 3 | raw-document-custom | document-custom | open-logic 等文档本地定义；整块环境保真 Raw。 |
| E062 | `questions` | 3 | supported | — | exam 类 questions 环境；无参数，正文源保真。 |
| E068 | `exparts*` | 3 | raw-document-custom | document-custom | answers.cls/answerjh 本地类定义（本机不可用）；整块环境保真 Raw。 |
| E070 | `problem` | 3 | raw-document-custom | document-custom | 无本机标准提供者；整块环境保真 Raw。 |
| E083 | `parts` | 3 | supported | — | exam 类 parts 环境；无参数，正文源保真。 |
| E085 | `tasks` | 3 | raw-unimplemented | unimplemented | tasks 宏包所有者已声明；未实现任务列表语义，保持 Raw。 |
| E108 | `exes` | 3 | raw-document-custom | document-custom | 无本机标准提供者；整块环境保真 Raw。 |
| E115 | `exercises` | 3 | raw-document-custom | document-custom | 无本机标准提供者；整块环境保真 Raw。 |
| E248 | `defproblem` | 3 | supported | — | probsoln defproblem 环境；2 个可选参数、1 个标签必选参数与尾随 [keys] 留在环境边界。 |
| E250 | `onlyproblem` | 3 | supported | — | probsoln onlyproblem 环境；1 个可选参数与正文源保真。 |
| E251 | `onlysolution` | 3 | supported | — | probsoln onlysolution 环境；1 个可选参数与正文源保真。 |
| E266 | `step` | 3 | raw-document-custom | document-custom | 无本机标准提供者；整块环境保真 Raw。 |
| E279 | `ans` | 3 | raw-document-custom | document-custom | answers.cls/answerjh 动态关联环境（本机不可用）；整块环境保真 Raw。 |
| E309 | `exercisegroup` | 3 | raw-document-custom | document-custom | 无本机标准提供者；整块环境保真 Raw。 |
| E332 | `procedure` | 3 | raw-document-custom | document-custom | LyryxMathStyle 等本地类定义；整块环境保真 Raw。 |
| E355 | `choices` | 3 | supported | — | exam 类 choices 环境；无参数，正文源保真。 |
| E373 | `probtag` | 3 | raw-document-custom | document-custom | open-logic 本地样式定义；整块环境保真 Raw。 |
| E404 | `oneparchoices` | 3 | supported | — | exam 类 oneparchoices 环境；无参数，正文源保真。 |
| E406 | `Question` | 3 | raw-document-custom | document-custom | 无本机标准提供者；整块环境保真 Raw。 |
| E433 | `oneparcheckboxes` | 3 | supported | — | exam 类 oneparcheckboxes 环境；无参数，正文源保真。 |
| E441 | `subparts` | 3 | supported | — | exam 类 subparts 环境；无参数，正文源保真。 |
| E465 | `exs` | 3 | raw-document-custom | document-custom | 无本机标准提供者；整块环境保真 Raw。 |
| E491 | `texercise` | 3 | raw-document-custom | document-custom | tcolorbox 文档示例本地定义；整块环境保真 Raw。 |
| E507 | `choice` | 3 | raw-document-custom | document-custom | 无本机标准提供者；整块环境保真 Raw。 |
| E526 | `multiplechoice` | 3 | raw-document-custom | document-custom | 无本机标准提供者；整块环境保真 Raw。 |
| E544 | `TheSolution` | 3 | supported | — | exam 类 TheSolution 环境；无参数，正文源保真。 |
| E624 | `shortsolution` | 3 | raw-document-custom | document-custom | xsim 示例文档本地定义；整块环境保真 Raw。 |
| E630 | `subsubparts` | 3 | supported | — | exam 类 subsubparts 环境；无参数，正文源保真。 |
| E678 | `checkboxes` | 3 | supported | — | exam 类 checkboxes 环境；无参数，正文源保真。 |
| E708 | `examtitle` | 3 | raw-document-custom | document-custom | 无本机标准提供者；整块环境保真 Raw。 |
| E709 | `exer` | 3 | raw-document-custom | document-custom | 无本机标准提供者；整块环境保真 Raw。 |
| E710 | `exlist` | 3 | raw-document-custom | document-custom | 无本机标准提供者；整块环境保真 Raw。 |
| E772 | `problemquote` | 3 | raw-document-custom | document-custom | memman 文档本地定义；整块环境保真 Raw。 |
| E780 | `question*` | 3 | supported | — | exsheets 家族 question* 环境（文档用 \NewQuSolPair 建立）；1 个可选参数、可选 {points} 组与正文源保真。 |
| E790 | `solution*` | 3 | supported | — | exsheets 家族 solution* 环境（文档用 \NewQuSolPair 建立）；1 个可选参数与正文源保真。 |
| E791 | `solutionbox` | 3 | supported | — | exam 类 solutionbox 环境；1 个必选宽度参数与正文源保真。 |
| E792 | `solutions` | 3 | raw-document-custom | document-custom | xsim 示例文档本地定义；整块环境保真 Raw。 |
| E816 | `verbexami` | 3 | raw-document-custom | document-custom | memman 文档本地定义；整块环境保真 Raw。 |
| E817 | `verbexamii` | 3 | raw-document-custom | document-custom | memman 文档本地定义；整块环境保真 Raw。 |
