import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {copyFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {loadEnvironmentDefinitions} from '../apps/web/latex/environment-definitions.mjs';
import {importBlocks} from '../apps/web/src/editor/latex-codec.js';
import {
  layoutLiteralLineBoxes, literalBoxProfile,
} from '../apps/web/src/typesetting/paragraph-layout.js';

const fixtureRoot = new URL('./fixtures/xelatex-3e/', import.meta.url);
const fixtureFile = rel => fileURLToPath(new URL(rel, fixtureRoot));
const fixture = rel => readFileSync(fixtureFile(rel), 'utf8');

const have = command => {
  try { execFileSync(process.platform === 'win32' ? 'where' : 'which', [command], {stdio: 'ignore'}); return true; }
  catch { return false; }
};
const havePyMuPDF = () => {
  try { execFileSync('python', ['-c', 'import pymupdf'], {stdio: 'ignore'}); return true; }
  catch { return false; }
};
const skip = !have('xelatex') ? 'xelatex not available'
  : !have('pdffonts') ? 'pdffonts not available'
  : !havePyMuPDF() ? 'PyMuPDF not available' : false;
const env = {...process.env, PYTHONIOENCODING: 'utf-8'};
const run = (command, args, cwd) => execFileSync(command, args, {
  cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 240_000,
  maxBuffer: 32 * 1024 * 1024, env,
});

const probeSource = String.raw`
import json, os, sys
import pymupdf
root, name = sys.argv[1], sys.argv[2]
doc = pymupdf.open(os.path.join(root, name + '.pdf'))
pages = []
for page in doc:
    spans = []
    for block in page.get_text('rawdict')['blocks']:
        if block.get('type') != 0:
            continue
        for line in block.get('lines', []):
            for span in line.get('spans', []):
                chars = []
                for ch in span.get('chars', []):
                    value = ch.get('c')
                    code = ord(value) if isinstance(value, str) else (value if isinstance(value, int) else ord(str(value)))
                    chars.append({
                        'c': code,
                        'origin': [round(ch['origin'][0], 3), round(ch['origin'][1], 3)],
                        'bbox': [round(x, 3) for x in ch['bbox']],
                    })
                spans.append({
                    'text': ''.join(chr(ch['c']) for ch in chars),
                    'font': span.get('font'),
                    'size': round(span.get('size', 0), 3),
                    'color': '#%06x' % span.get('color', 0),
                    'origin': [round(span['origin'][0], 3), round(span['origin'][1], 3)],
                    'bbox': [round(x, 3) for x in span['bbox']],
                    'chars': chars,
                })
    drawings = []
    for drawing in page.get_drawings():
        rect = drawing['rect']
        drawings.append({
            'rect': [round(rect.x0, 3), round(rect.y0, 3), round(rect.x1, 3), round(rect.y1, 3)],
            'fill': [round(v, 4) for v in drawing['fill']] if drawing.get('fill') is not None else None,
            'color': [round(v, 4) for v in drawing['color']] if drawing.get('color') is not None else None,
            'width': round(drawing.get('width') or 0, 3),
        })
    pages.append({
        'width': round(page.rect.width, 3), 'height': round(page.rect.height, 3),
        'text': page.get_text(), 'spans': spans, 'drawings': drawings,
    })
doc.close()
print(json.dumps({'pages': pages}, ensure_ascii=True))
`;

function compileSource(root, name, source, {passes = 1, fixtureRel = null} = {}) {
  writeFileSync(join(root, `${name}.tex`), source);
  if (fixtureRel) {
    const directory = dirname(fixtureFile(fixtureRel));
    for (const entry of readdirSync(directory)) {
      if (/\.(?:sty|cls)$/i.test(entry)) copyFileSync(join(directory, entry), join(root, entry));
    }
  }
  for (let pass = 0; pass < passes; pass++) {
    run('xelatex', ['-interaction=nonstopmode', '-halt-on-error', `${name}.tex`], root);
  }
  const log = readFileSync(join(root, `${name}.log`), 'utf8');
  assert.doesNotMatch(log, /^! /m, `${name} XeLaTeX error\n${log.slice(-3000)}`);
  writeFileSync(join(root, 'probe.py'), probeSource);
  const pdf = JSON.parse(run('python', ['probe.py', root, name], root));
  const fonts = run('pdffonts', [join(root, `${name}.pdf`)], root);
  const pages = pdf.pages.map((page, index) => ({
    ...page,
    index,
    spans: page.spans.map(span => ({...span, page: index})),
  }));
  return {name, source, log, fonts, pages, spans: pages.flatMap(page => page.spans)};
}

const resultCache = new Map();
function compileFixture(rel, {passes = 2} = {}) {
  const key = rel + ':' + passes;
  if (resultCache.has(key)) return resultCache.get(key);
  const root = mkdtempSync(join(tmpdir(), 'lineae-3e-step15-pdf-'));
  try {
    const result = compileSource(root, rel.replace(/[\\/]/g, '_').replace(/\.tex$/, ''),
      fixture(rel), {passes, fixtureRel: rel});
    resultCache.set(key, result);
    return result;
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
}

const pdfScale = 72 / 72.27;
const compact = value => String(value ?? '').replace(/[\s\u21e5\u2423]+/g, '');
const near = (actual, expected, tolerance, label) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${label}: expected ${expected}, got ${actual}`);
const spanWith = (spans, needle, font = null) =>
  spans.find(span => span.text.includes(needle) && (!font || font.test(span.font ?? '')));
const spansWith = (spans, needle, font = null) =>
  spans.filter(span => span.text.includes(needle) && (!font || font.test(span.font ?? '')));

function pageRows(result) {
  const rows = [];
  for (const page of result.pages) {
    const sorted = [...page.spans].sort((left, right) =>
      left.origin[1] - right.origin[1] || left.origin[0] - right.origin[0]);
    const groups = [];
    for (const span of sorted) {
      const group = groups.find(entry => Math.abs(entry.y - span.origin[1]) <= 0.5);
      if (group) group.spans.push(span);
      else groups.push({y: span.origin[1], spans: [span]});
    }
    for (const group of groups.sort((left, right) => left.y - right.y)) {
      const ordered = [...group.spans].sort((left, right) => left.origin[0] - right.origin[0]);
      rows.push({
        page: page.index, y: group.y, spans: ordered,
        text: ordered.map(span => span.text).join(''),
        compact: compact(ordered.map(span => span.text).join('')),
      });
    }
  }
  return rows;
}
function rowWith(result, token) {
  const needle = compact(token);
  return pageRows(result).find(row => row.compact.includes(needle));
}

function checkTokens(result, tokens, label) {
  const text = compact(result.pages.map(page => page.text).join('\n'));
  for (const token of tokens) assert.ok(text.includes(compact(token)), `${label} PDF text ${token}`);
}
function checkFonts(result, patterns, label) {
  for (const pattern of patterns) {
    const found = pattern.test(result.fonts) ||
      result.spans.some(span => pattern.test(span.font ?? ''));
    assert.ok(found, `${label} PDF font ${pattern}`);
  }
}
function checkGlyph(result, token, font = null, label = token) {
  const span = result.spans.find(entry => entry.text.includes(token) &&
    (!font || font.test(entry.font ?? '')));
  assert.ok(span, `${label} glyph span ${token}`);
  assert.ok(Array.isArray(span.chars) && span.chars.length >= [...token].length,
    `${label} per-glyph rawdict chars ${token}`);
  let previousX = -Infinity;
  for (const char of span.chars) {
    assert.ok(Number.isFinite(char.origin[0]) && Number.isFinite(char.origin[1]),
      `${label} glyph origin ${token}`);
    assert.ok(Number.isFinite(char.bbox[0]) && Number.isFinite(char.bbox[1]) &&
      Number.isFinite(char.bbox[2]) && Number.isFinite(char.bbox[3]),
    `${label} glyph bbox ${token}`);
    assert.ok(char.bbox[2] > char.bbox[0] && char.bbox[3] > char.bbox[1],
      `${label} glyph bounds ${token}`);
    assert.ok(char.origin[0] >= previousX - 0.15,
      `${label} glyph x order ${token}: ${previousX} -> ${char.origin[0]}`);
    previousX = char.origin[0];
  }
  return span;
}

function localDefinitionsFor(rel, source) {
  const parsed = parseDocument(source);
  assert.ok(parsed, rel + ' parses');
  const directory = dirname(fixtureFile(rel));
  return {
    parsed,
    definitions: loadEnvironmentDefinitions(parsed.start, {
      readFile: name => {
        const candidate = join(directory, name);
        return existsSync(candidate) ? readFileSync(candidate, 'latin1') : null;
      },
    }),
  };
}

function nodeMatchesEnvironment(node, environment) {
  const attrs = node?.attrs ?? {};
  if (attrs.latexEnvironment === environment) return true;
  if (attrs.mathWrapperRoot === environment) return true;
  if (Array.isArray(attrs.mathWrappers) &&
      attrs.mathWrappers.some(wrapper => wrapper?.name === environment)) return true;
  if (attrs.floatEnvironment === environment && node.type === 'blockquote') return true;
  if (attrs.listingProfile?.environment === environment) return true;
  for (const source of [
    attrs.listingSource,
    attrs.environmentSource?.source,
    attrs.algorithmicSource?.source,
    attrs.algorithm2eSource?.source,
    attrs.allttSource?.source,
    attrs.source,
  ]) {
    if (typeof source === 'string' && source.trimStart().startsWith('\\begin{' + environment + '}'))
      return true;
  }
  return false;
}

function walkNodes(nodes, visit) {
  for (const node of nodes ?? []) {
    if (visit(node) === false) return true;
    if (Array.isArray(node.content) && walkNodes(node.content, visit)) return true;
  }
  return false;
}

function modelFor(rel, environment) {
  const source = fixture(rel);
  const {parsed, definitions} = localDefinitionsFor(rel, source);
  const nodes = parsed.blocks.flatMap(block =>
    importBlocks(block, {engine: 'xelatex', environmentDefinitions: definitions}));
  let target = null;
  walkNodes(nodes, node => {
    if (nodeMatchesEnvironment(node, environment)) {
      target = node;
      return false;
    }
    if (node.attrs?.algorithm2eSource) {
      target = node;
      return false;
    }
    return true;
  });
  assert.ok(target, `${rel} model ${environment}`);
  return {source, parsed, definitions, nodes, target};
}

function literalModel(rel, environment) {
  const model = modelFor(rel, environment);
  const profile = literalBoxProfile(model.target, {
    preamble: model.source,
    paragraphIndent: '15pt',
    literal: {quoteGlyphs: {"'": "'", '`': '`'}, visibleSpace: '\u2423', visibleTab: true},
  });
  assert.ok(profile, `${rel} literal profile ${environment}`);
  const box = layoutLiteralLineBoxes(profile, {lineWidthPx: 450});
  assert.ok(box, `${rel} literal box ${environment}`);
  return {...model, profile, box};
}

function assertLiteralCase(result, cfg) {
  const label = cfg.id;
  checkTokens(result, cfg.tokens, label);
  checkFonts(result, cfg.fonts, label);
  if (cfg.glyph) checkGlyph(result, cfg.glyph, cfg.glyphFont ?? null, label);
  let model = null;
  if (cfg.env) {
    model = literalModel(cfg.rel, cfg.env);
    const glyph = spanWith(result.spans, cfg.glyph ?? cfg.tokens[0], cfg.glyphFont ?? null);
    assert.ok(glyph, `${label} model glyph`);
    const sizePt = model.profile.layout?.fontSizePt ??
      model.profile.styles?.basic?.sizePt ?? model.profile.basicStyle?.sizePt ?? 10;
    near(glyph.size, sizePt * pdfScale, 0.2, `${label} model font size`);
    if (cfg.lineA && cfg.lineB) {
      const indexA = model.box.lines.findIndex(line =>
        compact(line.text).includes(compact(cfg.lineA)));
      const indexB = model.box.lines.findIndex(line =>
        compact(line.text).includes(compact(cfg.lineB)));
      assert.ok(indexA >= 0 && indexB >= 0,
        `${label} model lines ${cfg.lineA}/${cfg.lineB}`);
      const rowA = rowWith(result, cfg.lineA);
      const rowB = rowWith(result, cfg.lineB);
      assert.ok(rowA && rowB, `${label} PDF rows ${cfg.lineA}/${cfg.lineB}`);
      const expected = (model.box.lines[indexB].topPx - model.box.lines[indexA].topPx) *
        72 / 96;
      near(rowB.y - rowA.y, expected, 0.5, `${label} model baseline alignment`);
    }
  }
  if (cfg.extra) cfg.extra(result, model);
  return result;
}

const horizontalRules = (page, minWidth = 60) => page.drawings.filter(drawing => {
  const width = drawing.rect[2] - drawing.rect[0];
  const height = drawing.rect[3] - drawing.rect[1];
  return width >= minWidth && height < 2.5;
}).sort((left, right) => left.rect[1] - right.rect[1] || left.rect[0] - right.rect[0]);
const verticalRules = drawings => drawings.filter(drawing => {
  const width = drawing.rect[2] - drawing.rect[0];
  const height = drawing.rect[3] - drawing.rect[1];
  return width <= 1 && height > 0.2;
});
const hookDrawings = drawings => drawings.filter(drawing => {
  const width = drawing.rect[2] - drawing.rect[0];
  const height = drawing.rect[3] - drawing.rect[1];
  return width >= 1 && width < 20 && height < 2;
});
const allDrawings = result => result.pages.flatMap(page => page.drawings);

function checkVisibleSpace(result, label) {
  const chars = result.spans.flatMap(span => span.chars)
    .filter(char => char.c === 0x2423);
  assert.ok(chars.length > 0, label + ' visible space glyphs');
  for (const char of chars) {
    assert.ok(Number.isFinite(char.origin[0]) && Number.isFinite(char.origin[1]));
  }
}

const LITERAL_CASES = {
  P031: {
    id: 'P031', rel: 'step15/p031-verbatim.tex', env: 'verbatim',
    tokens: ['MARKP031', 'P031 lead', 'P031 second', 'P031-star', '中文'],
    fonts: [/LMMono10-Regular/, /FandolFang/],
    lineA: 'P031 lead', lineB: 'P031 second', glyph: 'lead',
    extra: result => checkVisibleSpace(result, 'P031'),
  },
  E022: {
    id: 'E022', rel: 'step15/e022-verbatim.tex', env: 'verbatim',
    tokens: ['MARKE022', 'E022 lead', 'E022 second', '中文'],
    fonts: [/LMMono10-Regular/, /FandolFang/],
    lineA: 'E022 lead', lineB: 'E022 second', glyph: 'lead',
  },
  E815: {
    id: 'E815', rel: 'step15/e815-verbatim-star.tex', env: 'verbatim*',
    tokens: ['MARKE815', 'E815', 'E815 second', '中文'],
    fonts: [/LMMono10-Regular/, /FandolFang/],
    lineA: 'E815 a', lineB: 'E815 second', glyph: 'second',
    extra: result => checkVisibleSpace(result, 'E815'),
  },
  P1063: {
    id: 'P1063', rel: 'step15/p1063-upquote.tex', env: 'verbatim',
    tokens: ['MARKP1063', "'q'", '`g`', 'P1063', '中文'],
    fonts: [/LMMono10-Regular/, /FandolFang/],
    lineA: "'q'", lineB: 'P1063 second', glyph: "'q'",
    extra: result => {
      const text = result.pages.map(page => page.text).join('');
      assert.ok(text.includes("'q' `g`"), 'upquote keeps straight ASCII quote glyphs');
      assert.equal(text.includes('\u2019q\u2019'), false, 'upquote has no curly quote glyphs');
    },
  },
  E036: {
    id: 'E036', rel: 'step10/step10-lcode.tex', env: 'lcode',
    tokens: ['MARKBEFORE', 'lead', '$x$', '\\alpha', '中文', 'MARKAFTER'],
    fonts: [/LMMono9-Regular/, /FandolFang/],
    lineA: 'lead', lineB: '$x$', glyph: 'lead',
    extra: result => {
      const lead = spanWith(result.spans, 'lead', /LMMono9-Regular/);
      const dollar = spanWith(result.spans, '$x$', /LMMono9-Regular/);
      assert.ok(lead && dollar);
      near(dollar.origin[1] - lead.origin[1], 12 * pdfScale, 0.15, 'lcode baseline');
    },
  },
  E044: {
    id: 'E044', rel: 'listings-zh.tex', env: 'lstlisting',
    tokens: ['def', '中文题注', 'mixed English', 'select', 'auto', 'nullptr', 'Labels'],
    fonts: [/LMMono9-Regular/, /LMMonoLt10-Bold/, /FandolSong/, /CMMI10/],
    lineA: 'def total', lineB: 'line comment', glyph: 'def',
    extra: result => {
      const keyword = spanWith(result.spans, 'def', /Bold/);
      assert.ok(keyword);
      assert.equal(keyword.color, '#0000b4');
      const caption = spanWith(result.spans, 'English', /LMRoman10-Regular/);
      assert.ok(caption && caption.origin[1] < keyword.origin[1], 'listing caption above body');
    },
  },
  E045: {
    id: 'E045', rel: 'step10/step10-lstcode-lstoutput.tex', env: 'lstcode',
    tokens: ['MARKLSTCODE', 'section', '中文', 'MARKLSTCODEOVERRIDE', 'instancelabel', 'MARKESCAPE'],
    fonts: [/LMMonoLt10-Bold/, /LMMono10-Italic/, /FandolFang/],
    lineA: 'section', lineB: 'executed', glyph: 'section',
    extra: result => {
      const number = result.spans.find(span => span.text === '8' &&
        /LMRoman10-Regular/.test(span.font ?? ''));
      assert.ok(number, 'lstcode instance firstnumber/stepnumber line 8');
    },
  },
  E075: {
    id: 'E075', rel: 'fancyvrb-step5-verbatim.tex', env: 'Verbatim',
    tokens: ['MARKV', 'a', 'b', 'c', 'second line', 'MARKFRAME', '中文', 'mixed'],
    fonts: [/LMMono10-Regular/, /LMRoman5-Regular/, /FandolFang/],
    lineA: 'abc', lineB: 'secondline', glyph: 'second',
    extra: result => {
      const a = spanWith(result.spans, 'a', /LMMono10-Regular/);
      const b = spanWith(result.spans, 'b', /LMMono10-Regular/);
      const c = spanWith(result.spans, 'c', /LMMono10-Regular/);
      const second = spanWith(result.spans, 'second', /LMMono10-Regular/);
      assert.ok(a && b && c && second);
      const advance = second.chars[1].origin[0] - second.chars[0].origin[0];
      near(b.origin[0] - a.origin[0], 5 * advance, 0.8, 'fancyvrb fixed tab stop');
      assert.ok(allDrawings(result).some(drawing =>
        drawing.rect[2] - drawing.rect[0] >= 40 && drawing.rect[3] - drawing.rect[1] <= 2.5),
      'fancyvrb frame rules are page objects');
      assert.ok(result.spans.filter(span => ['11', '13'].includes(span.text) &&
        /LMRoman5-Regular/.test(span.font ?? '')).length === 2, 'fancyvrb right line numbers');
    },
  },
  E348: {
    id: 'E348', rel: 'step10/step10-lstcode-lstoutput.tex', env: 'lstoutput',
    tokens: ['MARKLSTOUTPUT', 'first output line', 'literal output', '中文', 'geometry'],
    fonts: [/LMMono10-Regular/, /LMMonoLt10-Bold/, /FandolFang/],
    lineA: 'firstoutput', lineB: 'literaloutput', glyph: 'first',
    extra: result => {
      const hook = result.spans.find(span => /CMSY10/.test(span.font ?? '') && span.text.trim());
      assert.ok(hook, 'lstoutput breaklines prebreak hook glyph');
    },
  },
  E365: {
    id: 'E365', rel: 'step15/e365-alltt.tex', env: 'alltt',
    tokens: ['MARKE365', 'E365 lead', 'bold', 'big', 'it', 'rm', '中文', '50%'],
    fonts: [/LMMono10-Regular/, /LMMonoLt10-Bold/, /LMMono12-Regular/, /FandolFang/, /CMMI10/],
    lineA: 'E365 lead', lineB: 'bold', glyph: 'lead',
    extra: result => {
      assert.ok(spanWith(result.spans, 'bold', /LMMonoLt10-Bold/));
      assert.ok(spanWith(result.spans, 'big', /LMMono12-Regular/));
      assert.ok(spanWith(result.spans, 'x', /CMMI10/), 'alltt inline math');
    },
  },
  E423: {
    id: 'E423', rel: 'step10/step10-computercode.tex', env: 'computercode',
    tokens: ['MARKBEFORE', 'function', '1-p;', '\\alpha', '\\begin{theindex}', 'mixed', '中文', 'MARKAFTER'],
    fonts: [/LMMono9-Regular/, /FandolFang/],
    lineA: 'function', lineB: '1-p;', glyph: 'function',
    extra: result => {
      assert.equal(result.fonts.includes('CMMI10'), false, 'computercode does not execute math');
      const first = spanWith(result.spans, 'function', /LMMono9-Regular/);
      const second = spanWith(result.spans, '1-p;', /LMMono9-Regular/);
      assert.ok(first && second);
      near(second.origin[1] - first.origin[1], 11 * pdfScale, 0.15, 'computercode small baseline');
    },
  },
  E454: {
    id: 'E454', rel: 'fancyvrb-step5-box.tex', env: 'BVerbatim',
    tokens: ['MARKBOXSTANDALONE', 'MARKLVERB', 'LR1', '中文', 'V1', 'B1', 'B6'],
    fonts: [/LMMono10-Regular/, /FandolFang/],
    glyph: 'L1',
    extra: result => {
      const a = spanWith(result.spans, 'L1', /LMMono10-Regular/);
      const b = spanWith(result.spans, 'L2', /LMMono10-Regular/);
      assert.ok(a && b);
      assert.ok(result.pages.length === 2, 'BVerbatim page limit');
      const page2 = result.pages[1].spans.filter(span => /^B[1-6]$/.test(span.text) &&
        /LMMono10-Regular/.test(span.font ?? ''));
      assert.deepEqual(page2.map(span => span.text).sort(), ['B1', 'B2', 'B3', 'B4', 'B5', 'B6']);
    },
  },
  E528: {
    id: 'E528', rel: 'fancyvrb-step5-myverbatim.tex', env: 'MyVerbatim',
    tokens: ['MARKMYDEFAULT', 'MARKMYOVERRIDE', 'MARKOTHER', 'MARKMYCJK', 'First verbatim line', '中文'],
    fonts: [/LMMono10-Regular/, /LMRoman10-Regular/, /FandolFang/],
    lineA: 'Firstverbatimline', lineB: 'Secondverbatimline', glyph: 'First',
    extra: result => {
      assert.ok(horizontalRules(result.pages[0], 20).length >= 2,
        'MyVerbatim frame lines are page objects');
    },
  },
  E650: {
    id: 'E650', rel: 'fancyvrb-step5-verbatim.tex', env: 'Verbatim*',
    tokens: ['MARKVSTAR', 'MARKVSTAROFF', 'x', 'y', 'z'],
    fonts: [/LMMono10-Regular/],
    glyph: 'x',
    extra: result => {
      checkVisibleSpace(result, 'E650');
      const model = literalModel('fancyvrb-step5-verbatim.tex', 'Verbatim*');
      assert.equal(model.profile.visibleSpaces, true);
    },
  },
};

function checkLiteral(id, cfg) {
  return test(`step 15 real PDF evidence ${id}`, {skip}, () => {
    const result = compileFixture(cfg.rel, {passes: cfg.passes ?? 2});
    assert.doesNotMatch(result.log, /Missing character/, id + ' missing glyph');
    assertLiteralCase(result, cfg);
  });
}

for (const [id, cfg] of Object.entries(LITERAL_CASES)) checkLiteral(id, cfg);

test('step 15 real PDF evidence P115 covers every supported fancyvrb fixture', {skip}, () => {
  const verbatim = compileFixture('fancyvrb-step5-verbatim.tex');
  const box = compileFixture('fancyvrb-step5-box.tex');
  const my = compileFixture('fancyvrb-step5-myverbatim.tex');
  assertLiteralCase(verbatim, {...LITERAL_CASES.E075, id: 'P115-verbatim'});
  assertLiteralCase(box, {...LITERAL_CASES.E454, id: 'P115-box'});
  assertLiteralCase(my, {...LITERAL_CASES.E528, id: 'P115-myverbatim'});
});

test('step 15 real PDF evidence P037/E167 algorithm float, caption, rules and LOA', {skip}, () => {
  const result = compileFixture('algorithm-step7.tex', {passes: 3});
  for (const id of ['P037', 'E167']) {
    checkTokens(result, ['Algorithm', '中文题注', 'English caption', 'Mixed', 'Float page algorithm'], id);
    checkFonts(result, [/FandolSong/, /LMRoman10-Bold/, /LMRoman8-Regular/, /CMMI10/], id);
    checkGlyph(result, 'Algorithm', /Bold/, id);
    checkGlyph(result, '中文题注', /Fandol/, id);
    assert.ok(result.pages.length >= 2, id + ' float pages');
    assert.ok(result.pages.some(page => horizontalRules(page).length >= 3),
      id + ' ruled algorithm page objects');
    const numbers = result.spans.filter(span => /^\d+:$/.test(span.text) &&
      /LMRoman8-Regular/.test(span.font ?? ''));
    assert.ok(numbers.length >= 8, id + ' numbered pseudocode lines');
    const row = rowWith(result, 'Require:');
    assert.ok(row, id + ' Require row');
  }
  assert.doesNotMatch(result.log, /Missing character/, 'algorithm-step7 missing glyph');
});

const ALGO2E = {
  P349: {
    rel: 'algorithm2e-p349.tex', pages: 1, hooks: 1, vlines: 5,
    printed: [Array.from({length: 15}, (_, index) => index + 1)],
    tokens: ['P349 中文算法', '输入', '输出', 'Long 中文 comment', 'Calc 中文', '局部 vlined'],
  },
  P350: {
    rel: 'algorithm2e-p350.tex', pages: 1, hooks: 0, vlines: 5,
    printed: [Array.from({length: 19}, (_, index) => index + 1)],
    tokens: ['P350 lined 中文', '数据', '结果', 'Step 中文', '局部 noline'],
  },
  P351: {
    rel: 'algorithm2e-p351.tex', pages: 1, hooks: 0, vlines: 5,
    printed: [Array.from({length: 17}, (_, index) => index + 1)],
    tokens: ['P351 默认 lined 中文', '局部 longend', 'return'],
  },
  P352: {
    rel: 'algorithm2e-p352.tex', pages: 2, hooks: 0, vlines: 6,
    printed: [Array.from({length: 11}, (_, index) => index + 1), [1, 2, 3]],
    tokens: ['P352 noend 中文', 'P352 second', '局部 shortend'],
  },
  P353: {
    rel: 'algorithm2e-p353.tex', pages: 1, hooks: 5, vlines: 6, printed: [[]],
    tokens: ['P353 vlined 中文', '局部 lined', 'Vline 中文', '条件'],
  },
};

for (const [id, cfg] of Object.entries(ALGO2E)) {
  test(`step 15 real PDF evidence ${id} algorithm2e exact options and page objects`, {skip}, () => {
    const result = compileFixture(cfg.rel, {passes: 3});
    assert.doesNotMatch(result.log, /Missing character/, id + ' missing glyph');
    checkTokens(result, cfg.tokens, id);
    checkFonts(result, [/FandolSong/, /FandolKai/, /LMMono10-Regular/, /LMRoman10-Bold/, /CMMI10/], id);
    checkGlyph(result, 'if', /Bold/, id);
    checkGlyph(result, '中文', /Fandol/, id);
    assert.equal(result.pages.length, cfg.pages, id + ' pages');
    assert.equal(result.pages.reduce((sum, page) => sum + hookDrawings(page.drawings).length, 0),
      cfg.hooks, id + ' vlined hooks');
    assert.equal(result.pages.reduce((sum, page) =>
      sum + verticalRules(page.drawings).length, 0), cfg.vlines, id + ' lined/vlined vertical rules');
    for (const [pageIndex, page] of result.pages.entries()) {
      const rules = horizontalRules(page);
      assert.equal(rules.length, 3, `${id} page ${pageIndex} ruled rules`);
      const [, captionRule, bottomRule] = rules;
      const numberSpans = page.spans.filter(span => /^\d+$/.test(span.text.trim()) &&
        /LMRoman7-Bold/.test(span.font ?? '') &&
        span.origin[1] > captionRule.rect[3] && span.origin[1] < bottomRule.rect[1])
        .sort((left, right) => Number(left.text) - Number(right.text))
        .map(span => Number(span.text));
      assert.deepEqual(numberSpans, cfg.printed[pageIndex], `${id} page ${pageIndex} line numbers`);
    }
  });
}

test('step 15 real PDF evidence P048/P633/E177 algorithmicx', {skip}, () => {
  const p048 = compileFixture('algorithmic-p048.tex', {passes: 2});
  const p633 = compileFixture('algorithmic-p633.tex', {passes: 2});
  for (const id of ['P048', 'E177']) {
    assert.doesNotMatch(p048.log, /Missing character/, id + ' missing glyph');
    checkTokens(p048, ['Pseudocode', '中文', 'Require:', 'procedure', '中文 comment', 'Compute', 'Refs: 1, 3, 8'],
      id);
    checkFonts(p048, [/FandolSong/, /LMRoman10-Bold/, /LMRoman8-Regular/], id);
    checkGlyph(p048, 'procedure', /Bold/, id);
    checkGlyph(p048, '中文', /Fandol/, id);
    const procedure = spanWith(p048.spans, 'procedure', /Bold/);
    const whileWord = spanWith(p048.spans, 'while', /Bold/);
    assert.ok(procedure && whileWord && whileWord.origin[0] > procedure.origin[0],
      id + ' nested algorithmic indentation');
    const rows = pageRows(p048);
    const numbers = rows.map(row => /^(\d+):/.exec(row.text.trim())?.[1]).filter(Boolean).map(Number);
    assert.deepEqual(numbers, Array.from({length: 29}, (_, index) => index + 1), id + ' line numbers');
    assert.ok(horizontalRules(p048.pages[0]).length >= 3, id + ' ruled float objects');
  }
  assert.doesNotMatch(p633.log, /Missing character/, 'P633 missing glyph');
  checkTokens(p633, ['Core pseudocode', '中文', '空行 note', 'Long statement', 'Refs: 1, 1'], 'P633');
  checkFonts(p633, [/FandolSong/, /LMRoman8-Regular/], 'P633');
  checkGlyph(p633, 'Long', /LMMono|LMRoman/, 'P633');
  checkGlyph(p633, '中文', /Fandol/, 'P633');
  const p633Numbers = pageRows(p633).map(row => /^(\d+):/.exec(row.text.trim())?.[1])
    .filter(Boolean).map(Number);
  assert.deepEqual(p633Numbers, [1, 2, 3], 'P633 core line numbers');
});

test('step 15 real PDF evidence P120 noend suppression', {skip}, () => {
  const result = compileFixture('algorithmic-p120-noend.tex', {passes: 2});
  assert.doesNotMatch(result.log, /Missing character/, 'P120 missing glyph');
  checkTokens(result, ['Noend', '中文 comment', 'Refs: 1, 2, 4'], 'P120');
  checkFonts(result, [/FandolSong/, /LMRoman10-Bold/, /LMRoman8-Regular/], 'P120');
  checkGlyph(result, 'procedure', /Bold/, 'P120');
  const text = compact(result.pages.map(page => page.text).join('')).toLowerCase();
  assert.equal(text.includes('endprocedure'), false, 'P120 omits endprocedure');
  assert.equal(text.includes('endwhile'), false, 'P120 omits endwhile');
  assert.equal(text.includes('endif'), false, 'P120 omits endif');
  const numbers = pageRows(result).map(row => /^(\d+):/.exec(row.text.trim())?.[1])
    .filter(Boolean).map(Number);
  assert.deepEqual(numbers, [2, 4, 6, 8], 'P120 step 2 line numbers');
});

test('step 15 real PDF evidence E256 strings math array', {skip}, () => {
  const result = compileFixture('step11/step11-strings.tex');
  assert.doesNotMatch(result.log, /Missing character/, 'E256 missing glyph');
  checkTokens(result, ['MARKSTRINGS', '中文', 'English', '混排', 'MARKAFTER'], 'E256');
  checkFonts(result, [/FandolSong/, /CMMI10/, /LMRoman/], 'E256');
  checkGlyph(result, '中文', /Fandol/, 'E256');
  checkGlyph(result, 'English', /LMRoman/, 'E256');
  const chinese = spanWith(result.spans, '中文');
  const english = spanWith(result.spans, 'English');
  const mixed = spanWith(result.spans, '混排');
  assert.ok(chinese && english && mixed);
  assert.ok(chinese.origin[0] < english.origin[0] && english.origin[0] < mixed.origin[0],
    'strings columns align across the array');
  near(english.origin[1], chinese.origin[1], 0.5, 'strings first row baseline');
});

test('step 15 real PDF evidence E265 source and result minipages', {skip}, () => {
  const result = compileFixture('step11/step11-source-result.tex');
  assert.doesNotMatch(result.log, /Missing character/, 'E265 missing glyph');
  checkTokens(result, ['MARKBEFORE', 'Source text', '中文', 'English', 'Result', 'MARKAFTER'], 'E265');
  checkFonts(result, [/FandolSong/, /LMRoman/], 'E265');
  checkGlyph(result, 'Source', /LMRoman|Fandol/, 'E265');
  const source = rowWith(result, 'Source');
  const resultRow = rowWith(result, 'Result');
  assert.ok(source && resultRow, 'E265 source/result rows');
  assert.ok(source.spans.find(span => span.text.includes('Source')).origin[0] <
    resultRow.spans.find(span => span.text.includes('Result')).origin[0],
  'E265 minipages are side by side');
  assert.ok(Math.abs(source.y - resultRow.y) < 12, 'E265 minipage row alignment');
});

test('step 15 real PDF evidence E530 noverb flushleft text', {skip}, () => {
  const result = compileFixture('step11/step11-noverb.tex');
  assert.doesNotMatch(result.log, /Missing character/, 'E530 missing glyph');
  checkTokens(result, ['MARKOUTER1', 'MARKOUTER2', 'MARKNOVERB', '中文', 'English', 'MARKAFTER'], 'E530');
  checkFonts(result, [/FandolSong/], 'E530');
  checkGlyph(result, 'MARKNOVERB', /Bold/, 'E530');
  checkGlyph(result, '中文', /Fandol/, 'E530');
  const first = rowWith(result, 'MARKNOVERB');
  const second = rowWith(result, '第二段');
  assert.ok(first && second && second.y > first.y, 'E530 local paragraphs');
  const left = Math.min(...first.spans.map(span => span.bbox[0]));
  const nextLeft = Math.min(...second.spans.map(span => span.bbox[0]));
  near(nextLeft, left, 12, 'E530 flushleft paragraphs share the left margin');
});

test('step 15 real PDF evidence E044 direct CJK records real missing-glyph diagnostics', {skip}, () => {
  const rel = 'listings-step4-cjk-direct.tex';
  const root = mkdtempSync(join(tmpdir(), 'lineae-3e-step15-cjk-'));
  try {
    const source = fixture(rel);
    const result = compileSource(root, 'cjk', source, {fixtureRel: rel});
    assert.match(result.log, /Missing character: There is no/);
    assert.match(result.log, /U\+4E2D/);
    assert.match(result.log, /U\+6587/);
    const text = result.pages.map(page => page.text).join('');
    assert.ok(text.includes('mixed') && text.includes('Latin') && text.includes('123'));
    assert.equal(text.includes('中文'), false, 'native XeLaTeX does not silently typeset direct CJK');
    assert.equal(readFileSync(join(root, 'cjk.tex'), 'utf8'), source,
      'missing-glyph failure preserves the exact source');
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});

test('step 15 real PDF recompiles edited text, formula and literal body stably', {skip}, () => {
  const edits = [
    {
      id: 'text', rel: 'step11/step11-source-result.tex',
      replace: ['Source text', 'Source Text'], token: 'Source Text',
    },
    {
      id: 'formula', rel: 'step15/e365-alltt.tex',
      replace: ['\\(x^2\\)', '\\(z^2\\)'], token: 'z',
    },
    {
      id: 'body', rel: 'step15/e022-verbatim.tex',
      replace: ['E022 lead', 'E022 Lead'], token: 'E022 Lead',
    },
  ];
  for (const edit of edits) {
    const original = fixture(edit.rel);
    const edited = original.replace(edit.replace[0], edit.replace[1]);
    assert.notEqual(edited, original, edit.id + ' edit applied');
    const root = mkdtempSync(join(tmpdir(), 'lineae-3e-step15-edit-pdf-'));
    try {
      const before = compileSource(root, 'before', original, {fixtureRel: edit.rel});
      const after = compileSource(root, 'after', edited, {fixtureRel: edit.rel});
      assert.doesNotMatch(before.log, /Missing character/, edit.id + ' original missing glyph');
      assert.doesNotMatch(after.log, /Missing character/, edit.id + ' edited missing glyph');
      const afterText = compact(after.pages.map(page => page.text).join(''));
      const beforeText = compact(before.pages.map(page => page.text).join(''));
      assert.ok(afterText.includes(compact(edit.token)), `${edit.id} edited token compiled`);
      assert.equal(beforeText.includes(compact(edit.token)), false,
        `${edit.id} original does not contain edited token`);
      assert.doesNotMatch(after.log, /^! /m, edit.id + ' edited source still compiles');
    } finally {
      rmSync(root, {recursive: true, force: true});
    }
  }
});

test.after(() => { resultCache.clear(); });
