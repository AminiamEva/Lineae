# Folio 接回 Lineae v0.4 后的交互验收

从 `origin/codex/folio-v2` 继续，沿用 Draft PR #308。先读仓库 AGENTS.md 和 [编辑契约](EDITING_FEATURE_CONTRACT.md) 的维护规则。第 1–15 节同样适用于 Folio。末尾的实验记录只描述阶段性能力，不能据此跳过主契约。一次提交解决同一组交互，附回归测试、实际运行结果和剩余项。不要合并、另开 PR 或部署。

## 不可变更的边界

- 用原 v0.4 的窗口、功能区、菜单和状态栏。只允许必要的小改动。不要修改 Beta 开关的文本、样式、位置、事件、默认值或开关行为。不要另造页面或工具栏。
- 保留 rtex 的正式页面，交互层负责选区、光标和临时反馈。无法证明位置的内容仍要正确渲染，禁止猜测位置或自动切到源码。拖图片允许临时遮挡正文，不能平移正文、脚注和页码。松手才提交一次修改。
- Folio 的 Manuscript 是当前文档唯一写入点。不要把事件送给隐藏的 ProseMirror 或用保存镜像的选区。保留原始换行、注释、宏命令、重复文本和图片的其他实例。保留已有的输入法、防过期回调、增量排版与分阶段页面交付逻辑。

## 每个控件的最短路径

1. 在原桌面壳中复现，先看 `apps/web/src/ui/folio-ribbon.mjs` 的分组和 action，核对 `apps/web/src/editor/source-toolbar.js` 如何拦截。按组和稳定标识绑定，避免依赖显示语言。
2. 在 `apps/web/folio/app.mjs` 的 hostCommand、action 和 `commands.mjs` 找现有操作。只接语义完全一致的命令。状态取自选区，异步菜单使用 folio.capture()，图片面板只提交当前 graphic 对象的属性补丁。取消、换选区、换文档和撤销后旧回调不得写入。
3. 在 `tests/folio-v04.test.mjs` 验证可用性和源码改动，再给 `tests/folio-v04-ribbon.mjs` 补真实点击。检查切换中英文、准确撤销和重做、保存、关闭 Beta 后普通编辑器仍可用。每次更新契约中的相关测试说明。
4. 若缺少安全的源码操作、原生字形映射或跨页能力，记下最小 TeX、期望、实测和缺失接口，跳过该项继续其他项。不要改排版引擎、缓存、页调度、输入法或历史模型来绕过问题。不要用启用按钮、执行成功或仅有截图代替源码与行为验收。

## 工作顺序

最新分项结果见[契约核查](FOLIO_EDITING_AUDIT.md)。

|契约|已有样例覆盖|下一批验收|
|---|---|---|
|1、2、13|混合段落输入、剪贴板回调失效、精确撤销|中英标点、空格、CRLF、重复目标、跨页、粘贴和源码往返|
|3、4、10|字号、部分段落和功能区路由|已接入字体族、颜色、高亮、列表、缩进和清除格式。仍需核对所有控件的中英文状态及复杂嵌套|
|5|插入 2×2、加列、撤销、空网格与输入后定位|已补默认 2×2 booktabs、Tab、行列增删、对齐、首行竖线、适应页宽、CRLF。仍需实测拖线与复杂跨格|
|6|插入、宽度、替换、左右环绕单图与正文、拖拽底图不动|Draft 已补同名图隔离、尺寸单位、真实图片度量比例联动、替换与取消、过期选择器、键盘历史、Source 往返和 CRLF 验收；原生已测八向缩放。已接入简单图注和环绕参数，仍需补裁剪、子图和多图|
|7、8、9|align、align*、gather、multline 首个占位符和撤销，部分公式模板、引用对话框|分别核对公式和矩阵、引用与脚注、代码块及 listings，不混用表格与矩阵操作|
|11、12|已有部分右键和键盘路径|逐项检查右键、悬浮条、键盘、菜单与功能区执行同一操作，检查焦点归还|
|14、15|自动测试仅覆盖列出的样例|按清单报告通过、失败、阻塞、未测和已知限制，给出测试名和证据|

## 复测

先按仓库说明安装依赖。构建完成后再运行测试。带 --native 和 native-structure、native-wrap-image 的测试需要本分支对应的 rtex 与 TeX 资源，参见 [Folio](FOLIO.md)。缺少运行时就标记原生未测。不要运行不可信的外部 TeX。

```sh
npm run build
npm run build:folio
node --test tests/folio*.test.mjs
node tests/folio-desktop-browser.mjs --ribbon --inventory
node tests/folio-desktop-browser.mjs --ribbon --inventory --native
node tests/folio-desktop-browser.mjs
node tests/folio-desktop-browser.mjs --native
node tests/folio-desktop-browser.mjs --environments
node tests/folio-desktop-browser.mjs --environments --native
node apps/web/folio/embedded-browser.mjs --native
node tests/folio-native-structure.mjs
node tests/folio-native-wrap-image.mjs
node tests/folio-native-mixed-wrap.mjs
```

清单在 `test-results/folio-v04-{draft,native}.json`，记录 caret、selection、table、image 四个场景。禁用可能符合预期，启用也不代表行为正确。测试使用真实前端和模拟桌面桥，原生模式调用真实 rtex。桌面安装包、真实系统输入法、长文延迟和完整功能对齐仍需单独验收。
