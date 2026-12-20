# XeLaTeX block 3F reference

The matrix records the 70 preamble rows and 13 environment names in the 3F audit. The package tests verify the original option bytes and source spans. The environment test exercises the fallback when the document supplies only a name and no verified definition.

Run the native comparisons with PowerShell.

```powershell
$env:LINEAE_XE_ORACLE = '1'
node --test tests/xelatex-3f-packages.test.mjs
```

The comparison uses XeTeX 0.999997 from TeX Live 2025 and Poppler's `pdffonts`. It checks the TeX box advance and selected PDF font for representative calligraphic and script expressions, both load orders of the mathalfa wrapper, and two version-sensitive siunitx cases. The browser has no metric or glyph parity result for these packages yet.

| Preamble | Expression | TeX width | PDF font |
| --- | --- | ---: | --- |
| article | \mathcal{A} | 7.98471 pt | CMSY10 |
| mathrsfs 1.0 | \mathcal{A} | 7.98471 pt | CMSY10 |
| mathrsfs 1.0 | \mathscr{A} | 10.31778 pt | rsfs10 |
| calrsfs | \mathcal{A} | 10.31778 pt | rsfs10 |
| mathalpha 1.145, P530 options | \mathcal{A} | 8.72844 pt | URWChanceryL-MediItal |
| mathalpha 1.145, P530 options | \mathscr{A} | 8.98999 pt | BoondoxCalligraphic-Regular |

In a separate load check, each of the 70 preambles was compiled against a minimal article containing English text and simple math. 66 compiled. P242 (mathtext), P312 (mathe) and P963 (pbsifont) were absent from this TeX installation. P253 failed because siunitx 3.4.6 rejects `per`. This version warns about the removed `binary-units` option on P203, P330, P574 and P1006.

## Font provenance for the next step

| Asset | Reference | Licensing to verify before reuse |
| --- | --- | --- |
| RSFS | [Ralph Smith and Taco Hoekwater, 1998-04-24](https://ctan.org/pkg/rsfs) | CTAN gives a general free-license designation. Verify the terms for the exact Type 1 files and any conversion. |
| BOONDOX | [Michael Sharpe's STIX-derived fonts, 1.02d](https://ctan.org/pkg/boondox) | The upstream archive distinguishes the SIL OFL PostScript fonts from the LPPL support files. |
| DutchCal | [Michael Sharpe's ESSTIX13 derivative, 1.0](https://ctan.org/pkg/dutchcal) | The fonts use SIL OFL 1.1 and the support files use LPPL. |
| URW Chancery | [URWchancal 1](https://ctan.org/pkg/urwchancal) | The LPPL virtual metrics and the separate underlying URW font have their own terms. Identify the exact outline file used before proposing reuse. |

This reference contains no redistributed fonts or converted outlines. The exact asset permissions, full glyph metrics, owner-specific environments, visual parity, and transaction-level editing checks are still open.
