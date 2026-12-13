import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';

import {parseDocument} from '../apps/web/latex/document.mjs';
import {exportDocument, paragraphPackageConfiguration} from '../apps/web/latex/packages.mjs';
import {
  listGeometryFor, namedFontSizes, setspaceBaseline, typesetProfile,
} from '../apps/web/latex/typeset-layout.mjs';
import {paragraphParameters} from '../apps/web/src/typesetting/paragraph-parameters.mjs';
import {paragraphHasIndent} from '../apps/web/src/editor/paragraph-format.js';
import {importBlocks} from '../apps/web/src/editor/latex-codec.js';
import {richSourceChanges, sourceProjection} from '../apps/web/src/editor/source-sync.js';

const FIXTURES = resolve('tests/fixtures/xelatex-2c');
const fixture = name => readFileSync(join(FIXTURES, name), 'utf8');
const TEX_TO_PDF = 72 / 72.27;
const CSS_TO_TEX = 72.27 / 72;
const PX_PER_TEX = 96 / 72.27;
const near = (actual, expected, tolerance = 0.02) =>
  Math.abs(Number.parseFloat(actual) - expected) <= tolerance;
const profileFor = source => typesetProfile(source);

// ---------------------------------------------------------------------------
// Package options.

test('the four paragraph-spacing packages keep their exact options', () => {
  const config = paragraphPackageConfiguration([
    '\\documentclass{article}',
    '\\usepackage[indent,skip=3pt plus 1pt minus 1pt]{parskip}',
    '\\usepackage[onehalfspacing,nodisplayskipstretch]{setspace}',
    '\\usepackage{indentfirst}',
    '\\usepackage{leading}',
  ].join('\n'));
  assert.equal(config.parskip.loaded, true);
  assert.equal(config.parskip.indent.present, true);
  assert.equal(config.parskip.indent.value, null);
  assert.equal(config.parskip.skip.value, '3pt plus 1pt minus 1pt');
  assert.notEqual(config.parskip.skip.value, '4pt');
  assert.equal(config.parskip.parfill.present, false);
  assert.equal(config.setspace.loaded, true);
  assert.equal(config.setspace.spacing, 'onehalfspacing');
  assert.equal(config.setspace.nodisplayskipstretch, true);
  assert.equal(config.indentfirst, true);
  assert.equal(config.leading, true);

  const parfill = paragraphPackageConfiguration(
    '\\documentclass{article}\n\\usepackage[parfill]{parskip}\n');
  assert.equal(parfill.parskip.parfill.present, true);
  assert.equal(parfill.parskip.parfill.value, null);
  const plain = paragraphPackageConfiguration(
    '\\documentclass{article}\n\\usepackage{parskip}\n');
  assert.equal(plain.parskip.parfill.present, false);
  assert.equal(plain.parskip.indent.present, false);
  assert.equal(plain.setspace.loaded, false);
});

// ---------------------------------------------------------------------------
// Profile geometry.

test('plain parskip removes the indent and rewrites list glue', () => {
  const plain = profileFor('\\documentclass{article}');
  assert.equal(plain.parskipPx, 0);
  assert.equal(plain.parskipList, false);
  assert.equal(plain.parskip, '0pt');

  const source = '\\documentclass{article}\n\\usepackage{parskip}';
  const profile = profileFor(source);
  assert.equal(profile.paragraphIndent, '0.0000pt');
  assert.equal(profile.parskipList, true);
  assert.ok(near(profile.parskipPx, 6 * PX_PER_TEX, 1e-6));
  assert.ok(near(profile.parskipTocPx, 0, 1e-6));

  const geometry = listGeometryFor(source);
  assert.equal(geometry.depths[0].topsep, 0);
  assert.equal(geometry.depths[0].itemsep, 0);
  assert.equal(geometry.depths[0].partopsep, 0);
  assert.ok(near(geometry.depths[0].parsep, profile.parskipPx, 1e-6));
  assert.equal(geometry.depths[1].topsep, 0);
  assert.equal(geometry.depths[2].itemsep, 0);
  assert.equal(geometry.description.topsep, 0);
  assert.ok(near(geometry.description.parsep, profile.parskipPx, 1e-6));
  // \@listiv and deeper keep the class topsep (2 TeX pt) but the package's
  // global \partopsep=0 still applies there.
  assert.ok(near(geometry.depths[3].topsep, 2 * PX_PER_TEX, 1e-6));
  assert.equal(geometry.depths[3].partopsep, 0);
  assert.equal(geometry.topsep, '0pt');
  assert.equal(geometry.parsep, profile.parskipPx.toFixed(4) + 'px');
});

test('parfill changes only \\parfillskip to 30pt plus 1fil', () => {
  const parfill = profileFor(
    '\\documentclass{article}\n\\usepackage[parfill]{parskip}');
  assert.ok(near(parfill.parfillskip.width, 30 * PX_PER_TEX, 1e-6));
  const plain = profileFor(
    '\\documentclass{article}\n\\usepackage{parskip}');
  assert.equal(plain.parfillskip.width, 0);

  const params = paragraphParameters(
    '\\documentclass{article}\n\\usepackage[parfill]{parskip}', null, true);
  assert.equal(params.parfillskip.width, '30pt');
  assert.equal(params.parfillskip.stretch, '1fil');
  const kernel = paragraphParameters('\\documentclass{article}', null, true);
  assert.equal(kernel.parfillskip.width, '0pt');
});

test('P554 keeps the class indent and the exact three-point glue', () => {
  const source = '\\documentclass[11pt]{article}\n' +
    '\\usepackage[indent,skip=3pt plus 1pt minus 1pt]{parskip}';
  const profile = profileFor(source);
  // 17 TeX pt converted to CSS points.
  assert.ok(near(profile.paragraphIndent, 17 * TEX_TO_PDF, 1e-4));
  assert.ok(near(profile.parskipPx, 3 * PX_PER_TEX, 1e-6));
  assert.ok(!near(profile.parskipPx, 4 * PX_PER_TEX, 0.1), '4pt is the old normalization');
  assert.equal(profile.parfillskip.width, 0);
  const geometry = listGeometryFor(source);
  assert.ok(near(geometry.depths[0].parsep, profile.parskipPx, 1e-6));

  const ctex = profileFor(
    '\\documentclass[11pt]{ctexart}\n\\usepackage[indent]{parskip}');
  assert.ok(Number.parseFloat(ctex.paragraphIndent) > 0,
    'a bare indent keeps the ctex paragraph indent');
});

test('indentfirst and ctex after-indent apply only after a heading', () => {
  assert.equal(profileFor('\\documentclass{article}').indentFirst, false);
  assert.equal(profileFor(
    '\\documentclass{article}\n\\usepackage{indentfirst}').indentFirst, true);
  assert.equal(profileFor('\\documentclass{ctexart}').indentFirst, true);

  const paragraph = {type: {name: 'paragraph'}, attrs: {}};
  const heading = {type: {name: 'heading'}, attrs: {command: 'section'}};
  const editor = preamble => {
    const parent = {child: index => index === 0 ? heading : paragraph};
    return {
      state: {
        doc: {attrs: {layoutPreamble: preamble}},
        selection: {$from: {
          parent: paragraph, depth: 1, node: () => parent, index: () => 1,
        }},
      },
    };
  };
  assert.equal(paragraphHasIndent(editor('\\documentclass{article}')), false);
  assert.equal(paragraphHasIndent(editor(
    '\\documentclass{article}\n\\usepackage{indentfirst}')), true);
  assert.equal(paragraphHasIndent(editor('\\documentclass{ctexart}')), true);

  const afterBody = preamble => {
    const parent = {child: () => paragraph};
    return {
      state: {
        doc: {attrs: {layoutPreamble: preamble}},
        selection: {$from: {parent: paragraph, depth: 1, node: () => parent, index: () => 1}},
      },
    };
  };
  assert.equal(paragraphHasIndent(afterBody('\\documentclass{article}')), true,
    'a paragraph after ordinary body text keeps its indent');
});

test('setspace uses the package point-size factors, not CSS 1.5', () => {
  const cases = [[10, 1.25, 12], [11, 1.213, 13.6], [12, 1.241, 14.5]];
  for (const [size, factor, baseline] of cases) {
    const packageOption = profileFor(
      `\\documentclass[${size}pt]{article}\n\\usepackage[onehalfspacing]{setspace}`);
    const command = profileFor(
      `\\documentclass[${size}pt]{article}\n\\usepackage{setspace}\n\\onehalfspacing`);
    const expected = baseline * factor * TEX_TO_PDF;
    assert.ok(near(packageOption.lineHeight, expected, 0.01), `${size}pt option`);
    assert.ok(near(command.lineHeight, expected, 0.01), `${size}pt command`);
    assert.notEqual(Number.parseFloat(packageOption.lineHeight),
      Number.parseFloat(packageOption.fontSize) * 1.5, `${size}pt is not CSS 1.5`);
  }
  const double = profileFor(
    '\\documentclass[10pt]{article}\n\\usepackage[doublespacing]{setspace}');
  assert.ok(near(double.lineHeight, 12 * 1.667 * TEX_TO_PDF, 0.01));

  const nodisplay = profileFor(
    '\\documentclass{article}\n\\usepackage[onehalfspacing,nodisplayskipstretch]{setspace}');
  const stretched = profileFor(
    '\\documentclass{article}\n\\usepackage[onehalfspacing]{setspace}');
  assert.equal(nodisplay.displayStretch, 1);
  assert.ok(near(stretched.displayStretch, 1.25, 1e-6));

  const local = setspaceBaseline(
    '\\documentclass{article}\n\\usepackage[onehalfspacing]{setspace}',
    stretched, 2);
  assert.ok(near(local, 12 * 2 * TEX_TO_PDF, 0.01),
    'a local spacing environment starts from the unspaced class baseline');
});

test('leading sets an absolute baselineskip distinct from linespread', () => {
  const leading = profileFor(
    '\\documentclass{article}\n\\usepackage{leading}\n\\leading{15pt}');
  assert.ok(near(leading.lineHeight, 15 * TEX_TO_PDF, 0.01));
  const spread = profileFor(
    '\\documentclass{article}\n\\linespread{1.25}');
  assert.equal(leading.lineHeight, spread.lineHeight);
  const sizes = namedFontSizes(
    '\\documentclass{article}\n\\usepackage{leading}\n\\leading{15pt}');
  assert.ok(near(sizes.baselines.normalsize, 15, 0.01));
});

// ---------------------------------------------------------------------------
// Source round-trip and local edits.

test('the paragraph-spacing fixtures are byte fixed points', () => {
  const names = [
    'paragraph-spacing-en.tex',
    'paragraph-spacing-parfill-en.tex',
    'paragraph-spacing-indent-skip-en.tex',
    'paragraph-spacing-indentfirst-en.tex',
    'paragraph-spacing-no-indentfirst-en.tex',
    'paragraph-spacing-setspace-en.tex',
    'paragraph-spacing-setspace-nodisplay-en.tex',
    'paragraph-spacing-display-en.tex',
    'paragraph-spacing-leading-en.tex',
    'paragraph-spacing-zh.tex',
    'paragraph-spacing-mixed.tex',
  ];
  for (const name of names) {
    const text = fixture(name);
    const parsed = parseDocument(text);
    assert.equal(exportDocument(parsed, parsed.blocks.join('')), text, name);
  }
});

test('local text and formula edits patch only their own range', () => {
  const source = [
    '\\documentclass{article}',
    '\\usepackage[onehalfspacing]{setspace}',
    '\\usepackage{parskip}',
    '\\begin{document}',
    'First paragraph with inline $a+b$ math.',
    '',
    '\\begin{displaymath}',
    'x = y + 1',
    '\\end{displaymath}',
    '\\end{document}',
    '',
  ].join('\n');
  const nodes = parseDocument(source).blocks.flatMap(block =>
    importBlocks(block, {engine: 'xelatex'}));
  const before = {type: 'doc', content: nodes};
  const projection = sourceProjection(source, before);
  const find = (value, type) => {
    for (const node of value.content ?? []) {
      if (node.type === type) return node;
      const found = find(node, type);
      if (found) return found;
    }
    return null;
  };
  const textAfter = structuredClone(before);
  find(textAfter, 'text').text = 'Edited paragraph with inline ';
  assert.deepEqual(richSourceChanges(projection, textAfter), [{
    from: source.indexOf('First'), to: source.indexOf('First') + 5, insert: 'Edited'}]);
  const mathAfter = structuredClone(before);
  find(mathAfter, 'math').attrs.latex = 'a-b';
  const changes = richSourceChanges(projection, mathAfter);
  assert.deepEqual(changes, [{
    from: source.indexOf('a+b') + 1, to: source.indexOf('a+b') + 2, insert: '-'}]);
});

// ---------------------------------------------------------------------------
// Real XeLaTeX PDF gate.

const have = (command, args = ['--version']) => {
  try { execFileSync(command, args, {stdio: 'ignore'}); return true; } catch { return false; }
};
const hasFile = file => {
  try { execFileSync('kpsewhich', [file], {stdio: ['ignore', 'pipe', 'ignore']}); return true; }
  catch { return false; }
};
const havePyMuPDF = () => {
  try { execFileSync('python', ['-c', 'import pymupdf'], {stdio: 'ignore'}); return true; }
  catch { return false; }
};
const PDF_READY = have('xelatex') && have('kpsewhich') && havePyMuPDF();
const pdfSkip = !PDF_READY ? 'xelatex/kpsewhich/PyMuPDF not available' : false;
const run = (command, args, cwd) => execFileSync(command, args, {
  cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 120_000,
  maxBuffer: 32 * 1024 * 1024});

const PROBE = String.raw`
import json, os, sys
import pymupdf
sys.stdout.reconfigure(encoding='utf-8')
root, name = sys.argv[1], sys.argv[2]
doc = pymupdf.open(os.path.join(root, name + '.pdf'))
pages = []
for page in doc:
    lines = []
    for block in page.get_text('dict')['blocks']:
        if block.get('type') != 0:
            continue
        for line in block.get('lines', []):
            text = ''.join(span.get('text', '') for span in line.get('spans', []))
            if not text.strip():
                continue
            lines.append({'text': text, 'x0': line['bbox'][0], 'x1': line['bbox'][2],
                          'y0': line['bbox'][1], 'y1': line['bbox'][3],
                          'baseline': line['spans'][0].get('origin', [0, 0])[1]})
    words = [{'text': word[4], 'x0': word[0], 'y0': word[1], 'x1': word[2], 'y1': word[3]}
             for word in page.get_text('words')]
    pages.append({'width': page.rect.width, 'height': page.rect.height,
                  'lines': lines, 'words': words})
doc.close()
print(json.dumps({'pages': pages}, ensure_ascii=False))
`;

function compilePdf(root, name, source) {
  writeFileSync(join(root, `${name}.tex`), source);
  run('xelatex', ['-interaction=nonstopmode', '-halt-on-error', `${name}.tex`], root);
  run('xelatex', ['-interaction=nonstopmode', '-halt-on-error', `${name}.tex`], root);
  let log = '';
  try { log = readFileSync(join(root, `${name}.log`), 'utf8'); } catch {}
  assert.doesNotMatch(log, /^! /m, `${name} XeLaTeX error`);
  writeFileSync(join(root, 'probe.py'), PROBE);
  return JSON.parse(run('python', ['probe.py', root, name], root)).pages;
}
const lineWith = (pages, needle, page = 0) =>
  pages[page].lines.find(line => line.text.includes(needle));
const wordWith = (pages, text, page = 0) =>
  pages[page].words.find(word => word.text === text);
const pitch = (pages, first, second, page = 0) =>
  lineWith(pages, second, page).baseline - lineWith(pages, first, page).baseline;
const nextPitch = (pages, needle, page = 0) => {
  const lines = pages[page].lines;
  const index = lines.findIndex(line => line.text.includes(needle));
  return index >= 0 && index + 1 < lines.length
    ? lines[index + 1].baseline - lines[index].baseline : NaN;
};
const gapBefore = (pages, needle, page = 0) => {
  const lines = pages[page].lines;
  const index = lines.findIndex(line => line.text.includes(needle));
  return index > 0 ? lines[index].baseline - lines[index - 1].baseline : NaN;
};

test('XeLaTeX indentfirst indents only the post-heading paragraph', {skip: pdfSkip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2c10-indent-'));
  try {
    const withIndent = compilePdf(root, 'with', fixture('paragraph-spacing-indentfirst-en.tex'));
    const without = compilePdf(root, 'without', fixture('paragraph-spacing-no-indentfirst-en.tex'));
    const firstWith = wordWith(withIndent, 'First').x0;
    const firstWithout = wordWith(without, 'First').x0;
    assert.ok(near(firstWith - firstWithout, 15 * TEX_TO_PDF, 0.6),
      `indent difference ${firstWith - firstWithout}`);
    assert.ok(near(wordWith(withIndent, 'Second').x0, wordWith(without, 'Second').x0, 0.6),
      'later paragraphs keep the same indent');
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});

test('XeLaTeX parskip list continuation and exact P554 glue', {skip: pdfSkip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2c10-parskip-'));
  try {
    const parskip = compilePdf(root, 'parskip', fixture('paragraph-spacing-en.tex'));
    // 10pt article: baseline 12pt, parsep = \parskip = 6pt. The gap from the
    // item's continuation line to the next item includes only parsep.
    const itemGap = gapBefore(parskip, '2. Second list item');
    assert.ok(near(itemGap, 18 * TEX_TO_PDF, 0.6), `parskip item gap ${itemGap}`);
    const continuation = nextPitch(parskip, '1. First list item');
    assert.ok(near(continuation, 12 * TEX_TO_PDF, 0.6), `item continuation ${continuation}`);

    const p554 = compilePdf(root, 'p554', fixture('paragraph-spacing-indent-skip-en.tex'));
    const left = lineWith(p554, 'The first paragraph after the heading').x0;
    const indented = lineWith(p554, 'A second paragraph verifies').x0;
    assert.ok(near(indented - left, 17 * TEX_TO_PDF, 0.6), `P554 indent ${indented - left}`);
    // 11pt article: baseline 13.6pt + the exact 3pt parsep.
    const p554Items = gapBefore(p554, 'Another list item follows');
    assert.ok(near(p554Items, (13.6 + 3) * TEX_TO_PDF, 0.6),
      `P554 item gap ${p554Items}`);

    const ctex = compilePdf(root, 'ctex-p554', fixture('paragraph-spacing-zh.tex'));
    assert.ok(ctex[0].lines.some(line => line.text.includes('段落间距')), 'Chinese parskip text');
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});

test('XeLaTeX parfill shortens only the final line by 30pt', {skip: pdfSkip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2c10-parfill-'));
  try {
    // The target line is generated long enough that the 30pt parfillskip
    // changes where the final line breaks.
    const target = 'PARFILLSTART ' + 'aa '.repeat(120).trim() + ' PARFILLEND';
    const parfillSource = fixture('paragraph-spacing-parfill-en.tex')
      .replace(/PARFILLSTART[\s\S]*?PARFILLEND/, target);
    const plainSource = parfillSource.replace('\\usepackage[parfill]{parskip}',
      '\\usepackage{parskip}');
    const parfill = compilePdf(root, 'parfill', parfillSource);
    const plain = compilePdf(root, 'plain', plainSource);
    const lastParfill = wordWith(parfill, 'PARFILLEND').x1;
    const lastPlain = wordWith(plain, 'PARFILLEND').x1;
    const difference = lastPlain - lastParfill;
    assert.ok(difference > 20, `parfillskip shortens the last line (${difference})`);
    assert.ok(near(difference, 30 * TEX_TO_PDF, 1.5),
      `parfillskip difference ${difference}`);
    assert.ok(near(lineWith(parfill, 'A short opening').x0,
      lineWith(plain, 'A short opening').x0, 0.6));
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});

test('XeLaTeX setspace stretches displays unless nodisplayskipstretch', {skip: pdfSkip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2c10-display-'));
  try {
    const stretched = compilePdf(root, 'stretched', fixture('paragraph-spacing-display-en.tex'));
    const reset = compilePdf(root, 'reset', fixture('paragraph-spacing-setspace-nodisplay-en.tex'));
    const above = (pages) => pitch(pages, 'Before display text', 'x = y + 1');
    const below = (pages) => pitch(pages, 'x = y + 1', 'After display text');
    assert.ok(near(above(stretched) - above(reset), 2.5 * TEX_TO_PDF, 0.35),
      `above display difference ${above(stretched) - above(reset)}`);
    assert.ok(near(below(stretched) - below(reset), 2.5 * TEX_TO_PDF, 0.35),
      `below display difference ${below(stretched) - below(reset)}`);
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});

test('XeLaTeX setspace keeps body spacing while resetting footnotes and floating blocks', {
  skip: pdfSkip,
}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2c10-setspace-'));
  try {
    const pages = compilePdf(root, 'setspace', fixture('paragraph-spacing-setspace-en.tex'));
    const body = pitch(pages, 'The body paragraph uses', 'selected point size');
    assert.ok(near(body, 15 * TEX_TO_PDF, 0.4), `body pitch ${body}`);
    const footnotes = pages[0].lines.filter(line =>
      /footnote text|notes\.|compiled PDF/.test(line.text));
    assert.ok(footnotes.length >= 2, 'the footnote wraps onto two lines');
    const footnotePitch = footnotes.at(-1).baseline - footnotes.at(-2).baseline;
    assert.ok(near(footnotePitch, 9.5 * TEX_TO_PDF, 0.4),
      `footnote keeps single spacing (${footnotePitch})`);
    const page = pages[0];
    const columnWords = page.words.filter(word => word.y0 > 300 && word.y0 < 345);
    assert.ok(columnWords.some(word => word.x0 < page.width / 2), 'left multicol text');
    assert.ok(columnWords.some(word => word.x0 > page.width / 2), 'right multicol text');
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});

test('XeLaTeX setspace onehalf spacing follows 10/11/12pt baselines', {skip: pdfSkip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2c10-sizes-'));
  try {
    const body = 'Alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu ' +
      'nu xi omicron pi rho sigma tau upsilon phi chi psi omega. '.repeat(8);
    const cases = [[10, 1.25, 12], [11, 1.213, 13.6], [12, 1.241, 14.5]];
    for (const [size, factor, baseline] of cases) {
      const source = `\\documentclass[${size}pt]{article}\n` +
        '\\usepackage[onehalfspacing]{setspace}\n\\begin{document}\n' +
        `${body}\n\\end{document}\n`;
      const pages = compilePdf(root, `size${size}`, source);
      const lines = pages[0].lines.filter(line => line.baseline < 500);
      const measured = lines[1].baseline - lines[0].baseline;
      assert.ok(near(measured, baseline * factor * TEX_TO_PDF, 0.35),
        `${size}pt baseline pitch ${measured}`);
    }
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});

test('XeLaTeX leading and Chinese/mixed spacing keep the text and margins', {
  skip: pdfSkip || !hasFile('ctexart.cls') ? 'ctexart not available' : false,
}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2c10-cjk-'));
  try {
    const leading = compilePdf(root, 'leading', fixture('paragraph-spacing-leading-en.tex'));
    const leadingPitch = nextPitch(leading, 'The leading package sets');
    assert.ok(near(leadingPitch, 15 * TEX_TO_PDF, 0.5), `leading pitch ${leadingPitch}`);

    for (const name of ['paragraph-spacing-zh.tex', 'paragraph-spacing-mixed.tex']) {
      const pages = compilePdf(root, name.replace(/\W/g, ''), fixture(name));
      assert.ok(pages.length >= 1, name);
      assert.ok(pages[0].lines.some(line => line.text.includes('段落间距') ||
        line.text.includes('Mixed CJK')), `${name} text`);
      for (const word of pages[0].words) {
        assert.ok(word.x0 > 8 && word.x1 < pages[0].width - 8, `${name} margin ${word.text}`);
      }
    }
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});

test('XeLaTeX paragraph spacing also loads under memoir', {skip: pdfSkip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2c10-classes-'));
  try {
    // memoir already loads parskip and setspace, so use the indentfirst
    // fixture for the cross-class check without a package option clash.
    const source = fixture('paragraph-spacing-indentfirst-en.tex')
      .replace('\\documentclass[10pt]{article}', '\\documentclass[10pt]{memoir}');
    const pages = compilePdf(root, 'memoir', source);
    assert.ok(pages.length >= 1);
    assert.ok(pages[0].lines.some(line => line.text.includes('Indented after heading')));
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});
