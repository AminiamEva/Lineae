# Windows / macOS 快捷键

默认值位于 `apps/web/config.yaml`。本次按
`lineae-shortcuts-macos-2026-11-20.json` 应用：

- `keep` 使用导出的 `requestedBindings`，不是可能残留的输入框内容。
- `custom` 应用填写的快捷键。
- `none` 禁用对应命令；不会因为输入框还有 `meta+m` 就启用。
- `pending` 保留现状，不替用户作决定。

`docs/shortcut-planner.html` 是收集此方案时的历史快照，不随当前默认值变化。

## YAML

```yaml
keybindings:
  global:
    save: [mod+s, ctrl+s]
  editor:
    insertDisplayMath: mod+f
    insertInlineMath: mod+shift+f
    dollar: '$'
    toggleItalic: null
  math:
    nextSlot: tab
    previousSlot: shift+tab
    palette: backslash
  source:
    find: mod+f
    indent: tab
    outdent: shift+tab
  system:
    copy: mod+c
    cut: mod+x
    paste: mod+v
    selectAll: mod+a
```

- `mod`：macOS 为 Command，Windows 为 Ctrl。方案中的 `meta` 默认转为 `mod`，
  明确填写的 `ctrl` 别名仍在 Mac 保留；Windows 上同一命令的重复别名会自动合并。
- `meta` / `cmd`：明确指定 Command / Meta，不做平台转换。
- `alt` / `option`：Option / Alt；`ctrl`：Control；`shift`：Shift。
- 大写字母表示 Shift + 对应小写字母；例如 `mod+e L` 与 `mod+e shift+l` 等价。
- 第一段、第二段均可使用普通键；组合键中的反斜杠可写 `backslash`，逗号可写 `comma`。
- 两段连按用空格分隔，多个候选键用 YAML 列表，`null` 禁用。
- 支持保持第一段修饰键后再按第二段；例如按住 Command 输入 E，再按 Shift+C。
- 同一作用域的重复键和单键 / 两段前缀冲突会拒绝导入，原配置不会被破坏。

已有用户 YAML 覆盖项继续生效；新默认值不会覆盖用户保存的自定义设置。
如要切换到全部新默认值，可先备份旧配置，再导入仓库的完整 `apps/web/config.yaml`。

## 本次新增的入口

| 配置项 | 功能 |
| --- | --- |
| `global.filePage` / `global.open` / `global.browse` | 文件功能区 / 浏览本地文件 / 直接浏览本地文件 |
| `global.newDocument` / `global.closeDocument` / `global.saveAs` | 新建空白文档 / 桌面端关闭当前文档 / 另存为 |
| `global.newProject` / `global.openProject` | 新建 / 打开工程 |
| `global.toggleFiles` | 显示 / 折叠工程侧栏 |
| `global.documentMode` / `sourceMode` / `splitMode` | 切换编辑模式 |
| `global.settings` / `toggleRibbon` / `formattingMarks` | 设置 / 工具栏 / 格式标记 |
| `editor.insertInlineMath` / `insertEquation` / `insertCases` | 行内 / 编号 / 分段公式 |
| `editor.toggleSuperscript` / `toggleSubscript` | 正文上下标 |
| `editor.codeLanguage` / `insertTable` / `openTikz` | 代码语言 / 表格 / TikZ |
| `table.deleteRow` / `deleteColumn` | 删除当前表格行 / 列 |

表中明确选择“不绑定”且原本没有快捷键的工具栏功能，仍保留工具栏入口，不新增快捷键。
`editor.toggleUnderline` 也作为未绑定命令保留，方便以后配置。

## 原内建操作

正文中按 Alt + 反引号（macOS 用 Option）输入 TeX 左单引号，连按两次输入左双引号。
右引号使用英文单引号键，按一次或两次。源码保留 TeX 写法，如下所示。

```tex
`one' and `two' then ``three''
```

普通正文中单按反引号切换行内代码。在同一位置连续按两次（间隔小于 650 ms）
输入一个普通文本反引号，连续按三次创建代码块。代码块内的反引号始终按原样输入。

配置表中列出的全部 19 项内建操作现已接入 YAML：

- `editor.dollar`：正文 `$` 输入规则。设为 `null` 后输入 `$` 是普通字符；
  改为组合键也可以插入公式。公式内 `$` 的退出行为不属于这个正文输入规则。
- `math.palette`、`nextSlot`、`previousSlot`、`enterLine`、`eraseObject`：
  命令补全、占位导航、显示公式换行、逐字符删除及结构块两次删除。
  `nextSlot` 在刚插入箭头后仍优先旋转箭头。
  默认 Backspace / Delete 只删除当前方向的单个字符；遇到分式、根式、矩阵、
  积分主体等结构边界时，先选中当前结构，再按一次才删除，不扩大到外层公式。
  左右箭头逐字符进入结构和数学字体文本，不跳过整段内容。
- `source.find`、`replace`、`undo`、`redo`、`zoomIn`、`zoomOut`、`zoomReset`、
  `indent`、`complete`：源码编辑器的相应操作，另增加 `source.outdent`。
  缩进命令仍优先接受当前补全 / 导航片段占位，然后才缩进。
- `system.copy`、`cut`、`paste`、`selectAll`：在正文、源码、公式编辑区内配置；
  标准复制 / 剪切 / 粘贴键保留原生剪贴板流程，自定义别名走已有剪贴板实现。
  不是编辑区的设置输入框等控件不受禁用影响。

重映射后，原生默认键不会偷偷继续执行相同命令。`null` 禁用应用命令，
不等于禁用整个操作系统的按键：例如禁用 `math.eraseObject` 会关闭应用提供的
精确删除及结构确认策略，Backspace / Delete 仍由 MathLive 原生删除处理。

## 代码块内的编辑

在「设置 → 编辑」中勾选或取消「代码块编辑辅助」，点击「应用」即可生效。该选项默认开启，对应 YAML 中的 `editing.codeBlockAssistance`。关闭后按原样输入，停用配对及匹配高亮、自动缩进和退格、语言名自动识别、补全、参数提示与片段跳转。语法着色、手动缩进、行注释和撤销重做仍可用。

正文和预览中的「编辑代码块」弹窗共用以下操作。它们只作用于当前代码块，全文源码编辑器仍使用自己的快捷键。

| 按键 | 操作 |
| --- | --- |
| 输入 `(`、`[`、`{` | 自动补上右括号。选中文字后输入左括号可包裹选区，继续输入已有的右括号可直接跳过。 |
| Ctrl+Space 或 Alt+/ | 手动唤出当前语言的补全候选。macOS 上如果 Ctrl+Space 切换输入法，可用 Option+/。 |
| ↑ / ↓、Tab 或 Enter、Esc | 上下选择候选，Tab 或 Enter 接受，Esc 收起。也可直接单击候选。 |
| Tab / Shift+Tab | 在代码片段的填写位置间跳转。普通编辑时增减一级缩进，选中文字时按整行处理，选区恰好结束在下一行行首时不改下一行。 |
| Tab（右括号或结束引号前） | 无候选和片段时，跳过已有的结束符。 |
| Backspace | 在行首缩进的空格中退回上一个缩进位置。 |
| Enter | 延续当前缩进。在 Python 块头、YAML 键后多缩进一级。在成对括号之间换行可将结束括号放到下一行。 |
| ⌘/（macOS）或 Ctrl+/（Windows） | 切换当前行或选中行的注释。Python、YAML 用 #，C++、JavaScript 用 //，SQL、Lua 用 --，LaTeX 用 %。JSON、纯文本和未知语言不添加行注释。 |

指定语言后，输入两个字符或成员访问符即可看到候选。例如 Python 输入 `pri` 后按 Tab 得到 `print()`，光标停在括号中。输入 `for` 后按 Tab 插入循环，再用 Tab 依次填写变量、集合和循环体。JavaScript 可输入 `console.`，C++ 可输入 `std::` 或 `#include <`。自动候选跟随设置中的「显示建议」，手动唤出仍可用。

补全使用本地语言词表、常用函数签名和当前代码块里的名称。各语言覆盖不同，不解析整个项目或第三方库的类型。支持 CSS 自定义高亮的浏览器会在光标靠近括号时标出配对位置，超过 32,000 个 UTF-16 单元的代码块跳过此高亮。

Python、C++ 和 Java 默认用四个空格，YAML、JSON、JavaScript 和 TypeScript 用两个空格，Go 和 Makefile 用制表符。切换语言不会重新格式化已有代码。非空代码块开头的 Backspace 和末尾的 Delete 不会合并相邻段落，空代码块仍可按 Backspace 退出。

弹窗中按 ⌘+Enter 或 Ctrl+Enter 确认。按 Esc 先收起补全、参数提示或退出片段，再按 Esc 取消弹窗。当前行或选区已无缩进时，Shift+Tab 将焦点移到取消按钮。

## 作用域及备注

- 公式动作优先于全局动作，所以公式里的 Command+Shift+S 是求和，而不是另存为。
- 正文 / 公式 / 源码的查找、历史、缩放有各自作用域；源码不会因全局查找键被改而创建公式。
- 普通单元格复用正文对齐键时设置单元格对齐；整张表格被选中时仍设置表格对齐。
- 文件树、引用文件导航和标题大纲是同一侧栏的不同分区。
  引用导航的未决定项不新增绑定，大纲按“不绑定”处理。
- 列表标记切换继续使用 `editor.toggleContextMarker`。
  “整行选择下 Tab / Shift+Tab”“`---`+回车”等备注不作为组合键绑定；
  对于明确选择“不绑定”的条目，没有据备注擅自新增键位或更改结构输入规则。

## 平台限制与验证

浏览器 / 操作系统可能优先占用 Command+P、Command+Shift+T、Command+H 等键。
网页不能保证收到这些事件，也不能改变应用外的系统快捷键。
自定义剪贴板键仍受安全上下文、权限和浏览器能力限制，失败会显示错误。

### 网页快捷键优先（Edge / Chrome）

状态栏的“快捷键优先”按钮会主动请求网页全屏及 Keyboard Lock，
尽量让浏览器先把现有快捷键发给 Lineae；不修改上述 JSON 方案或保存的键位，
也不会在打开页面、点击编辑区或返回窗口时自动全屏／捕获。
这不是浏览器菜单或 F11 进入的普通全屏，需由此按钮发起。

- 需要安全连接和浏览器支持；不支持时按钮禁用，失败时显示原因。
- 开启后按钮变为“退出快捷键优先”；点击或使用浏览器的 Esc 退出全屏。
- 切换窗口、隐藏页面或更换 YAML 键位后释放捕获；仍在全屏时可点击“恢复快捷键优先”。
- 启动中的浏览器授权提示不会因短暂失焦而被应用自行取消；全屏／授权后会等待焦点交回，
  最多 1.5 秒。超时、退出全屏或隐藏页面会取消启动，不会在日后返回时偷偷恢复。
- 只请求当前绑定所需的物理键，不捕获 Escape，不使用“锁定全部按键”。
  Keyboard Lock 按物理键生效，包含其不同修饰键组合，不是只锁 Command 组合。
- API 调用成功不代表所有系统快捷键都已送达。macOS 系统保留键仍可能被截走，
  需要在真实 Mac 上验证；Windows 自动化或模拟 Mac 平台不能代替这项验收。
- 桌面应用不显示此网页模式入口；没有 Keyboard Lock 的浏览器不会偷偷替换键位。

`global.shortcutPriority` 默认不绑定，可在 YAML 中配置切换键，例如：

```yaml
keybindings:
  global:
    shortcutPriority: ctrl+alt+k
```

真机验收需使用物理按键：开启后，在公式中测试 Command+M / L / R / 数字键
（Windows 为 Ctrl），确认执行原公式命令而非最小化、地址栏、刷新或切换标签页；
另外验证中文输入法、授权确认／拒绝、切换窗口和 Esc 退出。
无头测试的 CDP 按键不能证明浏览器优先级，Windows 测试也不能替代 macOS 验收。

`tests/keybindings.test.mjs` 验证配置、别名、冲突和所有内建命令的禁用。
`tests/shortcuts-browser.cjs` 在 Windows Chromium 上分别模拟 Windows / macOS 平台，
验证默认键位、作用域、实时 YAML 重映射和禁用；不替代真实 Mac 的系统占用键测试。
