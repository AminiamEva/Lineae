import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {loadEnvironmentDefinitions} from '../apps/web/latex/environment-definitions.mjs';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {importBlocks} from '../apps/web/src/editor/latex-codec.js';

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
  cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 120_000,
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
                text = ''
                for ch in span.get('chars', []):
                    value = ch.get('c')
                    if isinstance(value, str):
                        text += value
                    elif isinstance(value, int):
                        text += chr(value)
                spans.append({
                    'text': text,
                    'font': span.get('font'),
                    'size': round(span.get('size', 0), 3),
                    'origin': [round(span['origin'][0], 3), round(span['origin'][1], 3)],
                    'bbox': [round(x, 3) for x in span['bbox']],
                })
    pages.append({'width': page.rect.width, 'height': page.rect.height,
                  'text': page.get_text(), 'spans': spans})
doc.close()
print(json.dumps({'pages': pages}, ensure_ascii=False))
`;
const fixtureDir = new URL('./fixtures/xelatex-3e/step10/', import.meta.url);
const fixtureFile = name => readFileSync(new URL(name, fixtureDir), 'utf8');

function compile(root, name, fixture, {copyFiles = []} = {}) {
  for (const file of copyFiles) copyFileSync(new URL(file, fixtureDir), join(root, file));
  const source = fixtureFile(fixture);
  writeFileSync(join(root, `${name}.tex`), source);
  run('xelatex', ['-interaction=nonstopmode', '-halt-on-error', `${name}.tex`], root);
  const log = readFileSync(join(root, `${name}.log`), 'utf8');
  assert.doesNotMatch(log, /^! /m, `${name} XeLaTeX error\n${log.slice(-3000)}`);
  writeFileSync(join(root, 'probe.py'), probeSource);
  const pdf = JSON.parse(run('python', ['probe.py', root, name], root));
  const fonts = run('pdffonts', [join(root, `${name}.pdf`)], root);
  const pages = pdf.pages.map((page, index) => ({
    ...page,
    spans: page.spans.map(span => ({...span, page: index})),
  }));
  return {source, log, fonts, pages, spans: pages.flatMap(page => page.spans)};
}

const near = (actual, expected, tolerance, label) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${label}: expected ${expected}, got ${actual}`);
const spanWith = (spans, needle, font = null) =>
  spans.find(span => span.text.includes(needle) && (!font || span.font?.includes(font)));
const spansWith = (spans, needle, font = null) =>
  spans.filter(span => span.text.includes(needle) && (!font || span.font?.includes(font)));
const pdfPt = texPt => texPt * 72 / 72.27;
const markerY = (spans, name) => spanWith(spans, name).origin[1];
const region = (spans, startName, endName) => {
  const start = markerY(spans, startName), end = markerY(spans, endName);
  return spans.filter(span => span.origin[1] > start && span.origin[1] < end);
};

test('real XeLaTeX PDF matches lcode compact spacing, small font, baseline and first-line indent', {skip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-3e-step10-lcode-'));
  try {
    const result = compile(root, 'lcode', 'step10-lcode.tex', {copyFiles: ['memsty.sty']});
    assert.equal(result.pages.length, 1);
    assert.ok(result.fonts.includes('LMMono9-Regular'));
    assert.ok(result.fonts.includes('LMRoman10-Bold'));
    assert.ok(result.fonts.includes('FandolFang-Regular'));

    const normalStart = spanWith(result.spans, 'MARKCMP');
    const normalNext = spanWith(result.spans, 'in the memoir document');
    const margin = normalNext.origin[0];
    const normalIndent = normalStart.origin[0] - margin;
    const normalBaseline = normalNext.origin[1] - normalStart.origin[1];
    near(normalIndent, 15, 0.25, 'memoir normal paragraph indent');
    near(normalBaseline, pdfPt(12), 0.1, 'memoir normal baseline');

    const lead = spanWith(result.spans, 'lead', 'LMMono9-Regular');
    const dollar = spanWith(result.spans, '$x$', 'LMMono9-Regular');
    const beginToken = spanWith(result.spans, '\\begin{theindex}', 'LMMono9-Regular');
    const mixed = spanWith(result.spans, 'mixed', 'LMMono9-Regular');
    const cjk = spanWith(result.spans, '中文', 'FandolFang-Regular');
    assert.ok(lead && dollar && beginToken && mixed && cjk, 'lcode literal spans extracted');
    near(lead.size, pdfPt(9), 0.08, 'lcode \\small font size');
    near(dollar.origin[1] - lead.origin[1], pdfPt(12), 0.12, 'lcode line baseline is \\onelineskip');
    near(beginToken.origin[1] - dollar.origin[1], pdfPt(12), 0.12, 'lcode second baseline');
    near(mixed.origin[1] - beginToken.origin[1], pdfPt(12), 0.12, 'lcode third baseline');
    near(lead.origin[0] - margin, 0.5 * normalIndent, 0.2, 'lcode first-line \\gparindent is half \\parindent');
    assert.ok(spanWith(result.spans, '\\alpha', 'LMMono9-Regular'), '$ and commands stay literal');
    assert.ok(spanWith(result.spans, '\\textbf{literal}', 'LMMono9-Regular'), 'commands stay literal');
    assert.ok(spanWith(result.spans, '%', 'LMMono9-Regular'), 'percent stays literal');
    assert.equal(result.fonts.includes('CMMI10'), false, 'no math is executed inside lcode');

    const beforeY = markerY(result.spans, 'MARKBEFORE');
    const afterY = markerY(result.spans, 'MARKAFTER');
    const beforeGap = lead.origin[1] - beforeY;
    const lastLine = cjk.origin[1];
    const afterGap = afterY - lastLine;
    near(beforeGap, normalBaseline + pdfPt(4), 0.25, 'lcode before spacing 0.4em');
    assert.ok(afterGap > normalBaseline + 3 && afterGap < normalBaseline + 7,
      `lcode after spacing includes -baselineskip and 0.6em: ${afterGap}`);

    const parsed = parseDocument(result.source);
    const definitions = loadEnvironmentDefinitions(parsed.start, {
      readFile: name => name === 'memsty.sty' ? fixtureFile('memsty.sty') : null,
    });
    const block = parsed.blocks.find(raw => raw.includes('\\begin{lcode}'));
    const node = importBlocks(block, {engine: 'xelatex', environmentDefinitions: definitions})[0];
    assert.equal(node.attrs.listingProfile.kind, 'verbatim');
    assert.equal(node.attrs.listingProfile.wrapper.fontSize, 'small');
    assert.equal(node.attrs.listingProfile.wrapper.baselineSkip, '\\onelineskip');
    assert.equal(node.attrs.listingProfile.wrapper.firstLineIndent, '\\gparindent');
    assert.equal(node.attrs.listingProfile.wrapper.compactSpacing, true);
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});

test('real XeLaTeX PDF matches computercode verbatim, small font and trailing \\pagebreak[2]', {skip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-3e-step10-computer-'));
  try {
    const result = compile(root, 'computer', 'step10-computercode.tex', {copyFiles: ['bookjhconcrete.sty']});
    assert.equal(result.pages.length, 1);
    assert.ok(result.fonts.includes('LMMono9-Regular'));
    assert.ok(result.fonts.includes('FandolFang-Regular'));
    const beforeY = markerY(result.spans, 'MARKBEFORE');
    const afterY = markerY(result.spans, 'MARKAFTER');
    const first = spanWith(result.spans, 'function', 'LMMono9-Regular');
    const second = spanWith(result.spans, '1-p;', 'LMMono9-Regular');
    const dollar = spanWith(result.spans, '$', 'LMMono9-Regular');
    const alpha = spanWith(result.spans, '\\alpha', 'LMMono9-Regular');
    const command = spanWith(result.spans, '\\begin{theindex}', 'LMMono9-Regular');
    const mixed = spanWith(result.spans, 'mixed', 'LMMono9-Regular');
    const cjk = spanWith(result.spans, '中文', 'FandolFang-Regular');
    assert.ok(first && second && dollar && alpha && command && mixed && cjk);
    near(first.size, pdfPt(9), 0.08, 'computercode \\small font size');
    near(second.origin[1] - first.origin[1], pdfPt(11), 0.12, 'computercode small baseline');
    near(alpha.origin[1] - second.origin[1], pdfPt(11), 0.12, 'computercode third baseline');
    near(command.origin[1], alpha.origin[1], 0.02, 'backslash command stays literal on its line');
    assert.ok(beforeY < first.origin[1] && afterY > cjk.origin[1]);
    assert.equal(result.fonts.includes('CMMI10'), false, 'no math is executed inside computercode');

    const parsed = parseDocument(result.source);
    const definitions = loadEnvironmentDefinitions(parsed.start, {
      readFile: name => name === 'bookjhconcrete.sty' ? fixtureFile('bookjhconcrete.sty') : null,
    });
    const block = parsed.blocks.find(raw => raw.includes('\\begin{computercode}'));
    const node = importBlocks(block, {engine: 'xelatex', environmentDefinitions: definitions})[0];
    assert.equal(node.attrs.listingProfile.kind, 'verbatim');
    assert.equal(node.attrs.listingProfile.wrapper.fontSize, 'small');
    assert.equal(node.attrs.listingProfile.wrapper.pageBreakAfter, 2);
    assert.equal(node.attrs.listingProfile.wrapper.grouping, 'begingroup');

    const pagebreak = compile(root, 'pagebreak', 'step10-computercode-pagebreak.tex');
    assert.equal(pagebreak.pages.length, 2);
    assert.ok(pagebreak.pages[0].text.includes('code line 2'), 'computercode stays on page 1 before penalty');
    assert.ok(!pagebreak.pages[0].text.includes('MARKAFTERPAGE'), 'pagebreak[2] breaks before following text');
    assert.ok(pagebreak.pages[1].text.includes('MARKAFTERPAGE'));
    const controlDir = join(root, 'control');
    mkdirSync(controlDir);
    writeFileSync(join(controlDir, 'bookjhconcrete.sty'),
      fixtureFile('bookjhconcrete.sty').replace('\\pagebreak[2]', ''));
    const control = compile(controlDir, 'control', 'step10-computercode-pagebreak.tex');
    assert.ok(control.pages[0].text.includes('MARKAFTERPAGE'),
      'without \\pagebreak[2] the following marker remains on page 1');
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});

test('real XeLaTeX PDF matches KOMA/output listings styles, instance overrides and escapes', {skip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-3e-step10-listings-'));
  try {
    const result = compile(root, 'listings', 'step10-lstcode-lstoutput.tex', {copyFiles: ['scrguide.cls']});
    assert.equal(result.pages.length, 1);
    for (const font of ['LMMono10-Regular', 'LMMono10-Italic', 'LMMonoLt10-Bold',
      'LMRoman10-Regular', 'FandolFang-Regular', 'CMMI10', 'CMSY10']) {
      assert.ok(result.fonts.includes(font), `listings PDF font ${font}:\n${result.fonts}`);
    }

    const parsed = parseDocument(result.source);
    const definitions = loadEnvironmentDefinitions(parsed.start, {
      readFile: name => name === 'scrguide.cls' ? fixtureFile('scrguide.cls') : null,
    });
    const nodes = parsed.blocks.flatMap(block =>
      importBlocks(block, {engine: 'xelatex', environmentDefinitions: definitions}))
      .filter(node => node.type === 'codeBlock');
    assert.equal(nodes.length, 4);
    const profiles = nodes.map(node => node.attrs.listingProfile);
    assert.deepEqual(profiles.map(profile => profile.wrapper?.styleName),
      ['KOMA', 'KOMA', 'output', 'KOMA']);
    for (const profile of profiles) {
      assert.equal(profile.structured, true, JSON.stringify(profile.unsupported));
      assert.equal(profile.styles.basic.family, 'mono');
      assert.equal(profile.styles.basic.sizePt, 10);
    }
    const [defaultCode, override, output, escape] = profiles;
    assert.equal(defaultCode.language, 'TeX');
    assert.equal(override.language, 'TeX');
    assert.equal(escape.language, 'TeX');
    assert.equal(output.language, null, 'output style has no TeX language definition');
    assert.equal(defaultCode.layout.numbers, 'none');
    assert.equal(defaultCode.layout.breaklines, false);
    assert.equal(override.layout.numbers, 'left');
    assert.equal(override.layout.firstnumber, 7);
    assert.equal(override.layout.stepnumber, 2);
    assert.equal(output.layout.breaklines, true);
    assert.match(output.layout.prebreak, /hookleftarrow/);
    assert.equal(escape.escapes.length, 1);
    assert.equal(escape.escapes[0].kind, 'escapeinside');
    assert.ok(escape.escapes[0].nodes.some(node => node.math === '\\alpha + x'));

    const komaStart = markerY(result.spans, 'MARKLSTCODE');
    const komaRegion = region(result.spans, 'MARKLSTCODE', 'MARKLSTCODEOVERRIDE');
    const section = spanWith(komaRegion, 'section', 'LMMonoLt10-Bold');
    const comment = spanWith(komaRegion, '%', 'LMMono10-Italic');
    const literalDollar = spanWith(komaRegion, '$x$', 'LMMono10');
    const literalCommand = spanWith(komaRegion, 'executed}', 'LMMono10-Regular');
    const codeCjk = spanWith(komaRegion, '中文', 'FandolFang-Regular');
    const codeMixed = spanWith(komaRegion, 'mixed', 'LMMono10-Regular');
    assert.ok(section && section.origin[1] > komaStart, 'KOMA style highlights TeX command');
    assert.ok(comment, 'KOMA comment style is italic');
    assert.ok(literalDollar, '$ stays listings text');
    assert.ok(literalCommand && spanWith(komaRegion, '{not', 'LMMono10-Regular'),
      'TeX commands in lstcode body are not executed');
    assert.ok(codeCjk && codeMixed, 'lstcode CJK and mixed English render');
    near(literalDollar.size, pdfPt(defaultCode.styles.basic.sizePt), 0.08, 'lstcode PDF font size');
    near(literalCommand.origin[1] - section.origin[1],
      pdfPt(defaultCode.styles.basic.baselinePt), 0.12, 'lstcode PDF baseline');

    const overrideStart = markerY(result.spans, 'MARKLSTCODEOVERRIDE');
    const outputStart = markerY(result.spans, 'MARKLSTOUTPUT');
    const numberEight = result.spans.find(span => span.text === '8' &&
      span.origin[1] > overrideStart && span.origin[1] < outputStart &&
      span.font?.includes('LMRoman10-Regular'));
    assert.ok(numberEight, 'instance firstnumber=7, stepnumber=2 shows line 8');
    assert.ok(numberEight.origin[0] < spanWith(result.spans, 'section', 'LMMonoLt10-Bold')?.origin[0] ||
      numberEight.origin[0] < 60, 'line number sits left of code');
    assert.ok(spanWith(result.spans, '{instancelabel}', 'LMMono10-Regular'));

    const outputRegion = region(result.spans, 'MARKLSTOUTPUT', 'MARKESCAPE');
    const outputFirst = spanWith(outputRegion, 'first', 'LMMono10-Regular');
    const continuation = outputRegion.find(span => span.text.includes('geometry') &&
      span.font?.includes('LMMono10-Regular'));
    const longY = outputRegion.filter(span => span.font?.includes('LMMono10-Regular') &&
      span.text.includes('very')).map(span => span.origin[1])[0];
    assert.ok(outputFirst && continuation && longY != null, 'output style lines extracted');
    assert.ok(continuation.origin[1] > longY + pdfPt(10), 'output style breaklines wraps long line');
    assert.ok(continuation.origin[0] > outputFirst.origin[0], 'continuation line is indented');
    const hook = outputRegion.find(span => span.font?.includes('CMSY10') &&
      span.origin[1] > longY - 1 && span.origin[1] < continuation.origin[1] + 1 && span.text.trim());
    assert.ok(hook, 'output style prebreak hook glyph appears before continuation');
    near(outputFirst.size, pdfPt(output.styles.basic.sizePt), 0.08, 'lstoutput PDF font size');

    const escapeRegion = result.spans.filter(span => span.origin[1] > markerY(result.spans, 'MARKESCAPE'));
    const escapedMath = escapeRegion.filter(span =>
      span.font?.includes('CMMI10') && span.text.includes('x'));
    assert.ok(escapedMath.length >= 1, 'escapeinside math renders with math fonts');
    const escapedLiteralDollar = escapeRegion.find(span =>
      span.text === '$x$' && span.font?.includes('LMMono10-Regular'));
    assert.ok(escapedLiteralDollar, 'plain dollar stays listings text around the escape');
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});
