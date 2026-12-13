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

### 原生 LaTeX 与源码保真

直接打开和编辑原生 `.tex` 文件，在文档、源码和分屏模式之间切换。局部源码补丁保留未修改的正文、注释、空白及命令写法；源码块支持直接编辑。

<p align="center"><img src="docs/media/source-switching.webp" alt="文档与源码" width="100%"></p>

### 实时编辑与 TeX 排版

编辑时即时呈现排版结果，以 TeX 编译结果为字体、间距、公式、换行及分页的依据，通过混合渲染架构异步获取精确排版信息。

<p align="center"><img src="docs/media/typesetting-fidelity.webp" alt="所见即所得" width="100%"></p>

### TikZ 与电路图

内置 TikZ 源码编辑器和图形预览，也可以直接在 CircuiTikZ 编辑器中绘制电路图。绘制好的图形可以作为 LaTeX 代码插入文档，之后仍可修改。

<p align="center"><img src="docs/media/circuit-editing.webp" alt="电路编辑" width="100%"></p>

<p align="center"><img src="docs/media/tikz-editing.webp" alt="TikZ 源码编辑" width="100%"></p>

### 多文件项目

支持管理多个源文件及项目资源，并在已支持的 LaTeX 结构中插入图片、标签和交叉引用。此外，仓库还提供独立的 BibTeX/BibLaTeX 文献处理模块。

<p align="center"><img src="docs/media/project-editing.webp" alt="多文件项目" width="100%"></p>

### 模板与工作区

内置模板库提供本地缩略图和多语言模板。桌面启动页支持新建文档、访问最近文档和打开已有项目。

[LaTeX 命令支持清单](docs/supported-commands.md)

## 相关编辑器对比

[完整功能对比表（英文）](README.md#comparison-with-related-editors)

## 开始使用

**网页版：** 访问 [lineae.aminiam.com](https://lineae.aminiam.com/) 即可使用。

**桌面版：** 可在 [GitHub Releases](https://github.com/AminiamEva/Lineae/releases) 下载 Windows x64 和 macOS（Apple 芯片）版本。具体功能和安装要求以各版本的发布说明为准。早期安装包可能没有正式签名；网页和桌面版支持的渲染、编译功能也可能有所区别。

[macOS 安装指南](docs/macos-distribution.md#install-and-verify-on-a-mac)

## 技术架构

技术架构由四层组成：结构化编辑、源码同步、排版及应用层。编辑层负责文档事务、公式、选区和撤销重做；源码层负责解析、映射及局部补丁；排版层协调即时布局与异步 TeX 排版；应用层共享网页编辑器与原生桌面外壳。

[引擎选择](docs/dual-engine/ENGINE_RESOLUTION.md) · [精度与限制](docs/dual-engine/ACCURACY_MATRIX.md) · [文献 API](docs/bib-engine/API.md)

## 开发进度

当前开发重点：扩展无损往返内核，完善异步排版矫正，扩大 TeX 引擎及宏包兼容范围，稳定桌面发行版与编辑交互，并引入实时协作。

[发行版本](https://github.com/AminiamEva/Lineae/releases)

## 本地构建

先安装 Node.js 和 npm，然后执行：

```sh
git clone https://github.com/AminiamEva/Lineae.git
cd Lineae
npm ci
npm run vendor:mathlive
npm run vendor:tikz
npm run build
npm start
```

启动本地服务后，访问 [localhost:8000](http://localhost:8000)。

桌面版的构建和打包方法见[构建指南](docs/desktop-preview.md)。提交代码前请按仓库现有流程运行相关测试。

## 参与贡献

欢迎提交 Bug、附有最小复现示例的 Issue，以及文档或代码方面的 PR。外部贡献者需要签署 CLA；协议内容如有实质性变更，需要重新签署。具体流程见下方贡献指南。

[贡献指南](CONTRIBUTING.md) · [CLA 英文译本](CLA.md) · [CLA 中文原文](CLA.zh-CN.md)

## 许可证

除另有说明外，本项目采用 [AGPL-3.0-only](LICENSE) 许可证。第三方组件适用各自许可证，见[第三方声明](THIRD_PARTY_NOTICES.md)。

## 贡献者

<a href="https://github.com/AminiamEva/Lineae/graphs/contributors"><img src="https://contrib.rocks/image?repo=AminiamEva/lineae" alt="贡献者"></a>

