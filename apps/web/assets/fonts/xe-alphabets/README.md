# XeLaTeX mathematical fonts

These fonts reproduce the outline and advance of the TeX Live 2025 mathematical
faces used by the 3F comparison. Rebuild them with FontTools 4.62.1,
Type 1 fonts, TFM/VF metrics, the TeX map and the repository script.

    python scripts/build-xe-alphabet-fonts.py apps/web/assets/fonts/xe-alphabets

The script gives every converted face a new family and PostScript name. It
transfers the outline to OpenType CFF, applies the map's shear and the
virtual glyph's positioning, and uses the measured TeX advance as the
horizontal metric. The JSON metrics record depth, height, italic correction
and advance in em units. The fonts carry the letter and Greek slots used here.

- RSFS comes from Ralph Smith's 1991 METAFONT sources and the 1998 Type 1
  outlines by Taco Hoekwater, converted using Richard Kinch's Metafog.
  The attached RSFS license and Type 1 notice record the exact terms and
  author credit.
- The BOONDOX faces come from Michael Sharpe's STIX-derived Type 1 fonts
  in BOONDOX 1.02d. The renamed derivatives retain the SIL OFL 1.1.
- The round script faces come from DutchCal 1.0 by Michael Sharpe, derived
  from Elsevier's ESSTIX13 donated to the STIX Project. The renamed
  derivatives retain the SIL OFL 1.1.

- Computer Modern Bold Math Italic (cmmib10, cmmib7 and cmmib5, outlines
  version 003.002) comes from [AMSFonts](https://ctan.org/pkg/amsfonts).
  The renamed derivatives retain the attached AMSFonts SIL OFL notice.
  The editor uses these three faces for isolated Latin and lowercase Greek
  glyphs. The exported fonts omit TeX's pair-spacing program.

The attached STIX license includes the original copyrights and reserved
names. The LPPL LaTeX package code and the URW Chancery font remain in the
system TeX installation.
