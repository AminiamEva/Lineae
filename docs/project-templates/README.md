# Project templates

Lineae ships a small catalogue of complete LaTeX projects that a new project can be
copied from. A template is not a visual shell and not a single `.tex` file: it is a
directory of sources that compiles on its own and contains real content — theorems,
matrices, code, tables, chapters, a bibliography.

## Where the files live

```
apps/web/templates/projects/
├── catalog.json          # metadata for every template
├── LICENSE               # CC0-1.0 dedication for the template sources
├── academic-paper-zh/    # main.tex, refs.bib
├── cs-lab-report/        # main.tex, refs.bib
├── thesis-multifile/     # main.tex, chapters/*.tex, refs.bib
└── math-homework/        # main.tex
apps/web/assets/templates/projects/*.png   # real first-page renders
```

`apps/web/src/project/project-templates.mjs` reads the catalogue and the files over
HTTP. `apps/web/src/project/opening.js` copies them into the directory the user chose
when creating a project. The start page lists them under its project templates; the
File → Templates dialog keeps the two single-file document templates.

## Catalogue schema

`catalog.json` has `schemaVersion: 1` and a `templates` array. Every entry carries:

| Field | Meaning |
| --- | --- |
| `id` | Stable slug, also the directory name. |
| `name` | `{zh, en}` display name. |
| `category` | `academic`, `report`, `thesis` or `homework`. |
| `description` | `{zh, en}` one-sentence summary; also the card tooltip. |
| `language` | `zh` or `en`, the main authoring language. |
| `engine` | `lualatex` (the engine Lineae's native preview runs) or `xelatex`. |
| `entry` | Main document path, must be one of `files`. |
| `version` | Semantic version of the template itself. |
| `license` | Licence of the template sources. |
| `dependencies` | TeX packages or classes the sources load, without `\usepackage`. |
| `files` | Every file in the template directory, relative, `/`-separated. |
| `preview` | Path of the compiled first-page PNG. |
| `compatibility` | `native`, `browser` and a `{zh, en}` note. |

`tests/project-templates.test.mjs` enforces the schema, that `files` matches the
directory exactly, that every `\input`/`\include`/`\bibliography` target exists inside
the template, that `dependencies` matches the packages the sources actually load, and
that every preview is a non-trivial PNG.

## Creating a project from a template

1. The user picks a template card or a template id.
2. Every file is fetched as text and passed to `Project.create`, parent directories
   first; directories come from the file paths, so no directory list is duplicated.
3. The entry file becomes the main document and the template's engine becomes the
   project engine preference.
4. Nothing keeps a reference to `apps/web/templates/projects`; later edits, saves and
   exports only touch the user's directory. Template sources are never modified.

Only text files are copied. Templates must not bundle fonts, images or third-party
code, which keeps them licence-clean and avoids path rewriting.

## Previews

The preview is the first page (or a representative page) of a real compile, rendered
to PNG, not a mock-up. Rebuild one after editing its source:

```bash
cd apps/web/templates/projects/<id>
lualatex -interaction=nonstopmode -halt-on-error main.tex
bibtex main            # only when the template has refs.bib
lualatex main.tex && lualatex main.tex
pdftoppm -png -r 110 -f 1 -l 1 main.pdf ../../assets/templates/projects/<id>
```

Commit the PNG, delete the auxiliary files. `thesis-multifile` uses page 3 (the first
chapter) because its page 1 is the title page.

## Compile verification

The catalogue is checked on every web CI run without a TeX installation. The real
compile check is opt-in because CI images do not ship TeX:

```bash
LINEAE_TEMPLATE_COMPILE=1 node --test tests/project-templates.test.mjs
```

It needs `lualatex` and `bibtex` on `PATH` (or `LINEAE_TEX_ENGINE` pointing at the
binary). It copies each template to a temporary directory, runs
`lualatex → bibtex → lualatex → lualatex`, and fails if no PDF is produced.

Verification record: 2026-12-07, MiKTeX 26.2, LuaLaTeX, all four templates compile and
produce 2–8 pages with resolved citations and contents. The desktop native preview
uses the pinned `rtex 0.0.8` + TeX Live pipeline instead; the sources target the same
LuaLaTeX engine and load only packages from a TeX Live scheme.

## Compatibility with the editor

The browser editor typesets with its own engine. A template that compiles is not
automatically editable in the rich view for every construct:

- Supported in the rich view: sections, abstracts, lists, theorems and proofs,
  equations, `align`, matrices, `cases`, booktabs tables, `lstlisting` code blocks,
  TikZ pictures, citations and bibliography declarations.
- Shown as a preserved source block: `algorithm2e` floats and other environments the
  editor does not model. The source stays editable and compiles unchanged.
- Produced only by the compiler: the table of contents, cross-reference numbers, the
  reference list, and page layout.

`beamer` was deliberately left out: the editor has no slide surface, so a presentation
template would compile but not be editable as slides.

## Adding a template

1. Write the project under `apps/web/templates/projects/<id>/`; declare its class and
   packages honestly, use only packages available in TeX Live, and do not copy
   third-party text, code, fonts or images.
2. Compile it with LuaLaTeX, add the first-page PNG to `apps/web/assets/templates/projects/`.
3. Add the catalogue entry with every field, including the real `dependencies` and a
   `compatibility.note` describing what the rich view does and does not show.
4. Run `node --test tests/project-templates.test.mjs` and
   `node tests/project-templates-browser.cjs`; the browser test creates a project from
   every template and compares the copied bytes with the sources.
5. Do not add near-duplicates that only change fonts, colours or the title style. A new
   template must bring a different document type or a genuinely different structure.
