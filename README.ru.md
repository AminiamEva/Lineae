<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="apps/web/assets/brand/lineae-new-dark.png"><img src="apps/web/assets/brand/lineae-new-light.png" alt="Lineæ" width="207" height="96"></picture></p>

<h3 align="center">LaTeX без постоянного переключения на PDF</h3>
<p align="center">Визуальный редактор LaTeX с открытым исходным кодом</p>

<p align="center"><a href="https://lineae.aminiam.com/homepage/">Официальный сайт</a> · <a href="https://lineae.aminiam.com/docs/">Документация</a> · <a href="https://lineae.aminiam.com/">Попробовать онлайн</a> · <a href="https://github.com/AminiamEva/Lineae/releases">Скачать</a> · <a href="https://github.com/AminiamEva/Lineae/issues">Сообщить о проблеме</a></p>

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

Lineae — визуальный редактор LaTeX для научных и технических текстов. Документы с формулами можно редактировать привычными средствами текстового процессора, сохраняя их в обычных файлах `.tex`.

Lineae переносит типографику TeX непосредственно в редактор, объединяя правку на странице, работу с исходным кодом LaTeX и оперативное обновление вёрстки.

## Основные возможности

### Редактирование текста

Абзацы, заголовки, списки и таблицы можно редактировать прямо в документе. Доступны привычные средства форматирования, горячие клавиши, отмена и повтор действий. Документ можно просматривать как по страницам, так и непрерывно.

<p align="center"><img src="docs/media/document-editing.webp" alt="Редактирование текста" width="100%"></p>

### Редактор формул

Формулы можно редактировать прямо в тексте, в том числе вынесенные на отдельную строку. Поддерживается ввод команд LaTeX и перемещение курсора с клавиатуры внутри дробей, интегралов и матриц.

<p align="center"><img src="docs/media/math-editing.webp" alt="Редактор формул" width="100%"></p>

### Нативный LaTeX и сохранение исходного кода

Редактируйте нативные файлы `.tex` в режимах документа, исходного кода и разделённого экрана. Поддерживаемые визуальные правки вносят локальные изменения, сохраняя неизменённый текст, комментарии, пробелы и исходную запись команд.

<p align="center"><img src="docs/media/source-switching.webp" alt="Документ и исходный код" width="100%"></p>

### Интерактивное редактирование и вёрстка TeX

Вёрстка сразу реагирует на редактирование и использует результат TeX как эталон. Гибридная архитектура асинхронно получает данные вёрстки.

<p align="center"><img src="docs/media/typesetting-fidelity.webp" alt="Точность вёрстки" width="100%"></p>

### TikZ и электрические схемы

В редакторе TikZ можно писать код и сразу видеть рисунок. Для электрических схем предусмотрен графический редактор CircuiTikZ. Готовые рисунки можно вставлять в документ в виде редактируемого кода LaTeX, а не растровых изображений.

<p align="center"><img src="docs/media/circuit-editing.webp" alt="Редактирование схем" width="100%"></p>

<p align="center"><img src="docs/media/tikz-editing.webp" alt="Редактирование кода TikZ" width="100%"></p>

### Проекты из нескольких файлов

Можно работать с несколькими исходными файлами и ресурсами проекта, вставлять изображения, метки и перекрёстные ссылки в поддерживаемых конструкциях LaTeX. В репозитории также есть отдельный модуль для работы с BibTeX и BibLaTeX.

<p align="center"><img src="docs/media/project-editing.webp" alt="Проекты из нескольких файлов" width="100%"></p>

### Шаблоны и рабочая область

Встроенная библиотека содержит многоязычные шаблоны и локальные миниатюры. Начальный экран настольной версии позволяет создавать документы и открывать недавние документы и существующие проекты.

[Поддерживаемые команды LaTeX (на английском)](docs/supported-commands.md)

## Сравнение с другими редакторами

| Возможность | Lineæ | Overleaf | TeXmacs | LyX | Texpile |
| --- | --- | --- | --- | --- | --- |
| Нативная поддержка `.tex` | ✅ | ✅ | ❌ Только импорт и экспорт | ❌ Только импорт и экспорт | ✅ |
| Вёрстка в реальном времени | ✅ | 🟡 Автоматическая перекомпиляция, а не вёрстка при каждом нажатии клавиши | ✅ Собственная вёрстка в реальном времени, не результат LaTeX | 🟡 WYSIWYM с мгновенным предпросмотром отдельных элементов | ✅ |
| Правка непосредственно на свёрстанной странице | ✅ | ❌ | ✅ | ❌ | ❌ |
| Визуальное редактирование | ✅ | 🟡 Отдельный визуальный редактор | ✅ | ✅ | 🟡 Редактирование основного текста; отдельные редакторы для формул и других структур |
| Удобство работы без знания LaTeX | ✅ | 🟡 Базовое редактирование доступно; расширенные функции требуют знания LaTeX | ✅ | 🟡 Требуется освоение интерфейса | ✅ |
| Несколько движков TeX | 🟡 XeLaTeX и LuaLaTeX в основном поддерживаются; pdfLaTeX в разработке | ✅ | ❌ Независимый движок вёрстки | ✅ | ✅ Предпросмотр в реальном времени только с LuaLaTeX |
| Поддержка пакетов LaTeX | 🟡 Компиляция пакетов; ограниченное визуальное редактирование | ✅ | ❌ Собственная модель документа и движок вёрстки | 🟡 Пакеты поддерживаются; встроенное визуальное редактирование ограничено | 🟡 Компиляция пакетов; ограниченное визуальное редактирование |
| Зрелость проекта | 🟡 Молодой, активно развивающийся проект | ✅ Зрелый и широко используемый онлайн-редактор LaTeX | ✅ | ✅ | 🟡 |
| Веб-версия | ✅ | ✅ | ❌ | ❌ | 🟡 Редактирование в браузере в совместных сеансах |
| Совместная работа в реальном времени | ▶️ В планах | ✅ | 🟡 Экспериментально | ❌ | ✅ |
| Локальная работа без интернета | ✅ | 🟡 Требуется собственный сервер | ✅ | ✅ | ✅ |

✅ Поддерживается или устоялось · 🟡 Частично, с ограничениями или в разработке · ❌ Не поддерживается · ▶️ В планах

## Начало работы

**Веб-версия:** [lineae.aminiam.com](https://lineae.aminiam.com/)

**Настольная версия.** Скачайте Lineae для Windows x64 или macOS на Apple Silicon на странице [GitHub Releases](https://github.com/AminiamEva/Lineae/releases). См. [руководство по установке на macOS](docs/macos-distribution.md#install-and-verify-on-a-mac).

## Архитектура

Lineae разделяет четыре уровня: структурированное редактирование, синхронизацию исходного кода, вёрстку и приложение. Транзакции отделены от разбора LaTeX, локальных изменений и асинхронной вёрстки. Веб-версия и настольная версия используют общий редактор.

[Выбор движка](docs/dual-engine/ENGINE_RESOLUTION.md) · [Точность и ограничения](docs/dual-engine/ACCURACY_MATRIX.md) · [API библиографии](docs/bib-engine/API.md)

## Состояние проекта

Текущие приоритеты: обратимое редактирование без потерь, асинхронное согласование вёрстки, совместимость с движками и пакетами TeX, стабильность настольной версии и совместная работа в реальном времени.

[Выпуски](https://github.com/AminiamEva/Lineae/releases)

## Локальная сборка

Установите Node.js и npm, затем выполните следующие команды:

```sh
git clone https://github.com/AminiamEva/Lineae.git
cd Lineae
npm ci
npm run vendor:mathlive
npm run vendor:tikz
npm run build
npm start
```

После запуска сервера откройте [localhost:8000](http://localhost:8000) в браузере.

Сборка и упаковка версии для компьютера описаны в [руководстве по сборке](docs/desktop-preview.md). Перед отправкой изменений следуйте принятым в проекте процедурам тестирования и CI.

## Как помочь проекту

Будем рады сообщениям об ошибках, минимальным примерам для их воспроизведения, исправлениям кода и документации. Внешним участникам необходимо принять CLA. При существенных изменениях соглашения потребуется подтвердить согласие заново. Порядок описан в руководстве для участников.

[Руководство для участников](CONTRIBUTING.md) · [Лицензионное соглашение участника](CLA.md) · [Определяющий текст на китайском](CLA.zh-CN.md)

## Лицензия

Если не указано иное, Lineae распространяется по [AGPL-3.0-only](LICENSE). Сторонние компоненты сохраняют собственные лицензии; см. [уведомления о сторонних компонентах](apps/web/assets/notices/) и [тексты лицензий](apps/web/assets/licenses/).

## Участники

<a href="https://github.com/AminiamEva/Lineae/graphs/contributors"><img src="https://contrib.rocks/image?repo=AminiamEva/lineae" alt="Участники"></a>

