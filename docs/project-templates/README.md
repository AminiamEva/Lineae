# Project templates

File → Templates and Start → New from template open the same library. The back button returns to the invoking surface. Add files inside an existing project still offers only insertable standalone documents. The library combines the projects listed in `apps/web/templates/projects/catalog.json` with two legacy XeLaTeX files defined in `apps/web/src/ui/tex-templates.mjs`. Only projects belong to the CC0 source directory. The two legacy files have no independently verified template licence.

See the [sample index](index.md), [acceptance record](acceptance.md), [engine observations](engine-observations.md) and [file review](review.json). The review records the original snapshot, project versions, input and preview SHA-256 hashes, preview pages and observed edits. Recheck modified files before releasing a new version.

## Browsing

Each template has one stable ID, a primary `category`, one `subcategory`, one or more `scenes`, a `paper` format and a `layout`. Use the bilingual dictionaries in `project-templates.mjs` for these values. Keep stable filenames and IDs when changing labels or classifications. A template that includes student answers can provide a localized `warning` for the detail page.

Search matches every term against the combined names, categories, uses, tags, language, format and engine. Typing from a category searches across the library and retains explicit filters. Picking a new category clears the previous search and filters. Featured links reuse existing entries. Recently viewed and successfully used templates are tracked separately for this session. Cancelling creation must not count as use.

## Catalogue and creation

Schema version 1 uses unique directory slugs. Supply Chinese and English names, descriptions and editing notes, searchable tags, a language, category, engine, entry file, semantic version, licence, package dependencies, the complete relative file list and a PNG preview path. Categories live in TEMPLATE_CATEGORIES. Empty categories are hidden. Presentations are reserved until slide editing is available.

Project creation reads UTF-8 files and copies independent sources into a new directory. Put the Lineae credit and CC0-1.0 declaration in the entry file. Do not embed external code, articles, fonts, imagery, logos or prebuilt PDFs. Keep source text and drawings original. Separate custom layout commands from ordinary paragraphs. Verify figures, units, totals and answers. Mark illustrative data and avoid implying official endorsement.

Compile a clean copy with the declared engine and bibliography tools. Render the representative page from the resulting PDF to `apps/web/assets/templates/projects/<id>.png`. Record its page number in the review. Keep auxiliary files outside the source directory.

## Third-party review

The [upstream survey](candidates.md) covers 24 earlier leads. [Gallery metadata](discovery.json) covers 300 additional unique gallery pages. Each gallery entry records the displayed author, title, link, platform tag, licence label and next review step. The records are leads only. Neither document is copied into a user project.

1. Find the original author and repository, pin a release or commit, archive the exact licence evidence and record the review date and reviewer.
2. Check every source, style, example, dataset, font, image and preview separately. Record the basis for commercial use, changes, redistribution and user reuse. Resolve marks and personal rights independently. Withhold unresolved entries.
3. Obtain approval for a separate third-party distribution policy before importing anything. Keep pending material outside the staged templates tree. Never assign the project's CC0 declaration to other authors' work.
4. Verify required notices, links, attribution, changes and source obligations in both the installer and created project. Reopen review on any upstream, content, licence or dependency change.

## Verification

```sh
npm run build
LINEAE_TEMPLATE_COMPILE=1 node --test tests/project-templates.test.mjs tests/project-disk.test.mjs tests/template-browse.test.mjs tests/recent-documents.test.mjs
node tests/project-templates-browser.cjs
node tests/workspace-navigation-browser.cjs
```

Use reviewed sources only. The compiler tests select LuaLaTeX or XeLaTeX per entry, run BibTeX on demand and fail on missing tools, missing glyphs, unresolved citations or invalid output. They disable shell escape. This does not sandbox arbitrary TeX. Without the environment flag the real compiler subtests are skipped.

The source tests check file coverage, dependencies, preview headers, language metadata and edits to plain paragraphs. The disk tests create, edit, save and reopen projects. Browser creation tests compare new project bytes to source files. Verify input, undo, complex elements, paper size, saving and export separately before assigning an editing compatibility rating. A successful native compile only verifies typesetting.
