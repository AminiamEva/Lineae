<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="apps/web/assets/brand/lineae-new-dark.png"><img src="apps/web/assets/brand/lineae-new-light.png" alt="Lineæ" width="207" height="96"></picture></p>

<h3 align="center">Natürlich schreiben. Schön setzen.</h3>
<p align="center">Ein quelloffener WYSIWYG-LaTeX-Editor.</p>

<p align="center"><a href="https://lineae.aminiam.com/">Online ausprobieren</a> · <a href="https://github.com/AminiamEva/Lineae/releases">Herunterladen</a> · <a href="https://github.com/AminiamEva/Lineae/issues">Problem melden</a></p>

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

<p align="center"><img src="docs/media/overview.png" alt="Lineae bei der Bearbeitung eines mathematischen Dokuments" width="100%"></p>

## Über Lineae

Lineae ist ein visueller LaTeX-Editor für wissenschaftliche und technische Texte. Er überträgt die Bedienung einer Textverarbeitung auf mathematische Dokumente und behält gewöhnliche .tex-Dateien im Mittelpunkt. Ziel ist es, den TeX-Satz in die Bearbeitungsoberfläche zu integrieren und eine Übereinstimmung mit dem kompilierten Ergebnis zu erreichen. Das Projekt wird aktiv entwickelt; eine exakte Übereinstimmung ist noch nicht garantiert.

## Funktionen

### Direkt auf der Seite schreiben

Absätze, Überschriften, Listen und Tabellen direkt bearbeiten, mit Formatierungswerkzeugen, Tastenkürzeln sowie Rückgängig- und Wiederholen-Funktionen. Seitenansicht und fortlaufende Ansicht stehen zur Verfügung.

<p align="center"><img src="docs/media/document-editing.webp" alt="Direkt auf der Seite schreiben" width="100%"></p>

### Formeln direkt bearbeiten

Inline- und abgesetzte Formeln im Dokument bearbeiten, LaTeX-Befehle eingeben und mit der Tastatur durch Brüche, Integrale und Matrizen navigieren.

<p align="center"><img src="docs/media/math-editing.webp" alt="Formeln direkt bearbeiten" width="100%"></p>

### Visuelle Bearbeitung, natives LaTeX

Zwischen Dokument-, Quelltext- und geteilter Ansicht wechseln. Gewöhnliche .tex-Dateien öffnen, unterstützte Strukturen visuell bearbeiten und jederzeit zum Quelltext zurückkehren. Nicht unterstützte Konstrukte bleiben nach Möglichkeit als Quelltext erhalten.

<p align="center"><img src="docs/media/source-switching.webp" alt="Visuelle Bearbeitung, natives LaTeX" width="100%"></p>

### Auf dem Weg zu originalgetreuem Satz

Lineae nimmt das kompilierte TeX-Dokument als Maßstab für Schriften, Abstände, Formelsatz, Zeilenumbrüche und Seitengeometrie. Die Rendering-Architektur soll flüssige Bearbeitung mit Layoutinformationen aus TeX verbinden.

<p align="center"><img src="docs/media/typesetting-fidelity.webp" alt="Auf dem Weg zu originalgetreuem Satz" width="100%"></p>

### Diagramme in LaTeX

TikZ-Abbildungen mit einem Quelltexteditor und gerenderter Vorschau erstellen oder Schaltungen im visuellen CircuiTikZ-Designer zeichnen. Das Ergebnis lässt sich als LaTeX statt als Rasterbild einfügen.

<p align="center"><img src="docs/media/circuit-editing.webp" alt="Schaltkreisbearbeitung" width="100%"></p>

<p align="center"><img src="docs/media/tikz-editing.webp" alt="TikZ-Quelltextbearbeitung" width="100%"></p>

### LaTeX-Projekte verwalten

Dokumente und Ressourcen organisieren, mehrere Quelldateien bearbeiten und im unterstützten Umfang Abbildungen, Marken und Verweise einfügen. Das Repository enthält ein eigenständiges BibTeX/BibLaTeX-Modul.

<p align="center"><img src="docs/media/project-editing.webp" alt="LaTeX-Projekte verwalten" width="100%"></p>

## Erste Schritte

**Web.** [lineae.aminiam.com](https://lineae.aminiam.com/)

**Desktop.** Builds für Windows x64 und macOS Apple Silicon stehen unter [GitHub Releases](https://github.com/AminiamEva/Lineae/releases) zum Download bereit. Funktionen und Installationsanforderungen sind den Versionshinweisen zu entnehmen. Frühe Pakete können unsigniert oder ad hoc signiert sein. Rendering- und Kompilierungsfunktionen können sich zwischen Web- und Desktopversion unterscheiden.

[macOS-Installationsanleitung](docs/macos-distribution.md#install-and-verify-on-a-mac)

## Architektur

ProseMirror dient der strukturierten Bearbeitung und MathLive der Formeleingabe. Eine quelltextbewusste LaTeX-Schicht verbindet das Bearbeitungsmodell mit nativen Dateien. Die Rendering-Architektur soll eine reaktionsschnelle Oberfläche mit Layoutinformationen einer TeX-Engine verbinden; für den endgültigen Satz bleibt TeX maßgeblich.

[Editorarchitektur](docs/EDITOR_ARCHITECTURE.md) · [Engine-Auswahl](docs/dual-engine/ENGINE_RESOLUTION.md) · [Genauigkeit und Grenzen](docs/dual-engine/ACCURACY_MATRIX.md) · [Literatur-API](docs/bib-engine/API.md)

## Entwicklungsstand

Lineae befindet sich in einer frühen Entwicklungsphase. Import und visuelle Bearbeitung unterstützen eine wachsende Teilmenge von LaTeX; komplexe Pakete und eigene Makros können Quelltextbearbeitung erfordern. Bearbeitete Strukturen können anders serialisiert werden. Exakte Layoutübereinstimmung und allgemein verlustfreie Hin- und Rückkonvertierung bleiben Ziele. Priorität haben Wiedergabetreue, zuverlässige Bearbeitung und Quelltexterhalt.

[Implementierungsfahrplan](docs/IMPLEMENTATION_ROADMAP.md) · [Versionen](https://github.com/AminiamEva/Lineae/releases)

## Aus dem Quelltext bauen

Für die Webanwendung Node.js, npm und Python 3 installieren:

```sh
git clone https://github.com/AminiamEva/Lineae.git
cd Lineae
npm ci
npm run build
```

MathLive-Ressourcen vorbereiten:

```sh
archive="$(npm pack mathlive@0.108.0 --silent)"
mkdir -p apps/web/vendor/mathlive
tar -xzf "$archive" -C apps/web/vendor/mathlive --strip-components=1 package/mathlive.min.js package/fonts
rm "$archive"
```

TikZ-Laufzeitumgebung vorbereiten:

```sh
npm run vendor:tikz
```

```sh
python3 -m http.server 8000 --directory apps/web
```

Öffnen: [localhost:8000](http://localhost:8000)

[Anleitung zum Desktop-Build](docs/desktop-preview.md). Beiträge sollen dem bestehenden Test- und CI-Ablauf folgen.

## Mitwirken

Fehlerberichte, reproduzierbare LaTeX-Beispiele sowie Verbesserungen an Dokumentation und Code sind willkommen. Für externe Beiträge gilt die CLA; wesentliche Änderungen erfordern eine erneute ausdrückliche Zustimmung.

[Beitragsleitfaden](CONTRIBUTING.md) · [Contributor License Agreement](CLA.md) · [Maßgeblicher chinesischer Text](CLA.zh-CN.md)

## Lizenz

Sofern nicht anders angegeben, steht Lineae unter [AGPL-3.0-only](LICENSE). Drittkomponenten behalten ihre Lizenzen. Der CircuiTikZ-Editor basiert auf [CircuiTikZ-Designer](https://github.com/Circuit2TikZ/CircuiTikZ-Designer); die TikZ-Vorschau im Browser verwendet [mp-tikz-wasm](https://github.com/jmckalex/mp-tikz-wasm).

## Mitwirkende

<a href="https://github.com/AminiamEva/Lineae/graphs/contributors"><img src="https://contrib.rocks/image?repo=AminiamEva/lineae" alt="Mitwirkende"></a>

Made with [contrib.rocks](https://contrib.rocks).
