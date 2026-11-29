<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="apps/web/assets/brand/lineae-new-dark.png"><img src="apps/web/assets/brand/lineae-new-light.png" alt="Lineæ" width="207" height="96"></picture></p>

<h3 align="center">Escribe con naturalidad. Compón con elegancia.</h3>
<p align="center">Un editor LaTeX WYSIWYG de código abierto.</p>

<p align="center"><a href="https://lineae.aminiam.com/">Probar en línea</a> · <a href="https://github.com/AminiamEva/Lineae/releases">Descargar</a> · <a href="https://github.com/AminiamEva/Lineae/issues">Notificar un problema</a></p>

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

<p align="center"><img src="docs/media/overview.png" alt="Lineae editando un documento matemático" width="100%"></p>

## Acerca de Lineae

Lineae es un editor visual de LaTeX para la escritura académica y técnica. Acerca la experiencia de un procesador de textos a los documentos matemáticos y mantiene los archivos .tex habituales en el centro del flujo de trabajo. Busca integrar la composición de TeX en la edición para que el documento editado coincida con el compilado. El proyecto está en desarrollo y aún no garantiza una coincidencia exacta.

## Funciones

### Escribir directamente en la página

Edita párrafos, títulos, listas y tablas con controles de formato habituales, atajos y opciones de deshacer y rehacer. Trabaja en vista paginada o continua.

<p align="center"><img src="docs/media/document-editing.webp" alt="Escribir directamente en la página" width="100%"></p>

### Editar fórmulas en el documento

Edita fórmulas en línea y destacadas sin salir del documento. Introduce comandos LaTeX y navega por fracciones, integrales y matrices con el teclado.

<p align="center"><img src="docs/media/math-editing.webp" alt="Editar fórmulas en el documento" width="100%"></p>

### Edición visual, LaTeX nativo

Alterna entre documento, código fuente y pantalla dividida. Abre archivos .tex normales, edita visualmente las estructuras compatibles y vuelve al código cuando lo necesites. Las construcciones no compatibles se conservan como código cuando es posible.

<p align="center"><img src="docs/media/source-switching.webp" alt="Edición visual, LaTeX nativo" width="100%"></p>

### Hacia una composición fiel

Lineae toma el documento compilado con TeX como referencia para fuentes, espacios, fórmulas, saltos de línea y geometría de página. Su arquitectura evoluciona para combinar una edición fluida con datos de maquetación de TeX.

<p align="center"><img src="docs/media/typesetting-fidelity.webp" alt="Hacia una composición fiel" width="100%"></p>

### Diagramas en LaTeX

Crea figuras TikZ con un editor de código y una vista previa, o dibuja circuitos en el diseñador visual CircuiTikZ. Inserta el resultado como LaTeX en lugar de una imagen de mapa de bits.

<p align="center"><img src="docs/media/circuit-editing.webp" alt="Edición de circuitos" width="100%"></p>

<p align="center"><img src="docs/media/tikz-editing.webp" alt="Edición de código TikZ" width="100%"></p>

### Proyectos LaTeX

Organiza documentos y recursos, trabaja con varios archivos fuente e inserta figuras, etiquetas y referencias dentro del subconjunto compatible. El repositorio incluye un módulo independiente de BibTeX/BibLaTeX.

<p align="center"><img src="docs/media/project-editing.webp" alt="Proyectos LaTeX" width="100%"></p>

## Primeros pasos

**Web.** [lineae.aminiam.com](https://lineae.aminiam.com/)

**Escritorio.** Descarga las versiones para Windows x64 y macOS Apple Silicon desde [GitHub Releases](https://github.com/AminiamEva/Lineae/releases). Consulta las notas de versión para conocer las funciones y requisitos. Los primeros paquetes pueden carecer de firma o llevar una firma ad hoc. Las funciones de renderizado y compilación pueden diferir entre web y escritorio.

[Guía de instalación en macOS](docs/macos-distribution.md#install-and-verify-on-a-mac)

## Arquitectura

ProseMirror se utiliza para la edición estructurada y MathLive para la entrada matemática. Una capa LaTeX consciente del código fuente conecta el modelo de edición con los archivos nativos. La arquitectura busca combinar una interfaz ágil con información de maquetación de un motor TeX, referencia para la composición final.

[Arquitectura del editor](docs/EDITOR_ARCHITECTURE.md) · [Selección del motor](docs/dual-engine/ENGINE_RESOLUTION.md) · [Precisión y limitaciones](docs/dual-engine/ACCURACY_MATRIX.md) · [API de bibliografía](docs/bib-engine/API.md)

## Estado del desarrollo

Lineae está en una fase temprana. La importación y edición visual cubren un subconjunto creciente de LaTeX; los paquetes complejos y las macros personalizadas pueden requerir editar el código. Las estructuras editadas pueden serializarse de otra forma. La coincidencia exacta de maquetación y la conversión de ida y vuelta sin pérdidas siguen siendo objetivos. Se priorizan la fidelidad del renderizado, la fiabilidad de la edición y la conservación del código.

[Hoja de ruta](docs/IMPLEMENTATION_ROADMAP.md) · [Versiones](https://github.com/AminiamEva/Lineae/releases)

## Compilar desde el código fuente

Para la aplicación web, instala Node.js, npm y Python 3:

```sh
git clone https://github.com/AminiamEva/Lineae.git
cd Lineae
npm ci
npm run build
```

Prepara los recursos de MathLive:

```sh
archive="$(npm pack mathlive@0.108.0 --silent)"
mkdir -p apps/web/vendor/mathlive
tar -xzf "$archive" -C apps/web/vendor/mathlive --strip-components=1 package/mathlive.min.js package/fonts
rm "$archive"
```

Prepara el entorno de ejecución de TikZ:

```sh
npm run vendor:tikz
```

```sh
python3 -m http.server 8000 --directory apps/web
```

Abre: [localhost:8000](http://localhost:8000)

[Guía de compilación de escritorio](docs/desktop-preview.md). Las contribuciones deben seguir el flujo de pruebas y CI del repositorio.

## Contribuir

Se agradecen informes de errores, ejemplos LaTeX reproducibles y mejoras de documentación y código. El CLA se aplica a las contribuciones externas; los cambios sustanciales requieren una nueva aceptación expresa.

[Guía de contribución](CONTRIBUTING.md) · [Acuerdo de licencia del colaborador](CLA.md) · [Texto chino vinculante](CLA.zh-CN.md)

## Licencia

Salvo indicación contraria, Lineae se distribuye bajo [AGPL-3.0-only](LICENSE). Los componentes de terceros conservan sus licencias. El editor CircuiTikZ se basa en [CircuiTikZ-Designer](https://github.com/Circuit2TikZ/CircuiTikZ-Designer); la vista previa de TikZ en el navegador utiliza [mp-tikz-wasm](https://github.com/jmckalex/mp-tikz-wasm).

## Colaboradores

<a href="https://github.com/AminiamEva/Lineae/graphs/contributors"><img src="https://contrib.rocks/image?repo=AminiamEva/lineae" alt="Colaboradores"></a>

Made with [contrib.rocks](https://contrib.rocks).
