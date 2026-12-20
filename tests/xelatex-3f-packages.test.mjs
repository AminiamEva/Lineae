import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {importBlock} from '../apps/web/latex/blocks.mjs';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {exportDocument} from '../apps/web/latex/packages.mjs';
import {serialize} from '../apps/web/src/editor/latex-codec.js';
import {getTypesettingProfile} from '../apps/web/src/typesetting/engine-profile.mjs';

const {scientificPackageConfiguration: configuration} = getTypesettingProfile('xelatex');
const matrix = JSON.parse(readFileSync(new URL('./fixtures/xelatex-3f/acceptance.json', import.meta.url)));
const makeDocument = (preamble, body, eol = '\n') =>
  ['\\documentclass{article}', ...preamble, '\\begin{document}', ...body, '\\end{document}', ''].join(eol);

test('3F package fixture retains every original option and preamble span on export', () => {
  assert.equal(matrix.packages.length, 70);
  assert.equal(matrix.environments.length, 13);
  assert.equal(new Set(matrix.packages.map(row => row.id)).size, 70);
  assert.equal(new Set(matrix.environments.map(row => row.id)).size, 13);
  for (const {id, name, optionsRaw} of matrix.packages) {
    const declaration = '\\usepackage' + (optionsRaw === null ? '' : '[' + optionsRaw + ']') + '{' + name + '}';
    const body = 'English 中文 English 中文 $x_2+1$.\r\n';
    const source = makeDocument([declaration], [body.slice(0, -2)], '\r\n');
    const parts = parseDocument(source);
    const [provider] = configuration(parts.start).providers;
    assert.equal(provider?.name, name, id);
    assert.equal(provider.optionsRaw, optionsRaw, id);
    assert.equal(source.slice(provider.from, provider.to), declaration, id);
    assert.equal(exportDocument(parts, body), source, id);
  }
});

test('3F environment names alone are insufficient to assign a structured editor node', () => {
  for (const {id, name} of matrix.environments) {
    const body = '\\begin{' + name + '}\r\nEnglish 中文 $x_2+1$.\r\n\\end{' + name + '}';
    const block = importBlock(body);
    assert.equal(block.type, 'raw', id);
    assert.equal(serialize(block), body, id);
  }
});

test('3F package loads keep exact case and leave grouped, conditional and body declarations ineffective', () => {
  const source = [
    '% \\usepackage{mathrsfs}',
    '\\usepackage{Mnsymbol,MnSymbol}',
    '{\\usepackage{calrsfs}}',
    '\\iftrue\\usepackage{mathe}\\fi',
    '\\usepackage[binary-units = true,group-separator={,}]{siunitx}',
    '\\usepackage[locale=DE]{siunitx}',
    '\\begin{document}\\usepackage{dutchcal}',
  ].join('\n');
  const result = configuration(source);
  assert.deepEqual(result.providers.map(entry => entry.name), ['MnSymbol', 'siunitx']);
  assert.deepEqual(result.ignoredDeclarations.map(entry => [entry.name, entry.scope]),
    [['calrsfs', 'group'], ['mathe', 'conditional']]);
  assert.equal(result.providers[1].referenceVersion, '3.4.6');
  assert.deepEqual(result.providers[1].effectiveOptions.map(option => option.raw),
    ['binary-units = true', 'group-separator={,}']);
  assert.deepEqual(result.optionClashes.map(repeat => repeat.addedOptions[0].raw), ['locale=DE']);
  assert.equal(getTypesettingProfile('lualatex').scientificPackageConfiguration, undefined);
  assert.equal(getTypesettingProfile('pdflatex').scientificPackageConfiguration, undefined);
});

const alias = '\\usepackage[cal=boondoxo]{mathalfa}';
const direct = '\\usepackage[scr=boondox]{mathalpha}';

test('mathalfa forwards the first load to mathalpha without merging the second load', () => {
  const forward = configuration(alias + '\n' + direct);
  assert.deepEqual(forward.providers.map(entry => entry.name), ['mathalfa', 'mathalpha']);
  assert.equal(forward.mathalpha.owner.name, 'mathalfa');
  assert.equal(forward.mathalpha.referenceVersion, '1.145');
  assert.deepEqual(forward.mathalpha.effectiveOptions.map(option => option.raw), ['cal=boondoxo']);
  assert.deepEqual(forward.optionClashes.map(repeat => repeat.addedOptions[0].raw), ['scr=boondox']);

  const reverse = configuration(direct + '\n' + alias);
  assert.equal(reverse.mathalpha.owner.name, 'mathalpha');
  assert.deepEqual(reverse.mathalpha.effectiveOptions.map(option => option.raw), ['scr=boondox']);
  assert.deepEqual(reverse.optionClashes, []);
  assert.deepEqual(configuration(alias + '\n\\usepackage[cal=boondoxo]{mathalpha}').optionClashes, []);
  assert.equal(configuration('\\iftrue' + alias + '\\fi\n' + direct).mathalpha.effectiveOptions, null);
  assert.equal(configuration('\\usepackage[cal=\\macro]{mathalfa}\n' + direct).mathalpha.effectiveOptions, null);
});

test('TeX Live 2025 oracle distinguishes script and calligraphic fonts and reproduces the option clash', {
  skip: process.env.LINEAE_XE_ORACLE !== '1',
}, () => {
  const cwd = mkdtempSync(join(tmpdir(), 'lineae-xe-3f-'));
  try {
    const cal = '\\setbox0=\\hbox{$\\mathcal{A}$}\\typeout{LINEAE-CAL: \\the\\wd0}\\copy0';
    const scr = '\\setbox0=\\hbox{$\\mathscr{A}$}\\typeout{LINEAE-SCR: \\the\\wd0}\\copy0';
    const run = (name, packages, body) => {
      writeFileSync(join(cwd, name + '.tex'), makeDocument(['\\listfiles', ...packages], body));
      const result = spawnSync('xelatex', [
        '-no-shell-escape', '-halt-on-error', '-interaction=nonstopmode', name + '.tex',
      ], {cwd, encoding: 'utf8', timeout: 30000});
      assert.ifError(result.error);
      return result;
    };
    const metrics = [
      ['base', [], [cal], /LINEAE-CAL: 7\.98471pt/, /CMSY10/],
      ['rsfs', ['\\usepackage{mathrsfs}'], [cal, scr], /LINEAE-SCR: 10\.31778pt/, /rsfs10/],
      ['calrsfs', ['\\usepackage{calrsfs}'], [cal], /LINEAE-CAL: 10\.31778pt/, /rsfs10/],
      ['alpha', ['\\usepackage[cal=zapfc, calscaled=1.15, scr=boondox]{mathalpha}'],
        [cal, scr], /LINEAE-CAL: 8\.72844pt[\s\S]*LINEAE-SCR: 8\.98999pt/,
        /URWChanceryL-MediItal[\s\S]*BoondoxCalligraphic-Regular/],
    ];
    for (const [name, packages, math, advances, fonts] of metrics) {
      const result = run(name, packages, math);
      assert.equal(result.status, 0, result.stdout);
      assert.match(result.stdout, advances);
      if (name === 'rsfs') assert.match(result.stdout, /LINEAE-CAL: 7\.98471pt/);
      const pdf = spawnSync('pdffonts', [name + '.pdf'], {cwd, encoding: 'utf8', timeout: 10000});
      assert.ifError(pdf.error);
      assert.equal(pdf.status, 0, pdf.stderr);
      assert.match(pdf.stdout, fonts);
    }
    const forward = run('forward', [alias, direct], [cal]);
    assert.equal(forward.status, 1);
    assert.match(forward.stdout, /Option clash for package mathalpha/);
    const reverse = run('reverse', [direct, alias], [cal, scr]);
    assert.equal(reverse.status, 0, reverse.stdout);

    const siunitx = run('siunitx', ['\\usepackage[binary-units=true]{siunitx}'], ['\\num{1.23}']);
    assert.equal(siunitx.status, 0, siunitx.stdout);
    assert.match(siunitx.stdout, /Option "binary-units" has been removed/);
    assert.match(siunitx.stdout, /siunitx\.sty\s+2025-02-27 v3\.4\.6/);
    const obsoleteSyntax = run('obsolete', ['\\usepackage[locale=DE,per=slash]{siunitx}'], ['\\num{1.23}']);
    assert.equal(obsoleteSyntax.status, 1);
    assert.match(obsoleteSyntax.stdout, /Unknown option 'per' for package siunitx/);
  } finally {
    rmSync(cwd, {recursive: true, force: true});
  }
});
