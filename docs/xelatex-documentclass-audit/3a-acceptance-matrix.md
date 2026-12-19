# 块3A逐项验收矩阵

来源：`tests/fixtures/xelatex-3a/acceptance.json`（与 `02-work-breakdown.md` 逐字核对）。

状态标记：pending = 尚未完成对应步骤；supported = 对应步骤已实现并验证（浏览器预览限制见 `3a-unimplemented.md`）；unverified = 已实际尝试验证但受环境/依赖限制未成功，不作为支持；raw-placeholder = 字面占位符，保持 Raw；raw-version-sensitive = 版本敏感，保持 Raw/待验证；raw-class-specific = 类专用，保持 Raw；raw-document-custom = 文档/自定义候选，保持 Raw。

## 宏包（111 个 P ID）

| ID | 包 | 选项（逐字） | 步骤 | 状态 | 标记 | 备注 |
| --- | --- | --- | --- | --- | --- | --- |
| P085 | `makeidx` | — | 10 | supported | — | 第10步已验证真实 XeLaTeX+makeindex 闭环、`.idx/.ind/.ilg/.log` 新鲜产物、子项/范围/自定义标题与 PDF 文本/字体/bbox；浏览器仅静态分析；证据 `tests/bib/block-3a/evidence/step10-20261216/step10-report.json`；限制见 `3a-unimplemented.md` 第10步。 |
| P100 | `biblatex` | — | 4 | supported | — | 第4步已验证；证据 `tests/bib/block-3a/evidence/step4-20261216/step4-report.json`；限制见 `3a-unimplemented.md` 第4步。 |
| P122 | `cite` | — | 3 | supported | — | 第3步已验证；证据 `tests/bib/block-3a/evidence/step3-20261216/step3-report.json`；限制见 `3a-unimplemented.md` 第3步。 |
| P172 | `biblatex` | `style=alphabetic` | 4 | supported | — | 第4步已验证；证据 `tests/bib/block-3a/evidence/step4-20261216/step4-report.json`。 |
| P173 | `biblatex` | `style=authoryear,backend=biber` | 4 | supported | — | 第4步已验证；证据 `tests/bib/block-3a/evidence/step4-20261216/step4-report.json`。 |
| P181 | `natbib` | — | 3 | supported | — | 第3步已验证；证据 `tests/bib/block-3a/evidence/step3-20261216/step3-report.json`；限制见 `3a-unimplemented.md` 第3步。 |
| P191 | `biblatex-chicago` | — | 7 | supported | — | 第7步已验证默认 notes 模式与真实 XeLaTeX+Biber；同一文档多种示例声明只保留首次有效配置，其余源码不丢；证据 `tests/bib/block-3a/evidence/step7-20261216/step7-report.json`；限制见 `3a-unimplemented.md` 第7步。 |
| P217 | `biblatex` | `style=authortitle,backend=biber` | 4 | supported | — | 第4步已验证；证据 `tests/bib/block-3a/evidence/step4-20261216/step4-report.json`。 |
| P276 | `biblatex` | `style=apa` | 4 | unverified | unverified | 本机 TeX Live 2025 缺 `biblatex-apa.sty`/`apa.bbx`，未真实编译；不退回普通 author-year。证据 `tests/bib/block-3a/evidence/step4-20261216/step4-report.json`。 |
| P316 | `natbib` | `numbers,sort&compress` | 3 | supported | — | 第3步已验证；证据 `tests/bib/block-3a/evidence/step3-20261216/step3-report.json`；限制见 `3a-unimplemented.md` 第3步。 |
| P348 | `acronym` | — | 11 | supported | — | 第11步已验证 acronym v1.50 默认首用/后续/星号/复数/reset/逐 ID 状态、列表 widest 与 raw 边界；真实 XeLaTeX 多轮 `.aux` 收敛、中文/英文/混排 PDF 文本/字体/bbox；证据 `tests/bib/block-3a/evidence/step11-20261216/step11-report.json`；限制见 `3a-unimplemented.md` 第11步。 |
| P357 | `amsrefs` | `alphabetic` | 8 | supported | — | 第8步已验证直接 `\bib`、`.ltb`(`\bibselect`) 与真实 BibTeX 互操作；证据 `tests/bib/block-3a/evidence/step8-20261216/step8-report.json`；限制见 `3a-unimplemented.md` 第8步。 |
| P358 | `amsrefs` | `alphabetic,abbrev,lite` | 8 | supported | — | 第8步已验证直接 `\bib`、`.ltb`(`\bibselect`) 与真实 BibTeX 互操作（真实语料）；证据 `tests/bib/block-3a/evidence/step8-20261216/step8-report.json`；限制见 `3a-unimplemented.md` 第8步。 |
| P359 | `amsrefs` | `nobysame` | 8 | supported | — | 第8步已验证直接 `\bib`、`.ltb`(`\bibselect`) 与真实 BibTeX 互操作（真实语料）；证据 `tests/bib/block-3a/evidence/step8-20261216/step8-report.json`；限制见 `3a-unimplemented.md` 第8步。 |
| P368 | `biblatex` | `...` | 4 | raw-placeholder | placeholder | 字面 `...` 为文档占位符，不是可执行选项集；第4步已验证保持原始源码且不执行。 |
| P369 | `biblatex` | `backend=biber` | 4 | supported | — | 第4步已验证；证据 `tests/bib/block-3a/evidence/step4-20261216/step4-report.json`。 |
| P370 | `biblatex` | `backend=biber, style=alphabetic, doi=true, isbn=false, url=true, maxbibnames=99, maxalphanames=6, minalphanames=3` | 4 | supported | — | 第4步已验证；证据 `tests/bib/block-3a/evidence/step4-20261216/step4-report.json`。 |
| P371 | `biblatex` | `backend=biber, style=alphabetic, maxalphanames=5, maxnames=5` | 4 | supported | — | 第4步已验证；证据 `tests/bib/block-3a/evidence/step4-20261216/step4-report.json`。 |
| P372 | `biblatex` | `backend=biber, style=alphabetic, sorting=nyt` | 4 | supported | — | 第4步已验证；证据 `tests/bib/block-3a/evidence/step4-20261216/step4-report.json`。 |
| P373 | `biblatex` | `backend=biber, style=alphabetic, sorting=nyt, giveninits=true, maxbibnames=99, isbn=false, doi=true, url=true, eprint=true` | 4 | supported | — | 第4步已验证；证据 `tests/bib/block-3a/evidence/step4-20261216/step4-report.json`。 |
| P374 | `biblatex` | `backend=bibtex` | 4 | supported | — | 第4步已验证真实 BibTeX 后端；证据 `tests/bib/block-3a/evidence/step4-20261216/step4-report.json`。 |
| P375 | `biblatex` | `bibencoding=auto` | 4 | supported | — | 第4步已验证（ctexart 中文/混排）；证据 `tests/bib/block-3a/evidence/step4-20261216/step4-report.json`。 |
| P376 | `biblatex` | `bibencoding=latin1` | 4 | supported | — | 第4步已验证 Latin-1 字节解码；证据 `tests/bib/block-3a/evidence/step4-20261216/step4-report.json`。 |
| P377 | `biblatex` | `maxbibnames=99,sorting=nyt,giveninits=true,maxnames=10,backend=bibtex,block=space` | 4 | supported | — | 第4步已验证真实 BibTeX 与 block spacing；证据 `tests/bib/block-3a/evidence/step4-20261216/step4-report.json`。 |
| P378 | `biblatex` | `maxnames=99, backend=biber, style=numeric, sorting=nyt, giveninits=true` | 4 | supported | — | 第4步已验证；证据 `tests/bib/block-3a/evidence/step4-20261216/step4-report.json`。 |
| P379 | `biblatex` | `style=alphabetic, backend=biber, natbib=true, url=false, doi=false, isbn=false, eprint=false, maxbibnames=99` | 4 | supported | — | 第4步已验证；证据 `tests/bib/block-3a/evidence/step4-20261216/step4-report.json`。 |
| P380 | `biblatex` | `style=alphabetic,backend=biber` | 4 | supported | — | 第4步已验证；证据 `tests/bib/block-3a/evidence/step4-20261216/step4-report.json`。 |
| P381 | `biblatex` | `style=alphabetic,backref,url=false,maxnames=10,giveninits,isbn=false` | 4 | supported | — | 第4步已验证 backref；证据 `tests/bib/block-3a/evidence/step4-20261216/step4-report.json`。 |
| P382 | `biblatex` | `style=numeric,defernumbers,backend=biber` | 4 | supported | — | 第4步已验证 defernumbers；证据 `tests/bib/block-3a/evidence/step4-20261216/step4-report.json`。 |
| P383 | `biblatex` | `style=reading,backend=biber` | 4 | supported | — | 第4步已验证 annotation/abstract；证据 `tests/bib/block-3a/evidence/step4-20261216/step4-report.json`。 |
| P397 | `cite` | `noadjust` | 3 | supported | — | 第3步已验证；证据 `tests/bib/block-3a/evidence/step3-20261216/step3-report.json`；限制见 `3a-unimplemented.md` 第3步。 |
| P462 | `glossaries` | — | 12 | supported | — | 第12步已验证 glossaries 4.56 默认 postpunc `.`、makeglossaries+makeindex 真实闭环与 PDF 文本/字体/bbox；浏览器结构化条目/列表与产物行模型，外部定义/input/未支持选项保持 Raw；证据 `tests/bib/block-3a/evidence/step12-20261216/step12-report.json`；限制见 `3a-unimplemented.md` 第12步。 |
| P463 | `glossaries` | `sort=use` | 12 | supported | — | 第12步已验证 sort=use 与默认字母排序的真实 PDF 列表顺序差异及浏览器行顺序；证据 `tests/bib/block-3a/evidence/step12-20261216/step12-report.json`；限制见 `3a-unimplemented.md` 第12步。 |
| P464 | `glossaries-extra` | `postpunc=;` | 12 | supported | — | 第12步已验证 glossaries-extra 1.57 `postpunc=;`（分号）、`postpunc=none` 与默认无标点行为；证据 `tests/bib/block-3a/evidence/step12-20261216/step12-report.json`；限制见 `3a-unimplemented.md` 第12步。 |
| P518 | `imakeidx` | — | 10 | supported | — | 第10步已验证真实 XeLaTeX+自动 runsystem 与手动 xindy/texindy、多索引、中文/中英混排闭环及 PDF 文本/字体/bbox；浏览器仅静态分析；证据 `tests/bib/block-3a/evidence/step10-20261216/step10-report.json`；限制见 `3a-unimplemented.md` 第10步。 |
| P520 | `index` | — | 10 | supported | — | 第10步已验证多索引 `.idx/.ind` 与 `.ndx/.nnd`、texindy 中文/混排闭环及 PDF 文本/字体/bbox；浏览器仅静态分析；证据 `tests/bib/block-3a/evidence/step10-20261216/step10-report.json`；限制见 `3a-unimplemented.md` 第10步。 |
| P523 | `jurabib` | `commabeforerest,titleformat=commasep` | 9 | supported | — | 第9步已验证 jurabib 历史法律引用及 commabeforerest/titleformat=commasep 标点（jbendoc/jbgerdoc 可编译子例，真实 XeLaTeX+BibTeX）；与 biblatex 隔离，浏览器不生成 author-year 预览；证据 `tests/bib/block-3a/evidence/step9-20261216/step9-report.json`；限制见 `3a-unimplemented.md` 第9步。 |
| P544 | `natbib` | `numbers` | 3 | supported | — | 第3步已验证；证据 `tests/bib/block-3a/evidence/step3-20261216/step3-report.json`；限制见 `3a-unimplemented.md` 第3步。 |
| P545 | `natbib` | `numbers,sort` | 3 | supported | — | 第3步已验证；证据 `tests/bib/block-3a/evidence/step3-20261216/step3-report.json`；限制见 `3a-unimplemented.md` 第3步。 |
| P630 | `acro` | `accsupp` | 11 | raw-version-sensitive | version-sensitive | 版本敏感：本机 TeX Live 2025 acro 3.8 对 `accsupp` 加载选项警告、对 `accsupp=` 属性致命错误；保持 Raw，不静默改写为 `short-acc`；`short-acc/long-acc` 等 ActualText 属性单独建模；证据 `tests/bib/block-3a/evidence/step11-20261216/step11-report.json`；限制见 `3a-unimplemented.md` 第11步。 |
| P636 | `amsrefs` | — | 8 | supported | — | 第8步已验证直接 `\bib`、`.ltb`(`\bibselect`) 与真实 BibTeX 互操作；证据 `tests/bib/block-3a/evidence/step8-20261216/step8-report.json`；限制见 `3a-unimplemented.md` 第8步。 |
| P637 | `amsrefs` | `abbrev,alphabetic` | 8 | supported | — | 第8步已验证直接 `\bib`、`.ltb`(`\bibselect`) 与真实 BibTeX 互操作；证据 `tests/bib/block-3a/evidence/step8-20261216/step8-report.json`；限制见 `3a-unimplemented.md` 第8步。 |
| P638 | `amsrefs` | `alphabetic,backrefs,lite` | 8 | supported | — | 第8步已验证直接 `\bib`、`.ltb`(`\bibselect`) 与真实 BibTeX 互操作及 hyperref 回引；证据 `tests/bib/block-3a/evidence/step8-20261216/step8-report.json`；限制见 `3a-unimplemented.md` 第8步。 |
| P670 | `biblatex` | `backend=biber, style=alphabetic, sorting=ynt` | 5 | supported | — | 第5步已验证；证据 tests/bib/block-3a/evidence/step5-20261216/step5-report.json；限制见 3a-unimplemented.md 第5步。 |
| P671 | `biblatex` | `backend=biber, style=authoryear-icomp, sortlocale=de_DE, natbib=true, url=false, doi=true, eprint=false` | 5 | supported | — | 第5步已验证；证据 tests/bib/block-3a/evidence/step5-20261216/step5-report.json；限制见 3a-unimplemented.md 第5步。 |
| P672 | `biblatex` | `backend=biber,autolang=hyphen,sorting=none,style=numeric,maxbibnames=99,doi=false,isbn=false,maxcitenames=2` | 5 | supported | — | 第5步已验证（sorting=none、maxbibnames=99、doi/isbn=false、autolang=hyphen）；同时作为第 9 步 europasscv_bib_en.tex 的联合用例；证据 tests/bib/block-3a/evidence/step5-20261216/step5-report.json；限制见 3a-unimplemented.md 第5步。 |
| P673 | `biblatex` | `backref=true` | 5 | supported | — | 第5步已验证；证据 tests/bib/block-3a/evidence/step5-20261216/step5-report.json；限制见 3a-unimplemented.md 第5步。 |
| P674 | `biblatex` | `bibencoding=ascii` | 5 | supported | — | 第5步已验证真实 Biber 2.20/XeLaTeX 编译与日志：bibencoding=ascii 按 Biber 实际行为作为 UTF-8 输入读取；非法 UTF-8 字节由 Biber 以 U+FFFD 替换并退出 0（记录实际行为，不宣称拒绝非法字节）；证据 tests/bib/block-3a/evidence/step5-20261216/step5-report.json；限制见 3a-unimplemented.md 第5步。 |
| P675 | `biblatex` | `bibencoding=utf8` | 5 | supported | — | 第5步已验证真实 Biber 2.20/XeLaTeX 解码日志；非法 UTF-8 字节由 Biber 以 U+FFFD 替换并退出 0（记录实际行为）；证据 tests/bib/block-3a/evidence/step5-20261216/step5-report.json；限制见 3a-unimplemented.md 第5步。 |
| P676 | `biblatex` | `defernumbers=true` | 5 | supported | — | 第5步已验证真实 Biber 2.20/XeLaTeX 的 defernumbers 编号结果；证据 tests/bib/block-3a/evidence/step5-20261216/step5-report.json；限制见 3a-unimplemented.md 第5步。 |
| P677 | `biblatex` | `indexing,style=authortitle,autolang=hyphen,backend=biber` | 5 | supported | — | 第5步已验证；证据 tests/bib/block-3a/evidence/step5-20261216/step5-report.json；限制见 3a-unimplemented.md 第5步。 第10步联合索引闭环已验证；证据 `tests/bib/block-3a/evidence/step10-20261216/step10-report.json`，限制见 `3a-unimplemented.md` 第10步。 |
| P678 | `biblatex` | `indexing,style=authortitle,backend=biber` | 5 | supported | — | 第5步已验证；证据 tests/bib/block-3a/evidence/step5-20261216/step5-report.json；限制见 3a-unimplemented.md 第5步。 第10步联合多索引闭环已验证；证据 `tests/bib/block-3a/evidence/step10-20261216/step10-report.json`，限制见 `3a-unimplemented.md` 第10步。 |
| P679 | `biblatex` | `indexing=cite,style=authortitle,autolang=hyphen,backend=biber` | 5 | supported | — | 第5步已验证；证据 tests/bib/block-3a/evidence/step5-20261216/step5-report.json；限制见 3a-unimplemented.md 第5步。 第10步联合子项/层次索引闭环已验证；证据 `tests/bib/block-3a/evidence/step10-20261216/step10-report.json`，限制见 `3a-unimplemented.md` 第10步。 |
| P680 | `biblatex` | `safeinputenc` | 5 | supported | — | 第5步已在 ctexart 可执行上下文真实 XeLaTeX/Biber 编译并检查日志（Assuming data encoding utf8）；非法字节按 Biber U+FFFD 替换路径记录；证据 tests/bib/block-3a/evidence/step5-20261216/step5-report.json；限制见 3a-unimplemented.md 第5步。 |
| P681 | `biblatex` | `sorting=nty` | 5 | supported | — | 第5步已验证；证据 tests/bib/block-3a/evidence/step5-20261216/step5-report.json；限制见 3a-unimplemented.md 第5步。 |
| P682 | `biblatex` | `sorting=nyt` | 5 | supported | — | 第5步已验证；证据 tests/bib/block-3a/evidence/step5-20261216/step5-report.json；限制见 3a-unimplemented.md 第5步。 |
| P683 | `biblatex` | `sorting=nyt,style=authoryear` | 5 | supported | — | 第5步已验证；证据 tests/bib/block-3a/evidence/step5-20261216/step5-report.json；限制见 3a-unimplemented.md 第5步。 |
| P684 | `biblatex` | `sortlocale=auto` | 5 | supported | — | 第5步已验证；系统 Intl locale=zh-CN、LANG=LC_ALL=C.UTF-8、Biber 2.20 日志 sortlocale=auto 记录 en-US；证据 tests/bib/block-3a/evidence/step5-20261216/step5-report.json；限制见 3a-unimplemented.md 第5步。 |
| P685 | `biblatex` | `sortlocale=de` | 5 | supported | — | 第5步已验证；系统 Intl locale=zh-CN、Biber 2.20 日志 sortlocale=de 记录 de，Alpha<Älpler<Beta；证据 tests/bib/block-3a/evidence/step5-20261216/step5-report.json；限制见 3a-unimplemented.md 第5步。 |
| P686 | `biblatex` | `style=alphabetic-verb,backend=biber` | 5 | supported | — | 第5步已验证；证据 tests/bib/block-3a/evidence/step5-20261216/step5-report.json；限制见 3a-unimplemented.md 第5步。 |
| P687 | `biblatex` | `style=alphabetic,defernumbers,backend=biber` | 5 | supported | — | 第5步已验证；证据 tests/bib/block-3a/evidence/step5-20261216/step5-report.json；限制见 3a-unimplemented.md 第5步。 |
| P688 | `biblatex` | `style=authortitle-comp,backend=biber` | 6 | supported | — | 第6步已验证；证据 tests/bib/block-3a/evidence/step6-20261216/step6-report.json；限制见 3a-unimplemented.md 第6步。 |
| P689 | `biblatex` | `style=authortitle-ibid,backend=biber` | 6 | supported | — | 第6步已验证；证据 tests/bib/block-3a/evidence/step6-20261216/step6-report.json；限制见 3a-unimplemented.md 第6步。 |
| P690 | `biblatex` | `style=authortitle-icomp,backend=biber` | 6 | supported | — | 第6步已验证；证据 tests/bib/block-3a/evidence/step6-20261216/step6-report.json；限制见 3a-unimplemented.md 第6步。 |
| P691 | `biblatex` | `style=authortitle-tcomp,backend=biber` | 6 | supported | — | 第6步已验证；证据 tests/bib/block-3a/evidence/step6-20261216/step6-report.json；限制见 3a-unimplemented.md 第6步。 |
| P692 | `biblatex` | `style=authortitle-terse,backend=biber` | 6 | supported | — | 第6步已验证；证据 tests/bib/block-3a/evidence/step6-20261216/step6-report.json；限制见 3a-unimplemented.md 第6步。 |
| P693 | `biblatex` | `style=authortitle-ticomp,backend=biber` | 6 | supported | — | 第6步已验证；证据 tests/bib/block-3a/evidence/step6-20261216/step6-report.json；限制见 3a-unimplemented.md 第6步。 |
| P694 | `biblatex` | `style=authoryear-comp,backend=biber` | 6 | supported | — | 第6步已验证；证据 tests/bib/block-3a/evidence/step6-20261216/step6-report.json；限制见 3a-unimplemented.md 第6步。 |
| P695 | `biblatex` | `style=authoryear-ibid,backend=biber` | 6 | supported | — | 第6步已验证；证据 tests/bib/block-3a/evidence/step6-20261216/step6-report.json；限制见 3a-unimplemented.md 第6步。 |
| P696 | `biblatex` | `style=authoryear-icomp,backend=biber` | 6 | supported | — | 第6步已验证；证据 tests/bib/block-3a/evidence/step6-20261216/step6-report.json；限制见 3a-unimplemented.md 第6步。 |
| P697 | `biblatex` | `style=authoryear, alldates=short, alldatesusetime=true, alltimes=12h, datezeros=false, dateera=secular, dateeraauto=600, dateuncertain=true, datecirca=true, sorting=none, backend=biber` | 6 | supported | — | 第6步已验证；证据 tests/bib/block-3a/evidence/step6-20261216/step6-report.json；限制见 3a-unimplemented.md 第6步。 |
| P698 | `biblatex` | `style=authoryear,datamodel=93-nameparts,backend=biber, autolang=hyphen` | 6 | supported | — | 第6步已验证项目 .dbx 数据模型经 Biber 加载；缺失 .dbx 的上游回退被验收拒绝，浏览器不执行 TeX；证据 tests/bib/block-3a/evidence/step6-20261216/step6-report.json；限制见 3a-unimplemented.md 第6步。 |
| P699 | `biblatex` | `style=authoryear,datamodel=95-customlists,backend=biber` | 6 | supported | — | 第6步已验证项目 .dbx 数据模型经 Biber 加载；缺失 .dbx 的上游回退被验收拒绝，浏览器不执行 TeX；证据 tests/bib/block-3a/evidence/step6-20261216/step6-report.json；限制见 3a-unimplemented.md 第6步。 |
| P700 | `biblatex` | `style=authoryear,labelnumber,defernumbers,backend=biber` | 6 | supported | — | 第6步已验证；证据 tests/bib/block-3a/evidence/step6-20261216/step6-report.json；限制见 3a-unimplemented.md 第6步。 |
| P701 | `biblatex` | `style=authoryear,sortcites,sorting=ynt,backend=biber` | 6 | supported | — | 第6步已验证；证据 tests/bib/block-3a/evidence/step6-20261216/step6-report.json；限制见 3a-unimplemented.md 第6步。 |
| P702 | `biblatex` | `style=debug,backend=biber` | 6 | supported | — | 第6步已验证真实 XeLaTeX/Biber 的 debug/draft 可见输出；浏览器不模拟样式标题、不伪造标签（styleMode=null）；证据 tests/bib/block-3a/evidence/step6-20261216/step6-report.json；限制见 3a-unimplemented.md 第6步。 |
| P703 | `biblatex` | `style=draft,backend=biber` | 6 | supported | — | 第6步已验证真实 XeLaTeX/Biber 的 debug/draft 可见输出；浏览器不模拟样式标题、不伪造标签（styleMode=null）；证据 tests/bib/block-3a/evidence/step6-20261216/step6-report.json；限制见 3a-unimplemented.md 第6步。 |
| P704 | `biblatex` | `style=numeric-comp,sorting=nyt, maxnames=8,minnames=8,abbreviate=false,backend=biber, bibencoding=latin1,texencoding=ascii` | 6 | supported | — | 第6步已验证 latin1/ascii 真实后端约束：ASCII-only .bbl 转义、PDF 重音正确且无 CJK 字体；证据 tests/bib/block-3a/evidence/step6-20261216/step6-report.json；限制见 3a-unimplemented.md 第6步。 |
| P705 | `biblatex` | `style=numeric-comp,subentry,backend=biber` | 6 | supported | — | 第6步已验证；证据 tests/bib/block-3a/evidence/step6-20261216/step6-report.json；限制见 3a-unimplemented.md 第6步。 |
| P706 | `biblatex` | `style=numeric-verb,subentry,backend=biber` | 6 | supported | — | 第6步已验证；证据 tests/bib/block-3a/evidence/step6-20261216/step6-report.json；限制见 3a-unimplemented.md 第6步。 |
| P707 | `biblatex` | `style=numeric, sorting=none, defernumbers=true, backend=biber` | 6 | supported | — | 第6步已验证；证据 tests/bib/block-3a/evidence/step6-20261216/step6-report.json；限制见 3a-unimplemented.md 第6步。 |
| P708 | `biblatex` | `style=numeric,backend=biber` | 6 | supported | — | 第6步已验证；证据 tests/bib/block-3a/evidence/step6-20261216/step6-report.json；限制见 3a-unimplemented.md 第6步。 |
| P709 | `biblatex` | `style=numeric,subentry,backend=biber` | 6 | supported | — | 第6步已验证；证据 tests/bib/block-3a/evidence/step6-20261216/step6-report.json；限制见 3a-unimplemented.md 第6步。 |
| P710 | `biblatex` | `style=reading,abstract=false,backend=biber` | 6 | supported | — | 第6步已验证；证据 tests/bib/block-3a/evidence/step6-20261216/step6-report.json；限制见 3a-unimplemented.md 第6步。 |
| P711 | `biblatex` | `style=verbose-ibid,backend=biber` | 6 | supported | — | 第6步已验证；证据 tests/bib/block-3a/evidence/step6-20261216/step6-report.json；限制见 3a-unimplemented.md 第6步。 |
| P712 | `biblatex` | `style=verbose-inote,backend=biber` | 6 | supported | — | 第6步已验证；证据 tests/bib/block-3a/evidence/step6-20261216/step6-report.json；限制见 3a-unimplemented.md 第6步。 |
| P713 | `biblatex` | `style=verbose-note,backend=biber` | 6 | supported | — | 第6步已验证；证据 tests/bib/block-3a/evidence/step6-20261216/step6-report.json；限制见 3a-unimplemented.md 第6步。 |
| P714 | `biblatex` | `style=verbose-trad1,backend=biber` | 6 | supported | — | 第6步已验证；证据 tests/bib/block-3a/evidence/step6-20261216/step6-report.json；限制见 3a-unimplemented.md 第6步。 |
| P715 | `biblatex` | `style=verbose-trad2,backend=biber` | 6 | supported | — | 第6步已验证；证据 tests/bib/block-3a/evidence/step6-20261216/step6-report.json；限制见 3a-unimplemented.md 第6步。 |
| P716 | `biblatex` | `style=verbose-trad3,backend=biber` | 6 | supported | — | 第6步已验证；证据 tests/bib/block-3a/evidence/step6-20261216/step6-report.json；限制见 3a-unimplemented.md 第6步。 |
| P717 | `biblatex` | `style=verbose,backend=biber` | 6 | supported | — | 第6步已验证；证据 tests/bib/block-3a/evidence/step6-20261216/step6-report.json；限制见 3a-unimplemented.md 第6步。 |
| P718 | `biblatex-chicago` | `authordate-trad,backend=biber` | 7 | supported | — | 第7步已验证 authordate-trad 真实 XeLaTeX+Biber；证据 `tests/bib/block-3a/evidence/step7-20261216/step7-report.json`；限制见 `3a-unimplemented.md` 第7步。 |
| P719 | `biblatex-chicago` | `authordate-trad,backend=biber,autolang=none,booklongxref=false, postnotepunct,compresspages,strict` | 7 | supported | — | 第7步已验证官方 `cms-trad-sample.tex`（preamble babel 语言在验收副本内适配；原语料未改）；证据 `tests/bib/block-3a/evidence/step7-20261216/step7-report.json`；限制见 `3a-unimplemented.md` 第7步。 |
| P720 | `biblatex-chicago` | `authordate-trad,backend=biber,autolang=none,booklongxref=false, postnotepunct,compresspages,strict,annotation` | 7 | supported | — | 第7步已验证官方 `cms-trad-appendix.tex`（preamble babel 语言在验收副本内适配；原语料未改）；证据 `tests/bib/block-3a/evidence/step7-20261216/step7-report.json`；限制见 `3a-unimplemented.md` 第7步。 |
| P721 | `biblatex-chicago` | `authordate,backend=biber` | 7 | supported | — | 第7步已验证 authordate 真实 XeLaTeX+Biber；证据 `tests/bib/block-3a/evidence/step7-20261216/step7-report.json`；限制见 `3a-unimplemented.md` 第7步。 |
| P722 | `biblatex-chicago` | `authordate,backend=biber,autolang=none,booklongxref=false, postnotepunct,compresspages,strict,annotation,cmsbreakurl, formatbib=minwo` | 7 | supported | — | 第7步已验证官方 `cms-dates-intro.tex`（preamble babel 语言在验收副本内适配；原语料未改）；证据 `tests/bib/block-3a/evidence/step7-20261216/step7-report.json`；限制见 `3a-unimplemented.md` 第7步。 |
| P723 | `biblatex-chicago` | `authordate,backend=biber,autolang=none,booklongxref=false, postnotepunct,compresspages,strict,cmsbreakurl,cmsnameparts` | 7 | supported | — | 第7步已验证官方 `cms-dates-sample.tex`（preamble babel 语言在验收副本内适配，中文 babelfont/tag 与语料原文件未改）；证据 `tests/bib/block-3a/evidence/step7-20261216/step7-report.json`；限制见 `3a-unimplemented.md` 第7步。 |
| P724 | `biblatex-chicago` | `authordate16,backend=biber` | 7 | supported | — | 第7步已验证 authordate16 独立配置/真实输出（旧版 DOI 与页码格式），不静默映射为当前 authordate；证据 `tests/bib/block-3a/evidence/step7-20261216/step7-report.json`；限制见 `3a-unimplemented.md` 第7步。 |
| P725 | `biblatex-chicago` | `notes,backend=biber` | 7 | supported | — | 第7步已验证 notes 真实 XeLaTeX+Biber；证据 `tests/bib/block-3a/evidence/step7-20261216/step7-report.json`；限制见 `3a-unimplemented.md` 第7步。 |
| P726 | `biblatex-chicago` | `notes,short,backend=biber` | 7 | supported | — | 第7步已验证 notes short 真实 XeLaTeX+Biber；证据 `tests/bib/block-3a/evidence/step7-20261216/step7-report.json`；限制见 `3a-unimplemented.md` 第7步。 |
| P727 | `biblatex-chicago` | `notes,strict,backend=biber,autolang=other, booklongxref=false,compresspages,related=true` | 7 | supported | — | 第7步已验证官方 `cms-legal-sample.tex`；证据 `tests/bib/block-3a/evidence/step7-20261216/step7-report.json`；限制见 `3a-unimplemented.md` 第7步。 |
| P728 | `biblatex-chicago` | `notes,strict,backend=biber,autolang=other,cmsbreakurl, booklongxref=false,annotation,compresspages,formatbib=min` | 7 | supported | — | 第7步已验证官方 `cms-notes-intro.tex`（验收副本在内存中等效中和本机 `cmsdocs.sty` 多余 `\show`；语料原文件未改）；证据 `tests/bib/block-3a/evidence/step7-20261216/step7-report.json`；限制见 `3a-unimplemented.md` 第7步。 |
| P729 | `biblatex-chicago` | `notes,strict,backend=biber,autolang=other,cmsbreakurl, booklongxref=false,compresspages, noteref=section,noterefintro=introduction` | 7 | supported | — | 第7步已验证官方 `cms-noteref-demo.tex`；证据 `tests/bib/block-3a/evidence/step7-20261216/step7-report.json`；限制见 `3a-unimplemented.md` 第7步（该样本 PDF 无 URL 输出）。 |
| P730 | `biblatex-chicago` | `notes,strict,backend=biber,autolang=other,cmsbreakurl, booklongxref=false,compresspages,cmsnameparts` | 7 | supported | — | 第7步已验证官方 `cms-notes-sample.tex`（中文/混排与字体核对）；证据 `tests/bib/block-3a/evidence/step7-20261216/step7-report.json`；限制见 `3a-unimplemented.md` 第7步。 |
| P782 | `europasscv-bibliography` | — | 9 | raw-class-specific | class-specific | 类专用：第9步已在 europasscv 类及 P672 biblatex 配置中真实 XeLaTeX+Biber 验收（原样本与中文/混排用例），浏览器不伪造标签且类外不视作可执行配套；证据 `tests/bib/block-3a/evidence/step9-20261216/step9-report.json`；限制见 `3a-unimplemented.md` 第9步。 |
| P855 | `glossaries` | `nonumberlist` | 12 | supported | — | 第12步已验证 nonumberlist 隐藏 PDF location 但保留标点、`.glo` 仍记录 location；浏览器 `numberList=false` 且不伪造页码；证据 `tests/bib/block-3a/evidence/step12-20261216/step12-report.json`；限制见 `3a-unimplemented.md` 第12步。 |
| P856 | `glossaries` | `xindy,toc,section=section` | 12 | supported | — | 第12步已验证真实 makeglossaries+xindy 排序、`.aux` contentsline TOC 条目与 section 级标题；计划引用的 texse-18483 与配置不符，实际配置见 activation-functions main.tex，且该完整语料因 `\pdfoutput` 在 XeLaTeX 下预期失败，证据改用同配置+原 glossary.tex；证据 `tests/bib/block-3a/evidence/step12-20261216/step12-report.json`；限制见 `3a-unimplemented.md` 第12步。 |
| P864 | `hicite` | `journalfonts,italcase` | 9 | unverified | unverified | 第9步未验证：本机 TeX Live 2025 缺 `histrings.sty`/`hisort.sty`/`hiabbrev.sty`，hicite 2022/07/20 与 modbook 的 sample/book.tex 真实 XeLaTeX 尝试失败；不替换包，浏览器仅声明法律引用模型、不猜 author-year；证据 `tests/bib/block-3a/evidence/step9-20261216/step9-report.json`；见 `3a-unimplemented.md` 第9步。 |
| P947 | `natbib` | `...` | 3 | raw-placeholder | placeholder | 字面占位符，保持原始源码；第3步已验证占位配置不执行、不产生模型且源码往返一致。 |
| P948 | `natbib` | `authoryear` | 3 | supported | — | 第3步已验证；证据 `tests/bib/block-3a/evidence/step3-20261216/step3-report.json`；限制见 `3a-unimplemented.md` 第3步。 |
| P949 | `natbib` | `round` | 3 | supported | — | 第3步已验证；证据 `tests/bib/block-3a/evidence/step3-20261216/step3-report.json`；限制见 `3a-unimplemented.md` 第3步。 |

## 环境（12 个 E ID）

| ID | 环境 | 步骤 | 提供者 | 状态 | 标记 | 备注 |
| --- | --- | --- | --- | --- | --- | --- |
| E107 | `thebibliography` | 2 | kernel/class (local or class definition takes priority) | supported | — | 标准类显式 thebibliography 条目导入/无损写回、默认/显式标签与引用模型；不调用 BibTeX。见 `3a-unimplemented.md` 第2步限制。 |
| E170 | `refsection` | 4 | biblatex | supported | — | 第4步已验证局部 refsection 标签与书目语义；证据 `tests/bib/block-3a/evidence/step4-20261216/step4-report.json`。 |
| E196 | `bibexample` | 13 | document/custom | raw-document-custom | document-custom | jurabib 英/德手册文档环境候选，不是宏包标准书目列表；第9步已确认即使有局部定义也保持整个环境 Raw 往返；证据 `tests/bib/block-3a/evidence/step9-20261216/step9-report.json`。 |
| E236 | `bibsample` | 13 | document/custom | raw-document-custom | document-custom | biblatex author-year 示例文档自定义环境候选；保持 Raw。 |
| E396 | `bibdiv` | 8 | amsrefs | supported | — | bibliography 外层/标题，与 biblist 分工；amsrefs 提供者结构导入与无损写回已验证；证据 `tests/bib/block-3a/evidence/step8-20261216/step8-report.json`。 |
| E397 | `biblist` | 8 | amsrefs | supported | — | 实际列表；没有 thebibliography 相同必选最宽标签参数；直接 `\bib` 条目结构化、未知字段/宏保持 Raw；证据 `tests/bib/block-3a/evidence/step8-20261216/step8-report.json`。 |
| E399 | `citations` | 13 | document/custom | raw-document-custom | document-custom | 来自 LaTeX News 文档的出现，不能自动视为 bibliography；保持 Raw。 |
| E437 | `refsegment` | 4 | biblatex | supported | — | 第4步已验证全局标签后缀与 segment 语义，区别于 refsection；证据 `tests/bib/block-3a/evidence/step4-20261216/step4-report.json`。 |
| E554 | `acronym` | 11 | acronym | supported | — | acronym 环境由 pinned acronym 1.50 提供并归属；结构化为列表节点，保留重复 `\acro` 行与 widest 可选标签，局部/类/未解析覆盖保持 Raw；证据 `tests/bib/block-3a/evidence/step11-20261216/step11-report.json`。 |
| E636 | `theglossary` | 12 | glossaries/glossaries-extra (class or local override boundary) | supported | — | 第12步已验证仅 glossaries/glossaries-extra 拥有时可结构化 `theglossary`（生成 `.gls` 边界）；局部重定义、memoir/未解析归属与显式作者环境保持 Raw；证据 `tests/bib/block-3a/evidence/step12-20261216/step12-report.json`；限制见 `3a-unimplemented.md` 第12步。 |
| E637 | `theindex` | 10 | index packages/class (local override boundary) | supported | — | 标准类及 index/imakeidx 拥有时结构导入/无损写回与真实索引闭环已验证；memoir 自定义边界、局部覆盖、多索引宏包/未知选项等不可证明情形保持 Raw；证据 `tests/bib/block-3a/evidence/step10-20261216/step10-report.json`；限制见 `3a-unimplemented.md` 第10步。 |
| E670 | `bibitemlist` | 13 | document/custom | raw-document-custom | document-custom | memoir 文档环境候选，先按文档/自定义上下文处理；保持 Raw。 |

## 第 14 步最终逐项能力表（逐 ID）

本表由 `tests/bib/block-3a-step14.mjs` 从 `tests/fixtures/xelatex-3a/acceptance.json` 与第 14 步重跑证据报告生成。

分类：静态支持并有浏览器测试 / 有真实 XeLaTeX+外部工具 PDF 证据 / 有意 Raw / 未验证及原因。P782 在 europasscv 类内有真实 PDF 证据并在类外保持有意 Raw；其余 Raw/未验证 ID 逐项给出原因，不用同包其他选项的成功覆盖。

证据目录：`tests/bib/block-3a/evidence/step14-20261216/`。工具版本、每步命令/退出码/日志、适用产物与稳定哈希见 `step14-report.json` 及各 `stepN-report.json`。

第 14 步重跑命令/退出码/日志与稳定 SHA-256 见 `tests/bib/block-3a/evidence/step14-20261216/step14-report.json`（123 项、0 errors）；本表逐项分类不使用同包另一选项的成功覆盖失败的 ID。

### 宏包（111 项）

| ID | 包 | 选项（逐字） | 分类 | 证据/边界 |
| --- | --- | --- | --- | --- |
| P085 | `makeidx` | — | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step10-report.json；静态/浏览器测试：tests/environment-definitions.test.mjs、tests/references.test.mjs、step10 browser static checks。 |
| P100 | `biblatex` | — | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step4-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/references.test.mjs、step4 browserModel/scopeIsolation。 |
| P122 | `cite` | — | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step3-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/ui/citation-library.test.mjs、tests/references.test.mjs。 |
| P172 | `biblatex` | `style=alphabetic` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step4-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/references.test.mjs、step4 browserModel/scopeIsolation。 |
| P173 | `biblatex` | `style=authoryear,backend=biber` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step4-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/references.test.mjs、step4 browserModel/scopeIsolation。 |
| P181 | `natbib` | — | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step3-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/ui/citation-library.test.mjs、tests/references.test.mjs。 |
| P191 | `biblatex-chicago` | — | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step7-report.json、step13-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/references.test.mjs、step7 browser/history。 |
| P217 | `biblatex` | `style=authortitle,backend=biber` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step4-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/references.test.mjs、step4 browserModel/scopeIsolation。 |
| P276 | `biblatex` | `style=apa` | 未验证及原因 | 本机 TeX Live 2025 缺 biblatex-apa.sty/依赖（apa.bbx 存在但样式依赖不全），未真实编译；不退回普通 author-year。 证据：step4-report.json。 |
| P316 | `natbib` | `numbers,sort&compress` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step3-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/ui/citation-library.test.mjs、tests/references.test.mjs。 |
| P348 | `acronym` | — | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step11-report.json；静态/浏览器测试：tests/block-3a-step11.test.mjs、step11 browser/history。 |
| P357 | `amsrefs` | `alphabetic` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step8-report.json；静态/浏览器测试：tests/block-3a-step1.test.mjs、tests/environment-definitions.test.mjs、step8 browser/history。 |
| P358 | `amsrefs` | `alphabetic,abbrev,lite` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step8-report.json；静态/浏览器测试：tests/block-3a-step1.test.mjs、tests/environment-definitions.test.mjs、step8 browser/history。 |
| P359 | `amsrefs` | `nobysame` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step8-report.json；静态/浏览器测试：tests/block-3a-step1.test.mjs、tests/environment-definitions.test.mjs、step8 browser/history。 |
| P368 | `biblatex` | `...` | 有意 Raw | 字面 ... 为文档占位符，不是可执行选项集，保持源码保真 Raw。 证据：step4-report.json、step13-report.json。 |
| P369 | `biblatex` | `backend=biber` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step4-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/references.test.mjs、step4 browserModel/scopeIsolation。 |
| P370 | `biblatex` | `backend=biber, style=alphabetic, doi=true, isbn=false, url=true, maxbibnames=99, maxalphanames=6, minalphanames=3` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step4-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/references.test.mjs、step4 browserModel/scopeIsolation。 |
| P371 | `biblatex` | `backend=biber, style=alphabetic, maxalphanames=5, maxnames=5` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step4-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/references.test.mjs、step4 browserModel/scopeIsolation。 |
| P372 | `biblatex` | `backend=biber, style=alphabetic, sorting=nyt` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step4-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/references.test.mjs、step4 browserModel/scopeIsolation。 |
| P373 | `biblatex` | `backend=biber, style=alphabetic, sorting=nyt, giveninits=true, maxbibnames=99, isbn=false, doi=true, url=true, eprint=true` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step4-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/references.test.mjs、step4 browserModel/scopeIsolation。 |
| P374 | `biblatex` | `backend=bibtex` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step4-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/references.test.mjs、step4 browserModel/scopeIsolation。 |
| P375 | `biblatex` | `bibencoding=auto` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step4-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/references.test.mjs、step4 browserModel/scopeIsolation。 |
| P376 | `biblatex` | `bibencoding=latin1` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step4-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/references.test.mjs、step4 browserModel/scopeIsolation。 |
| P377 | `biblatex` | `maxbibnames=99,sorting=nyt,giveninits=true,maxnames=10,backend=bibtex,block=space` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step4-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/references.test.mjs、step4 browserModel/scopeIsolation。 |
| P378 | `biblatex` | `maxnames=99, backend=biber, style=numeric, sorting=nyt, giveninits=true` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step4-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/references.test.mjs、step4 browserModel/scopeIsolation。 |
| P379 | `biblatex` | `style=alphabetic, backend=biber, natbib=true, url=false, doi=false, isbn=false, eprint=false, maxbibnames=99` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step4-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/references.test.mjs、step4 browserModel/scopeIsolation。 |
| P380 | `biblatex` | `style=alphabetic,backend=biber` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step4-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/references.test.mjs、step4 browserModel/scopeIsolation。 |
| P381 | `biblatex` | `style=alphabetic,backref,url=false,maxnames=10,giveninits,isbn=false` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step4-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/references.test.mjs、step4 browserModel/scopeIsolation。 |
| P382 | `biblatex` | `style=numeric,defernumbers,backend=biber` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step4-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/references.test.mjs、step4 browserModel/scopeIsolation。 |
| P383 | `biblatex` | `style=reading,backend=biber` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step4-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/references.test.mjs、step4 browserModel/scopeIsolation。 |
| P397 | `cite` | `noadjust` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step3-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/ui/citation-library.test.mjs、tests/references.test.mjs。 |
| P462 | `glossaries` | — | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step12-report.json；静态/浏览器测试：tests/block-3a-step12.test.mjs、step12 browser/history。 |
| P463 | `glossaries` | `sort=use` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step12-report.json；静态/浏览器测试：tests/block-3a-step12.test.mjs、step12 browser/history。 |
| P464 | `glossaries-extra` | `postpunc=;` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step12-report.json；静态/浏览器测试：tests/block-3a-step12.test.mjs、step12 browser/history。 |
| P518 | `imakeidx` | — | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step10-report.json；静态/浏览器测试：tests/environment-definitions.test.mjs、tests/references.test.mjs、step10 browser static checks。 |
| P520 | `index` | — | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step10-report.json；静态/浏览器测试：tests/environment-definitions.test.mjs、tests/references.test.mjs、step10 browser static checks。 |
| P523 | `jurabib` | `commabeforerest,titleformat=commasep` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step9-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、step9 browser/history。 |
| P544 | `natbib` | `numbers` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step3-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/ui/citation-library.test.mjs、tests/references.test.mjs。 |
| P545 | `natbib` | `numbers,sort` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step3-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/ui/citation-library.test.mjs、tests/references.test.mjs。 |
| P630 | `acro` | `accsupp` | 有意 Raw | 版本敏感：本机 TeX Live 2025 acro 3.8（2022/04/01）对 accsupp 加载选项/属性不支持；保持 Raw，不改写为 short-acc。 证据：step11-report.json、step13-report.json。 |
| P636 | `amsrefs` | — | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step8-report.json；静态/浏览器测试：tests/block-3a-step1.test.mjs、tests/environment-definitions.test.mjs、step8 browser/history。 |
| P637 | `amsrefs` | `abbrev,alphabetic` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step8-report.json；静态/浏览器测试：tests/block-3a-step1.test.mjs、tests/environment-definitions.test.mjs、step8 browser/history。 |
| P638 | `amsrefs` | `alphabetic,backrefs,lite` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step8-report.json；静态/浏览器测试：tests/block-3a-step1.test.mjs、tests/environment-definitions.test.mjs、step8 browser/history。 |
| P670 | `biblatex` | `backend=biber, style=alphabetic, sorting=ynt` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step5-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/references.test.mjs、step5 browser/history。 |
| P671 | `biblatex` | `backend=biber, style=authoryear-icomp, sortlocale=de_DE, natbib=true, url=false, doi=true, eprint=false` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step5-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/references.test.mjs、step5 browser/history。 |
| P672 | `biblatex` | `backend=biber,autolang=hyphen,sorting=none,style=numeric,maxbibnames=99,doi=false,isbn=false,maxcitenames=2` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step5-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/references.test.mjs、step5 browser/history。 |
| P673 | `biblatex` | `backref=true` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step5-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/references.test.mjs、step5 browser/history。 |
| P674 | `biblatex` | `bibencoding=ascii` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step5-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/references.test.mjs、step5 browser/history。 |
| P675 | `biblatex` | `bibencoding=utf8` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step5-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/references.test.mjs、step5 browser/history。 |
| P676 | `biblatex` | `defernumbers=true` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step5-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/references.test.mjs、step5 browser/history。 |
| P677 | `biblatex` | `indexing,style=authortitle,autolang=hyphen,backend=biber` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step5-report.json、step10-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/references.test.mjs、step5 browser/history。 |
| P678 | `biblatex` | `indexing,style=authortitle,backend=biber` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step5-report.json、step10-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/references.test.mjs、step5 browser/history。 |
| P679 | `biblatex` | `indexing=cite,style=authortitle,autolang=hyphen,backend=biber` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step5-report.json、step10-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/references.test.mjs、step5 browser/history。 |
| P680 | `biblatex` | `safeinputenc` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step5-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/references.test.mjs、step5 browser/history。 |
| P681 | `biblatex` | `sorting=nty` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step5-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/references.test.mjs、step5 browser/history。 |
| P682 | `biblatex` | `sorting=nyt` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step5-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/references.test.mjs、step5 browser/history。 |
| P683 | `biblatex` | `sorting=nyt,style=authoryear` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step5-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/references.test.mjs、step5 browser/history。 |
| P684 | `biblatex` | `sortlocale=auto` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step5-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/references.test.mjs、step5 browser/history。 |
| P685 | `biblatex` | `sortlocale=de` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step5-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/references.test.mjs、step5 browser/history。 |
| P686 | `biblatex` | `style=alphabetic-verb,backend=biber` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step5-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/references.test.mjs、step5 browser/history。 |
| P687 | `biblatex` | `style=alphabetic,defernumbers,backend=biber` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step5-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/references.test.mjs、step5 browser/history。 |
| P688 | `biblatex` | `style=authortitle-comp,backend=biber` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step6-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/references.test.mjs、step6 browser/history。 |
| P689 | `biblatex` | `style=authortitle-ibid,backend=biber` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step6-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/references.test.mjs、step6 browser/history。 |
| P690 | `biblatex` | `style=authortitle-icomp,backend=biber` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step6-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/references.test.mjs、step6 browser/history。 |
| P691 | `biblatex` | `style=authortitle-tcomp,backend=biber` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step6-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/references.test.mjs、step6 browser/history。 |
| P692 | `biblatex` | `style=authortitle-terse,backend=biber` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step6-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/references.test.mjs、step6 browser/history。 |
| P693 | `biblatex` | `style=authortitle-ticomp,backend=biber` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step6-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/references.test.mjs、step6 browser/history。 |
| P694 | `biblatex` | `style=authoryear-comp,backend=biber` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step6-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/references.test.mjs、step6 browser/history。 |
| P695 | `biblatex` | `style=authoryear-ibid,backend=biber` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step6-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/references.test.mjs、step6 browser/history。 |
| P696 | `biblatex` | `style=authoryear-icomp,backend=biber` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step6-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/references.test.mjs、step6 browser/history。 |
| P697 | `biblatex` | `style=authoryear, alldates=short, alldatesusetime=true, alltimes=12h, datezeros=false, dateera=secular, dateeraauto=600, dateuncertain=true, datecirca=true, sorting=none, backend=biber` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step6-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/references.test.mjs、step6 browser/history。 |
| P698 | `biblatex` | `style=authoryear,datamodel=93-nameparts,backend=biber, autolang=hyphen` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step6-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/references.test.mjs、step6 browser/history。 |
| P699 | `biblatex` | `style=authoryear,datamodel=95-customlists,backend=biber` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step6-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/references.test.mjs、step6 browser/history。 |
| P700 | `biblatex` | `style=authoryear,labelnumber,defernumbers,backend=biber` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step6-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/references.test.mjs、step6 browser/history。 |
| P701 | `biblatex` | `style=authoryear,sortcites,sorting=ynt,backend=biber` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step6-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/references.test.mjs、step6 browser/history。 |
| P702 | `biblatex` | `style=debug,backend=biber` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step6-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/references.test.mjs、step6 browser/history。 |
| P703 | `biblatex` | `style=draft,backend=biber` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step6-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/references.test.mjs、step6 browser/history。 |
| P704 | `biblatex` | `style=numeric-comp,sorting=nyt, maxnames=8,minnames=8,abbreviate=false,backend=biber, bibencoding=latin1,texencoding=ascii` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step6-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/references.test.mjs、step6 browser/history。 |
| P705 | `biblatex` | `style=numeric-comp,subentry,backend=biber` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step6-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/references.test.mjs、step6 browser/history。 |
| P706 | `biblatex` | `style=numeric-verb,subentry,backend=biber` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step6-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/references.test.mjs、step6 browser/history。 |
| P707 | `biblatex` | `style=numeric, sorting=none, defernumbers=true, backend=biber` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step6-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/references.test.mjs、step6 browser/history。 |
| P708 | `biblatex` | `style=numeric,backend=biber` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step6-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/references.test.mjs、step6 browser/history。 |
| P709 | `biblatex` | `style=numeric,subentry,backend=biber` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step6-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/references.test.mjs、step6 browser/history。 |
| P710 | `biblatex` | `style=reading,abstract=false,backend=biber` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step6-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/references.test.mjs、step6 browser/history。 |
| P711 | `biblatex` | `style=verbose-ibid,backend=biber` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step6-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/references.test.mjs、step6 browser/history。 |
| P712 | `biblatex` | `style=verbose-inote,backend=biber` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step6-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/references.test.mjs、step6 browser/history。 |
| P713 | `biblatex` | `style=verbose-note,backend=biber` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step6-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/references.test.mjs、step6 browser/history。 |
| P714 | `biblatex` | `style=verbose-trad1,backend=biber` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step6-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/references.test.mjs、step6 browser/history。 |
| P715 | `biblatex` | `style=verbose-trad2,backend=biber` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step6-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/references.test.mjs、step6 browser/history。 |
| P716 | `biblatex` | `style=verbose-trad3,backend=biber` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step6-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/references.test.mjs、step6 browser/history。 |
| P717 | `biblatex` | `style=verbose,backend=biber` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step6-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/references.test.mjs、step6 browser/history。 |
| P718 | `biblatex-chicago` | `authordate-trad,backend=biber` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step7-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/references.test.mjs、step7 browser/history。 |
| P719 | `biblatex-chicago` | `authordate-trad,backend=biber,autolang=none,booklongxref=false, postnotepunct,compresspages,strict` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step7-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/references.test.mjs、step7 browser/history。 |
| P720 | `biblatex-chicago` | `authordate-trad,backend=biber,autolang=none,booklongxref=false, postnotepunct,compresspages,strict,annotation` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step7-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/references.test.mjs、step7 browser/history。 |
| P721 | `biblatex-chicago` | `authordate,backend=biber` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step7-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/references.test.mjs、step7 browser/history。 |
| P722 | `biblatex-chicago` | `authordate,backend=biber,autolang=none,booklongxref=false, postnotepunct,compresspages,strict,annotation,cmsbreakurl, formatbib=minwo` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step7-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/references.test.mjs、step7 browser/history。 |
| P723 | `biblatex-chicago` | `authordate,backend=biber,autolang=none,booklongxref=false, postnotepunct,compresspages,strict,cmsbreakurl,cmsnameparts` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step7-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/references.test.mjs、step7 browser/history。 |
| P724 | `biblatex-chicago` | `authordate16,backend=biber` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step7-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/references.test.mjs、step7 browser/history。 |
| P725 | `biblatex-chicago` | `notes,backend=biber` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step7-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/references.test.mjs、step7 browser/history。 |
| P726 | `biblatex-chicago` | `notes,short,backend=biber` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step7-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/references.test.mjs、step7 browser/history。 |
| P727 | `biblatex-chicago` | `notes,strict,backend=biber,autolang=other, booklongxref=false,compresspages,related=true` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step7-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/references.test.mjs、step7 browser/history。 |
| P728 | `biblatex-chicago` | `notes,strict,backend=biber,autolang=other,cmsbreakurl, booklongxref=false,annotation,compresspages,formatbib=min` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step7-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/references.test.mjs、step7 browser/history。 |
| P729 | `biblatex-chicago` | `notes,strict,backend=biber,autolang=other,cmsbreakurl, booklongxref=false,compresspages, noteref=section,noterefintro=introduction` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step7-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/references.test.mjs、step7 browser/history。 |
| P730 | `biblatex-chicago` | `notes,strict,backend=biber,autolang=other,cmsbreakurl, booklongxref=false,compresspages,cmsnameparts` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step7-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/references.test.mjs、step7 browser/history。 |
| P782 | `europasscv-bibliography` | — | 有意 Raw + 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据（类内边界） | 类专用：仅在 europasscv 类内与配套 biblatex 配置验证；类外不视作可执行支持，浏览器不伪造标签。 证据：step9-report.json。 |
| P855 | `glossaries` | `nonumberlist` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step12-report.json；静态/浏览器测试：tests/block-3a-step12.test.mjs、step12 browser/history。 |
| P856 | `glossaries` | `xindy,toc,section=section` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step12-report.json；静态/浏览器测试：tests/block-3a-step12.test.mjs、step12 browser/history。 |
| P864 | `hicite` | `journalfonts,italcase` | 未验证及原因 | 本机 TeX Live 2025 缺 histrings.sty/hisort.sty/hiabbrev.sty，hicite 真实 XeLaTeX 尝试失败；不替换包。 证据：step9-report.json。 |
| P947 | `natbib` | `...` | 有意 Raw | 字面 ... 为文档占位符，不是可执行选项集，保持源码保真 Raw。 证据：step3-report.json、step13-report.json。 |
| P948 | `natbib` | `authoryear` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step3-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/ui/citation-library.test.mjs、tests/references.test.mjs。 |
| P949 | `natbib` | `round` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step3-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/ui/citation-library.test.mjs、tests/references.test.mjs。 |

### 环境（12 项）

| ID | 环境 | 分类 | 证据/边界 |
| --- | --- | --- | --- |
| E107 | `thebibliography` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step2-report.json；静态/浏览器测试：tests/references.test.mjs、tests/xelatex-references.test.mjs、tests/block-3a-step1.test.mjs。 |
| E170 | `refsection` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step4-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/references.test.mjs、step4 browserModel/scopeIsolation。 |
| E196 | `bibexample` | 有意 Raw | 文档/自定义环境（jurabib 手册示例），不是宏包公共书目 API；整块环境保真 Raw。 证据：step13-report.json。 |
| E236 | `bibsample` | 有意 Raw | 文档/自定义环境（biblatex author-year 示例），整块环境保真 Raw。 证据：step13-report.json。 |
| E396 | `bibdiv` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step8-report.json；静态/浏览器测试：tests/block-3a-step1.test.mjs、tests/environment-definitions.test.mjs、step8 browser/history。 |
| E397 | `biblist` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step8-report.json；静态/浏览器测试：tests/block-3a-step1.test.mjs、tests/environment-definitions.test.mjs、step8 browser/history。 |
| E399 | `citations` | 有意 Raw | 文档/自定义环境（LaTeX News 文档），不能自动视为 bibliography；整块环境保真 Raw。 证据：step13-report.json。 |
| E437 | `refsegment` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step4-report.json；静态/浏览器测试：tests/bib/tex-citations.test.mjs、tests/references.test.mjs、step4 browserModel/scopeIsolation。 |
| E554 | `acronym` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step11-report.json；静态/浏览器测试：tests/block-3a-step11.test.mjs、step11 browser/history。 |
| E636 | `theglossary` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step12-report.json、step13-report.json；静态/浏览器测试：tests/block-3a-step12.test.mjs、step12 browser/history。 |
| E637 | `theindex` | 静态支持并有浏览器测试 + 有真实 XeLaTeX+外部工具 PDF 证据 | 证据：step10-report.json、step13-report.json；静态/浏览器测试：tests/environment-definitions.test.mjs、tests/references.test.mjs、step10 browser static checks。 |
| E670 | `bibitemlist` | 有意 Raw | 文档/自定义环境（memoir 文档候选），按局部/类/未解析边界处理；整块环境保真 Raw。 证据：step13-report.json。 |
