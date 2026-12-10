# Block 2F known limitations and minimal repros

These are the remaining, deliberately unfixed differences after steps 1-15.
Each repro is a standalone `.tex` file under `2f-repros/`; compile with XeLaTeX
and compare against the editor preview or the named acceptance check.

| Limitation | Repro | Why it remains |
| --- | --- | --- |
| A wrapped TOC title loses its leader when the final text line fills the entry width. | `2f-repros/toc-wrapped-leader.tex` | The browser leader is a flex sibling; TeX leaders fill the remaining part of the actual final line. Inline/absolute attempts either overlapped text or changed other entry metrics, so they were reverted. |
| `\titlecontents`/tocloft entry penalties are not enforced by the paginator. | `2f-repros/toc-entry-penalty.tex` | `.toc-block` is still one paginated block; enforcing per-row penalties needs a row-level pagination model and is outside this block's narrow scope. |
| titletoc `\contentsmargin` correction is parsed but not visually applied. | `2f-repros/toc-contentsmargin.tex` | The DOM applies page-number width and right margin only; reproducing the correction requires recomputing the leader right edge and page box. |
| `\addtocontents` payloads are preserved but not statically expanded into list entries. | `2f-repros/addtocontents.tex` | Manual control commands must round-trip without being regenerated from rendered output. |
| Automatic subfigure/subtable list entries are not surfaced. | `2f-repros/subfigure-list.tex` | Sub-lists need subcaption provider and sub-entry semantics; deferred with subfigure list work. |
| datetime2 locales other than the audited en-GB/showdow/style paths are not emulated. | `2f-repros/datetime2-locale.tex` | Needs the full regional module data; current preview falls back to the default style. |
| eukdate `julian` is parsed but weekday/date conversion stays Gregorian. | `2f-repros/eukdate-julian.tex` | Julian-calendar conversion and its weekday table are not implemented. |
| Runtime `\DTMsetup` body state is source-preserved but not replayed by the preview. | `2f-repros/dtmsetup-body.tex` | The date profile is read from the preamble; body state changes need ordered runtime state replay. |
| textpos non-literal parameters and options remain Raw. | `2f-repros/textpos-exotic.tex` | Absolute placement is modelled only for literal box parameters; macro parameters are not guessed. |
| background contents containing arbitrary TikZ or images are not reproduced. | `2f-repros/background-tikz.tex` | The page layer draws modelled material only; arbitrary TeX graphics stay source/Raw. |
| Browser twocolumn page objects can differ from XeLaTeX while the PDF matrix passes. | `2f-repros/twocolumn-joint.tex` | Browser import lacks some image resources and row-level column flow; the 48-case real PDF matrix is the acceptance reference. |
| Custom-environment preview does not paint TeX-generated equation/theorem numbers. | `2f-repros/custom-env-number.tex` | Counter values and compiled PDFs are verified; painting them in the preview needs a shared counter renderer, not a local patch. |
| TOC appendix anchors depend on hyperref/appendix provider; the model follows the real `.toc` output. | `2f-repros/appendix-anchor.tex` | The real XeLaTeX fixture uses `section.A.1` for an article appendix section, so the earlier `appendix.A.1` assumption was reverted. |
