<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="apps/web/assets/brand/lineae-new-dark.png"><img src="apps/web/assets/brand/lineae-new-light.png" alt="Lineæ" width="207" height="96"></picture></p>

<h3 align="center">Écrire en LaTeX directement dans la page</h3>
<p align="center">Éditeur LaTeX WYSIWYG libre</p>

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

## Qu’est-ce que Lineae ?

Lorsqu’on rédige un article en LaTeX, on passe souvent du code au PDF pour vérifier la mise en page. Avec Lineae, on peut travailler directement sur le document, comme dans un traitement de texte, tout en conservant le format `.tex`. L’objectif du projet est de retrouver à l’écran, pendant la rédaction, une mise en page aussi proche que possible de celle produite par TeX.

## Fonctionnalités

### Édition du texte

Le texte, les titres, les listes et les tableaux se modifient directement dans la page. L’éditeur propose les commandes usuelles de mise en forme, des raccourcis clavier et l’annulation des modifications. Deux modes d’affichage sont disponibles : page par page ou en continu.

<p align="center"><img src="docs/media/document-editing.webp" alt="Édition du texte" width="100%"></p>

### Édition des formules

Les formules, qu’elles figurent dans le texte ou sur une ligne à part, se modifient dans le document. On peut saisir des commandes LaTeX ou déplacer le curseur au clavier à l’intérieur des fractions, des intégrales et des matrices.

<p align="center"><img src="docs/media/math-editing.webp" alt="Édition des formules" width="100%"></p>

### Document et code source

Trois modes permettent d’afficher le document, le code source ou les deux côte à côte. On peut ouvrir un fichier `.tex` existant et modifier visuellement les structures prises en charge. Les commandes non reconnues sont, dans la mesure du possible, conservées telles quelles pour permettre une modification manuelle.

<p align="center"><img src="docs/media/source-switching.webp" alt="Document et code source" width="100%"></p>

### Fidélité de la mise en page

Les polices, les espacements, le placement des formules et les sauts de ligne ou de page doivent se rapprocher du résultat de la compilation TeX. Nous travaillons sur le rendu pour y parvenir sans ralentir la saisie.

<p align="center"><img src="docs/media/typesetting-fidelity.webp" alt="Fidélité de la mise en page" width="100%"></p>

### TikZ et schémas électriques

Un éditeur de code avec aperçu permet de créer des figures TikZ. Une interface graphique CircuiTikZ permet également de dessiner des circuits électriques. Les figures peuvent être insérées sous forme de code LaTeX modifiable plutôt que d’images matricielles.

<p align="center"><img src="docs/media/circuit-editing.webp" alt="Édition de circuits" width="100%"></p>

<p align="center"><img src="docs/media/tikz-editing.webp" alt="Édition du code TikZ" width="100%"></p>

### Gestion des projets LaTeX

On peut gérer plusieurs fichiers source et les ressources qui leur sont associées, insérer des illustrations, des labels et des renvois dans les structures prises en charge. Le dépôt comprend aussi un module indépendant de gestion bibliographique pour BibTeX et BibLaTeX.

<p align="center"><img src="docs/media/project-editing.webp" alt="Gestion des projets LaTeX" width="100%"></p>

## Premiers pas

**Version web:** [lineae.aminiam.com](https://lineae.aminiam.com/)

**Application de bureau:** Téléchargez les versions Windows x64 et macOS Apple Silicon depuis [GitHub Releases](https://github.com/AminiamEva/Lineae/releases). Consultez les notes de version pour les fonctionnalités et prérequis. Les premiers paquets peuvent être non signés ou signés de manière ad hoc. Le rendu et la compilation peuvent différer entre les versions web et de bureau.

[Guide d’installation macOS](docs/macos-distribution.md#install-and-verify-on-a-mac)

## Architecture

L’éditeur de documents repose sur ProseMirror et la saisie des formules sur MathLive. Le parseur et le sérialiseur LaTeX assurent la conversion entre le modèle interne et les fichiers .tex. Le système de rendu est conçu pour exploiter les informations de composition fournies par TeX tout en gardant une saisie fluide.

[Architecture de l’éditeur](docs/EDITOR_ARCHITECTURE.md) · [Choix du moteur](docs/dual-engine/ENGINE_RESOLUTION.md) · [Précision et limites](docs/dual-engine/ACCURACY_MATRIX.md) · [API bibliographique](docs/bib-engine/API.md)

## État du projet

Le projet en est encore à ses débuts. Certains packages et macros personnalisées nécessitent une intervention dans le code source. Après une modification dans l’éditeur visuel, le code généré peut différer du code initial. Nos priorités sont la fidélité au rendu de TeX, la stabilité de l’éditeur et la conservation du source. L’ouverture, la modification et l’enregistrement sans perte de n’importe quel document ne sont pas encore garantis.

[Feuille de route](docs/IMPLEMENTATION_ROADMAP.md) · [Versions](https://github.com/AminiamEva/Lineae/releases)

## Compilation en local

Après avoir installé Node.js, npm et Python 3, lancez les commandes suivantes :

```sh
git clone https://github.com/AminiamEva/Lineae.git
cd Lineae
npm ci
npm run build
```

Installez ensuite les fichiers de MathLive :

```sh
archive="$(npm pack mathlive@0.108.0 --silent)"
mkdir -p apps/web/vendor/mathlive
tar -xzf "$archive" -C apps/web/vendor/mathlive --strip-components=1 package/mathlive.min.js package/fonts
rm "$archive"
```

Installez les dépendances de TikZ :

```sh
npm run vendor:tikz
```

```sh
python3 -m http.server 8000 --directory apps/web
```

Une fois le serveur lancé, rendez-vous sur [localhost:8000](http://localhost:8000).

Pour compiler et empaqueter l’application de bureau, consultez le [guide de compilation](docs/desktop-preview.md). Avant de soumettre des modifications, suivez les procédures de test et de CI du dépôt.

## Contribuer au projet

Les signalements de bugs, les exemples minimaux permettant de les reproduire et les contributions au code ou à la documentation sont les bienvenus. Les contributeurs externes doivent accepter le CLA. Toute modification substantielle de l’accord nécessite un nouvel accord explicite. Voir le guide de contribution.

[Guide de contribution](CONTRIBUTING.md) · [Accord de licence des contributeurs](CLA.md) · [Texte chinois faisant foi](CLA.zh-CN.md)

## Licence

Sauf indication contraire, Lineae est distribué sous [AGPL-3.0-only](LICENSE). Les composants tiers conservent leurs licences. L’éditeur CircuiTikZ est adapté de [CircuiTikZ-Designer](https://github.com/Circuit2TikZ/CircuiTikZ-Designer) ; l’aperçu TikZ dans le navigateur utilise [mp-tikz-wasm](https://github.com/jmckalex/mp-tikz-wasm).

## Contributeurs

<a href="https://github.com/AminiamEva/Lineae/graphs/contributors"><img src="https://contrib.rocks/image?repo=AminiamEva/lineae" alt="Contributeurs"></a>

Liste générée avec [contrib.rocks](https://contrib.rocks).
