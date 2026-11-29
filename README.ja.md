<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="apps/web/assets/brand/lineae-new-dark.png"><img src="apps/web/assets/brand/lineae-new-light.png" alt="Lineæ" width="207" height="96"></picture></p>

<h3 align="center">自然に書き、美しく組版する。</h3>
<p align="center">オープンソースの WYSIWYG LaTeX エディタ。</p>

<p align="center"><a href="https://lineae.aminiam.com/">オンラインで試す</a> · <a href="https://github.com/AminiamEva/Lineae/releases">ダウンロード</a> · <a href="https://github.com/AminiamEva/Lineae/issues">問題を報告</a></p>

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

<p align="center"><img src="docs/media/overview.png" alt="Lineae の数式文書編集画面" width="100%"></p>

## Lineae について

Lineae は学術・技術文書向けのビジュアル LaTeX エディタです。通常の .tex ファイルを中心に、ワープロのような編集体験を数式のある文書に取り入れます。TeX の組版を編集画面に反映し、コンパイル結果との一致を目指します。開発中のため完全な一致はまだ保証されません。

## 機能

### ページ上で直接編集

段落、見出し、リスト、表を直接編集できます。書式設定、ショートカット、元に戻す・やり直す操作に対応し、ページ表示と連続表示を選べます。

<p align="center"><img src="docs/media/document-editing.webp" alt="ページ上で直接編集" width="100%"></p>

### その場で数式を編集

インライン数式と別行立て数式を直接編集し、LaTeX コマンドを入力できます。分数、積分、行列などの構造をキーボードで移動できます。

<p align="center"><img src="docs/media/math-editing.webp" alt="その場で数式を編集" width="100%"></p>

### ビジュアル編集とネイティブ LaTeX

文書・ソース・分割ビューを切り替え、通常の .tex ファイルを開いて対応する構造を編集できます。未対応の構造は可能な限りソースとして保持します。

<p align="center"><img src="docs/media/source-switching.webp" alt="ビジュアル編集とネイティブ LaTeX" width="100%"></p>

### 忠実な組版を目指して

TeX のコンパイル結果を基準にフォント、間隔、数式配置、改行、ページ寸法の再現を目指します。快適な操作と TeX 由来のレイアウト情報を両立する描画基盤を開発中です。

<p align="center"><img src="docs/media/typesetting-fidelity.webp" alt="忠実な組版を目指して" width="100%"></p>

### LaTeX で図を作成

TikZ のソースを編集して描画結果を確認したり、ビジュアル CircuiTikZ デザイナーで回路を描いたりできます。結果はビットマップではなく LaTeX として挿入できます。

<p align="center"><img src="docs/media/circuit-editing.webp" alt="回路編集" width="100%"></p>

<p align="center"><img src="docs/media/tikz-editing.webp" alt="TikZ ソース編集" width="100%"></p>

### LaTeX プロジェクトの管理

文書と関連ファイルを整理し、複数のソースを編集できます。対応範囲内で図、ラベル、参照を挿入でき、独立した BibTeX/BibLaTeX モジュールも同梱しています。

<p align="center"><img src="docs/media/project-editing.webp" alt="LaTeX プロジェクトの管理" width="100%"></p>

## はじめに

**Web 版.** [lineae.aminiam.com](https://lineae.aminiam.com/)

**デスクトップ版.** [GitHub Releases](https://github.com/AminiamEva/Lineae/releases) から Windows x64 および macOS Apple Silicon 向けのビルドを入手できます。機能とインストール要件はリリースノートを参照してください。初期の配布物は未署名またはアドホック署名の場合があります。Web 版とデスクトップ版の描画・コンパイル機能は異なることがあります。

[macOS インストールガイド](docs/macos-distribution.md#install-and-verify-on-a-mac)

## アーキテクチャ

構造化編集に ProseMirror、数式入力に MathLive を使用し、ソースを認識する LaTeX 層が編集モデルとネイティブファイルを結びます。応答性の高い編集画面と TeX エンジン由来のレイアウト情報を組み合わせ、最終組版は TeX を基準とする設計です。

[エディタの設計](docs/EDITOR_ARCHITECTURE.md) · [エンジンの選択](docs/dual-engine/ENGINE_RESOLUTION.md) · [精度と制限](docs/dual-engine/ACCURACY_MATRIX.md) · [文献 API](docs/bib-engine/API.md)

## 開発状況

初期開発段階です。読み込みとビジュアル編集の対応範囲は拡大中ですが、複雑なパッケージや独自マクロにはソース編集が必要な場合があります。編集後のソース表現が変わることもあります。完全なレイアウト一致と一般的な無損失の往復変換は今後の目標です。描画の忠実度、編集の信頼性、ソースの保持を優先します。

[実装ロードマップ](docs/IMPLEMENTATION_ROADMAP.md) · [リリース](https://github.com/AminiamEva/Lineae/releases)

## ソースからビルド

Web 版には Node.js、npm、Python 3 が必要です。

```sh
git clone https://github.com/AminiamEva/Lineae.git
cd Lineae
npm ci
npm run build
```

MathLive のアセットを準備します。

```sh
archive="$(npm pack mathlive@0.108.0 --silent)"
mkdir -p apps/web/vendor/mathlive
tar -xzf "$archive" -C apps/web/vendor/mathlive --strip-components=1 package/mathlive.min.js package/fonts
rm "$archive"
```

TikZ ランタイムを準備します。

```sh
npm run vendor:tikz
```

```sh
python3 -m http.server 8000 --directory apps/web
```

開く: [localhost:8000](http://localhost:8000)

[デスクトップ版のビルドガイド](docs/desktop-preview.md). 貢献時は既存のテストと CI の手順に従ってください。

## コントリビュート

バグ報告、再現可能な LaTeX の例、ドキュメントやコードの改善を歓迎します。外部からの貢献には CLA が適用され、重要な改訂時は改めて明示的な同意が必要です。

[貢献ガイド](CONTRIBUTING.md) · [貢献者ライセンス契約](CLA.md) · [中国語の正文](CLA.zh-CN.md)

## ライセンス

特記のない限り [AGPL-3.0-only](LICENSE) で公開されます。第三者のコンポーネントにはそれぞれのライセンスが適用されます。CircuiTikZ エディタは [CircuiTikZ-Designer](https://github.com/Circuit2TikZ/CircuiTikZ-Designer) をベースとし、ブラウザの TikZ プレビューには [mp-tikz-wasm](https://github.com/jmckalex/mp-tikz-wasm) を使用しています。

## 貢献者

<a href="https://github.com/AminiamEva/Lineae/graphs/contributors"><img src="https://contrib.rocks/image?repo=AminiamEva/lineae" alt="貢献者"></a>

Made with [contrib.rocks](https://contrib.rocks).
