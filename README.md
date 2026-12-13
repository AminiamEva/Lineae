<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="apps/web/assets/brand/lineae-new-dark.png"><img src="apps/web/assets/brand/lineae-new-light.png" alt="Lineæ" width="207" height="96"></picture></p>

<h3 align="center">Write naturally. Typeset beautifully.</h3>
<p align="center">Lineae is an open-source WYSIWYG LaTeX editor for academic and technical writing with native .tex files.</p>

<p align="center"><a href="https://lineae.aminiam.com/homepage/">Website</a> · <a href="https://lineae.aminiam.com/docs/">User guide</a> · <a href="https://lineae.aminiam.com/">Try online</a> · <a href="https://github.com/AminiamEva/Lineae/releases">Download</a> · <a href="https://github.com/AminiamEva/Lineae/issues">Report an issue</a></p>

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

If you are looking for an Overleaf or LyX alternative for working with local `.tex` files, see the [workflow comparison](https://lineae.aminiam.com/docs/#faq).

The aim is to make the document you edit look like the document you compile. Rather than treating typesetting as a separate preview, Lineae seeks to bring TeX's typography into the editing surface itself. The project is in active development; exact agreement with compiled output is not yet guaranteed.

## Features

### Write directly on the page

Edit paragraphs, headings, lists and tables in the document, with familiar formatting controls, keyboard shortcuts, undo and redo. Work in a paginated or continuous view.

<p align="center"><img src="docs/media/document-editing.webp" alt="Editing and formatting a LaTeX document" width="100%"></p>

### Mathematics in place

Edit inline and displayed equations without leaving the document. Enter LaTeX commands, navigate mathematical structures with the keyboard, and work with fractions, integrals and matrices.

<p align="center"><img src="docs/media/math-editing.webp" alt="Editing mathematical expressions directly in Lineae" width="100%"></p>

### Visual editing, native LaTeX

Switch between Document, Source and Split views. Open ordinary `.tex` files, edit supported structures visually, and return to the underlying LaTeX whenever you need to. Unsupported constructs are preserved as source where possible.

<p align="center"><img src="docs/media/source-switching.webp" alt="Switching between the document and its LaTeX source" width="100%"></p>

### Towards faithful typesetting

Lineae treats the compiled TeX document as the reference for visual fidelity. Fonts, spacing, mathematical layout, line breaks and page geometry are part of that goal. The rendering architecture is evolving to combine responsive editing with TeX-derived layout information.

<p align="center"><img src="docs/media/typesetting-fidelity.webp" alt="Comparing Lineae’s editing view with the compiled PDF" width="100%"></p>

### Diagrams in LaTeX

Create TikZ figures with a source editor and rendered preview, or draw circuits in the visual CircuiTikZ designer. The result can be inserted as LaTeX rather than flattened into a bitmap.

<p align="center"><img src="docs/media/circuit-editing.webp" alt="Drawing and editing a CircuiTikZ circuit" width="100%"></p>

<p align="center"><img src="docs/media/tikz-editing.webp" alt="Editing TikZ source with a rendered preview" width="100%"></p>

### Work with LaTeX projects

Organise documents and their resources, work with multiple source files, and insert figures, labels and references within the supported LaTeX subset. The repository also includes a standalone BibTeX/BibLaTeX module.

<p align="center"><img src="docs/media/project-editing.webp" alt="Navigating and editing a multi-file LaTeX project" width="100%"></p>

<!-- Optional D08: docs/media/dark-mode.png, under Write directly on the page. -->

[Supported LaTeX commands (中文)](docs/supported-commands.md)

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

The comparison describes editing capabilities rather than guaranteeing exact agreement with compiled output. Lineae is in active development; available features may differ between builds and editions.

## Getting started

**Web.** Try Lineae at [lineae.aminiam.com](https://lineae.aminiam.com/).

**Desktop.** Download the available Windows x64 and macOS Apple Silicon builds from [GitHub Releases](https://github.com/AminiamEva/Lineae/releases). See the release notes for supported features and installation requirements. Early desktop packages may be unsigned or ad-hoc signed; see the [macOS installation guide](docs/macos-distribution.md#install-and-verify-on-a-mac).

The web and desktop editions may differ in their available rendering and compilation features.

## Architecture

The editor uses ProseMirror for structured editing and MathLive for mathematical input. A source-aware LaTeX layer connects the editing model with native `.tex` files. The rendering architecture is designed to combine a responsive interactive surface with layout information derived from a TeX engine, keeping TeX as the authority for final typesetting.

<!-- TODO VERIFY: before publishing, reconcile this paragraph and linked architecture documents with the merged hybrid-rendering implementation. Do not claim rtex/LuaLaTeX integration, XeLaTeX parity or PDF export is available in a release until confirmed. -->

See the [editor architecture](docs/EDITOR_ARCHITECTURE.md), [engine selection](docs/dual-engine/ENGINE_RESOLUTION.md), [accuracy and limitations](docs/dual-engine/ACCURACY_MATRIX.md) and [bibliography API](docs/bib-engine/API.md) for technical details.

## Development status

Lineae is an early-stage project. Import and visual editing cover a growing subset of LaTeX; complex packages and custom macros may require source editing. Edited structures may be serialised differently from the original source. Exact layout parity and general lossless round-tripping remain development goals.

Current priorities are improving rendering fidelity, editing reliability, and source preservation. See the [implementation roadmap](docs/IMPLEMENTATION_ROADMAP.md) and [releases](https://github.com/AminiamEva/Lineae/releases) for the status of individual features.

<!-- TODO VERIFY: validate all feature claims against the public web build or selected desktop release. Label demos recorded from unreleased development builds explicitly. -->

## Build from source

For the browser application, install Node.js and npm, then run:

```sh
git clone https://github.com/AminiamEva/Lineae.git
cd Lineae
npm ci
npm run build
```

Prepare the MathLive assets:

```sh
archive="$(npm pack mathlive@0.108.0 --silent)"
mkdir -p apps/web/vendor/mathlive
tar -xzf "$archive" -C apps/web/vendor/mathlive --strip-components=1 package/mathlive.min.js package/fonts
rm "$archive"
```

For the TikZ runtime, run `npm run vendor:tikz`.

```sh
npm start
```

Open [localhost:8000](http://localhost:8000). For desktop builds and packaging, see the [desktop build guide](docs/desktop-preview.md). Contributions should follow the repository's existing test and CI workflow.

<!-- TODO VERIFY: recheck these commands on the target main commit before publication. -->

## Contributing

Bug reports, small reproducible LaTeX examples, documentation improvements and code contributions are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md) and the [Contributor License Agreement](CLA.md). The CLA may be revised as the project evolves; material changes require renewed acceptance.

## Licence

Lineae is licensed under the [GNU Affero General Public License v3.0 only](LICENSE), unless otherwise indicated. Third-party components retain their respective licences. The CircuiTikZ editor is adapted from [CircuiTikZ-Designer](https://github.com/Circuit2TikZ/CircuiTikZ-Designer); the browser TikZ preview uses [mp-tikz-wasm](https://github.com/jmckalex/mp-tikz-wasm).

## Contributors

<a href="https://github.com/AminiamEva/Lineae/graphs/contributors"><img src="https://contrib.rocks/image?repo=AminiamEva/lineae" alt="Contributors"></a>

Made with [contrib.rocks](https://contrib.rocks).
