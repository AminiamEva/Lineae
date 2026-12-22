# 块3B逐项验收矩阵

来源：`tests/fixtures/xelatex-3b/acceptance.json`（与 `02-work-breakdown.md` 块 3B 逐字核对）。

状态标记：supported = 对应步骤已实现并验证（浏览器预览限制见 `3b-unimplemented.md`）；unavailable = 本机 TeX Live 2026 无该类/包，源码逐字保留且不伪造版式；raw-placeholder = 字面占位符，保持 Raw；raw-unimplemented = 本机已安装或已声明归属但未建模语义，保持 Raw；raw-class-specific = 类专用环境，保持 Raw；raw-document-custom = 文档/自定义环境，保持 Raw。

## 文档类（48 个 D ID）

| ID | 文档类 | 选项（逐字） | 探针 | 步骤 | 状态 | 标记 | 备注 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| D010 | `beamer` | `9pt,t` | c02 | 2 | supported | — | 13 个 beamer 选项行均由类 profile 解析；51 例真实 XeLaTeX 探针数值与 profile 误差 < 0.001pt。 |
| D012 | `beamer` | `10pt,aspectratio=169` | c01 | 2 | supported | — | 16:9 幻灯片页幅 448.13×252.03bp。 |
| D014 | `beamer` | — | c00 | 2 | supported | — | 默认 11pt、4:3 比例。 |
| D019 | `beamer` | `9pt,t,handout` | c03 | 2 | supported | — | handout 不影响页面寄存器。 |
| D032 | `beamer` | `hyperref={pdfpagelabels=false},usepdftitle=false` | c10 | 2 | supported | — | 带花括号的 keyval 选项逐字解析，不被拆分。 |
| D033 | `beamer` | `usepdftitle=false,hyperref={pdfpagelabels=false}` | c10 | 2 | supported | — | 选项顺序与 D032 不同，页面寄存器相同。 |
| D040 | `beamer` | `9pt,t,serif,professionalfont,xcolor={table,dvipsnames},noamsthm` | c04 | 2 | supported | — | serif/professionalfont/xcolor/noamsthm 不改变页面尺寸。 |
| D057 | `IEEEtran` | `technote,a4paper,leqno` | c24 | 2 | supported | — | technote 9/10pt 专用版芯与页脚寄存器。 |
| D098 | `beamer` | `10pt` | c05 | 2 | supported | — | 显式 10pt。 |
| D101 | `elsarticle` | `preprint,12pt` | c28 | 2 | supported | — | 非 1p/3p/5p 模式使用标准版式公式；物理纸张固定 a4。 |
| D102 | `europasscv` | `english,a4paper` | c42 | 2 | supported | — | 默认 10pt 简历版式与居中页边距。 |
| D106 | `firmenci` | — | — | 2 | unavailable | unavailable | 本机 TeX Live 2026 无 firmenci.cls；不伪造 profile，选项按不支持类处理。 |
| D107 | `FPSAC2027` | `submission` | — | 2 | unavailable | unavailable | 本机 TeX Live 2026 无 FPSAC2027.cls。 |
| D108 | `IEEEtran` | `9pt,technote,a4paper` | c25 | 2 | supported | — | 9pt 仅与 technote 组合有效。 |
| D109 | `iso9000p` | `a4paper,twoside` | — | 2 | unavailable | unavailable | 本机 TeX Live 2026 无 iso9000p.cls。 |
| D112 | `protokol` | `a4paper,twoside` | — | 2 | unavailable | unavailable | 本机 TeX Live 2026 无 protokol.cls（与已安装的 protocol 不同）。 |
| D129 | `sn-jnl` | `pdflatex,sn-mathphys-num,iicol` | — | 2 | unavailable | unavailable | 本机 TeX Live 2026 无 sn-jnl.cls。 |
| D130 | `titlescreen` | — | — | 2 | unavailable | unavailable | 本机 TeX Live 2026 无 titlescreen.cls。 |
| D134 | `aastex701` | `linenumbers,trackchanges` | c40 | 2 | supported | — | AAS 701 单栏行号/修订标记不影响版芯寄存器。 |
| D150 | `apa6e` | — | c41 | 2 | supported | — | 12pt 双倍行距与 1in 页边距。 |
| D183 | `beamer` | `10pt,t` | c06 | 2 | supported | — | 10pt + t 顶部对齐。 |
| D184 | `beamer` | `9pt,t,serif,professionalfont,xcolor={table,dvipsnames}` | c11 | 2 | supported | — | 与 D040 相比无 noamsthm，页面相同。 |
| D185 | `beamer` | `aspectratio=169,hyperref={pdfpagelabels=false}` | c09 | 2 | supported | — | 16:9 + hyperref keyval。 |
| D186 | `beamer` | `demo` | c08 | 2 | supported | — | beamer 忽略未知类选项（KV@errx 被吞），保持默认版式。 |
| D187 | `beamer` | `t` | c07 | 2 | supported | — | 单个 t 选项。 |
| D197 | `checkin` | — | — | 2 | unavailable | unavailable | 本机 TeX Live 2026 无 checkin.cls。 |
| D200 | `computing` | — | — | 2 | unavailable | unavailable | 本机 TeX Live 2026 无 computing.cls。 |
| D201 | `elsarticle` | `<options>` | — | 2 | raw-placeholder | placeholder | 字面 <options> 为文档占位符，不是可解析类选项；保持 Raw 且不判定为受支持选项。 |
| D202 | `elsarticle` | `preprint,12pt,authoryear` | c29 | 2 | supported | — | authoryear 不改变版式。 |
| D203 | `europasscv` | `a4paper,nodocument,nologo,notitle,black,12pt` | c43 | 2 | supported | — | nodocument 模式固定 a4 + 12pt。 |
| D212 | `gedichte` | — | — | 2 | unavailable | unavailable | 本机 TeX Live 2026 无 gedichte.cls。 |
| D213 | `ibl` | — | — | 2 | unavailable | unavailable | 本机 TeX Live 2026 无 ibl.cls。 |
| D214 | `ieice` | `paper` | — | 2 | unavailable | unavailable | 本机 TeX Live 2026 无 ieice.cls。 |
| D217 | `letter` | — | c38 | 2 | supported | — | 标准 letter 类 10pt 默认版式。 |
| D218 | `llncs` | — | c39 | 2 | supported | — | LNCS 单字号、双面版式。 |
| D234 | `minutes` | `a4paper,twoside` | — | 2 | unavailable | unavailable | 本机 TeX Live 2026 无 minutes.cls。 |
| D235 | `moderncv` | `11pt,a4paper,sans` | c45 | 2 | supported | — | sans 不影响正文版芯。 |
| D238 | `poetry` | — | — | 2 | unavailable | unavailable | 本机 TeX Live 2026 无 poetry.cls。 |
| D239 | `powerdot` | `size=10pt,letterpaper,landscape,english,nopsheader,style=fyma,display=slidesnotes` | c46 | 2 | supported | — | 只接受已验证的精确 key=value 组合；未知/额外选项回退不支持。 |
| D240 | `protocol` | `a4paper,twoside` | c47 | 2 | supported | — | protocol 类双面 A4 页边距。 |
| D246 | `revtex4-1` | — | c36 | 2 | supported | — | REVTeX 4.1 默认单栏版芯。 |
| D247 | `revtex4-1` | `aps,prb,reprint` | c37 | 2 | supported | — | aps/prb/reprint 不改变探针寄存器。 |
| D277 | `seminar` | `fancybox,article` | c48 | 2 | supported | — | article 模式固定幻灯片尺寸参数。 |
| D278 | `seminar` | `landscape,rules` | c49 | 2 | supported | — | 幻灯片模式需 landscape 或 slidesonly。 |
| D279 | `seminar` | `slidesonly, semcolor, semrot, semlayer` | c50 | 2 | supported | — | 保留逗号后空格并逐字解析。 |
| D280 | `sn-jnl` | `pdflatex,sn-mathphys-num` | — | 2 | unavailable | unavailable | 本机 TeX Live 2026 无 sn-jnl.cls。 |
| D281 | `SNmult` | `graybox` | — | 2 | unavailable | unavailable | 本机 TeX Live 2026 无 SNmult.cls。 |
| D283 | `stacks-project` | — | — | 2 | unavailable | unavailable | 本机 TeX Live 2026 无 stacks-project.cls。 |

## 宏包（11 个 P ID）

| ID | 包 | 选项（逐字） | 角色 | 步骤 | 状态 | 标记 | 备注 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| P051 | `deslides` | — | slides | 3 | unavailable | unavailable | 本机 TeX Live 2026 无 deslides.sty；声明逐字保留。 |
| P073 | `present` | — | slides | 3 | unavailable | unavailable | 本机 TeX Live 2026 无 present.sty（语料为项目本地包）。 |
| P178 | `fr-fancy` | — | float-layout | 3 | raw-unimplemented | unimplemented | 本机已安装（floatrow 模块）；只做只读 provider 报告，不模拟浮动体版式。 |
| P224 | `contract` | — | legal | 3 | raw-unimplemented | unimplemented | 本机已安装；只做 provider 报告与 contract 环境归属，不模拟合同排版。 |
| P275 | `authblk` | — | author | 3 | raw-unimplemented | unimplemented | 本机已安装；只做 provider 报告，不重写作者/通讯地址语义。 |
| P362 | `authblk` | `affil-it` | author | 3 | raw-unimplemented | unimplemented | 本机已安装；affil-it 选项逐字保留。 |
| P423 | `fr-longtable` | — | float-layout | 3 | raw-unimplemented | unimplemented | 本机已安装（floatrow 模块）；只做只读 provider 报告。 |
| P899 | `ibltext` | — | document | 3 | unavailable | unavailable | 本机 TeX Live 2026 无 ibltext.sty（ibl 类配套包）。 |
| P958 | `orcidlink` | — | author | 3 | raw-unimplemented | unimplemented | 本机已安装；只做 provider 报告，不抓取 ORCID 或生成链接。 |
| P977 | `presentation` | — | slides | 3 | unavailable | unavailable | 本机 TeX Live 2026 无 presentation.sty（语料为项目本地包）。 |
| P1029 | `syllabus` | — | syllabus | 3 | unavailable | unavailable | 本机 TeX Live 2026 无 syllabus.sty（语料为项目本地包）。 |

## 环境（30 个 E ID）

| ID | 环境 | 步骤 | 状态 | 标记 | 备注 |
| --- | --- | --- | --- | --- | --- |
| E025 | `frame` | 3 | supported | — | beamer 类环境；overlay/选项/标题参数留在环境边界，正文可编辑且字节往返。 |
| E119 | `block` | 3 | supported | — | beamer 类环境；overlay 与标题参数留在环境边界。 |
| E143 | `credit` | 3 | raw-document-custom | document-custom | 无本机标准提供者；整块环境保真 Raw。 |
| E148 | `editorial` | 3 | raw-document-custom | document-custom | 无本机标准提供者；整块环境保真 Raw。 |
| E237 | `column` | 3 | supported | — | beamer 类环境；overlay/选项/宽度参数留在环境边界。 |
| E285 | `letter` | 3 | supported | — | letter 类与 scrlttr2 共用源保真容器；收件人参数与信件正文边界保留。 |
| E299 | `alertblock` | 3 | supported | — | beamer 类环境；overlay 与标题参数留在环境边界。 |
| E313 | `slide` | 3 | raw-document-custom | document-custom | 无本机标准提供者；整块环境保真 Raw。 |
| E319 | `columns` | 3 | supported | — | beamer 类环境；overlay 与选项留在环境边界。 |
| E320 | `ecvitemize` | 3 | raw-class-specific | class-specific | europasscv 类专用；只声明类归属，不猜测列表语义，保持 Raw。 |
| E344 | `framed` | 3 | raw-document-custom | document-custom | 无本机标准提供者；整块环境保真 Raw。 |
| E354 | `blockarray` | 3 | raw-document-custom | document-custom | blkarray 宏包环境未在 3B 选项行中声明；整块环境保真 Raw。 |
| E367 | `contract` | 3 | raw-unimplemented | unimplemented | contract 宏包所有者已声明；未实现合同排版语义，保持 Raw。 |
| E395 | `beamercolorbox` | 3 | supported | — | beamer 类环境；选项与颜色参数留在环境边界。 |
| E402 | `europasscv` | 3 | raw-class-specific | class-specific | europasscv 类专用；只声明类归属，不重建简历命令语义，保持 Raw。 |
| E412 | `steckbrief` | 3 | raw-document-custom | document-custom | 无本机标准提供者；整块环境保真 Raw。 |
| E424 | `exampleblock` | 3 | supported | — | beamer 类环境；overlay 与标题参数留在环境边界。 |
| E440 | `slide*` | 3 | raw-document-custom | document-custom | 无本机标准提供者；整块环境保真 Raw。 |
| E467 | `graphicalabstract` | 3 | raw-document-custom | document-custom | elsarticle 图形摘要未建模；整块环境保真 Raw。 |
| E468 | `highlights` | 3 | raw-document-custom | document-custom | elsarticle 亮点列表未建模；整块环境保真 Raw。 |
| E501 | `acknowledgments` | 3 | raw-document-custom | document-custom | 无本机标准提供者；整块环境保真 Raw。 |
| E553 | `ack` | 3 | raw-document-custom | document-custom | 无本机标准提供者；整块环境保真 Raw。 |
| E574 | `coverpages` | 3 | raw-document-custom | document-custom | 无本机标准提供者；整块环境保真 Raw。 |
| E595 | `lecture` | 3 | raw-document-custom | document-custom | 无本机标准提供者（ibltext 不可用）；整块环境保真 Raw。 |
| E603 | `mybeamer` | 3 | raw-document-custom | document-custom | 文档自定义环境；整块环境保真 Raw。 |
| E610 | `nameparts` | 3 | raw-document-custom | document-custom | 无本机标准提供者；整块环境保真 Raw。 |
| E671 | `biosketch` | 3 | raw-document-custom | document-custom | 无本机标准提供者；整块环境保真 Raw。 |
| E685 | `contribution` | 3 | raw-document-custom | document-custom | 无本机标准提供者；整块环境保真 Raw。 |
| E687 | `cvcolumns` | 3 | raw-document-custom | document-custom | moderncv 列宽环境未建模；整块环境保真 Raw。 |
| E724 | `infoaddress` | 3 | raw-document-custom | document-custom | 无本机标准提供者；整块环境保真 Raw。 |

注：探针编号 c00–c50 对应 51 例真实 XeLaTeX 探针，实测寄存器数值见 `tests/fixtures/xelatex-3b/measured.json`；探针脚本与日志不随仓库提交。
