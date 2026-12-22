import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {classDeclaration} from '../apps/web/latex/counter-profile.mjs';
import {
  EXAM_CLASS, isExamClass, examClassProfile, examOptionSupported,
} from '../apps/web/latex/exam-class.mjs';
import {typesetProfile} from '../apps/web/latex/typeset-layout.mjs';
import {readPageSetup} from '../apps/web/latex/geometry.mjs';

const matrix = JSON.parse(readFileSync(new URL('./fixtures/xelatex-3c/acceptance.json', import.meta.url), 'utf8'));
const measured = JSON.parse(readFileSync(new URL('./fixtures/xelatex-3c/measured.json', import.meta.url), 'utf8'));
const declarationSource = row =>
  '\\documentclass' + (row.options === null ? '' : '[' + row.options + ']') + '{' + row.name + '}\n';

function compareProbe(label, probe, profile) {
  const layout = profile.pageLayout;
  const near = (name, expected, actual, tolerance = 0.02) =>
    assert.ok(Math.abs(expected - actual) <= tolerance, `${label} ${name}: probe ${expected} vs ${actual}`);
  near('paperw', probe.paperw, layout.paperWidth);
  near('paperh', probe.paperh, layout.paperHeight);
  near('textw', probe.textw, layout.textWidth);
  near('texth', probe.texth, layout.textHeight);
  near('parindent', probe.parindent, profile.metrics.indent);
  near('baselineskip', probe.baselineskip, profile.metrics.baseline);
  near('fps', Number(probe.fps), profile.metrics.normal);
  near('columnsep', probe.columnsep, layout.columnSep);
  near('linewidth', probe.linewidth, layout.columnWidth);
  near('footskip', probe.footskip, layout.footSkip);
  near('oddsidemargin', probe.oddsidemargin, layout.leftMargin - 72.27);
  near('evensidemargin', probe.evensidemargin, layout.rightMargin - 72.27);
  near('topmargin', probe.topmargin, layout.topMargin - 72.27 - profile.geometry.headHeight - profile.geometry.headSep);
  near('headheight', probe.headheight, profile.geometry.headHeight);
  near('headsep', probe.headsep, profile.geometry.headSep);
  assert.equal(layout.twocolumn, probe.twocolumn, `${label} twocolumn`);
  assert.equal(layout.twoside, probe.twoside, `${label} twoside`);
}

test('all 9 supported exam D rows resolve within the measured probe tolerance', () => {
  assert.equal(EXAM_CLASS, 'exam');
  const supported = matrix.classes.filter(row => row.disposition === 'supported');
  assert.equal(supported.length, 9);
  let maxDifference = 0;
  for (const row of supported) {
    assert.equal(row.name, 'exam', row.id);
    const source = declarationSource(row);
    const declaration = classDeclaration(source);
    assert.equal(declaration.present, true, row.id);
    assert.deepEqual(declaration.unsupportedClassOptions, [], row.id);
    assert.ok(isExamClass(declaration.rawClassName), row.id);
    for (const option of declaration.options) {
      assert.equal(examOptionSupported(option), true, `${row.id} ${option}`);
    }
    const profile = examClassProfile(declaration.rawClassName, declaration.options);
    assert.ok(profile, `${row.id} profile`);
    assert.equal(profile.pageLayout.authoritative, true, row.id);
    const probe = measured[row.probe];
    assert.equal(probe.class, 'exam', row.id);
    compareProbe(row.id, probe, profile);
    const layout = profile.pageLayout;
    maxDifference = Math.max(maxDifference,
      Math.abs(probe.paperw - layout.paperWidth), Math.abs(probe.paperh - layout.paperHeight),
      Math.abs(probe.textw - layout.textWidth), Math.abs(probe.texth - layout.textHeight),
      Math.abs(probe.linewidth - layout.columnWidth), Math.abs(probe.parindent - profile.metrics.indent),
      Math.abs(probe.baselineskip - profile.metrics.baseline), Math.abs(Number(probe.fps) - profile.metrics.normal));
    const typeset = typesetProfile(source);
    assert.equal(typeset.pageLayout.authoritative, true, row.id);
    assert.equal(typeset.pageLayout.paper, readPageSetup(source, 'xelatex').paper, row.id);
    assert.equal(typeset.paragraphContext.frame, 'class', row.id);
  }
  assert.ok(maxDifference < 0.001, `max measured difference ${maxDifference}`);
});

test('extended exam probes match the profile and unknown options fall back', () => {
  const cases = ['p09', 'p10', 'p11', 'p12', 'p13', 'p14', 'p15', 'p16', 'p17'];
  for (const key of cases) {
    const probe = measured[key];
    const options = probe.options === '' ? '' : '[' + probe.options + ']';
    const source = '\\documentclass' + options + '{exam}\n';
    const declaration = classDeclaration(source);
    const profile = examClassProfile(declaration.rawClassName, declaration.options);
    if (key === 'p14') {
      assert.equal(profile, null, 'unknown option foo is rejected instead of guessing');
      assert.deepEqual(declaration.unsupportedClassOptions, ['foo']);
      assert.equal(examClassProfile('exam', ['13pt']), null);
      continue;
    }
    assert.ok(profile, key);
    compareProbe(key, probe, profile);
    const typeset = typesetProfile(source);
    assert.equal(typeset.pageLayout.authoritative, true, key);
    assert.equal(typeset.pageLayout.paper, readPageSetup(source, 'xelatex').paper, key);
    assert.equal(typeset.paragraphContext.frame, 'class', key);
  }
  const a4 = typesetProfile('\\documentclass[a4paper,11pt,twoside]{exam}\n');
  assert.ok(Math.abs(a4.pageLayout.paperWidth - 210 * 72.27 / 25.4) < 0.02);
  assert.ok(Math.abs(a4.pageLayout.paperHeight - 297 * 72.27 / 25.4) < 0.02);
  assert.equal(a4.pageLayout.paper, 'a4');
  assert.equal(a4.pageLayout.twoside, true);
  const twoColumn = typesetProfile('\\documentclass[letterpaper,12pt,twocolumn]{exam}\n');
  assert.equal(twoColumn.pageLayout.paper, 'letter');
  assert.equal(twoColumn.pageLayout.twocolumn, true);
  assert.ok(Math.abs(twoColumn.pageLayout.columnWidth -
    (twoColumn.pageLayout.textWidth - twoColumn.pageLayout.columnSep) / 2) < 0.02);
  assert.equal(examClassProfile('exam', ['letterpaper', '12pt', 'twocolumn']).metrics.indent, 12);
  const defaultIndent = Number.parseFloat(typesetProfile('\\documentclass{exam}\n').paragraphIndent);
  assert.ok(Math.abs(defaultIndent - 15 * 72 / 72.27) < 0.01);
});

test('unavailable exam variants stay non-authoritative and keep their source options', () => {
  const unavailable = matrix.classes.filter(row => row.disposition === 'unavailable');
  assert.equal(unavailable.length, 10);
  for (const row of unavailable) {
    const source = declarationSource(row);
    const declaration = classDeclaration(source);
    assert.equal(declaration.present, true, row.id);
    assert.equal(isExamClass(declaration.rawClassName), false, row.id);
    assert.equal(examClassProfile(row.name, declaration.options), null, row.id);
    const typeset = typesetProfile(source);
    assert.equal(typeset.pageLayout.authoritative, false, row.id);
    assert.equal(typeset.paragraphContext.frame, 'display', row.id);
    if (row.options !== null) assert.ok(declaration.unsupportedClassOptions.length > 0, row.id);
  }
  const unknown = typesetProfile('\\documentclass[foo]{exam}\n');
  assert.deepEqual(unknown.unsupportedClassOptions, ['foo']);
  assert.equal(unknown.pageLayout.authoritative, false);
  assert.equal(unknown.paragraphContext.frame, 'display');
  assert.equal(examClassProfile('article', ['11pt']), null, 'standard classes are not part of the exam profile');
});

test('exam option whitelist accepts only measured page and exam switches', () => {
  const accepted = [
    ['10pt'], ['11pt'], ['12pt'], ['10pt', 'twoside'], ['a4paper', '11pt', 'twoside'],
    ['letterpaper', '12pt', 'twocolumn'], ['addpoints'], ['answers'], ['noanswers'],
    ['cancelspace'], ['nocancelspace'], ['solutionsreseteqcounter'], ['nosolutionsreseteqcounter'],
    ['noanswers', 'cancelspace', 'solutionsreseteqcounter'], ['oneside', 'onecolumn'],
  ];
  for (const options of accepted) {
    const profile = examClassProfile('exam', options);
    assert.ok(profile, options.join(','));
    assert.equal(profile.pageLayout.authoritative, true, options.join(','));
    for (const option of options) assert.equal(examOptionSupported(option), true, option);
  }
  for (const options of [['foo'], ['13pt'], ['landscape'], ['12pt', 'foo']]) {
    assert.equal(examClassProfile('exam', options), null, options.join(','));
    const typeset = typesetProfile('\\documentclass[' + options.join(',') + ']{exam}\n');
    assert.equal(typeset.pageLayout.authoritative, false, options.join(','));
    assert.equal(typeset.paragraphContext.frame, 'display', options.join(','));
  }
});
