<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="apps/web/assets/brand/lineae-new-dark.png"><img src="apps/web/assets/brand/lineae-new-light.png" alt="Lineæ" width="207" height="96"></picture></p>

<h3 align="center">LaTeX без постоянного переключения на PDF</h3>
<p align="center">Визуальный редактор LaTeX с открытым исходным кодом</p>

<p align="center"><a href="https://lineae.aminiam.com/">Попробовать онлайн</a> · <a href="https://github.com/AminiamEva/Lineae/releases">Скачать</a> · <a href="https://github.com/AminiamEva/Lineae/issues">Сообщить о проблеме</a></p>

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

<p align="center"><img src="docs/media/overview.png" alt="Редактирование математического документа в Lineae" width="100%"></p>

## О проекте

При работе над статьёй в LaTeX приходится то и дело компилировать документ, чтобы проверить вёрстку. В Lineae можно редактировать текст прямо на странице, как в обычном текстовом редакторе, и при этом продолжать работать с файлами `.tex`. Мы стремимся к тому, чтобы документ уже в процессе работы выглядел как можно ближе к результату компиляции TeX.

## Основные возможности

### Редактирование текста

Абзацы, заголовки, списки и таблицы можно редактировать прямо в документе. Доступны привычные средства форматирования, горячие клавиши, отмена и повтор действий. Документ можно просматривать как по страницам, так и непрерывно.

<p align="center"><img src="docs/media/document-editing.webp" alt="Редактирование текста" width="100%"></p>

### Редактор формул

Формулы можно редактировать прямо в тексте, в том числе вынесенные на отдельную строку. Поддерживается ввод команд LaTeX и перемещение курсора с клавиатуры внутри дробей, интегралов и матриц.

<p align="center"><img src="docs/media/math-editing.webp" alt="Редактор формул" width="100%"></p>

### Документ и исходный код

Есть три режима: визуальный редактор, исходный код и обе панели рядом. Можно открывать существующие файлы `.tex` и редактировать поддерживаемые конструкции в визуальном режиме. Код, который редактор пока не понимает, по возможности сохраняется для ручного редактирования.

<p align="center"><img src="docs/media/source-switching.webp" alt="Документ и исходный код" width="100%"></p>

### Точность вёрстки

Шрифты, интервалы, расположение формул, разбиение на строки и страницы должны соответствовать результату компиляции TeX. Мы дорабатываем систему отображения, чтобы приблизиться к этому результату без ущерба для скорости редактирования.

<p align="center"><img src="docs/media/typesetting-fidelity.webp" alt="Точность вёрстки" width="100%"></p>

### TikZ и электрические схемы

В редакторе TikZ можно писать код и сразу видеть рисунок. Для электрических схем предусмотрен графический редактор CircuiTikZ. Готовые рисунки можно вставлять в документ в виде редактируемого кода LaTeX, а не растровых изображений.

<p align="center"><img src="docs/media/circuit-editing.webp" alt="Редактирование схем" width="100%"></p>

<p align="center"><img src="docs/media/tikz-editing.webp" alt="Редактирование кода TikZ" width="100%"></p>

### Проекты из нескольких файлов

Можно работать с несколькими исходными файлами и ресурсами проекта, вставлять изображения, метки и перекрёстные ссылки в поддерживаемых конструкциях LaTeX. В репозитории также есть отдельный модуль для работы с BibTeX и BibLaTeX.

<p align="center"><img src="docs/media/project-editing.webp" alt="Проекты из нескольких файлов" width="100%"></p>

## Начало работы

**Веб-версия:** [lineae.aminiam.com](https://lineae.aminiam.com/)

**Версия для компьютера:** Сборки для Windows x64 и macOS Apple Silicon доступны в [GitHub Releases](https://github.com/AminiamEva/Lineae/releases). Функции и требования к установке указаны в примечаниях к выпуску. Ранние пакеты могут быть без подписи или с подписью ad hoc. Возможности отображения и компиляции веб- и настольной версий могут различаться.

[Руководство по установке macOS](docs/macos-distribution.md#install-and-verify-on-a-mac)

## Архитектура

Для редактирования документа используется ProseMirror, для ввода формул — MathLive. Парсер и сериализатор LaTeX отвечают за преобразование между внутренней моделью документа и файлами .tex. Система отображения разрабатывается с расчётом на использование данных вёрстки от TeX без замедления редактора.

[Архитектура редактора](docs/EDITOR_ARCHITECTURE.md) · [Выбор движка](docs/dual-engine/ENGINE_RESOLUTION.md) · [Точность и ограничения](docs/dual-engine/ACCURACY_MATRIX.md) · [API библиографии](docs/bib-engine/API.md)

## Состояние проекта

Проект находится на ранней стадии разработки. Для сложных пакетов и собственных макросов может потребоваться ручная правка исходного кода. После редактирования в визуальном режиме код может быть записан иначе, чем прежде. Сейчас мы уделяем основное внимание точности вёрстки, стабильности редактора и сохранению исходного кода. Открытие, редактирование и сохранение произвольного документа без потерь пока не гарантируется.

[План разработки](docs/IMPLEMENTATION_ROADMAP.md) · [Выпуски](https://github.com/AminiamEva/Lineae/releases)

## Локальная сборка

Установите Node.js, npm и Python 3, затем выполните следующие команды:

```sh
git clone https://github.com/AminiamEva/Lineae.git
cd Lineae
npm ci
npm run build
```

Установите файлы MathLive:

```sh
archive="$(npm pack mathlive@0.108.0 --silent)"
mkdir -p apps/web/vendor/mathlive
tar -xzf "$archive" -C apps/web/vendor/mathlive --strip-components=1 package/mathlive.min.js package/fonts
rm "$archive"
```

Установите зависимости TikZ:

```sh
npm run vendor:tikz
```

```sh
python3 -m http.server 8000 --directory apps/web
```

После запуска сервера откройте [localhost:8000](http://localhost:8000) в браузере.

Сборка и упаковка версии для компьютера описаны в [руководстве по сборке](docs/desktop-preview.md). Перед отправкой изменений следуйте принятым в проекте процедурам тестирования и CI.

## Как помочь проекту

Будем рады сообщениям об ошибках, минимальным примерам для их воспроизведения, исправлениям кода и документации. Внешним участникам необходимо принять CLA. При существенных изменениях соглашения потребуется подтвердить согласие заново. Порядок описан в руководстве для участников.

[Руководство для участников](CONTRIBUTING.md) · [Лицензионное соглашение участника](CLA.md) · [Определяющий текст на китайском](CLA.zh-CN.md)

## Лицензия

Если не указано иное, Lineae распространяется по [AGPL-3.0-only](LICENSE). Сторонние компоненты сохраняют собственные лицензии. Редактор CircuiTikZ адаптирован из [CircuiTikZ-Designer](https://github.com/Circuit2TikZ/CircuiTikZ-Designer); предварительный просмотр TikZ в браузере использует [mp-tikz-wasm](https://github.com/jmckalex/mp-tikz-wasm).

## Участники

<a href="https://github.com/AminiamEva/Lineae/graphs/contributors"><img src="https://contrib.rocks/image?repo=AminiamEva/lineae" alt="Участники"></a>

Список создан с помощью [contrib.rocks](https://contrib.rocks).
