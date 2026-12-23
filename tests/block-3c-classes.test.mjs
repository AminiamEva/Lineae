import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {classDeclaration} from '../apps/web/latex/counter-profile.mjs';
import {readGlobalColumns} from '../apps/web/latex/columns.mjs';
import {readPageSetup} from '../apps/web/latex/geometry.mjs';
import {getTypesettingProfile} from '../apps/web/src/typesetting/engine-profile.mjs';

const engines = ['xelatex', 'lualatex'];
const measured = JSON.parse(readFileSync(new URL('./fixtures/xelatex-3c/measured.json', import.meta.url), 'utf8'));
const cssToTexPt = 72.27 / 72;
const sourceFor = (options, name = 'exam') =>
  '\\documentclass' + (options ? '[' + options + ']' : '') + '{' + name + '}\n';

function near(label, actual, expected) {
  assert.ok(Math.abs(actual - expected) < 0.001, label + ': native ' + expected + ', editor ' + actual);
}

function compareProbe(profile, probe, label) {
  const layout = profile.pageLayout;
  const registers = {
    paperw: layout.paperWidth, paperh: layout.paperHeight,
    textw: layout.textWidth, texth: layout.textHeight,
    parindent: parseFloat(profile.paragraphIndent) * cssToTexPt,
    baselineskip: parseFloat(profile.lineHeight) * cssToTexPt,
    fps: parseFloat(profile.fontSize) * cssToTexPt,
    columnsep: layout.columnSep, linewidth: layout.columnWidth, footskip: layout.footSkip,
    oddsidemargin: layout.leftMargin - 72.27, evensidemargin: layout.rightMargin - 72.27,
    topmargin: layout.topMargin - 72.27 - layout.headHeight - layout.headSep,
    headheight: layout.headHeight, headsep: layout.headSep,
  };
  for (const [name, value] of Object.entries(registers)) near(label + ' ' + name, value, Number(probe[name]));
  assert.equal(layout.twocolumn, probe.twocolumn, label);
  assert.equal(layout.twoside, probe.twoside, label);
  assert.equal(layout.authoritative, true, label);
  assert.equal(profile.paragraphContext.frame, 'class', label);
}

test('XeLaTeX and LuaLaTeX editor profiles match the measured exam registers', () => {
  for (const [id, probe] of Object.entries(measured)) {
    if (probe.options === 'foo') continue;
    const source = sourceFor(probe.options);
    const declaration = classDeclaration(source);
    assert.equal(declaration.rawClassName, probe.class, id);
    assert.equal(declaration.classOptionsRaw ?? '', probe.options, id);
    assert.deepEqual(declaration.unsupportedClassOptions, [], id);
    for (const engine of engines) {
      const profile = getTypesettingProfile(engine).documentStyle(source);
      compareProbe(profile, probe, engine + ' ' + id);
      assert.equal(profile.pageLayout.paper, readPageSetup(source, engine).paper, id);
    }
  }
});

test('exam stock option precedence and explicit geometry agree with both native engines', () => {
  const options = ['12pt', '10pt', 'twocolumn', 'onecolumn', 'twoside', 'oneside', 'letterpaper', 'a4paper'];
  for (const engine of engines) {
    const {documentStyle} = getTypesettingProfile(engine);
    for (const order of [options, [...options].reverse()]) {
      const source = sourceFor(order.join(','));
      compareProbe(documentStyle(source), {...measured.p16, twoside: true}, engine + ' mixed options');
      assert.equal(readGlobalColumns(source, engine), 2);
      assert.deepEqual(readPageSetup(source, engine), {
        paper: 'letter', orientation: 'portrait', margin: 'custom',
        margins: {top: '25.400mm', right: '25.400mm', bottom: '30.480mm', left: '25.400mm'},
      });
      assert.equal(classDeclaration(source).classOptionsRaw, order.join(','));
    }

    const source = sourceFor('a4paper,11pt,twoside') + '\\usepackage[margin=2cm]{geometry}\n';
    const {pageLayout} = documentStyle(source);
    assert.equal(pageLayout.paper, 'a4');
    assert.equal(pageLayout.twoside, true);
    assert.equal(pageLayout.authoritative, true);
    near(engine + ' geometry text width', pageLayout.textWidth, 483.69687);
    near(engine + ' geometry text height', pageLayout.textHeight, 731.23584);
    near(engine + ' geometry top margin', pageLayout.topMargin, 56.9055);
    assert.deepEqual(readPageSetup(source, engine).margins, {top: '2cm', right: '2cm', bottom: '2cm', left: '2cm'});
  }
});

test('unverified exam options and local class variants keep display fallback', () => {
  for (const [name, options] of [
    ['exam', 'foo'], ['exam', '13pt'], ['exam', '12PT'], ['exam', 'landscape'],
    ['examjh', '11pt,answers'], ['../../jh/examjh', ' 11pt , spaceforname '],
  ]) {
    const source = sourceFor(options, name);
    assert.equal(classDeclaration(source).classOptionsRaw, options);
    for (const engine of engines) {
      const profile = getTypesettingProfile(engine).documentStyle(source);
      assert.equal(profile.pageLayout.authoritative, false, source);
      assert.equal(profile.paragraphContext.frame, 'display', source);
    }
  }
});
