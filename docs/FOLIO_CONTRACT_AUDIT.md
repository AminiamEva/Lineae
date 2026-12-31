# Folio Veil R11 验收记录

范围为桌面 v0.4 的 LuaLaTeX Beta 路径。按 [编辑合同](EDITING_FEATURE_CONTRACT.md)
第 14 节列出证据。仅下列具体场景已验证，整份合同仍未通过。旧编辑器通过的项目不能替代 Folio 验收。

| 合同章节 | 已验证的场景 | 仍需实现或单独验证 |
| --- | --- | --- |
| 1、2 文档与输入 | CRLF、重复文本定位、混合标点、连续空格、段落拆合、输入法、跨页编辑 | CJK 物理换行处的空格逐项编译比对，所有受保护命令在两种宽度下的命中 |
| 3 格式 | 字体、字号、颜色、清除格式、soul 高亮 | 格式刷、全部嵌套样式组合 |
| 4 段落 | 列表拆合、缩进、环境退出 | 短标题、段落底纹与边框、各类列表样式 |
| 5 表格 | 插删行列、末格 Tab、首行规则、边框、固定网格列宽、相邻格合并拆分、跨行文字点击 | 任意矩形选区与跨行合并、复杂表头、tblr、nicematrix、longtable 全套操作 |
| 6 图片 | 位图替换与取消、尺寸单位与比例、旋转翻转、裁剪、浮动切换、间距、wrap 双宽度、TikZ 八方向 | 任意子图组合与解组、背景与边框、非位图裁剪、各种缺失资源和嵌套浮动体 |
| 7 公式 | 重复公式、矩阵、对齐槽、上下标、取消和插入撤销 | 逐个模板、结构删除、矩阵菜单、公式浮动栏选区组合 |
| 8 引用 | 引用和元数据对话框、标签保护 | 文献、脚注、索引和大纲全流程 |
| 9 代码 | 未验收 | listings、minted、算法环境的辅助输入、局部编辑与退出 |
| 10、11 交互 | 图片与表格功能区、右键菜单、折叠控件、焦点、旧页面禁用保护 | 全部菜单项和浮动栏的可用性矩阵 |
| 12 快捷键 | Tab、撤销重做、Escape、环境退出及部分公式导航 | macOS、系统级及自定义快捷键全表 |
| 13 历史 | 源码切换、CRLF 保存、图片与表格精确撤销重做 | 多文件导出再导入的全量固定点测试 |
| 14、15 回归与限制 | 原生分批交付、局部编辑、PDF 页回收、重排后重新命中 | 未完成全文像素比对、全平台与所有引擎交叉验收，保留第 15 节限制 |

## 复测

从仓库根目录执行。原生测试需要可用的 rtex、TeX 资源和 Playwright Chromium。
本轮分阶段执行，表格菜单和图片功能区在相应变更后重跑。下列命令不依赖私人论文。

~~~powershell
npm run build
npm run build:folio
node --test --test-concurrency=2 tests/folio*.test.mjs tests/optimum-paragraph.test.mjs tests/lua-english-profile.test.mjs
foreach ($case in 'commands-browser','context-browser','basics-browser','focus-browser','flow-browser','font-browser','math-browser','native-pdf-browser','native-prefix','native-math-browser','native-wrap-image','native-vector-resize','native-grid-text','native-mixed-wrap','native-prose','native-structure','native-wrap-input','native-veil-geometry','browser','native-paragraph-cell','native-furniture','native-recovery','native-pagination','native-paragraph','native-browser') {
  node "tests/folio-$case.mjs"
  if ($LASTEXITCODE) { throw $case }
}
node tests/folio-ime-browser.mjs --native
node tests/folio-desktop-browser.mjs --ribbon
node tests/folio-desktop-browser.mjs --native --ribbon --image-only
~~~

- 229 个单元测试通过。重点用例在 folio-contract-controls.test.mjs 和 folio-grid.test.mjs。
- folio-native-vector-resize.mjs 对带图注的 TikZ 和已有 resizebox 的 TikZ 各执行八次拖动。每次检查拖动期间源码不变，松手后实际尺寸增大，撤销恢复完整源码。
- folio-native-paragraph-cell.mjs 点击同一单元格的第二、第三行并编辑、等待校正、撤销。右键合并拆分在 folio-context-browser.mjs 验证。任意多行多列合并未通过验收。
- folio-v04-ribbon.mjs 验证裁剪取消、应用、重排后手柄、精确撤销以及全局间距。表格边框通过宿主界面验证。深入的复杂表格样式仍需原生样例。

## 补充回归

- 原生集成测试验证了页眉页脚、异常恢复、分页、段末与单元格编辑、公式与 PDF 导出、双页中文输入。folio-native-browser.mjs 等待当前修订的段落 Veil，并在底图坐标上测量像素。换行和长粘贴两例中，编辑期间下游图形位移均为零，排版完成后才更新。
- 非 Beta 路径的 behavior-images、wrapfigure-source 共 27 个单元测试通过。浏览器组 image-toolbar、image-layout、image-grouping、image-import、wrapfigure-constructs、wrapfigure-layout 均通过。导入用例等编辑器安装排版配置后再打开文件。
- R11 便携版基于 6fa3db60，压缩包完整性和启动自检通过。后续只更新测试与记录。自动化浏览器通过并不代表已在 Windows WebView2 手工复测全部菜单。
