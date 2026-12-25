import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pdftotextBinary, popplerBinary} from './poppler-bin.mjs';

const fixture = name => readFileSync(
  new URL(`./fixtures/xelatex-3d/other-providers/${name}`, import.meta.url), 'utf8');
const has = (command, args) => {
  try { execFileSync(command, args, {stdio: 'ignore'}); return true; }
  catch (error) { return error.code !== 'ENOENT' && error.code !== 'EACCES'; }
};
const available = has('xelatex', ['--version']) && has(pdftotextBinary(), ['-v']);
function compile(name, source) {
  const dir = mkdtempSync(join(tmpdir(), 'lineae-3d-other-pdf-'));
  try {
    writeFileSync(join(dir, name + '.tex'), source, 'utf8');
    execFileSync('xelatex', ['-no-shell-escape', '-interaction=nonstopmode',
      '-halt-on-error', name + '.tex'], {
      cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 16 * 1024 * 1024,
    });
    const pdf = join(dir, name + '.pdf');
    assert.ok(existsSync(pdf), name + '.pdf');
    execFileSync(pdftotextBinary(), ['-layout', pdf, join(dir, name + '.txt')], {encoding: 'utf8'});
    return readFileSync(join(dir, name + '.txt'), 'utf8');
  } finally {
    rmSync(dir, {recursive: true, force: true});
  }
}

test('XeLaTeX PDF: memoir qframe and both verbatim frames typeset their bodies', {
  skip: !available && 'xelatex + pdftotext required',
}, () => {
  const text = compile('memoir', fixture('memoir.tex'));
  assert.match(text, /QFrameText/);
  assert.match(text, /BoxedVerbText/);
  assert.match(text, /FboxVerbText/);
});

test('XeLaTeX PDF: floatrow textbox is a real float with caption and list file', {
  skip: !available && 'xelatex + pdftotext required',
}, () => {
  const text = compile('floatrow', fixture('floatrow.tex'));
  assert.match(text, /TextBoxCaption/);
  assert.match(text, /TextBoxBody/);
  assert.match(text, /TextBoxStarBody/);
});

test('XeLaTeX PDF: thmtools shadethm and thmbox theorem names are real environment names', {
  skip: !available && 'xelatex + pdftotext required',
}, () => {
  const text = compile('thmtools', fixture('thmtools.tex'));
  for (const marker of ['BoxIBody', 'BoxIIBody', 'ThmLBody', 'ThmMBody', 'ThmSBoby']) {
    assert.ok(text.includes(marker), marker);
  }
});
