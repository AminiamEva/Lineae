import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {
  environmentOwner, loadEnvironmentDefinitions, parseEnvironmentDefinitions,
} from '../apps/web/latex/environment-definitions.mjs';
import {colorContext} from '../apps/web/latex/colors.mjs';
import {importBlocks, serialize} from '../apps/web/src/editor/latex-codec.js';

const load = (source, label = source) => {
  const parsed = parseDocument(source);
  assert.ok(parsed, 'document parses: ' + label);
  const definitions = loadEnvironmentDefinitions(parsed.start);
  const colors = colorContext(parsed.start, definitions.packages);
  return {parsed, definitions, colors, nodes: parsed.blocks.flatMap(block =>
    importBlocks(block, {engine: 'xelatex', environmentDefinitions: definitions, colors}))};
};
const documentFor = (preamble, environment, body = 'Body English 中文 \\(x\\).') =>
  `${preamble.startsWith('\\documentclass') ? preamble : '\\documentclass{article}\n' + preamble}\n` +
  `\\begin{document}\n\\begin{${environment}}${body}\\end{${environment}}\n\\end{document}\n`;
const assertRaw = (name, source) => {
  const loaded = load(source, name);
  const node = loaded.nodes[0];
  assert.equal(node.type, 'raw', name);
  assert.equal(serialize(node), node.attrs.source, name);
  const again = importBlocks(serialize(node), {
    engine: 'xelatex', environmentDefinitions: loaded.definitions,
  });
  assert.equal(serialize(again[0]), node.attrs.source, name);
  return loaded;
};

test('the seventeen remaining 3D providers are owned by their real source', () => {
  const memoir = loadEnvironmentDefinitions('\\documentclass{memoir}\n');
  for (const name of ['qframe', 'boxedverbatim', 'fboxverbatim']) {
    assert.equal(environmentOwner(name, memoir).owner, 'class', name);
    assert.equal(environmentOwner(name, memoir).className, 'memoir', name);
  }
  const ascmac = loadEnvironmentDefinitions('\\documentclass{article}\n\\usepackage{ascmac}\n');
  assert.equal(environmentOwner('itembox', ascmac).package, 'ascmac');
  const floatrow = loadEnvironmentDefinitions('\\documentclass{article}\n\\usepackage{floatrow}\n' +
    '\\DeclareNewFloatType{textbox}{fileext=lor,name=Text,placement=tp,within=section}\n');
  assert.equal(environmentOwner('textbox', floatrow).owner, 'document');
  assert.equal(environmentOwner('textbox*', floatrow).owner, 'unresolved');
  const thmtools = loadEnvironmentDefinitions('\\documentclass{article}\n\\usepackage{thmtools}\n' +
    '\\declaretheorem[shaded={bgcolor=Lavender,textwidth=12em}]{BoxI}\n' +
    '\\declaretheorem[thmbox=L]{boxtheorem L}\n');
  assert.equal(environmentOwner('BoxI', thmtools).owner, 'document');
  assert.equal(environmentOwner('boxtheorem L', thmtools).owner, 'document');
  const local = loadEnvironmentDefinitions('\\documentclass{article}\n' +
    '\\newenvironment{remarkbox}{\\begin{figure}}{\\end{figure}}\n' +
    '\\newenvironment{shadefigure}{\\begin{figure}}{\\end{figure}}\n' +
    '\\newenvironment{shadetable}{\\begin{table}}{\\end{table}}\n' +
    '\\newenvironment{shadecode}{\\begin{verbatim}}{\\end{verbatim}}\n' +
    '\\newenvironment{QuellcodeRahmen}{A}{B}\n' +
    '\\newenvironment{shadequote}[2][l]{A}{B}\n');
  for (const name of ['remarkbox', 'shadefigure', 'shadetable', 'shadecode',
    'QuellcodeRahmen', 'shadequote']) {
    assert.equal(environmentOwner(name, local).owner, 'document', name);
  }
});

test('all seventeen names stay exact Raw, including theorem and float lookalikes', () => {
  const cases = [
    ['qframe', '\\documentclass{memoir}\n'],
    ['boxedverbatim', '\\documentclass{memoir}\n'],
    ['fboxverbatim', '\\documentclass{memoir}\n'],
    ['itembox', '\\documentclass{article}\n\\usepackage{ascmac}\n'],
    ['textbox', '\\documentclass{article}\n\\usepackage{floatrow}\n' +
      '\\DeclareNewFloatType{textbox}{fileext=lor,name=Text,placement=tp,within=section}\n'],
    ['textbox*', '\\documentclass{article}\n\\usepackage{floatrow}\n' +
      '\\DeclareNewFloatType{textbox}{fileext=lor,name=Text,placement=tp,within=section}\n'],
    ['remarkbox', '\\documentclass{article}\n\\newenvironment{remarkbox}{\\begin{figure}}{\\end{figure}}\n'],
    ['shadefigure', '\\documentclass{article}\n\\newenvironment{shadefigure}{\\begin{figure}}{\\end{figure}}\n'],
    ['shadetable', '\\documentclass{article}\n\\newenvironment{shadetable}{\\begin{table}}{\\end{table}}\n'],
    ['shadecode', '\\documentclass{article}\n\\newenvironment{shadecode}{\\begin{verbatim}}{\\end{verbatim}}\n'],
    ['QuellcodeRahmen', '\\documentclass{article}\n\\newenvironment{QuellcodeRahmen}{A}{B}\n'],
    ['shadequote', '\\documentclass{article}\n\\newenvironment{shadequote}[2][l]{A}{B}\n'],
    ['BoxI', '\\documentclass{article}\n\\usepackage{thmtools}\n' +
      '\\declaretheorem[shaded={bgcolor=Lavender,textwidth=12em}]{BoxI}\n'],
    ['BoxII', '\\documentclass{article}\n\\usepackage{thmtools}\n' +
      '\\declaretheorem[shaded={rulecolor=Lavender,rulewidth=2pt,bgcolor={rgb}{1,1,1}}]{BoxII}\n'],
    ['boxtheorem L', '\\documentclass{article}\n\\usepackage{thmtools}\n\\declaretheorem[thmbox=L]{boxtheorem L}\n'],
    ['boxtheorem M', '\\documentclass{article}\n\\usepackage{thmtools}\n\\declaretheorem[thmbox=M]{boxtheorem M}\n'],
    ['boxtheorem S', '\\documentclass{article}\n\\usepackage{thmtools}\n\\declaretheorem[thmbox=S]{boxtheorem S}\n'],
  ];
  assert.equal(cases.length, 17);
  for (const [name, preamble] of cases) {
    assertRaw(name, documentFor(preamble, name));
  }
  // Same-name different providers: ascmac itembox vs a local tcolorbox.
  const localItembox = loadEnvironmentDefinitions(
    '\\documentclass{article}\n\\usepackage{tcolorbox}\n\\newtcolorbox{itembox}{colback=white}\n');
  assert.equal(environmentOwner('itembox', localItembox).owner, 'document');
  assert.equal(environmentOwner('itembox', localItembox).definition.kind, 'tcolorbox');
  // textbox* is not silently accepted as textbox.
  assert.equal(environmentOwner('textbox*', loadEnvironmentDefinitions(
    '\\documentclass{article}\n\\usepackage{floatrow}\n' +
    '\\DeclareNewFloatType{textbox}{fileext=lor,name=Text,placement=tp,within=section}\n')).owner,
  'unresolved');
});

test('thmtools and floatrow declarations preserve their source and never become theorems', () => {
  const parsed = parseEnvironmentDefinitions(
    '\\declaretheorem[shaded={bgcolor=Lavender,textwidth=12em}]{BoxI}\n' +
    '\\DeclareNewFloatType{textbox}{fileext=lor,name=Text,placement=tp,within=section}\n');
  const theorem = parsed.definitions.get('BoxI');
  assert.equal(theorem.kind, 'theorem-declaration');
  assert.deepEqual(theorem.options, ['shaded={bgcolor=Lavender,textwidth=12em}']);
  const float = parsed.definitions.get('textbox');
  assert.equal(float.kind, 'float-type');
  assert.match(float.options, /fileext=lor/);
  const loaded = load('\\documentclass{article}\n\\usepackage{thmtools}\n\\usepackage{floatrow}\n' +
    '\\declaretheorem[shaded={bgcolor=Lavender,textwidth=12em}]{BoxI}\n' +
    '\\DeclareNewFloatType{textbox}{fileext=lor,name=Text,placement=tp,within=section}\n' +
    '\\begin{document}\n\\begin{BoxI}Theorem body\\end{BoxI}\n' +
    '\\begin{textbox}Float body\\end{textbox}\n\\end{document}\n');
  assert.ok(loaded.nodes.every(node => node.type === 'raw'));
});
