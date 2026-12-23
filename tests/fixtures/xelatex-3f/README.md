# XeLaTeX block 3F reference

The matrix records the 70 preamble rows and 13 environment names in the 3F audit. The package tests verify the original option bytes and source spans. The environment test exercises the fallback when the document supplies only a name and no verified definition.

Run the native comparisons with PowerShell.

```powershell
$env:LINEAE_XE_ORACLE = '1'
node --test tests/xelatex-3f-packages.test.mjs
```

The comparison uses XeTeX 0.999997 from TeX Live 2025 and Poppler's `pdffonts`, `pdftotext` and `pdftocairo`. The shared oracle returns the compiler log, embedded font inventory, text coordinates, glyph outlines and glyph origins. The mixed-language specimen records TeX box dimensions across styles, math axis, rule thickness, italic correction and delimiter growth. These are reference measurements for the provider steps.

| Preamble | Expression | TeX width | PDF font |
| --- | --- | ---: | --- |
| article | \mathcal{A} | 7.98471 pt | CMSY10 |
| mathrsfs 1.0 | \mathcal{A} | 7.98471 pt | CMSY10 |
| mathrsfs 1.0 | \mathscr{A} | 10.31778 pt | rsfs10 |
| calrsfs | \mathcal{A} | 10.31778 pt | rsfs10 |
| mathalpha 1.145, P530 options | \mathcal{A} | 8.72844 pt | URWChanceryL-MediItal |
| mathalpha 1.145, P530 options | \mathscr{A} | 8.98999 pt | BoondoxCalligraphic-Regular |

In a separate load check, each of the 70 preambles was compiled against a minimal article containing English text and simple math. 66 compiled. P242 (mathtext), P312 (mathe) and P963 (pbsifont) were absent from this TeX installation. P253 failed because siunitx 3.4.6 rejects `per`. This version warns about the removed `binary-units` option on P203, P330, P574 and P1006.

P242 compiled with mathtext 1.1 generated from the [CTAN T2 sources](https://ctan.org/tex-archive/macros/latex/contrib/t2). P963 compiled with the document's pbsifont 2001/06/19. P312 loaded the corpus mathe and latexki packages and stopped at the missing German Babel module. The explicit siunitx release selector `[=v2]` selected 2.8e and accepted `binary-units`. The mathalpha oracle checks the difference between options passed before and after load. The registered options can also change when the mathalfa wrapper loads after mathalpha, while the font selected by the first load stays in effect.

## Font provenance

| Asset | Reference | Licensing to verify before reuse |
| --- | --- | --- |
| RSFS | [Ralph Smith's original METAFONT sources](https://mirrors.mit.edu/CTAN/fonts/rsfs/README), [Taco Hoekwater's Type 1 distribution](https://ctan.org/pkg/rsfs), outline version 001.001 | The original README permits distribution and asks for renaming and credit for modifications. The Type 1 README imposes no additional restriction and retains the original terms. |
| BOONDOX | [Michael Sharpe's STIX-derived fonts, 1.02d](https://ctan.org/pkg/boondox) | The upstream archive distinguishes the SIL OFL PostScript fonts from the LPPL support files. |
| DutchCal | [Michael Sharpe's ESSTIX13 derivative, 1.0](https://ctan.org/pkg/dutchcal) | The fonts use SIL OFL 1.1 and the support files use LPPL. |
| URW Chancery | [URWchancal 1](https://ctan.org/pkg/urwchancal) with the TeX Live zapfchan revision 61719 outline `uzcmi8a.pfb` 1.05, URW++ Design & Development (1999) | The [URW Base 35](https://ctan.org/pkg/urw-base35) outline notice specifies GPL terms and a PostScript/PDF document embedding exception. Review the conversion and browser distribution terms separately from the LPPL virtual metrics. |
| Doublestroke | [dsrom/dsss 8/10/12 Type 1](https://ctan.org/pkg/doublestroke) v1.111, based on Computer Modern Roman | The upstream README permits use, distribution and modification provided the files are not renamed to a Computer Modern name. The converted faces keep that notice in their name table. |
| Bbold | [bbold 5/7/10 Type 1](https://ctan.org/pkg/bbold) by Alan Jeffrey, 1989--2002 | Modified BSD licence: source and binary redistribution require retaining the copyright notice, conditions and disclaimer. `bbold6`, `bbold8` and `bbold12` share the reviewed 5/7/10 outlines through TeX Live's font map while keeping their own TFM. |
| BBM | [bbm METAFONT sources](https://ctan.org/pkg/bbm) by Gilles F. Robert | The source files say they may be freely used, modified and distributed. TeX Live 2025 ships no vector outline, so XeLaTeX embeds Type 3 bitmap glyphs. Lineae therefore keeps `\mathbbm`, `\mathbbmss` and `\mathbbmtt` as source-faithful Raw instead of inventing a webfont. |

The approved RSFS, BOONDOX, DutchCal and [AMSFonts](https://ctan.org/pkg/amsfonts) derivatives and their notices live
in the web font assets. The generator pins the reviewed Type 1 files by
SHA-256 and compares the virtual maps and TFM metrics during conversion.
The [current Artifex Z003 outline](https://github.com/ArtifexSoftware/urw-base35-fonts/blob/3c0ba3b5687632dfc66526544a4e811fe0ec0cd9/fonts/Z003-MediumItalic.otf)
has measurable outline differences in all 26 uppercase letters compared
with the 1.05 Type 1 font that the P530 reference embeds.

The native oracle verifies all seven configurations from step 2. The
Chromium fixture checks all converted advances, selection of normal and
bold faces on a 10pt article, explicit script and scriptscript sizes,
source-preserving letter replacement, undo/redo, and Raw fallback when
fonts fail to load. The bm oracle compares native box widths, heights and
depths for the supported Latin and Greek letters, digits and symbols at
all three sizes. It also checks native relation and binary operator spacing
and declarations. The browser verifies each bold family, glyph replacement
across families, and the spacing of a single bold relation or binary operator
between ordinary identifiers. The source check also replaces that relation
and edits adjacent letters. In a stock article, native bm defines both
`\hm` and `\heavysymbol` as aliases of `\bm`. The editor keeps them
Raw when the preamble declares a custom math version.

In a stock article, the four standard math families and eleven explicit
`\newfam` allocations leave slot 15 for RSFS. A twelfth allocation
produces XeLaTeX's symbol-font limit error. The browser fixture verifies the
last usable slot and retains the source in the overflow case. With both
`mathrsfs` and `calrsfs` loaded, each package claims a family, so ten
explicit allocations fit and eleven overflow.

The P530 fixture verifies the GPL-licensed URW Chancery derivative for
`mathcal` at 1.15 and the independent, unscaled BOONDOX `mathscr`.
In a stock 10pt article the browser fixture covers a single alphabet run
inside ordinary letter subscripts and superscripts to two levels. It tests
the 7pt and 5pt RSFS outlines, source-preserving edits, history and the fixed
TeX script space. The nested reference `x_{y_{\mathscr{A}}}` measures
17.24924pt in XeLaTeX.

The browser verifies standalone alphabets and flat bold expressions in 11pt
and 12pt stock articles, including their 8pt and 6pt explicit math styles.
The bold fixture covers flat expressions with verified letters, digits,
binary operators and relations. It measures the native 29.68958pt advance
of `\bm{A+\alpha}` and checks positive and negative TFM letter kerning.
The native oracle compares the widths, heights and depths of the standalone
overprinted CMEX operators in all four math styles. Chromium measures the
bold sum in each style and tests replacing it with a bold product. It also
checks standalone integrals, one-token bold arguments, and external script
placement for a bold sum with automatic, explicit and suppressed limits.
It compares bold limits inside the argument with ordinary limits outside it,
and exercises several separate bold scopes in one formula. The letter-script
cases also measure italic correction and check the separate script origins.
Compound relations use the component outlines placed by XeTeX. The default
AMS extension shape supplies smaller optical operators in scripts. Tests
cover the AMS package order that gives `\boldsymbol` to `amsbsy` and the
order in which `bm` owns it. Literal
stock `DeclareBoldMathCommand` and `bmdefine` declarations render as
read-only formulas with their command names intact in Source. More complex
script combinations and dynamic declarations remain Raw.

Fixed bold accents use their native font's x-height and the italic base's
skew kern. The oracle checks the accent shifts and box dimensions in text,
display and script styles. Chromium compares the component origins and
replaces a letter under its accent through the article's undo history.
Wide hats and tildes over flat ordinary atoms use the XeLaTeX width-based
variant and the active CMEX optical size. A browser edit expands the hat
when the nucleus grows and recovers the original variant on undo.
Fixed-size group and moustache delimiters use their original CMEX outlines.
The tests compare the kernel and AMS script sizes as well as the open and
close spacing around ordinary letters.

A single-argument `\newcommand` that directly forwards its argument to
`\bm` retains its authored name through formula edits. Indirect expansions
without a verified projection remain editable in Source.

## Step 3: double-struck letters

`dsfont` selects `dsrom` (or `dsss` with its `sans` option). The converted
faces contain exactly the TFM slots: digits, A--Z and only the lowercase
`a`, `h` and `k`; `\mathds{b}` stays Raw and XeLaTeX reports the missing
character. `bbold` and `mathbbol` both declare `\mathbb`; because
`amsfonts.sty` only declares it when still undefined, a successful
`bbold`/`mathbbol` load owns it even when `amsfonts` or `amssymb` is loaded
later. The last first load between `bbold` and `mathbbol` selects the same
bbold face. A scoped or conditional declaration leaves the ownership
unresolved and keeps `\mathbb` Raw.

The native oracle compares every documented bbold Greek letter, the six
fixed brackets and `\Eins` against the bbold TFM. `\left\Lbrack` is a real
XeLaTeX error and remains diagnosed, not imitated with a growing delimiter.
At 12pt the oracle verifies the bbold12/8/6 designs against the 10/7/5 Type 1
outlines selected by the TeX Live font map. The browser test checks text,
script and scriptscript advances, source-preserving letter replacement,
undo/redo, the unsupported `\mathds{b}` fallback and the absence of a bbold
webfont when only `amssymb` provides `\mathbb`.

`bbm` stays Raw with the `metafont-type3-font` diagnostic. Real XeLaTeX
embeds its rectangles as Type 3 glyph procedures; this fixture records those
native advances (`\mathbbm{1}` is 6.02777pt at 10pt) but does not claim a
vector browser rendering the TeX distribution cannot provide.

## Steps 4--23: provider and source-safety layer

The remaining audit steps add the public command surfaces from the installed
package sources and keep any formula that uses them Raw. This is deliberate:
MathLive 0.108 has no verified glyph or parser contract for these standalone
symbols, so painting a Unicode lookalike would be less accurate than leaving
the authored bytes untouched. The browser fixture verifies mixed Chinese and
English text, exact Raw bytes, adjacent editable math, undo/redo, and the
LuaLaTeX fallback.

The native oracle compiles representative commands for `stmaryrd`, `mathabx`,
`MnSymbol`, `yhmath`, `cmll`, `esint`, `latexsym`, `wasysym`, `braket`,
`colonequals`, `mleftright`, `extarrows`, `cancel`, `old-arrows`, `upgreek`,
`sansmath`, `relsize`, `mathdots`, `tensor`, `autobreak`, `scalerel`,
`nicefrac`, `units`, `polynom`, `faktor`, `steinmetz`, `gensymb`, `eurosym`,
`hieroglf`, `dingbat`, `ifsym`, `phaistos`, `skull`, `physics`, `siunitx`,
`mhchem`, `hpstatement` and `rsphrase`. `old-arrows` [new]/[old] swaps
`OAMathSymbols10` and `CMSY10`; `upgreek` uses `EURM10` by default and
`StandardSymL` with `[Symbol]`.

Known limits recorded for later work: standalone glyph rendering and local
editing for these providers; `MnSymbol retainmissing` compatibility aliases;
`mathenv` `eqnarray` currently becomes a math block instead of mdwtab; text
mode commands outside `\text{...}`; the Hefferon `display`/tape/grammar/
derivation/displayedsteps environments and the owner-verified theorem,
documentation and example environments (E080--E749), which remain Raw; and
`mathtext`/`mathe`/`pbsifont` executable semantics, which are kept Raw with
diagnostics because the corpus sources are not part of this checkout.
