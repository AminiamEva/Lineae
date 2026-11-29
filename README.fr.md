<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="apps/web/assets/brand/lineae-new-dark.png"><img src="apps/web/assets/brand/lineae-new-light.png" alt="Lineæ" width="207" height="96"></picture></p>

<h3 align="center">Écrivez naturellement. Composez avec élégance.</h3>
<p align="center">Un éditeur LaTeX WYSIWYG libre.</p>

<p align="center"><a href="https://lineae.aminiam.com/">Essayer en ligne</a> · <a href="https://github.com/AminiamEva/Lineae/releases">Télécharger</a> · <a href="https://github.com/AminiamEva/Lineae/issues">Signaler un problème</a></p>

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

<p align="center"><img src="docs/media/overview.png" alt="Lineae en train d’éditer un document mathématique" width="100%"></p>

## À propos de Lineae

Lineae est un éditeur visuel de LaTeX destiné à la rédaction scientifique et technique. Il transpose l’expérience du traitement de texte aux documents mathématiques, tout en conservant les fichiers .tex ordinaires au cœur du flux de travail. Il vise à intégrer la composition TeX à l’édition pour faire coïncider le document édité et le résultat compilé. Le projet est en développement et ne garantit pas encore une concordance exacte.

## Fonctionnalités

### Écrire directement sur la page

Modifiez paragraphes, titres, listes et tableaux avec des outils de mise en forme, des raccourcis clavier et les fonctions d’annulation et de rétablissement. Travaillez en mode paginé ou continu.

<p align="center"><img src="docs/media/document-editing.webp" alt="Écrire directement sur la page" width="100%"></p>

### Modifier les formules sur place

Modifiez les formules en ligne et hors texte sans quitter le document. Saisissez des commandes LaTeX et parcourez fractions, intégrales et matrices au clavier.

<p align="center"><img src="docs/media/math-editing.webp" alt="Modifier les formules sur place" width="100%"></p>

### Édition visuelle, LaTeX natif

Basculez entre les vues document, source et scindée. Ouvrez des fichiers .tex ordinaires, modifiez les structures prises en charge et revenez au code source à tout moment. Les constructions non prises en charge sont conservées sous forme de source si possible.

<p align="center"><img src="docs/media/source-switching.webp" alt="Édition visuelle, LaTeX natif" width="100%"></p>

### Vers une composition fidèle

Lineae prend le document compilé par TeX comme référence pour les polices, espacements, formules, coupures de ligne et géométrie des pages. L’architecture de rendu évolue pour associer une édition réactive aux données de mise en page issues de TeX.

<p align="center"><img src="docs/media/typesetting-fidelity.webp" alt="Vers une composition fidèle" width="100%"></p>

### Diagrammes en LaTeX

Créez des figures TikZ dans un éditeur de code avec aperçu du rendu, ou dessinez des circuits dans le concepteur visuel CircuiTikZ. Insérez le résultat sous forme de LaTeX plutôt que d’image matricielle.

<p align="center"><img src="docs/media/circuit-editing.webp" alt="Édition de circuits" width="100%"></p>

<p align="center"><img src="docs/media/tikz-editing.webp" alt="Édition du code TikZ" width="100%"></p>

### Gérer des projets LaTeX

Organisez documents et ressources, travaillez avec plusieurs fichiers source et insérez figures, étiquettes et références dans le sous-ensemble pris en charge. Le dépôt comprend un module BibTeX/BibLaTeX autonome.

<p align="center"><img src="docs/media/project-editing.webp" alt="Gérer des projets LaTeX" width="100%"></p>

## Premiers pas

**Web.** [lineae.aminiam.com](https://lineae.aminiam.com/)

**Application de bureau.** Téléchargez les versions Windows x64 et macOS Apple Silicon depuis [GitHub Releases](https://github.com/AminiamEva/Lineae/releases). Consultez les notes de version pour les fonctionnalités et prérequis. Les premiers paquets peuvent être non signés ou signés de manière ad hoc. Le rendu et la compilation peuvent différer entre les versions web et de bureau.

[Guide d’installation macOS](docs/macos-distribution.md#install-and-verify-on-a-mac)

## Architecture

ProseMirror assure l’édition structurée et MathLive la saisie mathématique. Une couche LaTeX tenant compte du code source relie le modèle d’édition aux fichiers natifs. L’architecture associe une interface réactive aux informations de mise en page d’un moteur TeX, référence pour la composition finale.

[Architecture de l’éditeur](docs/EDITOR_ARCHITECTURE.md) · [Choix du moteur](docs/dual-engine/ENGINE_RESOLUTION.md) · [Précision et limites](docs/dual-engine/ACCURACY_MATRIX.md) · [API bibliographique](docs/bib-engine/API.md)

## État du développement

Lineae en est à ses débuts. L’importation et l’édition visuelle couvrent un sous-ensemble croissant de LaTeX ; extensions complexes et macros personnalisées peuvent nécessiter une édition du code. Les structures modifiées peuvent être sérialisées différemment. La concordance exacte de la mise en page et les allers-retours sans perte restent des objectifs. La fidélité du rendu, la fiabilité de l’édition et la préservation du code sont prioritaires.

[Feuille de route](docs/IMPLEMENTATION_ROADMAP.md) · [Versions](https://github.com/AminiamEva/Lineae/releases)

## Compiler depuis les sources

Pour l’application web, installez Node.js, npm et Python 3 :

```sh
git clone https://github.com/AminiamEva/Lineae.git
cd Lineae
npm ci
npm run build
```

Préparez les ressources MathLive :

```sh
archive="$(npm pack mathlive@0.108.0 --silent)"
mkdir -p apps/web/vendor/mathlive
tar -xzf "$archive" -C apps/web/vendor/mathlive --strip-components=1 package/mathlive.min.js package/fonts
rm "$archive"
```

Préparez l’environnement d’exécution TikZ :

```sh
npm run vendor:tikz
```

```sh
python3 -m http.server 8000 --directory apps/web
```

Ouvrir: [localhost:8000](http://localhost:8000)

[Guide de compilation de bureau](docs/desktop-preview.md). Respectez les procédures de test et d’intégration continue du dépôt.

## Contribuer

Les rapports de bogues, exemples LaTeX reproductibles et améliorations de la documentation ou du code sont les bienvenus. Le CLA s’applique aux contributions externes ; toute modification substantielle exige une nouvelle acceptation expresse.

[Guide de contribution](CONTRIBUTING.md) · [Accord de licence des contributeurs](CLA.md) · [Texte chinois faisant foi](CLA.zh-CN.md)

## Licence

Sauf indication contraire, Lineae est distribué sous [AGPL-3.0-only](LICENSE). Les composants tiers conservent leurs licences. L’éditeur CircuiTikZ est adapté de [CircuiTikZ-Designer](https://github.com/Circuit2TikZ/CircuiTikZ-Designer) ; l’aperçu TikZ dans le navigateur utilise [mp-tikz-wasm](https://github.com/jmckalex/mp-tikz-wasm).

## Contributeurs

<a href="https://github.com/AminiamEva/Lineae/graphs/contributors"><img src="https://contrib.rocks/image?repo=AminiamEva/lineae" alt="Contributeurs"></a>

Made with [contrib.rocks](https://contrib.rocks).
