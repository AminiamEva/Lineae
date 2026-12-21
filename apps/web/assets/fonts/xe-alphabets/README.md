# XeLaTeX mathematical fonts

These fonts reproduce the outline and advance of the TeX Live 2025 mathematical
faces used by the 3F comparison. Rebuild them with FontTools 4.62.1,
Type 1 fonts, TFM/VF metrics, the TeX map and the repository script.

    python scripts/build-xe-alphabet-fonts.py apps/web/assets/fonts/xe-alphabets

The script gives every converted face a new family and PostScript name. It
transfers the outline to OpenType CFF, applies the map's shear and the
virtual glyph's positioning, and uses the measured TeX advance as the
horizontal metric. The JSON metrics record depth, height, italic correction
and advance in em units. The fonts carry only the slots used by the editor.

- RSFS comes from Ralph Smith's 1991 METAFONT sources and the 1998 Type 1
  outlines by Taco Hoekwater, converted using Richard Kinch's Metafog.
  The attached RSFS license and Type 1 notice record the exact terms and
  author credit.
- The BOONDOX faces come from Michael Sharpe's STIX-derived Type 1 fonts
  in BOONDOX 1.02d. The renamed derivatives retain the SIL OFL 1.1.
- The round script faces come from DutchCal 1.0 by Michael Sharpe, derived
  from Elsevier's ESSTIX13 donated to the STIX Project. The renamed
  derivatives retain the SIL OFL 1.1.

- The Computer Modern bold math italic, bold roman and bold symbol faces
  (CMMIB, CMBX and CMBSY at 10, 7 and 5pt, outline version 003.002) come
  from [AMSFonts](https://ctan.org/pkg/amsfonts). The renamed derivatives
  retain the attached AMSFonts SIL OFL notice. They cover isolated Latin
  and Greek letters, digits and the symbols listed in the metrics.
  The metric manifest includes the TFM kern pairs used by the editor.
- The compound bold relations use the same AMSFonts outlines. XeTeX places
  the individual parts in XDV, and dvisvgm 3.4.3 exports their positioned
  outlines. The script reads the TeX box dimensions and preserves the
  baseline, overlap and width for each math size in a 10pt article.
- The overprinted operator faces also come from AMSFonts. The stock kernel
  uses CMEX10 at a fixed 10pt. The default `amsmath` and `amsfonts` paths
  use scaled CMEX7 in scripts. Both faces preserve XeLaTeX's three offset
  impressions and use the corresponding math axis and advance.
- Wide accents and fixed-size extension delimiters use the original CMEX10
  and CMEX7 glyphs. The metrics retain the accent variants from the TeX font
  so the editor can select them by nucleus width.

The attached STIX license includes the original copyrights and reserved
names. The LPPL LaTeX package code remains in the system TeX installation.

`urwchancal.otf` and `urwchancal-115.otf` are separately licensed GNU GPL
derivatives of URW Chancery L Medium Italic, URW++ Design & Development
(1999), outline version 1.05. The `urw-chancery-source` directory includes
the original Type 1, its notices and the GPL text. The command above
rebuilds both derivatives from this source with the TeX Live 2025
`urwchancal` virtual positioning and TeX metrics. The 1.15 face incorporates
the uniform scale used by the audited `mathalpha` option.
