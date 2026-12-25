import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pdftotextBinary, popplerBinary} from './poppler-bin.mjs';

const have = command => {
  try {
    if (/[\\/]/.test(command) || command.endsWith('.exe')) {
      execFileSync(command, ['-v'], {stdio: 'ignore'});
      return true;
    }
    execFileSync(process.platform === 'win32' ? 'where' : 'which', [command], {stdio: 'ignore'});
    return true;
  } catch { return false; }
};
const haveXeLaTeX = have('xelatex');
const haveBbox = have(pdftotextBinary());
const haveFonts = have(popplerBinary('pdffonts'));
const haveCairo = have('pdftocairo');
const run = (command, args, cwd) => execFileSync(command, args, {
  cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 120_000,
  maxBuffer: 32 * 1024 * 1024,
});

const SHORT = 'Short';
const LONG = 'LongCaption alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu ' +
  'xi omicron pi rho sigma tau upsilon phi chi psi omega repeated words that wrap over more ' +
  'than one line in a narrow text column and let the final line alignment be checked exactly.';
const MIXED = '中文 English 混排题注第一行与第二行字符';

const options = [
  {id: 'P024', package: 'caption', option: ''},
  {id: 'P387', package: 'caption', option: 'font=normal,labelfont=bf,labelsep=quad'},
  {id: 'P388', package: 'caption', option: 'font=small,labelfont=bf,labelsep=period,justification=centerlast'},
  {id: 'P389', package: 'caption', option: 'font=small,labelfont=bf,labelsep=period,justification=justified,singlelinecheck=no'},
  {id: 'P390', package: 'caption', option: 'font=small,labelfont=bf,labelsep=period,justification=raggedright,singlelinecheck=no'},
  {id: 'P391', package: 'caption', option: 'labelsep=newline'},
  {id: 'P737', package: 'caption', option: 'font={small,color=lredblack},labelfont=bf,labelsep=period,singlelinecheck=no'},
  {id: 'P738', package: 'caption', option: 'font=small,justification=centerlast'},
  {id: 'P739', package: 'caption', option: 'font=small,labelfont=bf,labelsep=period,justification=justified,singlelinecheck=no'},
  {id: 'P740', package: 'caption', option: 'font=small,labelfont=bf,labelsep=period'},
  {id: 'P741', package: 'caption', option: 'font=small,labelfont=bf,labelsep=period,singlelinecheck=no'},
  {id: 'P742', package: 'caption', option: 'format=hang,font=bf'},
  {id: 'P743', package: 'caption', option: 'labelfont={bf},textfont={it}'},
  {id: 'P744', package: 'caption', option: 'labelfont=sl,font=small,width=0.9\\textwidth'},
  {id: 'P220', package: 'caption2', option: 'bf,footnotesize'},
];

const figure = caption => `\\begin{figure}[htbp]\\centering\\rule{3cm}{1cm}\\caption{${caption}}\\end{figure}`;
function source(variant) {
  return String.raw`\documentclass[10pt]{article}
\usepackage[margin=2.5cm]{geometry}
\usepackage[UTF8,fontset=fandol,scheme=plain]{ctex}
\usepackage{xcolor}
\definecolor{lredblack}{RGB}{153,0,0}
\usepackage[${variant.option}]{${variant.package}}
\typeout{TEXTWIDTH=\the\textwidth}
\begin{document}
${figure(SHORT)}
\clearpage
${figure(LONG)}
\clearpage
${figure(MIXED)}
\end{document}
`;
}

function topcaptionSource() {
  return String.raw`\documentclass[10pt]{article}
\usepackage[margin=2.5cm]{geometry}
\usepackage[UTF8,fontset=fandol,scheme=plain]{ctex}
\usepackage{topcapt}
\typeout{TEXTWIDTH=\the\textwidth}
\begin{document}
\begin{table}[htbp]\centering
\topcaption[Short]{Top caption}
\begin{tabular}{ll}
TOPROW & value \\
\end{tabular}
\end{table}
\end{document}
`;
}

function bboxPages(pdf, cwd) {
  run(pdftotextBinary(), ['-bbox', '-enc', 'UTF-8', pdf, pdf.replace(/\.pdf$/, '.xhtml')], cwd);
  const xhtml = readFileSync(join(cwd, pdf.replace(/\.pdf$/, '.xhtml')), 'utf8');
  return [...xhtml.matchAll(/<page\b([^>]*)>([\s\S]*?)<\/page>/g)].map(match => {
    const words = [];
    for (const word of match[2].matchAll(/<word\b([^>]*)>([\s\S]*?)<\/word>/g)) {
      const attrs = Object.fromEntries([...word[1].matchAll(/([A-Za-z]+)="([^"]*)"/g)]
        .map(attribute => [attribute[1], attribute[2]]));
      words.push({text: word[2].replace(/&lt;/g, '<').replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&'),
      x: Number(attrs.xMin), y: Number(attrs.yMin),
      right: Number(attrs.xMax), bottom: Number(attrs.yMax)});
    }
    return {words, height: Number(/height="([\d.]+)"/.exec(match[1])?.[1] ?? 842)};
  });
}

function contentRows(page) {
  const words = page.words.filter(word => !(/^\d+$/.test(word.text) && word.y > page.height - 90));
  const rows = [];
  for (const word of [...words].sort((a, b) => a.y - b.y || a.x - b.x)) {
    const row = rows.find(candidate => Math.abs(candidate.top - word.y) <= 3);
    if (row) {
      row.words.push(word);
      row.top = Math.min(row.top, word.y);
      row.bottom = Math.max(row.bottom, word.bottom);
      row.left = Math.min(row.left, word.x);
      row.right = Math.max(row.right, word.right);
    } else rows.push({top: word.y, bottom: word.bottom, left: word.x,
      right: word.right, words: [word]});
  }
  return rows;
}

const rowText = row => row.words.map(word => word.text).join('');

test('XeLaTeX caption options, single/multi-line, languages and topcaption agree with the shared model', {
  skip: haveXeLaTeX && haveBbox && haveFonts ? false : 'xelatex/pdftotext/pdffonts not available',
}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2e-step4-'));
  const measured = {};
  try {
    for (const variant of options) {
      const name = variant.id;
      writeFileSync(join(root, `${name}.tex`), source(variant));
      run('xelatex', ['-interaction=nonstopmode', '-halt-on-error', `${name}.tex`], root);
      const log = readFileSync(join(root, `${name}.log`), 'utf8');
      const textwidthPt = Number(/TEXTWIDTH=([\d.]+)pt/.exec(log)?.[1]);
      assert.ok(Number.isFinite(textwidthPt), `${name} textwidth probe`);
      const textwidth = textwidthPt * 72 / 72.27;
      const pages = bboxPages(`${name}.pdf`, root);
      assert.equal(pages.length, 3, `${name} page count`);
      const shortRows = contentRows(pages[0]);
      const longRows = contentRows(pages[1]);
      const mixedRows = contentRows(pages[2]);
      assert.ok(shortRows.length >= 1 && longRows.length >= 2, `${name} caption rows`);
      assert.match(rowText(shortRows[0]), /Figure/, `${name} label`);
      const mixedText = mixedRows.map(rowText).join(' ');
      assert.match(mixedText, /中文/, `${name} Chinese caption text`);
      assert.match(mixedText, /English/, `${name} mixed caption text`);
      const fonts = run(popplerBinary('pdffonts'), [`${name}.pdf`], root);

      if (variant.id === 'P391') {
        assert.ok(shortRows.length >= 2, 'newline separator keeps the label on its own line');
        assert.match(rowText(shortRows[0]), /Figure/);
        assert.match(rowText(shortRows[1]), /Short/);
      } else {
        assert.equal(shortRows.length, 1, `${name} short caption stays on one line`);
      }

      if (['P024', 'P388'].includes(variant.id)) {
        const shortCenter = (shortRows[0].left + shortRows[0].right) / 2;
        const longCenter = (longRows[0].left + longRows[0].right) / 2;
        assert.ok(Math.abs(shortCenter - longCenter) < 4,
          `${name} singlelinecheck centres a short caption`);
      }
      if (['P389', 'P390', 'P741', 'P737'].includes(variant.id)) {
        assert.ok(Math.abs(shortRows[0].left - longRows[0].left) < 2,
          `${name} singlelinecheck=no keeps the short caption at the left margin`);
      }
      if (variant.id === 'P388' || variant.id === 'P738') {
        const first = longRows[0], last = longRows[longRows.length - 1];
        assert.ok(Math.abs((first.left + first.right) / 2 - (last.left + last.right) / 2) < 4,
          `${name} centerlast centres the final line`);
      }
      if (variant.id === 'P389' || variant.id === 'P739') {
        const first = longRows[0], last = longRows[longRows.length - 1];
        assert.ok(Math.abs(first.left - last.left) < 2,
          `${name} justified final line starts at the left margin`);
      }
      if (variant.id === 'P390') {
        const first = longRows[0], last = longRows[longRows.length - 1];
        assert.ok(Math.abs(first.left - last.left) < 2,
          `${name} raggedright final line starts at the left margin`);
        assert.ok(last.right < first.right - 1, `${name} raggedright does not justify the last line`);
      }
      if (variant.id === 'P742') {
        const first = longRows[0], second = longRows[1];
        assert.ok(second.left > first.left + 5,
          `${name} continuation line hangs under the caption text (${first.left} -> ${second.left})`);
        assert.match(fonts, /(?:Bold|Medi|Black)/i, `${name} bold caption font`);
      }
      if (variant.id === 'P743') {
        assert.match(fonts, /(?:Bold|Medi|Black)/i, `${name} bold label font`);
        assert.match(fonts, /(?:Italic|Oblique)/i, `${name} italic caption text font`);
      }
      if (variant.id === 'P744') {
        const width = longRows[0].right - longRows[0].left;
        assert.ok(Math.abs(width - 0.9 * textwidth) < 4,
          `${name} caption width ${width.toFixed(1)}bp vs 0.9 textwidth ${(0.9 * textwidth).toFixed(1)}bp`);
      }
      if (variant.id === 'P387' || variant.id === 'P220') {
        assert.match(fonts, /(?:Bold|Medi|Black)/i, `${name} bold label font`);
      }
      if (variant.id === 'P737' && haveCairo) {
        const prefix = join(root, `${name}-page.svg`);
        run('pdftocairo', ['-svg', '-f', '1', '-l', '1', `${name}.pdf`, prefix], root);
        const svgFile = readdirSync(root).find(file => file.startsWith(`${name}-page`) && file.endsWith('.svg'));
        assert.ok(svgFile, `${name} svg output`);
        const svg = readFileSync(join(root, svgFile), 'utf8');
        const fills = [...svg.matchAll(/(?:fill|stroke)(?::\s*|=")(?:rgb|rgba)\(([^)]+)\)/g)].map(match => match[1]);
        const red = fills.some(value => {
          const percent = value.includes('%');
          const parts = value.split(',').map(part => Number.parseFloat(part));
          const [r, g] = parts;
          return r > (percent ? 50 : 128) && g < (percent ? 35 : 90);
        });
        assert.ok(red, `${name} applies the defined lredblack colour`);
      }
      measured[name] = {shortHeight: shortRows[0].bottom - shortRows[0].top};
    }

    writeFileSync(join(root, 'P1053.tex'), topcaptionSource());
    run('xelatex', ['-interaction=nonstopmode', '-halt-on-error', 'P1053.tex'], root);
    const topPages = bboxPages('P1053.pdf', root);
    const topRows = contentRows(topPages[0]);
    const captionRow = topRows.find(row => /Topcaption|Top caption/.test(rowText(row)));
    const tableRow = topRows.find(row => /TOPROW/.test(rowText(row)));
    assert.ok(captionRow && tableRow, 'P1053 caption and table rows');
    assert.ok(captionRow.top < tableRow.top, 'P1053 topcaption is above the table object');
    assert.match(rowText(captionRow), /Table/, 'P1053 keeps the table counter label');

    const blackHeight = measured.P024.shortHeight;
    const footnoteHeight = measured.P220.shortHeight;
    assert.ok(footnoteHeight / blackHeight > 0.7 && footnoteHeight / blackHeight < 0.92,
      `caption2 footnotesize ratio ${(footnoteHeight / blackHeight).toFixed(3)}`);
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});

test('an undefined caption colour is a real XeLaTeX error, not a guessed colour', {
  skip: haveXeLaTeX ? false : 'xelatex not available',
}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2e-step4-color-'));
  try {
    writeFileSync(join(root, 'missing.tex'), String.raw`\documentclass{article}
\usepackage{xcolor}
\usepackage[font={small,color=lredblack},labelfont=bf,labelsep=period]{caption}
\begin{document}
\begin{figure}\centering\rule{2cm}{1cm}\caption{Colour}\end{figure}
\end{document}
`);
    assert.throws(() => run('xelatex', ['-interaction=nonstopmode', '-halt-on-error', 'missing.tex'], root));
    const log = readFileSync(join(root, 'missing.log'), 'utf8');
    assert.match(log, /Undefined color/i);
    assert.match(log, /lredblack/);
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});
