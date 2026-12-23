<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="apps/web/assets/brand/lineae-new-dark.png"><img src="apps/web/assets/brand/lineae-new-light.png" alt="Lineæ" width="207" height="96"></picture></p>

<h3 align="center">LaTeX-Dokumente direkt bearbeiten</h3>
<p align="center">Ein freier WYSIWYG-Editor für LaTeX</p>

<p align="center"><a href="https://lineae.aminiam.com/homepage/">Website</a> · <a href="https://lineae.aminiam.com/docs/">Dokumentation</a> · <a href="https://lineae.aminiam.com/">Online ausprobieren</a> · <a href="https://github.com/AminiamEva/Lineae/releases">Herunterladen</a> · <a href="https://github.com/AminiamEva/Lineae/issues">Problem melden</a></p>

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

Lineae ist ein visueller LaTeX-Editor für wissenschaftliche und technische Texte. Mathematische Dokumente lassen sich wie in einer Textverarbeitung bearbeiten; gewöhnliche `.tex`-Dateien bleiben das zentrale Dateiformat.

Lineae integriert den TeX-Satz direkt in die Bearbeitungsansicht und verbindet die Bearbeitung auf der Seite mit nativem LaTeX-Quelltext und unmittelbarer Layout-Rückmeldung.

## Funktionen

### Textbearbeitung

Fließtext, Überschriften, Listen und Tabellen lassen sich direkt im Dokument bearbeiten. Die üblichen Formatierungswerkzeuge, Tastenkürzel sowie Rückgängig- und Wiederholen-Funktionen sind vorhanden. Zur Wahl stehen eine Seitenansicht und eine fortlaufende Ansicht.

<p align="center"><img src="docs/media/document-editing.webp" alt="Textbearbeitung" width="100%"></p>

### Formeleditor

Sowohl Formeln im Fließtext als auch abgesetzte Formeln lassen sich direkt bearbeiten. LaTeX-Befehle können eingegeben werden; mit der Tastatur lässt sich der Cursor innerhalb von Brüchen, Integralen und Matrizen bewegen.

<p align="center"><img src="docs/media/math-editing.webp" alt="Formeleditor" width="100%"></p>

### Natives LaTeX und Quelltexterhaltung

Native `.tex`-Dateien lassen sich in der Dokument-, Quelltext- und geteilten Ansicht bearbeiten. Bei unterstützten visuellen Änderungen erhalten lokale Quelltextkorrekturen unveränderten Text, Kommentare, Leerraum und die ursprüngliche Befehlsschreibweise.

<p align="center"><img src="docs/media/source-switching.webp" alt="Dokument und Quelltext" width="100%"></p>

### Direkte Bearbeitung und TeX-Satz

Der Satz reagiert unmittelbar auf die Bearbeitung und verwendet die TeX-Ausgabe als Referenz. Die hybride Rendering-Architektur bezieht Layoutinformationen asynchron.

<p align="center"><img src="docs/media/typesetting-fidelity.webp" alt="Übereinstimmung mit dem TeX-Satz" width="100%"></p>

### TikZ und Schaltpläne

Für TikZ steht ein Quelltexteditor mit Vorschau zur Verfügung. Mit dem grafischen CircuiTikZ-Editor lassen sich auch Schaltpläne zeichnen. Die Zeichnungen können als bearbeitbarer LaTeX-Code statt als Rastergrafiken eingefügt werden.

<p align="center"><img src="docs/media/circuit-editing.webp" alt="Schaltkreisbearbeitung" width="100%"></p>

<p align="center"><img src="docs/media/tikz-editing.webp" alt="TikZ-Quelltextbearbeitung" width="100%"></p>

### Projekte mit mehreren Dateien

Der Editor verwaltet mehrere Quelldateien und zugehörige Ressourcen. Abbildungen, Labels und Querverweise lassen sich im unterstützten LaTeX-Umfang einfügen. Zum Repository gehört außerdem ein eigenständiges Modul für BibTeX und BibLaTeX.

<p align="center"><img src="docs/media/project-editing.webp" alt="Projekte mit mehreren Dateien" width="100%"></p>

### Vorlagen und Arbeitsbereich

Die integrierte Bibliothek bietet mehrsprachige Vorlagen und lokale Vorschaubilder. Über die Startseite der Desktop-App lassen sich neue Dokumente erstellen sowie zuletzt verwendete Dokumente und bestehende Projekte öffnen.

[Unterstützte LaTeX-Befehle (Englisch)](docs/supported-commands.md)

## Vergleich mit anderen Editoren

| Funktion | Lineæ | Overleaf | TeXmacs | LyX | Texpile |
| --- | --- | --- | --- | --- | --- |
| Native `.tex`-Unterstützung | ✅ | ✅ | ❌ Nur Import und Export | ❌ Nur Import und Export | ✅ |
| Satz in Echtzeit | ✅ | 🟡 Automatische Neukompilierung statt Satz bei jedem Tastendruck | ✅ Nativer Echtzeitsatz, keine LaTeX-Ausgabe | 🟡 WYSIWYM mit sofortiger Vorschau ausgewählter Elemente | ✅ |
| Direkte Bearbeitung auf der gesetzten Seite | ✅ | ❌ | ✅ | ❌ | ❌ |
| Visuelle Bearbeitung | ✅ | 🟡 Separater visueller Editor | ✅ | ✅ | 🟡 Fließtextbearbeitung; eigene Editoren für Formeln und andere Strukturen |
| Bedienbarkeit ohne LaTeX-Kenntnisse | ✅ | 🟡 Einfacher Einstieg; fortgeschrittene Funktionen erfordern LaTeX-Kenntnisse | ✅ | 🟡 Einarbeitung in die Oberfläche erforderlich | ✅ |
| Mehrere TeX-Engines | 🟡 XeLaTeX und LuaLaTeX weitgehend unterstützt; pdfLaTeX in Entwicklung | ✅ | ❌ Eigenständige Satz-Engine | ✅ | ✅ Live-Vorschau nur mit LuaLaTeX |
| LaTeX-Paketunterstützung | 🟡 Paketkompilierung möglich; visuelle Bearbeitung eingeschränkt | ✅ | ❌ Eigenes Dokumentmodell und eigene Satz-Engine | 🟡 Pakete unterstützt; native visuelle Bearbeitung eingeschränkt | 🟡 Paketkompilierung möglich; visuelle Bearbeitung eingeschränkt |
| Reifegrad des Projekts | 🟡 Junges Projekt in aktiver Entwicklung | ✅ Etablierter, weit verbreiteter Online-LaTeX-Editor | ✅ | ✅ | 🟡 |
| Web-Version | ✅ | ✅ | ❌ | ❌ | 🟡 Browserbearbeitung in gemeinsamen Sitzungen |
| Echtzeit-Zusammenarbeit | ▶️ Geplant | ✅ | 🟡 Experimentell | ❌ | ✅ |
| Lokale Offline-Nutzung | ✅ | 🟡 Selbsthosting erforderlich | ✅ | ✅ | ✅ |

✅ Unterstützt bzw. etabliert · 🟡 Teilweise, eingeschränkt oder in Entwicklung · ❌ Nicht unterstützt · ▶️ Geplant

## Erste Schritte

**Webversion:** [lineae.aminiam.com](https://lineae.aminiam.com/)

**Desktop.** Laden Sie Lineae für Windows x64 oder macOS mit Apple Silicon von [GitHub Releases](https://github.com/AminiamEva/Lineae/releases) herunter. Beachten Sie die [Installationsanleitung für macOS](docs/macos-distribution.md#install-and-verify-on-a-mac).

## Architektur

Lineae trennt vier Ebenen: strukturierte Bearbeitung, Quelltextsynchronisierung, Satz und Anwendung. Transaktionen sind von LaTeX-Analyse, lokalen Quelltextänderungen und asynchronem Satz getrennt. Web- und Desktop-Version nutzen denselben Editor.

[Engine-Auswahl](docs/dual-engine/ENGINE_RESOLUTION.md) · [Genauigkeit und Grenzen](docs/dual-engine/ACCURACY_MATRIX.md) · [Literatur-API](docs/bib-engine/API.md)

## Stand der Entwicklung

Aktuelle Entwicklungsschwerpunkte: verlustfreies Round-Tripping, asynchroner Layoutabgleich, TeX-Engine- und Paketkompatibilität, Stabilität der Desktop-Version und Echtzeit-Zusammenarbeit.

[Versionen](https://github.com/AminiamEva/Lineae/releases)

## Lokal bauen

Node.js und npm installieren und folgende Befehle ausführen:

```sh
git clone https://github.com/AminiamEva/Lineae.git
cd Lineae
npm ci
npm run vendor:mathlive
npm run vendor:tikz
npm run build
npm start
```

Nach dem Start des Servers [localhost:8000](http://localhost:8000) im Browser öffnen.

Zum Bauen und Paketieren der Desktopversion siehe [Build-Anleitung](docs/desktop-preview.md). Vor dem Einreichen von Änderungen bitte den bestehenden Test- und CI-Ablauf beachten.

## Mitmachen

Fehlermeldungen, minimale LaTeX-Beispiele zur Reproduktion von Fehlern sowie Verbesserungen am Code und an der Dokumentation sind willkommen. Externe Mitwirkende müssen der CLA zustimmen. Bei wesentlichen Änderungen ist eine erneute Zustimmung erforderlich. Einzelheiten stehen im Beitragsleitfaden.

[Beitragsleitfaden](CONTRIBUTING.md) · [Contributor License Agreement](CLA.md) · [Maßgeblicher chinesischer Text](CLA.zh-CN.md)

## Lizenz

Sofern nicht anders angegeben, steht Lineae unter [AGPL-3.0-only](LICENSE). Drittkomponenten behalten ihre Lizenzen; siehe [Hinweise zu Drittkomponenten](apps/web/assets/notices/) und [Lizenztexte](apps/web/assets/licenses/).

## Mitwirkende

<a href="https://github.com/AminiamEva/Lineae/graphs/contributors"><img src="https://contrib.rocks/image?repo=AminiamEva/lineae" alt="Mitwirkende"></a>

