import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

import {parseDocument} from '../apps/web/latex/document.mjs';
import {importBlocks, serialize} from '../apps/web/src/editor/latex-codec.js';
import {enumitemModel, parseEnumitemOptions} from '../apps/web/latex/list-numbering.mjs';
import {
  listGeometryFor, listItemFirstIndent, listItemLabelBox, listLabelText, resolveListLayout,
} from '../apps/web/latex/typeset-layout.mjs';
import {WRAP_PDF_THRESHOLDS} from './compare-wrap-pdf.mjs';

const model = text => enumitemModel(parseEnumitemOptions(text).options);
const ARTICLE = '\\documentclass[11pt]{article}';
const base = listGeometryFor(ARTICLE, 'xelatex');

test('resolved list lengths distinguish actual, specified, computed and primary values', () => {
  assert.ok(base, 'article list geometry');
  assert.deepEqual(base.penalties, {begin: -51, item: -51, end: -51});
  const plain = resolveListLayout(base, {environment: 'enumerate', depth: 1, emPx: 16, widestPx: 40});
  assert.ok(Math.abs(plain.leftmargin - base.depths[0].leftmargin) < .01);
  assert.ok(Math.abs(plain.labelwidth - base.depths[0].labelwidth) < .01);

  const autoWidth = resolveListLayout(base, {
    environment: 'enumerate', depth: 1, emPx: 16, widestPx: 64, verticalMode: true,
    model: model('leftmargin=*,widest=b'),
  });
  assert.ok(Math.abs(autoWidth.labelwidth - 64) < .01, 'widest label becomes labelwidth');
  assert.ok(Math.abs(autoWidth.leftmargin - (64 + autoWidth.labelsep)) < .01, 'leftmargin=* solves the label identity');
  assert.ok(Math.abs(autoWidth.entryTop - (autoWidth.topsep + autoWidth.partopsep)) < .01,
    'vertical entry adds partopsep');

  const horizontal = resolveListLayout(base, {
    environment: 'enumerate', depth: 1, emPx: 16, widestPx: 64, verticalMode: false,
    model: model('leftmargin=*,widest=b'),
  });
  assert.ok(Math.abs(horizontal.entryTop - horizontal.topsep) < .01, 'horizontal entry omits partopsep');

  const explicit = resolveListLayout(base, {
    environment: 'enumerate', depth: 1, emPx: 16, widestPx: 64, verticalMode: true,
    model: model('labelwidth=1em,leftmargin=2em,itemindent=0.5em,rightmargin=1em,listparindent=0.75em,itemsep=3pt,parsep=4pt'),
  });
  assert.ok(Math.abs(explicit.labelwidth - 16) < .01);
  assert.ok(Math.abs(explicit.leftmargin - 32) < .01);
  assert.ok(Math.abs(explicit.itemindent - 8) < .01);
  assert.ok(Math.abs(explicit.rightmargin - 16) < .01);
  assert.ok(Math.abs(explicit.listparindent - 12) < .01);
  assert.ok(Math.abs(explicit.itemsep - 3 * 96 / 72.27) < .01);
  assert.ok(Math.abs(explicit.parsep - 4 * 96 / 72.27) < .01);

  const descriptionAuto = resolveListLayout(base, {
    environment: 'description', depth: 1, emPx: 16, widestPx: 30,
    model: model('leftmargin=*'),
  });
  assert.ok(Number.isFinite(descriptionAuto.leftmargin) && descriptionAuto.leftmargin > 0);
  assert.ok(Number.isFinite(descriptionAuto.itemindent));
});

test('label box alignment, overflow, description and first-line indent follow TeX', () => {
  const description = resolveListLayout(base, {environment: 'description', depth: 1, emPx: 16});
  assert.equal(description.labelwidth, 0);
  assert.ok(Math.abs(description.itemindent - (description.labelsep - description.leftmargin)) < .01);
  const actual = 42;
  assert.ok(Math.abs(listItemFirstIndent(description, actual) -
    (actual + description.labelsep - description.leftmargin)) < .01);
  const overflow = listItemLabelBox(description, actual);
  assert.equal(overflow.overflows, true);
  assert.ok(Math.abs(overflow.shift) < .01, 'right-aligned description overflows left');

  const left = {...description, align: 'left', labelwidth: 20};
  assert.ok(Math.abs(listItemFirstIndent(left, 30) - (left.itemindent + 10)) < .01,
    'left-aligned over-wide label pushes the body');
  assert.ok(Math.abs(listItemLabelBox(left, 30).shift) < .01);
  assert.equal(listItemLabelBox(left, 10).shift, -10, 'a narrow left-aligned label starts at its box left');
  assert.ok(Math.abs(listItemLabelBox({...left, align: 'right'}, 10).shift) < .01);
});

test('formatted label templates keep their visible text and counters', () => {
  assert.equal(listLabelText({style: null, template: String.raw`\textbf{(\alph*)}`, ordinal: 2}), '(b)');
  assert.equal(listLabelText({style: null, template: String.raw`Step \roman*.`, ordinal: 4}), 'Step iv.');
  assert.equal(listLabelText({style: 'cjk-heavenly-stem-comma', template: null, ordinal: 3}), '丙、 ');
  assert.equal(listLabelText({style: 'lower-alpha-parens', template: null, ordinal: 1}), '(a) ');
});

test('list penalties are read from the preamble with optional equals signs', () => {
  const geometry = listGeometryFor(ARTICLE +
    '\n\\@beginparpenalty=10000\n\\@itempenalty = 250\n\\@endparpenalty=10000', 'xelatex');
  assert.deepEqual(geometry.penalties, {begin: 10000, item: 250, end: 10000});
});

test('wide and multi-paragraph list source edits stay local and round-trip', () => {
  const source = [
    String.raw`\begin{enumerate}[label=(\alph*),leftmargin=*,widest=b]`,
    String.raw`\item AlphaItem first paragraph.`,
    '',
    String.raw`ContinuationAlpha second paragraph.`,
    String.raw`\item BetaItem second item.`,
    String.raw`\end{enumerate}`,
  ].join('\n');
  const nodes = importBlocks(source, {engine: 'xelatex'});
  assert.equal(nodes.length, 1);
  const [list] = nodes;
  assert.equal(list.type, 'orderedList');
  assert.equal(serialize(list), source + '\n\n');
  const find = (node, text) => {
    for (const child of node.content ?? []) {
      if (child.type === 'text' && child.text.includes(text)) return child;
      const found = find(child, text);
      if (found) return found;
    }
    return null;
  };
  const paragraph = find(list, 'ContinuationAlpha');
  paragraph.text = paragraph.text.replace('ContinuationAlpha', 'ChangedAlpha');
  const edited = serialize(list);
  assert.equal(edited, source.replace('ContinuationAlpha', 'ChangedAlpha') + '\n\n');
  paragraph.text = paragraph.text.replace('ChangedAlpha', 'ContinuationAlpha');
  assert.equal(serialize(list), source + '\n\n');
  const again = importBlocks(serialize(list).trimEnd(), {engine: 'xelatex'});
  assert.equal(serialize(again[0]), serialize(list));
});

// ---------------------------------------------------------------------------
// Real XeLaTeX PDF gate: marker/body x and glue baselines.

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
    words, spans = [], []
    for word in page.get_text('words'):
        words.append({'text': word[4], 'x0': word[0], 'y0': word[1], 'x1': word[2], 'y1': word[3]})
    for block in page.get_text('dict')['blocks']:
        if block.get('type') != 0:
            continue
        for line in block.get('lines', []):
            for span in line.get('spans', []):
                if span.get('text', '').strip():
                    spans.append({'text': span['text'], 'bbox': span['bbox'],
                                  'origin': span.get('origin', [0, 0])})
    pages.append({'width': page.rect.width, 'height': page.rect.height,
                  'words': words, 'spans': spans})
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

const allWords = pages => pages.flatMap((page, index) => page.words.map(word => ({page: index, ...word})));
const allSpans = pages => pages.flatMap((page, index) => page.spans.map(span => ({page: index, ...span})));
const span = (pages, text, page = undefined) => allSpans(pages).find(entry =>
  entry.text.includes(text) && (page === undefined || entry.page === page));
const assertInsideMargins = pages => {
  for (const [index, page] of pages.entries()) {
    for (const word of page.words) {
      assert.ok(word.x0 > 8, `page ${index + 1} left edge ${word.x0} of ${word.text}`);
      assert.ok(word.x1 < page.width - 8, `page ${index + 1} right edge ${word.x1} of ${word.text}`);
    }
  }
};
const fixture = name => readFileSync(join('tests', 'fixtures', 'xelatex-2c', name), 'utf8');

test('English PDF keeps marker/body x, wide-label overflow and first/continuation edges', {skip: pdfSkip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2c4-en-'));
  try {
    const pages = compilePdf(root, 'en', fixture('list-geometry-en.tex'));
    assertInsideMargins(pages);
    const marker = span(pages, '(a)');
    const alpha = span(pages, 'AlphaItem');
    const continuation = span(pages, 'ContinuationAlpha');
    assert.ok(marker && alpha && continuation);
    assert.ok(marker.bbox[2] <= alpha.bbox[0] + WRAP_PDF_THRESHOLDS.left,
      `marker right ${marker.bbox[2]} body left ${alpha.bbox[0]}`);
    assert.ok(Math.abs(continuation.bbox[0] - alpha.bbox[0]) < WRAP_PDF_THRESHOLDS.left,
      `continuation ${continuation.bbox[0]} first line ${alpha.bbox[0]}`);

    const descriptionLabel = span(pages, 'VeryLongLabelTextHere');
    const descriptionBody = span(pages, 'DescriptionAlpha');
    const descriptionContinuation = span(pages, 'DescriptionBeta');
    assert.ok(descriptionLabel && descriptionBody && descriptionContinuation);
    assert.ok(descriptionLabel.bbox[2] <= descriptionBody.bbox[0] + WRAP_PDF_THRESHOLDS.left,
      'description body follows the actual label width');
    assert.ok(descriptionLabel.bbox[0] < descriptionBody.bbox[0] - WRAP_PDF_THRESHOLDS.left,
      'wide description label overhangs left');
    assert.ok(descriptionContinuation.bbox[0] < descriptionBody.bbox[0] - WRAP_PDF_THRESHOLDS.left,
      'a short description term leaves its body closer to the list edge');

    const overWide = span(pages, 'LeftOverWide');
    const short = span(pages, 'LeftShort');
    const label = span(pages, '(LongLabel)');
    assert.ok(overWide && short && label);
    assert.ok(label.bbox[2] <= overWide.bbox[0] + WRAP_PDF_THRESHOLDS.left);
    assert.ok(overWide.bbox[0] > short.bbox[0] + WRAP_PDF_THRESHOLDS.left,
      'left-aligned over-wide label pushes the first body line right');
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});

test('memoir keeps the same marker/body geometry for the wide list', {skip: pdfSkip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2c4-mem-'));
  try {
    const source = fixture('list-geometry-en.tex').replace('\\documentclass[11pt]{article}',
      '\\documentclass[11pt]{memoir}');
    const pages = compilePdf(root, 'mem', source);
    const marker = span(pages, '(a)');
    const alpha = span(pages, 'AlphaItem');
    const continuation = span(pages, 'ContinuationAlpha');
    assert.ok(marker && alpha && continuation);
    assert.ok(marker.bbox[2] <= alpha.bbox[0] + WRAP_PDF_THRESHOLDS.left);
    assert.ok(Math.abs(continuation.bbox[0] - alpha.bbox[0]) < WRAP_PDF_THRESHOLDS.left);
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});

function glueDocument(itemsep, parsep) {
  return String.raw`\documentclass[11pt]{article}
\usepackage[margin=1in]{geometry}
\usepackage{enumitem}
\begin{document}
\begin{enumerate}[itemsep=${itemsep},parsep=${parsep},topsep=0pt,leftmargin=*]
\item ItemOneText.

ContSecond text in the second paragraph of the same item.
\item ItemTwo text in the next item.
\end{enumerate}
\end{document}
`;
}

test('real PDF glue separates itemsep+parsep from parsep', {skip: pdfSkip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2c4-glue-'));
  try {
    const control = compilePdf(root, 'control', glueDocument('0pt', '0pt'));
    const spaced = compilePdf(root, 'spaced', glueDocument('24pt', '12pt'));
    const baseline = (pages, text) => {
      const entry = span(pages, text);
      assert.ok(entry, text);
      return entry.origin[1];
    };
    const paragraphDelta = pages => baseline(pages, 'ContSecond') - baseline(pages, 'ItemOneText');
    const itemDelta = pages => baseline(pages, 'ItemTwo') - baseline(pages, 'ContSecond');
    assert.ok(Math.abs((paragraphDelta(spaced) - paragraphDelta(control)) - 12) < .6,
      'continuation paragraph gap grows by parsep');
    assert.ok(Math.abs((itemDelta(spaced) - itemDelta(control)) - 36) < .6,
      'item gap grows by itemsep+parsep');
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});

function literalGlueDocument(itemsep, parskip) {
  return String.raw`\documentclass[11pt]{article}
\usepackage[margin=1in]{geometry}
\begin{document}
\begin{enumerate}
\setlength{\itemsep}{${itemsep}}
\setlength{\parskip}{${parskip}}
\item ItemOneText.

ContSecond text in the second paragraph of the same item.
\item ItemTwo text in the next item.
\end{enumerate}
\end{document}
`;
}

test('literal kernel list-length declarations produce the same PDF glue as enumitem options', {skip: pdfSkip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2c4-literal-glue-'));
  try {
    const control = compilePdf(root, 'literal-control', literalGlueDocument('0pt', '0pt'));
    const spaced = compilePdf(root, 'literal-spaced', literalGlueDocument('24pt', '12pt'));
    const baseline = (pages, text) => {
      const entry = span(pages, text);
      assert.ok(entry, text);
      return entry.origin[1];
    };
    const paragraphDelta = pages => baseline(pages, 'ContSecond') - baseline(pages, 'ItemOneText');
    const itemDelta = pages => baseline(pages, 'ItemTwo') - baseline(pages, 'ContSecond');
    assert.ok(Math.abs((paragraphDelta(spaced) - paragraphDelta(control)) - 12) < .6,
      'literal parskip grows the continuation paragraph gap');
    assert.ok(Math.abs((itemDelta(spaced) - itemDelta(control)) - 36) < .6,
      'literal itemsep+parskip grows the item gap');
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});

function nestedDocument(blankLine) {
  return String.raw`\documentclass[11pt]{article}
\usepackage[margin=1in]{geometry}
\usepackage{enumitem}
\begin{document}
\begin{enumerate}
\item OuterText.${blankLine ? '\n\n' : '\n'}\begin{enumerate}
\item NestedFirst.
\end{enumerate}
\end{enumerate}
\end{document}
`;
}

test('partopsep is added only when the nested list starts in vertical mode', {skip: pdfSkip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2c4-partopsep-'));
  try {
    const direct = compilePdf(root, 'direct', nestedDocument(false));
    const blank = compilePdf(root, 'blank', nestedDocument(true));
    const baseline = (pages, text) => {
      const entry = span(pages, text);
      assert.ok(entry, text);
      return entry.origin[1];
    };
    const partopsep = parseFloat(base.partopsep);
    const difference = (baseline(blank, 'NestedFirst') - baseline(blank, 'OuterText')) -
      (baseline(direct, 'NestedFirst') - baseline(direct, 'OuterText'));
    assert.ok(Math.abs(difference - partopsep) < .6,
      `vertical entry adds ${partopsep}pt partopsep, measured ${difference}`);
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});

test('Chinese and mixed PDF keep Chinese markers and continuation edges', {
  skip: pdfSkip || !hasFile('ctexart.cls') ? 'ctexart not available' : false,
}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2c4-zh-'));
  try {
    const pages = compilePdf(root, 'zh', fixture('list-geometry-zh.tex'));
    assertInsideMargins(pages);
    const marker = span(pages, '一、');
    const alpha = span(pages, 'AlphaItem');
    const continuation = span(pages, 'ContinuationAlpha');
    assert.ok(marker && alpha && continuation, 'Chinese marker and mixed body');
    assert.ok(marker.bbox[2] <= alpha.bbox[0] + WRAP_PDF_THRESHOLDS.left,
      `Chinese marker right ${marker.bbox[2]} body left ${alpha.bbox[0]}`);
    assert.ok(Math.abs(continuation.bbox[0] - alpha.bbox[0]) < WRAP_PDF_THRESHOLDS.left);

    const label = span(pages, '很长的中文标签超过默认标签盒');
    const body = span(pages, 'DescriptionAlpha');
    assert.ok(label && body);
    assert.ok(label.bbox[2] <= body.bbox[0] + WRAP_PDF_THRESHOLDS.left,
      'Chinese long term and body do not overlap');
    assert.ok(label.bbox[0] < body.bbox[0] - WRAP_PDF_THRESHOLDS.left);
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});
