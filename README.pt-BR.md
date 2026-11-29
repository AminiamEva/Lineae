<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="apps/web/assets/brand/lineae-new-dark.png"><img src="apps/web/assets/brand/lineae-new-light.png" alt="Lineæ" width="207" height="96"></picture></p>

<h3 align="center">Escreva LaTeX diretamente no documento</h3>
<p align="center">Editor LaTeX WYSIWYG de código aberto</p>

<p align="center"><a href="https://lineae.aminiam.com/">Experimentar online</a> · <a href="https://github.com/AminiamEva/Lineae/releases">Baixar</a> · <a href="https://github.com/AminiamEva/Lineae/issues">Relatar um problema</a></p>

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

<p align="center"><img src="docs/media/overview.png" alt="Lineae editando um documento matemático" width="100%"></p>

## O que é o Lineae?

Ao escrever um artigo em LaTeX, é comum alternar entre o código e o PDF para conferir como ficou cada mudança. A proposta do Lineae é permitir a edição diretamente na página, como em um editor de texto, sem abrir mão dos arquivos `.tex`. Queremos que o documento, já durante a escrita, fique o mais próximo possível do resultado gerado pelo TeX.

## Principais recursos

### Edição de documentos

É possível editar o texto, os títulos, as listas e as tabelas diretamente na página. O editor oferece ferramentas de formatação, atalhos de teclado e opções para desfazer e refazer alterações. A visualização pode ser paginada ou contínua.

<p align="center"><img src="docs/media/document-editing.webp" alt="Edição de documentos" width="100%"></p>

### Editor de fórmulas

Edite tanto as fórmulas no corpo do texto quanto as que aparecem em destaque. Além de digitar comandos LaTeX, você pode usar o teclado para mover o cursor dentro de frações, integrais e matrizes.

<p align="center"><img src="docs/media/math-editing.webp" alt="Editor de fórmulas" width="100%"></p>

### Documento e código-fonte

Há três modos de visualização: documento, código-fonte e os dois lado a lado. Você pode abrir arquivos `.tex` existentes e editar pela interface gráfica as estruturas já suportadas. Sempre que possível, os comandos ainda não suportados são mantidos no código para edição manual.

<p align="center"><img src="docs/media/source-switching.webp" alt="Documento e código-fonte" width="100%"></p>

### Fidelidade ao PDF

O resultado da compilação com TeX é a referência para as fontes, os espaçamentos, as fórmulas e as quebras de linha e de página. Estamos aprimorando a renderização para reproduzir esse resultado sem prejudicar a fluidez da edição.

<p align="center"><img src="docs/media/typesetting-fidelity.webp" alt="Fidelidade ao PDF" width="100%"></p>

### TikZ e circuitos elétricos

Escreva código TikZ e acompanhe a prévia do desenho ou use a interface gráfica do CircuiTikZ para montar circuitos. Os desenhos podem ser inseridos como código LaTeX editável, em vez de imagens rasterizadas.

<p align="center"><img src="docs/media/circuit-editing.webp" alt="Edição de circuitos" width="100%"></p>

<p align="center"><img src="docs/media/tikz-editing.webp" alt="Edição do código TikZ" width="100%"></p>

### Projetos com vários arquivos

O editor permite gerenciar arquivos-fonte e recursos do projeto, além de inserir figuras, rótulos e referências cruzadas nas estruturas suportadas. O repositório também inclui um módulo independente para trabalhar com BibTeX e BibLaTeX.

<p align="center"><img src="docs/media/project-editing.webp" alt="Projetos com vários arquivos" width="100%"></p>

## Primeiros passos

**Versão web:** [lineae.aminiam.com](https://lineae.aminiam.com/)

**Versão para desktop:** Baixe as versões para Windows x64 e macOS Apple Silicon no [GitHub Releases](https://github.com/AminiamEva/Lineae/releases). Consulte as notas de lançamento para conhecer recursos e requisitos. Os primeiros pacotes podem não ter assinatura ou ter assinatura ad hoc. Renderização e compilação podem diferir entre web e desktop.

[Guia de instalação no macOS](docs/macos-distribution.md#install-and-verify-on-a-mac)

## Arquitetura

Usamos ProseMirror no editor de documentos e MathLive na entrada de fórmulas. O parser e o serializador de LaTeX fazem a conversão entre o modelo interno do editor e os arquivos .tex. A renderização foi pensada para aproveitar os dados de composição do TeX sem comprometer a velocidade de edição.

[Arquitetura do editor](docs/EDITOR_ARCHITECTURE.md) · [Seleção do motor](docs/dual-engine/ENGINE_RESOLUTION.md) · [Precisão e limitações](docs/dual-engine/ACCURACY_MATRIX.md) · [API de bibliografia](docs/bib-engine/API.md)

## Andamento do projeto

O Lineae ainda está em fase inicial. Pacotes mais complexos e macros personalizadas podem exigir ajustes manuais no código-fonte. Depois de uma edição pela interface gráfica, o código gerado também pode ficar diferente do original. No momento, o foco é melhorar a fidelidade ao resultado compilado, a estabilidade do editor e a preservação do código. Ainda não garantimos que qualquer documento possa ser aberto, editado e salvo sem perdas.

[Roteiro de implementação](docs/IMPLEMENTATION_ROADMAP.md) · [Versões](https://github.com/AminiamEva/Lineae/releases)

## Como compilar localmente

Instale Node.js, npm e Python 3 e execute os comandos abaixo:

```sh
git clone https://github.com/AminiamEva/Lineae.git
cd Lineae
npm ci
npm run build
```

Instale os arquivos do MathLive:

```sh
archive="$(npm pack mathlive@0.108.0 --silent)"
mkdir -p apps/web/vendor/mathlive
tar -xzf "$archive" -C apps/web/vendor/mathlive --strip-components=1 package/mathlive.min.js package/fonts
rm "$archive"
```

Instale as dependências do TikZ:

```sh
npm run vendor:tikz
```

```sh
python3 -m http.server 8000 --directory apps/web
```

Com o servidor em execução, acesse [localhost:8000](http://localhost:8000).

Para compilar e empacotar a versão desktop, consulte o [guia de compilação](docs/desktop-preview.md). Antes de enviar alterações, siga os procedimentos de testes e CI do repositório.

## Como contribuir

São bem-vindos relatos de bugs, exemplos mínimos que reproduzam problemas e contribuições ao código ou à documentação. Contribuidores externos precisam aceitar o CLA. Mudanças substanciais no acordo exigem uma nova aceitação expressa. Consulte o guia de contribuição.

[Guia de contribuição](CONTRIBUTING.md) · [Acordo de licença de contribuinte](CLA.md) · [Texto chinês prevalecente](CLA.zh-CN.md)

## Licença

Salvo indicação em contrário, o Lineae é licenciado sob [AGPL-3.0-only](LICENSE). Componentes de terceiros mantêm suas licenças. O editor CircuiTikZ é adaptado do [CircuiTikZ-Designer](https://github.com/Circuit2TikZ/CircuiTikZ-Designer); a prévia do TikZ no navegador usa [mp-tikz-wasm](https://github.com/jmckalex/mp-tikz-wasm).

## Colaboradores

<a href="https://github.com/AminiamEva/Lineae/graphs/contributors"><img src="https://contrib.rocks/image?repo=AminiamEva/lineae" alt="Colaboradores"></a>

Lista gerada com [contrib.rocks](https://contrib.rocks).
