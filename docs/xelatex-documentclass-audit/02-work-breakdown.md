# XeLaTeX 支持分块方案

每个块预计 0.5–1 人日；同一阶段的块可由不同负责人并行，阶段按编号顺序执行。所有工作仅针对 XeLaTeX，不修改 LuaLaTeX。

## 阶段 1：共享文档类、数学、文字与基础环境

### 块 1A：article/report/book 文档类骨架

- 目标：建立标准文档类选项、章节层级、页码与 front/main/back matter 语义。
- 依赖：无；只复用现有 article 编辑链路。
- 工作量：0.5–1 人日。
- 修复方案：`03-block-1a.md`

#### 文档类（83 项）

| ID | 文档类 | 选项 | 出现次数 | 文件数 |
|---|---|---|---:|---:|
| D002 | `article` | — | 224 | 207 |
| D005 | `article` | `a4paper` | 73 | 71 |
| D006 | `article` | `11pt` | 65 | 65 |
| D009 | `article` | `12pt` | 44 | 42 |
| D016 | `article` | `a4paper,12pt` | 23 | 23 |
| D017 | `book` | — | 23 | 23 |
| D035 | `article` | `11pt,a4paper` | 7 | 7 |
| D039 | `article` | `a4paper,11pt` | 6 | 6 |
| D041 | `book` | `12pt,letterpaper, openany` | 6 | 6 |
| D042 | `book` | `a4paper,oneside` | 6 | 6 |
| D043 | `book` | `headsepline` | 6 | 2 |
| D050 | `book` | `12pt` | 5 | 5 |
| D055 | `article` | `a4paper,oneside` | 4 | 4 |
| D059 | `report` | `a4paper,12pt` | 4 | 4 |
| D064 | `article` | `10pt` | 3 | 3 |
| D065 | `article` | `11pt, a4paper` | 3 | 3 |
| D066 | `book` | `a4paper` | 3 | 3 |
| D067 | `book` | `twoside` | 3 | 3 |
| D072 | `minimal` | — | 3 | 3 |
| D073 | `report` | `a4paper` | 3 | 3 |
| D086 | `article` | `11pt,letterpaper` | 2 | 2 |
| D087 | `article` | `11pt,table,a4paper` | 2 | 2 |
| D088 | `article` | `12pt, letterpaper` | 2 | 2 |
| D089 | `article` | `12pt,draft,a4paper,twoside` | 2 | 2 |
| D090 | `article` | `12pt,letterpaper` | 2 | 2 |
| D091 | `article` | `a4paper, 10pt, twoside` | 2 | 2 |
| D092 | `article` | `a4paper,10pt` | 2 | 2 |
| D093 | `article` | `leqno,12pt` | 2 | 2 |
| D094 | `article` | `twocolumn` | 2 | 2 |
| D095 | `article` | `twoside` | 2 | 2 |
| D096 | `article` | `twoside, 12pt` | 2 | 2 |
| D097 | `article` | `twoside,11pt` | 2 | 2 |
| D099 | `book` | `12pt,letterpaper` | 2 | 2 |
| D100 | `book` | `twocolumn` | 2 | 2 |
| D113 | `report` | — | 2 | 2 |
| D114 | `report` | `a4paper,BCOR=8.25mm` | 2 | 2 |
| D115 | `report` | `twoside` | 2 | 2 |
| D151 | `article` | `\fsc` | 1 | 1 |
| D152 | `article` | `\papertype` | 1 | 1 |
| D153 | `article` | `10pt,a4paper` | 1 | 1 |
| D154 | `article` | `10pt,a4paper,ngerman` | 1 | 1 |
| D155 | `article` | `11pt,twoside` | 1 | 1 |
| D156 | `article` | `12pt,a4paper` | 1 | 1 |
| D157 | `article` | `12pt,a4paper,twocolumn,twoside,draft` | 1 | 1 |
| D158 | `article` | `12pt,a4paper,twoside` | 1 | 1 |
| D159 | `article` | `12pt,letterpaper, onecolumn` | 1 | 1 |
| D160 | `article` | `12pt,lettersize,twoside` | 1 | 1 |
| D161 | `article` | `9pt,letterpaper` | 1 | 1 |
| D162 | `article` | `a4paper, 11pt` | 1 | 1 |
| D163 | `article` | `a4paper, 12pt` | 1 | 1 |
| D164 | `article` | `a4paper,10pt,french` | 1 | 1 |
| D165 | `article` | `a4paper,landscape` | 1 | 1 |
| D166 | `article` | `a4paper,twocolumn` | 1 | 1 |
| D167 | `article` | `a5paper` | 1 | 1 |
| D168 | `article` | `british,american,australian,canadian,newzealand,en-GG,en-JE,en-IM,en-MT,en-IE` | 1 | 1 |
| D169 | `article` | `draft` | 1 | 1 |
| D170 | `article` | `draft, pdftex, a4paper, 12pt, openbib,` | 1 | 1 |
| D171 | `article` | `en-GB,en-US,en-AU` | 1 | 1 |
| D172 | `article` | `english` | 1 | 1 |
| D173 | `article` | `english,a4paper,10pt` | 1 | 1 |
| D174 | `article` | `fleqn` | 1 | 1 |
| D175 | `article` | `letterpaper` | 1 | 1 |
| D176 | `article` | `letterpaper, 10pt` | 1 | 1 |
| D177 | `article` | `ngerman` | 1 | 1 |
| D178 | `article` | `paper=a4` | 1 | 1 |
| D179 | `article` | `spanish` | 1 | 1 |
| D180 | `article` | `titlepage` | 1 | 1 |
| D181 | `article` | `twocolumn, twoside` | 1 | 1 |
| D188 | `book` | `10pt,letterpaper` | 1 | 1 |
| D189 | `book` | `12pt, a4paper` | 1 | 1 |
| D190 | `book` | `12pt,a4paper` | 1 | 1 |
| D191 | `book` | `12pt,german,makeidx,oneside` | 1 | 1 |
| D192 | `book` | `a4paper,10pt` | 1 | 1 |
| D193 | `book` | `a4paper,12pt` | 1 | 1 |
| D194 | `book` | `a4paper,12pt,oneside` | 1 | 1 |
| D195 | `book` | `letter,12pt` | 1 | 1 |
| D196 | `book` | `oneside` | 1 | 1 |
| D210 | `extarticle` | `12pt` | 1 | 1 |
| D211 | `extbook` | `a4paper,8pt,twocolumn` | 1 | 1 |
| D242 | `report` | `10pt,a4paper` | 1 | 1 |
| D243 | `report` | `11pt` | 1 | 1 |
| D244 | `report` | `12pt, a4paper, oneside, fleqn` | 1 | 1 |
| D245 | `report` | `english` | 1 | 1 |

#### 环境（8 项）

| ID | 环境 | `\begin` 次数 | 文件数 |
|---|---|---:|---:|
| E019 | `document` | 2254 | 2098 |
| E078 | `abstract` | 270 | 240 |
| E258 | `titlepage` | 20 | 20 |
| E390 | `titlingpage` | 7 | 4 |
| E451 | `appendices` | 4 | 4 |
| E503 | `appendix` | 3 | 3 |
| E520 | `frontmatter` | 3 | 3 |
| E758 | `onecolabstract` | 1 | 1 |

### 块 1B：核心数学与 amsmath 家族

- 目标：对齐数学编号、对齐环境、矩阵、显示公式间距及中英文数学混排。
- 依赖：无；与 1A 并行，约定共享计数器和段落接口。
- 工作量：0.5–1 人日。
- 修复方案：`03-block-1b.md`

#### 宏包（15 项）

| ID | 宏包 | 选项 | 出现次数 | 文件数 |
|---|---|---|---:|---:|
| P001 | `amsmath` | — | 343 | 330 |
| P002 | `amssymb` | — | 340 | 331 |
| P009 | `mathtools` | — | 166 | 154 |
| P010 | `amsfonts` | — | 150 | 148 |
| P038 | `amscd` | — | 44 | 44 |
| P121 | `amsxtra` | — | 11 | 11 |
| P171 | `amstext` | — | 6 | 6 |
| P187 | `amsbsy` | — | 5 | 5 |
| P212 | `amssymb` | `psamsfonts` | 4 | 4 |
| P272 | `amsopn` | — | 3 | 3 |
| P354 | `amsfonts` | `psamsfonts` | 2 | 2 |
| P355 | `amsgen` | — | 2 | 2 |
| P356 | `amsmath` | `leqno` | 2 | 2 |
| P635 | `amsmath` | `intlimits` | 1 | 1 |
| P640 | `amsymb` | — | 1 | 1 |

#### 环境（49 项）

| ID | 环境 | `\begin` 次数 | 文件数 |
|---|---|---:|---:|
| E002 | `equation*` | 15616 | 968 |
| E004 | `align*` | 12784 | 1107 |
| E006 | `equation` | 7922 | 401 |
| E008 | `mymatrix` | 4870 | 218 |
| E012 | `mat` | 3548 | 127 |
| E013 | `bmatrix` | 3196 | 474 |
| E028 | `matrix` | 1278 | 140 |
| E030 | `array` | 1152 | 230 |
| E031 | `cases` | 1138 | 298 |
| E032 | `aligned` | 1073 | 154 |
| E037 | `pmatrix` | 826 | 99 |
| E042 | `align` | 774 | 136 |
| E043 | `linsys` | 763 | 81 |
| E056 | `eqnarray*` | 539 | 150 |
| E058 | `amat` | 488 | 43 |
| E060 | `vmat` | 451 | 23 |
| E065 | `alignat*` | 387 | 86 |
| E067 | `smallmatrix` | 383 | 39 |
| E071 | `multline*` | 312 | 117 |
| E077 | `split` | 271 | 75 |
| E087 | `absmatrix` | 198 | 24 |
| E090 | `displaymath` | 171 | 13 |
| E101 | `gathered` | 143 | 43 |
| E114 | `impeqn` | 120 | 17 |
| E117 | `vmatrix` | 111 | 28 |
| E130 | `pmat` | 89 | 12 |
| E145 | `gather*` | 70 | 41 |
| E157 | `pNiceMatrix` | 58 | 2 |
| E165 | `CD` | 53 | 19 |
| E171 | `psmallmatrix` | 50 | 2 |
| E188 | `mysmallmatrix` | 41 | 12 |
| E206 | `aligncolondecimal` | 36 | 1 |
| E239 | `eqnarray` | 24 | 12 |
| E281 | `cases*` | 16 | 2 |
| E314 | `subequations` | 13 | 4 |
| E318 | `case` | 12 | 2 |
| E323 | `multline` | 12 | 9 |
| E330 | `gather` | 11 | 6 |
| E338 | `alignat` | 10 | 5 |
| E430 | `math` | 5 | 3 |
| E449 | `alignedat` | 4 | 3 |
| E514 | `empheq` | 3 | 1 |
| E584 | `flalign*` | 2 | 1 |
| E589 | `impsubeqn` | 2 | 1 |
| E616 | `pNiceArray` | 2 | 2 |
| E629 | `subarray` | 2 | 2 |
| E651 | `Vmatrix` | 2 | 1 |
| E673 | `Bmatrix` | 1 | 1 |
| E715 | `flalign` | 1 | 1 |

### 块 1C：XeLaTeX 字体、编码与中英文语言规则

- 目标：对齐 fontspec、传统编码兼容、xeCJK/babel/polyglossia 及文字环境。
- 依赖：无；只涉及 XeLaTeX，不改 LuaLaTeX。
- 工作量：0.5–1 人日。
- 修复方案：`03-block-1c.md`

#### 宏包（160 项）

| ID | 宏包 | 选项 | 出现次数 | 文件数 |
|---|---|---|---:|---:|
| P003 | `fontenc` | `T1` | 283 | 281 |
| P006 | `inputenc` | `utf8` | 240 | 234 |
| P012 | `babel` | `ngerman` | 121 | 112 |
| P016 | `csquotes` | — | 108 | 107 |
| P019 | `microtype` | — | 85 | 82 |
| P022 | `lmodern` | — | 81 | 80 |
| P026 | `babel` | `american` | 58 | 58 |
| P039 | `fontspec` | — | 43 | 43 |
| P057 | `textcomp` | — | 30 | 28 |
| P059 | `babel` | `english` | 28 | 27 |
| P080 | `pifont` | — | 19 | 19 |
| P104 | `fixltx2e` | — | 14 | 14 |
| P114 | `bookman` | — | 12 | 2 |
| P117 | `marvosym` | — | 12 | 11 |
| P123 | `csquotes` | `autostyle` | 11 | 11 |
| P124 | `mathptmx` | — | 11 | 11 |
| P136 | `courier` | — | 9 | 9 |
| P141 | `unicode-math` | — | 9 | 9 |
| P143 | `babel` | — | 8 | 8 |
| P152 | `inputenc` | `latin1` | 8 | 7 |
| P174 | `eucal` | — | 6 | 6 |
| P179 | `helvet` | `scaled=0.92` | 6 | 6 |
| P186 | `a4wide` | — | 5 | 5 |
| P189 | `babel` | `british` | 5 | 5 |
| P190 | `babel` | `english,russian` | 5 | 5 |
| P197 | `helvet` | — | 5 | 5 |
| P206 | `times` | — | 5 | 5 |
| P215 | `babel` | `german,french,american` | 4 | 4 |
| P216 | `babel` | `USenglish` | 4 | 4 |
| P225 | `eucal` | `mathscr` | 4 | 4 |
| P227 | `fontenc` | `T2A` | 4 | 4 |
| P228 | `fourier` | — | 4 | 4 |
| P234 | `helvet` | `scaled` | 4 | 4 |
| P236 | `inputenc` | `cp1251` | 4 | 4 |
| P238 | `kotex` | — | 4 | 4 |
| P239 | `libertine` | — | 4 | 4 |
| P241 | `mathpazo` | — | 4 | 4 |
| P244 | `microtype` | `final,expansion=false` | 4 | 4 |
| P263 | `txfonts` | — | 4 | 4 |
| P268 | `xltxtra` | — | 4 | 4 |
| P284 | `csquotes` | `strict` | 3 | 3 |
| P292 | `fontawesome` | — | 3 | 3 |
| P298 | `german` | — | 3 | 3 |
| P310 | `inputenc` | `utf8x` | 3 | 3 |
| P314 | `metalogo` | — | 3 | 3 |
| P317 | `newtxmath` | — | 3 | 3 |
| P318 | `newtxmath` | `libertine` | 3 | 3 |
| P319 | `newtxtext` | — | 3 | 3 |
| P321 | `palatino` | — | 3 | 3 |
| P336 | `underscore` | — | 3 | 3 |
| P340 | `xunicode` | — | 3 | 3 |
| P341 | `yfonts` | — | 3 | 3 |
| P364 | `babel` | `french,english` | 2 | 2 |
| P365 | `babel` | `greek,english` | 2 | 2 |
| P366 | `Baskervaldx` | `osf` | 2 | 2 |
| P394 | `charter` | — | 2 | 2 |
| P404 | `cochineal` | — | 2 | 2 |
| P407 | `dirtytalk` | — | 2 | 2 |
| P409 | `eucal` | `mathcal` | 2 | 2 |
| P411 | `euscript` | — | 2 | 2 |
| P412 | `euscript` | `mathscr` | 2 | 2 |
| P418 | `fontenc` | `OT2,T1` | 2 | 2 |
| P419 | `fontspec` | `no-math` | 2 | 2 |
| P468 | `helvet` | `scaled=.92` | 2 | 2 |
| P521 | `inputenc` | `latin9` | 2 | 1 |
| P525 | `libertine` | `tt=false` | 2 | 2 |
| P532 | `mathpazo` | `sc,osf,slantedGreek` | 2 | 2 |
| P533 | `mathptm` | — | 2 | 2 |
| P537 | `mflogo` | — | 2 | 2 |
| P538 | `microtype` | `activate={true,nocompatibility},final,tracking=false,kerning=false,spacing=false,expansion=false,factor=1100,stretch=20,shrink=20` | 2 | 2 |
| P539 | `microtype` | `expansion=false` | 2 | 2 |
| P548 | `newtxmath` | `baskervaldx` | 2 | 2 |
| P549 | `newtxmath` | `cochineal,vvarbb, cochf,cochrho` | 2 | 2 |
| P550 | `noto-mono` | `scale=0.85` | 2 | 2 |
| P575 | `stix2` | — | 2 | 2 |
| P583 | `textgreek` | — | 2 | 2 |
| P584 | `tgpagella` | — | 2 | 2 |
| P631 | `ae` | — | 1 | 1 |
| P632 | `AlegreyaSans` | — | 1 | 1 |
| P648 | `babel` | `activeacute,spanish` | 1 | 1 |
| P649 | `babel` | `english,ngerman` | 1 | 1 |
| P650 | `babel` | `francais` | 1 | 1 |
| P651 | `babel` | `french` | 1 | 1 |
| P652 | `babel` | `french,english,spanish,portuges,ngerman,italian` | 1 | 1 |
| P653 | `babel` | `german` | 1 | 1 |
| P654 | `babel` | `german,american` | 1 | 1 |
| P655 | `babel` | `latin,english` | 1 | 1 |
| P656 | `babel` | `main=UKenglish,nil` | 1 | 1 |
| P657 | `babel` | `ngerman,american` | 1 | 1 |
| P658 | `babel` | `ngerman,english` | 1 | 1 |
| P659 | `babel` | `ngerman,UKenglish` | 1 | 1 |
| P660 | `babel` | `polish` | 1 | 1 |
| P661 | `babel` | `portuguese,brazilian,catalan,french,german,italian,polish,spanish,UKenglish` | 1 | 1 |
| P662 | `babel` | `spanish,es-tabla` | 1 | 1 |
| P663 | `babel` | `UKenglish` | 1 | 1 |
| P664 | `babelbib` | `fixlanguage` | 1 | 1 |
| P666 | `baskervillef` | — | 1 | 1 |
| P667 | `bera` | — | 1 | 1 |
| P668 | `beramono` | — | 1 | 1 |
| P669 | `beramono` | `scaled=.85` | 1 | 1 |
| P735 | `cabin` | `scale=.95,type1` | 1 | 1 |
| P736 | `calligra` | — | 1 | 1 |
| P745 | `CJKutf8` | — | 1 | 1 |
| P748 | `cmap` | — | 1 | 1 |
| P752 | `csquotes` | `autostyle,german=guillemets,norwegian=quotes` | 1 | 1 |
| P753 | `csquotes` | `babel` | 1 | 1 |
| P754 | `csquotes` | `babel,newspeak=unofficial` | 1 | 1 |
| P755 | `csquotes` | `babel=once` | 1 | 1 |
| P756 | `csquotes` | `strict,autostyle=once` | 1 | 1 |
| P757 | `csquotes` | `style=newspeak` | 1 | 1 |
| P758 | `csquotes` | `style=newspeak,newspeak=unofficial` | 1 | 1 |
| P773 | `dtklogos` | — | 1 | 1 |
| P781 | `eulervm` | `euler-digits,small` | 1 | 1 |
| P789 | `fix-cm` | — | 1 | 1 |
| P799 | `fontenc` | `OT1` | 1 | 1 |
| P800 | `fontenc` | `TS1,T1` | 1 | 1 |
| P804 | `fourier` | `sloped` | 1 | 1 |
| P805 | `fourier-orns` | — | 1 | 1 |
| P806 | `fourier-otf` | — | 1 | 1 |
| P854 | `gillius` | `default` | 1 | 1 |
| P860 | `helvet` | `scaled=.90` | 1 | 1 |
| P861 | `helvet` | `scaled=0.95` | 1 | 1 |
| P902 | `inconsolata` | `varqu,varl,var0` | 1 | 1 |
| P903 | `inputenc` | `=\meta{encoding}\verb=` | 1 | 1 |
| P904 | `inputenc` | `cp1250` | 1 | 1 |
| P905 | `inputenx` | `utf8` | 1 | 1 |
| P907 | `lato` | `defaultsans` | 1 | 1 |
| P912 | `libertine` | `lf,semibold` | 1 | 1 |
| P913 | `libertinus` | — | 1 | 1 |
| P914 | `libertinust1math` | — | 1 | 1 |
| P918 | `lucida-otf` | `TT={Scale=MatchLowercase,FakeStretch=0.88}` | 1 | 1 |
| P919 | `luximono` | — | 1 | 1 |
| P922 | `mathdesign` | `bitstream-charter` | 1 | 1 |
| P923 | `mathdesign` | `charter` | 1 | 1 |
| P924 | `mathpazo` | `sc,osf` | 1 | 1 |
| P925 | `mathspec` | — | 1 | 1 |
| P934 | `microtype` | `babel` | 1 | 1 |
| P935 | `microtype` | `babel=true` | 1 | 1 |
| P936 | `microtype` | `final, babel` | 1 | 1 |
| P937 | `microtype` | `protrusion` | 1 | 1 |
| P938 | `microtype` | `tracking` | 1 | 1 |
| P950 | `newpxmath` | `vvarbb` | 1 | 1 |
| P951 | `newpxtext` | `theoremfont` | 1 | 1 |
| P952 | `newtx` | `amsthm,theoremfont,newsu,scosf` | 1 | 1 |
| P953 | `newtxmath` | `baskerville,vvarbb` | 1 | 1 |
| P954 | `newtxmath` | `varvw` | 1 | 1 |
| P974 | `plex-otf` | `usefilenames, DefaultFeatures={Ligatures=Common}` | 1 | 1 |
| P975 | `polski` | — | 1 | 1 |
| P976 | `polyglossia` | — | 1 | 1 |
| P992 | `roboto` | — | 1 | 1 |
| P1010 | `sourcecodepro` | `scale=0.9` | 1 | 1 |
| P1011 | `sourcesanspro` | `type1,sfdefault,scale=1` | 1 | 1 |
| P1039 | `tgheros` | — | 1 | 1 |
| P1057 | `translations` | — | 1 | 1 |
| P1060 | `ucs` | `mathletters` | 1 | 1 |
| P1062 | `unicode-math` | `slash-delimiter=ascii,nabla=literal` | 1 | 1 |
| P1069 | `xeCJK` | `fallback` | 1 | 1 |
| P1070 | `xepersian` | — | 1 | 1 |
| P1077 | `zi4` | `scaled=.98,varqu,varl` | 1 | 1 |
| P1078 | `zi4` | `varqu,varl` | 1 | 1 |

#### 环境（15 项）

| ID | 环境 | `\begin` 次数 | 文件数 |
|---|---|---:|---:|
| E255 | `small` | 20 | 11 |
| E283 | `footnotesize` | 16 | 10 |
| E410 | `sl` | 6 | 6 |
| E506 | `bfseries` | 3 | 3 |
| E522 | `itshape` | 3 | 1 |
| E594 | `large` | 2 | 2 |
| E680 | `CJK` | 1 | 1 |
| E703 | `em` | 1 | 1 |
| E704 | `english` | 1 | 1 |
| E760 | `otherlanguage` | 1 | 1 |
| E786 | `SChinese` | 1 | 1 |
| E787 | `scriptsize` | 1 | 1 |
| E796 | `strongenv` | 1 | 1 |
| E811 | `ttfamily` | 1 | 1 |
| E812 | `underlinecomment` | 1 | 1 |

### 块 1D：项目组合、工具宏与本地宏包展开

- 目标：支持 subfiles/standalone、路径宏包、条件与工具包，保留源码往返。
- 依赖：无；依赖现有无损 parser 接口。
- 工作量：0.5–1 人日。
- 修复方案：`03-block-1d.md`

#### 文档类（9 项）

| ID | 文档类 | 选项 | 出现次数 | 文件数 |
|---|---|---|---:|---:|
| D001 | `subfiles` | `../../../include/open-logic-section` | 619 | 619 |
| D003 | `subfiles` | `../../../include/open-logic-chapter` | 79 | 79 |
| D004 | `standalone` | `varwidth=true, border=2pt` | 76 | 76 |
| D021 | `subfiles` | `../../include/open-logic-part` | 20 | 20 |
| D026 | `standalone` | — | 14 | 14 |
| D284 | `standalone` | `border=5mm` | 1 | 1 |
| D285 | `standalone` | `tikz` | 1 | 1 |
| D286 | `subfiles` | `../../include/open-logic-section` | 1 | 1 |
| D287 | `subfiles` | `../include/open-logic-part` | 1 | 1 |

#### 宏包（99 项）

| ID | 宏包 | 选项 | 出现次数 | 文件数 |
|---|---|---|---:|---:|
| P028 | `comment` | — | 50 | 47 |
| P042 | `etoolbox` | — | 41 | 41 |
| P053 | `../../../../sty/conc` | — | 31 | 31 |
| P054 | `../../../../sty/linalgjh` | — | 31 | 31 |
| P055 | `../linalgjh` | — | 31 | 31 |
| P056 | `needspace` | — | 30 | 30 |
| P061 | `calc` | — | 28 | 28 |
| P068 | `catchfilebetweentags` | — | 25 | 25 |
| P069 | `ifthen` | — | 25 | 25 |
| P072 | `linalgjh` | — | 23 | 23 |
| P075 | `fp` | `nomessages` | 21 | 21 |
| P076 | `directories` | — | 20 | 20 |
| P082 | `../../../../computingfonts` | — | 18 | 18 |
| P083 | `../../../../contentmacros` | — | 18 | 18 |
| P088 | `xspace` | — | 18 | 18 |
| P089 | `../../linalgjh` | — | 17 | 17 |
| P099 | `../clp_macros` | — | 15 | 15 |
| P112 | `../clp_multi_macrosS` | — | 12 | 12 |
| P113 | `../templates/myStyle` | — | 12 | 12 |
| P126 | `../../../sty/conc` | — | 10 | 10 |
| P127 | `../../../sty/linalgjh` | — | 10 | 10 |
| P133 | `../../../computingfonts` | — | 9 | 9 |
| P134 | `../../../contentmacros` | — | 9 | 9 |
| P137 | `myStyle` | — | 9 | 9 |
| P142 | `../../../../grammar` | — | 8 | 8 |
| P147 | `etex` | — | 8 | 8 |
| P153 | `linlib` | — | 8 | 5 |
| P159 | `../templates/beamerthemekit` | — | 7 | 7 |
| P167 | `subfiles` | — | 7 | 7 |
| P168 | `../dash` | — | 6 | 6 |
| P169 | `../presentation` | — | 6 | 6 |
| P170 | `../presentationfonts` | — | 6 | 6 |
| P193 | `clp_notes_header` | — | 5 | 5 |
| P211 | `afterpage` | — | 4 | 4 |
| P222 | `clp_multi_macros` | — | 4 | 4 |
| P226 | `filecontents` | — | 4 | 4 |
| P246 | `mystyle` | — | 4 | 4 |
| P247 | `pack` | — | 4 | 1 |
| P269 | `xpatch` | — | 4 | 4 |
| P280 | `clp_problems_header` | — | 3 | 3 |
| P295 | `fp` | — | 3 | 2 |
| P306 | `ifluatex` | — | 3 | 3 |
| P307 | `ifpdf` | — | 3 | 3 |
| P308 | `iftex` | — | 3 | 3 |
| P309 | `ifxetex` | — | 3 | 3 |
| P315 | `modbook` | `chapternotenums` | 3 | 3 |
| P332 | `standalone` | — | 3 | 3 |
| P333 | `styles/fcla-math` | — | 3 | 3 |
| P339 | `xstring` | — | 3 | 3 |
| P344 | `../../grammar` | — | 2 | 2 |
| P345 | `../clp_header` | — | 2 | 2 |
| P346 | `../sty/linalgjh` | — | 2 | 2 |
| P361 | `atveryend` | — | 2 | 1 |
| P519 | `import` | — | 2 | 2 |
| P534 | `MathStyle` | — | 2 | 2 |
| P541 | `myInformation` | — | 2 | 2 |
| P542 | `mymacros_common` | — | 2 | 2 |
| P543 | `mymacros_english_paper` | — | 2 | 2 |
| P553 | `PaperStyle` | `long` | 2 | 2 |
| P560 | `preamble` | — | 2 | 2 |
| P602 | `unique` | `unq` | 2 | 1 |
| P607 | `xifthen` | — | 2 | 2 |
| P614 | `...` | — | 1 | 1 |
| P615 | `../../../linalgjh` | — | 1 | 1 |
| P616 | `../../clp_macros` | — | 1 | 1 |
| P617 | `../../clp_multi_macrosS` | — | 1 | 1 |
| P618 | `../../stubs/tex/presentationfonts` | — | 1 | 1 |
| P619 | `../../templates/myStyle` | — | 1 | 1 |
| P620 | `../clp_multi_macros` | — | 1 | 1 |
| P621 | `../computingfonts` | — | 1 | 1 |
| P622 | `../ibl` | — | 1 | 1 |
| P623 | `/home/moose/Downloads/LaTeX-examples/presentations/Bachelor-Final-Presentation/templates/myStyle` | — | 1 | 1 |
| P624 | `/home/moose/GitHub/LaTeX-examples/presentations/Gute-Frage-Schluesselqualifikation/templates/myStyle` | — | 1 | 1 |
| P625 | `\lablstpackages` | — | 1 | 1 |
| P626 | `#1` | — | 1 | 1 |
| P627 | `#2` | `#1` | 1 | 1 |
| P628 | `<<nameref>>` | — | 1 | 1 |
| P751 | `conc` | — | 1 | 1 |
| P768 | `diffyqssetup` | — | 1 | 1 |
| P774 | `editfile` | — | 1 | 1 |
| P788 | `filebetweentags` | — | 1 | 1 |
| P900 | `ifdraft` | — | 1 | 1 |
| P906 | `intcalc` | — | 1 | 1 |
| P909 | `lcg` | `first=-1,last=1` | 1 | 1 |
| P920 | `LyryxLinAlgStyle` | — | 1 | 1 |
| P921 | `LyryxMathStyle` | — | 1 | 1 |
| P942 | `modbook` | — | 1 | 1 |
| P946 | `mymacros` | — | 1 | 1 |
| P956 | `onlyforexternal` | — | 1 | 1 |
| P957 | `onlyformain` | — | 1 | 1 |
| P1001 | `shortcuts` | — | 1 | 1 |
| P1014 | `styles/elevenadjust` | — | 1 | 1 |
| P1015 | `styles/fcla-archetype` | — | 1 | 1 |
| P1016 | `styles/fcla-developer` | — | 1 | 1 |
| P1017 | `styles/fcla-switches` | — | 1 | 1 |
| P1018 | `styles/tenadjust` | — | 1 | 1 |
| P1019 | `styles/twelveadjust` | — | 1 | 1 |
| P1037 | `templates/beamerthemekit` | — | 1 | 1 |
| P1071 | `xkeyval` | — | 1 | 1 |

#### 环境（10 项）

| ID | 环境 | `\begin` 次数 | 文件数 |
|---|---|---:|---:|
| E137 | `comment` | 79 | 35 |
| E287 | `preamble` | 16 | 2 |
| E347 | `latexonly` | 10 | 2 |
| E384 | `htmlonly` | 7 | 2 |
| E444 | `thisone` | 5 | 2 |
| E458 | `countedcomment` | 4 | 2 |
| E529 | `notthisone` | 3 | 2 |
| E572 | `conditional` | 2 | 2 |
| E618 | `redcomment` | 2 | 2 |
| E662 | `allversions*` | 1 | 1 |

### 块 1E：标签、计数器、交叉引用与超链接

- 目标：建立标签解析、编号传播和 hyperref/cleveref/xr 系列语义。
- 依赖：无；与 1A/1B 约定计数器协议。
- 工作量：0.5–1 人日。
- 修复方案：`03-block-1e.md`

#### 宏包（125 项）

| ID | 宏包 | 选项 | 出现次数 | 文件数 |
|---|---|---|---:|---:|
| P005 | `hyperref` | — | 248 | 229 |
| P021 | `url` | — | 83 | 83 |
| P032 | `xr` | — | 47 | 34 |
| P066 | `cleveref` | — | 26 | 25 |
| P090 | `aliascnt` | — | 17 | 17 |
| P092 | `hyperref` | `hidelinks` | 17 | 17 |
| P094 | `zref-clever` | — | 17 | 2 |
| P095 | `cleveref` | `nameinlink` | 16 | 16 |
| P111 | `xurl` | — | 13 | 13 |
| P130 | `nameref` | — | 10 | 10 |
| P151 | `hyperref` | `pdftex` | 8 | 8 |
| P155 | `varioref` | — | 8 | 8 |
| P157 | `xr-hyper` | — | 8 | 8 |
| P158 | `zref-xr` | — | 8 | 8 |
| P176 | `fmtcount` | — | 6 | 6 |
| P192 | `cleveref` | `nameinlink,noabbrev` | 5 | 5 |
| P198 | `hyperref` | `colorlinks` | 5 | 5 |
| P218 | `breakurl` | — | 4 | 4 |
| P221 | `cleveref` | `capitalise,noabbrev` | 4 | 4 |
| P235 | `hyperref` | `linktocpage` | 4 | 4 |
| P266 | `url` | `hyphens` | 4 | 4 |
| P279 | `cleveref` | `capitalize` | 3 | 3 |
| P301 | `hypcap` | — | 3 | 3 |
| P302 | `hypcap` | `all` | 3 | 3 |
| P303 | `hyperref` | `colorlinks=true,linkcolor=blue,citecolor=red` | 3 | 3 |
| P304 | `hyperref` | `raiselinks=true, bookmarks=true, bookmarksopenlevel=1, bookmarksopen=true, bookmarksnumbered=true, breaklinks, hyperindex=true, plainpages=false, pdfpagelabels=true, pdfborder={0 0 0.5}` | 3 | 3 |
| P305 | `hyperref` | `unicode=true` | 3 | 3 |
| P343 | `zref-titleref` | — | 3 | 2 |
| P385 | `bookmark` | — | 2 | 2 |
| P396 | `chngcntr` | — | 2 | 2 |
| P398 | `cleveref` | `capitalize,nameinlink,noabbrev,nosort` | 2 | 2 |
| P399 | `cleveref` | `german` | 2 | 2 |
| P400 | `cleveref` | `german,nameinlink` | 2 | 2 |
| P401 | `cleveref` | `nameinlink, noabbrev,capitalise` | 2 | 2 |
| P402 | `cleveref` | `nameinlink,capitalize` | 2 | 2 |
| P403 | `cleveref` | `noabbrev,capitalize` | 2 | 2 |
| P471 | `hypcap` | `figure,table` | 2 | 2 |
| P472 | `hyperref` | `...` | 2 | 2 |
| P473 | `hyperref` | `bookmarks,bookmarksnumbered,hypertexnames=false,pdfpagelayout=OneColumn,colorlinks,hyperindex=false` | 2 | 2 |
| P474 | `hyperref` | `bookmarks=true, bookmarksdepth=subsection, bookmarksnumbered=true, breaklinks=true, colorlinks=true, linkcolor=blue, citecolor=magenta` | 2 | 2 |
| P475 | `hyperref` | `bookmarks=true, colorlinks=true, linkcolor=blue!50!black, citecolor=orange!50!black, urlcolor=orange!50!black, pdfencoding=unicode` | 2 | 2 |
| P476 | `hyperref` | `bookmarksnumbered, colorlinks, plainpages` | 2 | 2 |
| P477 | `hyperref` | `breaklinks,bookmarksopen,bookmarksnumbered` | 2 | 2 |
| P478 | `hyperref` | `colorlinks, hyperindex, plainpages=false, bookmarksopen, bookmarksnumbered, pdfusetitle,` | 2 | 2 |
| P479 | `hyperref` | `colorlinks, linkcolor=black,citecolor=blue, urlcolor=cyan, unicode, bookmarksnumbered` | 2 | 2 |
| P480 | `hyperref` | `colorlinks, linkcolor=Maroon, citecolor=ForestGreen, urlcolor=MidnightBlue` | 2 | 2 |
| P481 | `hyperref` | `colorlinks,breaklinks=true` | 2 | 2 |
| P482 | `hyperref` | `colorlinks,filecolor=Teal,citecolor=black, plainpages=false,breaklinks=true,urlcolor=DarkSlateBlue, linkcolor=DarkSlateBlue,baseurl=biblatex-chicago.pdf\#` | 2 | 2 |
| P483 | `hyperref` | `colorlinks,urlcolor=blue,citecolor=black, plainpages=false,breaklinks=true` | 2 | 2 |
| P484 | `hyperref` | `colorlinks=false, pdfborder={0 0 0}` | 2 | 2 |
| P485 | `hyperref` | `colorlinks=true` | 2 | 2 |
| P486 | `hyperref` | `colorlinks=true, citecolor=blue, linkcolor=blue, urlcolor=blue` | 2 | 2 |
| P487 | `hyperref` | `colorlinks=true, hyperindex, linkcolor=blue, citecolor=, pagebackref=false, urlcolor=blue, linktocpage` | 2 | 2 |
| P488 | `hyperref` | `colorlinks=true, linkcolor={blue!70!black}, citecolor={blue!70!black}, urlcolor={blue!80!black}` | 2 | 2 |
| P489 | `hyperref` | `colorlinks=true, linkcolor=blue, citecolor=blue, pagebackref=true` | 2 | 2 |
| P490 | `hyperref` | `colorlinks=true, linkcolor=Blue, citecolor=Blue, urlcolor=Blue, linktocpage = true, backref=page` | 2 | 2 |
| P491 | `hyperref` | `colorlinks=true, linkcolor=blue, citecolor=purple, urlcolor=blue` | 2 | 2 |
| P492 | `hyperref` | `colorlinks=true, linkcolor=blue!45!black, citecolor=blue!45!black, urlcolor=blue!45!black` | 2 | 2 |
| P493 | `hyperref` | `colorlinks=true, linkcolor=teal, citecolor=-teal, pagebackref=true` | 2 | 2 |
| P494 | `hyperref` | `colorlinks=true,allcolors=black` | 2 | 2 |
| P495 | `hyperref` | `colorlinks=true,allcolors=blue` | 2 | 2 |
| P496 | `hyperref` | `colorlinks=true,linkcolor=blue, urlcolor=blue,citecolor=blue` | 2 | 2 |
| P497 | `hyperref` | `colorlinks=true,linkcolor=blue,citecolor=blue` | 2 | 2 |
| P498 | `hyperref` | `colorlinks=true,linkcolor=blue,citecolor=blue,urlcolor=black` | 2 | 2 |
| P499 | `hyperref` | `colorlinks=true,linkcolor=blue,citecolor=blue,urlcolor=blue` | 2 | 2 |
| P500 | `hyperref` | `colorlinks=true,linkcolor=blue,urlcolor=blue,citecolor=blue` | 2 | 2 |
| P501 | `hyperref` | `colorlinks=true,linkcolor=blue!45!black,citecolor=blue!45!black,urlcolor=blue!45!black` | 2 | 2 |
| P502 | `hyperref` | `colorlinks=true,linkcolor=blue!50!black,citecolor=blue!50!black,urlcolor=blue!50!black` | 2 | 2 |
| P503 | `hyperref` | `colorlinks=true,linkcolor=blue!55!black,citecolor=green!45!black,urlcolor=blue!55!black` | 2 | 2 |
| P504 | `hyperref` | `colorlinks=true,linkcolor=linkBlue,citecolor=linkBlue,urlcolor=linkBlue` | 2 | 2 |
| P505 | `hyperref` | `colorlinks=true,pagebackref=true` | 2 | 2 |
| P506 | `hyperref` | `hidelinks,backref=page` | 2 | 2 |
| P507 | `hyperref` | `hidelinks,hypertexnames=false,breaklinks=true` | 2 | 2 |
| P508 | `hyperref` | `hidelinks,unicode` | 2 | 2 |
| P509 | `hyperref` | `hypertexnames=false` | 2 | 2 |
| P510 | `hyperref` | `ocgcolorlinks` | 2 | 2 |
| P511 | `hyperref` | `pagebackref,colorlinks,citecolor=blue,linkcolor=magenta` | 2 | 2 |
| P512 | `hyperref` | `pdfpagelabels` | 2 | 2 |
| P513 | `hyperref` | `pdftex,citecolor=green,linkcolor=red` | 2 | 2 |
| P514 | `hyperref` | `pdftex,pdfpagelabels,bookmarks,hyperindex,hyperfigures` | 2 | 2 |
| P515 | `hyperref` | `unicode` | 2 | 2 |
| P516 | `hyperref` | `unicode=true,hidelinks,hypertexnames=false` | 2 | 2 |
| P604 | `upref` | — | 2 | 2 |
| P613 | `zref-check` | — | 2 | 2 |
| P634 | `alphalph` | — | 1 | 1 |
| P746 | `cleveref` | `german,nameinlink, noabbrev,capitalise` | 1 | 1 |
| P747 | `cleveref` | `german,nameinlink,noabbrev` | 1 | 1 |
| P786 | `fancyref` | — | 1 | 1 |
| P803 | `footnotebackref` | — | 1 | 1 |
| P866 | `hypdestopt` | — | 1 | 1 |
| P867 | `hypdoc` | — | 1 | 1 |
| P868 | `hypernat` | — | 1 | 1 |
| P869 | `hyperref` | `bookmarks,bookmarksopen,pdfstartview=FitH` | 1 | 1 |
| P870 | `hyperref` | `bookmarks=true,bookmarksopen=true,colorlinks=true,hyperfootnotes=false,filecolor=black,linkcolor=blue,urlcolor=blue,pdfauthor={Christian Tellechea},pdftitle={xstring},pdfsubject={package for strings of tokens},pdfkeywords={xstring,latex,string},pdfcreator={LaTeX}` | 1 | 1 |
| P871 | `hyperref` | `bookmarks=true,bookmarksopen=true,colorlinks=true,hyperfootnotes=false,filecolor=black,linkcolor=blue,urlcolor=blue,pdfauthor={Christian Tellechea},pdftitle={xstring},pdfsubject={package pour la manipulation de chaines de tokens},pdfkeywords={xstring,latex,tex,string,chaine},pdfcreator={LaTeX}` | 1 | 1 |
| P872 | `hyperref` | `breaklinks` | 1 | 1 |
| P873 | `hyperref` | `colorlinks = true, linkcolor = blue, urlcolor = blue, citecolor = blue, anchorcolor = blue` | 1 | 1 |
| P874 | `hyperref` | `colorlinks,` | 1 | 1 |
| P875 | `hyperref` | `colorlinks,allcolors=blue` | 1 | 1 |
| P876 | `hyperref` | `colorlinks,allcolors=blue,backref=page` | 1 | 1 |
| P877 | `hyperref` | `colorlinks,linktocpage` | 1 | 1 |
| P878 | `hyperref` | `colorlinks,urlcolor=blue` | 1 | 1 |
| P879 | `hyperref` | `colorlinks,urlcolor=blue,linkcolor=blue, filecolor=Teal` | 1 | 1 |
| P880 | `hyperref` | `colorlinks,urlcolor=DarkSlateGrey,citecolor=black, plainpages=false,breaklinks=true,linkcolor=DarkSlateGrey` | 1 | 1 |
| P881 | `hyperref` | `colorlinks,urlcolor=DarkSlateGrey,citecolor=MidnightBlue, plainpages=false,breaklinks=true,linkcolor=DarkSlateGrey, filecolor=Teal` | 1 | 1 |
| P882 | `hyperref` | `colorlinks,urlcolor=DarkSlateGrey,citecolor=MidnightBlue, plainpages=false,breaklinks=true,linkcolor=DarkSlateGrey,filecolor=Teal, baseurl=biblatex-chicago.pdf\#` | 1 | 1 |
| P883 | `hyperref` | `colorlinks=true, allcolors=blue` | 1 | 1 |
| P884 | `hyperref` | `colorlinks=true, linkcolor=blue` | 1 | 1 |
| P885 | `hyperref` | `colorlinks=true, linkcolor=red, urlcolor=blue, citecolor=gray` | 1 | 1 |
| P886 | `hyperref` | `colorlinks=true,linkcolor=blue,anchorcolor=blue,citecolor=blue,pagebackref,linktocpage` | 1 | 1 |
| P887 | `hyperref` | `colorlinks=true,linkcolor=blue,urlcolor=blue` | 1 | 1 |
| P888 | `hyperref` | `dvips,bookmarksopen` | 1 | 1 |
| P889 | `hyperref` | `linktocpage, hyperindex, plainpages=false, bookmarksopenlevel=1, bookmarksnumbered=false, pdfview=FitH, pdfstartview=FitH, unicode` | 1 | 1 |
| P890 | `hyperref` | `pagebackref=true,colorlinks=true,linkcolor=blue,citecolor=blue,urlcolor=blue` | 1 | 1 |
| P891 | `hyperref` | `pdftex, colorlinks=true` | 1 | 1 |
| P892 | `hyperref` | `pdftex, final, pdfstartview = FitV, linktocpage = false, breaklinks = true,` | 1 | 1 |
| P893 | `hyperref` | `pdftex,colorlinks=true` | 1 | 1 |
| P894 | `hyperref` | `pdftex,colorlinks=true,plainpages=false,pdfpagelabels,linktocpage` | 1 | 1 |
| P895 | `hyperref` | `pdftex,pagebackref=false,draft=false,pdfpagelabels=false,pdfstartview=FitH,pdfstartpage=1,bookmarks=true,pdfauthor={LiN},pdftitle={PD},pdfsubject={Titlei},pdfkeywords={words},unicode=true` | 1 | 1 |
| P896 | `hyperref` | `tex4ht` | 1 | 1 |
| P897 | `hyperref` | `unicode,bookmarks` | 1 | 1 |
| P898 | `hyperref` | `unicode,bookmarks,linktocpage=true, pagebackref=true` | 1 | 1 |
| P991 | `refstyle` | — | 1 | 1 |
| P1054 | `totcount` | — | 1 | 1 |
| P1079 | `zref-vario` | — | 1 | 1 |

#### 环境（3 项）

| ID | 环境 | `\begin` 次数 | 文件数 |
|---|---|---:|---:|
| E074 | `reference` | 282 | 65 |
| E324 | `refcontext` | 12 | 2 |
| E619 | `references` | 2 | 2 |

### 块 1F：内核列表、表格、浮动体与段落环境

- 目标：补齐不依赖第三方宏包的基础环境和 article 已有编辑能力。
- 依赖：无；为阶段 2 的宏包扩展提供基线。
- 工作量：0.5–1 人日。
- 修复方案：`03-block-1f.md`

#### 宏包（14 项）

| ID | 宏包 | 选项 | 出现次数 | 文件数 |
|---|---|---|---:|---:|
| P011 | `xcolor` | — | 133 | 118 |
| P015 | `color` | — | 111 | 100 |
| P065 | `xcolor` | `dvipsnames` | 28 | 27 |
| P119 | `xcolor` | `table` | 12 | 12 |
| P185 | `xcolor` | `hyperref,svgnames` | 6 | 6 |
| P267 | `xcolor` | `dvipsnames,table` | 4 | 4 |
| P283 | `color` | `usenames,dvipsnames` | 3 | 3 |
| P337 | `xcolor` | `svgnames` | 3 | 3 |
| P338 | `xcolor` | `x11names` | 3 | 3 |
| P605 | `xcolor` | `table,x11names` | 2 | 2 |
| P606 | `xcolor` | `usenames,dvipsnames,svgnames,table` | 2 | 2 |
| P964 | `pdfrender` | — | 1 | 1 |
| P1068 | `xcolor` | `usenames` | 1 | 1 |
| P1073 | `xxcolor` | — | 1 | 1 |

#### 环境（42 项）

| ID | 环境 | `\begin` 次数 | 文件数 |
|---|---|---:|---:|
| E005 | `enumerate` | 10405 | 1193 |
| E009 | `center` | 4689 | 651 |
| E011 | `itemize` | 3552 | 585 |
| E021 | `tabular` | 2095 | 458 |
| E034 | `figure` | 968 | 220 |
| E041 | `quote` | 798 | 295 |
| E054 | `table` | 559 | 183 |
| E064 | `description` | 404 | 120 |
| E066 | `minipage` | 385 | 96 |
| E106 | `picture` | 130 | 41 |
| E113 | `quotation` | 121 | 76 |
| E135 | `verse` | 81 | 11 |
| E162 | `figure*` | 56 | 14 |
| E200 | `flushleft` | 38 | 26 |
| E201 | `flushright` | 38 | 25 |
| E228 | `table*` | 28 | 6 |
| E257 | `tabular*` | 20 | 7 |
| E263 | `samepage` | 19 | 8 |
| E272 | `list` | 18 | 17 |
| E327 | `centering` | 11 | 4 |
| E382 | `fullwidth` | 7 | 2 |
| E393 | `altverse` | 6 | 1 |
| E400 | `color` | 6 | 2 |
| E429 | `lrbox` | 5 | 4 |
| E477 | `patverse` | 4 | 1 |
| E486 | `sloppypar` | 4 | 3 |
| E495 | `trivlist` | 4 | 3 |
| E513 | `doubleline` | 3 | 1 |
| E534 | `raggedleft` | 3 | 3 |
| E535 | `raggedright` | 3 | 2 |
| E540 | `spacing` | 3 | 3 |
| E578 | `doublespace` | 2 | 1 |
| E602 | `minipage*` | 2 | 2 |
| E672 | `blue` | 1 | 1 |
| E675 | `center*` | 1 | 1 |
| E719 | `fullpage` | 1 | 1 |
| E721 | `green` | 1 | 1 |
| E759 | `orange` | 1 | 1 |
| E782 | `red` | 1 | 1 |
| E807 | `tightcenter` | 1 | 1 |
| E814 | `varwidth` | 1 | 1 |
| E820 | `yellow` | 1 | 1 |

## 阶段 2：常用文档类与正文扩展

### 块 2A：AMS 文档类、定理与证明

- 目标：实现 amsart/amsbook/amsproc、amsthm 及语料中的定理类环境。
- 依赖：阶段 1A、1B、1E。
- 工作量：0.5–1 人日。
- 修复方案：`03-block-2a.md`

#### 文档类（35 项）

| ID | 文档类 | 选项 | 出现次数 | 文件数 |
|---|---|---|---:|---:|
| D011 | `amsart` | `11pt` | 39 | 39 |
| D018 | `amsart` | `12pt` | 20 | 20 |
| D022 | `amsart` | — | 19 | 19 |
| D025 | `amsart` | `11pt,reqno` | 14 | 14 |
| D029 | `amsart` | `11pt,a4paper` | 10 | 10 |
| D038 | `amsart` | `11pt, a4paper` | 6 | 6 |
| D048 | `amsart` | `10pt` | 5 | 5 |
| D049 | `amsart` | `a4paper,10pt` | 5 | 5 |
| D053 | `amsart` | `11pt,letterpaper,reqno` | 4 | 4 |
| D054 | `amsart` | `12pt,reqno` | 4 | 4 |
| D062 | `amsart` | `12pt,a4paper` | 3 | 3 |
| D063 | `amsart` | `a4paper,11pt` | 3 | 3 |
| D075 | `amsart` | `11pt,centertags,oneside` | 2 | 2 |
| D076 | `amsart` | `11pt,reqno,a4paper` | 2 | 2 |
| D077 | `amsart` | `12pt, letter` | 2 | 2 |
| D078 | `amsart` | `12pt, reqno` | 2 | 2 |
| D079 | `amsart` | `a4,reqno,11pt` | 2 | 2 |
| D080 | `amsart` | `a4paper` | 2 | 2 |
| D081 | `amsart` | `a4paper,11pt,twoside` | 2 | 2 |
| D082 | `amsart` | `leqno,10pt` | 2 | 2 |
| D083 | `amsart` | `leqno,12pt` | 2 | 2 |
| D084 | `amsart` | `letter, reqno,11pt` | 2 | 2 |
| D085 | `amsart` | `reqno` | 2 | 2 |
| D135 | `amsart` | `11pt,a4paper,leqno` | 1 | 1 |
| D136 | `amsart` | `11pt,leqno,oneside` | 1 | 1 |
| D137 | `amsart` | `11pt,letterpaper` | 1 | 1 |
| D138 | `amsart` | `12pt,leqno` | 1 | 1 |
| D139 | `amsart` | `12pt,twoside` | 1 | 1 |
| D140 | `amsart` | `a4paper, 11pt` | 1 | 1 |
| D141 | `amsart` | `a4paper,11pt,oneside` | 1 | 1 |
| D142 | `amsart` | `intlimits,tbtags,reqno` | 1 | 1 |
| D143 | `amsart` | `leqno` | 1 | 1 |
| D144 | `amsart` | `oneside` | 1 | 1 |
| D145 | `amsbook` | — | 1 | 1 |
| D148 | `amsproc` | — | 1 | 1 |

#### 宏包（8 项）

| ID | 宏包 | 选项 | 出现次数 | 文件数 |
|---|---|---|---:|---:|
| P007 | `amsthm` | — | 207 | 189 |
| P081 | `thmtools` | — | 19 | 8 |
| P183 | `thm-restate` | — | 6 | 5 |
| P320 | `ntheorem` | `framed,amsmath,thmmarks,hyperref` | 3 | 3 |
| P327 | `saetze-schmoeger` | — | 3 | 3 |
| P639 | `amsthm` | `exercise` | 1 | 1 |
| P955 | `ntheorem` | — | 1 | 1 |
| P1040 | `thmdef-key` | — | 1 | 1 |

#### 环境（182 项）

| ID | 环境 | `\begin` 次数 | 文件数 |
|---|---|---:|---:|
| E001 | `proof` | 19999 | 827 |
| E003 | `lemma` | 14723 | 356 |
| E014 | `definition` | 3080 | 399 |
| E017 | `example` | 2347 | 389 |
| E023 | `theorem` | 1859 | 425 |
| E024 | `remark` | 1821 | 273 |
| E026 | `proposition` | 1723 | 303 |
| E038 | `defn` | 820 | 282 |
| E040 | `eg` | 805 | 25 |
| E049 | `prop` | 649 | 225 |
| E051 | `corollary` | 624 | 181 |
| E055 | `thm` | 545 | 194 |
| E057 | `lem` | 505 | 110 |
| E069 | `Example` | 339 | 56 |
| E079 | `satz` | 248 | 22 |
| E081 | `slogan` | 244 | 60 |
| E082 | `explain` | 242 | 151 |
| E084 | `cor` | 220 | 84 |
| E086 | `beweis` | 202 | 18 |
| E091 | `rem` | 161 | 35 |
| E096 | `marker` | 150 | 22 |
| E102 | `beispiel` | 141 | 30 |
| E110 | `df` | 124 | 6 |
| E111 | `situation` | 124 | 52 |
| E116 | `Lemma` | 112 | 10 |
| E122 | `outcome` | 97 | 97 |
| E133 | `Remark` | 88 | 8 |
| E138 | `Theorem` | 79 | 10 |
| E139 | `beispiele` | 78 | 4 |
| E140 | `Proposition` | 78 | 8 |
| E152 | `Corollary` | 63 | 11 |
| E154 | `beweise` | 61 | 2 |
| E156 | `Explain` | 60 | 25 |
| E158 | `RMK` | 58 | 2 |
| E166 | `defish` | 53 | 23 |
| E169 | `conjecture` | 52 | 30 |
| E173 | `Prop` | 48 | 2 |
| E175 | `warning` | 48 | 13 |
| E180 | `Definition` | 43 | 7 |
| E181 | `theo` | 43 | 6 |
| E185 | `note` | 42 | 6 |
| E187 | `introduction` | 41 | 41 |
| E189 | `property` | 41 | 4 |
| E190 | `Thm` | 41 | 3 |
| E191 | `Conditions` | 40 | 2 |
| E192 | `dfn` | 40 | 6 |
| E194 | `notn` | 40 | 12 |
| E195 | `rmk` | 40 | 4 |
| E197 | `definition*` | 39 | 6 |
| E204 | `bemerkung` | 37 | 13 |
| E214 | `lemm` | 32 | 2 |
| E218 | `maintheorem` | 31 | 13 |
| E227 | `statute` | 28 | 14 |
| E232 | `notation` | 27 | 15 |
| E234 | `Def` | 26 | 3 |
| E238 | `defi` | 24 | 6 |
| E246 | `sometheorem` | 22 | 1 |
| E269 | `Coro` | 18 | 2 |
| E270 | `digress` | 18 | 18 |
| E278 | `vereinbarung` | 17 | 3 |
| E291 | `caveat` | 15 | 1 |
| E293 | `claim` | 15 | 9 |
| E294 | `construction` | 15 | 5 |
| E297 | `restatable` | 15 | 5 |
| E301 | `Construction` | 14 | 2 |
| E306 | `axiom` | 13 | 11 |
| E307 | `BDef` | 13 | 1 |
| E308 | `conj` | 13 | 9 |
| E321 | `exm` | 12 | 2 |
| E326 | `theoremletter` | 12 | 2 |
| E328 | `coro` | 11 | 5 |
| E329 | `erinnerung` | 11 | 5 |
| E333 | `reading` | 11 | 11 |
| E343 | `folgerung` | 10 | 6 |
| E349 | `recollection` | 10 | 8 |
| E350 | `recommended` | 10 | 1 |
| E371 | `folgerungen` | 8 | 6 |
| E374 | `remark*` | 8 | 4 |
| E377 | `tfae` | 8 | 5 |
| E378 | `wichtigesbeispiel` | 8 | 3 |
| E380 | `conv` | 7 | 3 |
| E388 | `Rem` | 7 | 1 |
| E403 | `exmp` | 6 | 4 |
| E407 | `remarks` | 6 | 5 |
| E414 | `theoremintro` | 6 | 2 |
| E415 | `THM` | 6 | 2 |
| E416 | `thmmain` | 6 | 2 |
| E417 | `thmparts` | 6 | 3 |
| E419 | `alglemma` | 5 | 1 |
| E421 | `assumption` | 5 | 5 |
| E426 | `hilfssatz` | 5 | 3 |
| E431 | `mytheo` | 5 | 2 |
| E445 | `wichtigerhilfssatz` | 5 | 2 |
| E457 | `Conjecture` | 4 | 2 |
| E460 | `defn-prop` | 4 | 2 |
| E469 | `intro` | 4 | 4 |
| E470 | `intro-theorem` | 4 | 1 |
| E472 | `motivation` | 4 | 1 |
| E475 | `Notation` | 4 | 2 |
| E479 | `Proof` | 4 | 1 |
| E480 | `propertylist` | 4 | 4 |
| E493 | `theoremD` | 4 | 4 |
| E494 | `thmABC` | 4 | 2 |
| E496 | `unnumberedremark` | 4 | 2 |
| E497 | `warn` | 4 | 2 |
| E498 | `YetAnotherTheorem` | 4 | 1 |
| E502 | `algcorollary` | 3 | 1 |
| E504 | `ax` | 3 | 1 |
| E505 | `bezoutproof` | 3 | 3 |
| E517 | `euclidproof` | 3 | 3 |
| E531 | `propo` | 3 | 1 |
| E537 | `schreibweisen` | 3 | 2 |
| E546 | `trick` | 3 | 1 |
| E556 | `Ahlfors` | 2 | 1 |
| E557 | `algtheorem` | 2 | 1 |
| E559 | `behauptung` | 2 | 1 |
| E560 | `beispieleX` | 2 | 2 |
| E561 | `bemerkungen` | 2 | 2 |
| E568 | `bvhtheorem` | 2 | 2 |
| E569 | `celemma` | 2 | 2 |
| E573 | `corollaire` | 2 | 2 |
| E575 | `dhtheorem` | 2 | 2 |
| E579 | `eigenschaften` | 2 | 1 |
| E582 | `euclid` | 2 | 1 |
| E583 | `exa` | 2 | 2 |
| E587 | `fundamental` | 2 | 2 |
| E588 | `gallagherthm` | 2 | 2 |
| E592 | `intro-conjecture` | 2 | 1 |
| E593 | `intro-corollary` | 2 | 1 |
| E597 | `literaturetheorem` | 2 | 2 |
| E604 | `myexample` | 2 | 1 |
| E605 | `myitemthm` | 2 | 2 |
| E606 | `mytheo*` | 2 | 1 |
| E608 | `namedtheorem` | 2 | 2 |
| E609 | `namedtheoreminner` | 2 | 2 |
| E613 | `pfclaim` | 2 | 1 |
| E617 | `properties` | 2 | 1 |
| E620 | `rema` | 2 | 2 |
| E621 | `satz*` | 2 | 1 |
| E628 | `styledtheorem` | 2 | 1 |
| E638 | `theorem*` | 2 | 2 |
| E639 | `theoremA` | 2 | 2 |
| E640 | `theoremB` | 2 | 2 |
| E641 | `theoremC` | 2 | 2 |
| E642 | `theoremE` | 2 | 2 |
| E643 | `theoremF` | 2 | 2 |
| E644 | `theoremH` | 2 | 2 |
| E645 | `theoremJ` | 2 | 2 |
| E646 | `theoremQ` | 2 | 2 |
| E647 | `thmdescription` | 2 | 1 |
| E652 | `Warning` | 2 | 2 |
| E653 | `wichtigebemerkung` | 2 | 2 |
| E654 | `wichtigedefinition` | 2 | 1 |
| E663 | `alternativtheorem` | 1 | 1 |
| E664 | `antheo` | 1 | 1 |
| E665 | `anwendung` | 1 | 1 |
| E674 | `bthm` | 1 | 1 |
| E679 | `churchsthesis` | 1 | 1 |
| E681 | `claim*` | 1 | 1 |
| E686 | `corsw` | 1 | 1 |
| E689 | `defin` | 1 | 1 |
| E702 | `eigenschaftenNoCounter` | 1 | 1 |
| E707 | `Ex` | 1 | 1 |
| E723 | `hilfssatz*` | 1 | 1 |
| E731 | `lemsw` | 1 | 1 |
| E737 | `mainthm` | 1 | 1 |
| E739 | `merkregel` | 1 | 1 |
| E745 | `myconjecture` | 1 | 1 |
| E750 | `myproposition` | 1 | 1 |
| E753 | `mytheorem` | 1 | 1 |
| E755 | `notat` | 1 | 1 |
| E756 | `note*` | 1 | 1 |
| E757 | `oldthm` | 1 | 1 |
| E767 | `plaindefinition` | 1 | 1 |
| E768 | `plaindefinition*` | 1 | 1 |
| E771 | `pro` | 1 | 1 |
| E774 | `proofof` | 1 | 1 |
| E775 | `propdef` | 1 | 1 |
| E794 | `spezialfall` | 1 | 1 |
| E805 | `theoremS` | 1 | 1 |
| E806 | `thmsw` | 1 | 1 |
| E813 | `varthm` | 1 | 1 |

### 块 2B：KOMA-Script、memoir 与书版变体

- 目标：对齐 KOMA/memoir/tufte 等文档类及其专用页面与环境。
- 依赖：阶段 1A、1C、1F。
- 工作量：0.5–1 人日。
- 修复方案：`03-block-2b.md`

#### 文档类（72 项）

| ID | 文档类 | 选项 | 出现次数 | 文件数 |
|---|---|---|---:|---:|
| D013 | `scrartcl` | — | 30 | 20 |
| D015 | `scrbook` | — | 24 | 8 |
| D020 | `scrartcl` | `a4paper` | 20 | 20 |
| D024 | `scrartcl` | `a4paper,9pt` | 15 | 15 |
| D034 | `scrartcl` | `twoside` | 8 | 2 |
| D037 | `memoir` | — | 7 | 7 |
| D046 | `scrreprt` | — | 6 | 4 |
| D047 | `scrreprt` | `10pt,twoside,BCOR=12mm,DIV=calc` | 6 | 2 |
| D058 | `memoir` | `...` | 4 | 1 |
| D060 | `scrbook` | `a4paper,oneside,DIV15,BCOR12mm` | 4 | 4 |
| D061 | `scrlttr2` | — | 4 | 2 |
| D071 | `memoir` | `openany` | 3 | 3 |
| D074 | `scrbook` | `headings=optiontotocandhead` | 3 | 2 |
| D116 | `scrartcl` | `11pt,a4paper,oneside` | 2 | 2 |
| D117 | `scrartcl` | `areasetadvanced` | 2 | 2 |
| D118 | `scrartcl` | `BCOR=12mm,DIV=calc,twoside` | 2 | 2 |
| D119 | `scrartcl` | `DIV=classic` | 2 | 2 |
| D120 | `scrartcl` | `footlines=2.1` | 2 | 2 |
| D121 | `scrartcl` | `pagesize=auto` | 2 | 2 |
| D122 | `scrartcl` | `paper=a4` | 2 | 1 |
| D123 | `scrartcl` | `twoside,DIV=15,BCOR=12mm` | 2 | 2 |
| D124 | `scrbook` | `captions=topbeside` | 2 | 2 |
| D125 | `scrbook` | `headheight=19.6pt` | 2 | 2 |
| D126 | `scrlttr2` | `version=last` | 2 | 2 |
| D127 | `scrlttr2` | `visualize` | 2 | 2 |
| D128 | `scrreprt` | `BCOR=8.25mm` | 2 | 2 |
| D182 | `artikel3` | `parskip=false, DIV=8, headings=normal, pagesize=auto` | 1 | 1 |
| D222 | `memoir` | `...*pt...` | 1 | 1 |
| D223 | `memoir` | `10pt,letterpaper,extrafontsizes` | 1 | 1 |
| D224 | `memoir` | `10pt,letterpaper,oneside` | 1 | 1 |
| D225 | `memoir` | `a4paper` | 1 | 1 |
| D226 | `memoir` | `article` | 1 | 1 |
| D227 | `memoir` | `letterpaper` | 1 | 1 |
| D228 | `memoir` | `letterpaper,10pt,extrafontsizes` | 1 | 1 |
| D229 | `memoir` | `letterpaper,10pt,twoside,onecolumn,openright,final` | 1 | 1 |
| D230 | `memoir` | `oneside,12pt` | 1 | 1 |
| D231 | `memoir` | `showtrims` | 1 | 1 |
| D232 | `memoir` | `showtrims,a6paper,9pt,english` | 1 | 1 |
| D233 | `memoir` | `twocolumn...` | 1 | 1 |
| D236 | `mwrep` | — | 1 | 1 |
| D248 | `scrartcl` | `11pt,a4paper,oneside,landscape` | 1 | 1 |
| D249 | `scrartcl` | `a4paper, landscape` | 1 | 1 |
| D250 | `scrartcl` | `a4paper, landscape, 12pt` | 1 | 1 |
| D251 | `scrartcl` | `a4paper,10pt` | 1 | 1 |
| D252 | `scrartcl` | `a4paper,12pt` | 1 | 1 |
| D253 | `scrartcl` | `a4paper,headlines=2.1` | 1 | 1 |
| D254 | `scrartcl` | `a4paper,landscape` | 1 | 1 |
| D255 | `scrartcl` | `a4paper,landscape,9pt` | 1 | 1 |
| D256 | `scrartcl` | `a4paper,parskip=half` | 1 | 1 |
| D257 | `scrartcl` | `a5paper` | 1 | 1 |
| D258 | `scrartcl` | `a5paper,9pt` | 1 | 1 |
| D259 | `scrartcl` | `DIV=18,parskip=half` | 1 | 1 |
| D260 | `scrartcl` | `DIV=8, pagesize=auto` | 1 | 1 |
| D261 | `scrartcl` | `DIV=8, parskip=half, pagesize=auto` | 1 | 1 |
| D262 | `scrartcl` | `fontsize=12pt,parskip=half` | 1 | 1 |
| D263 | `scrartcl` | `headlines=2.1` | 1 | 1 |
| D264 | `scrartcl` | `pagesize=auto, fontsize=12pt, DIV=9, parskip=half` | 1 | 1 |
| D265 | `scrartcl` | `paper=a5,pagesize` | 1 | 1 |
| D266 | `scrartcl` | `parskip=false, DIV=8, headings=normal, pagesize=auto` | 1 | 1 |
| D267 | `scrartcl` | `parskip=half, pagesize=auto, version=last` | 1 | 1 |
| D268 | `scrbook` | `DIV15,BCOR12mm` | 1 | 1 |
| D269 | `scrbook` | `headings=optiontohead` | 1 | 1 |
| D270 | `scrbook` | `paper=6in:9in,10pt,twoside,pagesize=pdftex,openright,headings=twolinechapter,chapterprefix=true` | 1 | 1 |
| D271 | `scrguide` | `english` | 1 | 1 |
| D272 | `scrguide` | `ngerman` | 1 | 1 |
| D273 | `scrlttr2` | `a4paper, 12pt, KOMAold` | 1 | 1 |
| D274 | `scrlttr2` | `a4paper, 12pt, KOMAold, sections` | 1 | 1 |
| D275 | `scrreprt` | `a4paper,notitlepage,parskip=half` | 1 | 1 |
| D276 | `scrreprt` | `paper=a4, pagesize, DIV=20, english, headings=small,11pt, titlepage=false, numbers=noendperiod` | 1 | 1 |
| D288 | `thesis` | `12pt,a4paper` | 1 | 1 |
| D289 | `tufte-book` | — | 1 | 1 |
| D290 | `tufte-handout` | — | 1 | 1 |

#### 宏包（33 项）

| ID | 宏包 | 选项 | 出现次数 | 文件数 |
|---|---|---|---:|---:|
| P070 | `scrlayer-scrpage` | — | 25 | 8 |
| P125 | `scrlayer-scrpage` | `automark` | 11 | 4 |
| P140 | `typearea` | — | 9 | 5 |
| P180 | `listpen` | — | 6 | 6 |
| P250 | `scrlayer-notecolumn` | — | 4 | 4 |
| P261 | `tocbasic` | — | 4 | 4 |
| P540 | `multivol` | — | 2 | 2 |
| P569 | `scrextend` | `extendedfeature=title` | 2 | 2 |
| P570 | `scrlayer` | — | 2 | 2 |
| P571 | `scrlayer-scrpage` | `autooneside=false` | 2 | 2 |
| P572 | `scrlfile` | — | 2 | 2 |
| P585 | `tocbasic` | `enablepatch={chapter,listoffigure}` | 2 | 2 |
| P586 | `tocbasic` | `enablepatch={chapter,listoffigures}` | 2 | 2 |
| P587 | `tocbasic` | `enablepatch=caption,tablecaptionabove` | 2 | 2 |
| P588 | `tocbasic` | `enablepatch=chapter` | 2 | 2 |
| P589 | `tocbasic` | `enablepatch=chapter,enablepatch=listoffigures` | 2 | 2 |
| P590 | `tocbasic` | `enablepatch=listoffigures` | 2 | 2 |
| P594 | `typearea` | `BCOR=8.25mm` | 2 | 2 |
| P595 | `typearea` | `DIV=15` | 2 | 2 |
| P596 | `typearea` | `DIV=15,BCOR=12mm` | 2 | 2 |
| P597 | `typearea` | `DIV=calc` | 2 | 2 |
| P598 | `typearea` | `footlines=2.1` | 2 | 2 |
| P599 | `typearea` | `headinclude=false,footinclude=false, paper=landscape,paper=5cm:3cm` | 2 | 2 |
| P600 | `typearea` | `headlines=2.1` | 2 | 2 |
| P601 | `typearea` | `paper=A4,pagesize` | 2 | 2 |
| P733 | `bringhurst` | — | 1 | 1 |
| P931 | `memlays` | — | 1 | 1 |
| P932 | `memsty` | — | 1 | 1 |
| P996 | `scrextend` | — | 1 | 1 |
| P997 | `scrhack` | — | 1 | 1 |
| P998 | `scrtime` | — | 1 | 1 |
| P1058 | `typearea` | `headinclude=false,footinclude=false, paper=A8,landscape` | 1 | 1 |
| P1059 | `typearea` | `headinclude=false,footinclude=false, paper=A8,paper=landscape` | 1 | 1 |

#### 环境（3 项）

| ID | 环境 | `\begin` 次数 | 文件数 |
|---|---|---:|---:|
| E452 | `articleside` | 4 | 1 |
| E705 | `EnvFullwidth` | 1 | 1 |
| E818 | `vplace` | 1 | 1 |

### 块 2C：列表、分栏与段落间距

- 目标：实现 enumitem、paralist、multicol、setspace 等扩展。
- 依赖：阶段 1C、1F。
- 工作量：0.5–1 人日。
- 修复方案：`03-block-2c.md`

#### 宏包（42 项）

| ID | 宏包 | 选项 | 出现次数 | 文件数 |
|---|---|---|---:|---:|
| P013 | `enumitem` | — | 119 | 115 |
| P023 | `enumerate` | — | 68 | 67 |
| P040 | `multicol` | — | 43 | 43 |
| P045 | `parskip` | — | 38 | 38 |
| P074 | `ulem` | `normalem` | 22 | 22 |
| P096 | `enumitem` | `shortlabels` | 16 | 15 |
| P097 | `ragged2e` | — | 16 | 11 |
| P107 | `setspace` | — | 14 | 14 |
| P145 | `enumitem` | `inline` | 8 | 8 |
| P161 | `indentfirst` | — | 7 | 7 |
| P177 | `footmisc` | `perpage,symbol*,para,multiple` | 6 | 6 |
| P202 | `parskip` | `parfill` | 5 | 5 |
| P204 | `tasks` | — | 5 | 5 |
| P254 | `soul` | — | 4 | 4 |
| P293 | `footmisc` | `bottom` | 3 | 3 |
| P294 | `footnote` | — | 3 | 3 |
| P322 | `paralist` | — | 3 | 3 |
| P329 | `setspace` | `onehalfspacing` | 3 | 2 |
| P421 | `footmisc` | — | 2 | 2 |
| P422 | `footmisc` | `perpage` | 2 | 2 |
| P517 | `hyphenat` | — | 2 | 2 |
| P526 | `lineno` | — | 2 | 2 |
| P527 | `lineno` | `pagewise` | 2 | 2 |
| P528 | `marginnote` | — | 2 | 2 |
| P536 | `mdwlist` | — | 2 | 2 |
| P554 | `parskip` | `indent,skip=3pt plus 1pt minus 1pt` | 2 | 2 |
| P573 | `setspace` | `nodisplayskipstretch` | 2 | 2 |
| P580 | `tablefootnote` | — | 2 | 2 |
| P767 | `dblfnote` | — | 1 | 1 |
| P777 | `embrac` | `biblatex` | 1 | 1 |
| P779 | `enumitem` | `checklist` | 1 | 1 |
| P801 | `footmisc` | `hang, flushmargin` | 1 | 1 |
| P802 | `footmisc` | `multiple` | 1 | 1 |
| P910 | `leading` | — | 1 | 1 |
| P911 | `lettrine` | — | 1 | 1 |
| P944 | `mparhack` | — | 1 | 1 |
| P960 | `paralist` | `alwaysadjust` | 1 | 1 |
| P961 | `paralist` | `pointlessenum,flushleft` | 1 | 1 |
| P990 | `ragged2e` | `document` | 1 | 1 |
| P1030 | `tablists` | — | 1 | 1 |
| P1031 | `tabto` | — | 1 | 1 |
| P1061 | `ulem` | — | 1 | 1 |

#### 环境（42 项）

| ID | 环境 | `\begin` 次数 | 文件数 |
|---|---|---:|---:|
| E089 | `desc` | 184 | 5 |
| E105 | `items` | 136 | 4 |
| E121 | `liste` | 98 | 2 |
| E155 | `multicols` | 61 | 32 |
| E211 | `desclist` | 34 | 16 |
| E212 | `alphenumerate` | 32 | 2 |
| E213 | `enumialphparenastyle` | 32 | 17 |
| E233 | `tagenumerate` | 27 | 15 |
| E262 | `parenum` | 19 | 6 |
| E267 | `bspenum` | 18 | 9 |
| E268 | `compactitem` | 18 | 4 |
| E284 | `labeling` | 16 | 8 |
| E290 | `adjustwidth` | 15 | 1 |
| E336 | `todolist` | 11 | 2 |
| E337 | `addmargin` | 10 | 6 |
| E356 | `defenum` | 9 | 5 |
| E363 | `textenum` | 9 | 3 |
| E368 | `dinglist` | 8 | 5 |
| E372 | `Piautolist` | 8 | 4 |
| E385 | `plainlist` | 7 | 1 |
| E391 | `addmargin*` | 6 | 2 |
| E405 | `Pilist` | 6 | 4 |
| E448 | `adjustwidth*` | 4 | 1 |
| E462 | `dingautolist` | 4 | 2 |
| E473 | `myenumerate` | 4 | 1 |
| E474 | `myindentpar` | 4 | 1 |
| E508 | `compactenum` | 3 | 3 |
| E515 | `enumerate*` | 3 | 3 |
| E523 | `lineitems` | 3 | 1 |
| E532 | `pseudofootnotes` | 3 | 3 |
| E533 | `pseudofootnotes*` | 3 | 3 |
| E548 | `wide` | 3 | 1 |
| E558 | `asparaenum` | 2 | 2 |
| E585 | `flexlabelled` | 2 | 1 |
| E591 | `inparaenum` | 2 | 1 |
| E668 | `bemenum` | 1 | 1 |
| E688 | `defenumprops` | 1 | 1 |
| E726 | `itdesc` | 1 | 1 |
| E730 | `leftfullpage` | 1 | 1 |
| E740 | `midpage` | 1 | 1 |
| E741 | `multicols*` | 1 | 1 |
| E747 | `myitemize` | 1 | 1 |

### 块 2D：表格线、跨页表格与单元格

- 目标：实现 array/booktabs/longtable/tabularx/multirow 等。
- 依赖：阶段 1F；与 2C 并行。
- 工作量：0.5–1 人日。
- 修复方案：`03-block-2d.md`

#### 宏包（21 项）

| ID | 宏包 | 选项 | 出现次数 | 文件数 |
|---|---|---|---:|---:|
| P014 | `booktabs` | — | 113 | 109 |
| P018 | `array` | — | 87 | 85 |
| P043 | `tabularx` | — | 40 | 40 |
| P047 | `longtable` | — | 36 | 36 |
| P064 | `multirow` | — | 28 | 27 |
| P084 | `makecell` | — | 18 | 18 |
| P128 | `diagbox` | — | 10 | 10 |
| P144 | `colortbl` | — | 8 | 8 |
| P201 | `nicematrix` | — | 5 | 5 |
| P213 | `arydshln` | — | 4 | 4 |
| P257 | `threeparttable` | — | 4 | 4 |
| P277 | `bigstrut` | — | 3 | 3 |
| P282 | `collcell` | — | 3 | 1 |
| P331 | `slashbox` | — | 3 | 3 |
| P405 | `dcolumn` | — | 2 | 2 |
| P406 | `delarray` | — | 2 | 2 |
| P546 | `nccrules` | — | 2 | 2 |
| P581 | `tabls` | — | 2 | 2 |
| P582 | `tabu` | — | 2 | 2 |
| P610 | `xtab` | — | 2 | 2 |
| P863 | `hhline` | — | 1 | 1 |

#### 环境（9 项）

| ID | 环境 | `\begin` 次数 | 文件数 |
|---|---|---:|---:|
| E123 | `tabularx` | 96 | 33 |
| E146 | `longtable` | 68 | 23 |
| E174 | `tabbing` | 48 | 7 |
| E176 | `desctabular` | 46 | 18 |
| E446 | `xtabular` | 5 | 2 |
| E632 | `tablenotes` | 2 | 2 |
| E633 | `tabu` | 2 | 2 |
| E648 | `threeparttable` | 2 | 2 |
| E712 | `extabular` | 1 | 1 |

### 块 2E：图形、浮动体、标题与子图

- 目标：实现 graphicx、caption、float、subcaption、wrapfig 等。
- 依赖：阶段 1C、1F。
- 工作量：0.5–1 人日。
- 修复方案：`03-block-2e.md`

#### 宏包（76 项）

| ID | 宏包 | 选项 | 出现次数 | 文件数 |
|---|---|---|---:|---:|
| P008 | `graphicx` | — | 206 | 194 |
| P024 | `caption` | — | 60 | 57 |
| P027 | `float` | — | 58 | 56 |
| P077 | `wrapfig` | — | 20 | 18 |
| P087 | `subfigure` | — | 18 | 18 |
| P106 | `rotating` | — | 14 | 14 |
| P109 | `subcaption` | — | 13 | 13 |
| P116 | `graphics` | — | 12 | 10 |
| P131 | `placeins` | `section` | 10 | 10 |
| P135 | `adjustbox` | — | 9 | 9 |
| P146 | `epsfig` | — | 8 | 8 |
| P148 | `floatpagestyle` | — | 8 | 7 |
| P160 | `floatrow` | — | 7 | 7 |
| P166 | `subfig` | — | 7 | 7 |
| P182 | `rotating` | `figuresright` | 6 | 6 |
| P196 | `graphicx` | `pdftex` | 5 | 5 |
| P199 | `lscape` | — | 5 | 5 |
| P220 | `caption2` | `bf,footnotesize` | 4 | 4 |
| P252 | `sidecap` | — | 4 | 4 |
| P300 | `graphicx` | `pdftex,final` | 3 | 3 |
| P323 | `pdflscape` | — | 3 | 3 |
| P324 | `placeins` | — | 3 | 3 |
| P387 | `caption` | `font=normal,labelfont=bf,labelsep=quad` | 2 | 2 |
| P388 | `caption` | `font=small,labelfont=bf,labelsep=period, justification=centerlast` | 2 | 2 |
| P389 | `caption` | `font=small,labelfont=bf,labelsep=period, justification=justified,singlelinecheck=no` | 2 | 2 |
| P390 | `caption` | `font=small,labelfont=bf,labelsep=period, justification=raggedright,singlelinecheck=no` | 2 | 2 |
| P391 | `caption` | `labelsep=newline` | 2 | 2 |
| P416 | `floatrow` | `font=small,captionskip=5pt, footskip=.5\skip\footins,footnoterule=fullsize, floatrowsep=qquad,capbesidesep=quad,capbesideposition=inside, facing=yes,floatHaslist=yes,doublefloataswide=yes` | 2 | 2 |
| P465 | `graphbox` | — | 2 | 2 |
| P466 | `graphics` | `dvips` | 2 | 2 |
| P467 | `graphicx` | `draft` | 2 | 2 |
| P547 | `newfloat` | — | 2 | 2 |
| P566 | `rotating` | `chatter` | 2 | 2 |
| P577 | `subfig` | `caption=false` | 2 | 2 |
| P578 | `subfig` | `config=altsf` | 2 | 2 |
| P737 | `caption` | `font={small,color=lredblack},labelfont=bf,labelsep=period, singlelinecheck=no` | 1 | 1 |
| P738 | `caption` | `font=small,justification=centerlast` | 1 | 1 |
| P739 | `caption` | `font=small,labelfont=bf, labelsep=period,justification=justified, singlelinecheck=no` | 1 | 1 |
| P740 | `caption` | `font=small,labelfont=bf,labelsep=period` | 1 | 1 |
| P741 | `caption` | `font=small,labelfont=bf,labelsep=period, singlelinecheck=no` | 1 | 1 |
| P742 | `caption` | `format=hang,font=bf` | 1 | 1 |
| P743 | `caption` | `labelfont={bf},textfont={it}` | 1 | 1 |
| P744 | `caption` | `labelfont=sl, font=small, width=0.9\textwidth` | 1 | 1 |
| P759 | `cutwin` | — | 1 | 1 |
| P766 | `dblfloatfix` | — | 1 | 1 |
| P770 | `dpfloat` | — | 1 | 1 |
| P787 | `fewerfloatpages` | `trace` | 1 | 1 |
| P791 | `floatflt` | `vflt` | 1 | 1 |
| P792 | `floatrow` | `font={small,sf}, footskip=.5\skip\footins, footnoterule=limited, captionskip=5pt, margins=raggedright, objectset=raggedright, capbesidesep=qquad, floatrowsep=quad, capbesideposition=inside, facing=yes` | 1 | 1 |
| P793 | `floatrow` | `font=small,captionskip=5pt, capbesideframe=yes` | 1 | 1 |
| P794 | `floatrow` | `font=small,footskip=.5\skip\footins, capbesidesep=quad,floatrowsep=quad` | 1 | 1 |
| P795 | `floatrow` | `font=small,footskip=.65\skip\footins,capbesideposition=inside, footnoterule=limited,margins=centering,captionskip=5pt,facing=yes, capbesidesep=quad,floatrowsep=quad` | 1 | 1 |
| P796 | `floatrow` | `font=small,style=plaintop,captionskip=5pt` | 1 | 1 |
| P797 | `floatrow` | `footskip=4pt,objectset=centering` | 1 | 1 |
| P798 | `floatrow` | `footskip=4pt,objectset=centering,capbesidesep=quad` | 1 | 1 |
| P857 | `graphicx` | `demo` | 1 | 1 |
| P858 | `graphicx` | `dvips` | 1 | 1 |
| P859 | `grffile` | — | 1 | 1 |
| P862 | `here` | — | 1 | 1 |
| P973 | `picins` | — | 1 | 1 |
| P1002 | `sidecap` | `innercaption,ragged` | 1 | 1 |
| P1003 | `sidecap` | `margincaption,ragged,centerbody` | 1 | 1 |
| P1004 | `sidecap` | `outercaption,raggedright` | 1 | 1 |
| P1005 | `sidecap` | `outercaption,wide,raggedright` | 1 | 1 |
| P1013 | `stfloats` | — | 1 | 1 |
| P1020 | `subfig` | `format=default,justification=centerlast, labelfont=up,captionskip=5pt` | 1 | 1 |
| P1021 | `subfig` | `format=hang` | 1 | 1 |
| P1022 | `subfig` | `justification=centerlast` | 1 | 1 |
| P1023 | `subfig` | `justification=centerlast,captionskip=7pt, farskip=0pt` | 1 | 1 |
| P1024 | `subfig` | `justification=justified,font=rm` | 1 | 1 |
| P1025 | `subfig` | `justification=raggedright, singlelinecheck=no,captionskip=7pt` | 1 | 1 |
| P1026 | `subfig` | `labelfont=bf,textfont={sl,bf},lofdepth,lotdepth` | 1 | 1 |
| P1027 | `subfig` | `position=top,nearskip=10pt,lofdepth,lotdepth` | 1 | 1 |
| P1028 | `subfigure` | `hang` | 1 | 1 |
| P1053 | `topcapt` | — | 1 | 1 |
| P1066 | `wrapfig` | `verbose` | 1 | 1 |

#### 环境（46 项）

| ID | 环境 | `\begin` 次数 | 文件数 |
|---|---|---:|---:|
| E048 | `efig` | 655 | 29 |
| E124 | `nfig` | 95 | 10 |
| E126 | `myfig` | 92 | 9 |
| E128 | `captionbeside` | 90 | 19 |
| E144 | `fig` | 72 | 10 |
| E147 | `floatrow` | 67 | 6 |
| E149 | `subfloatrow` | 66 | 4 |
| E150 | `wfig` | 65 | 17 |
| E215 | `minimizetable` | 32 | 1 |
| E222 | `subfigure` | 30 | 5 |
| E254 | `rotate` | 20 | 2 |
| E261 | `mywrapfig` | 19 | 7 |
| E264 | `SCfigure` | 19 | 7 |
| E271 | `gallery` | 18 | 6 |
| E288 | `turn` | 16 | 2 |
| E296 | `mywrapfigsimp` | 15 | 6 |
| E298 | `wrapfigure` | 15 | 9 |
| E304 | `sidewaysfigure` | 14 | 4 |
| E334 | `sideways` | 11 | 3 |
| E341 | `ctab` | 10 | 1 |
| E345 | `graphics` | 10 | 5 |
| E351 | `SCtable` | 10 | 5 |
| E392 | `adjustbox` | 6 | 1 |
| E409 | `sidewaystable` | 6 | 3 |
| E439 | `sidewaysfigure*` | 5 | 1 |
| E471 | `landscape` | 4 | 4 |
| E484 | `sfig` | 4 | 1 |
| E485 | `sidewaystextbox*` | 4 | 1 |
| E509 | `ctabular` | 3 | 1 |
| E521 | `inlinetable` | 3 | 2 |
| E525 | `mfig` | 3 | 2 |
| E527 | `myfigure` | 3 | 1 |
| E538 | `sidecaption` | 3 | 1 |
| E539 | `sidewaystextbox` | 3 | 2 |
| E599 | `marginfigure` | 2 | 2 |
| E601 | `maxwidth` | 2 | 1 |
| E625 | `sidewaystable*` | 2 | 1 |
| E631 | `tablefigure` | 2 | 1 |
| E655 | `writefigure` | 2 | 1 |
| E691 | `deluxetable*` | 1 | 1 |
| E720 | `graphicbytext` | 1 | 1 |
| E766 | `picturebox` | 1 | 1 |
| E785 | `SCfigure*` | 1 | 1 |
| E795 | `splitdeluxetable*` | 1 | 1 |
| E798 | `tablehere` | 1 | 1 |
| E819 | `wrapfloat` | 1 | 1 |

### 块 2F：页面几何、章节样式、页眉页脚与目录

- 目标：实现 geometry、titlesec、fancyhdr、tocloft 等。
- 依赖：阶段 1A、1E、1F。
- 工作量：0.5–1 人日。
- 修复方案：`03-block-2f.md`

#### 宏包（133 项）

| ID | 宏包 | 选项 | 出现次数 | 文件数 |
|---|---|---|---:|---:|
| P025 | `geometry` | `margin=1in` | 59 | 59 |
| P041 | `geometry` | — | 42 | 42 |
| P050 | `fancyhdr` | — | 33 | 33 |
| P062 | `geometry` | `margin=2.5cm` | 28 | 28 |
| P078 | `fullpage` | — | 19 | 19 |
| P110 | `titlesec` | — | 13 | 13 |
| P150 | `geometry` | `ignoreall, hmargin=1in, vmargin={.75in,1in},` | 8 | 8 |
| P156 | `vmargin` | — | 8 | 8 |
| P162 | `lastpage` | — | 7 | 7 |
| P184 | `titletoc` | — | 6 | 6 |
| P188 | `appendix` | — | 5 | 5 |
| P194 | `endnotes` | — | 5 | 5 |
| P229 | `fullpage` | `headings` | 4 | 4 |
| P230 | `geometry` | `a3paper,landscape` | 4 | 2 |
| P231 | `geometry` | `a4paper, margin=1in` | 4 | 4 |
| P232 | `geometry` | `a4paper,margin=1.15in` | 4 | 4 |
| P233 | `geometry` | `margin=1.05in` | 4 | 4 |
| P237 | `isodate` | `ngerman, num` | 4 | 4 |
| P251 | `sectsty` | — | 4 | 4 |
| P258 | `titleps` | — | 4 | 4 |
| P259 | `titlesec` | `sf,bf,compact,topmarks,calcwidth,pagestyles` | 4 | 4 |
| P262 | `tocloft` | — | 4 | 4 |
| P274 | `appendix` | `toc,page` | 3 | 3 |
| P286 | `datetime2` | — | 3 | 3 |
| P291 | `fancyheadings` | — | 3 | 3 |
| P296 | `geometry` | `a4paper,margin=28mm` | 3 | 3 |
| P297 | `geometry` | `margin=1.25in` | 3 | 3 |
| P335 | `textpos` | `absolute,overlay` | 3 | 3 |
| P347 | `a4` | — | 2 | 2 |
| P360 | `appendix` | `titletoc` | 2 | 2 |
| P392 | `changepage` | — | 2 | 2 |
| P410 | `eukdate` | — | 2 | 1 |
| P425 | `geometry` | `a4paper, top=24mm,bottom=24mm,left=26mm,right=26mm` | 2 | 2 |
| P426 | `geometry` | `a4paper,centering,left=2cm,right=2cm,top=2.3cm,bottom=2.3cm` | 2 | 2 |
| P427 | `geometry` | `a4paper,inner=3cm,outer=3cm,top=4cm,bottom=4cm,pdftex` | 2 | 2 |
| P428 | `geometry` | `a4paper,left=34mm,right=34mm,top=29mm,bottom=29mm` | 2 | 2 |
| P429 | `geometry` | `a4paper,margin=1in` | 2 | 2 |
| P430 | `geometry` | `a4paper,margin=2.5cm` | 2 | 2 |
| P431 | `geometry` | `a4paper,margin=2.6cm` | 2 | 2 |
| P432 | `geometry` | `a4paper,margin=24mm` | 2 | 2 |
| P433 | `geometry` | `a4paper,margin=27mm` | 2 | 2 |
| P434 | `geometry` | `left=1.3in,right=1.3in,top=1.2in, bottom=1.3in` | 2 | 2 |
| P435 | `geometry` | `left=1in, right=1in, top=1.2in, bottom=1in, includefoot, headheight=13.6pt` | 2 | 2 |
| P436 | `geometry` | `letterpaper, margin=1in` | 2 | 2 |
| P437 | `geometry` | `letterpaper,top=0.93in,bottom=0.89in,left=1.15in,right=1.15in,headheight=13pt,headsep=17pt` | 2 | 2 |
| P438 | `geometry` | `margin = 1in` | 2 | 2 |
| P439 | `geometry` | `margin={1.25in,1.25in}` | 2 | 2 |
| P440 | `geometry` | `margin=0.8 in` | 2 | 2 |
| P441 | `geometry` | `margin=0.85in` | 2 | 2 |
| P442 | `geometry` | `margin=1.02in` | 2 | 2 |
| P443 | `geometry` | `margin=1.0in` | 2 | 2 |
| P444 | `geometry` | `margin=1.15in` | 2 | 2 |
| P445 | `geometry` | `margin=1.2 in` | 2 | 2 |
| P446 | `geometry` | `margin=1.9cm` | 2 | 2 |
| P447 | `geometry` | `margin=1in,marginparwidth=0.8in, marginparsep=0.1in` | 2 | 2 |
| P448 | `geometry` | `margin=20mm` | 2 | 2 |
| P449 | `geometry` | `margin=26mm` | 2 | 2 |
| P450 | `geometry` | `margin=27mm` | 2 | 2 |
| P451 | `geometry` | `margin=28mm,headheight=14pt` | 2 | 2 |
| P452 | `geometry` | `margin=2cm` | 2 | 2 |
| P453 | `geometry` | `margin=4cm` | 2 | 2 |
| P454 | `geometry` | `paperheight=10in, paperwidth=7in, hmargin=1in, vmargin=1.25in,` | 2 | 2 |
| P455 | `geometry` | `paperheight=11in, paperwidth=8.5in, outer=1.25in, inner=1.25in, bottom=1.4in, top=1.4in` | 2 | 2 |
| P456 | `geometry` | `textwidth=125mm, textheight=185mm` | 2 | 2 |
| P457 | `geometry` | `top=25mm,bottom=25mm,left=25mm,right=25mm` | 2 | 2 |
| P458 | `geometry` | `top=3.75cm, bottom=3cm, left=3.5cm, right=3.5cm` | 2 | 2 |
| P459 | `geometry` | `top=3cm, bottom=3cm, left=2cm, right=2cm` | 2 | 2 |
| P460 | `geometry` | `top=90pt,bottom=90pt,left=90pt,right=90pt` | 2 | 2 |
| P461 | `geometry` | `total={6.25truein,9truein},centering` | 2 | 2 |
| P591 | `tocdata` | — | 2 | 2 |
| P644 | `appendix` | `title` | 1 | 1 |
| P665 | `background` | `pages=some` | 1 | 1 |
| P761 | `datetime2` | `calc` | 1 | 1 |
| P762 | `datetime2` | `datesep=/,showzoneminutes=false` | 1 | 1 |
| P763 | `datetime2` | `datesep=/,showzoneminutes=false,useregional` | 1 | 1 |
| P764 | `datetime2` | `en-GB,showdow` | 1 | 1 |
| P765 | `datetime2` | `style=iso` | 1 | 1 |
| P778 | `emptypage` | — | 1 | 1 |
| P807 | `geometry` | `a4paper` | 1 | 1 |
| P808 | `geometry` | `a4paper, left=5mm, top=5mm` | 1 | 1 |
| P809 | `geometry` | `a4paper,left=2.25cm,right=2.25cm,top=2.5cm,bottom=2.5cm,nohead` | 1 | 1 |
| P810 | `geometry` | `a4paper,top=3cm,bottom=3cm,left=3cm,right=3cm,marginparwidth=80pt` | 1 | 1 |
| P811 | `geometry` | `hdivide={3.0cm,\breite,}, vdivide={2.2cm,,2.2cm}` | 1 | 1 |
| P812 | `geometry` | `headheight=15pt,top=1in, bottom=0.75in, outer=0.65in, inner=0.85in` | 1 | 1 |
| P813 | `geometry` | `headheight=15pt,top=1in, bottom=0.75in, outer=0.75in, inner=0.75in` | 1 | 1 |
| P814 | `geometry` | `hmargin=0.5in,vmargin=10pt` | 1 | 1 |
| P815 | `geometry` | `hmargin=1.25cm, vmargin=1.0cm` | 1 | 1 |
| P816 | `geometry` | `ignorehead, top=1in,` | 1 | 1 |
| P817 | `geometry` | `inner=0.75in,outer=0.75in,top=1.0in, bottom=1.0in, footnotesep=.4in` | 1 | 1 |
| P818 | `geometry` | `landscape` | 1 | 1 |
| P819 | `geometry` | `left=1.5in, right=1.5in` | 1 | 1 |
| P820 | `geometry` | `left=25mm, right=20mm, top=28mm, bottom=25mm, headheight=15pt, headsep=8mm, footskip=12mm` | 1 | 1 |
| P821 | `geometry` | `left=2cm,right=2.5cm,top=2.5cm,bottom=2cm` | 1 | 1 |
| P822 | `geometry` | `letterpaper,top=2cm,bottom=2cm,left=3cm,right=3cm,marginparwidth=1.75cm` | 1 | 1 |
| P823 | `geometry` | `margin=0.1cm, paperwidth=497pt, paperheight=40mm` | 1 | 1 |
| P824 | `geometry` | `margin=0.25in` | 1 | 1 |
| P825 | `geometry` | `margin=0.5in` | 1 | 1 |
| P826 | `geometry` | `margin=0in` | 1 | 1 |
| P827 | `geometry` | `margin=1.0cm` | 1 | 1 |
| P828 | `geometry` | `margin=10mm` | 1 | 1 |
| P829 | `geometry` | `margin=1cm` | 1 | 1 |
| P830 | `geometry` | `margin=1cm,noheadfoot` | 1 | 1 |
| P831 | `geometry` | `margin=1in,left=1.25in,right=1.25in` | 1 | 1 |
| P832 | `geometry` | `margin=2.0cm` | 1 | 1 |
| P833 | `geometry` | `margin=30truemm` | 1 | 1 |
| P834 | `geometry` | `noheadfoot,margin=0pt` | 1 | 1 |
| P835 | `geometry` | `paperheight=11in, paperwidth=8.5in, outer=1in, inner=1in, bottom=1in, top=1in` | 1 | 1 |
| P836 | `geometry` | `papersize={16.446in,9.500in},margin=0in` | 1 | 1 |
| P837 | `geometry` | `papersize={160mm,80mm},noheadfoot,margin=10mm` | 1 | 1 |
| P838 | `geometry` | `paperwidth=16.252in, paperheight=9.50in, margin=0in, centering` | 1 | 1 |
| P839 | `geometry` | `paperwidth=4.75in,paperheight=7.25in, textwidth=4.5in,textheight=6.5in, headsep=0.1in, footskip=0.15in, marginratio=1:1` | 1 | 1 |
| P840 | `geometry` | `pdftex` | 1 | 1 |
| P841 | `geometry` | `pdftex, marginparwidth=50pt` | 1 | 1 |
| P842 | `geometry` | `rmargin=2.4cm` | 1 | 1 |
| P843 | `geometry` | `showframe, top=2.5cm, left=3.5cm, bottom=2.5cm, right=2.5cm, includehead` | 1 | 1 |
| P844 | `geometry` | `textwidth=7.5in,textheight=9.5in` | 1 | 1 |
| P845 | `geometry` | `top=2.5cm` | 1 | 1 |
| P846 | `geometry` | `top=2.5cm, bottom=1cm, outer=3.0cm, inner=1.5cm, heightrounded, marginparwidth=1cm, marginparsep=0.5cm` | 1 | 1 |
| P847 | `geometry` | `top=2cm, bottom=2cm, left=3cm, right=2cm` | 1 | 1 |
| P848 | `geometry` | `top=2cm, bottom=3cm, left=4cm, right=4cm` | 1 | 1 |
| P849 | `geometry` | `top=2cm, bottom=3cm,right=1cm, left=1cm, headsep=26pt` | 1 | 1 |
| P850 | `geometry` | `top=3cm, bottom=3cm, left=4cm, right=2cm` | 1 | 1 |
| P851 | `geometry` | `top=3in, bottom=3in, left=3in, right=3in` | 1 | 1 |
| P852 | `geometry` | `verbose` | 1 | 1 |
| P853 | `geometry` | `width=6.5in,height=8.8in` | 1 | 1 |
| P959 | `pagecolor` | — | 1 | 1 |
| P1042 | `time` | — | 1 | 1 |
| P1043 | `titlepages` | — | 1 | 1 |
| P1044 | `titlesec` | `explicit,sc,nobottomtitles` | 1 | 1 |
| P1045 | `titlesec` | `it` | 1 | 1 |
| P1046 | `titlesec` | `medium` | 1 | 1 |
| P1047 | `titlesec` | `raggedright` | 1 | 1 |
| P1048 | `titling` | — | 1 | 1 |

#### 环境（14 项）

| ID | 环境 | `\begin` 次数 | 文件数 |
|---|---|---:|---:|
| E015 | `para` | 2900 | 75 |
| E103 | `subsect` | 141 | 39 |
| E136 | `subsec` | 80 | 2 |
| E142 | `parag` | 76 | 2 |
| E361 | `subsections` | 9 | 1 |
| E408 | `showtitle` | 6 | 1 |
| E483 | `sections` | 4 | 1 |
| E543 | `textblock` | 3 | 1 |
| E677 | `chapters` | 1 | 1 |
| E722 | `heading` | 1 | 1 |
| E727 | `KeepFromToc` | 1 | 1 |
| E751 | `mysection` | 1 | 1 |
| E761 | `overlay` | 1 | 1 |
| E770 | `prepareformargin` | 1 | 1 |

## 阶段 3：参考文献与专项正文功能

### 块 3A：参考文献、索引与术语表

- 目标：实现 biblatex/natbib、索引、术语及其环境。
- 依赖：阶段 1E、2F。
- 工作量：0.5–1 人日。
- 修复方案：`03-block-3a.md`

#### 宏包（111 项）

| ID | 宏包 | 选项 | 出现次数 | 文件数 |
|---|---|---|---:|---:|
| P085 | `makeidx` | — | 18 | 17 |
| P100 | `biblatex` | — | 15 | 5 |
| P122 | `cite` | — | 11 | 11 |
| P172 | `biblatex` | `style=alphabetic` | 6 | 6 |
| P173 | `biblatex` | `style=authoryear,backend=biber` | 6 | 6 |
| P181 | `natbib` | — | 6 | 5 |
| P191 | `biblatex-chicago` | — | 5 | 1 |
| P217 | `biblatex` | `style=authortitle,backend=biber` | 4 | 4 |
| P276 | `biblatex` | `style=apa` | 3 | 2 |
| P316 | `natbib` | `numbers,sort&compress` | 3 | 3 |
| P348 | `acronym` | — | 2 | 2 |
| P357 | `amsrefs` | `alphabetic` | 2 | 2 |
| P358 | `amsrefs` | `alphabetic,abbrev,lite` | 2 | 2 |
| P359 | `amsrefs` | `nobysame` | 2 | 2 |
| P368 | `biblatex` | `...` | 2 | 1 |
| P369 | `biblatex` | `backend=biber` | 2 | 2 |
| P370 | `biblatex` | `backend=biber, style=alphabetic, doi=true, isbn=false, url=true, maxbibnames=99, maxalphanames=6, minalphanames=3` | 2 | 2 |
| P371 | `biblatex` | `backend=biber, style=alphabetic, maxalphanames=5, maxnames=5` | 2 | 2 |
| P372 | `biblatex` | `backend=biber, style=alphabetic, sorting=nyt` | 2 | 2 |
| P373 | `biblatex` | `backend=biber, style=alphabetic, sorting=nyt, giveninits=true, maxbibnames=99, isbn=false, doi=true, url=true, eprint=true` | 2 | 2 |
| P374 | `biblatex` | `backend=bibtex` | 2 | 2 |
| P375 | `biblatex` | `bibencoding=auto` | 2 | 1 |
| P376 | `biblatex` | `bibencoding=latin1` | 2 | 1 |
| P377 | `biblatex` | `maxbibnames=99,sorting=nyt,giveninits=true,maxnames=10,backend=bibtex,block=space` | 2 | 2 |
| P378 | `biblatex` | `maxnames=99, backend=biber, style=numeric, sorting=nyt, giveninits=true` | 2 | 2 |
| P379 | `biblatex` | `style=alphabetic, backend=biber, natbib=true, url=false, doi=false, isbn=false, eprint=false, maxbibnames=99` | 2 | 2 |
| P380 | `biblatex` | `style=alphabetic,backend=biber` | 2 | 2 |
| P381 | `biblatex` | `style=alphabetic,backref,url=false,maxnames=10,giveninits,isbn=false` | 2 | 2 |
| P382 | `biblatex` | `style=numeric,defernumbers,backend=biber` | 2 | 2 |
| P383 | `biblatex` | `style=reading,backend=biber` | 2 | 2 |
| P397 | `cite` | `noadjust` | 2 | 2 |
| P462 | `glossaries` | — | 2 | 2 |
| P463 | `glossaries` | `sort=use` | 2 | 2 |
| P464 | `glossaries-extra` | `postpunc=;` | 2 | 2 |
| P518 | `imakeidx` | — | 2 | 2 |
| P520 | `index` | — | 2 | 2 |
| P523 | `jurabib` | `commabeforerest,titleformat=commasep` | 2 | 2 |
| P544 | `natbib` | `numbers` | 2 | 2 |
| P545 | `natbib` | `numbers,sort` | 2 | 2 |
| P630 | `acro` | `accsupp` | 1 | 1 |
| P636 | `amsrefs` | — | 1 | 1 |
| P637 | `amsrefs` | `abbrev,alphabetic` | 1 | 1 |
| P638 | `amsrefs` | `alphabetic,backrefs,lite` | 1 | 1 |
| P670 | `biblatex` | `backend=biber, style=alphabetic, sorting=ynt` | 1 | 1 |
| P671 | `biblatex` | `backend=biber, style=authoryear-icomp, sortlocale=de_DE, natbib=true, url=false, doi=true, eprint=false` | 1 | 1 |
| P672 | `biblatex` | `backend=biber,autolang=hyphen,sorting=none,style=numeric,maxbibnames=99,doi=false,isbn=false,maxcitenames=2` | 1 | 1 |
| P673 | `biblatex` | `backref=true` | 1 | 1 |
| P674 | `biblatex` | `bibencoding=ascii` | 1 | 1 |
| P675 | `biblatex` | `bibencoding=utf8` | 1 | 1 |
| P676 | `biblatex` | `defernumbers=true` | 1 | 1 |
| P677 | `biblatex` | `indexing,style=authortitle,autolang=hyphen,backend=biber` | 1 | 1 |
| P678 | `biblatex` | `indexing,style=authortitle,backend=biber` | 1 | 1 |
| P679 | `biblatex` | `indexing=cite,style=authortitle,autolang=hyphen,backend=biber` | 1 | 1 |
| P680 | `biblatex` | `safeinputenc` | 1 | 1 |
| P681 | `biblatex` | `sorting=nty` | 1 | 1 |
| P682 | `biblatex` | `sorting=nyt` | 1 | 1 |
| P683 | `biblatex` | `sorting=nyt,style=authoryear` | 1 | 1 |
| P684 | `biblatex` | `sortlocale=auto` | 1 | 1 |
| P685 | `biblatex` | `sortlocale=de` | 1 | 1 |
| P686 | `biblatex` | `style=alphabetic-verb,backend=biber` | 1 | 1 |
| P687 | `biblatex` | `style=alphabetic,defernumbers,backend=biber` | 1 | 1 |
| P688 | `biblatex` | `style=authortitle-comp,backend=biber` | 1 | 1 |
| P689 | `biblatex` | `style=authortitle-ibid,backend=biber` | 1 | 1 |
| P690 | `biblatex` | `style=authortitle-icomp,backend=biber` | 1 | 1 |
| P691 | `biblatex` | `style=authortitle-tcomp,backend=biber` | 1 | 1 |
| P692 | `biblatex` | `style=authortitle-terse,backend=biber` | 1 | 1 |
| P693 | `biblatex` | `style=authortitle-ticomp,backend=biber` | 1 | 1 |
| P694 | `biblatex` | `style=authoryear-comp,backend=biber` | 1 | 1 |
| P695 | `biblatex` | `style=authoryear-ibid,backend=biber` | 1 | 1 |
| P696 | `biblatex` | `style=authoryear-icomp,backend=biber` | 1 | 1 |
| P697 | `biblatex` | `style=authoryear, alldates=short, alldatesusetime=true, alltimes=12h, datezeros=false, dateera=secular, dateeraauto=600, dateuncertain=true, datecirca=true, sorting=none, backend=biber` | 1 | 1 |
| P698 | `biblatex` | `style=authoryear,datamodel=93-nameparts,backend=biber, autolang=hyphen` | 1 | 1 |
| P699 | `biblatex` | `style=authoryear,datamodel=95-customlists,backend=biber` | 1 | 1 |
| P700 | `biblatex` | `style=authoryear,labelnumber,defernumbers,backend=biber` | 1 | 1 |
| P701 | `biblatex` | `style=authoryear,sortcites,sorting=ynt,backend=biber` | 1 | 1 |
| P702 | `biblatex` | `style=debug,backend=biber` | 1 | 1 |
| P703 | `biblatex` | `style=draft,backend=biber` | 1 | 1 |
| P704 | `biblatex` | `style=numeric-comp,sorting=nyt, maxnames=8,minnames=8,abbreviate=false,backend=biber, bibencoding=latin1,texencoding=ascii` | 1 | 1 |
| P705 | `biblatex` | `style=numeric-comp,subentry,backend=biber` | 1 | 1 |
| P706 | `biblatex` | `style=numeric-verb,subentry,backend=biber` | 1 | 1 |
| P707 | `biblatex` | `style=numeric, sorting=none, defernumbers=true, backend=biber` | 1 | 1 |
| P708 | `biblatex` | `style=numeric,backend=biber` | 1 | 1 |
| P709 | `biblatex` | `style=numeric,subentry,backend=biber` | 1 | 1 |
| P710 | `biblatex` | `style=reading,abstract=false,backend=biber` | 1 | 1 |
| P711 | `biblatex` | `style=verbose-ibid,backend=biber` | 1 | 1 |
| P712 | `biblatex` | `style=verbose-inote,backend=biber` | 1 | 1 |
| P713 | `biblatex` | `style=verbose-note,backend=biber` | 1 | 1 |
| P714 | `biblatex` | `style=verbose-trad1,backend=biber` | 1 | 1 |
| P715 | `biblatex` | `style=verbose-trad2,backend=biber` | 1 | 1 |
| P716 | `biblatex` | `style=verbose-trad3,backend=biber` | 1 | 1 |
| P717 | `biblatex` | `style=verbose,backend=biber` | 1 | 1 |
| P718 | `biblatex-chicago` | `authordate-trad,backend=biber` | 1 | 1 |
| P719 | `biblatex-chicago` | `authordate-trad,backend=biber,autolang=none,booklongxref=false, postnotepunct,compresspages,strict` | 1 | 1 |
| P720 | `biblatex-chicago` | `authordate-trad,backend=biber,autolang=none,booklongxref=false, postnotepunct,compresspages,strict,annotation` | 1 | 1 |
| P721 | `biblatex-chicago` | `authordate,backend=biber` | 1 | 1 |
| P722 | `biblatex-chicago` | `authordate,backend=biber,autolang=none,booklongxref=false, postnotepunct,compresspages,strict,annotation,cmsbreakurl, formatbib=minwo` | 1 | 1 |
| P723 | `biblatex-chicago` | `authordate,backend=biber,autolang=none,booklongxref=false, postnotepunct,compresspages,strict,cmsbreakurl,cmsnameparts` | 1 | 1 |
| P724 | `biblatex-chicago` | `authordate16,backend=biber` | 1 | 1 |
| P725 | `biblatex-chicago` | `notes,backend=biber` | 1 | 1 |
| P726 | `biblatex-chicago` | `notes,short,backend=biber` | 1 | 1 |
| P727 | `biblatex-chicago` | `notes,strict,backend=biber,autolang=other, booklongxref=false,compresspages,related=true` | 1 | 1 |
| P728 | `biblatex-chicago` | `notes,strict,backend=biber,autolang=other,cmsbreakurl, booklongxref=false,annotation,compresspages,formatbib=min` | 1 | 1 |
| P729 | `biblatex-chicago` | `notes,strict,backend=biber,autolang=other,cmsbreakurl, booklongxref=false,compresspages, noteref=section,noterefintro=introduction` | 1 | 1 |
| P730 | `biblatex-chicago` | `notes,strict,backend=biber,autolang=other,cmsbreakurl, booklongxref=false,compresspages,cmsnameparts` | 1 | 1 |
| P782 | `europasscv-bibliography` | — | 1 | 1 |
| P855 | `glossaries` | `nonumberlist` | 1 | 1 |
| P856 | `glossaries` | `xindy,toc,section=section` | 1 | 1 |
| P864 | `hicite` | `journalfonts,italcase` | 1 | 1 |
| P947 | `natbib` | `...` | 1 | 1 |
| P948 | `natbib` | `authoryear` | 1 | 1 |
| P949 | `natbib` | `round` | 1 | 1 |

#### 环境（12 项）

| ID | 环境 | `\begin` 次数 | 文件数 |
|---|---|---:|---:|
| E107 | `thebibliography` | 130 | 128 |
| E170 | `refsection` | 52 | 5 |
| E196 | `bibexample` | 39 | 2 |
| E236 | `bibsample` | 24 | 4 |
| E396 | `bibdiv` | 6 | 6 |
| E397 | `biblist` | 6 | 6 |
| E399 | `citations` | 6 | 2 |
| E437 | `refsegment` | 5 | 2 |
| E554 | `acronym` | 2 | 2 |
| E636 | `theglossary` | 2 | 1 |
| E637 | `theindex` | 2 | 1 |
| E670 | `bibitemlist` | 1 | 1 |

### 块 3B：幻灯片、出版商与其他专用文档类

- 目标：覆盖 beamer、IEEEtran、elsarticle、revtex、简历和信函等。
- 依赖：阶段 1A、2A、2F。
- 工作量：0.5–1 人日。
- 修复方案：`03-block-3b.md`

#### 文档类（48 项）

| ID | 文档类 | 选项 | 出现次数 | 文件数 |
|---|---|---|---:|---:|
| D010 | `beamer` | `9pt,t` | 41 | 41 |
| D012 | `beamer` | `10pt,aspectratio=169` | 32 | 32 |
| D014 | `beamer` | — | 26 | 21 |
| D019 | `beamer` | `9pt,t,handout` | 20 | 20 |
| D032 | `beamer` | `hyperref={pdfpagelabels=false},usepdftitle=false` | 8 | 8 |
| D033 | `beamer` | `usepdftitle=false,hyperref={pdfpagelabels=false}` | 8 | 8 |
| D040 | `beamer` | `9pt,t,serif,professionalfont,xcolor={table,dvipsnames},noamsthm` | 6 | 6 |
| D057 | `IEEEtran` | `technote,a4paper,leqno` | 4 | 4 |
| D098 | `beamer` | `10pt` | 2 | 2 |
| D101 | `elsarticle` | `preprint,12pt` | 2 | 2 |
| D102 | `europasscv` | `english,a4paper` | 2 | 2 |
| D106 | `firmenci` | — | 2 | 2 |
| D107 | `FPSAC2027` | `submission` | 2 | 2 |
| D108 | `IEEEtran` | `9pt,technote,a4paper` | 2 | 2 |
| D109 | `iso9000p` | `a4paper,twoside` | 2 | 2 |
| D112 | `protokol` | `a4paper,twoside` | 2 | 1 |
| D129 | `sn-jnl` | `pdflatex,sn-mathphys-num,iicol` | 2 | 2 |
| D130 | `titlescreen` | — | 2 | 2 |
| D134 | `aastex701` | `linenumbers,trackchanges` | 1 | 1 |
| D150 | `apa6e` | — | 1 | 1 |
| D183 | `beamer` | `10pt,t` | 1 | 1 |
| D184 | `beamer` | `9pt,t,serif,professionalfont,xcolor={table,dvipsnames}` | 1 | 1 |
| D185 | `beamer` | `aspectratio=169,hyperref={pdfpagelabels=false}` | 1 | 1 |
| D186 | `beamer` | `demo` | 1 | 1 |
| D187 | `beamer` | `t` | 1 | 1 |
| D197 | `checkin` | — | 1 | 1 |
| D200 | `computing` | — | 1 | 1 |
| D201 | `elsarticle` | `<options>` | 1 | 1 |
| D202 | `elsarticle` | `preprint,12pt,authoryear` | 1 | 1 |
| D203 | `europasscv` | `a4paper,nodocument,nologo,notitle,black,12pt` | 1 | 1 |
| D212 | `gedichte` | — | 1 | 1 |
| D213 | `ibl` | — | 1 | 1 |
| D214 | `ieice` | `paper` | 1 | 1 |
| D217 | `letter` | — | 1 | 1 |
| D218 | `llncs` | — | 1 | 1 |
| D234 | `minutes` | `a4paper,twoside` | 1 | 1 |
| D235 | `moderncv` | `11pt,a4paper,sans` | 1 | 1 |
| D238 | `poetry` | — | 1 | 1 |
| D239 | `powerdot` | `size=10pt,letterpaper,landscape,english,nopsheader,style=fyma,display=slidesnotes` | 1 | 1 |
| D240 | `protocol` | `a4paper,twoside` | 1 | 1 |
| D246 | `revtex4-1` | — | 1 | 1 |
| D247 | `revtex4-1` | `aps,prb,reprint` | 1 | 1 |
| D277 | `seminar` | `fancybox,article` | 1 | 1 |
| D278 | `seminar` | `landscape,rules` | 1 | 1 |
| D279 | `seminar` | `slidesonly, semcolor, semrot, semlayer` | 1 | 1 |
| D280 | `sn-jnl` | `pdflatex,sn-mathphys-num` | 1 | 1 |
| D281 | `SNmult` | `graybox` | 1 | 1 |
| D283 | `stacks-project` | — | 1 | 1 |

#### 宏包（11 项）

| ID | 宏包 | 选项 | 出现次数 | 文件数 |
|---|---|---|---:|---:|
| P051 | `deslides` | — | 32 | 32 |
| P073 | `present` | — | 22 | 22 |
| P178 | `fr-fancy` | — | 6 | 6 |
| P224 | `contract` | — | 4 | 4 |
| P275 | `authblk` | — | 3 | 3 |
| P362 | `authblk` | `affil-it` | 2 | 2 |
| P423 | `fr-longtable` | — | 2 | 2 |
| P899 | `ibltext` | — | 1 | 1 |
| P958 | `orcidlink` | — | 1 | 1 |
| P977 | `presentation` | — | 1 | 1 |
| P1029 | `syllabus` | — | 1 | 1 |

#### 环境（30 项）

| ID | 环境 | `\begin` 次数 | 文件数 |
|---|---|---:|---:|
| E025 | `frame` | 1729 | 156 |
| E119 | `block` | 101 | 29 |
| E143 | `credit` | 74 | 5 |
| E148 | `editorial` | 66 | 65 |
| E237 | `column` | 24 | 7 |
| E285 | `letter` | 16 | 8 |
| E299 | `alertblock` | 14 | 9 |
| E313 | `slide` | 13 | 4 |
| E319 | `columns` | 12 | 7 |
| E320 | `ecvitemize` | 12 | 3 |
| E344 | `framed` | 10 | 3 |
| E354 | `blockarray` | 9 | 2 |
| E367 | `contract` | 8 | 4 |
| E395 | `beamercolorbox` | 6 | 3 |
| E402 | `europasscv` | 6 | 3 |
| E412 | `steckbrief` | 6 | 1 |
| E424 | `exampleblock` | 5 | 2 |
| E440 | `slide*` | 5 | 2 |
| E467 | `graphicalabstract` | 4 | 4 |
| E468 | `highlights` | 4 | 4 |
| E501 | `acknowledgments` | 3 | 3 |
| E553 | `ack` | 2 | 2 |
| E574 | `coverpages` | 2 | 1 |
| E595 | `lecture` | 2 | 2 |
| E603 | `mybeamer` | 2 | 1 |
| E610 | `nameparts` | 2 | 1 |
| E671 | `biosketch` | 1 | 1 |
| E685 | `contribution` | 1 | 1 |
| E687 | `cvcolumns` | 1 | 1 |
| E724 | `infoaddress` | 1 | 1 |

### 块 3C：练习、考试、题目与解答

- 目标：覆盖 exam/examjh/xsim/exsheets 及题目、提示、解答环境。
- 依赖：阶段 2A、2C。
- 工作量：0.5–1 人日。
- 修复方案：`03-block-3c.md`

#### 文档类（19 项）

| ID | 文档类 | 选项 | 出现次数 | 文件数 |
|---|---|---|---:|---:|
| D007 | `examjh` | `answers, nolegalese, 11pt` | 50 | 50 |
| D028 | `examjh` | `noanswers, nolegalese, 11pt` | 11 | 11 |
| D030 | `examjh` | `11pt,answers` | 9 | 9 |
| D036 | `examjh` | `answers, nolegalese` | 7 | 7 |
| D044 | `exam` | `addpoints` | 6 | 1 |
| D045 | `examjh` | `11pt` | 6 | 6 |
| D056 | `exam` | `answers` | 4 | 2 |
| D103 | `exam` | `12pt` | 2 | 1 |
| D104 | `examjh` | `11pt,noanswers` | 2 | 2 |
| D105 | `examjh` | `answers` | 2 | 2 |
| D132 | `../../jh/examjh` | `11pt,spaceforname` | 1 | 1 |
| D149 | `answers` | `fleqn,twoside` | 1 | 1 |
| D204 | `exam` | — | 1 | 1 |
| D205 | `exam` | `12pt,addpoints` | 1 | 1 |
| D206 | `exam` | `12pt,addpoints,answers` | 1 | 1 |
| D207 | `exam` | `addpoints,12pt` | 1 | 1 |
| D208 | `exam` | `answers,12pt` | 1 | 1 |
| D209 | `exam` | `cancelspace` | 1 | 1 |
| D216 | `lab` | `rerun=always` | 1 | 1 |

#### 宏包（18 项）

| ID | 宏包 | 选项 | 出现次数 | 文件数 |
|---|---|---|---:|---:|
| P049 | `xsim` | — | 34 | 33 |
| P138 | `probsoln` | — | 9 | 9 |
| P208 | `xsim` | `use-files` | 5 | 5 |
| P249 | `qhas` | — | 4 | 4 |
| P270 | `xsim` | `clear-aux` | 4 | 4 |
| P289 | `exsheets` | — | 3 | 2 |
| P413 | `exsheets-listings` | — | 2 | 1 |
| P609 | `xsimverb` | — | 2 | 2 |
| P642 | `answerjh` | — | 1 | 1 |
| P643 | `answers` | — | 1 | 1 |
| P731 | `bookans` | `single,write` | 1 | 1 |
| P732 | `bookjh` | — | 1 | 1 |
| P784 | `exsheets` | `<options>` | 1 | 1 |
| P785 | `exsheets` | `use-ref` | 1 | 1 |
| P979 | `probsoln` | `usedefaultargs` | 1 | 1 |
| P1038 | `texosquery` | — | 1 | 1 |
| P1064 | `usualjh` | — | 1 | 1 |
| P1072 | `xsim` | `no-files` | 1 | 1 |

#### 环境（48 项）

| ID | 环境 | `\begin` 次数 | 文件数 |
|---|---|---:|---:|
| E007 | `answer` | 5167 | 187 |
| E010 | `solution` | 3811 | 358 |
| E016 | `exercise` | 2530 | 71 |
| E018 | `question` | 2278 | 153 |
| E020 | `hint` | 2159 | 134 |
| E029 | `exparts` | 1178 | 46 |
| E033 | `ex` | 998 | 223 |
| E053 | `Mquestion` | 572 | 67 |
| E059 | `sol` | 480 | 108 |
| E061 | `prob` | 430 | 224 |
| E062 | `questions` | 427 | 145 |
| E068 | `exparts*` | 381 | 34 |
| E070 | `problem` | 336 | 17 |
| E083 | `parts` | 226 | 77 |
| E085 | `tasks` | 209 | 13 |
| E108 | `exes` | 128 | 4 |
| E115 | `exercises` | 119 | 53 |
| E248 | `defproblem` | 21 | 6 |
| E250 | `onlyproblem` | 20 | 6 |
| E251 | `onlysolution` | 20 | 6 |
| E266 | `step` | 19 | 2 |
| E279 | `ans` | 16 | 3 |
| E309 | `exercisegroup` | 13 | 7 |
| E332 | `procedure` | 11 | 11 |
| E355 | `choices` | 9 | 4 |
| E373 | `probtag` | 8 | 7 |
| E404 | `oneparchoices` | 6 | 1 |
| E406 | `Question` | 6 | 2 |
| E433 | `oneparcheckboxes` | 5 | 1 |
| E441 | `subparts` | 5 | 1 |
| E465 | `exs` | 4 | 4 |
| E491 | `texercise` | 4 | 1 |
| E507 | `choice` | 3 | 1 |
| E526 | `multiplechoice` | 3 | 1 |
| E544 | `TheSolution` | 3 | 1 |
| E624 | `shortsolution` | 2 | 1 |
| E630 | `subsubparts` | 2 | 1 |
| E678 | `checkboxes` | 1 | 1 |
| E708 | `examtitle` | 1 | 1 |
| E709 | `exer` | 1 | 1 |
| E710 | `exlist` | 1 | 1 |
| E772 | `problemquote` | 1 | 1 |
| E780 | `question*` | 1 | 1 |
| E790 | `solution*` | 1 | 1 |
| E791 | `solutionbox` | 1 | 1 |
| E792 | `solutions` | 1 | 1 |
| E816 | `verbexami` | 1 | 1 |
| E817 | `verbexamii` | 1 | 1 |

### 块 3D：盒子、边框与着色内容块

- 目标：实现 framed/mdframed/tcolorbox 及语料专用盒子环境。
- 依赖：阶段 1C、2E。
- 工作量：0.5–1 人日。
- 修复方案：`03-block-3d.md`

#### 宏包（18 项）

| ID | 宏包 | 选项 | 出现次数 | 文件数 |
|---|---|---|---:|---:|
| P052 | `framed` | — | 32 | 30 |
| P093 | `tcolorbox` | — | 17 | 17 |
| P154 | `tcolorbox` | `most` | 8 | 4 |
| P243 | `mdframed` | `framemethod=\Loadedframemethod` | 4 | 4 |
| P255 | `stackengine` | — | 4 | 4 |
| P256 | `tcolorbox` | `poster` | 4 | 2 |
| P290 | `fancybox` | — | 3 | 3 |
| P313 | `mdframed` | — | 3 | 3 |
| P535 | `mdframed` | `roundcorner=5pt, skipabove=10pt, skipbelow=10pt` | 2 | 2 |
| P645 | `ascmac` | — | 1 | 1 |
| P926 | `mdframed` | `framemethod=tikz` | 1 | 1 |
| P927 | `mdframed` | `framemethod=tikz,xcolor=true` | 1 | 1 |
| P1032 | `tcolorbox` | `listings` | 1 | 1 |
| P1033 | `tcolorbox` | `many` | 1 | 1 |
| P1034 | `tcolorbox` | `skins,raster,magazine` | 1 | 1 |
| P1035 | `tcolorbox.doc.s_main` | — | 1 | 1 |
| P1036 | `tcolorbox.doc.s_snippet` | — | 1 | 1 |
| P1067 | `xcoffins` | — | 1 | 1 |

#### 环境（53 项）

| ID | 环境 | `\begin` 次数 | 文件数 |
|---|---|---:|---:|
| E046 | `tcolorbox` | 680 | 29 |
| E132 | `mybox` | 88 | 8 |
| E159 | `tcbitemize` | 58 | 9 |
| E160 | `tcblisting` | 57 | 12 |
| E203 | `tcbposter` | 38 | 3 |
| E229 | `tcbraster` | 28 | 12 |
| E231 | `mdframed` | 27 | 6 |
| E240 | `posterboxenv` | 24 | 3 |
| E245 | `shaded` | 22 | 2 |
| E273 | `remarkbox` | 18 | 6 |
| E312 | `shadefigure` | 13 | 1 |
| E315 | `testbox` | 13 | 1 |
| E316 | `textbox*` | 13 | 4 |
| E325 | `textbox` | 12 | 3 |
| E346 | `itembox` | 10 | 1 |
| E353 | `tcbclipinterior` | 10 | 5 |
| E362 | `tcbclipframe` | 9 | 5 |
| E375 | `shadetable` | 8 | 1 |
| E376 | `tcboutputlisting` | 8 | 4 |
| E398 | `boxarraystore` | 6 | 2 |
| E442 | `tcbexternal` | 5 | 1 |
| E443 | `tcbinvclipframe` | 5 | 2 |
| E453 | `boxTcbKey` | 4 | 1 |
| E476 | `pabox` | 4 | 4 |
| E490 | `tcboxedraster` | 4 | 2 |
| E518 | `extcolorbox` | 3 | 3 |
| E519 | `fitting` | 3 | 1 |
| E541 | `tcbcliptitle` | 3 | 3 |
| E562 | `boxedverbatim` | 2 | 1 |
| E563 | `BoxI` | 2 | 1 |
| E564 | `BoxII` | 2 | 1 |
| E565 | `boxtheorem L` | 2 | 1 |
| E566 | `boxtheorem M` | 2 | 1 |
| E567 | `boxtheorem S` | 2 | 1 |
| E586 | `freebox` | 2 | 1 |
| E596 | `leftbar` | 2 | 2 |
| E622 | `shadecode` | 2 | 1 |
| E623 | `shaded*` | 2 | 1 |
| E714 | `fboxverbatim` | 1 | 1 |
| E716 | `flipbox` | 1 | 1 |
| E742 | `myblock` | 1 | 1 |
| E743 | `mybluebox` | 1 | 1 |
| E744 | `mycbox` | 1 | 1 |
| E746 | `mygreenbox` | 1 | 1 |
| E752 | `myshadowbox` | 1 | 1 |
| E763 | `pabox2` | 1 | 1 |
| E765 | `phbox` | 1 | 1 |
| E778 | `qframe` | 1 | 1 |
| E779 | `QuellcodeRahmen` | 1 | 1 |
| E781 | `rainbow` | 1 | 1 |
| E788 | `shadequote` | 1 | 1 |
| E802 | `tcboxeditemize` | 1 | 1 |
| E803 | `tcbposter@coverage` | 1 | 1 |

### 块 3E：算法、代码与字面量环境

- 目标：实现 algorithm 系列、listings/minted/verbatim 及文档示例之外的代码环境。
- 依赖：阶段 1C、2C、2D。
- 工作量：0.5–1 人日。
- 修复方案：`03-block-3e.md`

#### 宏包（17 项）

| ID | 宏包 | 选项 | 出现次数 | 文件数 |
|---|---|---|---:|---:|
| P031 | `verbatim` | — | 48 | 46 |
| P037 | `algorithm` | — | 44 | 44 |
| P044 | `listings` | — | 39 | 39 |
| P048 | `algpseudocode` | — | 34 | 34 |
| P079 | `minted` | — | 19 | 19 |
| P115 | `fancyvrb` | — | 12 | 12 |
| P120 | `algpseudocode` | `noend` | 11 | 11 |
| P349 | `algorithm2e` | `linesnumbered,ruled` | 2 | 2 |
| P350 | `algorithm2e` | `ruled,lined,linesnumbered` | 2 | 2 |
| P351 | `algorithm2e` | `ruled,linesnumbered` | 2 | 2 |
| P352 | `algorithm2e` | `ruled,noend,linesnumbered,algosection` | 2 | 2 |
| P353 | `algorithm2e` | `ruled,vlined` | 2 | 2 |
| P415 | `fancyvrb-ex` | — | 2 | 2 |
| P633 | `algorithmicx` | — | 1 | 1 |
| P939 | `minted2` | — | 1 | 1 |
| P980 | `programsp` | — | 1 | 1 |
| P1063 | `upquote` | — | 1 | 1 |

#### 环境（31 项）

| ID | 环境 | `\begin` 次数 | 文件数 |
|---|---|---:|---:|
| E022 | `verbatim` | 1926 | 131 |
| E036 | `lcode` | 850 | 1 |
| E044 | `lstlisting` | 706 | 47 |
| E045 | `lstcode` | 687 | 46 |
| E075 | `Verbatim` | 275 | 18 |
| E134 | `sourcecode` | 87 | 2 |
| E163 | `LVerbatim` | 55 | 1 |
| E167 | `algorithm` | 52 | 46 |
| E177 | `algorithmic` | 44 | 38 |
| E256 | `strings` | 20 | 2 |
| E265 | `source` | 19 | 1 |
| E348 | `lstoutput` | 10 | 4 |
| E364 | `VerbatimOut` | 9 | 4 |
| E365 | `alltt` | 8 | 2 |
| E381 | `fulldocumentlisting` | 7 | 2 |
| E423 | `computercode` | 5 | 1 |
| E454 | `BVerbatim` | 4 | 1 |
| E528 | `MyVerbatim` | 3 | 2 |
| E530 | `noverb` | 3 | 2 |
| E536 | `SaveVerbatim` | 3 | 1 |
| E650 | `Verbatim*` | 2 | 1 |
| E658 | `Xverbatim` | 2 | 1 |
| E682 | `code` | 1 | 1 |
| E711 | `exmyownlisting` | 1 | 1 |
| E725 | `insDLJS` | 1 | 1 |
| E733 | `lstquestion` | 1 | 1 |
| E748 | `myjava` | 1 | 1 |
| E754 | `myverbatim` | 1 | 1 |
| E773 | `programlisting` | 1 | 1 |
| E793 | `SourceCodeFrame` | 1 | 1 |
| E815 | `verbatim*` | 1 | 1 |

### 块 3F：扩展数学、符号与科学排版

- 目标：覆盖额外数学字体、符号、physics/siunitx/mhchem 等。
- 依赖：阶段 1B、1C。
- 工作量：0.5–1 人日。
- 修复方案：`03-block-3f.md`

#### 宏包（70 项）

| ID | 宏包 | 选项 | 出现次数 | 文件数 |
|---|---|---|---:|---:|
| P017 | `mathrsfs` | — | 93 | 87 |
| P030 | `braket` | — | 49 | 49 |
| P046 | `bm` | — | 36 | 36 |
| P058 | `stmaryrd` | — | 29 | 29 |
| P067 | `bbm` | — | 25 | 25 |
| P071 | `latexsym` | — | 23 | 23 |
| P086 | `siunitx` | — | 18 | 16 |
| P091 | `gensymb` | — | 17 | 17 |
| P101 | `mathabx` | — | 15 | 15 |
| P102 | `nicefrac` | — | 15 | 15 |
| P103 | `dsfont` | — | 14 | 14 |
| P105 | `relsize` | — | 14 | 14 |
| P108 | `wasysym` | — | 14 | 14 |
| P129 | `mathdots` | — | 10 | 10 |
| P164 | `MnSymbol` | — | 7 | 7 |
| P175 | `extarrows` | — | 6 | 6 |
| P203 | `siunitx` | `binary-units=true` | 5 | 5 |
| P210 | `yhmath` | — | 5 | 5 |
| P219 | `cancel` | — | 4 | 4 |
| P223 | `colonequals` | — | 4 | 4 |
| P240 | `mathbbol` | `bbgreekl` | 4 | 4 |
| P242 | `mathtext` | — | 4 | 4 |
| P245 | `mleftright` | — | 4 | 4 |
| P253 | `siunitx` | `locale=DE,per=slash` | 4 | 4 |
| P264 | `units` | — | 4 | 4 |
| P265 | `upgreek` | — | 4 | 4 |
| P288 | `eurosym` | — | 3 | 3 |
| P311 | `mathalfa` | `cal=boondoxo` | 3 | 3 |
| P312 | `mathe` | — | 3 | 3 |
| P325 | `polynom` | — | 3 | 3 |
| P328 | `sansmath` | — | 3 | 3 |
| P330 | `siunitx` | `binary-units = true` | 3 | 3 |
| P334 | `tensor` | — | 3 | 3 |
| P363 | `autobreak` | — | 2 | 2 |
| P367 | `bbold` | — | 2 | 2 |
| P386 | `calrsfs` | — | 2 | 2 |
| P408 | `dutchcal` | — | 2 | 2 |
| P414 | `faktor` | — | 2 | 2 |
| P469 | `hieroglf` | — | 2 | 2 |
| P470 | `hpstatement` | — | 2 | 1 |
| P529 | `mathalfa` | `scr=boondox` | 2 | 2 |
| P530 | `mathalpha` | `cal=zapfc, calscaled=1.15, scr=boondox` | 2 | 2 |
| P531 | `mathenv` | — | 2 | 2 |
| P552 | `old-arrows` | `new` | 2 | 2 |
| P558 | `physics` | — | 2 | 1 |
| P568 | `scalerel` | — | 2 | 2 |
| P574 | `siunitx` | `binary-units,group-separator={,}` | 2 | 2 |
| P576 | `stmaryrd` | `only,mapsfrom,heavycircles,lightning,bigbox` | 2 | 2 |
| P603 | `upgreek` | `Symbol` | 2 | 2 |
| P749 | `cmll` | — | 1 | 1 |
| P769 | `dingbat` | — | 1 | 1 |
| P780 | `esint` | — | 1 | 1 |
| P783 | `eurosym` | `official` | 1 | 1 |
| P865 | `hpstatement` | `date=2021-01-01` | 1 | 1 |
| P901 | `ifsym` | — | 1 | 1 |
| P933 | `mhchem` | `version=4` | 1 | 1 |
| P941 | `MnSymbol` | `retainmissing` | 1 | 1 |
| P962 | `pbsi` | — | 1 | 1 |
| P963 | `pbsifont` | — | 1 | 1 |
| P969 | `phaistos` | — | 1 | 1 |
| P970 | `physics` | `arrowdel` | 1 | 1 |
| P971 | `physics` | `italicdiff` | 1 | 1 |
| P972 | `physics` | `notrig` | 1 | 1 |
| P993 | `rsphrase` | — | 1 | 1 |
| P995 | `sansmath` | `EULERGREEK` | 1 | 1 |
| P1006 | `siunitx` | `binary-units=true,detect-weight=true, detect-family=true` | 1 | 1 |
| P1007 | `siunitx` | `locale=DE` | 1 | 1 |
| P1008 | `siunitx` | `locale=DE,group-minimum-digits={3}` | 1 | 1 |
| P1009 | `skull` | — | 1 | 1 |
| P1012 | `steinmetz` | — | 1 | 1 |

#### 环境（13 项）

| ID | 环境 | `\begin` 次数 | 文件数 |
|---|---|---:|---:|
| E080 | `display` | 247 | 7 |
| E104 | `tapesequencetable` | 140 | 3 |
| E141 | `grammar` | 77 | 7 |
| E151 | `tapesequence` | 64 | 3 |
| E184 | `MD` | 42 | 1 |
| E186 | `function` | 41 | 3 |
| E205 | `derivation` | 37 | 10 |
| E339 | `cns` | 10 | 2 |
| E340 | `compres` | 10 | 4 |
| E401 | `displayedsteps` | 6 | 1 |
| E487 | `tapesequencetable_withinstruction` | 4 | 1 |
| E600 | `math-function` | 2 | 1 |
| E749 | `mymath` | 1 | 1 |

## 阶段 4：绘图、外部内容与文档工具

### 块 4A：TikZ/PGF、TikZ-CD 与电路图

- 目标：对齐 TikZ 系列、作用域和电路/交换图环境。
- 依赖：阶段 1B、2E、3F。
- 工作量：0.5–1 人日。
- 修复方案：`03-block-4a.md`

#### 宏包（14 项）

| ID | 宏包 | 选项 | 出现次数 | 文件数 |
|---|---|---|---:|---:|
| P004 | `tikz` | — | 255 | 250 |
| P020 | `tikz-cd` | — | 84 | 77 |
| P118 | `quiver` | — | 12 | 12 |
| P205 | `tikz-3dplot` | — | 5 | 5 |
| P260 | `tkz-euclide` | — | 4 | 4 |
| P278 | `circuitikz` | — | 3 | 3 |
| P395 | `chemfig` | — | 2 | 2 |
| P417 | `flowchart` | — | 2 | 2 |
| P559 | `pict2e` | — | 2 | 2 |
| P967 | `pgf` | `version=latest` | 1 | 1 |
| P1041 | `tikzscale` | — | 1 | 1 |
| P1049 | `tkz-berge` | — | 1 | 1 |
| P1050 | `tkz-fct` | — | 1 | 1 |
| P1055 | `tqft` | — | 1 | 1 |

#### 环境（13 项）

| ID | 环境 | `\begin` 次数 | 文件数 |
|---|---|---:|---:|
| E027 | `tikzpicture` | 1688 | 447 |
| E047 | `scope` | 676 | 69 |
| E050 | `tikzcd` | 641 | 75 |
| E199 | `circuitikz` | 38 | 4 |
| E252 | `pgfonlayer` | 20 | 11 |
| E434 | `pgfscope` | 5 | 1 |
| E545 | `tikzgallery` | 3 | 1 |
| E614 | `pgfinterruptpicture` | 2 | 1 |
| E666 | `arrowtipsimple` | 1 | 1 |
| E713 | `extikzpicture` | 1 | 1 |
| E717 | `flowchart` | 1 | 1 |
| E808 | `tikzexternal@optimize@away@latex@env@` | 1 | 1 |
| E809 | `tikzfadingfrompicture` | 1 | 1 |

### 块 4B：函数图、数据图与数据表

- 目标：实现 pgfplots、pgfplotstable、csvsimple/datatool。
- 依赖：阶段 2D、4A。
- 工作量：0.5–1 人日。
- 修复方案：`03-block-4b.md`

#### 宏包（6 项）

| ID | 宏包 | 选项 | 出现次数 | 文件数 |
|---|---|---|---:|---:|
| P033 | `pgfplots` | — | 46 | 46 |
| P248 | `pgfplotstable` | — | 4 | 2 |
| P285 | `csvsimple` | — | 3 | 3 |
| P760 | `datatool` | — | 1 | 1 |
| P945 | `multido` | — | 1 | 1 |
| P968 | `pgfcalendar` | — | 1 | 1 |

#### 环境（2 项）

| ID | 环境 | `\begin` 次数 | 文件数 |
|---|---|---:|---:|
| E118 | `axis` | 109 | 43 |
| E598 | `loglogaxis` | 2 | 1 |

### 块 4C：PSTricks、XY-pic 与其他示意图

- 目标：覆盖 PSTricks、XY-pic、pb-diagram、prooftree 等。
- 依赖：阶段 1B、2E。
- 工作量：0.5–1 人日。
- 修复方案：`03-block-4c.md`

#### 宏包（26 项）

| ID | 宏包 | 选项 | 出现次数 | 文件数 |
|---|---|---|---:|---:|
| P036 | `xy` | `all` | 45 | 45 |
| P132 | `pstricks` | — | 10 | 8 |
| P209 | `xypic` | — | 5 | 5 |
| P271 | `xy` | `cmtip,all` | 4 | 4 |
| P326 | `pst-plot` | — | 3 | 2 |
| P342 | `ytableau` | — | 3 | 3 |
| P555 | `pb-diagram` | — | 2 | 2 |
| P561 | `pslatex` | — | 2 | 2 |
| P562 | `pst-node` | — | 2 | 2 |
| P563 | `pst-ode` | — | 2 | 2 |
| P564 | `pst-solides3d` | — | 2 | 2 |
| P611 | `xy` | `all,cmtip` | 2 | 2 |
| P612 | `xypic` | `curve` | 2 | 2 |
| P647 | `auto-pst-pdf` | `off` | 1 | 1 |
| P775 | `eepic` | — | 1 | 1 |
| P981 | `psfrag` | — | 1 | 1 |
| P982 | `pst-3dplot` | — | 1 | 1 |
| P983 | `pst-bezier` | — | 1 | 1 |
| P984 | `pst-calculate` | — | 1 | 1 |
| P985 | `pst-eps` | — | 1 | 1 |
| P986 | `pst-text` | — | 1 | 1 |
| P987 | `pst-tools` | — | 1 | 1 |
| P988 | `pstricks-add` | — | 1 | 1 |
| P1074 | `xy` | `arrow, matrix, curve` | 1 | 1 |
| P1075 | `xy` | `arrow,curve,matrix` | 1 | 1 |
| P1076 | `youngtab` | — | 1 | 1 |

#### 环境（9 项）

| ID | 环境 | `\begin` 次数 | 文件数 |
|---|---|---:|---:|
| E095 | `prooftree` | 151 | 34 |
| E109 | `pspicture` | 125 | 5 |
| E153 | `oltableau` | 62 | 13 |
| E198 | `transitionfunction` | 39 | 5 |
| E253 | `psgraph` | 20 | 1 |
| E389 | `tableau` | 7 | 4 |
| E482 | `pspicture*` | 4 | 2 |
| E576 | `diagram` | 2 | 2 |
| E776 | `psinputs` | 1 | 1 |

### 块 4D：动画、媒体、外部文件与外部代码

- 目标：实现 animate/media/asymptote/pythontex 等的 XeLaTeX 可见结果或明确兼容行为。
- 依赖：阶段 2E、3E。
- 工作量：0.5–1 人日。
- 修复方案：`03-block-4d.md`

#### 宏包（30 项）

| ID | 宏包 | 选项 | 出现次数 | 文件数 |
|---|---|---|---:|---:|
| P035 | `preview` | `pdftex,active,tightpage` | 45 | 45 |
| P165 | `pdfpages` | — | 7 | 7 |
| P195 | `epstopdf` | — | 5 | 5 |
| P214 | `asymptote` | `inline` | 4 | 4 |
| P273 | `animate` | — | 3 | 3 |
| P299 | `gitinfo2` | — | 3 | 3 |
| P393 | `changes` | `commandnameprefix=ifneeded` | 2 | 2 |
| P551 | `ocgx2` | `ocgcolorlinks` | 2 | 2 |
| P557 | `pdfx` | `a-1b` | 2 | 2 |
| P565 | `pythontex` | — | 2 | 2 |
| P579 | `svn-multi` | `filehooks` | 2 | 1 |
| P608 | `xmpincl` | — | 2 | 1 |
| P629 | `accsupp` | — | 1 | 1 |
| P641 | `animate` | `buttonbg=0.9` | 1 | 1 |
| P646 | `asymptote` | — | 1 | 1 |
| P771 | `draftwatermark` | — | 1 | 1 |
| P772 | `draftwatermark` | `firstpage` | 1 | 1 |
| P776 | `embedfile` | — | 1 | 1 |
| P790 | `fixme` | `draft` | 1 | 1 |
| P908 | `layouts` | — | 1 | 1 |
| P928 | `media9` | — | 1 | 1 |
| P929 | `media9` | `attachfiles` | 1 | 1 |
| P930 | `media9` | `bigfiles` | 1 | 1 |
| P943 | `movie15` | — | 1 | 1 |
| P965 | `pdftexcmds` | — | 1 | 1 |
| P966 | `pdfwidgets` | — | 1 | 1 |
| P978 | `preview` | `active,tightpage` | 1 | 1 |
| P1000 | `shellesc` | — | 1 | 1 |
| P1056 | `trace` | — | 1 | 1 |
| P1065 | `version` | — | 1 | 1 |

#### 环境（19 项）

| ID | 环境 | `\begin` 次数 | 文件数 |
|---|---|---:|---:|
| E072 | `sageexample` | 292 | 90 |
| E097 | `sagecommandline` | 148 | 9 |
| E125 | `sageverbatim` | 94 | 93 |
| E161 | `videotitle` | 57 | 2 |
| E164 | `videoend` | 55 | 2 |
| E179 | `preview` | 44 | 44 |
| E209 | `pythonconsole` | 36 | 2 |
| E219 | `sagesilent` | 31 | 4 |
| E244 | `filecontents*` | 22 | 9 |
| E247 | `animatedfigure` | 21 | 4 |
| E302 | `filecontents` | 14 | 11 |
| E366 | `asy` | 8 | 5 |
| E394 | `animateinline` | 6 | 2 |
| E413 | `tcbwritetemp` | 6 | 2 |
| E425 | `Filesave` | 5 | 5 |
| E542 | `tcbverbatimwrite` | 3 | 2 |
| E656 | `writeverbatim` | 2 | 1 |
| E667 | `asydef` | 1 | 1 |
| E777 | `pyblock` | 1 | 1 |

### 块 4E：LaTeX 文档编写工具与示例环境

- 目标：覆盖 ltxdoc/l3doc/doc 及文档类、宏包文档专用环境。
- 依赖：阶段 2F、3D、3E。
- 工作量：0.5–1 人日。
- 修复方案：`03-block-4e.md`

#### 文档类（24 项）

| ID | 文档类 | 选项 | 出现次数 | 文件数 |
|---|---|---|---:|---:|
| D008 | `ltnews` | — | 45 | 45 |
| D023 | `...` | — | 15 | 3 |
| D027 | `ltxguide` | — | 12 | 12 |
| D031 | `l3doc` | `a4paper` | 9 | 9 |
| D051 | `ltxdockit` | — | 5 | 5 |
| D052 | `ltxguide` | `a4paper` | 5 | 5 |
| D068 | `l3doc` | — | 3 | 3 |
| D069 | `ltxdoc` | `a4paper` | 3 | 3 |
| D070 | `ltxmdf` | `parskip=false,english,11pt` | 3 | 3 |
| D110 | `ltxdoc` | — | 2 | 2 |
| D111 | `ltxguide` | `11pt` | 2 | 2 |
| D131 | `...` | `twocolumn...` | 1 | 1 |
| D133 | `\lablstclass` | — | 1 | 1 |
| D146 | `amsdtx` | — | 1 | 1 |
| D147 | `amsldoc` | `leqno,titlepage,openany` | 1 | 1 |
| D198 | `class` | — | 1 | 1 |
| D199 | `cnltx-doc` | `load-preamble+` | 1 | 1 |
| D215 | `l3in2edoc` | — | 1 | 1 |
| D219 | `ltxdoc` | `a4paper,11pt` | 1 | 1 |
| D220 | `ltxdoc` | `twoside` | 1 | 1 |
| D221 | `ltxmdf` | `parskip=false,english,11pt,lipsum=true` | 1 | 1 |
| D241 | `pst-doc` | `11pt,english,BCOR=10mm,DIV=12,bibliography=totoc,parskip=false,headings=small, headinclude=false,footinclude=false,twoside` | 1 | 1 |
| D282 | `source2edoc` | — | 1 | 1 |
| D291 | `xsim-manual` | — | 1 | 1 |

#### 宏包（27 项）

| ID | 宏包 | 选项 | 出现次数 | 文件数 |
|---|---|---|---:|---:|
| P029 | `lipsum` | — | 50 | 37 |
| P060 | `blindtext` | — | 28 | 11 |
| P063 | `hologo` | — | 28 | 28 |
| P098 | `todonotes` | — | 16 | 16 |
| P139 | `shortvrb` | — | 9 | 9 |
| P149 | `fontspec-doc-style` | — | 8 | 8 |
| P163 | `menukeys` | — | 7 | 7 |
| P200 | `mwe` | — | 5 | 5 |
| P207 | `todonotes` | `colorinlistoftodos` | 5 | 5 |
| P281 | `cmsdocs` | — | 3 | 3 |
| P287 | `doc` | — | 3 | 3 |
| P384 | `bmhydoc` | — | 2 | 2 |
| P420 | `fonttable` | — | 2 | 2 |
| P424 | `fred` | `foo` | 2 | 2 |
| P522 | `jane` | `foo,bar` | 2 | 2 |
| P524 | `kantlipsum` | — | 2 | 2 |
| P567 | `say` | `draft` | 2 | 2 |
| P592 | `todonotes` | `color = blue!20, bordercolor = black, textsize = tiny` | 2 | 2 |
| P593 | `todonotes` | `colorinlistoftodos, textwidth=28mm, color=green!30` | 2 | 2 |
| P734 | `btxdockit` | — | 1 | 1 |
| P750 | `cmsendnotes` | `split=section` | 1 | 1 |
| P915 | `llncsdoc` | — | 1 | 1 |
| P940 | `miscdoc` | — | 1 | 1 |
| P994 | `rvdtx` | `xcolor,qtwo` | 1 | 1 |
| P999 | `sem-dem` | — | 1 | 1 |
| P1051 | `todonotes` | `colorinlistoftodos,bordercolor=orange,backgroundcolor=orange!20,linecolor=orange,textsize=tiny` | 1 | 1 |
| P1052 | `todonotes` | `obeyFinal,textsize=footnotesize` | 1 | 1 |

#### 环境（129 项）

| ID | 环境 | `\begin` 次数 | 文件数 |
|---|---|---:|---:|
| E035 | `docTcbKey` | 885 | 22 |
| E039 | `Declaration` | 805 | 66 |
| E052 | `syntax` | 598 | 4 |
| E063 | `dispExample` | 422 | 19 |
| E073 | `ltxexample` | 284 | 2 |
| E076 | `decl` | 272 | 9 |
| E088 | `LaTeXdemo` | 186 | 1 |
| E092 | `exdispExample` | 158 | 6 |
| E093 | `docCommand` | 153 | 23 |
| E094 | `dispExample*` | 152 | 11 |
| E098 | `ltxsyntax` | 146 | 5 |
| E099 | `SideBySideExample` | 146 | 2 |
| E100 | `release` | 144 | 4 |
| E112 | `dispListing` | 123 | 23 |
| E120 | `LTXexample` | 101 | 1 |
| E127 | `ltxcode` | 91 | 4 |
| E129 | `exdispExample*` | 90 | 2 |
| E131 | `cmdsyntax` | 88 | 2 |
| E168 | `commands` | 52 | 2 |
| E172 | `Environment` | 48 | 8 |
| E178 | `docTcbKeys` | 44 | 4 |
| E182 | `keylist` | 42 | 1 |
| E183 | `keymarglist` | 42 | 1 |
| E193 | `docSkin` | 40 | 1 |
| E202 | `optlist` | 38 | 1 |
| E207 | `docEnvironment` | 36 | 10 |
| E208 | `options` | 36 | 3 |
| E210 | `ShowOutput` | 35 | 10 |
| E216 | `codeexample` | 31 | 1 |
| E217 | `egsource` | 31 | 1 |
| E220 | `vigTcbKey` | 31 | 1 |
| E221 | `egresult` | 30 | 1 |
| E223 | `optionlist*` | 29 | 1 |
| E224 | `Options` | 29 | 2 |
| E225 | `valuelist` | 29 | 1 |
| E226 | `encodinginfo` | 28 | 1 |
| E230 | `docspec` | 27 | 2 |
| E235 | `key` | 26 | 1 |
| E241 | `tltxmdfexample*` | 24 | 4 |
| E242 | `demochap` | 23 | 1 |
| E243 | `extTcbKey` | 22 | 1 |
| E249 | `langTcbKey` | 20 | 1 |
| E259 | `body` | 19 | 1 |
| E260 | `docCommands` | 19 | 3 |
| E274 | `result` | 18 | 1 |
| E275 | `Xexample` | 18 | 5 |
| E276 | `Lexample` | 17 | 4 |
| E277 | `marglist` | 17 | 3 |
| E282 | `expl` | 16 | 2 |
| E286 | `optionlist` | 16 | 3 |
| E292 | `Changed` | 15 | 1 |
| E295 | `error` | 15 | 1 |
| E300 | `Body` | 14 | 4 |
| E303 | `posterlocTcbKey` | 14 | 1 |
| E310 | `features` | 13 | 1 |
| E311 | `newTcbKey` | 13 | 1 |
| E317 | `zchowto` | 13 | 1 |
| E322 | `guide` | 12 | 1 |
| E331 | `guidelisting` | 11 | 1 |
| E335 | `texexptitled` | 11 | 1 |
| E342 | `dispListing*` | 10 | 5 |
| E352 | `stylekey` | 10 | 1 |
| E357 | `docCommand*` | 9 | 1 |
| E358 | `docKey` | 9 | 2 |
| E359 | `docKeys` | 9 | 1 |
| E360 | `posterTcbKey` | 9 | 1 |
| E411 | `sniplet` | 6 | 1 |
| E418 | `tltxmdfexample` | 6 | 4 |
| E420 | `argumentlist` | 5 | 2 |
| E428 | `langTcbKeys` | 5 | 1 |
| E432 | `namesample` | 5 | 1 |
| E435 | `postersetTcbKey` | 5 | 1 |
| E436 | `refformat` | 5 | 1 |
| E438 | `setting` | 5 | 3 |
| E450 | `annotation` | 4 | 3 |
| E456 | `changelog` | 4 | 4 |
| E461 | `Deprecated` | 4 | 1 |
| E463 | `docTikzKey` | 4 | 1 |
| E464 | `environments` | 4 | 2 |
| E481 | `PSideBySideExample` | 4 | 1 |
| E488 | `tcb@drawing` | 4 | 1 |
| E489 | `tcb@savebox` | 4 | 3 |
| E492 | `texexp` | 4 | 1 |
| E499 | `zcexample` | 4 | 1 |
| E510 | `demochap*` | 3 | 1 |
| E511 | `docEnvironments` | 3 | 2 |
| E512 | `docPathOperation` | 3 | 2 |
| E516 | `erroro` | 3 | 1 |
| E524 | `maintainersig` | 3 | 1 |
| E547 | `typelist` | 3 | 1 |
| E549 | `xdocEnvironment` | 3 | 1 |
| E570 | `command` | 2 | 1 |
| E571 | `commandshell` | 2 | 1 |
| E577 | `docPathOperation*` | 2 | 1 |
| E580 | `emptyenv` | 2 | 2 |
| E581 | `env` | 2 | 2 |
| E611 | `newTcbKeys` | 2 | 1 |
| E612 | `PCenterExample` | 2 | 1 |
| E615 | `pgfmanualentry` | 2 | 1 |
| E634 | `tcb@lower@outside` | 2 | 1 |
| E635 | `tcb@outside@environment` | 2 | 1 |
| E649 | `valuelist*` | 2 | 1 |
| E657 | `xdispExample` | 2 | 1 |
| E676 | `CenterExample` | 1 | 1 |
| E683 | `contextenvironment` | 1 | 1 |
| E693 | `docEnvironment*` | 1 | 1 |
| E694 | `docFooExplkey` | 1 | 1 |
| E695 | `docFooKey` | 1 | 1 |
| E696 | `docFooKey*` | 1 | 1 |
| E697 | `docFooKeys` | 1 | 1 |
| E698 | `docFooPgfkey` | 1 | 1 |
| E699 | `docPathOperations` | 1 | 1 |
| E700 | `documentation` | 1 | 1 |
| E701 | `egresultplain` | 1 | 1 |
| E706 | `environment` | 1 | 1 |
| E732 | `LPPLicense` | 1 | 1 |
| E736 | `main` | 1 | 1 |
| E738 | `mention` | 1 | 1 |
| E762 | `overview` | 1 | 1 |
| E764 | `parameters` | 1 | 1 |
| E769 | `plainenvironment` | 1 | 1 |
| E783 | `review` | 1 | 1 |
| E789 | `shape` | 1 | 1 |
| E797 | `symbols` | 1 | 1 |
| E799 | `tcb@doc@head` | 1 | 1 |
| E800 | `tcb@manual@entry` | 1 | 1 |
| E801 | `tcb@poster@env` | 1 | 1 |
| E804 | `texexptitledspec` | 1 | 1 |
| E810 | `tip` | 1 | 1 |

### 块 4F：其余专用宏包与自定义环境兼容

- 目标：逐项处理前序块之外的低频宏包、自定义环境和文档片段占位符。
- 依赖：阶段 1 至 3 的共享语义；与 4A 至 4E 并行。
- 工作量：0.5–1 人日。
- 修复方案：`03-block-4f.md`

#### 文档类（1 项）

| ID | 文档类 | 选项 | 出现次数 | 文件数 |
|---|---|---|---:|---:|
| D237 | `myart` | — | 1 | 1 |

#### 宏包（5 项）

| ID | 宏包 | 选项 | 出现次数 | 文件数 |
|---|---|---|---:|---:|
| P034 | `lua-unicode-math` | — | 45 | 45 |
| P556 | `pdfoutline` | — | 2 | 2 |
| P916 | `luacode` | — | 1 | 1 |
| P917 | `luatextra` | — | 1 | 1 |
| P989 | `pwasu` | — | 1 | 1 |

#### 环境（38 项）

| ID | 环境 | `\begin` 次数 | 文件数 |
|---|---|---:|---:|
| E280 | `bewareofthedog` | 16 | 1 |
| E289 | `vquote` | 16 | 1 |
| E305 | `tagblock` | 14 | 11 |
| E369 | `eqxample` | 8 | 1 |
| E370 | `fieldlist` | 8 | 1 |
| E379 | `contlabelframe` | 7 | 6 |
| E383 | `history` | 7 | 7 |
| E386 | `Quote` | 7 | 1 |
| E387 | `quotesample` | 7 | 1 |
| E422 | `changebar` | 5 | 1 |
| E427 | `keyword` | 5 | 4 |
| E447 | `\kvtcb@graphenv` | 4 | 1 |
| E455 | `callmeal` | 4 | 1 |
| E459 | `couple` | 4 | 1 |
| E466 | `extras` | 4 | 1 |
| E478 | `precondition` | 4 | 1 |
| E500 | `#2` | 3 | 2 |
| E550 | `...` | 2 | 2 |
| E551 | `##1` | 2 | 1 |
| E552 | `absquote` | 2 | 2 |
| E555 | `advanced` | 2 | 1 |
| E590 | `inctext` | 2 | 2 |
| E607 | `namedelims` | 2 | 1 |
| E626 | `singleton` | 2 | 1 |
| E627 | `smallfry` | 2 | 1 |
| E659 | `@twocolumnfalse` | 1 | 1 |
| E660 | `#1` | 1 | 1 |
| E661 | `<list>` | 1 | 1 |
| E669 | `bezeichnungen` | 1 | 1 |
| E684 | `contlabelframenpc` | 1 | 1 |
| E690 | `defusatz` | 1 | 1 |
| E692 | `discussion` | 1 | 1 |
| E718 | `foo` | 1 | 1 |
| E728 | `labelled` | 1 | 1 |
| E729 | `leaflet` | 1 | 1 |
| E734 | `luacode` | 1 | 1 |
| E735 | `luacode*` | 1 | 1 |
| E784 | `savenotes` | 1 | 1 |

## 拆分覆盖核对

- 第一步全局表：2190 项（文档类 291、宏包 1079、环境 820）。
- 本文件分块表：2190 项；唯一 ID 2190 个。
- 自动断言：每个源 ID 恰好出现一次；无遗漏、无重复；ID、名称、选项、次数、文件数及原始整行文本均从第一步原样复制。
- 逐文件明细保留在 `01-corpus-inventory.md`，用于各块选取回归样本；同一文件可包含多个块的特性，不重复复制 5,428 行明细。
