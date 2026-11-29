<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="apps/web/assets/brand/lineae-new-dark.png"><img src="apps/web/assets/brand/lineae-new-light.png" alt="Lineæ" width="207" height="96"></picture></p>

<h3 align="center">LaTeX-Dokumente direkt bearbeiten</h3>
<p align="center">Ein freier WYSIWYG-Editor für LaTeX</p>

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

## Was ist Lineae?

Wer mit LaTeX wissenschaftliche Texte schreibt, wechselt häufig zwischen Quelltext und PDF, um den Satz zu überprüfen. Mit Lineae sollen sich Dokumente so direkt wie in einer Textverarbeitung bearbeiten lassen. Das Dateiformat bleibt dabei ganz normales `.tex`. Unser Ziel ist es, bereits während des Schreibens möglichst genau das spätere TeX-Satzergebnis zu zeigen.

## Funktionen

### Textbearbeitung

Fließtext, Überschriften, Listen und Tabellen lassen sich direkt im Dokument bearbeiten. Die üblichen Formatierungswerkzeuge, Tastenkürzel sowie Rückgängig- und Wiederholen-Funktionen sind vorhanden. Zur Wahl stehen eine Seitenansicht und eine fortlaufende Ansicht.

<p align="center"><img src="docs/media/document-editing.webp" alt="Textbearbeitung" width="100%"></p>

### Formeleditor

Sowohl Formeln im Fließtext als auch abgesetzte Formeln lassen sich direkt bearbeiten. LaTeX-Befehle können eingegeben werden; mit der Tastatur lässt sich der Cursor innerhalb von Brüchen, Integralen und Matrizen bewegen.

<p align="center"><img src="docs/media/math-editing.webp" alt="Formeleditor" width="100%"></p>

### Dokument und Quelltext

Es gibt drei Ansichten: Dokument, Quelltext und beide nebeneinander. Vorhandene `.tex`-Dateien können geöffnet und unterstützte Inhalte visuell bearbeitet werden. Noch nicht unterstützte LaTeX-Konstrukte bleiben möglichst im Quelltext erhalten und können von Hand bearbeitet werden.

<p align="center"><img src="docs/media/source-switching.webp" alt="Dokument und Quelltext" width="100%"></p>

### Übereinstimmung mit dem TeX-Satz

Maßgeblich für Schriften, Abstände, Formeln sowie Zeilen- und Seitenumbrüche ist das tatsächliche TeX-Satzergebnis. An der Darstellung arbeiten wir weiter, damit das Dokument diesem Ergebnis möglichst nahekommt und sich trotzdem flüssig bearbeiten lässt.

<p align="center"><img src="docs/media/typesetting-fidelity.webp" alt="Übereinstimmung mit dem TeX-Satz" width="100%"></p>

### TikZ und Schaltpläne

Für TikZ steht ein Quelltexteditor mit Vorschau zur Verfügung. Mit dem grafischen CircuiTikZ-Editor lassen sich auch Schaltpläne zeichnen. Die Zeichnungen können als bearbeitbarer LaTeX-Code statt als Rastergrafiken eingefügt werden.

<p align="center"><img src="docs/media/circuit-editing.webp" alt="Schaltkreisbearbeitung" width="100%"></p>

<p align="center"><img src="docs/media/tikz-editing.webp" alt="TikZ-Quelltextbearbeitung" width="100%"></p>

### Projekte mit mehreren Dateien

Der Editor verwaltet mehrere Quelldateien und zugehörige Ressourcen. Abbildungen, Labels und Querverweise lassen sich im unterstützten LaTeX-Umfang einfügen. Zum Repository gehört außerdem ein eigenständiges Modul für BibTeX und BibLaTeX.

<p align="center"><img src="docs/media/project-editing.webp" alt="Projekte mit mehreren Dateien" width="100%"></p>

## Erste Schritte

**Webversion:** [lineae.aminiam.com](https://lineae.aminiam.com/)

**Desktopversion:** Builds für Windows x64 und macOS Apple Silicon stehen unter [GitHub Releases](https://github.com/AminiamEva/Lineae/releases) zum Download bereit. Funktionen und Installationsanforderungen sind den Versionshinweisen zu entnehmen. Frühe Pakete können unsigniert oder ad hoc signiert sein. Rendering- und Kompilierungsfunktionen können sich zwischen Web- und Desktopversion unterscheiden.

[macOS-Installationsanleitung](docs/macos-distribution.md#install-and-verify-on-a-mac)

## Architektur

Für den Dokumenteditor verwenden wir ProseMirror, für die Formeleingabe MathLive. Der LaTeX-Parser und die Serialisierung vermitteln zwischen dem internen Dokumentmodell und den .tex-Dateien. Die Darstellung soll die Satzinformationen der TeX-Engine nutzen, ohne die Bearbeitung auszubremsen.

[Editorarchitektur](docs/EDITOR_ARCHITECTURE.md) · [Engine-Auswahl](docs/dual-engine/ENGINE_RESOLUTION.md) · [Genauigkeit und Grenzen](docs/dual-engine/ACCURACY_MATRIX.md) · [Literatur-API](docs/bib-engine/API.md)

## Stand der Entwicklung

Lineae steht noch am Anfang. Bei komplexen Paketen oder eigenen Makros kann es nötig sein, den Quelltext direkt zu bearbeiten. Auch kann der nach einer visuellen Änderung erzeugte Quelltext anders aussehen als zuvor. Im Vordergrund stehen derzeit die Genauigkeit des Satzes, die Stabilität beim Bearbeiten und der Erhalt des Quelltexts. Beliebige Dokumente verlustfrei zu öffnen, zu bearbeiten und zu speichern, ist noch nicht möglich.

[Implementierungsfahrplan](docs/IMPLEMENTATION_ROADMAP.md) · [Versionen](https://github.com/AminiamEva/Lineae/releases)

## Lokal bauen

Node.js, npm und Python 3 installieren und folgende Befehle ausführen:

```sh
git clone https://github.com/AminiamEva/Lineae.git
cd Lineae
npm ci
npm run build
```

Anschließend die MathLive-Dateien bereitstellen:

```sh
archive="$(npm pack mathlive@0.108.0 --silent)"
mkdir -p apps/web/vendor/mathlive
tar -xzf "$archive" -C apps/web/vendor/mathlive --strip-components=1 package/mathlive.min.js package/fonts
rm "$archive"
```

Die TikZ-Abhängigkeiten installieren:

```sh
npm run vendor:tikz
```

```sh
python3 -m http.server 8000 --directory apps/web
```

Nach dem Start des Servers [localhost:8000](http://localhost:8000) im Browser öffnen.

Zum Bauen und Paketieren der Desktopversion siehe [Build-Anleitung](docs/desktop-preview.md). Vor dem Einreichen von Änderungen bitte den bestehenden Test- und CI-Ablauf beachten.

## Mitmachen

Fehlermeldungen, minimale LaTeX-Beispiele zur Reproduktion von Fehlern sowie Verbesserungen am Code und an der Dokumentation sind willkommen. Externe Mitwirkende müssen der CLA zustimmen. Bei wesentlichen Änderungen ist eine erneute Zustimmung erforderlich. Einzelheiten stehen im Beitragsleitfaden.

[Beitragsleitfaden](CONTRIBUTING.md) · [Contributor License Agreement](CLA.md) · [Maßgeblicher chinesischer Text](CLA.zh-CN.md)

## Lizenz

Sofern nicht anders angegeben, steht Lineae unter [AGPL-3.0-only](LICENSE). Drittkomponenten behalten ihre Lizenzen. Der CircuiTikZ-Editor basiert auf [CircuiTikZ-Designer](https://github.com/Circuit2TikZ/CircuiTikZ-Designer); die TikZ-Vorschau im Browser verwendet [mp-tikz-wasm](https://github.com/jmckalex/mp-tikz-wasm).

## Mitwirkende

<a href="https://github.com/AminiamEva/Lineae/graphs/contributors"><img src="https://contrib.rocks/image?repo=AminiamEva/lineae" alt="Mitwirkende"></a>

Liste erstellt mit [contrib.rocks](https://contrib.rocks).
