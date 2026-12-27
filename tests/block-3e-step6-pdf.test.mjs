import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {loadEnvironmentDefinitions, literalEnvironmentRecord, mintedEnvironmentDescriptor}
  from '../apps/web/latex/environment-definitions.mjs';
import {importBlocks} from '../apps/web/src/editor/latex-codec.js';

const have = command => {
  try { execFileSync(process.platform === 'win32' ? 'where' : 'which', [command], {stdio: 'ignore'}); return true; }
  catch { return false; }
};
const havePyMuPDF = () => {
  try { execFileSync('python', ['-c', 'import pymupdf'], {stdio: 'ignore'}); return true; }
  catch { return false; }
};
const skip = !have('xelatex') ? 'xelatex not available' : false;
const env = {...process.env, PYTHONIOENCODING: 'utf-8'};
const fixture = name => readFileSync(
  new URL('./fixtures/xelatex-3e/' + name, import.meta.url), 'utf8');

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
                    chars.append(chr(code))
                spans.append({
                    'text': ''.join(chars),
                    'font': span.get('font'),
                    'size': round(span.get('size', 0), 3),
                    'color': '#%06x' % span.get('color', 0),
                    'origin': [round(span['origin'][0], 3), round(span['origin'][1], 3)],
                })
    pages.append({'text': page.get_text(), 'spans': spans})
doc.close()
print(json.dumps({'pages': pages}, ensure_ascii=True))
`;

function compileFixture(root, name, fixtureName, {passes = 2} = {}) {
  const source = fixture(fixtureName);
  writeFileSync(join(root, `${name}.tex`), source);
  let status = 0, stdout = '', stderr = '', completedPasses = 0;
  for (let pass = 0; pass < passes; pass++) {
    try {
      stdout = execFileSync('xelatex',
        ['-interaction=nonstopmode', '-halt-on-error', '-shell-escape', `${name}.tex`], {
          cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 180_000,
          maxBuffer: 32 * 1024 * 1024, env,
        });
      status = 0;
      completedPasses = pass + 1;
    } catch (error) {
      status = error.status ?? 1;
      stdout = String(error.stdout ?? '');
      stderr = String(error.stderr ?? '');
      break;
    }
  }
  const logPath = join(root, `${name}.log`);
  const log = existsSync(logPath) ? readFileSync(logPath, 'utf8') : '';
  const pdfPath = join(root, `${name}.pdf`);
  return {source, name, status, stdout, stderr, log, pdfPath,
    pdfExists: existsSync(pdfPath), completedPasses};
}

function packageVersion(log, packageName) {
  const escaped = packageName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = new RegExp('Package: ' + escaped + ' (\\d{4}/\\d{2}/\\d{2}) v([^\\s]+)').exec(log);
  return match ? {package: packageName, date: match[1], version: match[2]} : null;
}

function probePdf(root, name) {
  writeFileSync(join(root, 'probe.py'), probeSource);
  return JSON.parse(execFileSync('python', ['probe.py', root, name], {
    cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 120_000,
    maxBuffer: 32 * 1024 * 1024, env,
  }));
}

const TOOL_FAILURE = /(?:must have [`']?pygmentize|Failed to find (?:Python|pygmentize)|latexminted.*(?:not found|not available|required)|shell[- ]escape|restricted \\write18|Package minted2? Error|version .* required|unknown option|not installed)/i;
const failureLines = log => log.split(/\r?\n/)
  .filter(line => /^!|^Package minted2?|^runsystem|pygmentize|latexminted|shell[- ]escape|version .*required/i.test(line))
  .slice(0, 12).join('\n');

const listingFixtureChecks = (fixtureName, packageName, version, code) => {
  const source = fixture(fixtureName);
  const parsed = parseDocument(source);
  const definitions = loadEnvironmentDefinitions(parsed.start);
  assert.equal(mintedEnvironmentDescriptor('minted', definitions).package, packageName);
  assert.equal(mintedEnvironmentDescriptor('minted', definitions).version, version);
  const mintedBlock = parsed.blocks.find(block => block.trimStart().startsWith('\\begin{minted}'));
  const record = literalEnvironmentRecord(mintedBlock, {environmentDefinitions: definitions});
  assert.equal(record.safety, 'raw');
  assert.equal(record.provider.package, packageName);
  assert.equal(record.provider.version, version);
  assert.ok(record.diagnostics.some(item => item.code === code));
  const nodes = parsed.blocks.flatMap(block =>
    importBlocks(block, {engine: 'xelatex', environmentDefinitions: definitions}));
  const listing = nodes.find(node => node.type === 'codeBlock');
  assert.ok(listing);
  assert.equal(listing.attrs.listingSource, mintedBlock);
  assert.equal(listing.attrs.listingProfile.provider.package, packageName);
  assert.equal(listing.attrs.listingProfile.provider.version, version);
  assert.ok(listing.attrs.listingSource.includes('\t'));
  assert.ok(listing.attrs.listingSource.includes('中文 English mixed 123'));
  assert.ok(listing.attrs.listingSource.includes('中文 mixed Latin 123'));
  assert.ok(listing.attrs.listingSource.includes('|\\textbf{中文 escape}|'));
  assert.ok(listing.attrs.listingSource.includes('breaklines'));
  assert.ok(listing.attrs.listingSource.includes('linenos'));
  assert.ok(listing.attrs.listingSource.includes('escapeinside=||'));
  assert.equal(listing.attrs.listingSource.includes('<MINTED>'), false);
};

test('P079 minted fixture records the real version/log/PDF as an external reference only', {skip}, t => {
  listingFixtureChecks('minted-step6.tex', 'minted', '3.6.0', 'minted-raw-external-tool');
  const root = mkdtempSync(join(tmpdir(), 'lineae-3e-step6-minted-'));
  try {
    const result = compileFixture(root, 'minted', 'minted-step6.tex', {passes: 2});
    const version = packageVersion(result.log, 'minted');
    assert.ok(version, 'minted package version is recorded in the XeLaTeX log');
    t.diagnostic(`P079 XeLaTeX log: ${version.package} ${version.date} v${version.version}, passes=${result.completedPasses}, status=${result.status}`);
    assert.match(version.version, /^3\./, 'live minted remains a v3 package');
    assert.match(version.date, /^\d{4}\/\d{2}\/\d{2}$/, 'live minted records a package date');
    assert.match(result.source, /\t/);
    assert.match(result.source, /中文 English mixed 123/);
    if (result.status !== 0) {
      assert.match(result.log, TOOL_FAILURE, 'only missing tooling/shell-escape/version failure is accepted');
      t.diagnostic('P079 native failure preserved (none of the PDF visual checks is counted as passing):\n' + failureLines(result.log));
      return;
    }
    assert.equal(result.pdfExists, true, 'real XeLaTeX output PDF exists');
    assert.match(result.log, /latexminted/i, 'real minted v3 delegates to latexminted');
    assert.doesNotMatch(result.log, /Missing character/);
    if (!havePyMuPDF()) {
      t.diagnostic('P079 PDF probe skipped: PyMuPDF not available; log/PDF existence recorded only');
      return;
    }
    const probe = probePdf(root, 'minted');
    const text = probe.pages.map(page => page.text).join('\n');
    const spans = probe.pages.flatMap(page => page.spans);
    t.diagnostic(`P079 real PDF: pages=${probe.pages.length}, textChars=${text.length}, tokenColors=${[...new Set(spans.map(span => span.color))].join(',')}`);
    assert.ok(probe.pages.length >= 1);
    assert.equal(text.includes('<MINTED>'), false, 'real highlight is not the placeholder');
    assert.match(text, /MARKMINTED/);
    assert.match(text, /def greet\(name\):/);
    assert.match(text, /long_name =/);
    assert.match(text, /\u2192/, 'breaklines continuation marker is rendered');
    assert.match(text, /中文/);
    assert.match(text, /English/);
    assert.match(text, /mixed/);
    assert.match(text, /escape/);
    assert.equal(text.includes('\\textbf'), false, 'escapeinside LaTeX is executed by XeLaTeX');
    assert.match(text, /\^\^Ivalue/, 'XeLaTeX/minted writes the literal tab as ^^I in this reference');
    assert.ok(spans.some(span => span.font?.includes('FandolFang-Regular')),
      'Chinese code and escape glyphs use the Fandol CJK font');
    assert.ok(spans.some(span => span.font?.includes('LMMono')), 'highlighted code uses monospace fonts');
    // fancyvrb 4.8 moved the font out of \theFancyVerbLine into
    // \FV@Numberstyle. fvextra 1.14.0 still calls the former directly.
    const inherited = /Package: fancyvrb 2026\/10\/20 4\.8 /.test(result.log) &&
      /Package: fvextra 2026\/02\/25 v1\.14\.0 /.test(result.log);
    const numberFont = inherited ? 'LMMono10-Regular' : 'LMRoman5-Regular';
    const keyword = spans.find(span => span.text.includes('def') && span.color === '#008000');
    assert.ok(keyword, 'Python keyword anchors the second line');
    let previous;
    for (const number of ['1', '2', '3', '4', '5', '6']) {
      const glyph = spans.find(span => span.text === number && span.font?.includes(numberFont));
      assert.ok(glyph, 'line number ' + number);
      const [x,y] = glyph.origin;
      assert.ok(x < keyword.origin[0], 'line number is in the margin');
      if (previous) assert.ok(x === previous[0] && y > previous[1], 'aligned line numbers');
      if (number === '2') assert.equal(y, keyword.origin[1], 'line number baseline');
      previous = glyph.origin;
    }
    assert.ok(spans.some(span => span.color === '#ba2121'), 'string token color');
    assert.ok(spans.some(span => span.color === '#3d7a7a'), 'comment token color');
    assert.ok(new Set(spans.filter(span => !['#000000', '#666666'].includes(span.color))
      .map(span => span.color)).size >= 3, 'distinct Pygments token colors from real PDF');
    assert.ok(spans.some(span => span.text.includes('中文') && span.font?.includes('FandolFang-Regular')));
    assert.ok(spans.some(span => span.text.includes('escape') && span.font?.includes('Bold')),
      'escapeinside bold command affects real PDF glyph');
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});

test('P939 minted2 fixture records legacy v2.9 reference and preserves real native failure', {skip}, t => {
  listingFixtureChecks('minted2-step6.tex', 'minted2', '2.9', 'minted2-raw-legacy-v2');
  const root = mkdtempSync(join(tmpdir(), 'lineae-3e-step6-minted2-'));
  try {
    const result = compileFixture(root, 'minted2', 'minted2-step6.tex', {passes: 2});
    const version = packageVersion(result.log, 'minted2');
    assert.ok(version, 'minted2 package version is recorded in the XeLaTeX log');
    t.diagnostic(`P939 XeLaTeX log: ${version.package} ${version.date} v${version.version}, passes=${result.completedPasses}, status=${result.status}`);
    assert.equal(version.version, '2.9', 'fixture reference records legacy minted v2.9 compatibility');
    assert.equal(version.date, '2024/05/09');
    if (result.status !== 0) {
      assert.match(result.log, TOOL_FAILURE, 'missing Pygments/shell-escape/version failure is preserved factually');
      assert.equal(result.pdfExists, false, 'failed minted2 compile produced no PDF to count as visual pass');
      t.diagnostic('P939 native failure preserved; a literal editor is not visual acceptance:\n' + failureLines(result.log));
      return;
    }
    assert.equal(result.pdfExists, true);
    assert.doesNotMatch(result.log, /Missing character/);
    if (!havePyMuPDF()) {
      t.diagnostic('P939 PDF probe skipped: PyMuPDF not available; log/PDF existence recorded only');
      return;
    }
    const probe = probePdf(root, 'minted2');
    const text = probe.pages.map(page => page.text).join('\n');
    const spans = probe.pages.flatMap(page => page.spans);
    t.diagnostic(`P939 real PDF: pages=${probe.pages.length}, textChars=${text.length}`);
    assert.equal(text.includes('<MINTED>'), false);
    assert.match(text, /MARKMINTED2/);
    assert.match(text, /def greet\(name\):/);
    assert.match(text, /中文/);
    assert.match(text, /escape/);
    assert.equal(text.includes('\\textbf'), false);
    assert.ok(spans.some(span => span.font?.includes('FandolFang-Regular')));
    assert.ok(spans.some(span => pathColor(span.color)), 'syntax colors from real Pygments output');
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});

function pathColor(color) {
  return color && !['#000000', '#666666'].includes(color);
}
