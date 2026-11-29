<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="apps/web/assets/brand/lineae-new-dark.png"><img src="apps/web/assets/brand/lineae-new-light.png" alt="Lineæ" width="207" height="96"></picture></p>

<h3 align="center">Escreva naturalmente. Componha com elegância.</h3>
<p align="center">Um editor LaTeX WYSIWYG de código aberto.</p>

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

## Sobre o Lineae

Lineae é um editor visual de LaTeX para textos acadêmicos e técnicos. Ele leva a experiência de um processador de texto aos documentos matemáticos, mantendo arquivos .tex comuns no centro do fluxo de trabalho. Busca incorporar a composição do TeX à edição para que o documento editado coincida com o resultado compilado. O projeto está em desenvolvimento e ainda não garante correspondência exata.

## Recursos

### Escreva diretamente na página

Edite parágrafos, títulos, listas e tabelas com controles de formatação, atalhos e opções de desfazer e refazer. Trabalhe em visualização paginada ou contínua.

<p align="center"><img src="docs/media/document-editing.webp" alt="Escreva diretamente na página" width="100%"></p>

### Edite fórmulas no próprio documento

Edite fórmulas em linha e destacadas sem sair do documento. Insira comandos LaTeX e navegue por frações, integrais e matrizes com o teclado.

<p align="center"><img src="docs/media/math-editing.webp" alt="Edite fórmulas no próprio documento" width="100%"></p>

### Edição visual, LaTeX nativo

Alterne entre documento, código-fonte e tela dividida. Abra arquivos .tex comuns, edite visualmente as estruturas compatíveis e retorne ao código quando necessário. Construções não suportadas são preservadas como código sempre que possível.

<p align="center"><img src="docs/media/source-switching.webp" alt="Edição visual, LaTeX nativo" width="100%"></p>

### Em busca de uma composição fiel

O Lineae usa o documento compilado pelo TeX como referência para fontes, espaçamentos, fórmulas, quebras de linha e geometria de página. A arquitetura de renderização evolui para combinar edição ágil com informações de layout do TeX.

<p align="center"><img src="docs/media/typesetting-fidelity.webp" alt="Em busca de uma composição fiel" width="100%"></p>

### Diagramas em LaTeX

Crie figuras TikZ com um editor de código e uma prévia renderizada ou desenhe circuitos no designer visual CircuiTikZ. Insira o resultado como LaTeX, em vez de uma imagem rasterizada.

<p align="center"><img src="docs/media/circuit-editing.webp" alt="Edição de circuitos" width="100%"></p>

<p align="center"><img src="docs/media/tikz-editing.webp" alt="Edição do código TikZ" width="100%"></p>

### Gerencie projetos LaTeX

Organize documentos e recursos, trabalhe com vários arquivos-fonte e insira figuras, rótulos e referências dentro do subconjunto compatível. O repositório inclui um módulo independente de BibTeX/BibLaTeX.

<p align="center"><img src="docs/media/project-editing.webp" alt="Gerencie projetos LaTeX" width="100%"></p>

## Primeiros passos

**Web.** [lineae.aminiam.com](https://lineae.aminiam.com/)

**Desktop.** Baixe as versões para Windows x64 e macOS Apple Silicon no [GitHub Releases](https://github.com/AminiamEva/Lineae/releases). Consulte as notas de lançamento para conhecer recursos e requisitos. Os primeiros pacotes podem não ter assinatura ou ter assinatura ad hoc. Renderização e compilação podem diferir entre web e desktop.

[Guia de instalação no macOS](docs/macos-distribution.md#install-and-verify-on-a-mac)

## Arquitetura

ProseMirror é usado para edição estruturada e MathLive para entrada matemática. Uma camada LaTeX que leva em conta o código-fonte conecta o modelo de edição aos arquivos nativos. A arquitetura busca combinar uma interface responsiva com informações de layout de um motor TeX, referência para a composição final.

[Arquitetura do editor](docs/EDITOR_ARCHITECTURE.md) · [Seleção do motor](docs/dual-engine/ENGINE_RESOLUTION.md) · [Precisão e limitações](docs/dual-engine/ACCURACY_MATRIX.md) · [API de bibliografia](docs/bib-engine/API.md)

## Estado do desenvolvimento

O Lineae está em estágio inicial. A importação e edição visual cobrem um subconjunto crescente de LaTeX; pacotes complexos e macros personalizadas podem exigir edição do código. Estruturas editadas podem ser serializadas de forma diferente. A correspondência exata do layout e a conversão de ida e volta sem perdas continuam sendo objetivos. As prioridades são fidelidade da renderização, confiabilidade da edição e preservação do código-fonte.

[Roteiro de implementação](docs/IMPLEMENTATION_ROADMAP.md) · [Versões](https://github.com/AminiamEva/Lineae/releases)

## Compilar a partir do código-fonte

Para o aplicativo web, instale Node.js, npm e Python 3:

```sh
git clone https://github.com/AminiamEva/Lineae.git
cd Lineae
npm ci
npm run build
```

Prepare os recursos do MathLive:

```sh
archive="$(npm pack mathlive@0.108.0 --silent)"
mkdir -p apps/web/vendor/mathlive
tar -xzf "$archive" -C apps/web/vendor/mathlive --strip-components=1 package/mathlive.min.js package/fonts
rm "$archive"
```

Prepare o ambiente de execução do TikZ:

```sh
npm run vendor:tikz
```

```sh
python3 -m http.server 8000 --directory apps/web
```

Abra: [localhost:8000](http://localhost:8000)

[Guia de compilação para desktop](docs/desktop-preview.md). As contribuições devem seguir o fluxo de testes e CI do repositório.

## Contribuir

Relatos de bugs, exemplos LaTeX reproduzíveis e melhorias na documentação e no código são bem-vindos. O CLA se aplica às contribuições externas; alterações substanciais exigem nova aceitação expressa.

[Guia de contribuição](CONTRIBUTING.md) · [Acordo de licença de contribuinte](CLA.md) · [Texto chinês prevalecente](CLA.zh-CN.md)

## Licença

Salvo indicação em contrário, o Lineae é licenciado sob [AGPL-3.0-only](LICENSE). Componentes de terceiros mantêm suas licenças. O editor CircuiTikZ é adaptado do [CircuiTikZ-Designer](https://github.com/Circuit2TikZ/CircuiTikZ-Designer); a prévia do TikZ no navegador usa [mp-tikz-wasm](https://github.com/jmckalex/mp-tikz-wasm).

## Colaboradores

<a href="https://github.com/AminiamEva/Lineae/graphs/contributors"><img src="https://contrib.rocks/image?repo=AminiamEva/lineae" alt="Colaboradores"></a>

Made with [contrib.rocks](https://contrib.rocks).
