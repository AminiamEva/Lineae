# XeLaTeX 标题字体与 CI 覆盖修复

## 问题

标准 article + ctex 的 section/subsection 标题在 XeLaTeX 参考 PDF 中使用 `SimHei`（`ctex` 的 auto/Windows 字体集把 CJK `\bfseries` 映射到黑体）。Lineae 的 `data-heading-cjk-face="hei"` 已正确解析，但 `typeset-pagination.js` 为 XeLaTeX 标题生成的动态 `font-family` 规则只引用 `--tex-cjk-font-family`，覆盖了 `pages.css` 中按 `data-heading-cjk-face` 解析的 `--tex-heading-cjk-family`，实际画成 `FandolSong`/宋体加粗。

## 修复

`apps/web/src/editor/typeset-pagination.js` 的 XeLaTeX 标题字体栈改为：

```css
var(--tex-heading-cjk-family, var(--tex-cjk-font-family))
```

`rmfamily`/`sffamily`/`ttfamily`/small-caps 四条路径都使用同一 CJK 标题变量；Latin 光学字号和 `--tex-optical-*` 仍按原逻辑保留。`fontset=fandol` 时 `chinese-profile` 仍把标题面解析为 `song`，因此显式 Fandol 文档不受影响；默认/auto 以及 `heading=true` 的 article 继续使用 hei。

验证：

- `tests/chinese-heading-face-browser.cjs` 通过（article+ctex 标题声明和计算字体均为 FandolHei）。
- `tests/chinese-heading-browser.cjs`、`tests/chinese-book-heading-browser.cjs`、`tests/pr56-heading.browser.cjs` 通过。
- 报告的标题计算字体为 `"Latin Modern Roman 12", "FandolHei Auto", "Heiti SC", SimHei, serif`，不再落在 FandolSong。

## CI 覆盖

此前 PR CI 没有运行标题面/标题布局专用测试；`web-ci.yml` 只运行了 paragraph/layout 的通用测试。已加入：

- Windows `layout` job：`chinese-heading-face-browser.cjs`、`chinese-heading-browser.cjs`、`chinese-book-heading-browser.cjs`、`pr56-heading.browser.cjs`、`xe-page-parity-browser.cjs`。
- Linux `Web and release-policy regressions`：标题面和标题布局测试、`xe-page-parity-browser.cjs`；单元测试额外包含 `chinese-profile.test.mjs`、`chinese-layout-profile.test.mjs`、`font-measurement.test.mjs`、`pr56-heading.test.mjs`。

变更分类器 `scripts/ci/changes.mjs` 对 `apps/web/**`、`tests/**`、`scripts/**` 都会选择完整 web/Windows 验证，因此 PR 修改这些字体/标题代码时上述 CI 会执行。文档-only 修改仍按设计跳过 web。

## 尚未完成 / 已发现的 CI 缺口

- `tests/font-measurement-browser.cjs` 仍未加入 PR CI；本地运行在 Windows 动态 import 路由处失败（`font-measurement.mjs` 依赖链未由测试路由完整提供），需先修测试再接入。
- npm 脚本 `test:chinese`、`test:pr56`、`test:pr56:visual`、`test:real` 没有被 `.github/workflows` 调用；其中多数依赖 TeX Live 或桌面/项目环境，不能直接放进 web CI。
- 报告 `基于虚拟仪器技术的电路实验_Fano.tex` 以项目方式在 Lineae 加载后可显示 28 个图像对象，但页数为 6，而 XeLaTeX PDF 为 8 页；标题字体已修复，整体逐像素一致尚未完成，主要待排查 circuitikz/TikZ、浮动图表和分页。该报告不在本轮十份无回退样本内。
