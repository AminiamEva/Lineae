<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="apps/web/assets/brand/lineae-new-dark.png"><img src="apps/web/assets/brand/lineae-new-light.png" alt="Lineæ" width="207" height="96"></picture></p>

<h3 align="center">像編輯一般文件一樣使用 LaTeX</h3>
<p align="center">開放原始碼的所見即所得 LaTeX 編輯器</p>

<p align="center"><a href="https://lineae.aminiam.com/homepage/">官方網站</a> · <a href="https://lineae.aminiam.com/docs/">使用文件</a> · <a href="https://lineae.aminiam.com/">線上試用</a> · <a href="https://github.com/AminiamEva/Lineae/releases">下載</a> · <a href="https://github.com/AminiamEva/Lineae/issues">回報問題</a></p>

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

## 為什麼要做 Lineae？

Lineae 是面向學術寫作與技術文件的視覺化 LaTeX 編輯器，將文書處理軟體的操作方式帶入數學文件，直接讀寫原生 `.tex` 檔案。

Lineae 將 TeX 排版融入編輯畫面，結合頁面內直接編輯、原生 LaTeX 原始碼與即時排版。

## 主要功能

### 文件編輯

像使用一般文書處理軟體一樣修改內文、標題、清單與表格。支援常用的格式設定、快速鍵、復原與重做，並可切換分頁或連續檢視。

<p align="center"><img src="docs/media/document-editing.webp" alt="文件編輯" width="100%"></p>

### 數學式編輯

直接在文件中修改行內及獨立數學式。可以輸入 LaTeX 指令，也能用方向鍵在分式、積分、矩陣等結構之間移動游標。

<p align="center"><img src="docs/media/math-editing.webp" alt="數學式編輯" width="100%"></p>

### 原生 LaTeX 與原始碼保真

在文件、原始碼及分割畫面中直接編輯原生 `.tex` 檔案。局部修補保留未修改的文字、註解、空白及指令寫法。

<p align="center"><img src="docs/media/source-switching.webp" alt="文件與原始碼" width="100%"></p>

### 即時編輯與 TeX 排版

即時呈現編輯結果，以 TeX 編譯結果為排版依據，透過混合渲染架構非同步取得排版資訊。

<p align="center"><img src="docs/media/typesetting-fidelity.webp" alt="所見即所得" width="100%"></p>

### TikZ 與電路圖

內建 TikZ 原始碼編輯器及圖形預覽，也能透過 CircuiTikZ 的圖形介面繪製電路。完成的圖形會以 LaTeX 程式碼插入文件，日後仍可修改。

<p align="center"><img src="docs/media/circuit-editing.webp" alt="電路編輯" width="100%"></p>

<p align="center"><img src="docs/media/tikz-editing.webp" alt="TikZ 原始碼編輯" width="100%"></p>

### 多檔案專案

可以管理多份原始檔與專案資源，並在已支援的 LaTeX 結構中插入圖片、標籤及交互參照。儲存庫內另有獨立的 BibTeX/BibLaTeX 參考文獻模組。

<p align="center"><img src="docs/media/project-editing.webp" alt="多檔案專案" width="100%"></p>

### 範本與工作區

內建多語言範本與本機縮圖。桌面啟動畫面提供新建文件、最近文件及既有專案。

[支援的 LaTeX 指令（英文）](docs/supported-commands.md)

## 相關編輯器比較

| 功能 | Lineæ | Overleaf | TeXmacs | LyX | Texpile |
| --- | --- | --- | --- | --- | --- |
| 原生 `.tex` 支援 | ✅ | ✅ | ❌ 僅匯入與匯出 | ❌ 僅匯入與匯出 | ✅ |
| 即時排版回饋 | ✅ | 🟡 自動重新編譯，非逐次輸入排版 | ✅ 原生即時排版，非 LaTeX 輸出 | 🟡 WYSIWYM，部分元素即時預覽 | ✅ |
| 直接在排版頁面編輯 | ✅ | ❌ | ✅ | ❌ | ❌ |
| 視覺化內容編輯 | ✅ | 🟡 獨立視覺化編輯區 | ✅ | ✅ | 🟡 流式內文編輯；數學式等結構使用專用編輯器 |
| 非 LaTeX 使用者的易用性 | ✅ | 🟡 基本編輯容易上手，進階功能需要 LaTeX 知識 | ✅ | 🟡 需熟悉操作介面 | ✅ |
| 多 TeX 引擎支援 | 🟡 XeLaTeX 與 LuaLaTeX 大致完善；pdfLaTeX 開發中 | ✅ | ❌ 獨立排版引擎 | ✅ | ✅ 即時預覽僅支援 LuaLaTeX |
| LaTeX 巨集套件支援 | 🟡 支援巨集套件編譯，視覺化編輯範圍有限 | ✅ | ❌ 獨立文件模型與排版引擎 | 🟡 支援巨集套件，原生視覺化編輯範圍有限 | 🟡 支援巨集套件編譯，視覺化編輯範圍有限 |
| 專案成熟度 | 🟡 新興專案，持續開發中 | ✅ 成熟的主流線上 LaTeX 編輯器 | ✅ | ✅ | 🟡 |
| 網頁版 | ✅ | ✅ | ❌ | ❌ | 🟡 協作工作階段支援瀏覽器編輯 |
| 多人即時協作 | ▶️ 規劃中 | ✅ | 🟡 實驗性支援 | ❌ | ✅ |
| 本機離線使用 | ✅ | 🟡 需自行架設 | ✅ | ✅ | ✅ |

✅ 支援／成熟 · 🟡 部分支援、有限支援或開發中 · ❌ 不支援 · ▶️ 規劃中

## 開始使用

**網頁版：** 直接前往 [lineae.aminiam.com](https://lineae.aminiam.com/) 即可使用。

**桌面版：** 從 [GitHub Releases](https://github.com/AminiamEva/Lineae/releases) 下載 Windows x64 或 macOS Apple 晶片版本。參見 [macOS 安裝指南](docs/macos-distribution.md#install-and-verify-on-a-mac)。

## 架構

架構分為結構化編輯、原始碼同步、排版及應用四層，分別管理文件交易、LaTeX 解析與局部修補、即時與非同步 TeX 排版，以及網頁與桌面應用程式。

[引擎選擇](docs/dual-engine/ENGINE_RESOLUTION.md) · [精度與限制](docs/dual-engine/ACCURACY_MATRIX.md) · [文獻 API](docs/bib-engine/API.md)

## 開發進度

目前開發重點：無損往返、非同步排版校正、TeX 引擎與巨集套件相容性、桌面版本穩定性及即時協作。

[發行版本](https://github.com/AminiamEva/Lineae/releases)

## 在本機建置

請先安裝 Node.js 與 npm，再執行：

```sh
git clone https://github.com/AminiamEva/Lineae.git
cd Lineae
npm ci
npm run vendor:mathlive
npm run vendor:tikz
npm run build
npm start
```

啟動本機伺服器後，前往 [localhost:8000](http://localhost:8000)。

桌面版建置與封裝方式請參閱[建置指南](docs/desktop-preview.md)。提交程式碼前請依儲存庫現有流程執行相關測試。

## 參與貢獻

歡迎回報問題、提供可重現問題的最小範例，以及提交文件或程式碼的 PR。外部貢獻者須簽署 CLA；協議若有實質變更，須重新同意。詳細流程請參閱下方的貢獻指南。

[貢獻指南](CONTRIBUTING.md) · [CLA 英文譯本](CLA.md) · [CLA 中文原文](CLA.zh-CN.md)

## 授權

除另有說明外，Lineae 採用 [AGPL-3.0-only](LICENSE)。第三方元件保留各自授權，見[第三方聲明](apps/web/assets/notices/)與[授權條款](apps/web/assets/licenses/)。

## 貢獻者

<a href="https://github.com/AminiamEva/Lineae/graphs/contributors"><img src="https://contrib.rocks/image?repo=AminiamEva/lineae" alt="貢獻者"></a>

