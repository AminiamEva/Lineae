# 项目模板上游候选调查

核对日期为 2026-12-12。下表覆盖 12 种写作用途，每种 2 个不同上游，共 24 项。这里的「项目」表示上游提供可填写的示例或入口，「文档类」和「宏包」只提供排版能力。后两种可以帮助设计原创项目，不能单独算作一份用户模板。

「复核」表示值得进一步核实具体版本和文件，不代表已获准随产品分发。「参考」只用于了解结构或能力。「暂缓」表示已有明确缺口或条件冲突。版本栏中的日期、发行号和短哈希是网页上可辨认的线索。「待锁定」表示尚无可重现的完整提交或归档摘要。本轮只查阅网页，没有下载、复制或编译上游工程，亦未验证上游所述的引擎兼容性。

### 实验报告、讲义和申请书

| ID | 类别和形态 | 用途 | 上游作者与项目 | 许可证与证据 | 版本 | 风险与结论 |
| --- | --- | --- | --- | --- | --- | --- |
| P01 | 物理实验 · 项目 | 力学实验的假设、观测数据、曲线、误差和结论 | Charles Canestaro，[CHS Physics 211][chs] | CC BY 4.0，[作者发布页][chs] | 标题 v2.0，待锁定 | **复核**。可比较学生如何记录不确定度。需核清数据、插图及说明文字各自的来源。 |
| P02 | 物理实验 · 项目 | 中文大学物理实验报告，含课程信息、实验方法和数据呈现 | 詹睿知，[武汉大学物理学实验三][whu] | CC BY 4.0，[作者发布页][whu] | 待锁定 | **暂缓**。发布页注明由他人转发的院系模板改编。原始文档类授权与指定中文字体仍待核实。 |
| P03 | 电路实验 · 项目 | 为多项电子工程实验分别组织封面、实验记录和教师评分，含欧姆定律示例 | A. S. M. Badrudduza，[RUET 电子与通信工程实验报告][ruet] | CC BY 4.0，[作者发布页][ruet] | 待锁定 | **复核**。逐项核实本地样式、院系视觉素材以及评分表，不直接采用学校身份信息。 |
| P04 | 电路绘图 · 宏包 | 用元件和连线表达电路，适合给原创实验报告绘制原理图 | Massimo Redaelli、Stefan Erhardt、Stefan Lindner、Romano Giannetti，[CircuiTikZ][circuit] | 上游列 LPPL 和／或 GNU GPL，[许可段落][circuit]、[CTAN 条目][circuit-ctan] | CTAN 1.8.7，待锁定 | **参考**。核对目标 TeX 环境是否已提供该包。宏包本身没有测量记录、实验步骤或报告入口。 |
| P05 | 数学讲义 · 项目 | 高等代数和拓扑课讲义中的定理、引理、证明和交换图 | Hari Rau-Murthy，[Lecture Notes / Papers / Involved Homeworks][math] | CC BY 4.0，[作者发布页][math] | 页面标注 2017-07-23，待锁定 | **暂缓**。作者特别说明许多宏来自 Raul Gomez；发布页没有交代该部分的原始授权。 |
| P06 | 数学讲义 · 类附示例 | 中英文笔记、不同纸张或屏幕版式，以及独立参考文献 | ElegantLaTeX，CTAN 维护者 Ran Wang，[ElegantNote][elegant] | LPPL 1.3c，[CTAN 条目][elegant] | [v2.70，短提交 e45cde7][elegant-rel]，待锁定完整提交 | **复核**。区分类、示例正文和品牌图像。适合评估同一份讲义的阅读版式。 |
| P07 | 中文申请书 · 项目 | 国家自然科学基金青年科学基金 C 类的申请正文、参考文献及图表 | Rui Yan（Ruzim），[NSFC-QC-template-latex][nsfc] | [LICENSE][nsfc-license] 标 MIT；[README][nsfc] 另称禁止商用、仅能传播未经修改的版本 | README 标注 2026-01-09 更新，待锁定 | **暂缓**。两处条件不一致，且仓库另含参考文献样式。需由相关权利人澄清可修改和再分发范围。 |
| P08 | 英文申请书 · 项目 | 研究生奖学金申请中的研究动机、计划、影响和引用 | John Franklin Crenshaw，[NSF GRFP Research Proposal][grfp] | CC BY 4.0，[作者发布页][grfp] | 作者按 2020 年规则编写，待锁定 | **复核**。可研究申请书结构。指定字体及过往年度的格式规则需与选定用途分别核对。 |

### 小说、试卷和数学建模

| ID | 类别和形态 | 用途 | 上游作者与项目 | 许可证与证据 | 版本 | 风险与结论 |
| --- | --- | --- | --- | --- | --- | --- |
| P09 | 中文小说 · 项目 | A5 小说印本中的章节、脚注、尾注和中英文混排 | 兔子草，[同人文本 LaTeX 模板][fic] | CC BY 4.0，[作者发布页][fic] | 待锁定 | **暂缓**。作者指出样例填充内容引自科普文章。其正文的授权链尚未查清；可参考 A5 成书结构。 |
| P10 | 小说印刷 · 文档类 | LuaLaTeX 排印黑白按需印刷小说，提供 PDF/X 相关功能 | Robert Allgeyer，[novel][novel] | CTAN 同列 LPPL 1.3c 和 SIL OFL，[条目及许可字段][novel] | CTAN 2.2，待锁定 | **参考**。没有验证中文标点、断行或字体覆盖，两项许可证各自适用的文件也需区分。 |
| P11 | 中文试卷 · 类附示例 | 分题组的数学试卷、分值、填空和答案解析 | Charles Bao，[BHCexam][bhc] | 画廊示例标 CC BY 4.0，[作者发布页][bhc] | 待锁定，示例卷日期并非版本号 | **暂缓**。卷中使用独立文档类、图标及试题。需分别证明可分发范围，尤其是现成题目与图片。 |
| P12 | 试卷 · 文档类 | 嵌套题目、分值、评分表和页眉页脚 | Philip S. Hirschhorn，[exam][exam] | LPPL 1.3，[CTAN 条目][exam] | CTAN 2.704，待锁定 | **参考**。可为原创试卷评估计分功能，中文字体、答题空间及教师版分页需另测。 |
| P13 | 中文数学建模 · 项目 | 国赛论文的摘要、题号、编号页及附录 | latexstudio，[CUMCMThesis][cumcm] | 整包再分发许可未确认；[上游许可询问 #32][cumcm-issue] 仍显示开放 | [文档类 v2.9，2026-08-26][cumcm-version]，待锁定 | **暂缓**。未查到能覆盖源码、承诺书和示例图片的明确许可。年度格式也需对照当届主办方要求。 |
| P14 | 英文数学建模 · 类附示例 | MCM／ICM 建模竞赛论文及示例入口 | Zhaoli Wang、Liam Huang、latexstudio，[mcmthesis][mcm-git] | LPPL 1.3c，[CTAN 版权及许可字段][mcm] | CTAN 6.3.3，待锁定 | **复核**。核对示例、第三方素材及当届竞赛要求，国赛与美赛的封面不可混用。 |

### 信函、毕业设计和双栏论文

| ID | 类别和形态 | 用途 | 上游作者与项目 | 许可证与证据 | 版本 | 风险与结论 |
| --- | --- | --- | --- | --- | --- | --- |
| P15 | 求职信 · 项目 | 把联系信息和正文分开填写，最后排成带署名的正式信函 | Sid Lacy，[Simple Cover Letter][letter] | CC BY 4.0，[作者发布页][letter] | 待锁定 | **复核**。入口预期使用签名 PNG，与当前纯文本模板约定不同。评估时可采用原创文字署名。 |
| P16 | 推荐信 · 项目 | 带院系信头、收件人和落款的英文推荐信 | Zhendong Li（上海大学版本），[SHU Recommendation Letter][shu] | 画廊标 CC BY 4.0，[发布页及改编说明][shu] | 待锁定 | **暂缓**。文件说明提及 Brian Wood 和多个院校改编版本，另有学校信头。画廊标签不足以覆盖完整来源链。 |
| P17 | 中文本科毕设 · 项目 | 上海交通大学学位论文示例，可选择学士模式 | SJTUG 及贡献者，[SJTUThesis][sjtu]、[学位类型选项][sjtu-type] | [上游的软件许可证说明][sjtu] 将校徽校名图片归学校所有，类集 LPPL 1.3c，其他部分 Apache-2.0 | 待锁定，另核配套类集版本 | **复核**。需要明确所选文件是否属于类、普通模板或学校视觉素材，学校名称不能作为通用毕设的模板身份。 |
| P18 | 中文本科毕设 · 类附示例 | 包含本科综合论文的清华大学学位论文系列 | Tsinghua University TUNA Association，[ThuThesis][thu-git] | LPPL 1.3c，[CTAN 版权与许可记录][thu] | CTAN 7.7.1，待锁定 | **复核**。院校表单、标志和正文示例需分开核权。学士与研究生示例的要求要分别验证。 |
| P19 | 英文双栏 · 项目 | 双栏学术文章的题名、作者区、两栏正文和文献表 | Mario Angst，[Two column article template by M.A.][ma] | CC BY 4.0，[作者发布页][ma] | 待锁定 | **复核**。优先比较通用文章结构；原创示例应以虚构作者和可查证的引文替换个人身份及示例素材。 |
| P20 | 英文双栏会议稿 · 项目 | IEEE 会议投稿的题名、作者单位、摘要和参考文献 | IEEE，[IEEE Conference Template][ieee] | 页面标为「Other」，未确认该示例的具体条款。[IEEE 发布页][ieee]；[IEEEtran 类条目][ieee-class] 另列 LPPL 1.3 | 模板快照待锁定；类条目为 1.8b | **暂缓**。类的许可证只证明类的授权，仍需取得覆盖模板正文和素材的明确证据。 |

### 中文简历和英文履历

| ID | 类别和形态 | 用途 | 上游作者与项目 | 许可证与证据 | 版本 | 风险与结论 |
| --- | --- | --- | --- | --- | --- | --- |
| P21 | 中文简历 · 项目 | 逐条配对中英文经历，可选择输出语言、投递版或带笔记版本 | changren-wcr（画廊引用用户名 xiangrongjingujiu），[作者仓库][bi-git] | [仓库][bi-git] 标 Apache-2.0，[画廊][bi-ol] 标 CC BY 4.0 | 两处版本对应关系待锁定 | **暂缓**。需先选定具体来源并核对授权范围。仓库还含字体目录和照片相关功能。 |
| P22 | 中文简历 · 项目 | 繁体中文及英文履历中的教育、项目、工作及出版物 | LAI，[Traditional Chinese Resume Template Academic][tcv] | CC BY 4.0，[作者发布页][tcv] | 待锁定 | **复核**。示例指定 CJK 字族，须以实际字体分发方式验证繁体用字和换行。 |
| P23 | 英文学术 CV · 项目 | 学术任职、论文、项目资助、授课、学术服务和指导学生 | Benjamin Ampel，[Academic CV][academic-cv] | 作者明确将模板和虚构示例数据置于 CC0 1.0，[发布页 License 段][academic-cv] | 发布于 2026-10-15，归档待锁定 | **优先复核**。用途与现有四项不同，作者明确说明示例数据范围。公开编译记录用 pdfLaTeX，Lineae 的 LuaLaTeX 路径还需实测。 |
| P24 | 英文求职 CV · 类附示例 | 同一套类分别生成 CV、精简履历和求职信 | posquit0 及贡献者，[Awesome-CV][awesome] | 仓库列 LPPL 1.3c，[项目许可文件][awesome-license] | 待锁定，作者提示画廊可能是旧版 | **复核**。核查具体版本的示例来源、Font Awesome、Source Sans 3 和 Roboto 字体要求；三份示例只算一个上游。 |

### 与 Lineae 现行授权的关系

项目根目录的 [LICENSE](../../LICENSE) 采用 AGPL v3。现有[模板目录的授权说明](../../apps/web/templates/projects/LICENSE)则明确写明作品为 Lineae 原创、采用 CC0，且没有第三方文字、代码、字体或图像。即使上游许可宽松，放入该目录前也要处理这条原创声明。以 P23 为例，其 CC0 声明涵盖示例数据，但作者依然是 Benjamin Ampel。

如考虑外部文件，先选定来源与不可变版本，再按文件记录权利人、版权声明、许可证、改动记录和配套资产。CC BY 4.0 要求适当署名、提供许可链接并标明改动；LPPL 的复制和修改条件需按具体版本核查。对于只调用系统已安装的宏包、其余部分自行编写的工程，应记录依赖名与测试版本，避免把宏包、手册及示例一并打包。可查阅 [CC BY 4.0 许可说明][cc-by]、[LPPL 1.3c 原文][lppl] 及[现有项目模板约定](README.md)。

[chs]: https://www.overleaf.com/latex/templates/lab-report-template-for-chs-physics-211-v2-dot-0/gqywpnmygkcv
[whu]: https://www.overleaf.com/latex/templates/whu-physics-report-main/twcpwtwbppcz
[ruet]: https://www.overleaf.com/latex/templates/lab-report-template-department-of-ete-ruet/sjvpvdthrqpg
[circuit]: https://github.com/circuitikz/circuitikz#license-and-copyright
[circuit-ctan]: https://ctan.org/pkg/circuitikz
[math]: https://www.overleaf.com/latex/templates/template-for-lecture-notes-slash-papers-slash-involved-homeworks/hdygqkxvvcdn
[elegant]: https://ctan.org/pkg/elegantnote
[elegant-rel]: https://github.com/ElegantLaTeX/ElegantNote/releases
[nsfc]: https://github.com/Ruzim/NSFC-QC-template-latex
[nsfc-license]: https://github.com/Ruzim/NSFC-QC-template-latex/blob/main/LICENSE
[grfp]: https://www.overleaf.com/latex/templates/nsf-grfp-research-proposal-template/fgzppyxzqwbh
[fic]: https://www.overleaf.com/latex/templates/tong-ren-wen-ben-latexmo-ban/sxrsynnrszrs
[novel]: https://ctan.org/pkg/novel
[bhc]: https://www.overleaf.com/latex/templates/bhcexam/kctdsdcgzyzm
[exam]: https://ctan.org/pkg/exam
[cumcm]: https://github.com/latexstudio/CUMCMThesis
[cumcm-issue]: https://github.com/latexstudio/CUMCMThesis/issues/32
[cumcm-version]: https://github.com/latexstudio/CUMCMThesis/blob/master/cumcmthesis.cls
[mcm-git]: https://github.com/latexstudio-org/mcmthesis
[mcm]: https://ctan.org/pkg/mcmthesis
[letter]: https://www.overleaf.com/latex/templates/simple-cover-letter/jmkbrdnmxmbn
[shu]: https://www.overleaf.com/latex/templates/shu-recommendation-letter-template/ttwbvjzxdsks
[sjtu]: https://github.com/sjtug/SJTUThesis#软件许可证
[sjtu-type]: https://github.com/sjtug/SJTUThesis/blob/master/main.tex
[thu-git]: https://github.com/tuna/thuthesis
[thu]: https://ctan.org/pkg/thuthesis
[ma]: https://www.overleaf.com/latex/templates/two-column-article-template-by-ma/ynnmjhngdcqp
[ieee]: https://www.overleaf.com/latex/templates/ieee-conference-template/grfzhhncsfqn
[ieee-class]: https://ctan.org/pkg/ieeetran
[bi-git]: https://github.com/changren-wcr/resume-template
[bi-ol]: https://cn.overleaf.com/latex/templates/chinese-english-resume-template-zhong-ying-shuang-yu-jian-li-mo-ban/nmwszfjntkyr
[tcv]: https://www.overleaf.com/latex/templates/traditional-chinese-resume-template-academic/zqgqgwwdngfy
[academic-cv]: https://purplelink.llc/templates/academic-cv/
[awesome]: https://github.com/posquit0/Awesome-CV
[awesome-license]: https://github.com/posquit0/Awesome-CV/blob/master/LICENCE
[cc-by]: https://creativecommons.org/licenses/by/4.0/
[lppl]: https://www.latex-project.org/lppl/lppl-1-3c/
