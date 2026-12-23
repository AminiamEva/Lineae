<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="apps/web/assets/brand/lineae-new-dark.png"><img src="apps/web/assets/brand/lineae-new-light.png" alt="Lineæ" width="207" height="96"></picture></p>

<h3 align="center">LaTeX を、もっと気軽に。</h3>
<p align="center">オープンソースの WYSIWYG LaTeX エディタ</p>

<p align="center"><a href="https://lineae.aminiam.com/homepage/">公式サイト</a> · <a href="https://lineae.aminiam.com/docs/">ドキュメント</a> · <a href="https://lineae.aminiam.com/">オンラインで試す</a> · <a href="https://github.com/AminiamEva/Lineae/releases">ダウンロード</a> · <a href="https://github.com/AminiamEva/Lineae/issues">問題を報告</a></p>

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

Lineae は、学術論文や技術文書のためのビジュアル LaTeX エディタです。ワープロに近い操作で数式を含む文書を編集でき、通常の `.tex` ファイルをそのまま読み書きできます。

TeX の組版を編集画面に取り込み、紙面上での直接編集と LaTeX ソースの操作、応答性の高い組版を一つの環境で実現します。

## 主な機能

### 文書編集

本文、見出し、箇条書き、表などを画面上で直接編集できます。基本的な書式設定やキーボードショートカット、アンドゥ・リドゥに対応しています。ページ単位の表示と連続表示を切り替えられます。

<p align="center"><img src="docs/media/document-editing.webp" alt="文書編集" width="100%"></p>

### 数式入力

本文中の数式も別行立ての数式も、その場で編集できます。LaTeX コマンドの入力に加え、分数や積分、行列の中でカーソルを移動する操作にも対応しています。

<p align="center"><img src="docs/media/math-editing.webp" alt="数式入力" width="100%"></p>

### ネイティブ LaTeX とソースの保持

ネイティブ `.tex` ファイルを文書・ソース・分割ビューで編集します。対応する編集では局所的なソース更新により、変更していないテキスト、コメント、空白、コマンド表記を保持します。

<p align="center"><img src="docs/media/source-switching.webp" alt="ソースコードとの切り替え" width="100%"></p>

### リアルタイム編集と TeX 組版

編集内容を即座に組版に反映します。TeX の出力を基準とし、ハイブリッドレンダリングで組版情報を非同期に取得します。

<p align="center"><img src="docs/media/typesetting-fidelity.webp" alt="組版の再現性" width="100%"></p>

### TikZ・回路図

TikZ のコードを書きながらプレビューを確認できます。CircuiTikZ の GUI では回路図を描くこともできます。作成した図は画像ではなく LaTeX コードとして挿入できるので、後から修正できます。

<p align="center"><img src="docs/media/circuit-editing.webp" alt="回路編集" width="100%"></p>

<p align="center"><img src="docs/media/tikz-editing.webp" alt="TikZ ソース編集" width="100%"></p>

### 複数ファイルの管理

複数のソースファイルや関連ファイルを管理し、対応範囲内で図、ラベル、相互参照を挿入できます。BibTeX/BibLaTeX 用の独立した文献処理モジュールも用意しています。

<p align="center"><img src="docs/media/project-editing.webp" alt="複数ファイルの管理" width="100%"></p>

### テンプレートとワークスペース

多言語テンプレートとローカルのサムネイルを備えたライブラリを利用できます。デスクトップ版の開始画面から新規文書、最近の文書、既存プロジェクトにアクセスできます。

[対応 LaTeX コマンド（英語）](docs/supported-commands.md)

## 関連エディタとの比較

| 機能 | Lineæ | Overleaf | TeXmacs | LyX | Texpile |
| --- | --- | --- | --- | --- | --- |
| `.tex` ファイルの直接編集 | ✅ | ✅ | ❌ インポート・エクスポートのみ | ❌ インポート・エクスポートのみ | ✅ |
| リアルタイム組版 | ✅ | 🟡 自動再コンパイル（入力ごとの組版ではない） | ✅ 独自エンジンによるリアルタイム組版（LaTeX 出力ではない） | 🟡 WYSIWYM、一部要素の即時プレビュー | ✅ |
| 組版済みのページを直接編集 | ✅ | ❌ | ✅ | ❌ | ❌ |
| ビジュアル編集 | ✅ | 🟡 独立したビジュアルエディタ | ✅ | ✅ | 🟡 本文の直接編集、数式などは専用エディタ |
| LaTeX 未経験者の使いやすさ | ✅ | 🟡 基本操作は容易、高度な機能には LaTeX の知識が必要 | ✅ | 🟡 操作画面に慣れる必要あり | ✅ |
| 複数の TeX エンジン | 🟡 XeLaTeX・LuaLaTeX は概ね対応、pdfLaTeX は開発中 | ✅ | ❌ 独自の組版エンジン | ✅ | ✅ ライブプレビューは LuaLaTeX のみ |
| LaTeX パッケージ対応 | 🟡 パッケージのコンパイルに対応、ビジュアル編集は限定的 | ✅ | ❌ 独自の文書モデルと組版エンジン | 🟡 パッケージに対応、ビジュアル編集は限定的 | 🟡 パッケージのコンパイルに対応、ビジュアル編集は限定的 |
| プロジェクトの成熟度 | 🟡 開発初期、活発に開発中 | ✅ 広く使われている成熟したオンライン LaTeX エディタ | ✅ | ✅ | 🟡 |
| Web 版 | ✅ | ✅ | ❌ | ❌ | 🟡 共同編集セッションではブラウザから編集可能 |
| リアルタイム共同編集 | ▶️ 計画中 | ✅ | 🟡 実験的対応 | ❌ | ✅ |
| ローカル・オフライン利用 | ✅ | 🟡 セルフホスティングが必要 | ✅ | ✅ | ✅ |

✅ 対応・成熟 · 🟡 一部対応・制限あり・開発中 · ❌ 非対応 · ▶️ 計画中

## はじめに

**Web 版：** [lineae.aminiam.com](https://lineae.aminiam.com/)

**デスクトップ版：** [GitHub Releases](https://github.com/AminiamEva/Lineae/releases) から Windows x64 または macOS（Apple シリコン）版をダウンロードできます。[macOS インストールガイド](docs/macos-distribution.md#install-and-verify-on-a-mac)も参照してください。

## アーキテクチャ

編集、ソース同期、組版、アプリケーションの四層で構成されます。構造化編集、LaTeX の解析と局所更新、非同期 TeX 組版を分離し、Web とデスクトップで同じエディタを使用します。

[エンジンの選択](docs/dual-engine/ENGINE_RESOLUTION.md) · [精度と制限](docs/dual-engine/ACCURACY_MATRIX.md) · [文献 API](docs/bib-engine/API.md)

## 開発状況

現在の開発項目は、無損失編集、非同期組版の調整、TeX エンジンとパッケージの互換性、デスクトップ版の安定化、リアルタイム共同編集です。

[リリース](https://github.com/AminiamEva/Lineae/releases)

## Web 版をビルドする

Node.js、npm をインストールしてから、以下を実行します。

```sh
git clone https://github.com/AminiamEva/Lineae.git
cd Lineae
npm ci
npm run vendor:mathlive
npm run vendor:tikz
npm run build
npm start
```

サーバーを起動したら、[localhost:8000](http://localhost:8000) にアクセスしてください。

デスクトップ版のビルド方法は[こちら](docs/desktop-preview.md)。変更を提出する際は既存のテスト・CI の手順に従ってください。

## コントリビューション

不具合の報告や最小限の再現コード、ドキュメントの修正、プルリクエストなどを歓迎します。外部コントリビューターには CLA への同意をお願いしています。契約に重要な変更があった場合は再同意が必要です。手順は以下のガイドをご覧ください。

[貢献ガイド](CONTRIBUTING.md) · [貢献者ライセンス契約](CLA.md) · [中国語の正文](CLA.zh-CN.md)

## ライセンス

特記のない限り [AGPL-3.0-only](LICENSE) で公開されます。第三者コンポーネントについては[第三者に関する通知](apps/web/assets/notices/)と[ライセンスの本文](apps/web/assets/licenses/)を参照してください。

## 貢献者

<a href="https://github.com/AminiamEva/Lineae/graphs/contributors"><img src="https://contrib.rocks/image?repo=AminiamEva/lineae" alt="貢献者"></a>

