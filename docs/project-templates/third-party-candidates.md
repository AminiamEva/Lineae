# Third-party template candidate audit

Status: first CTAN batch imported under `apps/web/templates/third-party/`.
Non-CTAN candidates remain audit-only. No Overleaf source has been copied.

Date: 2026-12-25

This audit follows the agreed policy for a commercial Lineae: allowed licences are
CC0-1.0, CC-BY-4.0 and LPPL 1.3/1.3c; CC-BY-NC, CC-BY-ND, non-free licences and
licences that cannot be determined per file are excluded. Publisher logos,
trademarks, bundled images and fonts are not covered by a class or template
licence and are not copied. Overleaf is used only to identify the requested
template categories; no Overleaf source, preview, description or page content is
copied.

Attribution for an imported file must record its upstream CTAN package, version,
source file path, copyright line, licence, whether it was modified, and an
archived licence/manifest reference. Unmodified files keep their existing headers
and notices. LPPL files also require source and notice preservation; CC-BY files
require attribution, a licence link and an indication of changes.

## Overleaf `official` tag

The public Overleaf `official` tag listed six templates on 2026-12-25:

- Royal Society of Chemistry: PCCP and Soft Matter (2). The listing states
  `Copyright The Royal Society of Chemistry 2019` and says use is subject to the
  Overleaf terms of service.
- PNAS: research report, single-column mathematics, invited submissions and
  supplementary information (4). These are described as created by NAS/Overleaf
  and carry no separate open-source template licence in the listing.

There is no matching template source on CTAN: CTAN only has `pnas`/`pnas2009`
BibTeX styles (`other-free`) and the `rsc` BibTeX style package (`LPPL-1.3`,
Joseph Wright). The `rsc` package is not the Overleaf RSC template. None of the
six Overleaf `official` templates can be imported verbatim from CTAN under the
agreed policy.

The Overleaf `elsevier`, `ieee`, `springer-nature`, `acm`, `mdpi`, `wiley` and
`ams` tags mix publisher material with community uploads. A tag alone does not
establish authorship or licence, so candidates below are taken from CTAN packages
whose metadata and file headers can be checked.

## Candidates

| Publisher / role | CTAN package | Version / date | Licence | Copyright | Files that look like official templates | Asset and review notes | Decision |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Elsevier | [elsarticle](https://ctan.org/pkg/elsarticle) | 3.5, 2026-01-09 | LPPL-1.3 | Elsevier Ltd, 2007-2026 | `elsarticle-template-num.tex`, `elsarticle-template-num-names.tex`, `elsarticle-template-harv.tex` | Template headers contain the LPPL notice. No template images or logos. Class and `.bst` files come from the user's TeX distribution. | Ready for first batch |
| Elsevier CAS | [els-cas-templates](https://ctan.org/pkg/els-cas-templates) | 2.4, 2024-05-04 | LPPL-1.3c (template headers say 1.3c or later; README also mentions 1.2 or later) | Elsevier Ltd, 2019-2024 | `cas-sc-template.tex`, `cas-dc-template.tex`; companion `cas-refs.bib` | Template `\includegraphics` uses are commented out. Archive `manifest.txt` and README. Do not copy `figs/` or the social-media `thumbnails/` images. `cas-refs.bib` has no header; keep it as a bundle file with the archived manifest/README evidence. Class, `.sty` and `.bst` come from TeX Live. | Ready for first batch as a text-only subset after recording the bundle evidence |
| IEEE | [IEEEtran](https://ctan.org/pkg/ieeetran) | 1.8b, 2015-08-26 | LPPL-1.3 | Michael Shell, 2001-2015 | `bare_jrnl.tex`, `bare_conf.tex`, `bare_jrnl_compsoc.tex`, `bare_conf_compsoc.tex`, `bare_jrnl_comsoc.tex`, `bare_jrnl_transmag.tex`, `bare_adv.tex` | File headers contain the LPPL notice. These are class skeleton templates, not the IEEE-branded Overleaf submission template; no IEEE logo. Class and `.bst` come from TeX Live. | Ready for first batch; label as an official-class skeleton, not a publisher-branded template |
| ACM | [acmart](https://ctan.org/pkg/acmart) | 2.22, 2026-11-25 | LPPL-1.3 | Association for Computing Machinery, 2016-2026 | `samples/samples.dtx` and `samples.ins` generate the sample `.tex` files | The package contains `acm-jdslogo.png`, `samples/sample-franklin.png` and PDFs. Generating the sample `.tex` is a build step and must be documented; logo/image rights need separate review. | Deferred |
| APS / AIP / AAPM / SOR | [revtex](https://ctan.org/pkg/revtex) | 4.2f, 2022-06 | LPPL-1.3c | American Physical Society, 1999-2022 | `sample/aps/apstemplate.tex`, `sample/aip/aiptemplate.tex`, `sample/aapm/aapmtemplate.tex`, `sample/sor/sortemplate.tex` | Template headers say to see the REVTeX README for restrictions; archive the README with the licence evidence. Sample `.bib` and EPS figures are present; exclude the EPS figures unless separately verified. | Second batch after archiving the README restrictions |
| Springer LNCS | [llncs](https://ctan.org/pkg/llncs) | 2.26, 2025-02-25 | CC-BY-4.0 | Springer, 1996-2025 | `llncs.cls`, `llncsdoc.tex`, `splncs04.bst` | The package has the official class but no submission manuscript template. `llncsdoc.tex` is documentation. A new sample would be a Lineae original, not a verbatim official template. | Not a verbatim template candidate |
| ACS | [achemso](https://ctan.org/pkg/achemso) | 3.14, 2025-09-22 | LPPL-1.3c plus `other-free` | Joseph Wright, Mats Dahlgren, 1996-2025 | `achemso-demo.tex`, `achemso-demo.bib` | `LICENSE.md` includes a separate notice for material derived from `cite.sty`; the demo file has no licence header. The README describes the class as historical. | Deferred pending per-file licence review |
| AMS | [amscls](https://ctan.org/pkg/amscls) | 2.20.6, 2020-05-29 | LPPL-1.3c | American Mathematical Society, 2004, 2010, 2014-2020 | Class and documentation files only | No official journal manuscript template is included in the package. | Not a verbatim template candidate |

## Common journal templates without a CTAN template package

For these templates the licence label on the Overleaf template page or the
publisher's distribution was checked. A label saying `Other (as stated in the
work)` was not treated as permission unless the work itself contained a
redistribution grant.

| Publisher / template | Licence evidence | Source package | Asset / source blockers | Decision |
| --- | --- | --- | --- | --- |
| PNAS: research report, single-column mathematics, invited submissions, supplementary information | Overleaf lists LPPL 1.3c | Overleaf; `pnas-new.cls` is not in TeX Live and no separate PNAS package download was found | Main `.tex` uses `pnas-new`; the class/source files are not available from CTAN or the PNAS site in this environment; sample content also references `frog.pdf` | Licence permits unmodified redistribution, but source/class access is blocked |
| MDPI Article Template | Overleaf lists CC BY 4.0 | Official `MDPI_template_ACS.zip`, updated 2026-12-15 | The zip has no licence file; it contains `Definitions/mdpi.cls`, `Definitions/journalnames.tex`, `template_ACS_2027.tex` and required `Definitions/logo-*.eps/.pdf` images. The complete package compiles with XeLaTeX; the class requires the logo files | Licence permits redistribution, but the package requires copying MDPI logo files and lacks an in-package licence notice |
| Frontiers journal template and supplementary material | Overleaf lists CC BY 4.0 | Official Frontiers zip and `frontiersin/latex-manuscript-templates` GitHub repository | Neither distribution has a licence file; `frontiers.tex` and its class require `logo1.eps`, `logo2.eps` and related logo assets. The complete package compiles with XeLaTeX | Licence permits redistribution per Overleaf, but requires logo assets and lacks an in-package licence notice |
| Taylor & Francis Interact template (Q, APA and similar styles) | Overleaf lists CC BY 4.0 | Official sample `.tex` is exposed on Overleaf; no official direct download or `interact.cls` source was found | The sample uses `interact.cls` and EPS sample graphics; the class is not on CTAN and its licence header is absent in the copy found; only an old third-party class copy exists | Hold pending the official class/source package |
| Wiley Journal Template | Overleaf lists CC BY 4.0 | Overleaf; class `wiley-article` is not in TeX Live | Overleaf states this template is no longer supported and is historical (2017-2019 pilot); no current journal template is served by it | Skip as obsolete |
| PLOS LaTeX template | Overleaf lists `Other (as stated in the work)` | Official `PLOS_latex_template.zip` | The template `.tex` has no licence grant; `plos2025.bst` is a modified `vancouver.bst` under LPPL, but the template itself is not clearly redistributable | Not allowed: template licence unclear |
| RSC PCCP / Soft Matter | Overleaf lists `Other (as stated in the work)` | Overleaf page only; CTAN `rsc` is a BibTeX style package, not the template | The listing states `Copyright The Royal Society of Chemistry 2019` and Overleaf terms of service; no redistribution grant found | Not allowed |
| Springer Nature `sn-jnl` | Overleaf lists `Other (as stated in the work)` | Overleaf page; the class header found in an upstream mirror says LPPL 1.3c | `sn-article.tex` has no explicit licence header and only says it is provided to aid authors; `sn-jnl.cls` is not in TeX Live | Not allowed: template licence unclear |
| SAGE class template | Overleaf lists `Other (as stated in the work)` | Overleaf page only | No redistribution grant found | Not allowed |
| Springer SVJour3 template | Overleaf lists `Other (as stated in the work)` | Overleaf page only | Not on CTAN; no redistribution grant found | Not allowed |
| Wiley book template | Overleaf lists `Other (as stated in the work)` | Overleaf page only | No redistribution grant found | Not allowed |

`jhep` is on CTAN but is marked `other-nonfree` and is excluded. IOP
`iopart` was not found on CTAN; only `iopart-num` was found.

The CTAN-backed common journal sources (Elsevier, IEEE, ACM, APS/AIP/AAPM/SOR
REVTeX, and the Springer LNCS class) remain the clean first batch. The allowed
non-CTAN candidates cannot be staged without a decision on bundled logo assets
and, for PNAS and Taylor & Francis, without an authoritative source for the
missing class/package files.

## Import status and remaining decisions

The first CTAN batch is staged under `apps/web/templates/third-party/` with
unmodified upstream sources, `NOTICE.txt` attribution, source metadata and
generated previews:

- `elsevier-journal-en`: `elsarticle-template-num.tex` from `elsarticle` 3.5.
- `elsevier-cas-sc-en` and `elsevier-cas-dc-en`: the two CAS templates and
  `cas-refs.bib` from `els-cas-templates` 2.4.
- `ieee-journal-en`: `bare_jrnl.tex` from `IEEEtran` 1.8b.
- `aps-journal-en` and `aip-journal-en`: the REVTeX 4.2f APS/AIP templates, with
  placeholder `.bib` files added only so their existing bibliography references
  resolve.

The other decisions from this audit are:

- ACM `acmart`: deferred. Its sample manuscripts require the bundled
  `sample-franklin` and `sampleteaser` images, and the generated CTAN 2.22
  samples use document metadata tagging rejected by the installed TeX Live 2025
  kernel.
- MDPI and Frontiers: excluded. Their licences are declared CC BY 4.0 on
  Overleaf, but their classes require bundled publisher logo files. Overleaf can
  host those files through its publisher relationship/terms; that is not a
  trademark grant to Lineae, and CC BY does not grant trademark rights.
- PNAS and Taylor & Francis: skipped because the official class/source package
  could not be obtained without using Overleaf.
- PLOS, RSC, Springer Nature, SAGE, Springer SVJour3 and Wiley book templates:
  excluded because the template licence is unclear or does not permit
  redistribution.
- Wiley Journal Template: skipped as obsolete (no longer supported since 2019).

The original Lineae CC0 projects remain under `apps/web/templates/projects/`;
the catalogue, tests and UI now distinguish the two trees, require third-party
source metadata and `NOTICE.txt`, and show the upstream author/source link.
