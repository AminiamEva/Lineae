import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

import {sidecapConfiguration, sidecapLayout} from '../apps/web/latex/sidecap.mjs';

const have = command => {
  try { execFileSync(process.platform === 'win32' ? 'where' : 'which', [command], {stdio: 'ignore'}); return true; }
  catch { return false; }
};
const havePyMuPDF = () => {
  try { execFileSync('python', ['-c', 'import pymupdf'], {stdio: 'ignore'}); return true; }
  catch { return false; }
};
const skip = !have('xelatex') ? 'xelatex not available' : !havePyMuPDF() ? 'PyMuPDF not available' : false;
const run = (command, args, cwd) => execFileSync(command, args, {
  cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 120_000, maxBuffer: 32 * 1024 * 1024,
  env: {...process.env, PYTHONIOENCODING: 'utf-8'},
});

const probe = String.raw`
import json, os, sys
import pymupdf
root=sys.argv[1]; name=sys.argv[2]
doc=pymupdf.open(os.path.join(root,name+'.pdf'))
pages=[]
for page in doc:
    blocks=[]
    for block in page.get_text('dict')['blocks']:
        if block.get('type')!=0: continue
        lines=[]
        for line in block.get('lines',[]):
            text=''.join(span.get('text','') for span in line.get('spans',[]))
            if not text.strip(): continue
            lines.append({'text':text,'bbox':line['bbox'],
                'baseline':line['spans'][0].get('origin',[0,0])[1]})
        if not lines: continue
        x0=min(line['bbox'][0] for line in lines); y0=min(line['bbox'][1] for line in lines)
        x1=max(line['bbox'][2] for line in lines); y1=max(line['bbox'][3] for line in lines)
        blocks.append({'text':'\n'.join(line['text'] for line in lines),
            'bbox':[x0,y0,x1,y1],'lines':lines})
    pages.append({'width':page.rect.width,'height':page.rect.height,
        'mediaWidth':page.mediabox.width,'mediaHeight':page.mediabox.height,
        'rotation':page.rotation,'blocks':blocks,
        'lines':[line for block in blocks for line in block['lines']]})
doc.close()
print(json.dumps({'pages':pages},ensure_ascii=False))
`;

function compile(root, name, source) {
  writeFileSync(join(root, `${name}.tex`), source);
  run('xelatex', ['-interaction=nonstopmode', '-halt-on-error', `${name}.tex`], root);
  run('xelatex', ['-interaction=nonstopmode', '-halt-on-error', `${name}.tex`], root);
  const log = readFileSync(join(root, `${name}.log`), 'utf8');
  assert.doesNotMatch(log, /^! /m, `${name} XeLaTeX error`);
  writeFileSync(join(root, 'probe.py'), probe);
  const result = JSON.parse(run('python', ['probe.py', root, name], root));
  return {
    log,
    aux: readFileSync(join(root, `${name}.aux`), 'utf8'),
    lof: (() => { try { return readFileSync(join(root, `${name}.lof`), 'utf8'); } catch { return ''; } })(),
    lot: (() => { try { return readFileSync(join(root, `${name}.lot`), 'utf8'); } catch { return ''; } })(),
    pages: result.pages,
  };
}

const pxPerPt = 96 / 72.27;
const pdfPtPerPx = 72 / 96;
const labelPage = (aux, key) => {
  const match = new RegExp('\\\\newlabel\\{' + key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') +
    '\\}\\{\\{[^}]*\\}\\{(\\d+)\\}').exec(aux);
  return match ? Number(match[1]) : null;
};
const listPage = (list, caption) => {
  for (const line of list.split(/\r?\n/)) {
    if (!line.includes(caption)) continue;
    const match = /\{(\d+)\}/.exec(line.slice(line.indexOf(caption) + caption.length));
    if (match) return Number(match[1]);
  }
  return null;
};
function blockWith(page, needle) {
  return page.blocks.find(block => block.text.includes(needle)) ?? null;
}
function bodyLine(page) {
  return page.lines.find(line => line.text.includes('BODY') && !line.text.includes('CAPCHECK') &&
    !line.text.includes('STARFIG') && !line.text.includes('STARTAB')) ?? null;
}
function captionRegion(page, needle = 'CAPCHECK', {all = false} = {}) {
  const isPageNumber = line => /^\s*\d+\s*$/.test(line.text);
  let lines;
  if (all) {
    lines = page.lines.filter(line => !line.text.includes('BODY') && !isPageNumber(line));
  } else {
    const first = page.lines.find(line => line.text.includes(needle));
    if (!first) return null;
    const block = page.blocks.find(entry => entry.text.includes(needle));
    if (!block) return null;
    lines = block.lines.filter(line => !line.text.includes('BODY'));
  }
  if (!lines.length) return null;
  return {
    lines,
    bbox: [
      Math.min(...lines.map(line => line.bbox[0])),
      Math.min(...lines.map(line => line.bbox[1])),
      Math.max(...lines.map(line => line.bbox[2])),
      Math.max(...lines.map(line => line.bbox[3])),
    ],
  };
}
function dimensions(log) {
  const read = name => {
    const match = new RegExp('SIDECAP-' + name + '=([\\d.]+)pt').exec(log);
    assert.ok(match, 'sidecap dimension probe ' + name);
    return Number(match[1]);
  };
  return {
    textWidth: read('TEXTWIDTH') * pxPerPt,
    marginparWidth: read('MARGINPARWIDTH') * pxPerPt,
    marginparSep: read('MARGINPARSEP') * pxPerPt,
    leftOdd: read('LEFTODD'),
    leftEven: read('LEFTEVEN'),
  };
}
function lineSpreads(block) {
  const lefts = block.lines.map(line => line.bbox[0]);
  const rights = block.lines.map(line => line.bbox[2]);
  return {
    left: Math.max(...lefts) - Math.min(...lefts),
    right: Math.max(...rights) - Math.min(...rights),
    lines: block.lines.length,
  };
}

const preamble = (options, extra = '') => String.raw`\documentclass[twoside]{article}
\usepackage[margin=2.5cm,marginparwidth=3cm,marginparsep=10pt,includemp]{geometry}
\usepackage[UTF8,fontset=fandol,scheme=plain]{ctex}
\usepackage${options}{sidecap}
${extra}
\begin{document}
\typeout{SIDECAP-TEXTWIDTH=\the\textwidth}\typeout{SIDECAP-MARGINPARWIDTH=\the\marginparwidth}\typeout{SIDECAP-MARGINPARSEP=\the\marginparsep}\typeout{SIDECAP-LEFTODD=\the\dimexpr 1in+\oddsidemargin\relax}\typeout{SIDECAP-LEFTEVEN=\the\dimexpr 1in+\evensidemargin\relax}
`;

const caption = suffix => `CAPCHECK ${suffix} 侧标题 with 中文 and English words that must wrap across several lines inside the side caption box.`;
const figureBody = width => `\\makebox[${width}][c]{BODY}`;
const twoPageFigures = (options, {width = '3cm', relWidth = '1.2'} = {}) => `${preamble(options)}
\\begin{SCfigure}[${relWidth}][h]
${figureBody(width)}
\\caption{${caption('odd')}}\\label{fig:odd}
\\end{SCfigure}
\\clearpage
\\begin{SCfigure}[${relWidth}][h]
${figureBody(width)}
\\caption{${caption('even')}}\\label{fig:even}
\\end{SCfigure}
\\end{document}
`;

function assertSide(captionBlock, bodyBlock, side, label) {
  const bodyCenter = (bodyBlock.bbox[0] + bodyBlock.bbox[2]) / 2;
  if (side === 'right') {
    assert.ok(captionBlock.bbox[0] >= bodyCenter,
      `${label}: caption is right of the body centre (${captionBlock.bbox[0]} >= ${bodyCenter})`);
  } else {
    assert.ok(captionBlock.bbox[2] <= bodyCenter,
      `${label}: caption is left of the body centre (${captionBlock.bbox[2]} <= ${bodyCenter})`);
  }
}

test('P252/P1002/P1004/P1005 real XeLaTeX side, parity, ragged and wide geometry', {skip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2e-step11-options-'));
  try {
    const cases = [
      {name: 'default', options: '', expected: ['right', 'left'], ragged: null, wide: false},
      {name: 'inner', options: '[innercaption,ragged]', expected: ['left', 'right'],
        ragged: ['raggedleft', 'raggedright'], wide: false},
      {name: 'raggedright', options: '[outercaption,raggedright]', expected: ['right', 'left'],
        ragged: ['raggedright', 'raggedright'], wide: false},
      {name: 'wide', options: '[outercaption,wide,raggedright]', expected: ['right', 'left'],
        ragged: ['raggedright', 'raggedright'], wide: true, width: '0.7\\textwidth'},
    ];
    for (const entry of cases) {
      const result = compile(root, entry.name,
        twoPageFigures(entry.options, entry.width ? {width: entry.width} : {}));
      const geometry = dimensions(result.log);
      for (const [pageIndex, parity] of [[0, 'odd'], [1, 'even']]) {
        const page = result.pages[pageIndex];
        const body = bodyLine(page);
        const cap = captionRegion(page, 'CAPCHECK', {all: true});
        assert.ok(body && cap, `${entry.name}/${parity}: body and caption blocks exist`);
        const side = entry.expected[pageIndex];
        assertSide(cap, body, side, `${entry.name}/${parity}`);
        assert.equal(labelPage(result.aux, `fig:${parity}`), pageIndex + 1,
          `${entry.name}/${parity}: label page`);

        // The caption box geometry follows the shared model from the real
        // measured body width and the logged text/margin registers.
        const bodyWidthPx = entry.width ? 0.7 * geometry.textWidth : 3 / 2.54 * 96;
        const layout = sidecapLayout(sidecapConfiguration(
          `${preamble(entry.options)}`, {engine: 'xelatex'}), {
          twoside: true, oddPage: parity === 'odd', starred: false, twocolumn: false,
          textWidth: geometry.textWidth, columnWidth: geometry.textWidth,
          marginparWidth: geometry.marginparWidth, marginparSep: geometry.marginparSep,
          objectWidth: bodyWidthPx, relWidth: 1.2,
        });
        const expectedWidth = layout.captionWidth * pdfPtPerPx;
        const actualWidth = cap.bbox[2] - cap.bbox[0];
        assert.ok(actualWidth <= expectedWidth + 2.5,
          `${entry.name}/${parity}: caption width <= model (${actualWidth} <= ${expectedWidth})`);
        if (cap.lines.length >= 2)
          assert.ok(actualWidth >= expectedWidth * 0.6,
            `${entry.name}/${parity}: long caption uses the side box width`);

        if (entry.ragged) {
          const spreads = lineSpreads(cap);
          assert.equal(spreads.lines >= 2, true, `${entry.name}/${parity}: caption wraps`);
          if (entry.ragged[pageIndex] === 'raggedright') {
            assert.ok(spreads.left <= 2, `${entry.name}/${parity}: raggedright leaves a straight left edge`);
            assert.ok(spreads.right > 3, `${entry.name}/${parity}: raggedright has a ragged right edge`);
          } else {
            assert.ok(spreads.right <= 2, `${entry.name}/${parity}: raggedleft leaves a straight right edge`);
            assert.ok(spreads.left > 3, `${entry.name}/${parity}: raggedleft has a ragged left edge`);
          }
        }
        if (entry.wide) {
          const texToPdf = 72 / 72.27;
          const textLeft = (parity === 'odd' ? geometry.leftOdd : geometry.leftEven) * texToPdf;
          const textRight = textLeft + (geometry.textWidth / pxPerPt) * texToPdf;
          if (parity === 'odd') {
            assert.ok(cap.bbox[2] > textRight + 3,
              `${entry.name}/${parity}: wide caption extends into the right margin`);
          } else {
            assert.ok(cap.bbox[0] < textLeft - 3,
              `${entry.name}/${parity}: wide caption extends into the left margin`);
          }
        }
      }
      const captionText = result.pages.flatMap(page => page.lines.map(line => line.text)).join('').replace(/\s+/g, '');
      assert.match(captionText, /中文/, `${entry.name}: Chinese caption survives`);
    }
  } finally { rmSync(root, {recursive: true, force: true}); }
});

test('P1003 margincaption keeps the caption in the margin and never covers the text', {skip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2e-step11-margin-'));
  try {
    const result = compile(root, 'margin',
      twoPageFigures('[margincaption,ragged,centerbody]'));
    const geometry = dimensions(result.log);
    for (const [pageIndex, parity] of [[0, 'odd'], [1, 'even']]) {
      const page = result.pages[pageIndex];
      const body = bodyLine(page);
      const cap = captionRegion(page);
      assert.ok(body && cap, `margin/${parity}: caption exists`);
      assertSide(cap, body, parity === 'odd' ? 'right' : 'left', `margin/${parity}`);
      const textLeft = parity === 'odd' ? geometry.leftOdd : geometry.leftEven;
      const textRight = textLeft + geometry.textWidth / pxPerPt;
      if (parity === 'odd') {
        assert.ok(cap.bbox[0] >= textRight - 1,
          `margin/odd: caption starts in the right margin (${cap.bbox[0]} >= ${textRight})`);
        assert.ok(body.bbox[2] <= textRight + 1,
          'margin/odd: body stays inside the text block');
      } else {
        assert.ok(cap.bbox[2] <= textLeft + 1,
          `margin/even: caption stays in the left margin (${cap.bbox[2]} <= ${textLeft})`);
        assert.ok(body.bbox[0] >= textLeft - 1,
          'margin/even: body stays inside the text block');
      }
      const captionWidth = cap.bbox[2] - cap.bbox[0];
      const marginWidth = geometry.marginparWidth * pdfPtPerPx;
      assert.ok(captionWidth <= marginWidth + 2.5,
        `margin/${parity}: caption fits \\marginparwidth (${captionWidth} <= ${marginWidth})`);
      assert.ok(cap.lines.length >= 2, `margin/${parity}: long caption wraps`);
      const spreads = lineSpreads(cap);
      if (parity === 'odd') assert.ok(spreads.left <= 2, 'margin/odd: raggedright caption');
      else assert.ok(spreads.right <= 2, 'margin/even: raggedleft caption');
    }
  } finally { rmSync(root, {recursive: true, force: true}); }
});

test('E264/E351/E785 counters, LOF/LOT pages and starring match the final page parity', {skip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2e-step11-counters-'));
  try {
    const oneColumn = `${preamble('')}
\\listoffigures
\\listoftables
\\clearpage
\\begin{SCfigure}[1.2][h]
${figureBody('3cm')}
\\caption{SCFIGONE 中文 English}\\label{fig:one}
\\end{SCfigure}
\\clearpage
\\begin{SCfigure}[1.2][h]
${figureBody('3cm')}
\\caption{SCFIGTWO 中文 English}\\label{fig:two}
\\end{SCfigure}
\\clearpage
\\begin{SCtable}[1.2][h]
\\begin{tabular}{ll}BODY&一二\\\\三&四\\\\\\end{tabular}
\\caption{SCTABONE 中文 English}\\label{tab:one}
\\end{SCtable}
\\end{document}
`;
    const result = compile(root, 'counters', oneColumn);
    const labelNumber = (aux, key) => {
      const pattern = '\\\\newlabel\\{' + key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') +
        '\\}\\{\\{([^}]*)\\}\\{(\\d+)\\}';
      const match = new RegExp(pattern).exec(aux);
      return match ? [match[1], Number(match[2])] : null;
    };
    const bodyPages = result.pages.map((page, index) => bodyLine(page) ? index + 1 : null).filter(Boolean);
    const figOne = bodyPages[0], figTwo = bodyPages[1], tabOne = bodyPages[2];
    assert.ok(figOne && figTwo && tabOne, 'counter PDF pages');
    assert.deepEqual(labelNumber(result.aux, 'fig:one'), ['1', figOne]);
    assert.deepEqual(labelNumber(result.aux, 'fig:two'), ['2', figTwo]);
    assert.deepEqual(labelNumber(result.aux, 'tab:one'), ['1', tabOne]);
    assert.equal(listPage(result.lof, 'SCFIGONE'), figOne);
    assert.equal(listPage(result.lof, 'SCFIGTWO'), figTwo);
    assert.equal(listPage(result.lot, 'SCTABONE'), tabOne);

    const star = String.raw`\documentclass[twocolumn,twoside]{article}
\usepackage[margin=2.5cm,marginparwidth=3cm,marginparsep=10pt,includemp]{geometry}
\usepackage[UTF8,fontset=fandol,scheme=plain]{ctex}
\usepackage{sidecap}
\begin{document}
\listoffigures
\listoftables
\typeout{SIDECAP-TEXTWIDTH=\the\textwidth}\typeout{SIDECAP-MARGINPARWIDTH=\the\marginparwidth}\typeout{SIDECAP-MARGINPARSEP=\the\marginparsep}\typeout{SIDECAP-LEFTODD=\the\dimexpr 1in+\oddsidemargin\relax}\typeout{SIDECAP-LEFTEVEN=\the\dimexpr 1in+\evensidemargin\relax}
\clearpage
\begin{SCfigure*}[1.2][t]
\makebox[0.6\textwidth][c]{BODY}
\caption{STARFIG 侧标题 Chinese/English caption long enough to wrap over the spanning caption box.}\label{fig:star}
\end{SCfigure*}
\begin{SCtable*}[1.2][t]
\caption{STARTAB 侧标题 Chinese/English caption long enough to wrap.}\label{tab:star}
\begin{tabular}{ll}BODY&一二\\三&四\\\end{tabular}
\end{SCtable*}
\end{document}
`;
    const starred = compile(root, 'star', star);
    const figPage = labelPage(starred.aux, 'fig:star');
    const tabPage = labelPage(starred.aux, 'tab:star');
    assert.ok(figPage && tabPage, 'starred labels resolve');
    assert.equal(listPage(starred.lof, 'STARFIG'), figPage);
    assert.equal(listPage(starred.lot, 'STARTAB'), tabPage);
    const figBlock = starred.pages[figPage - 1] && captionRegion(starred.pages[figPage - 1], 'STARFIG');
    const figBody = starred.pages[figPage - 1] && bodyLine(starred.pages[figPage - 1]);
    assert.ok(figBlock && figBody, 'starred figure caption and body render on the same page');
    // outercaption: odd page caption right, even page caption left.
    assertSide(figBlock, figBody, figPage % 2 ? 'right' : 'left', 'SCfigure* parity');
    const geometry = dimensions(starred.log);
    const starWidth = figBlock.bbox[2] - figBlock.bbox[0];
    assert.ok(starWidth > geometry.textWidth / pxPerPt * 0.2,
      'SCfigure* caption uses the spanning caption width');
  } finally { rmSync(root, {recursive: true, force: true}); }
});
