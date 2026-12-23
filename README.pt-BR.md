<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="apps/web/assets/brand/lineae-new-dark.png"><img src="apps/web/assets/brand/lineae-new-light.png" alt="Lineæ" width="207" height="96"></picture></p>

<h3 align="center">Escreva LaTeX diretamente no documento</h3>
<p align="center">Editor LaTeX WYSIWYG de código aberto</p>

<p align="center"><a href="https://lineae.aminiam.com/homepage/">Site oficial</a> · <a href="https://lineae.aminiam.com/docs/">Documentação</a> · <a href="https://lineae.aminiam.com/">Experimentar online</a> · <a href="https://github.com/AminiamEva/Lineae/releases">Baixar</a> · <a href="https://github.com/AminiamEva/Lineae/issues">Relatar um problema</a></p>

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

Lineae é um editor visual de LaTeX voltado à escrita acadêmica e técnica. Ele oferece a familiaridade de um processador de textos para documentos matemáticos, mantendo arquivos `.tex` convencionais como formato principal.

Lineae integra a composição do TeX à própria área de edição, combinando edição direta na página, código-fonte LaTeX nativo e atualização imediata da composição.

## Principais recursos

### Edição de documentos

É possível editar o texto, os títulos, as listas e as tabelas diretamente na página. O editor oferece ferramentas de formatação, atalhos de teclado e opções para desfazer e refazer alterações. A visualização pode ser paginada ou contínua.

<p align="center"><img src="docs/media/document-editing.webp" alt="Edição de documentos" width="100%"></p>

### Editor de fórmulas

Edite tanto as fórmulas no corpo do texto quanto as que aparecem em destaque. Além de digitar comandos LaTeX, você pode usar o teclado para mover o cursor dentro de frações, integrais e matrizes.

<p align="center"><img src="docs/media/math-editing.webp" alt="Editor de fórmulas" width="100%"></p>

### LaTeX nativo e preservação do código-fonte

Edite arquivos `.tex` nativos nas visualizações de documento, código-fonte e tela dividida. Edições visuais compatíveis aplicam alterações locais, preservando textos, comentários, espaços e a grafia original dos comandos não modificados.

<p align="center"><img src="docs/media/source-switching.webp" alt="Documento e código-fonte" width="100%"></p>

### Edição responsiva e composição TeX

A composição responde imediatamente à edição e usa a saída do TeX como referência. A arquitetura híbrida obtém informações de composição de forma assíncrona.

<p align="center"><img src="docs/media/typesetting-fidelity.webp" alt="Fidelidade ao PDF" width="100%"></p>

### TikZ e circuitos elétricos

Escreva código TikZ e acompanhe a prévia do desenho ou use a interface gráfica do CircuiTikZ para montar circuitos. Os desenhos podem ser inseridos como código LaTeX editável, em vez de imagens rasterizadas.

<p align="center"><img src="docs/media/circuit-editing.webp" alt="Edição de circuitos" width="100%"></p>

<p align="center"><img src="docs/media/tikz-editing.webp" alt="Edição do código TikZ" width="100%"></p>

### Projetos com vários arquivos

O editor permite gerenciar arquivos-fonte e recursos do projeto, além de inserir figuras, rótulos e referências cruzadas nas estruturas suportadas. O repositório também inclui um módulo independente para trabalhar com BibTeX e BibLaTeX.

<p align="center"><img src="docs/media/project-editing.webp" alt="Projetos com vários arquivos" width="100%"></p>

### Modelos e espaço de trabalho

A biblioteca integrada oferece modelos multilíngues e miniaturas locais. A tela inicial da versão desktop permite criar documentos e abrir documentos recentes e projetos existentes.

[Comandos LaTeX compatíveis (em inglês)](docs/supported-commands.md)

## Comparação com outros editores

| Recurso | Lineæ | Overleaf | TeXmacs | LyX | Texpile |
| --- | --- | --- | --- | --- | --- |
| Suporte nativo a `.tex` | ✅ | ✅ | ❌ Apenas importação e exportação | ❌ Apenas importação e exportação | ✅ |
| Composição em tempo real | ✅ | 🟡 Recompilação automática, não a cada tecla digitada | ✅ Composição própria em tempo real, distinta da saída LaTeX | 🟡 WYSIWYM com prévia instantânea de alguns elementos | ✅ |
| Edição direta na página composta | ✅ | ❌ | ✅ | ❌ | ❌ |
| Edição visual do conteúdo | ✅ | 🟡 Editor visual separado | ✅ | ✅ | 🟡 Edição de texto corrido; editores específicos para equações e outras estruturas |
| Facilidade de uso sem conhecimentos de LaTeX | ✅ | 🟡 Edição básica simples; recursos avançados exigem conhecimentos de LaTeX | ✅ | 🟡 Requer familiaridade com a interface | ✅ |
| Vários motores TeX | 🟡 Amplo suporte a XeLaTeX e LuaLaTeX; pdfLaTeX em desenvolvimento | ✅ | ❌ Motor de composição independente | ✅ | ✅ Prévia em tempo real apenas com LuaLaTeX |
| Suporte a pacotes LaTeX | 🟡 Compilação de pacotes; edição visual limitada | ✅ | ❌ Modelo de documento e motor de composição próprios | 🟡 Suporte a pacotes; edição visual nativa limitada | 🟡 Compilação de pacotes; edição visual limitada |
| Maturidade do projeto | 🟡 Projeto em fase inicial e desenvolvimento ativo | ✅ Editor LaTeX online consolidado e amplamente utilizado | ✅ | ✅ | 🟡 |
| Versão web | ✅ | ✅ | ❌ | ❌ | 🟡 Edição no navegador em sessões colaborativas |
| Colaboração em tempo real | ▶️ Planejada | ✅ | 🟡 Experimental | ❌ | ✅ |
| Uso local sem conexão | ✅ | 🟡 Requer hospedagem própria | ✅ | ✅ | ✅ |

✅ Disponível ou consolidado · 🟡 Parcial, limitado ou em desenvolvimento · ❌ Indisponível · ▶️ Planejado

## Primeiros passos

**Versão web:** [lineae.aminiam.com](https://lineae.aminiam.com/)

**Desktop.** Baixe o Lineae para Windows x64 ou macOS com Apple Silicon em [GitHub Releases](https://github.com/AminiamEva/Lineae/releases). Consulte o [guia de instalação no macOS](docs/macos-distribution.md#install-and-verify-on-a-mac).

## Arquitetura

Lineae separa quatro camadas: edição estruturada, sincronização do código-fonte, composição e aplicação. Transações são separadas da análise LaTeX, das alterações locais e da composição assíncrona. As versões web e desktop compartilham o editor.

[Seleção do motor](docs/dual-engine/ENGINE_RESOLUTION.md) · [Precisão e limitações](docs/dual-engine/ACCURACY_MATRIX.md) · [API de bibliografia](docs/bib-engine/API.md)

## Andamento do projeto

Prioridades atuais: edição reversível sem perdas, ajuste assíncrono da composição, compatibilidade com motores e pacotes TeX, estabilidade da versão desktop e colaboração em tempo real.

[Versões](https://github.com/AminiamEva/Lineae/releases)

## Como compilar localmente

Instale Node.js e npm e execute os comandos abaixo:

```sh
git clone https://github.com/AminiamEva/Lineae.git
cd Lineae
npm ci
npm run vendor:mathlive
npm run vendor:tikz
npm run build
npm start
```

Com o servidor em execução, acesse [localhost:8000](http://localhost:8000).

Para compilar e empacotar a versão desktop, consulte o [guia de compilação](docs/desktop-preview.md). Antes de enviar alterações, siga os procedimentos de testes e CI do repositório.

## Como contribuir

São bem-vindos relatos de bugs, exemplos mínimos que reproduzam problemas e contribuições ao código ou à documentação. Contribuidores externos precisam aceitar o CLA. Mudanças substanciais no acordo exigem uma nova aceitação expressa. Consulte o guia de contribuição.

[Guia de contribuição](CONTRIBUTING.md) · [Acordo de licença de contribuinte](CLA.md) · [Texto chinês prevalecente](CLA.zh-CN.md)

## Licença

Salvo indicação em contrário, o Lineae é licenciado sob [AGPL-3.0-only](LICENSE). Componentes de terceiros mantêm suas licenças; consulte os [avisos de terceiros](apps/web/assets/notices/) e os [textos das licenças](apps/web/assets/licenses/).

## Colaboradores

<a href="https://github.com/AminiamEva/Lineae/graphs/contributors"><img src="https://contrib.rocks/image?repo=AminiamEva/lineae" alt="Colaboradores"></a>

