<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="apps/web/assets/brand/lineae-new-dark.png"><img src="apps/web/assets/brand/lineae-new-light.png" alt="Lineæ" width="207" height="96"></picture></p>

<h3 align="center">Escribe LaTeX directamente sobre el documento</h3>
<p align="center">Editor LaTeX WYSIWYG de código abierto</p>

<p align="center"><a href="https://lineae.aminiam.com/homepage/">Sitio web</a> · <a href="https://lineae.aminiam.com/docs/">Documentación</a> · <a href="https://lineae.aminiam.com/">Probar en línea</a> · <a href="https://github.com/AminiamEva/Lineae/releases">Descargar</a> · <a href="https://github.com/AminiamEva/Lineae/issues">Notificar un problema</a></p>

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

## ¿Qué es Lineae?

Cuando escribimos un artículo con LaTeX, solemos alternar entre el código y el PDF para comprobar cómo queda cada cambio. Lineae propone editar el documento sobre la propia página, como en un procesador de textos, sin dejar de trabajar con archivos `.tex`. Nuestro objetivo es que lo que aparece en el editor se parezca lo máximo posible al resultado real de TeX.

## Qué puedes hacer

### Edición de documentos

Puedes modificar el texto, los encabezados, las listas y las tablas directamente en la página. El editor cuenta con herramientas de formato, atajos de teclado y funciones para deshacer y rehacer cambios. Permite trabajar por páginas o en una vista continua.

<p align="center"><img src="docs/media/document-editing.webp" alt="Edición de documentos" width="100%"></p>

### Fórmulas matemáticas

Edita tanto las fórmulas integradas en el texto como las que ocupan su propia línea. Puedes escribir comandos LaTeX y moverte con el teclado por fracciones, integrales y matrices.

<p align="center"><img src="docs/media/math-editing.webp" alt="Fórmulas matemáticas" width="100%"></p>

### LaTeX nativo y conservación del código fuente

Edita archivos `.tex` nativos en las vistas de documento, código fuente y pantalla dividida. Las ediciones visuales compatibles aplican cambios locales y conservan el texto, los comentarios, los espacios y la escritura de los comandos sin modificar.

<p align="center"><img src="docs/media/source-switching.webp" alt="Documento y código fuente" width="100%"></p>

### Edición en tiempo real y composición TeX

La composición responde inmediatamente a la edición y toma la salida de TeX como referencia. El sistema híbrido obtiene información de composición de forma asíncrona.

<p align="center"><img src="docs/media/typesetting-fidelity.webp" alt="Fidelidad al PDF" width="100%"></p>

### TikZ y circuitos eléctricos

Puedes escribir código TikZ y ver el dibujo mientras lo editas, o crear circuitos con la herramienta gráfica de CircuiTikZ. Las figuras se pueden insertar como código LaTeX editable, en lugar de como imágenes de mapa de bits.

<p align="center"><img src="docs/media/circuit-editing.webp" alt="Edición de circuitos" width="100%"></p>

<p align="center"><img src="docs/media/tikz-editing.webp" alt="Edición de código TikZ" width="100%"></p>

### Proyectos con varios archivos

Gestiona los archivos fuente y los recursos del proyecto. El editor permite insertar imágenes, etiquetas y referencias cruzadas dentro de las estructuras que admite. El repositorio también contiene un módulo independiente para BibTeX y BibLaTeX.

<p align="center"><img src="docs/media/project-editing.webp" alt="Proyectos con varios archivos" width="100%"></p>

### Plantillas y espacio de trabajo

La biblioteca integrada incluye plantillas multilingües y miniaturas locales. La pantalla de inicio de escritorio permite crear documentos y abrir documentos recientes y proyectos existentes.

## Comparación con otros editores

[Tabla comparativa de funciones (en inglés)](README.md#comparison-with-related-editors)

## Primeros pasos

**Versión web:** [lineae.aminiam.com](https://lineae.aminiam.com/)

**Aplicación de escritorio:** Descarga las versiones para Windows x64 y macOS Apple Silicon desde [GitHub Releases](https://github.com/AminiamEva/Lineae/releases). Consulta las notas de versión para conocer las funciones y requisitos. Los primeros paquetes pueden carecer de firma o llevar una firma ad hoc. Las funciones de renderizado y compilación pueden diferir entre web y escritorio.

[Guía de instalación en macOS](docs/macos-distribution.md#install-and-verify-on-a-mac)

## Arquitectura

Lineae separa cuatro capas: edición estructurada, sincronización del código fuente, composición y aplicación. Las transacciones se separan del análisis de LaTeX, los cambios locales y la composición asíncrona. Las ediciones web y de escritorio comparten el editor.

[Selección del motor](docs/dual-engine/ENGINE_RESOLUTION.md) · [Precisión y limitaciones](docs/dual-engine/ACCURACY_MATRIX.md) · [API de bibliografía](docs/bib-engine/API.md)

## Estado del proyecto

Prioridades actuales: edición reversible sin pérdidas, ajuste asíncrono de la composición, compatibilidad con motores y paquetes TeX, estabilidad de escritorio y colaboración en tiempo real.

[Versiones](https://github.com/AminiamEva/Lineae/releases)

## Compilación local

Instala Node.js y npm y ejecuta estos comandos:

```sh
git clone https://github.com/AminiamEva/Lineae.git
cd Lineae
npm ci
npm run vendor:mathlive
npm run vendor:tikz
npm run build
npm start
```

Una vez iniciado el servidor, entra en [localhost:8000](http://localhost:8000).

Para compilar y empaquetar la aplicación de escritorio, consulta la [guía de compilación](docs/desktop-preview.md). Antes de enviar cambios, sigue los procedimientos de pruebas y CI del repositorio.

## Cómo colaborar

Se agradecen los avisos de errores, los ejemplos mínimos que permitan reproducirlos y las mejoras de código o documentación. Para contribuir desde fuera del equipo es necesario aceptar el CLA. Si el acuerdo cambia de forma sustancial, habrá que aceptarlo de nuevo. Consulta la guía de contribución.

[Guía de contribución](CONTRIBUTING.md) · [Acuerdo de licencia del colaborador](CLA.md) · [Texto chino vinculante](CLA.zh-CN.md)

## Licencia

Salvo indicación contraria, Lineae se distribuye bajo [AGPL-3.0-only](LICENSE). Los componentes de terceros conservan sus licencias; véanse los [avisos de terceros](THIRD_PARTY_NOTICES.md).

## Colaboradores

<a href="https://github.com/AminiamEva/Lineae/graphs/contributors"><img src="https://contrib.rocks/image?repo=AminiamEva/lineae" alt="Colaboradores"></a>

