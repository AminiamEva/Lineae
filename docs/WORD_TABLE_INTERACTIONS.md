# Word 桌面版与 Lineae 的表格交互对照

用快捷键或网格新建表格时，默认列为 `{c…c}`，并带上边线、下边线、首行竖线和首行下方中间线。勾选“适应页宽”后，各列才写成平分正文栏宽的 `p{宽度}`。空格照常分词，写到列边界才折行，当前行随内容增高。需要下一条记录时，在末格按 **Tab** 新增一行。

Word 的操作以微软支持文档为依据，优先采用 Mac 版说明。部分链接仅适用于 Windows，具体菜单位置可能不同。Lineae 的“普通编辑区”指可直接拖动表格边框的正文编辑区，“原生页面”指直接在 TeX 排版结果上输入的模式。以下记录功能范围，验收结果需按文末清单另行核对。

## 常用操作

| 操作 | Word 桌面版 | Lineae 当前范围 |
| --- | --- | --- |
| 插入 | [在网格中选行列数，或绘制表格](https://support.microsoft.com/en-us/word/insert-a-table-in-word-for-mac) | **支持**。网格最多 8 行 10 列，⌘⇧6 默认插入 2 行 2 列。绘制时拖出矩形，按尺寸生成带显式列宽的表。 |
| 输入与折行 | [行高随内容调整](https://support.microsoft.com/en-us/word/resize-a-table-column-or-row) | **支持新建表**。默认 `{c…c}` 按内容取宽。勾选“适应页宽”后按正文栏宽等分各列。英文优先在单词间折行，中文按排版规则折行。同一行的其他格随之增高，文字不会跳到下一格。 |
| 键盘换格 | [Tab 到下一格，Shift+Tab 回上一格，选中目标格内容](https://support.microsoft.com/en-us/accessibility/word/keyboard-shortcuts-in-word) | **部分支持**。两种模式都能换格。原生页面定位到目标格开头，已有文字不会被自动选中。 |
| 末格继续录入 | [最后一格按 Tab 新增一行](https://support.microsoft.com/en-au/office/add-or-delete-rows-or-columns-in-a-table-in-word-or-powerpoint-for-mac) | **支持普通网格**。光标进入新增行的第一格。原生页面要求能从源码确认末格并安全插入。 |
| 格内分段 | [Mac 用 Return 分段，Option+Tab 输入制表符](https://support.microsoft.com/en-us/accessibility/word/keyboard-shortcuts-in-word) | **部分支持**。普通编辑区可编辑多段内容。原生页面对格内分段有限制，未统一提供格内制表键。 |
| 调整大小 | [拖动行列边界、输入尺寸、平均分布行列](https://support.microsoft.com/en-gb/word/resize-a-table-in-word-or-powerpoint-for-mac) | **部分支持**。普通编辑区可拖动列边界和右下角，在可调整的网格上右键可等分整表列宽。“大小与间距”可改整表行距、字号和缩放。尚缺单行高度拖动、等高和逐行逐列尺寸输入。 |
| 调整列宽策略 | [固定列宽、按内容调整、适应窗口](https://support.microsoft.com/en-us/word/insert-a-table-in-word-for-mac) | **部分支持**。默认等宽网格增删列时重新分配宽度。尚无三种策略的切换菜单，改变页边距后也不会自动改写已有列宽。 |
| 增删行列 | [在上、下、左、右插入，删除行列](https://support.microsoft.com/en-au/office/add-or-delete-rows-or-columns-in-a-table-in-word-or-powerpoint-for-mac) | **部分支持**。普通编辑区中，可调整大小的网格支持右键向四个方向插入，表格左边、上边的“＋”可在对应边界插入。原生页面的新增命令向下加行、向右加列。两种模式均有删除行、列和整表的命令。 |
| 选择与移动 | [通过手柄选中或拖动整表](https://support.microsoft.com/en-au/word/move-or-copy-a-table) | **支持普通编辑区**。拖过多个格可选区域，单击左上角手柄可选整表，拖动手柄可移动顶层表格。浮动表、带题注的表等受定位限制。 |
| 合并与拆分 | [合并相邻格，拆分时指定行列数](https://support.microsoft.com/en-us/word/merge-or-split-cells-in-a-table) | **部分支持**。可合并选区、拆开已合并的格。尚不能把普通格任意切成指定行列数。 |
| 格式 | [单元格内边距、垂直对齐](https://support.microsoft.com/en-gb/office/security-privacy/set-or-change-table-properties)和[底纹](https://support.microsoft.com/en-au/office/add-or-remove-shading-in-a-table) | **部分支持**。可设置水平对齐、边框、线宽、三线表和题注。尚缺逐格边距、垂直对齐及底纹的统一控件。 |
| 跨页 | [自动分页时重复表头](https://support.microsoft.com/en-us/word/repeat-table-header-on-subsequent-pages) | **部分支持**。“续表”控制适用表格在编辑区的续页显示。编译时跨页并重复表头需要使用带表头定义的 `longtable` 等环境。 |
| 数据处理 | [文字与表格互转](https://support.microsoft.com/en-us/word/convert-text-to-a-table-or-a-table-to-text)、[按列排序](https://support.microsoft.com/en-us/word/sort-the-contents-of-a-table)、[行列求和](https://support.microsoft.com/en-us/word/sum-a-column-or-row-of-numbers-in-a-table-in-word) | **尚缺专用命令**。段落排序和格内数学公式各有独立用途。 |

## TeX 排版边界

快捷键和网格选择器插入的表格默认写成 `{c…c}`，默认行距为 1，只有非默认行距才写入 `\arraystretch`。勾选“适应页宽”后才写成 `p{宽度}` 段落列。缩放视图不改变这些尺寸。自动折行只改变排版，不写入强制换行符。导入文档保留作者的 `l/c/r` 等列声明，这些列按内容取宽。不可拆的长公式或网址可能超出列宽，普通 `tabular` 也无法在两页间拆开，最终以实际编译结果为准。

## 手动验收

前四项分别在普通编辑区和原生页面检查。涉及手绘、手柄和右键的操作在普通编辑区检查。

- [ ] 新建单栏、双栏文档，分别用快捷键和网格插入表格。检查空表居中、源码为 `{c…c}`、上边线/下边线/首行下方中间线。勾选“适应页宽”后各列等宽且没有越过所在栏。再手绘窄表，确认保留拖出的尺寸。
- [ ] 在首格输入 `one two three`，再重复输入至折行。用中文输入法选词并追加两行中文。检查空格不强制换行，文字与光标留在首格，表格行数不变。删回短句后行高回落。
- [ ] 用 Tab 连续填满 2×2 表格，末格输入后立即按 Tab 并输入 `E`。应只新增一行，`E` 在第三行首格，边框连续。用 Shift+Tab 返回第二行末格，检查撤销和重做。
- [ ] 在默认网格中增删一列，检查总宽保持、列宽均分。切换源码视图并保存、重开，核对文字、边框和列宽。再用带注释的自定义列格式测试，确认编辑文字不会改写原列声明或邻近源码。
- [ ] 将视图缩放到 128%，在首格右键向上、向左插入。用边缘“＋”插入行列，拖动列线后等分列宽，再撤销。检查手柄位置、选区和每次操作的撤销范围。
- [ ] 合并两个相邻格，再拆开。移动整表、编辑题注，保存并用 XeLaTeX 编译，核对内容、题注和顺序。以 `longtable` 样例单独检查跨页表头。

## 后续优先级建议

1. **连续录入**。统一两种模式下目标格文字的选中行为、格内分段和多格粘贴，优先验证中文输入法及撤销。
2. **调整布局**。补齐单行高度、按内容或栏宽重排、选区等分、内边距和垂直对齐。优先提供能保存为 TeX 并稳定重开的操作。
3. **长表和数据整理**。提供显式长表转换与重复表头设置，再补文字互转、排序和求和。

实现与维护见[编辑行为约定](EDITING_FEATURE_CONTRACT.md#5-tables)、[插入和键盘命令](../apps/web/src/main.js)、[大小调整](../apps/web/src/editor/table-resize.js)、[右键菜单](../apps/web/src/editor/context-menu.js)及[原生页面选区](../apps/web/src/editor/native-surface/document-session.mjs)。
