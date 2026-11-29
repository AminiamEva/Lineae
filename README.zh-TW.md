<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="apps/web/assets/brand/lineae-new-dark.png"><img src="apps/web/assets/brand/lineae-new-light.png" alt="Lineæ" width="207" height="96"></picture></p>

<h3 align="center">像編輯一般文件一樣使用 LaTeX</h3>
<p align="center">開放原始碼的所見即所得 LaTeX 編輯器</p>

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

## 為什麼要做 Lineae？

用 LaTeX 寫論文時，常常要等到編譯完才知道公式、段落或圖片排得好不好。Lineae 希望讓使用者直接在排版後的文件上修改內容，同時保留原生的 `.tex` 檔案。我們正在開發的重點，是讓編輯畫面儘可能接近 TeX 的實際輸出。

## 主要功能

### 文件編輯

像使用一般文書處理軟體一樣修改內文、標題、清單與表格。支援常用的格式設定、快速鍵、復原與重做，並可切換分頁或連續檢視。

<p align="center"><img src="docs/media/document-editing.webp" alt="文件編輯" width="100%"></p>

### 數學式編輯

直接在文件中修改行內及獨立數學式。可以輸入 LaTeX 指令，也能用方向鍵在分式、積分、矩陣等結構之間移動游標。

<p align="center"><img src="docs/media/math-editing.webp" alt="數學式編輯" width="100%"></p>

### 文件與原始碼

提供文件、原始碼及分割畫面三種模式。可以開啟現有的 `.tex` 檔案，直接修改已支援的內容；尚未支援的指令則會儘量保留原始碼，方便手動編輯。

<p align="center"><img src="docs/media/source-switching.webp" alt="文件與原始碼" width="100%"></p>

### 所見即所得

以 TeX 實際編譯出的文件為排版依據，包括字型、間距、數學式、換行與分頁。目前正改進算圖架構，希望在維持流暢操作的同時，儘可能還原編譯結果。

<p align="center"><img src="docs/media/typesetting-fidelity.webp" alt="所見即所得" width="100%"></p>

### TikZ 與電路圖

內建 TikZ 原始碼編輯器及圖形預覽，也能透過 CircuiTikZ 的圖形介面繪製電路。完成的圖形會以 LaTeX 程式碼插入文件，日後仍可修改。

<p align="center"><img src="docs/media/circuit-editing.webp" alt="電路編輯" width="100%"></p>

<p align="center"><img src="docs/media/tikz-editing.webp" alt="TikZ 原始碼編輯" width="100%"></p>

### 多檔案專案

可以管理多份原始檔與專案資源，並在已支援的 LaTeX 結構中插入圖片、標籤及交互參照。儲存庫內另有獨立的 BibTeX/BibLaTeX 參考文獻模組。

<p align="center"><img src="docs/media/project-editing.webp" alt="多檔案專案" width="100%"></p>

## 開始使用

**網頁版：** 直接前往 [lineae.aminiam.com](https://lineae.aminiam.com/) 即可使用。

**桌面版：** 可在 [GitHub Releases](https://github.com/AminiamEva/Lineae/releases) 下載 Windows x64 與 macOS（Apple 晶片）版本。功能與安裝需求請參閱各版本的發行說明。早期安裝套件可能未經正式簽署，網頁版與桌面版支援的算圖及編譯功能也可能不同。

[macOS 安裝指南](docs/macos-distribution.md#install-and-verify-on-a-mac)

## 架構

文件編輯器採用 ProseMirror，數學式輸入採用 MathLive。LaTeX 解析與序列化模組負責在編輯器的文件模型和 .tex 檔案之間轉換。算圖架構以 TeX 引擎的排版資訊為依據，同時考量編輯時的反應速度。

[編輯器架構](docs/EDITOR_ARCHITECTURE.md) · [引擎選擇](docs/dual-engine/ENGINE_RESOLUTION.md) · [精度與限制](docs/dual-engine/ACCURACY_MATRIX.md) · [文獻 API](docs/bib-engine/API.md)

## 開發進度

目前仍是早期開發版本。複雜的套件與自訂巨集可能需要手動修改原始碼；透過視覺介面編輯後，程式碼的寫法也可能改變。現階段以改善排版精確度、編輯穩定性及原始碼保留為主，尚無法保證任何文件都能無損地匯入、編輯及匯出。

[實作路線圖](docs/IMPLEMENTATION_ROADMAP.md) · [發行版本](https://github.com/AminiamEva/Lineae/releases)

## 在本機建置

請先安裝 Node.js、npm 與 Python 3，再執行：

```sh
git clone https://github.com/AminiamEva/Lineae.git
cd Lineae
npm ci
npm run build
```

安裝 MathLive 前端資源：

```sh
archive="$(npm pack mathlive@0.108.0 --silent)"
mkdir -p apps/web/vendor/mathlive
tar -xzf "$archive" -C apps/web/vendor/mathlive --strip-components=1 package/mathlive.min.js package/fonts
rm "$archive"
```

準備 TikZ 相依套件：

```sh
npm run vendor:tikz
```

```sh
python3 -m http.server 8000 --directory apps/web
```

啟動本機伺服器後，前往 [localhost:8000](http://localhost:8000)。

桌面版建置與封裝方式請參閱[建置指南](docs/desktop-preview.md)。提交程式碼前請依儲存庫現有流程執行相關測試。

## 參與貢獻

歡迎回報問題、提供可重現問題的最小範例，以及提交文件或程式碼的 PR。外部貢獻者須簽署 CLA；協議若有實質變更，須重新同意。詳細流程請參閱下方的貢獻指南。

[貢獻指南](CONTRIBUTING.md) · [CLA 英文譯本](CLA.md) · [CLA 中文原文](CLA.zh-CN.md)

## 授權

除另有說明外，Lineae 採用 [AGPL-3.0-only](LICENSE)。第三方元件保留各自授權。CircuiTikZ 編輯器改編自 [CircuiTikZ-Designer](https://github.com/Circuit2TikZ/CircuiTikZ-Designer)，瀏覽器端 TikZ 預覽使用 [mp-tikz-wasm](https://github.com/jmckalex/mp-tikz-wasm)。

## 貢獻者

<a href="https://github.com/AminiamEva/Lineae/graphs/contributors"><img src="https://contrib.rocks/image?repo=AminiamEva/lineae" alt="貢獻者"></a>

貢獻者名單由 [contrib.rocks](https://contrib.rocks) 產生。
