import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {classDeclaration} from '../apps/web/latex/counter-profile.mjs';
import {
  SPECIALIZED_CLASSES, isSpecializedClass, specializedClassProfile, specializedOptionSupported,
} from '../apps/web/latex/specialized-classes.mjs';
import {typesetProfile} from '../apps/web/latex/typeset-layout.mjs';
import {readPageSetup} from '../apps/web/latex/geometry.mjs';

const matrix = JSON.parse(readFileSync(new URL('./fixtures/xelatex-3b/acceptance.json', import.meta.url), 'utf8'));
const measured = JSON.parse(readFileSync(new URL('./fixtures/xelatex-3b/measured.json', import.meta.url), 'utf8'));
const declarationSource = row =>
  '\\documentclass' + (row.options === null ? '' : '[' + row.options + ']') + '{' + row.name + '}';

test('all 13 installed 3B classes resolve their audited D rows within the measured probe tolerance', () => {
  const classNames = new Set(matrix.classes.map(row => row.name.toLowerCase()));
  assert.deepEqual([...SPECIALIZED_CLASSES].filter(name => classNames.has(name)).sort(),
    ['aastex701', 'apa6e', 'beamer', 'elsarticle', 'europasscv', 'ieeetran',
      'letter', 'llncs', 'moderncv', 'powerdot', 'protocol', 'revtex4-1', 'seminar']);
  const supported = matrix.classes.filter(row => row.disposition === 'supported');
  assert.equal(supported.length, 31);
  for (const row of supported) {
    const source = declarationSource(row) + '\n';
    const declaration = classDeclaration(source);
    assert.equal(declaration.present, true, row.id);
    assert.deepEqual(declaration.unsupportedClassOptions, [], row.id);
    for (const option of declaration.options) {
      assert.equal(specializedOptionSupported(row.name, option), true, `${row.id} ${option}`);
    }
    const profile = specializedClassProfile(declaration.rawClassName, declaration.options);
    assert.ok(profile, `${row.id} profile`);
    const probe = measured[row.probe];
    assert.equal(probe.class, row.name, row.id);
    const layout = profile.pageLayout;
    const near = (name, expected, actual) =>
      assert.ok(Math.abs(expected - actual) <= 0.02, `${row.id} ${name}: probe ${expected} vs ${actual}`);
    near('paperw', probe.paperw, layout.paperWidth);
    near('paperh', probe.paperh, layout.paperHeight);
    near('textw', probe.textw, layout.textWidth);
    near('texth', probe.texth, layout.textHeight);
    near('parindent', probe.parindent, profile.metrics.indent);
    near('baselineskip', probe.baselineskip, profile.metrics.baseline);
    near('fps', probe.fps, profile.metrics.normal);
    near('columnsep', probe.columnsep, layout.columnSep);
    near('linewidth', probe.linewidth, layout.columnWidth);
    near('footskip', probe.footskip, layout.footSkip);
    near('oddsidemargin', probe.oddsidemargin, layout.leftMargin - 72.27);
    near('evensidemargin', probe.evensidemargin, layout.rightMargin - 72.27);
    near('topmargin', probe.topmargin, layout.topMargin - 72.27 - profile.geometry.headHeight - profile.geometry.headSep);
    near('headheight', probe.headheight, profile.geometry.headHeight);
    near('headsep', probe.headsep, profile.geometry.headSep);
    assert.equal(layout.twocolumn, probe.twocolumn, row.id);
    assert.equal(layout.twoside, probe.twoside, row.id);
    const typeset = typesetProfile(source);
    assert.equal(typeset.pageLayout.authoritative, true, row.id);
    assert.equal(typeset.pageLayout.paper, readPageSetup(source, 'xelatex').paper, row.id);
    assert.equal(typeset.paragraphContext.frame, 'class', row.id);
    near('typeset textw', layout.textWidth, typeset.pageLayout.textWidth);
  }
});

test('unsupported options, placeholders and unavailable classes drop the class frame to the fallback', () => {
  for (const row of matrix.classes) {
    if (row.disposition === 'supported') continue;
    const source = declarationSource(row) + '\n';
    const declaration = classDeclaration(source);
    if (row.disposition === 'raw-placeholder') {
      assert.deepEqual(declaration.unsupportedClassOptions, ['<options>'], row.id);
      assert.equal(specializedClassProfile(row.name, declaration.options), null, row.id);
    } else {
      assert.equal(isSpecializedClass(declaration.rawClassName), false, row.id);
      assert.equal(specializedClassProfile(row.name, declaration.options), null, row.id);
      if (row.options !== null) assert.ok(declaration.unsupportedClassOptions.length > 0, row.id);
    }
    const typeset = typesetProfile(source);
    assert.equal(typeset.pageLayout.authoritative, false, row.id);
    assert.equal(typeset.paragraphContext.frame, 'display', row.id);
  }
  const extra = typesetProfile('\\documentclass[foo]{beamer}\n');
  assert.deepEqual(extra.unsupportedClassOptions, ['foo']);
  assert.equal(extra.pageLayout.authoritative, false);
  assert.equal(extra.paragraphContext.frame, 'display');
  const badSize = typesetProfile('\\documentclass[13pt]{beamer}\n');
  assert.deepEqual(badSize.unsupportedClassOptions, ['13pt']);
  assert.equal(badSize.pageLayout.authoritative, false);
});

test('audited option constraints reject unverified combinations', () => {
  const rejected = [
    ['beamer', ['13pt']],
    ['beamer', ['bigger']],
    ['beamer', ['aspectratio=foo']],
    ['IEEEtran', ['9pt']],
    ['IEEEtran', ['11pt', 'technote']],
    ['elsarticle', ['1p', '11pt']],
    ['elsarticle', ['1p', 'letterpaper']],
    ['elsarticle', ['1p', 'review']],
    ['europasscv', ['nodocument']],
    ['europasscv', ['nodocument', 'a4paper']],
    ['europasscv', ['a4paper', '12pt']],
    ['powerdot', ['size=10pt']],
    ['protocol', ['a4paper']],
    ['seminar', ['fancybox']],
    ['seminar', ['article', 'landscape']],
  ];
  for (const [name, options] of rejected) {
    assert.equal(specializedClassProfile(name, options), null, `${name} ${options.join(',')}`);
    const typeset = typesetProfile(
      '\\documentclass' + (options.length ? '[' + options.join(',') + ']' : '') + '{' + name + '}\n');
    assert.equal(typeset.pageLayout.authoritative, false, `${name} ${options.join(',')} frame`);
    assert.equal(typeset.paragraphContext.frame, 'display', `${name} ${options.join(',')} layout`);
  }
  const accepted = [
    ['IEEEtran', ['technote']],
    ['elsarticle', ['1p']],
    ['europasscv', ['nodocument', 'a4paper', '12pt']],
    ['powerdot', ['size=10pt', 'letterpaper', 'landscape', 'display=slidesnotes']],
    ['protocol', ['a4paper', 'twoside']],
    ['seminar', ['landscape']],
  ];
  for (const [name, options] of accepted) {
    const profile = specializedClassProfile(name, options);
    assert.ok(profile, `${name} ${options.join(',')} accepted`);
    assert.equal(profile.pageLayout.authoritative, true, `${name} ${options.join(',')} authoritative`);
  }
});

test('elsarticle jtype paper label and letter class option support are consistent with the page setup', () => {
  for (const option of ['1p', '3p', '5p']) {
    const source = '\\documentclass[' + option + ']{elsarticle}\n';
    const typeset = typesetProfile(source);
    const setup = readPageSetup(source, 'xelatex');
    assert.equal(typeset.pageLayout.paper, setup.paper, option);
    assert.equal(typeset.pageLayout.authoritative, true, option);
    assert.ok(Math.abs(typeset.pageLayout.paperWidth - 210 * 72.27 / 25.4) < 0.02, option + ' a4 physical width');
    assert.ok(Math.abs(typeset.pageLayout.paperHeight - 297 * 72.27 / 25.4) < 0.02, option + ' a4 physical height');
  }
  const letter = typesetProfile('\\documentclass[a4paper,12pt]{letter}\n');
  assert.equal(letter.pageLayout.authoritative, true);
  assert.equal(letter.pageLayout.paper, 'a4');
  assert.ok(Math.abs(letter.pageLayout.paperWidth - 210 * 72.27 / 25.4) < 0.02);
  assert.ok(Math.abs(letter.pageLayout.columnWidth - letter.pageLayout.textWidth) < 0.02);
  const plain = specializedClassProfile('article', ['11pt']);
  assert.equal(plain, null, 'standard classes are not part of the specialized registry');
  assert.equal(isSpecializedClass('article'), false);
});
