// Block 1A step 1: lossless class declarations and the ID disposition matrix.
import test from 'node:test';
import assert from 'node:assert/strict';
import {classDeclaration, counterProfile} from '../apps/web/latex/counter-profile.mjs';
import {typesetProfile} from '../apps/web/latex/typeset-layout.mjs';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {importBlocks, serialize} from '../apps/web/src/editor/latex-codec.js';
import {sourceProjection, richSourceChanges} from '../apps/web/src/editor/source-sync.js';
import {writeGlobalColumns} from '../apps/web/latex/columns.mjs';
import {readPageSetup} from '../apps/web/latex/geometry.mjs';

test('XeLaTeX and LuaLaTeX use stock class declaration order for conflicting page options',()=>{
  const options='legalpaper,a4paper,landscape,portrait,twocolumn,onecolumn,twoside,oneside,openany,openright';
  const source='\\documentclass['+options+']{book}';
  for(const engine of ['xelatex','lualatex']){
    const {pageLayout,classOptionsRaw}=typesetProfile(source,undefined,engine);
    assert.equal(classOptionsRaw,options);
    assert.equal(pageLayout.paper,'legal');
    assert.equal(pageLayout.orientation,'landscape');
    assert.equal(pageLayout.twocolumn,true);
    assert.equal(pageLayout.twoside,true);
    assert.equal(counterProfile(source,engine).openRight,false);
    assert.equal(readPageSetup(source,engine).paper,'legal');
    assert.equal(readPageSetup(source,engine).orientation,'landscape');
  }
});

// ID, class, verbatim option slice (null when the corpus line has no [...]),
// and the options the local XeLaTeX profile must leave opaque/Source.
const classRows = [
  ['D002', 'article', null, []],
  ['D005', 'article', 'a4paper', []],
  ['D006', 'article', '11pt', []],
  ['D009', 'article', '12pt', []],
  ['D016', 'article', 'a4paper,12pt', []],
  ['D017', 'book', null, []],
  ['D035', 'article', '11pt,a4paper', []],
  ['D039', 'article', 'a4paper,11pt', []],
  ['D041', 'book', '12pt,letterpaper, openany', []],
  ['D042', 'book', 'a4paper,oneside', []],
  ['D043', 'book', 'headsepline', ['headsepline']],
  ['D050', 'book', '12pt', []],
  ['D055', 'article', 'a4paper,oneside', []],
  ['D059', 'report', 'a4paper,12pt', []],
  ['D064', 'article', '10pt', []],
  ['D065', 'article', '11pt, a4paper', []],
  ['D066', 'book', 'a4paper', []],
  ['D067', 'book', 'twoside', []],
  ['D072', 'minimal', null, []],
  ['D073', 'report', 'a4paper', []],
  ['D086', 'article', '11pt,letterpaper', []],
  ['D087', 'article', '11pt,table,a4paper', ['table']],
  ['D088', 'article', '12pt, letterpaper', []],
  ['D089', 'article', '12pt,draft,a4paper,twoside', []],
  ['D090', 'article', '12pt,letterpaper', []],
  ['D091', 'article', 'a4paper, 10pt, twoside', []],
  ['D092', 'article', 'a4paper,10pt', []],
  ['D093', 'article', 'leqno,12pt', []],
  ['D094', 'article', 'twocolumn', []],
  ['D095', 'article', 'twoside', []],
  ['D096', 'article', 'twoside, 12pt', []],
  ['D097', 'article', 'twoside,11pt', []],
  ['D099', 'book', '12pt,letterpaper', []],
  ['D100', 'book', 'twocolumn', []],
  ['D113', 'report', null, []],
  ['D114', 'report', 'a4paper,BCOR=8.25mm', ['BCOR=8.25mm']],
  ['D115', 'report', 'twoside', []],
  ['D151', 'article', '\\fsc', ['\\fsc']],
  ['D152', 'article', '\\papertype', ['\\papertype']],
  ['D153', 'article', '10pt,a4paper', []],
  ['D154', 'article', '10pt,a4paper,ngerman', ['ngerman']],
  ['D155', 'article', '11pt,twoside', []],
  ['D156', 'article', '12pt,a4paper', []],
  ['D157', 'article', '12pt,a4paper,twocolumn,twoside,draft', []],
  ['D158', 'article', '12pt,a4paper,twoside', []],
  ['D159', 'article', '12pt,letterpaper, onecolumn', []],
  ['D160', 'article', '12pt,lettersize,twoside', ['lettersize']],
  ['D161', 'article', '9pt,letterpaper', ['9pt']],
  ['D162', 'article', 'a4paper, 11pt', []],
  ['D163', 'article', 'a4paper, 12pt', []],
  ['D164', 'article', 'a4paper,10pt,french', ['french']],
  ['D165', 'article', 'a4paper,landscape', []],
  ['D166', 'article', 'a4paper,twocolumn', []],
  ['D167', 'article', 'a5paper', []],
  ['D168', 'article', 'british,american,australian,canadian,newzealand,en-GG,en-JE,en-IM,en-MT,en-IE',
    ['british', 'american', 'australian', 'canadian', 'newzealand', 'en-GG', 'en-JE', 'en-IM', 'en-MT', 'en-IE']],
  ['D169', 'article', 'draft', []],
  ['D170', 'article', 'draft, pdftex, a4paper, 12pt, openbib,', ['pdftex', 'openbib']],
  ['D171', 'article', 'en-GB,en-US,en-AU', ['en-GB', 'en-US', 'en-AU']],
  ['D172', 'article', 'english', ['english']],
  ['D173', 'article', 'english,a4paper,10pt', ['english']],
  ['D174', 'article', 'fleqn', []],
  ['D175', 'article', 'letterpaper', []],
  ['D176', 'article', 'letterpaper, 10pt', []],
  ['D177', 'article', 'ngerman', ['ngerman']],
  ['D178', 'article', 'paper=a4', ['paper=a4']],
  ['D179', 'article', 'spanish', ['spanish']],
  ['D180', 'article', 'titlepage', []],
  ['D181', 'article', 'twocolumn, twoside', []],
  ['D188', 'book', '10pt,letterpaper', []],
  ['D189', 'book', '12pt, a4paper', []],
  ['D190', 'book', '12pt,a4paper', []],
  ['D191', 'book', '12pt,german,makeidx,oneside', ['german', 'makeidx']],
  ['D192', 'book', 'a4paper,10pt', []],
  ['D193', 'book', 'a4paper,12pt', []],
  ['D194', 'book', 'a4paper,12pt,oneside', []],
  ['D195', 'book', 'letter,12pt', ['letter']],
  ['D196', 'book', 'oneside', []],
  ['D210', 'extarticle', '12pt', []],
  ['D211', 'extbook', 'a4paper,8pt,twocolumn', []],
  ['D242', 'report', '10pt,a4paper', []],
  ['D243', 'report', '11pt', []],
  ['D244', 'report', '12pt, a4paper, oneside, fleqn', []],
  ['D245', 'report', 'english', ['english']],
];

const declarationLine = (className, optionsRaw) => optionsRaw === null
  ? `\\documentclass{${className}}`
  : `\\documentclass[${optionsRaw}]{${className}}`;

for (const [id, className, optionsRaw, unsupported] of classRows) {
  for (const eol of ['\r\n', '\n', '\r']) {
    test(`${id} ${className} class parameters stay lossless with ${JSON.stringify(eol)}`, () => {
      const line = declarationLine(className, optionsRaw);
      const source = ['% corpus sample ' + id, '% \\documentclass{book}', line,
        '\\begin{document}', 'Body.', '\\end{document}', ''].join(eol);
      const declaration = classDeclaration(source);
      assert.equal(declaration.present, true, 'present');
      assert.equal(declaration.rawClassName, className, 'class');
      assert.equal(declaration.classOptionsRaw, optionsRaw, 'raw');
      assert.deepEqual(declaration.options,
        optionsRaw === null ? [] : optionsRaw.split(',').map(option => option.trim()).filter(Boolean));
      assert.deepEqual(declaration.unsupportedClassOptions, unsupported);

      const counters = counterProfile(source);
      assert.equal(counters.classPresent, true, 'counter present');
      assert.equal(counters.classOptionsRaw, optionsRaw, 'counter raw');
      assert.deepEqual(counters.unsupportedClassOptions, unsupported);

      const document = parseDocument(source);
      assert.ok(document);
      assert.equal(document.start + document.blocks.join('') + document.end, source);
    });
  }
}

test('D151 and D152 keep their macro tokens byte for byte', () => {
  const fsc = '\\documentclass[\\fsc]{article}';
  const papertype = '\\documentclass[\\papertype]{article}';
  assert.equal(classDeclaration(fsc).classOptionsRaw, '\\fsc');
  assert.deepEqual(classDeclaration(fsc).unsupportedClassOptions, ['\\fsc']);
  assert.equal(classDeclaration(papertype).classOptionsRaw, '\\papertype');
  assert.deepEqual(classDeclaration(papertype).unsupportedClassOptions, ['\\papertype']);
  const source = `${fsc}\r\n${papertype}\r\n\\begin{document}\r\nBody.\r\n\\end{document}\r\n`;
  const document = parseDocument(source);
  assert.equal(document.start + document.blocks.join('') + document.end, source);
  assert.equal(classDeclaration(source).classOptionsRaw, '\\fsc');
});

test('D170 keeps pdftex, openbib and the trailing empty option verbatim', () => {
  const line = '\\documentclass[draft, pdftex, a4paper, 12pt, openbib,]{article}';
  const declaration = classDeclaration(line);
  assert.equal(declaration.classOptionsRaw, 'draft, pdftex, a4paper, 12pt, openbib,');
  assert.deepEqual(declaration.options, ['draft', 'pdftex', 'a4paper', '12pt', 'openbib']);
  assert.deepEqual(declaration.unsupportedClassOptions, ['pdftex', 'openbib']);
  assert.equal(declarationLine('article', declaration.classOptionsRaw), line);
});

test('editing the body never rewrites an opaque class declaration', () => {
  const source = '\\documentclass[draft, pdftex, a4paper, 12pt, openbib,]{article}\r\n'
    + '\\begin{document}\r\nFirst.\r\n\r\nSecond.\r\n\\end{document}';
  const document = {type: 'doc', content: parseDocument(source).blocks.flatMap(importBlocks)};
  const projection = sourceProjection(source, document);
  document.content[0].content[0].text = 'Edited.';
  const edits = richSourceChanges(projection, document);
  assert.ok(edits);
  const actual = edits.toReversed().reduce((text, edit) =>
    text.slice(0, edit.from) + edit.insert + text.slice(edit.to), source);
  assert.equal(actual, source.replace('First.', 'Edited.'));
  assert.ok(actual.includes('\\documentclass[draft, pdftex, a4paper, 12pt, openbib,]{article}'));
});

test('D093/D174/D244 leqno/fleqn only feed the current display layout', () => {
  // leqno moves the number to the left margin; fleqn starts the display at
  // \mathindent = \leftmargini. Both leave the page and paragraph registers.
  const plainArticle = typesetProfile('\\documentclass{article}');
  assert.deepEqual(plainArticle.displayMath, {numberSide: 'right', align: 'center', indent: 25});
  const d174 = typesetProfile('\\documentclass[fleqn]{article}');
  assert.deepEqual(d174.displayMath, {numberSide: 'right', align: 'left', indent: 25});
  assert.deepEqual(d174.pageLayout, plainArticle.pageLayout);
  assert.deepEqual(d174.paragraphContext, plainArticle.paragraphContext);
  const d093 = typesetProfile('\\documentclass[leqno,12pt]{article}');
  assert.deepEqual(d093.displayMath, {numberSide: 'left', align: 'center', indent: 30});
  assert.deepEqual(d093.pageLayout, typesetProfile('\\documentclass[12pt]{article}').pageLayout);
  const d244 = typesetProfile('\\documentclass[12pt, a4paper, oneside, fleqn]{report}');
  assert.deepEqual(d244.displayMath, {numberSide: 'right', align: 'left', indent: 30});
  assert.deepEqual(d244.pageLayout,
    typesetProfile('\\documentclass[12pt, a4paper, oneside]{report}').pageLayout);
  // twocolumn takes \leftmargini 2em of the class normalsize.
  assert.deepEqual(typesetProfile('\\documentclass[twocolumn,fleqn]{article}').displayMath,
    {numberSide: 'right', align: 'left', indent: 20});
  const eleven = typesetProfile('\\documentclass[11pt,fleqn]{article}').displayMath;
  assert.ok(Math.abs(eleven.indent - 27.375) < 1e-9);
  // minimal declares no math options and an unknown class is not trusted.
  assert.equal(typesetProfile('\\documentclass[fleqn]{minimal}').displayMath, null);
  assert.deepEqual(typesetProfile('\\documentclass[fleqn]{minimal}').unsupportedClassOptions, ['fleqn']);
  assert.equal(typesetProfile('\\documentclass[fleqn]{foobar}').displayMath, null);
  assert.equal(typesetProfile('\\documentclass[9pt,fleqn]{article}').displayMath, null);
});

test('opaque paper spellings keep the class default, never a mapping', () => {
  // D160/D178/D195: the unknown spelling is ignored exactly like XeLaTeX
  // ignores it; the profile equals the same class without the spelling and
  // the option stays reported. No fallback poses as support for it.
  for (const [source, base, option] of [
    ['\\documentclass[12pt,lettersize,twoside]{article}', '\\documentclass[12pt,twoside]{article}', 'lettersize'],
    ['\\documentclass[paper=a4]{article}', '\\documentclass{article}', 'paper=a4'],
    ['\\documentclass[letter,12pt]{book}', '\\documentclass[12pt]{book}', 'letter'],
  ]) {
    const profile = typesetProfile(source);
    assert.deepEqual(profile.unsupportedClassOptions, [option], source);
    assert.deepEqual(profile.pageLayout, typesetProfile(base).pageLayout, source);
    assert.deepEqual(profile.displayMath, typesetProfile(base).displayMath, source);
    assert.equal(writeGlobalColumns(source, 1), source, source);
  }
  // D161: 9pt keeps the 10pt display fallback marked non-authoritative and
  // never borrows the extsizes 9pt page table.
  const nine = typesetProfile('\\documentclass[9pt,letterpaper]{article}');
  assert.equal(nine.classSize, 10);
  assert.equal(nine.classSizeAuthoritative, false);
  assert.equal(nine.displayMath, null);
  assert.deepEqual(nine.unsupportedClassOptions, ['9pt']);
  assert.equal(nine.pageLayout.textWidth, 345);
  assert.notEqual(nine.pageLayout.textWidth,
    typesetProfile('\\documentclass[9pt]{extarticle}').pageLayout.textWidth);
});

test('opaque package/macro options are never mapped onto page parameters', () => {
  // D043/D087/D114/D151/D152: the unknown spelling contributes nothing; the
  // rest of the declaration keeps serving the current paragraph.
  for (const [source, base, option] of [
    ['\\documentclass[headsepline]{book}', '\\documentclass{book}', 'headsepline'],
    ['\\documentclass[11pt,table,a4paper]{article}', '\\documentclass[11pt,a4paper]{article}', 'table'],
    ['\\documentclass[a4paper,BCOR=8.25mm]{report}', '\\documentclass[a4paper]{report}', 'BCOR=8.25mm'],
    ['\\documentclass[\\fsc]{article}', '\\documentclass{article}', '\\fsc'],
    ['\\documentclass[\\papertype]{article}', '\\documentclass{article}', '\\papertype'],
  ]) {
    const profile = typesetProfile(source);
    assert.deepEqual(profile.unsupportedClassOptions, [option], source);
    assert.deepEqual(profile.pageLayout, typesetProfile(base).pageLayout, source);
    assert.equal(profile.classOptionsRaw,
      /\[([^\]]*)\]/.exec(source)[1], source);
  }
  // D170: a4paper and 12pt still apply beside pdftex/openbib and the empty
  // trailing option, which stay in the raw slice only.
  const d170 = typesetProfile('\\documentclass[draft, pdftex, a4paper, 12pt, openbib,]{article}');
  assert.equal(d170.pageLayout.paper, 'a4');
  assert.equal(d170.classSize, 12);
  assert.deepEqual(d170.unsupportedClassOptions, ['pdftex', 'openbib']);
  assert.equal(d170.classOptionsRaw, 'draft, pdftex, a4paper, 12pt, openbib,');
});

test('language options keep source order and are never normalized', () => {
  const raw = 'british,american,australian,canadian,newzealand,en-GG,en-JE,en-IM,en-MT,en-IE';
  const source = `\\documentclass[${raw}]{article}`;
  const declaration = classDeclaration(source);
  assert.equal(declaration.classOptionsRaw, raw);
  assert.deepEqual(declaration.options, raw.split(','));
  assert.deepEqual(declaration.unsupportedClassOptions, raw.split(','));
  assert.equal(writeGlobalColumns(source, 1), source);
  const profile = typesetProfile(source);
  assert.deepEqual(profile.pageLayout, typesetProfile('\\documentclass{article}').pageLayout);
  assert.equal(profile.displayMath.align, 'center');
  // D171: regional spellings keep their order and add nothing to the page.
  const regional = 'en-GB,en-US,en-AU';
  const d171 = typesetProfile(`\\documentclass[${regional}]{article}`);
  assert.equal(d171.classOptionsRaw, regional);
  assert.deepEqual(d171.unsupportedClassOptions, regional.split(','));
  assert.deepEqual(d171.pageLayout, typesetProfile('\\documentclass{article}').pageLayout);
  // D173: english beside valid a4paper/10pt stays raw; the valid options act.
  const d173 = typesetProfile('\\documentclass[english,a4paper,10pt]{article}');
  assert.equal(d173.classOptionsRaw, 'english,a4paper,10pt');
  assert.deepEqual(d173.unsupportedClassOptions, ['english']);
  assert.deepEqual(d173.pageLayout, typesetProfile('\\documentclass[a4paper,10pt]{article}').pageLayout);
  // D169: draft alone is a known option and changes no local parameter.
  const d169 = typesetProfile('\\documentclass[draft]{article}');
  assert.deepEqual(d169.unsupportedClassOptions, []);
  assert.deepEqual(d169.pageLayout, typesetProfile('\\documentclass{article}').pageLayout);
});

test('editing beside a Raw complex environment never rewrites its bytes', () => {
  const body = '\\begin{titlingpage}\r\n\\centering TITLE $x$\r\n\\end{titlingpage}';
  const source = `\\documentclass{article}\r\n\\begin{document}\r\nBefore.\r\n\r\n${body}\r\n\r\nAfter.\r\n\\end{document}\r\n`;
  const content = parseDocument(source).blocks
    .flatMap(block => importBlocks(block, {documentClass: 'article'}));
  const document = {type: 'doc', content};
  assert.deepEqual(content.map(node => node.type), ['paragraph', 'raw', 'paragraph']);
  const projection = sourceProjection(source, document);
  const raw = projection.blocks.find(block => block.raw.includes('titlingpage'));
  assert.equal(raw.editable, false);
  document.content[2].content[0].text = 'Edited.';
  const edits = richSourceChanges(projection, document);
  assert.ok(edits);
  assert.ok(edits.every(edit => edit.from >= projection.blocks[2].from));
  const actual = edits.toReversed().reduce((text, edit) =>
    text.slice(0, edit.from) + edit.insert + text.slice(edit.to), source);
  assert.equal(actual, source.replace('After.', 'Edited.'));
  assert.ok(actual.includes(body));
});

test('step-8 matrix: all 83 D rows resolve through typesetProfile', () => {
  // Expectations are derived here from the class name and the raw option text
  // only, so this doubles as the step-1 ID -> profile traceability matrix.
  const CLASS_GROUP = {article: 'standard', report: 'standard', book: 'standard', minimal: 'minimal',
    extarticle: 'ext', extbook: 'ext'};
  const CLASS_SIZES = {standard: [10, 11, 12], ext: [8, 9, 10, 11, 12, 14, 17, 20], minimal: []};
  const NORMAL_SIZE = {8: 8, 9: 9, 10: 10, 11: 10.95, 12: 12, 14: 14.4, 17: 17.28, 20: 20.74};
  assert.equal(classRows.length, 83);
  assert.equal(new Set(classRows.map(row => row[0])).size, 83);
  for (const [id, className, optionsRaw, unsupported] of classRows) {
    const options = optionsRaw === null ? [] : optionsRaw.split(',').map(value => value.trim()).filter(Boolean);
    const group = CLASS_GROUP[className];
    const sizeOptions = options.map(value => /^\d+(?:\.\d+)?pt$/.test(value) ? Number.parseFloat(value) : null)
      .filter(value => value !== null);
    const legalSizes = sizeOptions.filter(size => CLASS_SIZES[group].includes(size));
    const classSize = legalSizes.length ? legalSizes.at(-1) : 10;
    const authoritative = !(legalSizes.length === 0 && sizeOptions.length > 0);
    const minimal = className === 'minimal';
    const twocolumn = options.filter(value => /^(?:onecolumn|twocolumn)$/.test(value)).at(-1) === 'twocolumn';
    const sideOption = options.filter(value => /^(?:oneside|twoside)$/.test(value)).at(-1);
    const twoside = sideOption ? sideOption === 'twoside' : className === 'book' || className === 'extbook';
    const paperOption = options.filter(value => /^(?:a4|a5|letter)paper$/.test(value)).at(-1);
    const orientation = options.filter(value => /^(?:landscape|portrait)$/.test(value)).at(-1);
    const profile = typesetProfile(declarationLine(className, optionsRaw));
    assert.equal(profile.rawClassName, className, id);
    assert.equal(profile.classSize, classSize, id);
    assert.equal(profile.classSizeAuthoritative, authoritative, id);
    assert.deepEqual(profile.unsupportedClassOptions, unsupported, id);
    assert.equal(profile.paragraphContext.frame, authoritative ? 'class' : 'display', id);
    assert.equal(profile.pageLayout.paper,
      minimal ? null : paperOption ? paperOption.replace('paper', '') : 'letter', id);
    assert.equal(profile.pageLayout.orientation,
      minimal ? null : orientation === 'landscape' ? 'landscape' : 'portrait', id);
    assert.equal(profile.pageLayout.twocolumn, minimal ? false : twocolumn, id);
    assert.equal(profile.pageLayout.twoside, minimal ? false : twoside, id);
    // leqno/fleqn only feed the current display; minimal and non-authoritative
    // rows keep the display fallback instead of claiming class math state.
    assert.deepEqual(profile.displayMath, authoritative && !minimal ? {
      numberSide: options.includes('leqno') ? 'left' : 'right',
      align: options.includes('fleqn') ? 'left' : 'center',
      indent: NORMAL_SIZE[classSize] * (twocolumn && !minimal ? 2 : 2.5),
    } : null, id);
    // The standard abstract exists only in article/report/extarticle.
    if (!authoritative || !['article', 'report', 'extarticle'].includes(className)) {
      assert.equal(profile.abstractLayout, null, id);
    } else {
      const option = options.filter(value => /^(?:titlepage|notitlepage)$/.test(value)).at(-1) ?? null;
      const titlepage = option === 'titlepage' || (option === null && className === 'report');
      assert.equal(profile.abstractLayout.kind,
        titlepage ? 'titlepage' : twocolumn ? 'section' : 'quotation', id);
    }
    // Chapter boxes exist only in the chaptered classes; book starts headings
    // (extbook's default page style is recorded as a known finding, not here).
    if (minimal) {
      assert.equal(profile.headingParameters, null, id);
    } else {
      assert.ok(profile.headingParameters, id);
      assert.equal('chapter' in profile.headingParameters,
        ['report', 'book', 'extbook'].includes(className), id);
    }
    if (className === 'book') assert.equal(profile.pageStyle, 'headings', id);
    else if (className !== 'extbook') assert.equal(profile.pageStyle, 'plain', id);
  }
});

test('a missing class declaration is reported, not invented', () => {
  const source = '\\begin{document}\r\nBody.\r\n\\end{document}\r\n';
  const declaration = classDeclaration(source);
  assert.equal(declaration.present, false);
  assert.equal(declaration.className, null);
  assert.equal(declaration.rawClassName, null);
  assert.equal(declaration.classOptionsRaw, null);
  assert.deepEqual(declaration.unsupportedClassOptions, []);
  const counters = counterProfile(source);
  assert.equal(counters.classPresent, false);
  assert.equal(counters.className, 'article');
  const profile = typesetProfile(source);
  assert.equal(profile.classPresent, false);
  assert.equal(profile.rawClassName, 'article');
  assert.equal(profile.classOptionsRaw, null);
  assert.deepEqual(profile.unsupportedClassOptions, []);
  const document = parseDocument(source);
  assert.equal(document.start + document.blocks.join('') + document.end, source);
});

test('typesetProfile carries the same raw slice and diagnostics', () => {
  for (const [id, className, optionsRaw, unsupported] of classRows) {
    if (!['D002', 'D064', 'D072', 'D151', 'D170', 'D210', 'D211', 'D245'].includes(id)) continue;
    const profile = typesetProfile(declarationLine(className, optionsRaw));
    assert.equal(profile.classPresent, true);
    assert.equal(profile.classOptionsRaw, optionsRaw);
    assert.deepEqual(profile.unsupportedClassOptions, unsupported);
  }
});

test('minimal declares no option, so every option stays opaque', () => {
  const declaration = classDeclaration('\\documentclass[10pt,a4paper]{minimal}');
  assert.equal(declaration.rawClassName, 'minimal');
  assert.deepEqual(declaration.unsupportedClassOptions, ['10pt', 'a4paper']);
  const counters = counterProfile('\\documentclass[10pt,a4paper]{minimal}');
  assert.equal(counters.className, 'minimal');
  assert.equal(counters.chapters, false);
});

const environment = body => `\\begin{document}\r\nBefore.\r\n\r\n${body}\r\n\r\nAfter.\r\n\\end{document}\r\n`;
const wrap = (className, body) => `\\documentclass{${className}}\r\n${environment(body)}`;

test('E019 keeps the document boundary and normal paragraphs flat', () => {
  const source = wrap('article', 'Plain $x+1$ paragraph.');
  const document = parseDocument(source);
  assert.equal(document.start + document.blocks.join('') + document.end, source);
  const nodes = document.blocks.flatMap(importBlocks);
  assert.deepEqual(nodes.map(node => node.type), ['paragraph', 'paragraph', 'paragraph']);
  assert.equal(serialize(nodes[1]).trim(), 'Plain $x+1$ paragraph.');
});

test('E078 imports abstract only in classes that define it', () => {
  const abstract = '\\begin{abstract}\r\nSimple $x$ text.\r\n\\end{abstract}';
  for (const className of ['article', 'report', 'extarticle', 'ctexart']) {
    const nodes = importBlocks(abstract, {documentClass: className});
    assert.equal(nodes.length, 1);
    assert.equal(nodes[0].type, 'blockquote');
    assert.equal(nodes[0].attrs.latexEnvironment, 'abstract');
    assert.equal(serialize(nodes[0]), abstract);
  }
  // The classless import used by project regions keeps the legacy capability.
  const legacy = importBlocks(abstract);
  assert.equal(legacy.length, 1);
  assert.equal(legacy[0].type, 'blockquote');
  assert.equal(serialize(legacy[0]), abstract);
  // book/extbook/minimal define no abstract: source stays Raw, byte for byte.
  for (const className of ['book', 'extbook', 'minimal']) {
    const nodes = importBlocks(abstract, {documentClass: className});
    assert.equal(nodes.length, 1);
    assert.equal(nodes[0].type, 'raw');
    assert.equal(serialize(nodes[0]), abstract);
    const source = parseDocument(wrap(className, abstract));
    const content = source.blocks.flatMap(block => importBlocks(block, {documentClass: className}));
    assert.equal(content[1].type, 'raw');
    assert.equal(serialize(content[1]), abstract);
    assert.equal(source.start + source.blocks.join('') + source.end, wrap(className, abstract));
  }
});

test('E078 abstract layout follows class, D180 and column options', () => {
  const article = typesetProfile('\\documentclass{article}').abstractLayout;
  assert.equal(article.kind, 'quotation');
  assert.equal(article.margin, 25);
  assert.equal(article.parindent, 13.5);
  const d180 = typesetProfile('\\documentclass[titlepage]{article}').abstractLayout;
  assert.equal(d180.kind, 'titlepage');
  assert.equal(d180.margin, 0);
  assert.equal(d180.parindent, 15);
  assert.equal(d180.before, 10);
  // notitlepage is declared after titlepage in the stock classes.
  assert.equal(typesetProfile('\\documentclass[titlepage,notitlepage]{article}').abstractLayout.kind, 'quotation');
  assert.equal(typesetProfile('\\documentclass[notitlepage,titlepage]{article}').abstractLayout.kind, 'quotation');
  // report defaults to the titlepage branch; notitlepage gives quotation.
  assert.equal(typesetProfile('\\documentclass{report}').abstractLayout.kind, 'titlepage');
  assert.equal(typesetProfile('\\documentclass[notitlepage]{report}').abstractLayout.kind, 'quotation');
  // twocolumn uses \section* instead of the \small quotation.
  const twocolumn = typesetProfile('\\documentclass[twocolumn]{article}').abstractLayout;
  assert.equal(twocolumn.kind, 'section');
  assert.equal(twocolumn.margin, 0);
  assert.equal(twocolumn.parindent, 10);
  assert.equal(twocolumn.titleAlign, 'left');
  assert.ok(Math.abs(twocolumn.before - 3.5 * 0.431 * 10) < 1e-9);
  // extarticle follows article; book/extbook/minimal define no abstract.
  assert.equal(typesetProfile('\\documentclass[8pt]{extarticle}').abstractLayout.kind, 'quotation');
  assert.equal(typesetProfile('\\documentclass{extarticle}').abstractLayout.size, 9);
  for (const className of ['book', 'extbook', 'minimal']) {
    assert.equal(typesetProfile(`\\documentclass{${className}}`).abstractLayout, null);
  }
});

test('E258 imports titlepage in the five non-minimal classes only', () => {
  const source = '\\begin{titlepage}\r\n\\noindent Text $x$ with \\textbf{bold} and \\textit{italic}.\r\n\\end{titlepage}';
  for (const className of ['article', 'report', 'book', 'extarticle', 'extbook', 'ctexart']) {
    const nodes = importBlocks(source, {documentClass: className});
    assert.equal(nodes.length, 1);
    assert.equal(nodes[0].type, 'blockquote');
    assert.equal(nodes[0].attrs.latexEnvironment, 'titlepage');
    assert.equal(serialize(nodes[0]), source);
  }
  // minimal, unknown and classless imports keep the opaque source.
  for (const options of [{documentClass: 'minimal'}, {documentClass: 'fooclass'}, undefined]) {
    const nodes = importBlocks(source, options);
    assert.equal(nodes.length, 1);
    assert.equal(nodes[0].type, 'raw');
    assert.equal(serialize(nodes[0]), source);
  }
});

test('E258 empty titlepage and leading comments survive round-trips', () => {
  for (const className of ['article', 'book']) {
    for (const body of ['', '\r\n', '% author block\r\n\\noindent Text.']) {
      const source = `\\begin{titlepage}${body}\\end{titlepage}`;
      const nodes = importBlocks(source, {documentClass: className});
      assert.equal(nodes.length, 1);
      assert.equal(nodes[0].type, 'blockquote');
      assert.equal(serialize(nodes[0]), source);
    }
  }
});

test('E258 unsafe titlepage commands stay protected and byte-identical', () => {
  const source = '\\begin{titlepage}\r\n\\unknownmacro{x} and \\textbf{fine}\r\n\\end{titlepage}';
  const nodes = importBlocks(source, {documentClass: 'article'});
  assert.equal(nodes.length, 1);
  assert.equal(nodes[0].type, 'blockquote');
  assert.ok(nodes[0].attrs.environmentSource.parts.some(part => part.protected));
  assert.equal(serialize(nodes[0]), source);
});

test('E258 editing a safe titlepage paragraph changes only the target source', () => {
  const body = '\\begin{titlepage}\r\n\\noindent Body $x^2$ with \\textbf{bold}.\r\n\r\nSecond paragraph.\r\n\\end{titlepage}';
  const source = wrap('article', body);
  const document = {
    type: 'doc',
    content: parseDocument(source).blocks.flatMap(block => importBlocks(block, {documentClass: 'article'})),
  };
  const projection = sourceProjection(source, document);
  const container = document.content.find(node => node.type === 'blockquote');
  assert.ok(container);
  assert.equal(container.attrs.latexEnvironment, 'titlepage');
  const first = container.content[0];
  first.content[0].text = 'Edited ';
  const edits = richSourceChanges(projection, document);
  assert.ok(edits);
  const actual = edits.toReversed().reduce((text, edit) =>
    text.slice(0, edit.from) + edit.insert + text.slice(edit.to), source);
  assert.equal(actual, source.replace('Body ', 'Edited '));
});

test('E258 leading vspace stays in source and \\noindent styles the paragraph', () => {
  const body = '\\begin{titlepage}\r\n\\begin{center}Title\\end{center}\r\n\\vspace{1.5em}\r\n\\noindent Body text with $x$.\r\n\\end{titlepage}';
  const source = wrap('article', body);
  const document = {
    type: 'doc',
    content: parseDocument(source).blocks.flatMap(block => importBlocks(block, {documentClass: 'article'})),
  };
  const projection = sourceProjection(source, document);
  const container = document.content.find(node => node.type === 'blockquote');
  assert.equal(container.attrs.latexEnvironment, 'titlepage');
  const paragraph = container.content.find(node => node.type === 'paragraph');
  // The leading \vspace sits in the source gap; the paragraph itself is
  // canonical and keeps \noindent as an indent=false attribute.
  assert.equal(paragraph.attrs?.indent, false);
  paragraph.content[0].text = paragraph.content[0].text.replace('Body', 'Edited');
  const edits = richSourceChanges(projection, document);
  assert.ok(edits);
  const actual = edits.toReversed().reduce((text, edit) =>
    text.slice(0, edit.from) + edit.insert + text.slice(edit.to), source);
  assert.equal(actual, source.replace('Body', 'Edited'));
  assert.ok(actual.includes('\\vspace{1.5em}\r\n\\noindent Edited text'));
});

for (const [id, name] of [
  ['E390', 'titlingpage'],
  ['E451', 'appendices'],
  ['E503', 'appendix'],
  ['E520', 'frontmatter'],
  ['E758', 'onecolabstract'],
]) {
  test(`${id} ${name} stays a single opaque Source node`, () => {
    const body = `\\begin{${name}}\r\nText $x$.\r\n\\end{${name}}`;
    const nodes = importBlocks(body);
    assert.equal(nodes.length, 1);
    assert.equal(nodes[0].type, 'raw');
    assert.equal(serialize(nodes[0]), body);
    const source = wrap('article', body);
    const document = parseDocument(source);
    assert.equal(document.start + document.blocks.join('') + document.end, source);
  });
}
