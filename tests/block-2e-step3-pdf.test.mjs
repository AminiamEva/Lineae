import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {imageBoxGeometry, parseImageBlock} from '../apps/web/latex/images.mjs';
import {pdftotextBinary, popplerBinary} from './poppler-bin.mjs';

const haveXeLaTeX = (() => {
  try { execFileSync('xelatex', ['--version'], {stdio: 'ignore'}); return true; }
  catch { return false; }
})();
const run = (command, args, cwd) => execFileSync(command, args, {
  cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 120_000,
  maxBuffer: 32 * 1024 * 1024,
});
const pxPerPt = 96 / 72.27;
const bpToPx = 96 / 72;

function decodeXml(text) {
  return String(text).replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
}
function parseBbox(xhtml) {
  const pages = [];
  for (const page of xhtml.matchAll(/<page\b([^>]*)>([\s\S]*?)<\/page>/g)) {
    const words = [];
    for (const word of page[2].matchAll(/<word\b([^>]*)>([\s\S]*?)<\/word>/g)) {
      const attrs = Object.fromEntries([...word[1].matchAll(/([A-Za-z]+)="([^"]*)"/g)]
        .map(match => [match[1], match[2]]));
      words.push({text: decodeXml(word[2]), x: Number(attrs.xMin), y: Number(attrs.yMin),
        right: Number(attrs.xMax), bottom: Number(attrs.yMax)});
    }
    pages.push({words});
  }
  return pages;
}
const word = (page, text) => page.words.find(item => item.text.includes(text));

test('XeLaTeX image box geometry, in-image text and following lines agree', {
  skip: haveXeLaTeX ? false : 'xelatex not available',
}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2e-step3-'));
  try {
    const images = {
      en: String.raw`\documentclass[border=0pt]{standalone}
\begin{document}
\fbox{\parbox{4cm}{\centering English image\\second line}}
\end{document}
`,
      zh: String.raw`\documentclass[border=0pt]{standalone}
\usepackage[UTF8,fontset=fandol,scheme=plain]{ctex}
\begin{document}
\fbox{\parbox{3cm}{\centering 中文图像\\第二行}}
\end{document}
`,
      mixed: String.raw`\documentclass[border=0pt]{standalone}
\usepackage[UTF8,fontset=fandol,scheme=plain]{ctex}
\begin{document}
\fbox{\parbox{3.5cm}{\centering 中文 English\\混排 text}}
\end{document}
`,
    };
    for (const [name, source] of Object.entries(images)) {
      writeFileSync(join(root, `img-${name}.tex`), source);
      run('xelatex', ['-interaction=nonstopmode', '-halt-on-error', `img-${name}.tex`], root);
    }
    const sizes = {};
    for (const name of Object.keys(images)) {
      const info = run('pdfinfo', [`img-${name}.pdf`], root);
      const match = /Page size:\s+([\d.]+) x ([\d.]+) pts/.exec(info);
      assert.ok(match, `pdfinfo page size for ${name}`);
      sizes[name] = {width: Number(match[1]) * bpToPx, height: Number(match[2]) * bpToPx};
    }
    const variants = [
      {key: 'natural-en', file: 'en', source: '\\includegraphics{img-en.pdf}'},
      {key: 'width-en', file: 'en', source: '\\includegraphics[width=2cm]{img-en.pdf}'},
      {key: 'keep-en', file: 'en', source: '\\includegraphics[width=3cm,height=1cm,keepaspectratio]{img-en.pdf}'},
      {key: 'total-en', file: 'en', source: '\\includegraphics[totalheight=3cm]{img-en.pdf}'},
      {key: 'angle90-en', file: 'en', source: '\\includegraphics[angle=90]{img-en.pdf}'},
      {key: 'trim-en', file: 'en', source: '\\includegraphics[trim=5bp 2bp 5bp 2bp,clip]{img-en.pdf}'},
      {key: 'viewport-en', file: 'en', source: '\\includegraphics[viewport=4 2 60 30,clip]{img-en.pdf}'},
      {key: 'adjust-en', file: 'en', source: '\\adjustbox{max width=2cm}{\\includegraphics{img-en.pdf}}'},
      {key: 'graphbox-en', file: 'en', source: '\\includegraphics[align=c]{img-en.pdf}'},
      {key: 'width-zh', file: 'zh', source: '\\includegraphics[width=2cm]{img-zh.pdf}'},
      {key: 'angle90-mixed', file: 'mixed', source: '\\includegraphics[angle=90]{img-mixed.pdf}'},
    ];
    const probes = variants.map((variant, index) => {
      const box = variant.source.includes('\\adjustbox')
        ? `\\setbox0=\\hbox{${variant.source}}`
        : `\\setbox0=\\hbox{${variant.source}}`;
      return `${box}\\typeout{PROBE ${index} wd=\\the\\wd0 ht=\\the\\ht0 dp=\\the\\dp0}`;
    }).join('\n');
    const body = variants.map((variant, index) =>
      `\\noindent BEFOREZ\\par\n\\noindent ${variant.source}\\par\n\\noindent AFTERZ\\par\n\\clearpage`
    ).join('\n');
    writeFileSync(join(root, 'main.tex'), String.raw`\documentclass{article}
\usepackage{graphicx}
\usepackage{adjustbox}
\usepackage{graphbox}
\begin{document}
\typeout{CONTEXT baselineskip=\the\baselineskip ex=\the\fontdimen5\font}
${probes}
\clearpage
${body}
\end{document}
`);
    run('xelatex', ['-interaction=nonstopmode', '-halt-on-error', 'main.tex'], root);
    const log = readFileSync(join(root, 'main.log'), 'utf8');
    const contextMatch = /CONTEXT baselineskip=([\d.]+)pt\s*ex=([\d.]+)pt/.exec(log);
    assert.ok(contextMatch, 'context probe');
    const context = {baselineskip: Number(contextMatch[1]) * pxPerPt,
      ex: Number(contextMatch[2]) * pxPerPt};
    for (const [index, variant] of variants.entries()) {
      const probe = new RegExp(`PROBE ${index} wd=([\\d.]+)pt\\s*ht=([\\d.]+)pt\\s*dp=([\\d.]+)pt`).exec(log);
      assert.ok(probe, `TeX probe ${variant.key}`);
      const parsed = parseImageBlock(variant.source);
      assert.equal(parsed.type, 'documentImage', variant.key);
      const geometry = imageBoxGeometry(parsed.attrs, sizes[variant.file], context);
      assert.ok(geometry.complete, `${variant.key} geometry complete`);
      for (const [label, expected, actual] of [
        ['width', Number(probe[1]) * pxPerPt, geometry.width],
        ['height', Number(probe[2]) * pxPerPt, geometry.height],
        ['depth', Number(probe[3]) * pxPerPt, geometry.depth],
      ]) {
        assert.ok(Math.abs(expected - actual) < 0.08,
          `${variant.key} ${label}: TeX ${expected}, model ${actual}`);
      }
    }
    run(pdftotextBinary(), ['-bbox', 'main.pdf', 'main.xhtml'], root);
    const pages = parseBbox(readFileSync(join(root, 'main.xhtml'), 'utf8'));
    const measured = [];
    for (const [index, variant] of variants.entries()) {
      const page = pages[index];
      assert.ok(page, `pdf page ${index + 1} for ${variant.key}`);
      const before = word(page, 'BEFOREZ'), after = word(page, 'AFTERZ');
      assert.ok(before && after, `${variant.key} adjacent body markers on page ${index + 1}`);
      assert.ok(after.y > before.y, `${variant.key} following line is below`);
      measured.push({key: variant.key, gap: after.y - before.y,
        page: index + 1, before, after});
    }
    const natural = measured.find(entry => entry.key === 'natural-en');
    const naturalGeometry = imageBoxGeometry(parseImageBlock('\\includegraphics{img-en.pdf}').attrs,
      sizes.en, context);
    for (const entry of measured) {
      const variant = variants.find(item => item.key === entry.key);
      const parsed = parseImageBlock(variant.source);
      const geometry = imageBoxGeometry(parsed.attrs, sizes[variant.file], context);
      const predicted = geometry.totalHeight - naturalGeometry.totalHeight;
      if (Math.abs(predicted) < 0.5) continue;
      const observed = (entry.gap - natural.gap) * bpToPx;
      assert.ok(Math.abs(observed - predicted) < 1,
        `${entry.key} following line spacing: observed ${observed}px, model ${predicted}px`);
    }
    // In-image text is real PDF text, not a screenshot: it must be extracted on
    // the same page and, after a quarter turn, its axis-aligned box must swap.
    const naturalEn = pages[0];
    const rotatedEn = pages[variants.findIndex(item => item.key === 'angle90-en')];
    const naturalWord = word(naturalEn, 'English');
    const rotatedWord = word(rotatedEn, 'English');
    assert.ok(naturalWord && rotatedWord, 'English in-image text extractable');
    const naturalAspect = (naturalWord.right - naturalWord.x) / (naturalWord.bottom - naturalWord.y);
    const rotatedAspect = (rotatedWord.right - rotatedWord.x) / (rotatedWord.bottom - rotatedWord.y);
    assert.ok(rotatedAspect < naturalAspect / 2,
      `rotated in-image text bbox should turn upright (${naturalAspect} -> ${rotatedAspect})`);
    assert.ok(word(pages[variants.findIndex(item => item.key === 'width-zh')], '中文'),
      'Chinese in-image text extractable');
    assert.ok(word(pages[variants.findIndex(item => item.key === 'angle90-mixed')], 'English'),
      'mixed in-image text extractable');
    const trimmed = word(pages[variants.findIndex(item => item.key === 'trim-en')], 'English');
    assert.ok(trimmed && naturalWord, 'trimmed in-image text remains visible');
    assert.ok(trimmed.x < naturalWord.x - 1,
      `trim left shifts the visible text (${naturalWord.x} -> ${trimmed.x})`);
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});
