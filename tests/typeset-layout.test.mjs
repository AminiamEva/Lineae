import {getTypesettingProfile} from '../apps/web/src/typesetting/engine-profile.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

import { kernelFloatParameters, planFloatColumn, planPagination, planTableRows, listGeometryFor } from '../apps/web/latex/typeset-layout.mjs';
import { exportDocument, packageDeclarations } from '../apps/web/latex/packages.mjs';
import { wrapLineWidthAt } from '../apps/web/src/typesetting/paragraph-layout.js';

const typesetProfile = getTypesettingProfile('xelatex').documentStyle;

test('one-column floats use the top, bottom and deferred queues without reordering the same type',()=>{
  const geometry={pageHeight:300,pageGap:20,marginTop:30,marginBottom:30};
  const items=[
    {index:0,height:15},
    {index:1,height:30,kind:'figure',placement:'t'},
    {index:2,height:25,kind:'table',placement:'b'},
    {index:3,height:25,kind:'table',placement:'t'},
    {index:4,height:15},
    {index:5,height:30,kind:'figure',placement:'p'},
  ];
  const plan=planFloatColumn(items,geometry,{floatsep:12,textfloatsep:20});
  assert.deepEqual(plan.positions.slice(0,3),[80,30,245]);
  assert.equal(plan.positions[4],95);
  assert.equal(plan.pageCount,2);
  assert.ok(plan.positions[3]>320&&plan.positions[5]>plan.positions[3]);
  const declared=kernelFloatParameters(String.raw`\setcounter{topnumber}{1}\renewcommand{\topfraction}{.6}`);
  assert.equal(declared.topnumber,1);
  assert.equal(declared.topfraction,.6);
  assert.equal(declared.stfloats,false);
  assert.equal(declared.dpfloat,false);
});

test('two-column output keeps author order and reserves a starred float above both columns on the next sheet',()=>{
  const geometry={pageHeight:300,pageGap:20,marginTop:30,marginBottom:30,columns:2};
  const items=[
    {index:0,height:15,text:true},
    {index:1,height:48,kind:'table',span:true,placement:'t'},
    {index:2,height:15,text:true,forceBreak:true},
    {index:3,height:15,text:true,forceBreak:true},
    {index:4,height:15,text:true,forceBreak:true},
  ];
  const plan=planFloatColumn(items,geometry,{dbltextfloatsep:20});
  assert.deepEqual(plan.positions,[30,350,30,418,418]);
  assert.deepEqual(plan.columnAt,[0,0,1,0,1]);
  assert.equal(plan.pageCount,2);
  const bottomOnly=planFloatColumn(items.map(item=>item.span?{...item,placement:'b'}:item),geometry);
  assert.equal(bottomOnly.pageCount,3);
  assert.equal(bottomOnly.positions[1],766);
});

const articleHeadings = size => ({
  part: { size: size.part, baseline: size.partBaseline, series: 'bold', before: '4ex', after: '3ex' },
  section: { size: size.section, baseline: size.sectionBaseline, series: 'bold', before: '3.5ex', after: '2.3ex' },
  subsection: { size: size.subsection, baseline: size.subsectionBaseline, series: 'bold', before: '3.25ex', after: '1.5ex' },
  subsubsection: { size: size.subsubsection, baseline: size.subsubsectionBaseline, series: 'bold', before: '3.25ex', after: '1.5ex' },
});
const headings10 = articleHeadings({ part: 20.74, partBaseline: 25, section: 14.4, sectionBaseline: 18, subsection: 12, subsectionBaseline: 14, subsubsection: 10, subsubsectionBaseline: 12 });
const headings12 = articleHeadings({ part: 24.88, partBaseline: 30, section: 17.28, sectionBaseline: 22, subsection: 14.4, subsectionBaseline: 18, subsubsection: 12, subsubsectionBaseline: 14.5 });
const pageLetter10 = { paper: 'letter', orientation: 'portrait', twocolumn: false, twoside: false, authoritative: true, paperWidth: 614.295, paperHeight: 794.97, textWidth: 345, textHeight: 550, columnWidth: 345, columnSep: 10, leftMargin: 134.27, rightMargin: 134.27, topMargin: 125.27 };
const pageLetter12 = { ...pageLetter10, textWidth: 390, textHeight: 548.5, columnWidth: 390, leftMargin: 111.27, rightMargin: 112.27, topMargin: 126.27 };
const cssPt = value => `${(value * 72 / 72.27).toFixed(4)}pt`;
// The empty font contract: no declaration filled any role.
const emptyFonts = () => ({
  serif: null, sans: null, mono: null, cjk: null,
  shapes: {
    serif: { bold: null, italic: null, boldItalic: null },
    sans: { bold: null, italic: null, boldItalic: null },
    mono: { bold: null, italic: null, boldItalic: null },
    cjk: { bold: null, italic: null, boldItalic: null },
  },
  cjkBold: null, cjkItalic: null, cjkBoldItalic: null,
  cjkSans: null, cjkMono: null, cjkFeatures: {}, cjkHei: null, fontset: null,
  scale: { serif: null, sans: null, mono: null, cjk: null },
  source: { serif: null, sans: null, mono: null, cjk: null },
  latinFeatures: null,
});
const contextOf = (line, indent, baseline, frame = 'class') => ({
  frame, lineWidth: cssPt(line), columnSep: cssPt(10), parIndent: cssPt(indent), baselineSkip: cssPt(baseline),
  leftIndent: '0pt', rightIndent: '0pt', beforeSkip: '0pt', afterSkip: '0pt',
});

test('derives XeLaTeX article and ctex typography profiles', () => {
  const fonts = emptyFonts();
  const css = value => `${(value * 72 / 72.27).toFixed(4)}pt`;
  const BP = 72.27 / 72;
  const abstract10 = {
    kind: 'quotation', size: 9, baseline: 11, parindent: 13.5, margin: 25,
    titleSize: 9, titleBaseline: 11, titleAlign: 'center',
    before: 10, titleGap: 5.5, after: 6,
  };
  const abstract12 = {
    kind: 'quotation', size: 11, baseline: 13.6, parindent: 16.5, margin: 30,
    titleSize: 11, titleBaseline: 13.6, titleAlign: 'center',
    before: 13, titleGap: 6.5, after: 12,
  };
  assert.deepEqual(typesetProfile('\\documentclass{article}'), {
    className: 'article',
    rawClassName: 'article',
    baseClassName: 'article',
    engine: 'xelatex',
    fontSize: css(10),
    titleDateFontSize: css(12),
    lineHeight: css(12),
    paragraphIndent: css(15),
    pageLayout: {...pageLetter10, footSkip: 30},
    paragraphContext: contextOf(345, 15, 12),
    classSize: 10,
    classSizeAuthoritative: true,
    headingParameters: headings10,
    abstractLayout: abstract10,
    titlepageEnabled: false,
    displayMath: { numberSide: 'right', align: 'center', indent: 25 },
    pageStyle: 'plain',
    twoside: false,
    indentFirst: false,
    fonts,
    classPresent: true,
    classOptionsRaw: null,
    unsupportedClassOptions: [],
  });
  assert.deepEqual(typesetProfile('\\documentclass[12pt]{article}\\pagestyle{empty}'), {
    className: 'article',
    rawClassName: 'article',
    baseClassName: 'article',
    engine: 'xelatex',
    fontSize: css(12),
    titleDateFontSize: css(14.4),
    lineHeight: css(14.5),
    paragraphIndent: css(18),
    pageLayout: {...pageLetter12, footSkip: 30},
    paragraphContext: contextOf(390, 18, 14.5),
    classSize: 12,
    classSizeAuthoritative: true,
    headingParameters: headings12,
    abstractLayout: abstract12,
    titlepageEnabled: false,
    displayMath: { numberSide: 'right', align: 'center', indent: 30 },
    pageStyle: 'empty',
    twoside: false,
    indentFirst: false,
    fonts,
    classPresent: true,
    classOptionsRaw: '12pt',
    unsupportedClassOptions: [],
  });
  assert.deepEqual(typesetProfile('\\documentclass[fontset=fandol]{ctexart}'), {
    className: 'article',
    rawClassName: 'ctexart',
    baseClassName: 'article',
    engine: 'xelatex',
    fontSize: css(10.5 * BP),
    titleDateFontSize: '12.0000pt',
    lineHeight: css(10.5 * BP * 1.2 * 1.3),
    paragraphIndent: css(2 * 10.5 * BP),
    pageLayout: {...pageLetter10, footSkip: 30},
    paragraphContext: contextOf(345, 2 * 10.5 * BP, 10.5 * BP * 1.2 * 1.3, 'display'),
    classSize: 10,
    classSizeAuthoritative: true,
    headingParameters: headings10,
    abstractLayout: {
      kind: 'quotation', size: 9, baseline: 11 * 1.3, parindent: 13.5,
      margin: 10.5 * BP * 2.5,
      titleSize: 9, titleBaseline: 11 * 1.3, titleAlign: 'center',
      before: 10, titleGap: 10.5 * BP - 4.5, after: 6,
    },
    titlepageEnabled: false,
    displayMath: { numberSide: 'right', align: 'center', indent: 25 },
    pageStyle: 'headings',
    twoside: false,
    indentFirst: true,
    fonts: { ...fonts, cjk: 'FandolSong', cjkHei: 'FandolHei', fontset: 'fandol', source: { ...fonts.source, cjk: 'fontset' } },
    classPresent: true,
    classOptionsRaw: 'fontset=fandol',
    unsupportedClassOptions: [],
  });
  assert.deepEqual(typesetProfile('\\documentclass[12pt]{ctexart}'), {
    className: 'article',
    rawClassName: 'ctexart',
    baseClassName: 'article',
    engine: 'xelatex',
    fontSize: css(12),
    titleDateFontSize: css(14.4),
    lineHeight: css(14.5 * 1.3),
    paragraphIndent: css(24),
    pageLayout: {...pageLetter12, footSkip: 30},
    paragraphContext: contextOf(390, 24, 14.5 * 1.3, 'display'),
    classSize: 12,
    classSizeAuthoritative: true,
    headingParameters: headings12,
    abstractLayout: {
      kind: 'quotation', size: 11, baseline: 13.6 * 1.3, parindent: 16.5, margin: 30,
      titleSize: 11, titleBaseline: 13.6 * 1.3, titleAlign: 'center',
      before: 13, titleGap: 6.5, after: 12,
    },
    titlepageEnabled: false,
    displayMath: { numberSide: 'right', align: 'center', indent: 30 },
    pageStyle: 'headings',
    twoside: false,
    indentFirst: true,
    fonts: {...fonts,cjk:'FandolSong',cjkHei:'FandolHei',source:{...fonts.source,cjk:'ctex-default'}},
    classPresent: true,
    classOptionsRaw: '12pt',
    unsupportedClassOptions: [],
  });
  assert.equal(typesetProfile('\\documentclass[11pt]{article}').titleDateFontSize, css(12));
  assert.equal(typesetProfile('\\documentclass[zihao=-4]{ctexart}').titleDateFontSize, '15.0000pt');
  assert.equal(typesetProfile('\\documentclass[zihao=false]{ctexart}').titleDateFontSize, css(12));
});

test('reads fontspec, ctex, linespread and fontsize declarations', () => {
  const profile = typesetProfile([
    '\\documentclass[11pt]{article}',
    '\\usepackage{fontspec}',
    '\\setmainfont[Ligatures=TeX]{Times New Roman}',
    '\\setmonofont{lmmono10-regular.otf}',
    '\\setCJKmainfont[Path=./fonts/]{Noto Serif CJK SC}',
    '\\linespread{1.2}',
  ].join('\n'));
  assert.equal(profile.fonts.serif, 'Times New Roman');
  assert.equal(profile.fonts.mono, 'Latin Modern Mono');
  assert.equal(profile.fonts.cjk, 'Noto Serif CJK SC');
  assert.equal(profile.lineHeight, `${(13.6 * 1.2 * 72 / 72.27).toFixed(4)}pt`);
  assert.equal(profile.engine, 'xelatex');
  assert.equal(typesetProfile('\\documentclass{ctexart}\n\\usepackage[fontset=windows]{ctex}').fonts.cjk, 'SimSun');
  assert.equal(typesetProfile('\\documentclass{ctexart}\n\\usepackage[fontset=windows]{ctex}').fonts.cjkHei, 'SimHei');
  const sized = typesetProfile('\\documentclass{article}\n\\fontsize{12}{15}\\selectfont');
  assert.equal(sized.fontSize, '11.9552pt');
  assert.equal(sized.lineHeight, '14.9440pt');
  assert.equal(sized.engine, 'xelatex');
});

test('reads four font shapes, optical sizes, scale and declaration provenance', () => {
  const profile = typesetProfile([
    '\\documentclass{article}',
    '\\usepackage{fontspec}',
    '\\setmainfont[BoldFont=lmroman10-bold.otf,ItalicFont=lmroman10-italic.otf,BoldItalicFont=lmroman10-bolditalic.otf,Scale=1.2]{lmroman12-regular.otf}',
    '\\setsansfont{lmsans10-regular.otf}',
    '\\setmonofont[Scale=MatchLowercase]{lmmono10-regular.otf}',
    '\\setCJKmainfont[BoldFont=FandolSong-Bold.otf]{FandolSong-Regular.otf}',
  ].join('\n'));
  assert.equal(profile.fonts.serif, 'Latin Modern Roman 12');
  assert.equal(profile.fonts.sans, 'Latin Modern Sans');
  assert.equal(profile.fonts.mono, 'Latin Modern Mono');
  assert.equal(profile.fonts.cjk, 'FandolSong');
  assert.deepEqual(profile.fonts.shapes.serif, {
    bold: 'Latin Modern Roman', italic: 'Latin Modern Roman', boldItalic: 'Latin Modern Roman',
  });
  assert.deepEqual(profile.fonts.shapes.cjk, { bold: 'FandolSong', italic: null, boldItalic: null });
  assert.equal(profile.fonts.scale.serif, 1.2);
  assert.equal(profile.fonts.scale.mono, null);
  assert.deepEqual(profile.fonts.source, {
    serif: 'setmainfont', sans: 'setsansfont', mono: 'setmonofont', cjk: 'setCJKmainfont',
  });
  // No Kerning/Ligatures declaration: the profile keeps the DOM defaults.
  assert.ok(!('latinFeatures' in profile));

  const repeated = typesetProfile('\\documentclass{ctexart}\n\\setCJKmainfont{First}\n\\setCJKmainfont[BoldFont=Second Bold]{Second}');
  assert.equal(repeated.fonts.cjk, 'Second');
  assert.equal(repeated.fonts.cjkBold, 'Second Bold');
  assert.equal(repeated.fonts.cjkHei, 'Second Bold');

  const declared = typesetProfile([
    '\\documentclass{article}',
    '\\defaultfontfeatures{Kerning=Off}',
    '\\setmainfont[Ligatures=NoCommon]{lmroman12-regular.otf}',
  ].join('\n'));
  assert.deepEqual(declared.latinFeatures, { kerning: 'none', ligatures: 'no-common-ligatures' });
  const tex = typesetProfile('\\documentclass{article}\n\\setmainfont[Ligatures=TeX]{lmroman10-regular.otf}');
  assert.ok(!('latinFeatures' in tex));
});

test('derives pdfLaTeX typography profile with font package detection', () => {
  const fonts = emptyFonts();
  // Default pdfLaTeX (no font package) uses Computer Modern fallback
  assert.deepEqual(typesetProfile('\\documentclass{article}', undefined, 'pdflatex'), {
    className: 'article',
    rawClassName: 'article',
    baseClassName: 'article',
    engine: 'pdflatex',
    fontSize: '9.9626pt',
    titleDateFontSize: '11.9552pt',
    lineHeight: '11.9552pt',
    paragraphIndent: '14.9440pt',
    pageLayout: pageLetter10,
    paragraphContext: contextOf(345, 15, 12),
    classSize: 10,
    classSizeAuthoritative: true,
    headingParameters: headings10,
    abstractLayout: {
      kind: 'quotation', size: 9, baseline: 11, parindent: 13.5, margin: 25,
      titleSize: 9, titleBaseline: 11, titleAlign: 'center',
      before: 10, titleGap: 5.5, after: 6,
    },
    titlepageEnabled: false,
    displayMath: { numberSide: 'right', align: 'center', indent: 25 },
    pageStyle: 'plain',
    twoside: false,
    indentFirst: false,
    fonts,
    classPresent: true,
    classOptionsRaw: null,
    unsupportedClassOptions: [],
  });
  // lmodern package detected
  const lmodern = typesetProfile('\\documentclass{article}\n\\usepackage[T1]{fontenc}\n\\usepackage{lmodern}', undefined, 'pdflatex');
  assert.equal(lmodern.fonts.serif, 'Latin Modern Roman');
  assert.equal(lmodern.fonts.mono, 'Latin Modern Mono');
  assert.equal(lmodern.fonts.source.serif, 'package');
  // pdfLaTeX never emits Kerning/Ligatures feature switches.
  assert.ok(!('latinFeatures' in lmodern));
  // mathpazo package detected
  const mathpazo = typesetProfile('\\documentclass{article}\n\\usepackage{mathpazo}', undefined, 'pdflatex');
  assert.equal(mathpazo.fonts.serif, 'Palatino');
  // newtxtext package detected
  const newtx = typesetProfile('\\documentclass{article}\n\\usepackage{newtxtext,newtxmath}', undefined, 'pdflatex');
  assert.equal(newtx.fonts.serif, 'Times New Roman');
  // helvet+courier: helvet fills the sans slot, courier the mono slot
  const hc = typesetProfile('\\documentclass{article}\n\\usepackage{helvet}\n\\usepackage{courier}', undefined, 'pdflatex');
  assert.equal(hc.fonts.serif, null);
  assert.equal(hc.fonts.sans, 'Helvetica');
  assert.equal(hc.fonts.mono, 'Courier');
  // helvet alone no longer poses as a mono font
  const helvet = typesetProfile('\\documentclass{article}\n\\usepackage{helvet}', undefined, 'pdflatex');
  assert.equal(helvet.fonts.sans, 'Helvetica');
  assert.equal(helvet.fonts.mono, null);
});

test('XeLaTeX keeps legacy font packages as literal parameters', () => {
  // 2 encoding + 13 Roman/default + 22 sans/mono + 4 wrapper IDs from the
  // Block 1C audit; options are asserted in their original spelling.
  const cases = [
    ['P006', 'inputenc', 'utf8'],
    ['P022', 'lmodern', null],
    ['P114', 'bookman', null],
    ['P136', 'courier', null],
    ['P179', 'helvet', 'scaled=0.92'],
    ['P197', 'helvet', null],
    ['P206', 'times', null],
    ['P234', 'helvet', 'scaled'],
    ['P239', 'libertine', null],
    ['P321', 'palatino', null],
    ['P366', 'Baskervaldx', 'osf'],
    ['P394', 'charter', null],
    ['P404', 'cochineal', null],
    ['P468', 'helvet', 'scaled=.92'],
    ['P525', 'libertine', 'tt=false'],
    ['P550', 'noto-mono', 'scale=0.85'],
    ['P584', 'tgpagella', null],
    ['P632', 'AlegreyaSans', null],
    ['P666', 'baskervillef', null],
    ['P667', 'bera', null],
    ['P668', 'beramono', null],
    ['P669', 'beramono', 'scaled=.85'],
    ['P735', 'cabin', 'scale=.95,type1'],
    ['P806', 'fourier-otf', null],
    ['P854', 'gillius', 'default'],
    ['P860', 'helvet', 'scaled=.90'],
    ['P861', 'helvet', 'scaled=0.95'],
    ['P902', 'inconsolata', 'varqu,varl,var0'],
    ['P905', 'inputenx', 'utf8'],
    ['P907', 'lato', 'defaultsans'],
    ['P912', 'libertine', 'lf,semibold'],
    ['P913', 'libertinus', null],
    ['P918', 'lucida-otf', 'TT={Scale=MatchLowercase,FakeStretch=0.88}'],
    ['P919', 'luximono', null],
    ['P974', 'plex-otf', 'usefilenames, DefaultFeatures={Ligatures=Common}'],
    ['P992', 'roboto', null],
    ['P1010', 'sourcecodepro', 'scale=0.9'],
    ['P1011', 'sourcesanspro', 'type1,sfdefault,scale=1'],
    ['P1039', 'tgheros', null],
    ['P1077', 'zi4', 'scaled=.98,varqu,varl'],
    ['P1078', 'zi4', 'varqu,varl'],
  ];
  assert.equal(cases.length, 41);
  for (const [id, name, options] of cases) {
    const line = options === null ? `\\usepackage{${name}}` : `\\usepackage[${options}]{${name}}`;
    const preamble = `\\documentclass{article}\n${line}`;
    const record = packageDeclarations(preamble).find(entry => entry.name === name);
    assert.ok(record, `${id}: ${name} is not recorded`);
    assert.equal(record.optionsRaw, options, `${id}: option spelling changed`);
    // None of these packages repaints a browser role under XeLaTeX: lmodern
    // is already the default optical-size stack, the others are Type1 or
    // commercial faces that must never be replaced by a platform font
    // (Times New Roman, Palatino, Courier).
    const fonts = typesetProfile(preamble).fonts;
    assert.equal(fonts.serif, null, `${id}: serif must stay unmapped`);
    assert.equal(fonts.sans, null, `${id}: sans must stay unmapped`);
    assert.equal(fonts.mono, null, `${id}: mono must stay unmapped`);
    assert.equal(fonts.source.serif, null, `${id}: no package provenance may be claimed`);
  }
  // pdfLaTeX-only table entries must not leak into the XeLaTeX profile.
  for (const name of ['mathpazo', 'mathptmx', 'newtxtext', 'newtxmath']) {
    assert.equal(typesetProfile(`\\documentclass{article}\n\\usepackage{${name}}`).fonts.serif, null,
      `${name} must not map a system serif under XeLaTeX`);
  }
  // Braced wrapper options and CRLF preambles survive an unedited export.
  const wrapper = '\\documentclass{article}\n\\usepackage[TT={Scale=MatchLowercase,FakeStretch=0.88}]{lucida-otf}\n\\usepackage[usefilenames, DefaultFeatures={Ligatures=Common}]{plex-otf}';
  assert.equal(exportDocument({ start: wrapper, end: '\\end{document}\n', eol: '\n' }, '', {}), wrapper + '\\end{document}\n');
  const crlf = '\\documentclass{article}\r\n\\usepackage[scaled=.92]{helvet}\r\n';
  assert.equal(exportDocument({ start: crlf, end: '\\end{document}\r\n', eol: '\r\n' }, '', {}), crlf + '\\end{document}\r\n');
});

test('parses CJK bold/italic faces and honours fontset=none', () => {
  const profile = typesetProfile([
    '\\documentclass{ctexart}',
    '\\setCJKmainfont[BoldFont=Noto Serif CJK SC Bold,ItalicFont=Noto Serif CJK SC Italic,BoldItalicFont=Noto Serif CJK SC Bold Italic,AutoFakeBold=2]{Noto Serif CJK SC}',
  ].join('\n'));
  assert.equal(profile.fonts.cjk, 'Noto Serif CJK SC');
  assert.equal(profile.fonts.cjkBold, 'Noto Serif CJK SC Bold');
  assert.equal(profile.fonts.cjkItalic, 'Noto Serif CJK SC Italic');
  assert.equal(profile.fonts.cjkBoldItalic, 'Noto Serif CJK SC Bold Italic');
  assert.equal(profile.fonts.cjkFeatures.AutoFakeBold, '2');
  assert.equal(profile.fonts.cjkHei, 'Noto Serif CJK SC Bold');
  assert.equal(typesetProfile('\\documentclass{ctexart}\n\\usepackage[fontset=none]{ctex}').fonts.cjk, null);
  assert.equal(typesetProfile('\\documentclass{ctexart}\n\\usepackage[fontset=none]{ctex}').fonts.cjkHei, null);
  const user = typesetProfile('\\documentclass{ctexart}\n\\usepackage[fontset=none]{ctex}\n\\setCJKmainfont{Source Han Serif SC}');
  assert.equal(user.fonts.cjk, 'Source Han Serif SC');
  assert.equal(user.fonts.fontset, 'none');
  assert.equal(user.fonts.cjkHei, null);
  assert.equal(typesetProfile('\\documentclass{article}').fonts.cjk, null);
  assert.equal(typesetProfile('\\documentclass{article}').fonts.cjkHei, null);
});

test('a native line moves to the following sheet only from its verified predecessor',()=>{
  const geometry={pageHeight:1000,pageGap:20,marginTop:100,marginBottom:100};
  const line={top:120,height:20,nativePageStart:2};
  const moves=planPagination([{top:100,height:20},line],geometry);
  assert.deepEqual(moves.breaks,[{index:1,space:1000,page:2}]);
  assert.deepEqual(moves.translations,[0,1000]);
  const moved=planPagination([{top:100,height:20,forceBreak:true},line],geometry);
  assert.equal(moved.pageCount,2);
  assert.equal(moved.breaks.length,1);
  const ahead=planPagination([{top:100,height:20},{...line,nativePageStart:3}],geometry);
  assert.equal(ahead.pageCount,1);
});

test('paginates at block boundaries without changing document nodes', () => {
  const plan = planPagination([
    { top: 100, height: 400 },
    { top: 500, height: 350 },
    { top: 850, height: 100 },
    { top: 950, height: 100 },
  ], { pageHeight: 1000, pageGap: 20, marginTop: 100, marginBottom: 100 });
  assert.deepEqual(plan.breaks, [{ index: 2, space: 270, page: 2 }]);
  assert.deepEqual(plan.translations, [0, 0, 270, 270]);
  assert.equal(plan.pageCount, 2);
});

test('a block that cannot move stays put instead of jumping to the next page', () => {
  const geometry = { pageHeight: 1000, pageGap: 20, marginTop: 100, marginBottom: 100 };
  const movable = planPagination([
    { top: 100, height: 700 },
    { top: 800, height: 150 },
    { top: 950, height: 100 },
  ], geometry);
  assert.deepEqual(movable.breaks, [{ index: 1, space: 320, page: 2 }]);
  assert.deepEqual(movable.translations, [0, 320, 320]);

  const fixed = planPagination([
    { top: 100, height: 700 },
    { top: 800, height: 150, canMove: false },
    { top: 950, height: 100 },
  ], geometry);
  assert.deepEqual(fixed.breaks, []);
  // The overflowing block keeps its position; only the following block resumes
  // at the next body top once the page has advanced.
  assert.deepEqual(fixed.translations, [0, 0, 170]);
  assert.equal(fixed.pageCount, 2);
});

test('keeps a heading with the following block when both fit on a fresh page', () => {
  const plan = planPagination([
    { top: 100, height: 700 },
    { top: 800, height: 50, keepWithNext: true },
    { top: 850, height: 100 },
  ], { pageHeight: 1000, pageGap: 20, marginTop: 100, marginBottom: 100 });
  assert.deepEqual(plan.breaks, [{ index: 1, space: 320, page: 2 }]);
  assert.deepEqual(plan.translations, [0, 320, 320]);
  assert.equal(plan.pageCount, 2);
});

test('a heading follows the first line when the next line forces a break', () => {
  const plan = planPagination([
    { top: 100, height: 720 },
    { top: 820, height: 40, keepWithNext: true },
    { top: 860, height: 30, keepWithNext: true },
    { top: 890, height: 30, keepWithPrevious: true },
  ], { pageHeight: 1000, pageGap: 20, marginTop: 100, marginBottom: 100 });
  assert.deepEqual(plan.translations, [0, 300, 300, 300]);
});

test('keeps display math with the paragraph that introduces it', () => {
  const plan = planPagination([
    { top: 100, height: 300 },
    { top: 400, height: 450 },
    { top: 850, height: 80, keepWithPrevious: true },
    { top: 930, height: 100 },
  ], { pageHeight: 1000, pageGap: 20, marginTop: 100, marginBottom: 100 });
  assert.deepEqual(plan.breaks, [{ index: 1, space: 720, page: 2 }]);
  assert.deepEqual(plan.translations, [0, 720, 720, 720]);
  assert.equal(plan.pageCount, 2);
});

test('moves a heading and three-line paragraph together to avoid orphan lines', () => {
  const plan = planPagination([
    { top: 100, height: 690 },
    { top: 790, height: 40, keepWithNext: true },
    { top: 830, height: 30, keepWithNext: true },
    { top: 860, height: 30, keepWithNext: true, keepWithPrevious: true },
    { top: 890, height: 30 },
  ], { pageHeight: 1000, pageGap: 20, marginTop: 100, marginBottom: 100 });
  assert.deepEqual(plan.breaks, [{ index: 1, space: 330, page: 2 }]);
  assert.deepEqual(plan.translations, [0, 330, 330, 330, 330]);
  assert.equal(plan.pageCount, 2);
});

test('splits table rows at page boundaries with a repeated header', () => {
  const rows = Array.from({ length:10 }, (_, index) => ({ top:index * 30, height:30 }));
  const plan = planTableRows(rows, {
    top:50, pageHeight:300, pageGap:20, marginTop:50, marginBottom:50,
    headerHeight:20, repeatHeader:true,
  });
  assert.deepEqual(plan.breaks, [{ row:6, padding:160, headerTop:370 }]);
  assert.equal(plan.extra, 160);
  assert.equal(plan.pageCount, 2);
  assert.equal(planTableRows(rows, {
    top:50, pageHeight:300, pageGap:20, marginTop:50, marginBottom:50,
    headerHeight:20, repeatHeader:false,
  }).breaks[0].padding, 140);
});

test('does not split an oversized editable block', () => {
  const plan = planPagination([
    { top: 100, height: 900 },
  ], { pageHeight: 1000, pageGap: 20, marginTop: 100, marginBottom: 100 });
  assert.deepEqual(plan.breaks, []);
  assert.deepEqual(plan.translations, [0]);
  assert.equal(plan.pageCount, 2);
});

test('wrapfigure narrows the declaration line and only the intersecting lines', () => {
  const wraps = [{ rect: { top: 20, bottom: 80, width: 200 }, side: 'r', forceLineZero: true }];
  const options = { elementTop: 0, lineHeight: 20, baseWidth: 500, wraps, zoom: 1 };
  assert.equal(wrapLineWidthAt(0, options), 290);
  assert.equal(wrapLineWidthAt(2, options), 290);
  assert.equal(wrapLineWidthAt(5, options), 500);
});

test('wrapfigure side gap uses columnsep and overhang', () => {
  const wraps = [{ rect: { top: 20, bottom: 80, width: 200 }, side: 'r', forceLineZero: true, columnsep: 13.333, overhang: 3 }];
  const options = { elementTop: 0, lineHeight: 20, baseWidth: 500, wraps, zoom: 1 };
  assert.ok(Math.abs(wrapLineWidthAt(0, options) - (500 - 200 - 13.333 + 3)) < 1e-9);
});

test('a wrapfigure does not narrow a later paragraph that it does not touch', () => {
  const wraps = [{ rect: { top: 20, bottom: 80, width: 200 }, side: 'r', forceLineZero: false }];
  const options = { elementTop: 0, lineHeight: 20, baseWidth: 500, wraps, zoom: 1 };
  assert.equal(wrapLineWidthAt(0, options), 500);
  assert.equal(wrapLineWidthAt(5, options), 500);
});

test('resolves named size commands the way XeLaTeX does', async () => {
  const { namedFontSizes } = await import('../apps/web/latex/typeset-layout.mjs');
  // ctex scheme=chinese redefines the names from zihao 5 (\Large = -3 = 15.0562pt,
  // verified against LMRoman17 in a real ctexart PDF).
  assert.equal(namedFontSizes(String.raw`\documentclass{ctexart}`).Large, 15.0562);
  assert.equal(namedFontSizes(String.raw`\documentclass{ctexart}`).Huge, 26.0975);
  // an explicit class size option selects the standard size10/11/12.clo tables.
  assert.equal(namedFontSizes(String.raw`\documentclass[10pt]{article}`).Large, 14.4);
  assert.equal(namedFontSizes(String.raw`\documentclass[12pt]{ctexart}`).large, 14.4);
});

test('named sizes expose the baselineskip half and the linespread factor without changing the size map', async () => {
  const { namedFontSizes } = await import('../apps/web/latex/typeset-layout.mjs');
  // The size12.clo \fontsize pairs, verified in the step-3 XeLaTeX run
  // (\small 10.95/13.6, \footnotesize 10/12, \scriptsize 8/9.5).
  const sizes = namedFontSizes(String.raw`\documentclass[12pt]{article}`);
  assert.deepEqual(sizes.baselines, {tiny:7,scriptsize:9.5,footnotesize:12,small:13.6,normalsize:14.5,large:18,Large:22,LARGE:25,huge:30,Huge:30});
  assert.equal(sizes.linespread, 1);
  // Non-enumerable so existing callers keep deep-comparing and serializing the
  // plain name-to-points map.
  assert.ok(!Object.keys(sizes).includes('baselines') && !Object.keys(sizes).includes('linespread'));
  assert.ok(!JSON.stringify(sizes).includes('baselines'));
  // \linespread replaces the stretch \selectfont applies to every baseline
  // (real ctexart: 14.5pt -> 29.0pt and 13.6pt -> 27.20001pt at \linespread{2}).
  const spread = namedFontSizes(String.raw`\documentclass[12pt]{article}` + '\n' + String.raw`\linespread{1.5}`);
  assert.equal(spread.linespread, 1.5);
  assert.equal(spread.baselines.small, 20.4);
  assert.equal(spread.baselines.normalsize, 21.75);
  // ctex zihao baselines are size*6/5 times the chinese-scheme \linespread{1.3}.
  const ctex = namedFontSizes(String.raw`\documentclass{ctexart}`);
  assert.equal(ctex.linespread, 1.3);
  assert.equal(ctex.baselines.normalsize, 16.4414);
  assert.equal(ctex.baselines.small, 14.0926);
});

test('interline extras follow TeX baselineskip and lineskip', async () => {
  const { interlineExtras } = await import('../apps/web/src/typesetting/paragraph-layout.js');
  const pt = 96 / 72.27;
  // \setbox/\typeout on a 12pt ctexart: body hbox H=9.312pt D=2.28pt,
  // {\fontsize{24}{29}\selectfont ...} H=18.6pt D=4.2pt, \lineskip=1pt.
  const lines = [
    { height: 9.312 * pt, depth: 2.28 * pt },
    { height: 18.6 * pt, depth: 4.2 * pt },
    { height: 18.6 * pt, depth: 4.2 * pt },
    { height: 9.312 * pt, depth: 2.28 * pt },
  ];
  const extras = interlineExtras(lines, { lineHeight: 18.85004 * pt, lineskip: 1 * pt, firstDepth: 2.28 * pt });
  const close = (a, b) => Math.abs(a - b) < 0.01;
  assert.ok(close(extras[0], 0));
  assert.ok(close(extras[1], (2.28 + 18.6 + 1) * pt - 18.85004 * pt));
  assert.ok(close(extras[2], (4.2 + 18.6 + 1) * pt - 18.85004 * pt));
  assert.ok(close(extras[3], 0));
});

test('kernel list geometry follows the class size and column mode', () => {
  const ten = listGeometryFor('\\documentclass{article}');
  assert.equal(ten.leftmargins[0], '24.9066pt');
  assert.equal(ten.leftmargins[1], '21.9178pt');
  assert.equal(ten.leftmargins[2], '18.6301pt');
  assert.equal(ten.leftmargins[3], '16.9365pt');
  assert.equal(ten.topsep, '7.9701pt');
  assert.equal(ten.partopsep, '1.9925pt');
  assert.equal(ten.itemsep, '3.9851pt');
  assert.equal(ten.parsep, '3.9851pt');
  assert.equal(ten.labelsep, '4.9813pt');
  const eleven = listGeometryFor('\\documentclass[11pt]{article}');
  assert.equal(eleven.leftmargins[0], '27.2727pt');
  assert.equal(eleven.topsep, '8.9664pt');
  assert.equal(eleven.itemsep, '4.4832pt');
  const twelve = listGeometryFor('\\documentclass[12pt]{article}');
  assert.equal(twelve.leftmargins[0], '29.8879pt');
  assert.equal(twelve.topsep, '9.9626pt');
  assert.equal(twelve.itemsep, '4.9813pt');
  const two = listGeometryFor('\\documentclass[twocolumn]{article}');
  assert.equal(two.leftmargins[0], '19.9253pt');
  assert.equal(two.leftmargins[1], '21.9178pt');
  // KOMA 9pt takes itemsep/parsep 4pt from size9.clo, not article's 3.5pt.
  const komaNine = listGeometryFor('\\documentclass[a4paper,9pt]{scrartcl}');
  assert.equal(komaNine.itemsep, '3.9851pt');
  assert.equal(komaNine.parsep, '3.9851pt');
  assert.equal(listGeometryFor('\\documentclass{minimal}'), null);
});

test('scrextend title keys only exist with extendedfeature=title', () => {
  const enabled = (host, load) => typesetProfile(`\\documentclass{${host}}\n${load}`).titlepageEnabled;
  // P996: without the feature the package changes no title behaviour, even
  // when a titlepage option is spelled out.
  assert.equal(enabled('article', String.raw`\usepackage{scrextend}`), false);
  assert.equal(enabled('article', String.raw`\usepackage[titlepage]{scrextend}`), false);
  // P569: the feature activates KOMA's title keys on the stock host.
  assert.equal(enabled('article', String.raw`\usepackage[extendedfeature=title]{scrextend}`), false);
  assert.equal(enabled('article', String.raw`\usepackage[extendedfeature=title,titlepage]{scrextend}`), true);
  assert.equal(enabled('article', String.raw`\usepackage[extendedfeature=title,titlepage=false]{scrextend}`), false);
  assert.equal(enabled('article', String.raw`\usepackage[extendedfeature=title,firstiscover]{scrextend}`), true);
  // The host class default is kept or overridden, and the class name never
  // becomes a KOMA class.
  assert.equal(enabled('book', String.raw`\usepackage[extendedfeature=title]{scrextend}`), true);
  assert.equal(enabled('book', String.raw`\usepackage[extendedfeature=title,notitlepage]{scrextend}`), false);
  const host = typesetProfile('\\documentclass{book}\n' + String.raw`\usepackage[extendedfeature=title]{scrextend}`);
  assert.equal(host.className, 'book');
  assert.equal(host.baseClassName, 'book');
});
