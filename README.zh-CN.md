<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="apps/web/assets/brand/lineae-new-dark.png"><img src="apps/web/assets/brand/lineae-new-light.png" alt="Lineæ" width="207" height="96"></picture></p>

<h3 align="center">像写普通文档一样写 LaTeX</h3>
<p align="center">Lineae 是一款面向学术写作和技术文档的开源所见即所得 LaTeX 编辑器，直接读写原生 .tex 文件。</p>

<p align="center"><a href="https://lineae.aminiam.com/homepage/">官方网站</a> · <a href="https://lineae.aminiam.com/docs/">使用文档</a> · <a href="https://lineae.aminiam.com/">在线试用</a> · <a href="https://github.com/AminiamEva/Lineae/releases">下载</a> · <a href="https://github.com/AminiamEva/Lineae/issues">反馈问题</a></p>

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

## 为什么做 Lineae

使用TeX写论文时，每次调整公式、段落或图片，都要重新编译才能看到最终效果。我们想通过 Lineae 改变这种写作方式：直接在排好版的文档上编辑，文件仍然以原生 `.tex` 格式保存。我们希望编辑界面尽可能接近 TeX 实际编译出的文档。这也是目前最主要的开发方向。

## 主要功能

### 正文编辑

像使用普通文字处理软件一样修改正文、标题、列表和表格。支持常用格式设置、快捷键、撤销和重做，也可以在分页与连续阅读模式间切换。

<p align="center"><img src="docs/media/document-editing.webp" alt="正文编辑" width="100%"></p>

### 公式编辑

直接在正文中插入和修改行内公式与独立公式。既可以输入 LaTeX 命令，也可以用方向键在分式、积分、矩阵等结构中移动光标。

<p align="center"><img src="docs/media/math-editing.webp" alt="公式编辑" width="100%"></p>

### 文档与源码

提供文档、源码和分屏三种模式。可以直接打开已有的 `.tex` 文件，在可视化界面修改已支持的内容，遇到暂不支持的命令时则尽量保留源码，方便继续手动编辑。

<p align="center"><img src="docs/media/source-switching.webp" alt="文档与源码" width="100%"></p>

### 所见即所得

我们以 TeX 的实际编译结果为排版依据，包括字体、字间距、公式、换行和分页。目前正在完善渲染引擎，希望在不牺牲编辑流畅度的前提下，尽可能还原编译后的效果。

<p align="center"><img src="docs/media/typesetting-fidelity.webp" alt="所见即所得" width="100%"></p>

### TikZ 与电路图

内置 TikZ 源码编辑器和图形预览，也可以直接在 CircuiTikZ 编辑器中绘制电路图。绘制好的图形可以作为 LaTeX 代码插入文档，之后仍可修改。

<p align="center"><img src="docs/media/circuit-editing.webp" alt="电路编辑" width="100%"></p>

<p align="center"><img src="docs/media/tikz-editing.webp" alt="TikZ 源码编辑" width="100%"></p>

### 多文件项目

支持管理多个源文件及项目资源，并在已支持的 LaTeX 结构中插入图片、标签和交叉引用。此外，仓库还提供独立的 BibTeX/BibLaTeX 文献处理模块。

<p align="center"><img src="docs/media/project-editing.webp" alt="多文件项目" width="100%"></p>

[LaTeX 命令支持清单](docs/supported-commands.md)

## 开始使用

**网页版：** 访问 [lineae.aminiam.com](https://lineae.aminiam.com/) 即可使用。

**桌面版：** 可在 [GitHub Releases](https://github.com/AminiamEva/Lineae/releases) 下载 Windows x64 和 macOS（Apple 芯片）版本。具体功能和安装要求以各版本的发布说明为准。早期安装包可能没有正式签名；网页和桌面版支持的渲染、编译功能也可能有所区别。

[macOS 安装指南](docs/macos-distribution.md#install-and-verify-on-a-mac)

## 技术架构

编辑区基于 ProseMirror，公式输入使用 MathLive。LaTeX 解析与序列化模块负责在编辑器的文档模型和 .tex 源文件之间转换。渲染部分则以 TeX 引擎输出的排版信息为依据，兼顾编辑时的响应速度。

[编辑器架构](docs/EDITOR_ARCHITECTURE.md) · [引擎选择](docs/dual-engine/ENGINE_RESOLUTION.md) · [精度与限制](docs/dual-engine/ACCURACY_MATRIX.md) · [文献 API](docs/bib-engine/API.md)

## 开发进度

目前仍是早期开发版本，复杂宏包和自定义命令可能需要在源码模式下编辑。经过可视化编辑的代码也不一定保持原来的写法。我们现阶段主要解决排版与编译结果不一致、编辑稳定性以及 LaTeX 源码的保留问题，尚不能保证任意文档都能无损导入、编辑和导出。

[实现路线图](docs/IMPLEMENTATION_ROADMAP.md) · [发行版本](https://github.com/AminiamEva/Lineae/releases)

## 本地构建

先安装 Node.js 和 npm，然后执行：

```sh
git clone https://github.com/AminiamEva/Lineae.git
cd Lineae
npm ci
npm run build
```

安装 MathLive 前端资源：

```sh
archive="$(npm pack mathlive@0.108.0 --silent)"
mkdir -p apps/web/vendor/mathlive
tar -xzf "$archive" -C apps/web/vendor/mathlive --strip-components=1 package/mathlive.min.js package/fonts
rm "$archive"
```

准备 TikZ 依赖：

```sh
npm run vendor:tikz
```

```sh
npm start
```

启动本地服务后，访问 [localhost:8000](http://localhost:8000)。

桌面版的构建和打包方法见[构建指南](docs/desktop-preview.md)。提交代码前请按仓库现有流程运行相关测试。

## 参与贡献

欢迎提交 Bug、附有最小复现示例的 Issue，以及文档或代码方面的 PR。外部贡献者需要签署 CLA；协议内容如有实质性变更，需要重新签署。具体流程见下方贡献指南。

[贡献指南](CONTRIBUTING.md) · [CLA 英文译本](CLA.md) · [CLA 中文原文](CLA.zh-CN.md)

## 许可证

除另有说明外，本项目采用 [AGPL-3.0-only](LICENSE) 许可证，第三方组件仍适用其原有许可证。电路图编辑器基于 [CircuiTikZ-Designer](https://github.com/Circuit2TikZ/CircuiTikZ-Designer) 改造，浏览器中的 TikZ 预览使用 [mp-tikz-wasm](https://github.com/jmckalex/mp-tikz-wasm)。

## 贡献者

<a href="https://github.com/AminiamEva/Lineae/graphs/contributors"><img src="https://contrib.rocks/image?repo=AminiamEva/lineae" alt="贡献者"></a>

贡献者名单由 [contrib.rocks](https://contrib.rocks) 生成。
