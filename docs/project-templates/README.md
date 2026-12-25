# Project templates

File → Templates and Start → New from template open the same library. The back button returns to the invoking surface. Add files inside an existing project still offers only insertable standalone documents. The library combines the projects listed in `apps/web/templates/projects/catalog.json` with two legacy XeLaTeX files defined in `apps/web/src/ui/tex-templates.mjs`. Lineae original projects live under `apps/web/templates/projects/` and remain CC0. Reviewed third-party templates live under `apps/web/templates/third-party/` and carry their own source metadata and `NOTICE.txt`; the catalogue lists both groups. The two legacy files have no independently verified template licence.

See the [file review](review.json). The review records the original snapshot, project versions, input and preview SHA-256 hashes, preview pages and observed edits. Recheck modified files before releasing a new version.

## Browsing

Each card represents one template. Its document language defaults to the interface language or the active language filter. The language selector controls both the preview and the generated files. Add files offers the same choice for standalone documents. The catalog records the original language in `language` and additional languages in `translations`. Each translated edition lives under `apps/web/templates/editions/<language>/<id>/` and uses the same relative filenames as the original.

Each template has one stable ID, a primary `category`, one `subcategory`, one or more `scenes`, a `paper` format and a `layout`. Use the bilingual dictionaries in `project-templates.mjs` for these values. Keep stable filenames and IDs when changing labels or classifications. A template that includes student answers can provide a localized `warning` for the detail page.

Search matches every term against the combined names, categories, uses, tags, language, format and engine. Typing from a category searches across the library and retains explicit filters. Picking a new category clears the previous search and filters. Featured links reuse existing entries. Recently viewed and successfully used templates are tracked separately for this session. Cancelling creation must not count as use.

## Catalogue and creation

Schema version 1 uses unique directory slugs. Supply Chinese and English names, descriptions and editing notes, searchable tags, a language, category, engine, entry file, semantic version, licence, package dependencies, the complete relative file list and a PNG preview path. Categories live in TEMPLATE_CATEGORIES. Empty categories are hidden. Presentations are reserved until slide editing is available. Third-party entries also provide `directory`, `licenseUrl` and `source` metadata (`author`, `package`, `version`, `file`, `url`, `copyright`, `modified`); they have no translated editions because their upstream source is distributed unmodified.

Project creation reads UTF-8 files and copies independent sources into a new directory. For Lineae originals, put the Lineae credit and CC0-1.0 declaration in the entry file. Do not embed external code, articles, fonts, imagery, logos or prebuilt PDFs. Keep source text and drawings original. Separate custom layout commands from ordinary paragraphs. Verify figures, units, totals and answers. Mark illustrative data and avoid implying official endorsement. For third-party entries, copy only the reviewed unmodified source files and their `NOTICE.txt`; never add the Lineae CC0 claim.

Compile a clean copy with the declared engine and bibliography tools. Render every page from the resulting PDF to `apps/web/assets/templates/projects/<id>.png` (page 1) and `<id>-pN.webp` (later pages), or to `apps/web/assets/templates/third-party/<id>.png` for third-party templates. The library uses a 512-pixel-long-edge WebP for each card, the full PNG for the first detail page and 920-pixel WebPs for later pages; the detail and enlarged preview scroll horizontally through all pages. All previews ship inside the desktop frontend. Scroll position determines which cards request images. Identical WebP bytes share a content-addressed URL.

After adding or changing a template, run `npm run templates:thumbnails` from the repository root. The tool reads the registered file lists and languages, compiles changed sources with the declared engine through latexmk, and rasterizes every PDF page without cropping. TeX's date is fixed for reproducible previews of documents using `\today`. Use a consistent TeX distribution, fonts and image tools when regenerating assets.

Use `--originals` to generate or check only the original-language versions while translations are in progress.

Generation requires Node, TeX Live with latexmk and the template's packages and bibliography tools, Poppler's pdftoppm, and Python 3 with Pillow WebP support (`PYTHON` can select the interpreter). Auxiliary files are created in a temporary directory. Commit the changed PNGs, WebPs and thumbnail index together. `npm run templates:thumbnails -- --check` verifies source and all page/thumbnail asset hashes without needing TeX, Python or Poppler.

## Third-party review

The approved licence allowlist for commercial Lineae is CC0-1.0, CC-BY-4.0 and LPPL 1.3/1.3c, excluding NC/ND and unclear file-level licences. Publisher logos, trademarks and unverified bundled images are not copied. See the [candidate audit](third-party-candidates.md) for the per-package evidence. The first imported batch is the unmodified CTAN templates for Elsevier [elsarticle](https://ctan.org/pkg/elsarticle), Elsevier [els-cas-templates](https://ctan.org/pkg/els-cas-templates), [IEEEtran](https://ctan.org/pkg/ieeetran) and [revtex](https://ctan.org/pkg/revtex). They use the `officialClass` field for the publisher class name; the class files themselves remain in the user's TeX distribution.

1. Find the original author and repository, pin a release or commit, archive the exact licence evidence and record the review date and reviewer.
2. Check every source, style, example, dataset, font, image and preview separately. Record the basis for commercial use, changes, redistribution and user reuse. Resolve marks and personal rights independently. Withhold unresolved entries.
3. Keep pending material outside `apps/web/templates/third-party/`. Never assign the project's CC0 declaration to other authors' work.
4. Verify required notices, links, attribution, changes and source obligations in both the installer and created project. Each third-party template contains a `NOTICE.txt`; reopen review on any upstream, content, licence or dependency change.

## Verification

```sh
npm run build
LINEAE_TEMPLATE_COMPILE=1 node --test tests/project-templates.test.mjs tests/project-disk.test.mjs tests/template-browse.test.mjs tests/recent-documents.test.mjs
node tests/project-templates-browser.cjs
node tests/workspace-navigation-browser.cjs
```

Use reviewed sources only. The compiler tests select LuaLaTeX or XeLaTeX per entry, run BibTeX on demand and fail on missing tools, missing glyphs, unresolved citations or invalid output. They disable shell escape. This does not sandbox arbitrary TeX. Without the environment flag the real compiler subtests are skipped.

The source tests check file coverage, dependencies, preview headers, language metadata and edits to plain paragraphs. The disk tests create, edit, save and reopen projects. Browser creation tests compare new project bytes to source files. Verify input, undo, complex elements, paper size, saving and export separately before assigning an editing compatibility rating. A successful native compile only verifies typesetting.
