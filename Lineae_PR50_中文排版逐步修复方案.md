# 逐步修复方案

实施基线固定为 PR **#50** 的 head：`2a1d53b12d81dbfd35209400a5e9c527fa848dd6`（base 为 `main@14658a5e2dfc9081c65ba7e93a24f47e66328d96`）。该 PR 的主要变更是 CircuiTikZ 标签、数学渲染与导入保真；以下步骤不得回退这些变更。所有路径均相对于仓库根目录。

“与 XeLaTeX 对齐”按三层验证，而不是凭肉眼调参：XeTeX 引擎负责 `\XeTeXcharclass`、`\XeTeXinterchartoks` 和边界 token；xeCJK 负责字符集合、CJK/中西文 glue、标点宽度与禁则；ctex 和标准 `article/book/report` 类负责名称、章节、字号、缩进、页式和目录。浏览器实现必须保留现有三趟 optimum-fit 求解器，不得再以“换成 Knuth–Plass”为名重写 `optimum-paragraph.mjs`。

## 步骤 1：先建立可复现基线和 XeLaTeX 对照测试，不改生产逻辑

**目标**：冻结 PR #50 行为，为后续每一步提供独立、量化的通过条件，避免用一张截图掩盖回归。

**允许修改范围**：只新增 `tests/fixtures/chinese/`、`tests/chinese-*.test.mjs`、`tests/chinese-*.spec.mjs` 及必要的测试运行脚本；允许在 `package.json` 增加测试命令。不得修改任何生产文件。

**最小修改方式**：

1. 安装并固定同一 TeX Live/ctex-kit 版本；对照文件统一使用仓库已有 Fandol 字体、A4、相同版心、相同 zoom，关闭浏览器字体合成和系统字体替代。PDF 转图时按 `1 TeX pt = 72.27/96 CSS px` 换算，不分别缩放到“看起来一样大”。
2. 建立最小对照族：
   - `article/report/book` 与 `ctexart/ctexrep/ctexbook`；标准类分别通过 `\usepackage[UTF8]{ctex}` 启用中文。
   - `scheme=chinese/plain`、`heading=true/false`、`zihao=5/-4/false`、`autoindent=true/false`、`linespread=1.3/其他值`。
   - `punct=quanjiao/banjiao/kaiming/hangmobanjiao/plain/CCT`，以及 `CJKspace`、`space=auto/true/false`、`CJKmath`、`CheckSingle`、`CheckFullRight`。
   - 含中文的 part/chapter/section/subsection/subsubsection、星号标题、附录、短标题、摘要、图表标题、目录、交叉引用、页眉和不同 matter。
3. 每个 XeLaTeX 目录 fixture 至少编译两遍，保留 `.aux/.toc/.log` 作为语义基准；记录每条目录项的 level、indent、numwidth、页码和标题文字。版面比较同时记录文本框坐标、基线、断行位置和页码，不只比较整页像素。
4. 建立浏览器基线：单文件保存、工程保存、 untouched import、中文粘贴、表格加行、caption DOM 身份、表格选项卡展开状态。把 PR #50 原有测试全部列入回归集合。
5. 在测试文档中写入断言：标准类 `tocdepth` 默认分别为 article 3、book/report 2；`secnumdepth` 与 `tocdepth` 独立。默认 xeCJK 参数至少覆盖 `CJKecglue={~}`、`xCJKecglue=false`、`CJKspace=false`、`CJKmath=false`、`RubberPunctSkip=true`、`PunctStyle=quanjiao`、`AllowBreakBetweenPuncts=false`。

**验收**：基线测试能稳定重复运行；XeLaTeX 对照产物和浏览器产物均有机器可读坐标。记录当前失败项作为预期差异，但不得先修改实现让测试“变绿”。

## 步骤 2：把 ctex 声明识别与源码改写收敛为纯函数

**目标**：后续按钮、粘贴、导出和排版共用同一个事实来源，消除“按钮亮着但最终源码没有 ctex”或“文档类已是 ctex 却删不掉”的漂移。

**允许修改范围**：`apps/web/latex/packages.mjs`；新增 `apps/web/latex/ctex-source.mjs` 和对应单元测试。不得修改 UI、保存流程或排版。

**最小修改方式**：

```diff
-// 各调用方分别用窄正则寻找 \usepackage{ctex}
+export function analyzeCtexSource(source) {
+  // 返回 enabled、className、packageDeclaration、packageListIndex、
+  // optionStart/End、ownerRange、eol、indent、hasOtherCjkProvider。
+}
+export function setCtexEnabled(source, enabled) { /* 保留其余源码 */ }
+export function hasHanDocumentText(source) { /* 排除注释，计入正文和 preamble 参数 */ }
```

1. `usesCtex(preamble)` 改为调用 `analyzeCtexSource`，完整支持 `ctexart/ctexrep/ctexbook`、`\usepackage`/`\RequirePackage`、可选项、花括号内包列表中的 ctex、空白和换行；注释里的声明不算。继续把已有 `xeCJK` 识别为“已有 CJK provider”，避免导出时重复注入 ctex。
2. `setCtexEnabled(true)`：已有 ctex 文档类或包声明时只做必要的规范化，不重复添加；否则在最后一个现有 `\usepackage` 后插入 `\usepackage[UTF8]{ctex}`，没有包声明时放在 `\documentclass` 后。保留原 EOL、缩进、其他包及选项。
3. `setCtexEnabled(false)`：标准类下只删除 ctex 本身；若位于包列表，只移除该列表项并清理对应逗号。若当前为 `ctexart/ctexrep/ctexbook`，分别转换为 `article/report/book`，保留 class options；若正文还有 Han，调用方必须拒绝进入此函数。
4. 纯函数不得擅自删除 `xeCJK`、其他包、注释或用户自定义命令。工程 include 片段返回声明所属的 main-file owner，而不是把 `\usepackage` 写进子文件。
5. 添加 round-trip 测试：重复开启两次与开启一次相同；关闭后再开启不丢其他文本；CRLF/LF、注释、包列表、多声明、ctex 文档类均有覆盖。

**验收**：所有现有 `usesCtex` 调用语义不变或更完整；源码改写除目标范围外逐字节一致，重复操作幂等。

## 步骤 3：加入默认点亮的 Enable ctex 控件及默认声明

**目标**：新文档默认启用 ctex；粘贴或导入外部 LaTeX 后，按钮状态由实际源码派生；用户可显式切换，含中文时禁止关闭。

**允许修改范围**：`apps/web/src/editor/default-document.mjs`、`apps/web/src/main.js`、`apps/web/src/ui/shortcut-priority.mjs` 同目录下新增 `enable-ctex.mjs`、`apps/web/pages.css`、语言资源。复用步骤 2 的纯函数，不改导出逻辑。

**最小修改方式**：

```diff
 // default-document.mjs
 '\\usepackage{amsmath}',
+'\\usepackage[UTF8]{ctex}',
 '\\usepackage{indentfirst}',
```

1. 新控件返回 `{button, refresh, relocalize, destroy}`，生命周期仿照 Shortcut priority，但不修改快捷键逻辑。按钮文本为 `Enable ctex`，用 `aria-pressed`、`data-active` 和既有点亮样式表达状态。
2. 在 `installShortcutPriority(...)` 之后、`installNativeTexPreview(...)` 之前安装，并指定 `before:modes`。这样完整底栏顺序为 **Shortcut priority 按钮 → Shortcut priority 动态消息 → Enable ctex → TeX preview → modes**，严格满足“Shortcut priority 右侧”。
3. `refresh()` 每次读取当前有效 preamble/源码，不保存独立布尔值。粘贴、撤销、源码编辑、工程切换和 `applyPageSetup()` 后均刷新。
4. 点击关闭时先检查去掉注释后的正文、标题、图表文字及 preamble 参数是否含 Han；若有 Han，直接返回，不修改源码、不弹错误框、不改变 `aria-pressed`。无中文时调用 `setCtexEnabled(false)`；开启时调用 `setCtexEnabled(true)`。
5. 富文本模式复用现有 preamble 更新入口，保证一次撤销可恢复，且不重载正文；源码模式只替换对应文本范围。工程文档把修改路由到声明所属的 main file。
6. 默认声明与默认按钮同步测试；英语界面仍保留按钮名 `Enable ctex`，中文界面可显示“启用 ctex”，但 aria 标签保留英文标识便于自动化。

**验收**：默认文档同时有点亮按钮和 `\usepackage[UTF8]{ctex}`；粘贴各种 ctex 声明能点亮；普通英文文档关闭后无声明；任一中文汉字存在时，试图关闭完全无响应；连续撤销/重做不漂移。

## 步骤 4：统一保存前补声明，并加入中文自动声明 HTML 提示窗

**目标**：英文 ctex 状态输入中文后，在任何保存/导出入口都先出现指定提示，确认后自动写入声明；实际写出的字节必须包含声明，untouched import 和工程保存也不例外。

**允许修改范围**：`apps/web/src/main.js`、`apps/web/src/editor/dialog.js`、`apps/web/src/project/explorer.js`、步骤 2 的 `ctex-source.mjs`、保存链测试。不得修改 TikZ 窗口逻辑。

**最小修改方式**：

```diff
-function prepareExplicitSave({notify=true}={}) {
+async function prepareExplicitSave({notify=true}={}) {
   ...
-  return snapshot;
+  return await ensureCtexBeforeSave(snapshot, {notify});
 }

 // project/explorer.js
-const snapshot=sessions.prepareSave();
+const snapshot=await sessions.prepareSave();
```

1. 在 `dialog.js` 增加轻量 `noticeDialog({title,confirm})`，复用 `.editor-dialog-backdrop`、`.editor-dialog`、焦点圈定和关闭清理，只提供一个确认按钮；不得使用浏览器原生 `alert/confirm`。视觉与 TikZ 未保存退出窗口一致，但不复用其二选一语义。
2. 提示标题/正文必须原样显示：**“检测到您输入了中文，在保存时为您自动加入ctex声明”**。Enter、确认按钮和 Escape 均只表示“已知悉并继续”，随后写入声明并继续本次保存。
3. `ensureCtexBeforeSave` 对**最终待写源码**运行，而不是只检查 `documentParts`。仅当最终文本含 Han、当前不是 ctex 文档类、没有 ctex/xeCJK provider 时提示并注入；已有点亮状态不提示，纯英文不提示。
4. `source()` 中 `untouched` 分支仍保留原始导入保真，但保存前必须对返回的 `importedSource` 再执行同一纯函数。最终 snapshot 的 `text`、`layoutPreamble`、文件内容和导出文本同步更新，禁止出现“提示过了但仍保存旧字符串”。
5. 所有调用 `prepareExplicitSave()`/`sessions.prepareSave()` 的入口都等待 Promise，包括下载、显式保存和工程 `save()`。用户连续点击保存时复用同一个 pending 操作，不能叠多个窗口或重复声明。
6. 多文件工程以 main file 的有效 preamble 判断；include 子文件含中文而 main file 未启用时，把声明加入 main file，并把 main file 纳入本次待写集合。
7. Native TeX preview 复用同一“最终文本补声明”纯函数以保证渲染一致，但预览不是显式保存，不弹保存提示。

**验收**：模拟 `sourceView.flush` 同步、异步确认和关闭窗口，所有出口均先等待再写出； untouched import、富文本导出、单文件和工程导出均通过；提示只出现一次，最终源码恰有一个有效 ctex 声明。

## 步骤 5：建立统一 Chinese profile，修正名称与 caption 语言判定

**目标**：把 ctex 文档类、标准类加载 ctex、`scheme` 和 `\ctexset` 收敛成同一份只读配置，后续章节、目录、字号和标点都从这里读取。

**允许修改范围**：新增 `apps/web/latex/chinese-profile.mjs`；最小修改 `apps/web/latex/packages.mjs`、`apps/web/latex/counter-profile.mjs`、`apps/web/src/main.js`、`apps/web/src/editor/image-node.js`、`apps/web/src/editor/paper-behavior.js` 中的名称读取。不得改段落 token 或分页。

**最小修改方式**：

1. 新建 `resolveChineseProfile({className,preamble})`，返回 `{enabled,scheme,heading,names,part,chapter,sections,zihao,linespread,autoindent,linestretch,punct,space,fontset}`。解析顺序固定为：标准类默认值 → ctex 默认值 → documentclass/package options → 按源码顺序出现的 `\ctexset` → 显式名称重定义；后者覆盖前者。
2. 中文方案名称至少完整包含：`contentsname=目录`、`listfigurename=插图`、`listtablename=表格`、`figurename=图`、`tablename=表`、`abstractname=摘要`、`indexname=索引`、`bibname/refname=参考文献`、`appendixname=附录`、`proofname=证明`。`part/name={第,部分}`、`chapter/name={第,章}` 存为二元组，不拼成固定字符串后丢失用户覆盖。
3. `scheme=plain` 不再因为“用了 ctex”就强制中文 caption；`scheme=chinese` 才采用中文默认名称，显式 `\renewcommand` 或 `\ctexset` 覆盖时采用用户文字。
4. 用统一 profile 替换 `applyPageSetup()` 中只匹配 `\usepackage{ctex}` 的窄正则；页面设置 `data-ctex-enabled`、`data-ctex-scheme`、`data-caption-language` 和所需名称数据。figure/table caption、ref/autoref、proof、摘要、目录均不得各自再猜语言。
5. 保留 caption separator、编号格式等现有结构；本步只改名称来源，若对照测试发现分隔符差异，记录到后续对应组件修复，不顺手改表格布局。

**验收**：六种文档类在相同 package/class 语义下得到相同 profile；`scheme=plain`、包列表加载 ctex、注释中的假声明、多个 `\ctexset` 和用户重定义均有单元测试。

## 步骤 6：统一标准类与 ctex 类的字号、行距、缩进和页式

**目标**：`article+\usepackage{ctex}` 与 `ctexart` 一致，`book/report` 与 `ctexbook/ctexrep` 一致；消除当前仅 `ctexart` 特判造成的分叉。

**允许修改范围**：`apps/web/latex/typeset-layout.mjs`、`apps/web/src/ui/style-presets.mjs`、`apps/web/pages.css` 中中文 profile 的 CSS 变量；必要时仅在 `typeset-pagination.js` 读取已解析 pageStyle，不重排算法。

**最小修改方式**：

```diff
-if (className === 'ctexart') { /* 一套中文默认值 */ }
+const chinese=resolveChineseProfile({className,preamble});
+if (chinese.enabled) applyChineseLayoutProfile(layout,chinese);
```

1. 类归一化同时保留 `rawClassName` 和 `baseClassName`；补齐 `ctexart→article`、`ctexbook→book`、`ctexrep→report`。不得再用归一化后的名字丢失 ctex 语义。
2. `scheme=chinese` 且用户未显式设置时采用 ctex 默认 `zihao=5`、`linespread=1.3`、`autoindent=true`、`pagestyle=headings`、`today=small`。五号字为 **10.5pt**；其默认行距应为 `10.5pt × 1.2 × 1.3 = 16.38pt`，不是把 15.75pt 再乘 1.3，也不能把 linespread 错称为 1.3 倍字体大小。
3. 用 ctex 字号表实现 `zihao=5/-4/.../false`，并正确处理标准类 10/11/12pt、显式 `\linespread`、`\fontsize` 和 `\baselineskip` 的优先级。所有值以 XeLaTeX `.log`/PDF 实测校验，不硬编码未经核对的表。
4. `autoindent=true` 的首行缩进为 **`2\ccwd`**，随字号和 `\ziju` 更新，不是普通 article 的固定 15/17/18pt。`autoindent=false` 为 0；标题后的首段由 `afterindent` 单独决定。
5. `pagestyle=headings` 与用户后续 `\pagestyle` 按源码顺序覆盖；book/report 的章首页 plain、empty、front/main/back matter 留到步骤 10 完整验收，本步只提供统一变量。

**验收**：六类文档的 font-size、line-height、首行缩进和页式与 XeLaTeX 数值一致；修改 `zihao`、`\ccwd`、`\ziju` 后缩进同步变化；普通未加载 ctex 的文档像素不变。

## 步骤 7：重建章节编号模型，加入 part、中文数字和独立 tocdepth

**目标**：标题编号既服务正文，也服务目录和页眉；避免正文显示“第一章”而目录仍显示“Chapter 1”，并修复当前 part 不在统一 outline 中的问题。

**允许修改范围**：`apps/web/latex/heading-numbering.mjs`、`apps/web/latex/counter-profile.mjs`、中文数字格式化的小模块及测试。不得修改 TOC DOM 或分页。

**最小修改方式**：

1. outline 项统一保留 `{command,depth,number,numberParts,text,shortTitle,position,numbered,appendix,matter,counters,afterIndent}`。深度采用 LaTeX 语义：part=-1、chapter=0、section=1、subsection=2、subsubsection=3、paragraph=4、subparagraph=5。
2. `part` 进入统一遍历，但其计数和 chapter 重置规则严格按标准类源码，不沿用任何未经对照的“part 必然重置 chapter”假设。星号标题不增加计数、不自动进入目录，但仍可供页眉/显式 `\addcontentsline` 使用。
3. 增加 `tocdepth` 状态：article 默认 3，book/report 默认 2；它只控制目录过滤。`secnumdepth` 继续只控制编号，不能相互代替。遍历中识别 `\setcounter{tocdepth}{...}` 等已有计数器操作。
4. 实现 ctex/zhnumber 所需中文数字格式，至少覆盖 0、个位、10、11、20、21、99、100、101、110、999、千位及更大的合法计数器，支持 `\chinese{part}`、`\chinese{chapter}` 和用户 `\ctexset .../number=...`。不要只写“一、二、三”查表。
5. `chapter/name={第,章}`、`aftername=\quad` 分开存，输出结构为 `name[0] + formattedNumber + name[1]`，aftername 只出现在标题编号与标题文字之间。附录继续使用 ctex 的附录名称和对应 Alph 编号规则。
6. 支持 declarative `\ctexset` 键：name、number、format、nameformat、numberformat、titleformat、aftername、beforeskip、afterskip、indent、afterindent、hang/runin；不执行任意 TeX 宏。未知宏保留在源码中，测试中明确标记，不得静默当成默认值。

**验收**：正文 outline 的编号、短标题、matter、深度和位置与 XeLaTeX `.toc` 一致；`secnumdepth=-2,tocdepth=3` 可得到“正文无编号但目录按规则收录”的独立行为。

## 步骤 8：按 article 的中文标题规则渲染 part/section 及首段缩进

**目标**：对齐 `ctexart` 和 `article+ctex` 的中文标题，而不改变普通英文 article。

**允许修改范围**：`apps/web/src/ui/style-presets.mjs`、`apps/web/src/editor/paper-behavior.js` 的 heading decoration、`apps/web/pages.css` 的标题规则、`apps/web/latex/chinese-profile.mjs` 的标题样式解析。不得改目录和表格。

**最小修改方式**：

1. 给标题 DOM 写入稳定的 `data-heading-command`、`data-heading-position`、`data-heading-numbered`、`data-after-indent` 和已解析样式变量；编号只从步骤 7 的 outline 获取，不再由 CSS counter 独立维护一套。
2. `scheme=chinese, heading=true` 下，article section 使用中文方案的居中、加粗、对应字号及 `aftername=\quad`；subsection/subsubsection 保持各自对齐方式，但应用 `afterindent=true`。section 的 before/afterskip、indent、hang/runin 使用 profile 值，而不是全局 h2 固定 margin。
3. article part 的中文编号采用 `\chinese{part}`，标题为 `\Large\bfseries\centering`，name 与标题之间的 aftername 为 `\quad`。plain scheme 保持标准类的分行/间距语义。
4. 用户 `format/nameformat/numberformat/titleformat` 中已支持的字体尺寸、粗细、对齐命令映射为 CSS 变量；afterskip 正负分别对应独立行标题和 run-in 标题，不用 margin 猜测。
5. `afterindent=true/false` 只修改紧随标题首段的缩进标志，交给既有段落布局读取；不得用 `h2 + p` 的全局选择器覆盖显式 `\noindent` 或 `\indent`。

**验收**：中文/英文、星号/非星号、part/section/subsection/subsubsection、用户 aftername 和 afterindent 与 XeLaTeX 对照；普通英文 article 基线无变化。

## 步骤 9：对齐 book/report 的中文 chapter/part、matter 与页式

**目标**：`ctexbook/ctexrep` 真正走 book/report 排版分支，中文 chapter/part 的名称、编号、居中、首段缩进和页眉与 XeLaTeX 一致。

**允许修改范围**：`apps/web/latex/typeset-layout.mjs`、`apps/web/latex/counter-profile.mjs`、`apps/web/src/ui/style-presets.mjs`、`apps/web/src/editor/page-furniture.mjs`、`apps/web/pages.css`；仅在读取既有分页状态时最小触及 `apps/web/src/typesetting/typeset-pagination.js`。不得改表格、caption widget 或段落求解器。

**最小修改方式**：

1. 页面根节点使用归一化后的 `data-document-class=book/report`，同时保留 `data-raw-document-class=ctexbook/ctexrep`，使现有 openright/openany、oneside/twoside、matter 和章节规则对 ctex 类同样生效。
2. 中文 book/report chapter 使用 `\chinese{chapter}`、`name={第,章}`、`\huge\bfseries\centering`、`aftername=\quad`、`afterindent=true`。中文方案中编号与标题按 ctex 同行格式渲染；plain 方案保留标准类 chapter label 独立成行的格式。part 同理使用中文编号和名称。
3. 把 chapter label 的 CSS `::before` 改为由真实 outline 数据提供内容，避免 CSS counter、正文编号和目录编号三套状态。aftername 用可测量宽度，不用恰好等于某字号的固定 px。
4. `frontmatter/mainmatter/backmatter` 继续控制 Roman/Arabic 页码和章节编号；附录名称、附录字母编号及页眉 mark 全部读取 Chinese profile。章首页 plain、其余 headings、empty 等页式按 XeLaTeX 对照，不为“修复中文”改变 openany/openright 的既有空白页语义。
5. 页眉中的 `Chapter 1`、`Appendix A` 改为同一 numberParts/name 数据源；用户重定义 `\chaptername`、`\appendixname` 或 `\ctexset` 后同步更新。

**验收**：六种 chaptered 组合、front/main/back matter、appendix、openright/openany、one/twoside 的标题和页眉与 XeLaTeX 一致；目录尚未改渲染前，其数据已能取得正确 chapter/part 编号。

## 步骤 10：补齐摘要、证明、列表名称及标题页相关中文名称

**目标**：消除正文环境中仍硬编码英文的可见差异，同时保持标准文档类结构。

**允许修改范围**：`apps/web/src/editor/paper-behavior.js` 的环境 decoration、`apps/web/pages.css` 的 abstract/proof 样式、`apps/web/latex/chinese-profile.mjs`、相关测试。不得修改通用列表分页或表格。

**最小修改方式**：

1. article/book/report 的 `abstract` 按标准类显示独立摘要标题；中文方案使用“摘要”，plain 或用户重定义时使用对应 `\abstractname`。标题的粗细、居中、上下间距与标准类 `\section*`/titlepage 分支对照，不把摘要仅渲染成无标题 blockquote。
2. `proof` 名称读取 `proofname`，中文默认“证明”；保留 QED、斜体/缩进等既有逻辑，只替换名称来源。
3. 为 LoF、LoT、index、参考文献和附录保留正确名称数据，即使当前 Atom NodeView 分批接入，也不得由 TOC 组件硬编码另一份字符串。
4. titlepage 与非 titlepage 的 abstract 按文档类选项选择对应结构；中文只改变 profile 规定的名称和标题样式，不擅自改变分页。

**验收**：摘要/证明在六类文档和两种 scheme 下文字、位置与 XeLaTeX 对照一致；用户 `\renewcommand{\abstractname}{...}` 能覆盖默认值。

## 步骤 11：先重建 TOC 数据模型和页码定位，不动目录外观

**目标**：目录项具备标准 LaTeX 语义，过滤后页码仍指向正确标题；彻底移除 `headingElements[rowIndex]` 这种依赖渲染顺序的映射。

**允许修改范围**：`apps/web/src/editor/references.js` 的数据收集部分、`apps/web/latex/heading-numbering.mjs`、可新增 `apps/web/latex/toc-model.mjs`、标题 DOM 的 `data-heading-position`。本步不改 CSS 和分页算法。

**最小修改方式**：

```diff
-const headingElements=[...editor.view.dom.querySelectorAll('h1,h2,h3')];
-const node=headingElements[rowIndex];
+const page=pageIndexAtSourcePosition(item.position);
+// item.position 来自同一份 outline；显式 addcontentsline 有自己的锚点 position。
```

1. 新建 `buildTocModel(doc,context)`，先按当前 `tocdepth` 过滤非星号自动目录项，再按源码顺序加入显式 `\addcontentsline{toc}{level}{text}`；星号标题不自动加入，但有显式 addcontentsline 时必须加入。保留短标题作为目录文字，长标题留在正文。
2. part/chapter/section/subsection/subsubsection/paragraph/subparagraph 均有 command 和 depth；front/main/back matter、appendix、numbered、numberParts、formatting 数据完整保留。无法支持的 `\addtocontents` 原样保留源码并给测试诊断，不得误当普通标题。
3. 页码定位按 `item.position` 找 `editor.view.dom` 中对应 `data-heading-position` 的节点，再取 `closest('[data-page-index]')`。显式目录指令用其源码锚点对应的最近页面节点。找不到时返回未解析状态并触发重测，不得退回 rowIndex。
4. 分页后、字体加载后、标题修改后只让 TOC 的 page-number 数据失效；不要重建整个正文。TOC 自己出现在前面导致页码变化时，沿用现有重测流程直到稳定，并设置与 XeLaTeX 多遍编译类似的最大轮次诊断。
5. 单测覆盖：tocdepth 过滤前后标题数量不同、隐藏 part/chapter、星号标题、短标题、appendix、显式 addcontentsline、跨页和目录自身占多页。

**验收**：随机插入/删除任意级别标题后，每项页码仍等于目标标题所在页；过滤不会让后续页码整体错一位；目录模型与 XeLaTeX `.toc` 逐项一致。

## 步骤 12：按标准类参数实现 TOC 排版，part/chapter 使用独立规则

**目标**：把当前统一 flex 点线行改为标准 `\@dottedtocline` 的缩进、编号盒、点线、页码和换行语义；中文目录标题和中文编号来自统一 profile。

**允许修改范围**：`apps/web/src/editor/references.js` 的 TOC NodeView、`apps/web/pages.css` 的 `.toc-*` 规则、TOC 测试。不得改正文标题、表格和分页算法。

**最小修改方式**：

1. 全局变量使用标准值：`--toc-pnumwidth:1.55em`、`--toc-tocrmarg:2.55em`、`--toc-dotsep:.25em`（LaTeX `\@dotsep=4.5` 的 mu 换算）。页码右对齐，编号盒内标题左对齐，页码区和文字区间保留 `tocrmarg-pnumwidth` 的空间。
2. 普通 dotted entries 使用统一 DOM：`number box + minmax(0,1fr) 的标题/leader 区 + page box`。用 CSS grid/内部 flex 实现悬挂缩进；长标题换行后，后续行从标题文字边界开始，不能钻到编号盒下，页码不随 flex 挤压漂移。
3. 点线只占据标题最后一个基线后的剩余空间，用固定 dotsep 的背景重复或专用 leader 元素；不能用一个随字体变化的 `'......'` 字符串。页码过宽、标题过长和零剩余空间时按标准规则换行，不允许横向溢出。
4. 参数表直接编码标准类定义并测试，**article 与 book/report 不得共用一套级别参数**：
   - article：subsection 为 `1.5em/2.3em`，subsubsection 为 `3.8em/3.2em`，paragraph 为 `7.0em/4.1em`，subparagraph 为 `10em/5em`；
   - book/report：section 为 `1.5em/2.3em`，subsection 为 `3.8em/3.2em`，subsubsection 为 `7.0em/4.1em`，paragraph 为 `10em/5em`，subparagraph 为 `12em/6em`；
   - 每组数值均为 `indent/numwidth`。若目标 latex2e 版本的固定宏定义不同，以步骤 1 固定版本源码和实测为准，不混用网页教程数值。通过 level 数据属性设置，不再使用 `(level-1)+'em'`。
5. **article section 也是独立规则**：上方 `1.0em plus 1pt`、粗体、约 `1.5em` 的编号/悬挂宽度、无点线，不能当作普通 dotted entry。book/report chapter 使用 `1em` 左缩进、`1.5em` 编号盒、粗体、上方间距、无点线；part 使用独立的粗体、间距、页码盒临时宽度和无点线规则。三者都绝不能进入普通 dotted-entry 分支。
6. 目录标题在 article 中按 section*、book/report 中按 chapter* 排版；中文 scheme 使用“目录”和相应中文标题格式。目录本身默认不把自己加入目录。
7. TOC 更新保留滚动位置和 focus；只刷新变化的条目和页码，避免每次测量都销毁整个 NodeView。

**验收**：逐级目录、长编号、长标题、多页目录、part/chapter、中文/英文 scheme 的缩进、编号宽、点距、页码和换行与 XeLaTeX 坐标对照；步骤 11 的页码映射测试继续通过。

## 步骤 13：把 XeTeX/xeCJK 字符类别与标点集合建成独立数据层

**目标**：用明确的字符类别替换目前少量 Script 正则和一行标点列表，为 glue、禁则、标点压缩提供同一分类依据。

**允许修改范围**：新增 `apps/web/src/typesetting/cjk-characters.mjs` 及生成/测试文件；最小修改 `paragraph-layout.js` 只接入分类查询。不得改 optimum-fit 和分页。

**最小修改方式**：

1. 按 Unicode code point 区间生成 `DefaultCJK`、`KaiMingPunct`、`LongPunct`、`NoBreakLongPunct`、`MiddlePunct`、opening/closing、半角/全角和空白类别。数据需有 Unicode 版本、xeCJK 版本和来源注释，运行时不联网查询。
2. Han/Hiragana/Katakana/Hangul 只是脚本属性，不能单独承担 xeCJK 字符类；扩展字符、CJK 标点、全角符号、组合附加符号和 IVS 要按 xeCJK 区间及实测补全。未分配到 CJK 类的普通 Unicode 字符保持非 CJK，不得用“所有非 ASCII”粗略处理。
3. 提供 `classifyCjk(codePoint)`、`isOpening/isClosing`、`isLongPunct/isMiddlePunct` 等 O(1) 或区间二分查询；迭代文本时按 code point，不按 UTF-16 code unit。
4. `paragraph-layout.js` 先只替换现有 `cjk/opening/closing` 查询，保留其他行为。增加分类快照测试，尤其是 `、。，．？！：；）］｝〉》」』】”’…—·「『【（《`、CJK Extension B 代理对和半角标点。
5. 为 `\xeCJKDeclareCharClass`、`\xeCJKResetPunctClass` 等声明预留解析接口；本步只支持静态默认集合，用户自定义集合在步骤 18 与标点配置一起接入。

**验收**：默认字符集合与固定 xeCJK 版本的区间/抽样完全一致；现有英文和数学 token 不变，除分类错误修复外无额外间距变化。

## 步骤 14：把 CJK 配置从两个布尔值改成可求值参数

**目标**：删除“非 quanjiao/自定义 glue/非 FandolSong 就绕过 TeX 优化”的入口条件，让所有配置进入同一 token 流。

**允许修改范围**：`apps/web/src/typesetting/paragraph-parameters.mjs`、`apps/web/src/typesetting/paragraph-layout.js` 的 options 组装、`apps/web/latex/chinese-profile.mjs`。不得改断行算法。

**最小修改方式**：

```diff
-const cjkCustomGlue=/\b(?:CJKglue|CJKecglue)\s*=|\\CJKset(?:ec)?glue\b/.test(text);
-if (nonDefaultCjk) { if(active.length)consume(estimate()); return false; }
+const cjkOptions=resolveCjkOptions(text,layoutProfile);
+// 所有样式均生成 box/glue/kern/penalty，再交给同一个 optimum-fit。
```

1. options 至少包含 `enabled, punctStyle, cjkGlue, cjkEcGlue, xCJKecGlue, cjkSpace, cjkMath, rubberPunctSkip, checkSingle, checkFullRight, allowBreakBetweenPuncts, linestretch, ccwd, ziju, punctOverrides`。
2. 支持 xeCJK 默认：`CJKecglue={~}`、`xCJKecglue=false`、`CJKspace=false`、`CJKmath=false`、`RubberPunctSkip=true`、`PunctStyle=quanjiao`、`CheckSingle=false`、`CheckFullRight=false`、`AllowBreakBetweenPuncts=false`。
3. 解析 `\xeCJKsetup`、相关 ctex option、`\CJKsetecglue`、`\setCJK...` 已支持的声明，并保留源码优先级。自然宽、stretch、shrink 均保存为可随 baseline/ccwd 求值的表达式，不能只返回“用户自定义过”的布尔值。
4. 移除非默认配置绕行后，未知配置也必须走保守、可断行的 token 流并输出诊断，禁止回退到浏览器贪心 `consume(estimate())` 作为最终排版。
5. 参数单元测试覆盖默认值、覆盖值、多次设置最后生效、注释不生效、非法值报错及普通英文文档零开销。

**验收**：六种标点样式和自定义 glue 均进入 optimum-fit；不再存在整段 CJK 旁路；默认英文 fixture 的 token 序列和页面完全不变。

## 步骤 15：实现 ctex/xeCJK 的真实 CJK glue 与中西文 glue 求值

**目标**：CJK 间、汉字与西文/数学间的自然宽度、stretch、shrink 与 XeLaTeX 一致，不再固定使用 `baseline*.08` 或空格宽度的经验分数。

**允许修改范围**：`apps/web/src/typesetting/paragraph-layout.js` 的 CJK token 生成、`paragraph-parameters.mjs`、可新增 `cjk-glue.mjs` 和测试。不得改 `optimum-paragraph.mjs`。

**最小修改方式**：

1. CJK–CJK 默认 glue 使用 ctex 的 `linestretch` 算法：默认 `linestretch=1\ccwd`，根据当前 `linewidth`、`ccwd` 和 ctex 的截断除法求一行汉字数及每个 glue 的 stretch。自然宽、stretch、shrink 随 `\ziju` 改变；仅当 `linestretch=maxdimen` 且用户未改 glue 时才回退到 `0pt plus .08\baselineskip`。
2. CJK–非 CJK 默认 `CJKecglue={~}`：按 xeCJK 对 `~` 的实际语义生成相应 glue，不简单复用普通空格字符的 advance，也不凭经验设置 `space/2`、`space/3`。`xCJKecglue=true` 时在数学/边界等额外位置按 xeCJK 规则加入，false 时不加。
3. `CJKspace=false` 时忽略 CJK 间源空格，true 时保留其规定空白；`space=auto/true/false` 与显式 `~`、`\ `、`\quad` 等命令分开处理，显式 TeX 空白不得被“去中文空格”规则吞掉。
4. 字体度量来自当前实际 CJK/Latin 字体和 font feature，而不是 DOM 估算值。glue 用文本排版单位表示，测量缓存以字体、字号、feature、ccwd、linewidth、linestretch 为 key。
5. 对 `\ziju`、不同 line width、不同字号和自定义 `\CJKglue/\CJKsetecglue` 建立数值单测，断言自然宽、最小/最大可伸缩值，而不只截图。

**验收**：短行、满行、需要 stretch/shrink 的行与 XeLaTeX 断行和字距一致；ctex 默认与 xeCJK-only 回退场景分别通过；不再出现固定 0.08 baseline 的通用分支。

## 步骤 16：接入所有段落路径并删除重复的 CSS/Decoration 间距

**目标**：正文、标题、摘要、列表、caption、引用和表格单元格共享同一 CJK token 规则；中西文间距只加一次。

**允许修改范围**：`apps/web/src/typesetting/paragraph-layout.js` 的调用接入、`apps/web/src/editor/paper-behavior.js` 中旧 `cjkLatinSpacing`、`apps/web/pages.css` 中 `.cjk-latin` 与 `.math-cjk-before/.math-cjk-after`。不得改表格结构或 optimum-fit。

**最小修改方式**：

1. 清点所有调用段落布局的路径，将 resolved CJK options 随文本样式传入；标题和 caption 不得因使用另一字号而退回固定 glue。表格单元格只读取相同文本参数，不改行高、列宽或加行命令。
2. 删除或停用旧 `cjkLatinSpacing(doc)` 装饰及其负/正 margin 补偿，删除 `.cjk-latin`、`.math-cjk-before/.math-cjk-after` 对已由 token glue 处理位置的二次间距。保留只负责其他非 CJK 用途的 CSS，但用选择器和测试证明没有重复。
3. 数学前后依据 `CJKmath`、`xCJKecglue` 和边界类别生成 token；不能既插入 decoration margin 又插入 glue。
4. 富文本 NodeView、原子节点、inline math、链接和不同 marks 的边界必须输出可测试的 token 序列。隐藏源码、装饰性 caption label 等非正文文本不能错误参与相邻字符分类。

**验收**：对“中文ABC中文”“中文 $x$ 中文”“中文**ABC**中文”等 fixture，token 中恰有一个目标 glue，浏览器计算间距等于 token 求值；所有段落路径与 XeLaTeX 对照，无重复空白。

## 步骤 17：按 xeCJK 标点样式计算宽度、边界和 pair kerning

**目标**：用字体实际 glyph advance/sidebearing 和标点模板实现 quanjiao、banjiao、kaiming、hangmobanjiao、plain、CCT，不再只对 FandolSong 默认样式有效。

**允许修改范围**：`apps/web/src/typesetting/fandol-punctuation.mjs`、`fandol-pairs.mjs`、`paragraph-layout.js` 的 punctuation token、可新增 `cjk-punctuation.mjs`。保留现有数据文件，禁止重写 optimum-fit。

**最小修改方式**：

1. 建立 punctuation template 字段：`PunctWidth`、`PunctBoundWidth`、`fixed-punct-ratio`、`mixed-punct-ratio`、`kerning-total-ratio`、`enabled-kerning`、`enabled-left-right-kerning`、`optimize-kerning`、`RubberPunctSkip`、`AllowBreakBetweenPuncts`。
2. 默认别名和值与 xeCJK 对齐：`halfwidth=banjiao`、`fullwidth=quanjiao`、`mixedwidth=kaiming`、`marginkerning=hangmobanjiao`。quanjiao 默认优化 kerning 且不启用左右 kerning；hangmobanjiao 不启用普通 kerning；banjiao 的 fixed/kerning-total ratio 为 .5；kaiming 的 fixed=.5、mixed=1、kerning-total=.5；CCT 的 fixed=.7、kerning-total=.6；plain 的 margin/offset/glue/bound 均为零。
3. 保留 Fandol regular/bold sidebearing 和约 86KB pair 数据作为已校准字体度量，不再把它们当标点规则本身。其他 CJK 字体使用实际 glyph metrics 和相同模板计算；缺少校准 pair 时按 xeCJK 通用规则退化，不能绕过 TeX 优化。
4. 将标点宽度、左/右 bound、相邻标点 kern 分别表示为 box/kern/glue；行首/行尾允许负 kern 时下界仍由现有求解器保护。视觉 decoration 若仍需负 margin，必须直接消费同一计算结果，不能再次估算。
5. 支持 `\xeCJKsetup` 的 PunctStyle、PunctWidth、PunctBoundWidth、RubberPunctSkip 等覆盖，以及 KaiMingPunct/LongPunct/MiddlePunct 的分类差异。

**验收**：六种样式 × regular/bold × 至少两种 CJK 字体 × 相邻标点组合与 XeLaTeX 的宽度、行首/行尾位置和断行一致；plain 样式不出现残留 Fandol 压缩。

## 步骤 18：用 penalty 实现中文禁则、标点断行和 CheckSingle/CheckFullRight

**目标**：行首行尾禁则和特殊标点断行由 token/penalty 决定，与 XeTeX 的 inter-char token 注入结果一致，不靠 CSS 隐藏溢出。

**允许修改范围**：`apps/web/src/typesetting/paragraph-layout.js`、`cjk-characters.mjs`、`cjk-punctuation.mjs`、对应测试。原则上不得修改 `optimum-paragraph.mjs`；只有差异测试证明已有 box/glue/penalty 求解语义本身错误时，才允许单独修复该错误并补通用求解器单测，不得借机重写。

**最小修改方式**：

1. closing punctuation 前、opening punctuation 后以及 xeCJK 禁止断开的组合之间插入 `penalty=10000` 或等价不可断连接；普通 CJK 字符间保留 glue 提供的合法断点。
2. 分别处理 LongPunct、NoBreakLongPunct、MiddlePunct 和 KaiMingPunct，不能用一个 closing/opening 正则推导所有禁则。`AllowBreakBetweenPuncts=true` 只放开 xeCJK 规定的相邻标点断点，不得放开 opening 后或 closing 前的绝对禁则。
3. `CheckSingle=true` 按 xeCJK 规则为段末孤立汉字增加约束，检查两字词、标点在末行、显式 penalty 和最后一段等边界；`CheckFullRight=true` 按其实现处理满行右侧标点，不把二者合并成“禁止单字行”的近似规则。
4. 显式 `\linebreak`、`\nolinebreak`、`\penalty`、`\allowbreak` 和 `\mbox` 优先级高于自动 CJK 规则。不可断 mbox 仍作为单一 box，不在内部插入 CJK glue。
5. `RubberPunctSkip` 只影响标点 glue 的伸缩，不得顺便改变禁则。对标点位于行首、行尾、段首、段末和连续标点建立 token 级断言。

**验收**：所有禁则 fixture 与 XeLaTeX 断行完全一致；求解器无可行解时的 emergency pass 行为保持原有三趟策略，不能通过删除 penalty 或无限负缩进“修好”。

## 步骤 19：补齐 inline node、数学、边界 class 和用户字符集合语义

**目标**：XeTeX 的 class boundary 在链接、格式切换、数学、盒子及 NodeView 两侧都有一致行为，用户 xeCJK 声明不会被静态分类覆盖。

**允许修改范围**：`apps/web/src/typesetting/paragraph-layout.js`、`paragraph-parameters.mjs`、`cjk-characters.mjs`、相关解析测试。不得修改数学渲染器或 TikZ。

**最小修改方式**：

1. 为每个文本边界生成 `{leftClass,rightClass,isBoundary}` 元数据；文本开头/结尾使用 boundary class，格式变化本身不凭空制造空白，inline math/atom 按其 xeCJK 类别参与前后 token 触发。
2. `CJKmath=false` 时不把数学内部当中文正文加 glue，但其与外部 CJK 的边界仍按 xeCJK 规则处理；`CJKmath=true` 仅开放 xeCJK 规定的数学内 CJK 行为。
3. `\xeCJKDeclareCharClass` 的 CJK/Boundary 等集合更新区间数据；`\xeCJKResetPunctClass` 后标点不再自动走标点模板。多个声明按源码顺序生效，区间并集/差集有单元测试。
4. inline link、strong/em、code、`\mbox`、`\hbox`、换行和显式空格逐项建立“左侧字符—节点—右侧字符”测试。代码/preformatted 环境不自动套用正文 CJK glue，除非 XeLaTeX 对照明确如此。
5. 性能上复用分类和 metrics 缓存，不因每个原子节点重建整段 Unicode 区间。

**验收**：边界 token 序列与 XeTeX inter-char 对照表一致；链接/数学/格式切换处的间距和断行与 XeLaTeX 一致，PR #50 数学和 CircuiTikZ 测试全部通过。

## 步骤 20：让 CJK 字体度量和 fontset 设置参与同一布局

**目标**：消除“只有 FandolSong 才走中文优化”的限制，正确支持 ctex fontset、`\setCJKmainfont`、粗体/斜体及字体加载后的稳定重测。

**允许修改范围**：`apps/web/latex/typeset-layout.mjs` 的字体读取、`apps/web/src/typesetting/paragraph-layout.js` 的 metrics 接口、`fandol-punctuation.mjs`、字体加载失效回调和测试。不得改字体无关的分页逻辑。

**最小修改方式**：

1. `fontset=fandol/windows/mac/ubuntu/none` 及显式 `\setCJKmainfont` 解析出实际 family、BoldFont、ItalicFont、BoldItalicFont 和 font features；Linux 无对应商业字体时按 ctex 的 fallback 规则处理，不静默用 Latin 字体测量汉字。
2. `document.fonts.load/ready` 后仅使受影响段落的 metrics 和标点 pair 缓存失效，再执行既有布局刷新。测量不能在字体未加载时永久缓存为 fallback 宽度。
3. Fandol sidebearing/pair 数据只绑定到对应字重和字体版本；其他字体由 font metrics 计算，不套用 Fandol 的负 margin。粗体中文使用真实粗体或 ctex 指定的 AutoFakeBold 参数，并明确区分。
4. `\ccwd`、字距、CJK glue 和标点宽度均随字体/字号/`\ziju` 更新；字体加载前后页码和目录页码必须重新稳定。
5. 无 ctex 的纯英文文档继续使用原 Latin 字体链，不触发 CJK 字体下载。

**验收**：Fandol 与至少一种额外开源 CJK 字体通过 XeLaTeX 对照；字体加载完成前后无持续跳动、无目录页码陈旧；`scheme=plain` 和 `fontset=none` 的用户字体设置不被覆盖。

## 步骤 21：只修 table caption widget 生命周期，消除加行时 glitch/闪现

**目标**：使用表格自带加号加行时，caption 保持同一 DOM、同一页面和同一位置；不重建整个 decoration、不触发陈旧异步测量。此问题不是重排问题。

**允许修改范围**：仅 `apps/web/src/editor/paper-behavior.js` 中 `tableCaptionWidget` 和 caption decoration plugin、必要的 caption 生命周期测试。**明确禁止修改** `typeset-pagination.js`、`paragraph-layout.js`、`optimum-paragraph.mjs`、表格行高、分页、表格列宽、`table-hover.js` 的加号/`setTextSelection()`/`addRowAfter()` 命令，禁止加入滚动补偿。

**最小修改方式**：

```diff
-decorations(state) { // 每次扫描并创建新 DOM，key 还含 position
-  ...
-  Decoration.widget(position,tableCaptionWidget(...),{
-    key:`table-caption-${position}-${number}-${caption}`
-  })
-}
+// plugin state：先 map 旧 DecorationSet；caption 签名没变就直接返回 mapped。
+// 只有 captionEnabled/caption/number/语言等输入变化的表格才更新 widget。
+// key 不含 position；用稳定语义键加同签名 occurrence，避免未编号重复标题冲突。
```

1. 把 widget DOM 和 `requestAnimationFrame` id 缓存在 plugin closure 中。`apply(tr,old)` 对 `docChanged` 先 `old.map(tr.mapping,tr.doc)`；逐表计算 `{number,caption,captionEnabled,captionNumbered,language}` 签名，全部相同则返回 mapped set，不调用 factory。
2. 必须重建时使用不含 position 的稳定 key，复用未变化的 DOM；更新函数只改文字、编号和数据属性。位置变化由 Decoration 映射负责，不能靠换 key 表示。
3. 每次异步测量分配 epoch；销毁或被替换时 `cancelAnimationFrame`，回调同时检查 `element.isConnected`、epoch 和当前 signature。陈旧回调不得写 `dataset.captionStyle`、宽度或位置。
4. caption DOM 的创建/更新与测量分离；测量只读，不在同一帧交替读写触发布局抖动。销毁 plugin 时取消全部回调并清空缓存。
5. 测试用表格真实“+”按钮连续快速加行 100 次，记录 caption 节点身份、数量和每帧 bounding rect；另测删行、撤销/重做、caption 编辑、编号变化、跨页和窗口 resize。

**验收**：加行前后 caption DOM `===` 不变，始终只有一个实例，任何帧都不出现在其他页面/坐标；caption 内容或编号确实变化时仍能更新；分页和表格布局基线逐像素不变。

## 步骤 22：只用 CSS 对齐 table/tabular 上下 margin

**目标**：区分表格环境自身间距、caption skip、float 与正文间距、booktabs 线距，修复表格上下 margin，而不改任何排版代码。

**允许修改范围**：仅 `apps/web/pages.css` 中 table/caption 相关 CSS 和截图测试。禁止修改 JS/MJS、ProseMirror schema、分页、行高、表格命令。

**最小修改方式**：

1. 以 XeLaTeX 对照分别测量：段落内裸 `tabular`、`table` float 带 caption、`[h]`、`[t]`、`[p]`、连续段落和 booktabs。不得把这些场景都塞进同一个 margin 值。
2. 裸 tabular 自身默认不产生额外 float margin；`.document-page .ProseMirror table` 保持 `margin:0`。`table[data-booktabs]` 外层的 `margin-block:var(--booktabs-above) 0` 若只是为三条线预留，应移除该外边距，把 aboverulesep/belowrulesep 留在既有 cell/rule padding 中，不能把线距当表格与正文间距。
3. caption 上下间距只由 `.table-caption-widget` 的 `--caption-above-skip`/`--caption-below-skip` 控制，标准默认分别从 `\abovecaptionskip`/`\belowcaptionskip` 读取；避免 grid item margin 与相邻 table margin 叠加或 collapsing。
4. float 与正文的 `textfloatsep`、`intextsep`、`floatsep` 只通过既有布局已经提供的 CSS 变量应用到对应容器。用现有容器、兄弟关系和数据属性选择器区分各场景；即使选择器复杂，也只能调整 CSS 选择器和变量，不得新增 JS 容器、改分页或把某个场景留到以后。
5. 屏幕和 print 使用相同物理单位；不得用 zoom 相关 px 常数补偿。

**验收**：裸 tabular、caption table、booktabs 和 float 各场景上下空白与 XeLaTeX 坐标一致；除 CSS 计算结果外，DOM、分页和 token 均不变。

## 步骤 23：把 table 选项卡改为两行排版、分组标题置底居中

**目标**：只调整选项卡内部 DOM 顺序和 CSS，使 table 选项卡与其他选项卡一致，控件保持原行为和可访问性。

**允许修改范围**：`apps/web/src/main.js` 的 `tableSection()` DOM 组装、`apps/web/pages.css` 的 `.table-style-group*`、选项卡 UI 测试。不得修改表格数据、事件处理或自动打开逻辑（自动打开在下一步）。

**最小修改方式**：

```diff
-section.append(heading,body);
+section.append(body,heading); // 视觉/DOM 顺序均为内容在上、标题在下
```

1. `.table-style-group` 使用纵向 flex 并 `justify-content:space-between`，与同高度 ribbon group 对齐；`.table-style-group-title` 置底、`text-align:center`、占满组宽。
2. `.table-style-group-body` 和 options 控件区使用明确的两行 grid：`grid-template-rows:repeat(2,minmax(0,auto))`，按控件组规划列，不能因 caption 输入框或 checkbox 数量变化出现第三行。
3. 输入框、select、button 的 label/tab order 与控件功能保持不变；标题放最后不能破坏屏幕阅读器的组名关联，可用 `aria-labelledby` 指向 heading id。
4. 处理窄 ribbon 的既有缩放/横向滚动，不缩小到不可点击，不覆盖相邻选项卡。

**验收**：所有 table 分组均为恰好两行内容，标题在底部水平居中；键盘顺序、点击、输入和既有表格操作不变，1366px 与窄屏均无第三行或溢出。

## 步骤 24：点击表格时自动打开 table 选项卡

**目标**：复刻 figure 的 selection 行为；表格选项卡出现时立即显示其面板，同时保护 headerFooter 等专用状态。

**允许修改范围**：仅 `apps/web/src/main.js` 的 `syncTableTab()` 及 UI 测试。不得改 `table-hover.js`、caption、ribbon 其他面板逻辑。

**最小修改方式**：

```diff
 if(active){
   syncTableControls();
+  if(ribbon.dataset.ribbonPage!=='table' &&
+     ribbon.dataset.ribbonPage!=='headerFooter') selectGroup('table');
 }else if(ribbon.dataset.ribbonPage==='table')selectGroup('home');
```

1. 保留现有 `sourceView.hidden&&editor.isActive('table')` 判定，源码模式不自动切换富文本面板。
2. 只在 active 且当前不是 table/headerFooter 时切换，避免每次 transaction 重复 selectGroup、抢焦点或重置控件。
3. 离开表格时仅当当前页确为 table 才回 home；用户在 headerFooter 中不强制跳出。与 `syncImageTab()` 同时触发时，按真实 selection 所属节点保证最终只打开一个匹配面板。

**验收**：点击表格任意单元格自动打开 table；headerFooter 状态不被抢占；离开表格回 home；源码模式、表格内连续输入和加行不反复切换或闪烁。

## 步骤 25：执行全量中文、标准类和交互回归，清除临时绕行

**目标**：确认所有子任务组合后仍对齐，而非单步各自通过；交付可复现测试和变更，不留下调试开关或重复实现。

**允许修改范围**：只修改前面步骤已经涉及的文件和测试；若发现新问题，回到所属最小步骤修复，不在总验收阶段扩大重写。

**最小修改方式**：

1. 跑通原项目全部 build/test，再跑中文单元、XeLaTeX 坐标对照、Playwright 保存/按钮/目录/表格测试。所有 XeLaTeX 目录测试至少两遍编译，所有浏览器分页/字体测试等待稳定后再取坐标。
2. 做组合矩阵：六类文档 × chinese/plain × quanjiao/banjiao/kaiming/hangmobanjiao/plain/CCT × 中英文混排/数学/长标点/长目录；另覆盖 ctex 开关、untouched import、单/多文件保存、100 次加行和 table ribbon。
3. 用普通英文 article/book/report 与 PR #50 基线做像素和 token 回归；CircuiTikZ label、数学导入和既有 figure 自动打开行为必须通过。
4. 检查代码中不再有非默认 CJK 的贪心旁路、保存链未 await、caption key 中的 position、TOC 的 rowIndex 页码映射、重复 CJK CSS 间距，以及 table margin 的 JS 绕行。
5. 汇总每一步实际改动、测试命令、对照版本和结果；任何仍未通过的 fixture 必须明确视为任务未完成，不能降低容差、删除断言或声称“完全对齐”。

**验收**：全量测试无失败、无未解释像素差异、无控制台错误；最终源码可由另一环境按文档命令重复得到同样结果，且所有修改均落在对应步骤范围内。

# 交给执行 Agent 的强制流程（唯一附加 section）

1. **严格按步骤 1→25 顺序执行，每一步都是独立子任务。** 当前步骤的实现、最小测试、XeLaTeX 对照和回归全部跑通且没有 BUG 后，才能开始下一步；禁止并行乱改多个步骤，禁止“先全部写完再统一调试”。
2. **单任务不得修改多余代码。** 每步开始前列出允许文件，结束后核对实际 diff；超出范围的重构、格式化、依赖升级和无关修复一律移出。确需扩大范围时，停止该步并说明技术必要性，不能用静默扩散代替论证。
3. **渲染内核保持受控。** 不得重写现有三趟 optimum-fit，不得任意修改 `typesetting/paragraph-layout.js` 之外的稳定内核；即使确为中文支持所需，也只能做该步列出的最小修改。caption glitch 绝对不是重排问题，严禁借修复 caption 修改分页、行高、表格布局或加行命令。
4. **表格约束不可逾越。** caption 只修 widget/decoration 生命周期；table/tabular margin 只改 CSS；两行选项卡只改 DOM 顺序和 CSS；自动打开只改 `syncTableTab()`。不得为了通过截图测试改变表格内容或加号行为。
5. **不得偷工减料。** 本方案工作量很大，25 步必须全部完成；不得省略 book/report、part/chapter、附录、matter、tocdepth、短标题、标点样式、动态 glue、工程保存或字体加载等困难项，不得用少量汉字查表、固定 margin、固定 glue 或单一 Fandol 字体冒充完整实现。
6. **测试不得造假。** 不得删除失败断言、放宽到失去意义的容差、只测默认路径、以肉眼截图代替数值断言，或在尚有失败 fixture 时宣称完全对齐。发现问题就回到所属最小步骤修复并重跑之前全部相关测试。
7. **每一步留下可核对结果。** 记录改动文件、关键差异、运行的测试、XeLaTeX/浏览器对照结果和当前状态；下一步开始前再次确认工作区没有本步未解释的变化。
8. **流程必须做完整。** 只有步骤 25 的全量构建、原项目回归、中文组合矩阵、保存交互和表格稳定性均通过，任务才算完成；时间或上下文不足时保留当前已验证步骤和清晰状态，不得跳过中间步骤直接给最终结论。
9. **每做完一项任务，重新阅读一遍本文件。**
