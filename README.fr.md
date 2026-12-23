<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="apps/web/assets/brand/lineae-new-dark.png"><img src="apps/web/assets/brand/lineae-new-light.png" alt="Lineæ" width="207" height="96"></picture></p>

<h3 align="center">Écrire en LaTeX directement dans la page</h3>
<p align="center">Éditeur LaTeX WYSIWYG libre</p>

<p align="center"><a href="https://lineae.aminiam.com/homepage/">Site officiel</a> · <a href="https://lineae.aminiam.com/docs/">Documentation</a> · <a href="https://lineae.aminiam.com/">Essayer en ligne</a> · <a href="https://github.com/AminiamEva/Lineae/releases">Télécharger</a> · <a href="https://github.com/AminiamEva/Lineae/issues">Signaler un problème</a></p>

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

Lineae est un éditeur visuel LaTeX destiné à la rédaction scientifique et technique. Il offre le confort d’un traitement de texte pour les documents mathématiques, tout en travaillant directement avec des fichiers `.tex` ordinaires.

Lineae intègre la composition de TeX à la surface d’édition elle-même : édition directe sur la page, code source LaTeX natif et composition réactive.

## Fonctionnalités

### Édition du texte

Le texte, les titres, les listes et les tableaux se modifient directement dans la page. L’éditeur propose les commandes usuelles de mise en forme, des raccourcis clavier et l’annulation des modifications. Deux modes d’affichage sont disponibles : page par page ou en continu.

<p align="center"><img src="docs/media/document-editing.webp" alt="Édition du texte" width="100%"></p>

### Édition des formules

Les formules, qu’elles figurent dans le texte ou sur une ligne à part, se modifient dans le document. On peut saisir des commandes LaTeX ou déplacer le curseur au clavier à l’intérieur des fractions, des intégrales et des matrices.

<p align="center"><img src="docs/media/math-editing.webp" alt="Édition des formules" width="100%"></p>

### LaTeX natif et préservation du code source

Modifiez les fichiers `.tex` natifs en mode document, source ou écran partagé. Les modifications visuelles prises en charge appliquent des corrections locales, préservant le texte, les commentaires, les espaces et la graphie des commandes non modifiés.

<p align="center"><img src="docs/media/source-switching.webp" alt="Document et code source" width="100%"></p>

### Édition réactive et composition TeX

La composition réagit immédiatement à la saisie et prend le résultat de TeX comme référence. Le rendu hybride récupère les informations de composition de manière asynchrone.

<p align="center"><img src="docs/media/typesetting-fidelity.webp" alt="Fidélité de la mise en page" width="100%"></p>

### TikZ et schémas électriques

Un éditeur de code avec aperçu permet de créer des figures TikZ. Une interface graphique CircuiTikZ permet également de dessiner des circuits électriques. Les figures peuvent être insérées sous forme de code LaTeX modifiable plutôt que d’images matricielles.

<p align="center"><img src="docs/media/circuit-editing.webp" alt="Édition de circuits" width="100%"></p>

<p align="center"><img src="docs/media/tikz-editing.webp" alt="Édition du code TikZ" width="100%"></p>

### Gestion des projets LaTeX

On peut gérer plusieurs fichiers source et les ressources qui leur sont associées, insérer des illustrations, des labels et des renvois dans les structures prises en charge. Le dépôt comprend aussi un module indépendant de gestion bibliographique pour BibTeX et BibLaTeX.

<p align="center"><img src="docs/media/project-editing.webp" alt="Gestion des projets LaTeX" width="100%"></p>

### Modèles et espace de travail

La bibliothèque intégrée propose des modèles multilingues et des miniatures locales. L’écran d’accueil de la version de bureau permet de créer des documents et d’ouvrir les documents récents et les projets existants.

[Commandes LaTeX prises en charge (en anglais)](docs/supported-commands.md)

## Comparaison avec les autres éditeurs

| Fonctionnalité | Lineæ | Overleaf | TeXmacs | LyX | Texpile |
| --- | --- | --- | --- | --- | --- |
| Prise en charge native de `.tex` | ✅ | ✅ | ❌ Importation et exportation uniquement | ❌ Importation et exportation uniquement | ✅ |
| Composition en temps réel | ✅ | 🟡 Recompilation automatique, pas de composition à chaque frappe | ✅ Composition native en temps réel, distincte du résultat LaTeX | 🟡 WYSIWYM avec aperçu instantané de certains éléments | ✅ |
| Édition directe sur la page composée | ✅ | ❌ | ✅ | ❌ | ❌ |
| Édition visuelle du contenu | ✅ | 🟡 Éditeur visuel distinct | ✅ | ✅ | 🟡 Édition du texte courant ; éditeurs dédiés aux équations et autres structures |
| Facilité d’utilisation sans connaissance de LaTeX | ✅ | 🟡 Édition de base accessible ; fonctions avancées nécessitant LaTeX | ✅ | 🟡 Prise en main de l’interface nécessaire | ✅ |
| Plusieurs moteurs TeX | 🟡 XeLaTeX et LuaLaTeX largement pris en charge ; pdfLaTeX en développement | ✅ | ❌ Moteur de composition indépendant | ✅ | ✅ Aperçu en direct limité à LuaLaTeX |
| Extensions LaTeX | 🟡 Compilation des extensions ; édition visuelle limitée | ✅ | ❌ Modèle de document et moteur de composition propres | 🟡 Extensions prises en charge ; édition visuelle native limitée | 🟡 Compilation des extensions ; édition visuelle limitée |
| Maturité du projet | 🟡 Projet récent en développement actif | ✅ Éditeur LaTeX en ligne mature et largement utilisé | ✅ | ✅ | 🟡 |
| Version web | ✅ | ✅ | ❌ | ❌ | 🟡 Édition dans le navigateur lors des sessions collaboratives |
| Collaboration en temps réel | ▶️ Prévu | ✅ | 🟡 Expérimental | ❌ | ✅ |
| Utilisation locale hors ligne | ✅ | 🟡 Auto-hébergement nécessaire | ✅ | ✅ | ✅ |

✅ Pris en charge ou mature · 🟡 Partiel, limité ou en développement · ❌ Non pris en charge · ▶️ Prévu

## Premiers pas

**Version web:** [lineae.aminiam.com](https://lineae.aminiam.com/)

**Application de bureau.** Téléchargez Lineae pour Windows x64 ou macOS sur Apple Silicon depuis [GitHub Releases](https://github.com/AminiamEva/Lineae/releases). Consultez le [guide d’installation sur macOS](docs/macos-distribution.md#install-and-verify-on-a-mac).

## Architecture

Lineae sépare quatre couches : édition structurée, synchronisation du code source, composition et application. Les transactions sont distinctes de l’analyse LaTeX, des modifications locales et de la composition asynchrone. Le même éditeur est utilisé sur le Web et sur ordinateur.

[Choix du moteur](docs/dual-engine/ENGINE_RESOLUTION.md) · [Précision et limites](docs/dual-engine/ACCURACY_MATRIX.md) · [API bibliographique](docs/bib-engine/API.md)

## État du projet

Priorités actuelles : édition réversible sans perte, ajustement asynchrone de la composition, compatibilité avec les moteurs et extensions TeX, stabilité de la version de bureau et collaboration en temps réel.

[Versions](https://github.com/AminiamEva/Lineae/releases)

## Compilation en local

Après avoir installé Node.js et npm, lancez les commandes suivantes :

```sh
git clone https://github.com/AminiamEva/Lineae.git
cd Lineae
npm ci
npm run vendor:mathlive
npm run vendor:tikz
npm run build
npm start
```

Une fois le serveur lancé, rendez-vous sur [localhost:8000](http://localhost:8000).

Pour compiler et empaqueter l’application de bureau, consultez le [guide de compilation](docs/desktop-preview.md). Avant de soumettre des modifications, suivez les procédures de test et de CI du dépôt.

## Contribuer au projet

Les signalements de bugs, les exemples minimaux permettant de les reproduire et les contributions au code ou à la documentation sont les bienvenus. Les contributeurs externes doivent accepter le CLA. Toute modification substantielle de l’accord nécessite un nouvel accord explicite. Voir le guide de contribution.

[Guide de contribution](CONTRIBUTING.md) · [Accord de licence des contributeurs](CLA.md) · [Texte chinois faisant foi](CLA.zh-CN.md)

## Licence

Sauf indication contraire, Lineae est distribué sous [AGPL-3.0-only](LICENSE). Les composants tiers conservent leurs licences ; voir les [mentions relatives aux composants tiers](apps/web/assets/notices/) et les [textes des licences](apps/web/assets/licenses/).

## Contributeurs

<a href="https://github.com/AminiamEva/Lineae/graphs/contributors"><img src="https://contrib.rocks/image?repo=AminiamEva/lineae" alt="Contributeurs"></a>

