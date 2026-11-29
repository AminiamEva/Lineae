<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="apps/web/assets/brand/lineae-new-dark.png"><img src="apps/web/assets/brand/lineae-new-light.png" alt="Lineæ" width="207" height="96"></picture></p>

<h3 align="center">自然书写，精美排版。</h3>
<p align="center">开源所见即所得 LaTeX 编辑器。</p>

<p align="center"><a href="https://lineae.aminiam.com/">在线试用</a> · <a href="https://github.com/AminiamEva/Lineae/releases">下载</a> · <a href="https://github.com/AminiamEva/Lineae/issues">反馈问题</a></p>

<p align="center">
  <a href="https://github.com/AminiamEva/Lineae/actions/workflows/pages.yml"><img alt="Build" src="https://img.shields.io/github/actions/workflow/status/AminiamEva/Lineae/pages.yml?branch=main&style=flat-square&label=build"></a>
  <a href="https://github.com/AminiamEva/Lineae/stargazers"><img alt="Stars" src="https://img.shields.io/github/stars/AminiamEva/Lineae?style=flat-square"></a>
  <a href="https://github.com/AminiamEva/Lineae/forks"><img alt="Forks" src="https://img.shields.io/github/forks/AminiamEva/Lineae?style=flat-square"></a>
  <a href="https://github.com/AminiamEva/Lineae/issues"><img alt="Issues" src="https://img.shields.io/github/issues/AminiamEva/Lineae?style=flat-square"></a>
  <a href="https://github.com/AminiamEva/Lineae/graphs/contributors"><img alt="Contributors" src="https://img.shields.io/github/contributors/AminiamEva/Lineae?style=flat-square"></a>
  <a href="https://github.com/AminiamEva/Lineae/commits/main/"><img alt="Last commit" src="https://img.shields.io/github/last-commit/AminiamEva/Lineae?style=flat-square"></a>
  <a href="LICENSE"><img alt="Licence: AGPL-3.0-only" src="https://img.shields.io/badge/licence-AGPL--3.0--only-blue?style=flat-square"></a>
</p>

<p align="center"><a href="README.md">English</a> · <a href="README.zh-CN.md">简体中文</a> · <a href="README.zh-TW.md">繁體中文</a> · <a href="README.ja.md">日本語</a> · <a href="README.ko.md">한국어</a> · <a href="README.es.md">Español</a> · <a href="README.fr.md">Français</a> · <a href="README.de.md">Deutsch</a> · <a href="README.pt-BR.md">Português (BR)</a> · <a href="README.ru.md">Русский</a></p>

<p align="center"><img src="docs/media/overview.png" alt="Lineae 数学文档编辑界面" width="100%"></p>

## 关于

Lineae 是面向学术和技术写作的可视化 LaTeX 编辑器，以普通 .tex 文件为核心，将文字处理软件的编辑体验带入数学文档。我们的目标是将 TeX 排版融入编辑界面，使编辑效果与编译结果一致。项目仍在开发，目前尚不能保证完全一致。

## 功能

### 直接在页面上书写

编辑段落、标题、列表和表格，使用常见的格式工具、快捷键及撤销重做。支持分页与连续视图。

<p align="center"><img src="docs/media/document-editing.webp" alt="直接在页面上书写" width="100%"></p>

### 原位编辑公式

直接编辑行内和独立公式，输入 LaTeX 命令，通过键盘在分式、积分、矩阵等结构中导航。

<p align="center"><img src="docs/media/math-editing.webp" alt="原位编辑公式" width="100%"></p>

### 可视化编辑，原生 LaTeX

在文档、源码和分屏视图间切换。打开普通 .tex 文件，可视化编辑受支持的结构，随时返回源码。暂不支持的结构尽可能保留源码。

<p align="center"><img src="docs/media/source-switching.webp" alt="可视化编辑，原生 LaTeX" width="100%"></p>

### 追求忠实排版

以 TeX 编译结果为准，涵盖字体、间距、数学排版、断行和页面几何。渲染架构正朝兼顾流畅编辑与 TeX 排版信息的方向演进。

<p align="center"><img src="docs/media/typesetting-fidelity.webp" alt="追求忠实排版" width="100%"></p>

### LaTeX 绘图

编辑 TikZ 源码并查看渲染预览，或在可视化 CircuiTikZ 设计器中绘制电路。结果可以 LaTeX 而非位图插入。

<p align="center"><img src="docs/media/circuit-editing.webp" alt="电路编辑" width="100%"></p>

<p align="center"><img src="docs/media/tikz-editing.webp" alt="TikZ 源码编辑" width="100%"></p>

### 管理 LaTeX 项目

组织文档与资源，编辑多个源文件，在受支持的范围内插入图片、标签和引用。仓库还包含独立的 BibTeX/BibLaTeX 模块。

<p align="center"><img src="docs/media/project-editing.webp" alt="管理 LaTeX 项目" width="100%"></p>

## 开始使用

**网页端.** [lineae.aminiam.com](https://lineae.aminiam.com/)

**桌面端.** 从 [GitHub Releases](https://github.com/AminiamEva/Lineae/releases) 下载 Windows x64 或 macOS Apple Silicon 版本。具体功能和安装要求见发行说明。早期安装包可能未经签名或仅有临时签名；网页端与桌面端的渲染和编译功能可能不同。

[macOS 安装指南](docs/macos-distribution.md#install-and-verify-on-a-mac)

## 技术架构

ProseMirror 提供结构化编辑，MathLive 提供数学输入，感知源码的 LaTeX 层连接编辑模型与原生文件。渲染架构旨在结合流畅交互与 TeX 引擎提供的排版信息，最终排版以 TeX 为准。

[编辑器架构](docs/EDITOR_ARCHITECTURE.md) · [引擎选择](docs/dual-engine/ENGINE_RESOLUTION.md) · [精度与限制](docs/dual-engine/ACCURACY_MATRIX.md) · [文献 API](docs/bib-engine/API.md)

## 开发状态

Lineae 尚处于早期开发阶段。导入和可视化编辑覆盖逐步扩大的 LaTeX 子集；复杂宏包和自定义宏可能需要源码编辑。编辑后的结构可能采用不同的源码写法。精确排版一致性与通用无损往返仍是目标。目前优先改善渲染保真度、编辑可靠性和源码保留。

[实现路线图](docs/IMPLEMENTATION_ROADMAP.md) · [发行版本](https://github.com/AminiamEva/Lineae/releases)

## 从源码构建

网页应用需要 Node.js、npm 和 Python 3：

```sh
git clone https://github.com/AminiamEva/Lineae.git
cd Lineae
npm ci
npm run build
```

准备 MathLive 资源：

```sh
archive="$(npm pack mathlive@0.108.0 --silent)"
mkdir -p apps/web/vendor/mathlive
tar -xzf "$archive" -C apps/web/vendor/mathlive --strip-components=1 package/mathlive.min.js package/fonts
rm "$archive"
```

准备 TikZ 运行环境：

```sh
npm run vendor:tikz
```

```sh
python3 -m http.server 8000 --directory apps/web
```

打开: [localhost:8000](http://localhost:8000)

[桌面构建与打包指南](docs/desktop-preview.md). 贡献者应遵循现有测试与 CI 流程。

## 参与贡献

欢迎提交问题报告、可复现的 LaTeX 示例、文档改进及代码贡献。CLA 适用于外部贡献，实质性修订须重新明确接受。

[贡献指南](CONTRIBUTING.md) · [贡献者许可协议](CLA.md) · [中文正式文本](CLA.zh-CN.md)

## 许可证

除另有说明外，Lineae 采用 [AGPL-3.0-only](LICENSE)。第三方组件保留各自许可证。CircuiTikZ 编辑器改编自 [CircuiTikZ-Designer](https://github.com/Circuit2TikZ/CircuiTikZ-Designer)，浏览器端 TikZ 预览使用 [mp-tikz-wasm](https://github.com/jmckalex/mp-tikz-wasm)。

## 贡献者

<a href="https://github.com/AminiamEva/Lineae/graphs/contributors"><img src="https://contrib.rocks/image?repo=AminiamEva/lineae" alt="贡献者"></a>

Made with [contrib.rocks](https://contrib.rocks).
