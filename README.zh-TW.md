<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="apps/web/assets/brand/lineae-new-dark.png"><img src="apps/web/assets/brand/lineae-new-light.png" alt="Lineæ" width="207" height="96"></picture></p>

<h3 align="center">自然書寫，精美排版。</h3>
<p align="center">開放原始碼的所見即所得 LaTeX 編輯器。</p>

<p align="center"><a href="https://lineae.aminiam.com/">線上試用</a> · <a href="https://github.com/AminiamEva/Lineae/releases">下載</a> · <a href="https://github.com/AminiamEva/Lineae/issues">回報問題</a></p>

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

<p align="center"><img src="docs/media/overview.png" alt="Lineae 數學文件編輯介面" width="100%"></p>

## 關於

Lineae 是面向學術及技術寫作的視覺化 LaTeX 編輯器，以一般 .tex 檔案為核心，將文書處理體驗帶入數學文件。目標是將 TeX 排版融入編輯介面，使編輯畫面與編譯結果一致。專案仍在開發，目前尚無法保證完全一致。

## 功能

### 直接在頁面上書寫

編輯段落、標題、清單及表格，使用熟悉的格式工具、快捷鍵、復原與重做。支援分頁及連續檢視。

<p align="center"><img src="docs/media/document-editing.webp" alt="直接在頁面上書寫" width="100%"></p>

### 原位編輯數學式

直接編輯行內及獨立數學式，輸入 LaTeX 指令，並以鍵盤在分數、積分及矩陣等結構中移動。

<p align="center"><img src="docs/media/math-editing.webp" alt="原位編輯數學式" width="100%"></p>

### 視覺化編輯，原生 LaTeX

在文件、原始碼及分割檢視間切換。開啟一般 .tex 檔案，視覺化編輯支援的結構，隨時回到原始碼。尚未支援的結構盡可能保留原始碼。

<p align="center"><img src="docs/media/source-switching.webp" alt="視覺化編輯，原生 LaTeX" width="100%"></p>

### 追求忠實排版

以 TeX 編譯結果為準，涵蓋字型、間距、數學排版、換行及頁面幾何。渲染架構正朝兼顧流暢編輯與 TeX 排版資訊的方向發展。

<p align="center"><img src="docs/media/typesetting-fidelity.webp" alt="追求忠實排版" width="100%"></p>

### 在 LaTeX 中繪圖

編輯 TikZ 原始碼並查看渲染預覽，或以視覺化 CircuiTikZ 設計器繪製電路。結果可作為 LaTeX 而非點陣圖插入。

<p align="center"><img src="docs/media/circuit-editing.webp" alt="電路編輯" width="100%"></p>

<p align="center"><img src="docs/media/tikz-editing.webp" alt="TikZ 原始碼編輯" width="100%"></p>

### 管理 LaTeX 專案

整理文件及資源、編輯多個原始檔，並在支援範圍內插入圖片、標籤及參照。儲存庫亦包含獨立的 BibTeX/BibLaTeX 模組。

<p align="center"><img src="docs/media/project-editing.webp" alt="管理 LaTeX 專案" width="100%"></p>

## 開始使用

**網頁版.** [lineae.aminiam.com](https://lineae.aminiam.com/)

**桌面版.** 從 [GitHub Releases](https://github.com/AminiamEva/Lineae/releases) 下載 Windows x64 或 macOS Apple Silicon 版本。功能及安裝需求請參閱發行說明。早期套件可能未簽署或僅採用臨時簽署；網頁版與桌面版的渲染及編譯功能可能不同。

[macOS 安裝指南](docs/macos-distribution.md#install-and-verify-on-a-mac)

## 架構

以 ProseMirror 進行結構化編輯，MathLive 提供數學輸入，可識別原始碼的 LaTeX 層連接編輯模型與原生檔案。渲染架構旨在結合流暢互動與 TeX 引擎的排版資訊，最終排版以 TeX 為準。

[編輯器架構](docs/EDITOR_ARCHITECTURE.md) · [引擎選擇](docs/dual-engine/ENGINE_RESOLUTION.md) · [精度與限制](docs/dual-engine/ACCURACY_MATRIX.md) · [文獻 API](docs/bib-engine/API.md)

## 開發狀態

Lineae 仍處於早期開發階段。匯入與視覺化編輯支援逐步擴大的 LaTeX 子集；複雜套件及自訂巨集可能需要編輯原始碼。編輯後的結構可能採用不同的原始碼寫法。精確排版一致性與通用無損往返仍是目標。目前優先改善渲染保真度、編輯可靠性與原始碼保留。

[實作路線圖](docs/IMPLEMENTATION_ROADMAP.md) · [發行版本](https://github.com/AminiamEva/Lineae/releases)

## 從原始碼建置

網頁版需要 Node.js、npm 及 Python 3：

```sh
git clone https://github.com/AminiamEva/Lineae.git
cd Lineae
npm ci
npm run build
```

準備 MathLive 資源：

```sh
archive="$(npm pack mathlive@0.108.0 --silent)"
mkdir -p apps/web/vendor/mathlive
tar -xzf "$archive" -C apps/web/vendor/mathlive --strip-components=1 package/mathlive.min.js package/fonts
rm "$archive"
```

準備 TikZ 執行環境：

```sh
npm run vendor:tikz
```

```sh
python3 -m http.server 8000 --directory apps/web
```

開啟: [localhost:8000](http://localhost:8000)

[桌面版建置與封裝指南](docs/desktop-preview.md). 貢獻者應遵循現有測試及 CI 流程。

## 參與貢獻

歡迎回報問題、提供可重現的 LaTeX 範例、改善文件及貢獻程式碼。CLA 適用於外部貢獻，實質修訂須重新明確同意。

[貢獻指南](CONTRIBUTING.md) · [貢獻者授權協議](CLA.md) · [中文正式文本](CLA.zh-CN.md)

## 授權

除另有說明外，Lineae 採用 [AGPL-3.0-only](LICENSE)。第三方元件保留各自授權。CircuiTikZ 編輯器改編自 [CircuiTikZ-Designer](https://github.com/Circuit2TikZ/CircuiTikZ-Designer)，瀏覽器端 TikZ 預覽使用 [mp-tikz-wasm](https://github.com/jmckalex/mp-tikz-wasm)。

## 貢獻者

<a href="https://github.com/AminiamEva/Lineae/graphs/contributors"><img src="https://contrib.rocks/image?repo=AminiamEva/lineae" alt="貢獻者"></a>

Made with [contrib.rocks](https://contrib.rocks).
