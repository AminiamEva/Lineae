<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="apps/web/assets/brand/lineae-new-dark.png"><img src="apps/web/assets/brand/lineae-new-light.png" alt="Lineæ" width="207" height="96"></picture></p>

<h3 align="center">Write naturally. Typeset beautifully.</h3>
<p align="center">Lineae is an open-source WYSIWYG LaTeX editor for academic and technical writing with native .tex files.</p>

<p align="center"><a href="https://lineae.aminiam.com/en/homepage/">Website</a> · <a href="https://lineae.aminiam.com/en/docs/">User guide</a> · <a href="https://lineae.aminiam.com/">Try online</a> · <a href="https://github.com/AminiamEva/Lineae/releases">Download</a> · <a href="https://github.com/AminiamEva/Lineae/issues">Report an issue</a></p>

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

<p align="center"><img src="docs/media/overview.png" alt="Lineae editing a LaTeX document with mathematical notation" width="100%"></p>

## About

Lineae is a visual LaTeX editor for academic and technical writing. It brings the familiar editing experience of a word processor to mathematical documents while keeping ordinary `.tex` files at the centre of the workflow.

Lineae brings TeX typography into the editing surface itself, combining direct visual editing with native LaTeX source and responsive typesetting.

## Features

### Write directly on the page

Edit paragraphs, headings, lists and tables in the document, with familiar formatting controls, keyboard shortcuts, undo and redo. Work in a paginated or continuous view.

<p align="center"><img src="docs/media/document-editing.webp" alt="Editing and formatting a LaTeX document" width="100%"></p>

### Mathematics in place

Edit inline and displayed equations without leaving the document. Enter LaTeX commands, navigate mathematical structures with the keyboard, and work with fractions, integrals and matrices.

<p align="center"><img src="docs/media/math-editing.webp" alt="Editing mathematical expressions directly in Lineae" width="100%"></p>

### Native LaTeX and source preservation

Open and edit native `.tex` files in Document, Source and Split views. Source-aware local patches preserve unchanged text, comments, whitespace and original command spellings across supported visual edits. Source-backed blocks retain LaTeX constructs for direct source editing.

<p align="center"><img src="docs/media/source-switching.webp" alt="Switching between the document and its LaTeX source" width="100%"></p>

### Responsive editing and TeX layout

Edit with immediate typesetting feedback. Lineae uses compiled TeX as the reference for fonts, spacing, mathematical layout, line breaks and pagination. Its hybrid rendering architecture combines interactive layout with asynchronously obtained TeX layout information.

<p align="center"><img src="docs/media/typesetting-fidelity.webp" alt="Comparing Lineae’s editing view with the compiled PDF" width="100%"></p>

### Diagrams in LaTeX

Create TikZ figures with a source editor and rendered preview, or draw circuits in the visual CircuiTikZ designer. The result can be inserted as LaTeX rather than flattened into a bitmap.

<p align="center"><img src="docs/media/circuit-editing.webp" alt="Drawing and editing a CircuiTikZ circuit" width="100%"></p>

<p align="center"><img src="docs/media/tikz-editing.webp" alt="Editing TikZ source with a rendered preview" width="100%"></p>

### Work with LaTeX projects

Organise documents and their resources, work with multiple source files, and insert figures, labels and references within the supported LaTeX subset. The repository also includes a standalone BibTeX/BibLaTeX module.

<p align="center"><img src="docs/media/project-editing.webp" alt="Navigating and editing a multi-file LaTeX project" width="100%"></p>

### Templates and workspace

Start documents from a built-in template library with local thumbnail previews and multilingual editions. Access recent documents, existing projects and new documents from the desktop Start page.

[Supported LaTeX commands](docs/supported-commands.md)

## Comparison with related editors

| Feature | Lineæ | Overleaf | TeXmacs | LyX | Texpile |
| --- | --- | --- | --- | --- | --- |
| Native `.tex` support | ✅ | ✅ | ❌ Import/export only | ❌ Import/export only | ✅ |
| Real-time typesetting feedback | ✅ | 🟡 Automatic recompilation rather than per-keystroke typesetting | ✅ Native real-time typesetting, not LaTeX output | 🟡 WYSIWYM with instant previews of selected elements | ✅ |
| Direct editing on the typeset page | ✅ | ❌ | ✅ | ❌ | ❌ |
| Direct visual content editing | ✅ | 🟡 Separate visual editor | ✅ | ✅ | 🟡 Flowing body text; dedicated editors for equations and other structures |
| Ease of use for non-LaTeX users | ✅ | 🟡 Accessible basic editing; advanced features require LaTeX knowledge | ✅ | 🟡 Some familiarity with the interface required | ✅ |
| Multiple TeX engines | 🟡 XeLaTeX and LuaLaTeX largely supported; pdfLaTeX in development | ✅ | ❌ Independent typesetting engine | ✅ | ✅ Live preview limited to LuaLaTeX |
| LaTeX package support | 🟡 Packages can be compiled; limited visual editing coverage | ✅ | ❌ Independent document model and typesetting engine | 🟡 Packages supported; limited native visual editing coverage | 🟡 Packages can be compiled; limited visual editing coverage |
| Project maturity | 🟡 Early-stage project in active development | ✅ Established mainstream online LaTeX editor | ✅ | ✅ | 🟡 |
| Web edition | ✅ | ✅ | ❌ | ❌ | 🟡 Browser editing in collaborative sessions |
| Real-time collaboration | ▶️ Planned | ✅ | 🟡 Experimental | ❌ | ✅ |
| Local offline use | ✅ | 🟡 Requires self-hosting | ✅ | ✅ | ✅ |

✅ Supported / established · 🟡 Partial, limited or developing · ❌ Not supported · ▶️ Planned

## Getting started

**Web.** Try Lineae at [lineae.aminiam.com](https://lineae.aminiam.com/).

**Desktop.** Download Lineae for Windows x64, macOS Apple Silicon, or Linux x86_64 (.deb and AppImage) from [GitHub Releases](https://github.com/AminiamEva/Lineae/releases). See the [macOS installation guide](docs/macos-distribution.md#install-and-verify-on-a-mac).

## Architecture

Lineae separates four layers:

- **Editing:** Structured document editing, transactions, mathematical input, selections and undo/redo.
- **Source synchronisation:** LaTeX parsing, source mapping, local patches and source preservation.
- **Typesetting:** Interactive layout and asynchronous TeX-derived layout reconciliation.
- **Application:** A shared web editor and a native desktop shell with local file and project access.

See [engine selection](docs/dual-engine/ENGINE_RESOLUTION.md), [layout accuracy](docs/dual-engine/ACCURACY_MATRIX.md) and the [bibliography API](docs/bib-engine/API.md).

## Development status

Current development priorities:

- Extend the lossless round-trip core.
- Improve asynchronous layout reconciliation.
- Expand LaTeX engine and package compatibility.
- Stabilise desktop releases and editing behaviour.
- Introduce real-time collaboration.

See [releases](https://github.com/AminiamEva/Lineae/releases) for updates.

## Build from source

For the browser application, install Node.js and npm, then run:

```sh
git clone https://github.com/AminiamEva/Lineae.git
cd Lineae
npm ci
npm run vendor:mathlive
npm run vendor:tikz
npm run build
npm start
```

Open [localhost:8000](http://localhost:8000). For desktop builds and packaging, see the [desktop build guide](docs/desktop-preview.md). Contributions should follow the repository's existing test and CI workflow.

## Contributing

Bug reports, small reproducible LaTeX examples, documentation improvements and code contributions are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md) and the [Contributor License Agreement](CLA.md). The CLA may be revised as the project evolves; material changes require renewed acceptance.

## Licence

Lineae is licensed under the [GNU Affero General Public License v3.0 only](LICENSE), unless otherwise indicated. Third-party components retain their respective licences. See [Third-party notices](apps/web/assets/notices/) and [bundled licence texts](apps/web/assets/licenses/).

## Contributors

<a href="https://github.com/AminiamEva/Lineae/graphs/contributors"><img src="https://contrib.rocks/image?repo=AminiamEva/lineae" alt="Contributors"></a>
