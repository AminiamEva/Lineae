<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="apps/web/assets/brand/lineae-new-dark.png"><img src="apps/web/assets/brand/lineae-new-light.png" alt="Lineæ" width="207" height="96"></picture></p>

<h3 align="center">LaTeX を、もっと気軽に。</h3>
<p align="center">オープンソースの WYSIWYG LaTeX エディタ</p>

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

## Lineae とは

LaTeX で論文を書いていると、数式や図の位置を確認するたびにコンパイルが必要になります。Lineae は、組版後の見た目を確認しながら、ワープロ感覚で原稿を編集するためのエディタです。ファイル形式は通常の `.tex` のまま。TeX が実際に生成する紙面を編集画面でどこまで再現できるか、という点を重視して開発しています。

## 主な機能

### 文書編集

本文、見出し、箇条書き、表などを画面上で直接編集できます。基本的な書式設定やキーボードショートカット、アンドゥ・リドゥに対応しています。ページ単位の表示と連続表示を切り替えられます。

<p align="center"><img src="docs/media/document-editing.webp" alt="文書編集" width="100%"></p>

### 数式入力

本文中の数式も別行立ての数式も、その場で編集できます。LaTeX コマンドの入力に加え、分数や積分、行列の中でカーソルを移動する操作にも対応しています。

<p align="center"><img src="docs/media/math-editing.webp" alt="数式入力" width="100%"></p>

### ソースコードとの切り替え

文書表示、ソース表示、分割表示の三つのモードを用意しています。既存の `.tex` ファイルも開けます。未対応の記述はできる限りソースコードのまま残すため、必要に応じて手書きで修正できます。

<p align="center"><img src="docs/media/source-switching.webp" alt="ソースコードとの切り替え" width="100%"></p>

### 組版の再現性

フォント、字間、数式の配置、改行、改ページなどは TeX のコンパイル結果を基準としています。編集中の操作性を損なわずに、実際の紙面に近づけるための描画処理を開発しています。

<p align="center"><img src="docs/media/typesetting-fidelity.webp" alt="組版の再現性" width="100%"></p>

### TikZ・回路図

TikZ のコードを書きながらプレビューを確認できます。CircuiTikZ の GUI では回路図を描くこともできます。作成した図は画像ではなく LaTeX コードとして挿入できるので、後から修正できます。

<p align="center"><img src="docs/media/circuit-editing.webp" alt="回路編集" width="100%"></p>

<p align="center"><img src="docs/media/tikz-editing.webp" alt="TikZ ソース編集" width="100%"></p>

### 複数ファイルの管理

複数のソースファイルや関連ファイルを管理し、対応範囲内で図、ラベル、相互参照を挿入できます。BibTeX/BibLaTeX 用の独立した文献処理モジュールも用意しています。

<p align="center"><img src="docs/media/project-editing.webp" alt="複数ファイルの管理" width="100%"></p>

## はじめに

**Web 版：** [lineae.aminiam.com](https://lineae.aminiam.com/)

**デスクトップ版：** [GitHub Releases](https://github.com/AminiamEva/Lineae/releases) から Windows x64 および macOS Apple Silicon 向けのビルドを入手できます。機能とインストール要件はリリースノートを参照してください。初期の配布物は未署名またはアドホック署名の場合があります。Web 版とデスクトップ版の描画・コンパイル機能は異なることがあります。

[macOS インストールガイド](docs/macos-distribution.md#install-and-verify-on-a-mac)

## アーキテクチャ

文書編集には ProseMirror、数式入力には MathLive を採用しています。LaTeX の解析・書き出し処理がエディタ内部の文書モデルと .tex ファイルをつなぎます。描画部分は TeX エンジンの組版情報を利用しながら、編集時の応答性を確保できるよう設計しています。

[エディタの設計](docs/EDITOR_ARCHITECTURE.md) · [エンジンの選択](docs/dual-engine/ENGINE_RESOLUTION.md) · [精度と制限](docs/dual-engine/ACCURACY_MATRIX.md) · [文献 API](docs/bib-engine/API.md)

## 開発状況

まだ開発初期のため、複雑なパッケージや自作マクロはソースを直接編集する必要がある場合があります。GUI で編集すると元のコードの書き方が変わることもあります。当面は組版精度と編集の安定性、ソースの保持を改善していきます。あらゆる文書を無損失で読み込み・編集・保存できる段階には至っていません。

[実装ロードマップ](docs/IMPLEMENTATION_ROADMAP.md) · [リリース](https://github.com/AminiamEva/Lineae/releases)

## Web 版をビルドする

Node.js、npm、Python 3 をインストールしてから、以下を実行します。

```sh
git clone https://github.com/AminiamEva/Lineae.git
cd Lineae
npm ci
npm run build
```

続いて MathLive のアセットを配置します。

```sh
archive="$(npm pack mathlive@0.108.0 --silent)"
mkdir -p apps/web/vendor/mathlive
tar -xzf "$archive" -C apps/web/vendor/mathlive --strip-components=1 package/mathlive.min.js package/fonts
rm "$archive"
```

TikZ の実行に必要なファイルを取得します。

```sh
npm run vendor:tikz
```

```sh
python3 -m http.server 8000 --directory apps/web
```

サーバーを起動したら、[localhost:8000](http://localhost:8000) にアクセスしてください。

デスクトップ版のビルド方法は[こちら](docs/desktop-preview.md)。変更を提出する際は既存のテスト・CI の手順に従ってください。

## コントリビューション

不具合の報告や最小限の再現コード、ドキュメントの修正、プルリクエストなどを歓迎します。外部コントリビューターには CLA への同意をお願いしています。契約に重要な変更があった場合は再同意が必要です。手順は以下のガイドをご覧ください。

[貢献ガイド](CONTRIBUTING.md) · [貢献者ライセンス契約](CLA.md) · [中国語の正文](CLA.zh-CN.md)

## ライセンス

特記のない限り [AGPL-3.0-only](LICENSE) で公開されます。第三者のコンポーネントにはそれぞれのライセンスが適用されます。CircuiTikZ エディタは [CircuiTikZ-Designer](https://github.com/Circuit2TikZ/CircuiTikZ-Designer) をベースとし、ブラウザの TikZ プレビューには [mp-tikz-wasm](https://github.com/jmckalex/mp-tikz-wasm) を使用しています。

## 貢献者

<a href="https://github.com/AminiamEva/Lineae/graphs/contributors"><img src="https://contrib.rocks/image?repo=AminiamEva/lineae" alt="貢献者"></a>

[contrib.rocks](https://contrib.rocks) で作成。
