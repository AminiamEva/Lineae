// Step 1 baseline generator: compile the Chinese fixtures with XeLaTeX, extract
// machine-readable coordinates from the PDF (pdftotext -bbox), the TOC entries
// from .toc, and the LIENAE probe lines from .log.
//
// Run: node tests/chinese-xelatex.spec.mjs [--fixture name]
// Output: tests/fixtures/chinese/expected/<name>.json and _meta.json; fixtures
// that are expected to be rejected (compile errors) go to expected-errors/ so
// the compiling-baseline suite keeps asserting ok=true for every snapshot.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {pdftotextBinary, popplerBinary} from './poppler-bin.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const fixturesDir = join(root, 'tests', 'fixtures', 'chinese');
const expectedDir = join(fixturesDir, 'expected');
const expectedErrorsDir = join(fixturesDir, 'expected-errors');
const buildRoot = join(fixturesDir, 'build');

const CONVERSION = {
  pdfPtToCssPx: 96 / 72,
  cssPxPerTexPt: 96 / 72.27,
  texPtPerCssPx: 72.27 / 96,
};

// Prefer the poppler tools that ship with the pinned TeX Live next to
// xelatex; Git Bash may otherwise resolve Xpdf's pdftotext, which lacks -bbox.
const texBin = (() => {
  try {
    const path = execFileSync('kpsewhich', ['--var-value', 'SELFAUTOLOC'], { encoding: 'utf8' }).trim();
    return path || null;
  } catch { return null; }
})();
function tool(name) {
  if (name === 'pdftotext' || name === 'pdffonts' || name === 'pdfinfo') return popplerBinary(name);
  const candidate = texBin ? join(texBin, process.platform === 'win32' ? `${name}.exe` : name) : null;
  return candidate && existsSync(candidate) ? candidate : name;
}

function run(command, args, options = {}) {
  return execFileSync(command, args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 16 * 1024 * 1024,
    ...options,
  });
}

function tryRun(command, args, options = {}) {
  try { return run(command, args, options); } catch { return null; }
}

function hasCommand(command, args) {
  try { execFileSync(command, args, { stdio: 'ignore' }); return true; }
  catch (error) { return error.code !== 'ENOENT' && error.code !== 'EACCES'; }
}

function kpse(which) {
  const value = tryRun('kpsewhich', [which]);
  return value ? value.trim() : null;
}

function sha256File(path) {
  if (!path || !existsSync(path)) return null;
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

function decodeXml(text) {
  return String(text)
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'").replace(/&amp;/g, '&')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)));
}

function attributes(source) {
  return Object.fromEntries([...source.matchAll(/([^\s=]+)="([^"]*)"/g)].map(match => [match[1], match[2]]));
}
function fillNone(attrs) {
  return attrs.fill === 'none' || /fill:none/.test(attrs.style || '');
}
function strokeWidth(attrs) {
  return Number(attrs['stroke-width'] ?? /stroke-width:([\d.]+)/.exec(attrs.style || '')?.[1] ?? 0);
}
function strokeColor(attrs) {
  const color = attrs.stroke ?? /stroke:(rgb\([^)]*\))/.exec(attrs.style)?.[1] ?? null;
  return color ? color.replace(/\s+/g, '') : null;
}
function fillInk(attrs) {
  return /fill:rgb\(([\d.]+)%,([\d.]+)%,([\d.]+)%\)/.exec(attrs.style ?? '')
    || /rgb\(([\d.]+)%,\s*([\d.]+)%,\s*([\d.]+)%\)/.exec(attrs.fill ?? '');
}

function groupLines(words) {
  const lines = [];
  for (const word of [...words].sort((a, b) => a.y - b.y || a.x - b.x)) {
    let line = lines.find(candidate => Math.abs(candidate.y - word.y) < Math.max(2, word.h * 0.4));
    if (!line) {
      line = { y: word.y, baseline: word.y + word.h, x: word.x, xMax: word.x + word.w, texts: [] };
      lines.push(line);
    }
    line.y = Math.min(line.y, word.y);
    line.baseline = Math.max(line.baseline, word.y + word.h);
    line.x = Math.min(line.x, word.x);
    line.xMax = Math.max(line.xMax, word.x + word.w);
    line.texts.push(word.text);
  }
  return lines
    .sort((a, b) => a.y - b.y || a.x - b.x)
    .map(line => ({ y: Number(line.y.toFixed(3)), baseline: Number(line.baseline.toFixed(3)), x: Number(line.x.toFixed(3)), xMax: Number(line.xMax.toFixed(3)), text: line.texts.join('') }));
}

function parseBbox(xhtml) {
  const pages = [];
  for (const page of xhtml.matchAll(/<page\b([^>]*)>([\s\S]*?)<\/page>/g)) {
    const pageAttrs = attributes(page[1]);
    const words = [];
    for (const word of page[2].matchAll(/<word\b([^>]*)>([\s\S]*?)<\/word>/g)) {
      const attrs = attributes(word[1]);
      const x = Number(attrs.xMin), y = Number(attrs.yMin);
      const xMax = Number(attrs.xMax), yMax = Number(attrs.yMax);
      words.push({
        text: decodeXml(word[2]),
        x: Number(x.toFixed(3)), y: Number(y.toFixed(3)),
        w: Number((xMax - x).toFixed(3)), h: Number((yMax - y).toFixed(3)),
      });
    }
    pages.push({ width: Number(pageAttrs.width), height: Number(pageAttrs.height), words, lines: groupLines(words) });
  }
  return pages;
}

function balanced(text, start) {
  let depth = 0;
  for (let index = start; index < text.length; index++) {
    const char = text[index];
    if (char === '\\') { index++; continue; }
    if (char === '{') depth++;
    else if (char === '}') {
      depth--;
      if (depth === 0) return { content: text.slice(start + 1, index), end: index + 1 };
    }
  }
  return { content: text.slice(start + 1), end: text.length };
}

function stripTex(value) {
  return String(value)
    .replace(/\\numberline\s*\{[^}]*\}/g, '')
    .replace(/\\hspace\*?\s*\{[^}]*\}/g, '')
    .replace(/\\[a-zA-Z@]+\*?(\[[^\]]*\])?/g, '')
    .replace(/[{}]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseToc(text) {
  const entries = [];
  let index = 0;
  while ((index = text.indexOf('\\contentsline', index)) >= 0) {
    let cursor = index + '\\contentsline'.length;
    const skip = () => { while (cursor < text.length && /\s/.test(text[cursor])) cursor++; };
    skip();
    if (text[cursor] !== '{') { index = cursor; continue; }
    const level = balanced(text, cursor); cursor = level.end;
    skip();
    if (text[cursor] !== '{') { index = cursor; continue; }
    const title = balanced(text, cursor); cursor = title.end;
    skip();
    let page = '';
    if (text[cursor] === '{') { const group = balanced(text, cursor); page = group.content; cursor = group.end; }
    skip();
    let anchor = '';
    if (text[cursor] === '{') { const group = balanced(text, cursor); anchor = group.content; cursor = group.end; }
    const rawTitle = title.content;
    const numberMatch = /^\\numberline\s*\{([^}]*)\}([\s\S]*)$/.exec(rawTitle.trim());
    const partMatch = numberMatch ? null : /^([IVXLCDM]+)\\hspace\s*\*?\s*\{[^}]*\}([\s\S]*)$/.exec(rawTitle.trim());
    const number = numberMatch ? numberMatch[1].trim() : partMatch ? partMatch[1].trim() : '';
    const heading = numberMatch ? numberMatch[2] : partMatch ? partMatch[2] : rawTitle;
    entries.push({
      level: level.content.trim(),
      number,
      title: heading.trim(),
      plain: stripTex(heading),
      page: page.trim(),
      anchor: anchor.trim(),
      rawTitle,
    });
    index = cursor;
  }
  return entries;
}

function parseTocParameters(path) {
  if (!path || !existsSync(path)) return null;
  const text = readFileSync(path, 'utf8');
  const levels = {};
  for (const match of text.matchAll(/\\l@([a-zA-Z]+)[^\n]*?\\@dottedtocline\{(\d+)\}\{([\d.]+)em\}\{([\d.]+)em\}/g)) {
    levels[match[1]] = { depth: Number(match[2]), indent: Number(match[3]), numwidth: Number(match[4]), dotted: true };
  }
  for (const match of text.matchAll(/\\newcommand\*?\\l@(section|chapter|part)\b/g)) {
    if (!levels[match[1]]) levels[match[1]] = { dotted: false };
  }
  return { path, levels };
}

function parseLog(log) {
  const probes = {};
  for (const line of log.split(/\r?\n/)) {
    const match = /^LIENAE[-\s]+(.+)$/.exec(line.trim());
    if (!match) continue;
    const split = match[1].indexOf('=');
    if (split < 0) continue;
    probes[match[1].slice(0, split).trim()] = match[1].slice(split + 1).trim();
  }
  return {
    probes,
    missing: [...log.matchAll(/Missing character: There is no (.*?) in font/g)].map(match => match[1]),
    overfull: (log.match(/Overfull \\hbox/g) || []).length,
    underfull: (log.match(/Underfull \\hbox/g) || []).length,
  };
}

function parseFonts(pdf) {
  const output = run(tool('pdffonts'), [pdf]);
  const rows = [];
  for (const line of output.split(/\r?\n/).slice(2)) {
    if (!line.trim()) continue;
    // Font names can be as wide as the column, leaving a single separating
    // space, so anchor on the fixed right-hand columns instead.
    const match = /^(.*?)\s+(CID Type 0C|CID Type 2|CID Type 0|CID TrueType|Type 1C|Type 1|Type 3|TrueType)\s+(\S+)\s+(yes|no)\s+(yes|no)\s+(yes|no)\s+\d+\s+\d+$/.exec(line.trim());
    if (!match) continue;
    const [, name, type, encoding, embedded, subset, unicode] = match;
    const prefix = /^([A-Z]{6})\+/.exec(name)?.[1] ?? null;
    rows.push({
      name,
      prefix,
      base: name.replace(/^[A-Z]{6}\+/, '').replace(/-Identity-[HV]$/, ''),
      type, encoding,
      embedded: embedded === 'yes',
      subset: subset === 'yes',
      unicode: unicode === 'yes',
    });
  }
  return rows;
}

// Per-line embedded font evidence. poppler's XML reports the subset family
// without the style suffix; join it to pdffonts' full PostScript name.
function parseSpans(pdf, fonts) {
  let xml = '';
  try { xml = run(tool('pdftohtml'), ['-xml', '-i', '-stdout', pdf]); } catch { return []; }
  const byPrefix = new Map(fonts.filter(font => font.prefix).map(font => [font.prefix, font.base]));
  const pages = [];
  for (const page of xml.matchAll(/<page\b([^>]*)>([\s\S]*?)<\/page>/g)) {
    const specs = new Map();
    for (const spec of page[2].matchAll(/<fontspec\b([^>]*)\/>/g)) {
      const attrs = attributes(spec[1]);
      const family = attrs.family || '';
      const prefix = family.slice(0, 6);
      specs.set(attrs.id, { family, base: byPrefix.get(prefix) ?? family.replace(/^[A-Z]{6}\+/, ''), size: Number(attrs.size) });
    }
    const spans = [];
    for (const text of page[2].matchAll(/<text\b([^>]*)>([\s\S]*?)<\/text>/g)) {
      const attrs = attributes(text[1]);
      const spec = specs.get(attrs.font) ?? { family: '', base: '', size: Number(attrs.height) };
      const value = decodeXml(text[2].replace(/<[^>]+>/g, ''));
      if (!value.trim()) continue;
      spans.push({
        text: value,
        bold: /<b>/.test(text[2]),
        font: spec.base,
        family: spec.family,
        size: spec.size,
        x: Number(((Number(attrs.left) || 0) * 72 / 96).toFixed(3)),
        y: Number(((Number(attrs.top) || 0) * 72 / 96).toFixed(3)),
      });
    }
    pages.push(spans);
  }
  return pages;
}

// Horizontal rule geometry (booktabs/midrule) from the vector PDF. Text
// bounding boxes cannot tell a top rule from a cell baseline, so the table
// baselines need the actual stroked paths.
function parseRules(pdf, pageCount, outDir, name, panels, diagonals) {
  const pages = [];
  for (let page = 1; page <= pageCount; page++) {
    const svgPath = join(outDir, `${name}-${page}.svg`);
    try {
      run(tool('pdftocairo'), ['-svg', '-f', String(page), '-l', String(page), pdf, svgPath]);
    } catch {
      pages.push([]);
      continue;
    }
    if (!existsSync(svgPath)) { pages.push([]); continue; }
    const svg = readFileSync(svgPath, 'utf8');
    const rules = [],rectangles=[],diagonalPaths=[];
    for (const match of svg.matchAll(/<path\b([^>]*)\/>/g)) {
      const attrs = attributes(match[1]);
      if(panels&&!attrs.transform&&attrs.d){
        const ink=fillInk(attrs);
        const points=/^M\s+([\d.]+)\s+([\d.]+)\s+L\s+([\d.]+)\s+([\d.]+)\s+L\s+([\d.]+)\s+([\d.]+)\s+L\s+([\d.]+)\s+([\d.]+)\s+Z/.exec(attrs.d.trim());
        if(ink&&points){
          const [x1,y1,x2,y2,x3,y3,x4,y4]=points.slice(1).map(Number);
          if(x1===x4&&x2===x3&&y1===y2&&y3===y4){
            const color='#'+ink.slice(1).map(channel=>Math.round(Number(channel)*255/100).toString(16).padStart(2,'0')).join('');
            rectangles.push({color,x:Math.min(x1,x2),y:Math.min(y1,y3),width:Math.abs(x2-x1),height:Math.abs(y1-y3)});
          }
        }
      }
      if (!fillNone(attrs) || !attrs.d || !attrs.transform) continue;
      const matrix = /matrix\(([^)]+)\)/.exec(attrs.transform);
      const d = /^M\s+(-?[\d.]+)\s+(-?[\d.]+)\s+L\s+(-?[\d.]+)\s+(-?[\d.]+)$/.exec(attrs.d.trim());
      if (!matrix || !d) continue;
      const [a, b, c, d0, e, f] = matrix[1].split(',').map(Number);
      const [x1, y1, x2, y2] = d.slice(1).map(Number);
      // SVG matrix(a b c d e f): x'=a*x+c*y+e, y'=b*x+d*y+f.
      const yLine = b * x1 + d0 * y1 + f;
      const xLine = a * x1 + c * y1 + e;
      const xLine2 = a * x2 + c * y2 + e;
      const yLine2 = b * x2 + d0 * y2 + f;
      const width=strokeWidth(attrs)*Math.abs(a);
      const dashedTable=/^block-2d-(?:arydshln|combinations)/.test(name);
      if (Math.abs(yLine-yLine2) > (dashedTable?.001:1)) {
        if(diagonals)diagonalPaths.push({x:xLine,y:yLine,x2:xLine2,y2:yLine2,width,
          color:strokeColor(attrs)});
        continue;
      }
      rules.push({
        x: Number(Math.min(xLine, xLine2).toFixed(3)),
        xMax: Number(Math.max(xLine, xLine2).toFixed(3)),
        y: Number(yLine.toFixed(3)),
        width: Number(width.toFixed(3)),
        ...(panels&&{color:strokeColor(attrs)}),
      });
    }
    if(name==='block-2d-slashbox'){
      // In this fixture the first embedded font is the LaTeX picture line
      // font. XeTeX draws each diagonal as a row of copies of one glyph.
      const runs=new Map();
      for(const match of svg.matchAll(/<use xlink:href="#(glyph0-[1-9]\d*)" x="([^"]+)" y="([^"]+)"\/>/g)){
        if(!runs.has(match[1]))runs.set(match[1],[]);
        runs.get(match[1]).push({x:Number(match[2]),y:Number(match[3])});
      }
      for(const run of runs.values()){
        const [first,next]=run,last=run.at(-1);
        if(!next||next.x<=first.x)continue;
        const dx=next.x-first.x,dy=next.y-first.y;
        const raise=Math.max(0,dy);
        diagonalPaths.push({x:first.x,y:first.y-raise,x2:last.x+dx,y2:last.y+dy-raise,
          width:.4*72/72.27,color:'rgb(0%,0%,0%)'});
      }
    }
    pages.push(rules.sort((left, right) => left.y - right.y || left.x - right.x));
    if(panels)panels.push(rectangles);
    if(diagonals)diagonals.push(diagonalPaths);
  }
  return pages;
}

// Decimal columns align the separator's leading edge, so the glyph x position
// (or the right edge of an unseparated integer) is the contract to compare.
function parseDecimalAnchors(pdf,pages,outDir,name){
  const anchors=[];
  for(let page=1;page<=pages.length;page++){
    const svgPath=join(outDir,`${name}-${page}.svg`);
    if(!existsSync(svgPath))continue;
    const svg=readFileSync(svgPath,'utf8');
    const glyphs=[...svg.matchAll(/<use xlink:href="#([^"]+)" x="([-\d.]+)" y="([-\d.]+)"\/>/g)]
      .map(match=>({href:match[1],x:Number(match[2]),y:Number(match[3])}));
    for(const word of pages[page-1].words){
      if(word.y>pages[page-1].height/2||word.h<7||!/^[-\u2212]?[.,]?\d+(?:[.,]\d+)?$/.test(word.text))continue;
      const row=glyphs.filter(glyph=>glyph.y>=word.y-.5&&glyph.y<=word.y+word.h+.5&&
        glyph.x>=word.x-1&&glyph.x<=word.x+word.w+1).sort((left,right)=>left.x-right.x);
      if(row.length!==word.text.length)continue;
      const index=word.text.search(/[.,]/);
      anchors.push({page,text:word.text,x:word.x,y:word.y,
        anchor:index>=0?row[index].x:word.x+word.w});
    }
  }
  return anchors;
}

function compileOne(texPath) {
  const name = basename(texPath, '.tex');
  const outDir = join(buildRoot, name);
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });
  copyFileSync(texPath, join(outDir, `${name}.tex`));
  // Three passes: the first run writes the .toc, the second let the TOC \write
  // entries reflect the final page numbers after the TOC itself changed length.
  for (let pass = 1; pass <= 3; pass++) {
    try {
      run('xelatex', ['-interaction=nonstopmode', '-halt-on-error', `${name}.tex`], { cwd: outDir });
    } catch (error) {
      const output = `${error.stdout || ''}\n${error.stderr || ''}`;
      return { name, ok: false, error: output.slice(-4000) };
    }
  }
  const pdf = join(outDir, `${name}.pdf`);
  if (!existsSync(pdf)) return { name, ok: false, error: 'no PDF produced' };
  const bboxPath = join(outDir, `${name}.bbox.xhtml`);
  run(tool('pdftotext'), ['-bbox', pdf, bboxPath]);
  const pages = parseBbox(readFileSync(bboxPath, 'utf8'));
  const fonts = /^pr56-/.test(name) ? parseFonts(pdf) : [];
  const spans = /^pr56-/.test(name) ? parseSpans(pdf, fonts) : [];
  const panels = /^block-2d-(?:colortbl|arydshln|tabu-styles)/.test(name)?[]:null;
  const diagonals = /^block-2d-(?:diagbox|slashbox|arydshln|collcell|combinations|tabu-styles)/.test(name)?[]:null;
  const rules = /^(?:pr56-visual-table|block-2d-(?:baseline|array-outer-rules|booktabs|hhline|nccrules|longtable-(?:rules|widths)|colortbl|tabls|diagbox|slashbox|arydshln|collcell|combinations|dcolumn|desctabular|threeparttable|tabu-(?:target|spread|styles|align|longtabu)))/.test(name)
    ? parseRules(pdf, pages.length, outDir, name,panels,diagonals) : [];
  const decimalAnchors = name==='block-2d-dcolumn' ? parseDecimalAnchors(pdf,pages,outDir,name) : null;
  const tocPath = join(outDir, `${name}.toc`);
  const toc = existsSync(tocPath) ? parseToc(readFileSync(tocPath, 'utf8')) : [];
  const logPath = join(outDir, `${name}.log`);
  const log = existsSync(logPath) ? readFileSync(logPath, 'utf8') : '';
  const diagnostics = parseLog(log);
  return {
    name,
    ok: true,
    sourceHash: sha256File(texPath),
    pages,
    ...(spans.length ? { fonts, spans } : {}),
    ...(rules.length ? { rules } : {}),
    ...(panels&&{panels}),
    ...(diagonals&&{diagonals}),
    ...(decimalAnchors?.length&&{decimalAnchors}),
    toc,
    probes: diagnostics.probes,
    diagnostics: { missing: diagnostics.missing, overfull: diagnostics.overfull, underfull: diagnostics.underfull },
  };
}

function main() {
  const args = process.argv.slice(2);
  const fixtureArg = args.indexOf('--fixture');
  const only = fixtureArg >= 0 ? args[fixtureArg + 1] : null;
  if (!hasCommand('xelatex', ['--version'])) {
    console.error('xelatex not found; install a fixed TeX Live with ctex/xeCJK.');
    process.exit(1);
  }
  if (!hasCommand(pdftotextBinary(), ['-v'])) {
    console.error('pdftotext not found; install poppler-utils.');
    process.exit(1);
  }
  mkdirSync(expectedDir, { recursive: true });
  mkdirSync(expectedErrorsDir, { recursive: true });
  mkdirSync(buildRoot, { recursive: true });
  const fixtures = readdirSync(fixturesDir)
    .filter(file => file.endsWith('.tex') && (!only || file === `${only}.tex`))
    .sort();
  const meta = {
    generatedBy: 'tests/chinese-xelatex.spec.mjs',
    xetex: (tryRun('xelatex', ['--version']) || '').split(/\r?\n/).slice(0, 2).join(' ').trim(),
    kpathsea: (tryRun('kpsewhich', ['--version']) || '').split(/\r?\n/)[0].trim(),
    paths: {
      ctex: kpse('ctex.sty'),
      xeCJK: kpse('xeCJK.sty'),
      ctexart: kpse('ctexart.cls'),
      article: kpse('article.cls'),
      book: kpse('book.cls'),
      report: kpse('report.cls'),
      fandolSongRegular: kpse('FandolSong-Regular.otf'),
    },
    hashes: {},
    conversion: CONVERSION,
    fixtures: [],
  };
  for (const [key, path] of Object.entries(meta.paths)) meta.hashes[key] = sha256File(path);
  meta.tocParameters = {
    article: parseTocParameters(meta.paths.article),
    book: parseTocParameters(meta.paths.book),
    report: parseTocParameters(meta.paths.report),
  };
  for (const file of fixtures) {
    process.stdout.write(`[chinese] ${file} ... `);
    const result = compileOne(join(fixturesDir, file));
    if (!result.ok) {
      console.log('FAILED');
      console.error(result.error);
      writeFileSync(join(expectedErrorsDir, `${basename(file, '.tex')}.json`), JSON.stringify(result, null, 1) + '\n', 'utf8');
      meta.fixtures.push({ name: result.name, ok: false });
      continue;
    }
    writeFileSync(join(expectedDir, `${result.name}.json`), JSON.stringify(result, null, 1) + '\n', 'utf8');
    meta.fixtures.push({
      name: result.name,
      ok: true,
      sourceHash: result.sourceHash,
      pages: result.pages.length,
      words: result.pages.reduce((sum, page) => sum + page.words.length, 0),
      tocEntries: result.toc.length,
      probes: Object.keys(result.probes).length,
    });
    console.log(`ok (${result.pages.length}p, ${result.pages.reduce((sum, page) => sum + page.words.length, 0)} words, ${result.toc.length} toc)`);
  }
  if (!only) writeFileSync(join(expectedDir, '_meta.json'), JSON.stringify(meta, null, 1) + '\n', 'utf8');
  console.log(`[chinese] wrote ${expectedDir}`);
}

main();
