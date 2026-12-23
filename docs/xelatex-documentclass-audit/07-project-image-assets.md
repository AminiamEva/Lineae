# 项目图片资产渲染回归

## 根因

项目打开后，`Project.files` 里的图片从未同步到 `editor/project-assets.js` 的图片资产表。`image-node` 的 `resolveImageAsset()` 只读该资产表，因此项目中的图片节点得到 `file=null`：

- `img.naturalWidth/Height = 0`
- `.document-image-frame` 尺寸为 0
- 图片不占页面高度，Fano 报告因此从 XeLaTeX 的 8 页缩成 6 页

独立的“打开 .tex”路径和手动“定位图片/关联资源目录”仍可工作，所以单文件图片测试和插入图片测试没有暴露它。

## 历史定位

`8d3ed780`（2026-12-19，`Resolve project images from the active project files in the editor`）已经实现了正确的 `setProjectAssets(project)`，并在 `main.js` 的 `open/opened/changed/end` 及图片导入路径调用它，同时新增 `tests/project-image-browser.cjs`。但该提交只在 `origin/codex/xelatex-layout-handoff` 分支上：

```text
git branch -a --contains 8d3ed780
# remotes/origin/codex/xelatex-layout-handoff
git log --all -S"setProjectAssets" -- apps/web/src/editor/project-assets.js
# 8d3ed780
```

当前主线/PR 分支的 `project-assets.js` 没有 `setProjectAssets`，`git log -S` 也没有删除提交；这是后续 layout/Block 2E 等分支合入时丢失的修复，而不是运行时新引入的回归。

## 修复

- 恢复 `project-assets.js` 的 `setProjectAssets`：从 `project.files` 建立只属于活动项目的图片 Map，缓存 `File`/`Uint8Array`，项目关闭时恢复 standalone 资产。
- 恢复 `main.js` 的调用点：文件打开、项目 opened、项目 changed、项目结束、原生图片导入及回滚后。
- `resolveGraphicsAsset`/`resolveImageAsset` 改为查询活动项目资产表，同时保留主线后来加入的 `driverLoadable` 和 bibliography EOL 处理。
- 恢复 `tests/project-image-browser.cjs`，验证项目图片无需手动定位、`\textwidth`/`\linewidth` 宽度参数保留。

## CI

- Windows `project` job 增加 `Project image assets` → `tests/project-image-browser.cjs`。
- Windows `layout` job 增加 `Image geometry and view switches` → `tests/image-layout-browser.cjs`。
- wrapfigure 已有 `tests/wrapfigure-layout-browser.cjs`，保留在 `layout` job。
- 图片/项目测试使用 OPFS 内生成的 1×1 PNG 与真实项目目录，不依赖外部上传的二进制资产。

## 验证

- `tests/project-image-browser.cjs`：PASS。
- `tests/image-layout-browser.cjs`：PASS。
- `tests/wrapfigure-layout-browser.cjs`：PASS。
- `node --test tests/figures.test.mjs`：56/56 PASS。
- 以项目方式加载 Fano 报告：图片自然尺寸恢复，页数从 6 恢复到 8，与 XeLaTeX PDF 一致。

报告的整体逐像素对照仍应继续检查；本轮确认并修复了导致页数差异的项目图片资产丢失。
