<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="apps/web/assets/brand/lineae-new-dark.png"><img src="apps/web/assets/brand/lineae-new-light.png" alt="Lineæ" width="207" height="96"></picture></p>

<h3 align="center">Пишите свободно. Создавайте красивую вёрстку.</h3>
<p align="center">Редактор LaTeX с открытым исходным кодом и интерфейсом WYSIWYG.</p>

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

## О Lineae

Lineae — визуальный редактор LaTeX для научных и технических текстов. Он переносит возможности текстового процессора в работу с математическими документами, сохраняя обычные файлы .tex в основе рабочего процесса. Цель — интегрировать вёрстку TeX в интерфейс редактирования и добиться совпадения с результатом компиляции. Проект развивается; точное совпадение пока не гарантируется.

## Возможности

### Пишите прямо на странице

Редактируйте абзацы, заголовки, списки и таблицы с помощью средств форматирования, сочетаний клавиш, отмены и повтора действий. Доступны постраничный и непрерывный режимы.

<p align="center"><img src="docs/media/document-editing.webp" alt="Пишите прямо на странице" width="100%"></p>

### Редактирование формул на месте

Редактируйте строчные и выключные формулы в документе. Вводите команды LaTeX и перемещайтесь по дробям, интегралам и матрицам с клавиатуры.

<p align="center"><img src="docs/media/math-editing.webp" alt="Редактирование формул на месте" width="100%"></p>

### Визуальное редактирование, исходный LaTeX

Переключайтесь между документом, исходным кодом и разделённым представлением. Открывайте файлы .tex, визуально редактируйте поддерживаемые структуры и возвращайтесь к коду. Неподдерживаемые конструкции по возможности сохраняются в исходном виде.

<p align="center"><img src="docs/media/source-switching.webp" alt="Визуальное редактирование, исходный LaTeX" width="100%"></p>

### К точной вёрстке

Lineae ориентируется на скомпилированный документ TeX: шрифты, интервалы, формулы, переносы строк и геометрию страниц. Архитектура отображения развивается в направлении сочетания отзывчивого редактирования с данными о вёрстке от TeX.

<p align="center"><img src="docs/media/typesetting-fidelity.webp" alt="К точной вёрстке" width="100%"></p>

### Диаграммы в LaTeX

Создавайте рисунки TikZ в редакторе кода с предварительным просмотром или рисуйте схемы в визуальном конструкторе CircuiTikZ. Результат можно вставить как LaTeX, а не как растровое изображение.

<p align="center"><img src="docs/media/circuit-editing.webp" alt="Редактирование схем" width="100%"></p>

<p align="center"><img src="docs/media/tikz-editing.webp" alt="Редактирование кода TikZ" width="100%"></p>

### Работа с проектами LaTeX

Организуйте документы и ресурсы, работайте с несколькими исходными файлами, вставляйте рисунки, метки и ссылки в пределах поддерживаемого подмножества. Репозиторий включает отдельный модуль BibTeX/BibLaTeX.

<p align="center"><img src="docs/media/project-editing.webp" alt="Работа с проектами LaTeX" width="100%"></p>

## Начало работы

**Веб-версия.** [lineae.aminiam.com](https://lineae.aminiam.com/)

**Настольная версия.** Сборки для Windows x64 и macOS Apple Silicon доступны в [GitHub Releases](https://github.com/AminiamEva/Lineae/releases). Функции и требования к установке указаны в примечаниях к выпуску. Ранние пакеты могут быть без подписи или с подписью ad hoc. Возможности отображения и компиляции веб- и настольной версий могут различаться.

[Руководство по установке macOS](docs/macos-distribution.md#install-and-verify-on-a-mac)

## Архитектура

ProseMirror используется для структурированного редактирования, MathLive — для ввода формул. Слой LaTeX, учитывающий исходный код, связывает модель редактирования с исходными файлами. Архитектура объединяет отзывчивый интерфейс с данными о вёрстке от движка TeX, эталона для окончательной вёрстки.

[Архитектура редактора](docs/EDITOR_ARCHITECTURE.md) · [Выбор движка](docs/dual-engine/ENGINE_RESOLUTION.md) · [Точность и ограничения](docs/dual-engine/ACCURACY_MATRIX.md) · [API библиографии](docs/bib-engine/API.md)

## Состояние разработки

Lineae находится на ранней стадии. Импорт и визуальное редактирование охватывают растущее подмножество LaTeX; сложные пакеты и пользовательские макросы могут потребовать редактирования кода. Представление отредактированных структур в коде может измениться. Точное совпадение вёрстки и обратимое преобразование без потерь остаются целями разработки. Приоритеты — точность отображения, надёжность редактирования и сохранение кода.

[План разработки](docs/IMPLEMENTATION_ROADMAP.md) · [Выпуски](https://github.com/AminiamEva/Lineae/releases)

## Сборка из исходного кода

Для веб-приложения установите Node.js, npm и Python 3:

```sh
git clone https://github.com/AminiamEva/Lineae.git
cd Lineae
npm ci
npm run build
```

Подготовьте ресурсы MathLive:

```sh
archive="$(npm pack mathlive@0.108.0 --silent)"
mkdir -p apps/web/vendor/mathlive
tar -xzf "$archive" -C apps/web/vendor/mathlive --strip-components=1 package/mathlive.min.js package/fonts
rm "$archive"
```

Подготовьте среду выполнения TikZ:

```sh
npm run vendor:tikz
```

```sh
python3 -m http.server 8000 --directory apps/web
```

Откройте: [localhost:8000](http://localhost:8000)

[Руководство по сборке настольной версии](docs/desktop-preview.md). Следуйте существующим процедурам тестирования и CI репозитория.

## Участие в проекте

Приветствуются сообщения об ошибках, воспроизводимые примеры LaTeX, улучшения документации и кода. CLA применяется к внешним вкладам; существенные изменения требуют повторного явного согласия.

[Руководство для участников](CONTRIBUTING.md) · [Лицензионное соглашение участника](CLA.md) · [Определяющий текст на китайском](CLA.zh-CN.md)

## Лицензия

Если не указано иное, Lineae распространяется по [AGPL-3.0-only](LICENSE). Сторонние компоненты сохраняют собственные лицензии. Редактор CircuiTikZ адаптирован из [CircuiTikZ-Designer](https://github.com/Circuit2TikZ/CircuiTikZ-Designer); предварительный просмотр TikZ в браузере использует [mp-tikz-wasm](https://github.com/jmckalex/mp-tikz-wasm).

## Участники

<a href="https://github.com/AminiamEva/Lineae/graphs/contributors"><img src="https://contrib.rocks/image?repo=AminiamEva/lineae" alt="Участники"></a>

Made with [contrib.rocks](https://contrib.rocks).
