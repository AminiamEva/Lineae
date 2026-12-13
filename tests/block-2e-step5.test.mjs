import test from 'node:test';
import assert from 'node:assert/strict';
import {
  subfigureConfiguration, subfigureLabel, subfigureSubref, parseSubfigureDeclarations,
} from '../apps/web/latex/subfigure-model.mjs';
import {documentNumbers} from '../apps/web/latex/document-numbering.mjs';
import {buildLofModel, buildLotModel} from '../apps/web/latex/toc-model.mjs';
import {parseImageBlock, serializeSubfigures} from '../apps/web/latex/images.mjs';
import {importBlocks, serialize} from '../apps/web/src/editor/latex-codec.js';
import {referenceAt, serializeReference} from '../apps/web/latex/reference-commands.mjs';

const article = '\\documentclass{article}\n';
const packageConfig = (pkg, option = '') =>
  subfigureConfiguration(article + '\\usepackage' + (option ? '[' + option + ']' : '') + '{' + pkg + '}\n');

function node(type, attrs = {}, content = []) {
  const size = 2 + content.reduce((total, child) => total + child.nodeSize, 0);
  return {
    type: {name: type}, attrs, content, nodeSize: size,
    forEach(callback) {
      let offset = 0;
      for (const child of content) { callback(child, offset); offset += child.nodeSize; }
    },
  };
}
function documentModel(preamble, content) {
  return {
    attrs: {layoutPreamble: preamble},
    content,
    descendants(callback) {
      const walk = (nodes, start, parent) => {
        let position = start;
        for (const child of nodes) {
          callback(child, position, parent);
          walk(child.content, position + 1, child);
          position += child.nodeSize;
        }
      };
      walk(content, 0, null);
    },
  };
}
const subImage = (caption, label, attrs = {}) => node('documentImage', {
  caption, captionEnabled: true, captionNumbered: true, label,
  width: '0.4\\textwidth', pos: 'c', ...attrs,
});
const figure = (caption, label, attrs = {}) => node('documentImage', {
  caption, captionEnabled: true, captionNumbered: true, label, ...attrs,
});

test('P109 subcaption and E222 subfigure use the subcaption sub-counter model', () => {
  const config = packageConfig('subcaption');
  assert.equal(config.implementation, 'subcaption');
  assert.deepEqual([config.labelsep, config.labelformat, config.fonts.font.size],
    ['space', 'parens', 'small']);
  assert.deepEqual([config.subrefformat, config.captionskip], ['simple', '6pt']);
  assert.equal(subfigureLabel(config, 'a'), '(a)');
  assert.equal(subfigureSubref(config, 'a'), 'a');
});

test('P087/P1028 legacy subfigure stays a distinct package and hang is exact', () => {
  const plain = packageConfig('subfigure');
  assert.equal(plain.implementation, 'subfigure');
  assert.deepEqual([plain.format, plain.fonts.font.size, plain.captionskip],
    ['plain', 'footnotesize', '10pt']);
  assert.equal(subfigureLabel(plain, 'a'), '(a)');
  assert.equal(subfigureSubref(plain, 'a'), '(a)');
  const hang = packageConfig('subfigure', 'hang');
  assert.equal(hang.implementation, 'subfigure');
  assert.equal(hang.format, 'hang');
});

test('P166/P577/P578 subfig distinguishes the caption integration and altsf', () => {
  const plain = packageConfig('subfig');
  assert.equal(plain.implementation, 'subfig');
  assert.deepEqual([plain.fonts.font.size, plain.listofformat, plain.subrefformat],
    ['footnotesize', 'subparens', 'subsimple']);
  assert.equal(plain.captionIntegration, true);
  assert.equal(subfigureSubref(plain, 'a'), '(a)');

  const noCaption = packageConfig('subfig', 'caption=false');
  assert.equal(noCaption.captionIntegration, false);
  assert.equal(noCaption.captionThreeOnly, true);
  assert.equal(noCaption.implementation, 'subfig');
  assert.equal(noCaption.fonts.font.size, 'footnotesize');

  const altsf = packageConfig('subfig', 'config=altsf');
  assert.deepEqual([altsf.configName, altsf.configResolved, altsf.subrefAliasStar],
    ['altsf', true, true]);
  assert.deepEqual([altsf.captionskip, altsf.farskip, altsf.nearskip, altsf.margin],
    ['10pt', '10pt', '10pt', '10pt']);
  assert.notEqual(altsf.format, 'hang', 'altsf only defines options and selects loose');

  const missing = packageConfig('subfig', 'config=not-a-real-file');
  assert.equal(missing.configResolved, false);
  assert.equal(missing.opaque, true);
});

test('P1020-P1027 read the literal subfig option values', () => {
  const p1020 = packageConfig('subfig', 'format=default,justification=centerlast,labelfont=up,captionskip=5pt');
  assert.deepEqual([p1020.format, p1020.justification, p1020.fonts.label.style, p1020.captionskip],
    ['default', 'centerlast', 'normal', '5pt']);
  assert.equal(packageConfig('subfig', 'format=hang').format, 'hang');
  assert.equal(packageConfig('subfig', 'justification=centerlast').justification, 'centerlast');

  const p1023 = packageConfig('subfig', 'justification=centerlast,captionskip=7pt,farskip=0pt');
  assert.deepEqual([p1023.justification, p1023.captionskip, p1023.farskip],
    ['centerlast', '7pt', '0pt']);

  const p1024 = packageConfig('subfig', 'justification=justified,font=rm');
  assert.deepEqual([p1024.justification, p1024.fonts.font.family], ['justified', 'roman']);

  const p1025 = packageConfig('subfig', 'justification=raggedright,singlelinecheck=no,captionskip=7pt');
  assert.deepEqual([p1025.justification, p1025.singlelinecheck, p1025.captionskip],
    ['raggedright', false, '7pt']);

  const p1026 = packageConfig('subfig', 'labelfont=bf,textfont={sl,bf},lofdepth,lotdepth');
  assert.deepEqual([p1026.fonts.label.weight, p1026.fonts.text.style, p1026.fonts.text.weight,
    p1026.lofdepth, p1026.lotdepth], ['bold', 'oblique', 'bold', 2, 2]);

  const p1027 = packageConfig('subfig', 'position=top,nearskip=10pt,lofdepth,lotdepth');
  assert.deepEqual([p1027.position, p1027.nearskip, p1027.lofdepth, p1027.lotdepth],
    ['above', '10pt', 2, 2]);
});

test('subfloat and legacy subfigure command grammars keep list and caption arguments apart', () => {
  const subfloat = parseSubfigureDeclarations(
    '\\subfloat[中文短标题][Long child]{\\rule{1cm}{1cm}\\label{fig:a}}\\hfill' +
    '\\subfloat[Second]{OBJ\\label{fig:b}}',
    {implementation: 'subfig'});
  assert.equal(subfloat.length, 2);
  assert.deepEqual([subfloat[0].kind, subfloat[0].listEntry, subfloat[0].caption],
    ['subfloat', '中文短标题', 'Long child']);
  assert.deepEqual([subfloat[1].listEntry, subfloat[1].caption], ['Second', 'Second']);

  const legacy = parseSubfigureDeclarations(
    '\\subfigure[中文短标题 legacy]{OBJ\\label{fig:a}}\\subfigure[Second]{OBJ}',
    {implementation: 'subfigure'});
  assert.equal(legacy.length, 2);
  assert.deepEqual([legacy[0].kind, legacy[0].listEntry, legacy[0].caption],
    ['subfigure', '中文短标题 legacy', '中文短标题 legacy']);

  const environment = parseSubfigureDeclarations(
    '\\begin{subfigure}[t]{0.4\\textwidth}\n\\rule{1cm}{1cm}\n' +
    '\\caption[短]{Long $x_1$}\\label{fig:a}\n\\end{subfigure}',
    {implementation: 'subcaption'});
  assert.equal(environment.length, 1);
  assert.deepEqual([environment[0].pos, environment[0].width, environment[0].listEntry,
    environment[0].caption, environment[0].label],
  ['t', '0.4\\textwidth', '短', 'Long $x_1$', 'fig:a']);
});

const groupSource = '\\begin{figure}[htbp]\n\\centering\n'
  + '\\begin{subfigure}[t]{0.48\\textwidth}\n\\centering\n\\includegraphics[width=\\linewidth]{a.png}\n'
  + '\\caption[短标题]{左图 English $x_1$}\n\\label{fig:a}\n\\end{subfigure}\\hfill\n'
  + '% separator comment\n\\begin{subfigure}{0.32\\linewidth}\n\\centering\n'
  + '\\includegraphics[width=\\linewidth]{b.png}\n\\caption{右图}\n\\label{fig:b}\n\\end{subfigure}'
  + '\\hspace{2em}\\\\\n\\caption{总标题}\n\\label{fig:both}\n\\end{figure}';

test('subfigures are parsed with balanced environments and preserve custom separators', () => {
  const node = parseImageBlock(groupSource);
  assert.equal(node.type, 'subfigures');
  assert.equal(node.attrs.floatKind, 'figure');
  assert.equal(node.attrs.subKind, 'subfigure');
  assert.equal(node.content.length, 2);
  assert.equal(node.content[0].attrs.pos, 't');
  assert.equal(node.content[0].attrs.width, '0.48\\textwidth');
  assert.equal(node.content[0].attrs.captionShort, '短标题');
  assert.equal(node.content[1].attrs.pos, 'c');
  assert.equal(node.content[1].attrs.width, '0.32\\linewidth');
  assert.deepEqual(node.attrs.separators, ['\\hfill\n% separator comment\n']);
  assert.equal(node.attrs.captionLead, '\\hspace{2em}\\\\\n');
  assert.equal(node.attrs.caption, '总标题');
  assert.equal(node.attrs.label, 'fig:both');
  const serialized = serializeSubfigures(node.attrs, node.content);
  assert.ok(serialized.includes('\\end{subfigure}\\hfill\n% separator comment\n'));
  assert.ok(serialized.includes('\\hspace{2em}\\\\\n'));
  const again = parseImageBlock(serialized);
  assert.equal(again.type, 'subfigures');
  assert.equal(again.content.length, 2);
  assert.equal(again.content[0].attrs.captionShort, '短标题');
});

test('a group caption on the next source line is a canonical byte fixpoint', () => {
  const source = '\\begin{figure}[H]\n\\centering\n'
    + '\\begin{subfigure}{0.4\\textwidth}\n\\centering\n'
    + '\\includegraphics[width=3cm]{a.png}\n\\caption{Child}\n\\end{subfigure}\n'
    + '\\caption{Group}\n\\end{figure}';
  const first = parseImageBlock(source);
  assert.equal(first.type, 'subfigures');
  assert.equal(first.attrs.captionLead, '\n');
  const canonical = serializeSubfigures(first.attrs, first.content);
  assert.ok(canonical.includes('\\end{subfigure}\n\\caption{Group}'),
    'the last subfigure and the group caption stay one line apart');
  assert.ok(!canonical.includes('\\end{subfigure}\n\n\\caption{Group}'),
    'serialization does not add a blank line before the group caption');
  const again = parseImageBlock(canonical);
  assert.equal(again.type, 'subfigures');
  assert.equal(serializeSubfigures(again.attrs, again.content), canonical,
    're-exporting the canonical group is a byte fixpoint');
});

test('empty subfigures, nested environments and stray content stay Raw byte for byte', () => {
  for (const source of [
    '\\begin{figure}\\begin{subfigure}{0.4\\textwidth}\\caption{Empty}\\end{subfigure}\\caption{B}\\end{figure}',
    '\\begin{figure}\\begin{subfigure}{0.4\\textwidth}\\begin{minipage}{1cm}\\includegraphics{a.png}\\end{minipage}\\end{subfigure}\\caption{B}\\end{figure}',
    '\\begin{figure}\\begin{subfigure}{0.4\\textwidth}\\includegraphics{a.png}\\end{subfigure}\\mystery\\caption{B}\\end{figure}',
  ]) {
    const node = importBlocks(source)[0];
    assert.equal(node.type, 'raw', source);
    assert.equal(serialize(node), source);
  }
});

test('ContinuedFloat keeps the master number and continues the sub-counter', () => {
  const first = node('subfigures', {
    floatKind: 'figure', subKind: 'subfigure',
    caption: 'One', captionEnabled: true, captionNumbered: true, label: 'fig:one',
  }, [subImage('A', 'fig:a'), subImage('B', 'fig:b')]);
  const second = node('subfigures', {
    floatKind: 'figure', subKind: 'subfigure',
    caption: 'One (cont.)', captionEnabled: true, captionNumbered: true, label: 'fig:cont',
    continuedFloat: true,
  }, [subImage('C', 'fig:c'), subImage('D', 'fig:d')]);
  const doc = documentModel(article + '\\usepackage{subfig}\n', [first, second]);
  const numbers = documentNumbers(doc);
  assert.deepEqual(numbers.labels.map(label => [label.key, label.number]),
    [['fig:one', '1'], ['fig:a', '1a'], ['fig:b', '1b'],
      ['fig:cont', '1'], ['fig:c', '1c'], ['fig:d', '1d']]);
});

test('custom float declarations join the same counter bus', () => {
  const custom = node('documentImage', {
    floatType: 'example', caption: 'Example', captionEnabled: true,
    captionNumbered: true, label: 'example:a',
  });
  const doc = documentModel(article + '\\usepackage{float}\n\\newfloat{example}{htbp}{loe}\n',
    [custom, figure('Figure', 'fig:a')]);
  const numbers = documentNumbers(doc);
  assert.deepEqual(numbers.labels.map(label => [label.key, label.number]),
    [['example:a', '1'], ['fig:a', '1']]);
});

test('LOF/LOT keep long/short titles, level and page and reconverge after reflow', () => {
  const preamble = article + '\\usepackage{subfig}\n';
  const group = node('subfigures', {
    floatKind: 'figure', subKind: 'subfigure',
    caption: 'Long group', captionShort: 'Short group', captionEnabled: true,
    captionNumbered: true, label: 'fig:group',
  }, [
    subImage('Long alpha', 'fig:a', {captionShort: 'Short alpha'}),
    subImage('Long beta', 'fig:b'),
  ]);
  const tableGroup = node('subfigures', {
    floatKind: 'table', subKind: 'subtable',
    caption: 'Long table', captionShort: 'Short table', captionEnabled: true,
    captionNumbered: true, label: 'tab:group',
  }, [subImage('Long cell', 'tab:a', {captionShort: 'Short cell'})]);
  const before = documentModel(preamble + '\\setcounter{lofdepth}{2}\\setcounter{lotdepth}{2}\n',
    [group, tableGroup]);
  const lof = buildLofModel(before);
  assert.deepEqual(lof.entries.map(entry => [entry.kind, entry.number, entry.tocText, entry.level]),
    [['figure', '1', 'Short group', 1], ['subfigure', '(a)', 'Short alpha', 2],
      ['subfigure', '(b)', 'Long beta', 2]]);
  const lot = buildLotModel(before);
  assert.deepEqual(lot.entries.map(entry => [entry.kind, entry.number, entry.tocText, entry.level]),
    [['table', '1', 'Short table', 1], ['subtable', '(a)', 'Short cell', 2]]);

  const reordered = node('subfigures', {
    floatKind: 'figure', subKind: 'subfigure',
    caption: 'Long group', captionShort: 'Short group', captionEnabled: true,
    captionNumbered: true, label: 'fig:group',
  }, [
    subImage('Long beta', 'fig:b'),
    subImage('Long alpha', 'fig:a', {captionShort: 'Short alpha'}),
  ]);
  const after = documentModel(preamble + '\\setcounter{lofdepth}{2}\\setcounter{lotdepth}{2}\n',
    [reordered, tableGroup]);
  const reflowed = buildLofModel(after);
  assert.deepEqual(reflowed.entries.map(entry => [entry.number, entry.tocText]),
    [['1', 'Short group'], ['(a)', 'Long beta'], ['(b)', 'Short alpha']]);
  const numbers = documentNumbers(after);
  assert.deepEqual(numbers.labels.map(label => [label.key, label.number, label.subNumber ?? null]),
    [['fig:group', '1', null], ['fig:b', '1a', 'a'], ['fig:a', '1b', 'b'],
      ['tab:group', '1', null], ['tab:a', '1a', 'a']]);
});

test('subref and pageref consume the real sub-label results', () => {
  assert.equal(referenceAt('\\subref{fig:a}').command, 'subref');
  assert.equal(referenceAt('\\subref*{fig:a}').starred, true);
  assert.equal(serializeReference({key: 'fig:a', command: 'subref', sourceCommand: '\\subref{fig:a}'}),
    '\\subref{fig:a}');
  const group = node('subfigures', {
    floatKind: 'figure', subKind: 'subfigure', caption: 'Both',
    captionEnabled: true, captionNumbered: true, label: 'fig:both',
  }, [subImage('A', 'fig:a')]);
  const doc = documentModel(article + '\\usepackage{subfig}\n', [group]);
  const labels = documentNumbers(doc).labels;
  const child = labels.find(label => label.key === 'fig:a');
  assert.equal(child.number, '1a');
  assert.equal(child.subNumber, 'a');
  assert.equal(child.subLabel, '(a)');
  assert.equal(child.subRef, '(a)');
});

test('import-export-import and local caption edits keep the separator bytes', () => {
  const parsed = parseImageBlock(groupSource);
  parsed.content[0].attrs.caption = 'Edited left';
  const edited = serializeSubfigures(parsed.attrs, parsed.content);
  assert.ok(edited.includes('{Edited left}'));
  assert.ok(edited.includes('\\end{subfigure}\\hfill\n% separator comment\n'));
  const again = parseImageBlock(edited);
  assert.equal(again.type, 'subfigures');
  assert.equal(again.content[0].attrs.caption, 'Edited left');
  assert.equal(again.content[0].attrs.captionShort, '短标题');
  assert.deepEqual(again.attrs.separators, parsed.attrs.separators);
});
