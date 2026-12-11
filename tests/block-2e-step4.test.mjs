import test from 'node:test';
import assert from 'node:assert/strict';
import {
  captionCommandAt, captionConfiguration, captionMergedFonts, captionSourceParts,
  captionWidthCss, labelCommandAt,
} from '../apps/web/latex/caption-model.mjs';
import {parseImageBlock, serializeImage} from '../apps/web/latex/images.mjs';
import {parseTableFloat} from '../apps/web/latex/table-floats.mjs';
import {importBlocks, serialize} from '../apps/web/src/editor/latex-codec.js';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {exportDocument} from '../apps/web/latex/packages.mjs';

const article = '\\documentclass{article}\n';
const caption = options => captionConfiguration(
  article + '\\usepackage{xcolor}\n' +
  '\\definecolor{lredblack}{RGB}{153,0,0}\n' +
  `\\usepackage[${options}]{caption}\n`);
const caption2 = options => captionConfiguration(
  article + `\\usepackage[${options}]{caption2}\n`);

test('caption source parts preserve every authored byte and expose inline math and breaks', () => {
  const source = '前 $a_{1}$ 与 \\(y^2\\) 中\\\\后\\newline 末\\par 段';
  const parts = captionSourceParts(source);
  assert.equal(parts.map(part => part.raw).join(''), source);
  for (const part of parts) assert.equal(source.slice(part.from, part.to), part.raw);
  assert.deepEqual(parts.filter(part => part.type === 'math').map(part => part.value),
    ['a_{1}', 'y^2']);
  assert.equal(parts.filter(part => part.type === 'break').length, 2);
  assert.equal(parts.filter(part => part.type === 'paragraph').length, 1);
  assert.equal(parts.find(part => part.type === 'text').value.includes('\n'), false);
});

test('caption and label command spans are shared by figure and table parsers', () => {
  const source = '\\caption[Short]{Body $x$}\\label{fig:a}';
  const command = captionCommandAt(source, 0);
  assert.equal(command.command, '\\caption');
  assert.equal(command.numbered, true);
  assert.equal(source.slice(command.shortRange.from, command.shortRange.to), '[Short]');
  assert.equal(source.slice(command.bodyRange.from, command.bodyRange.to), 'Body $x$');
  const label = labelCommandAt(source, command.to);
  assert.equal(label.value, 'fig:a');
  assert.equal(source.slice(label.argRange.from, label.argRange.to), 'fig:a');
  assert.equal(captionCommandAt('\\caption*{Star}', 0).numbered, false);
  const top = captionCommandAt('\\topcaption[Top]{Body}', 0);
  assert.deepEqual([top.command, top.topcaption, top.short], ['\\topcaption', true, 'Top']);
  assert.equal(captionCommandAt('\\caption[unclosed{Body}', 0), null);
  assert.equal(labelCommandAt('\\label{unclosed', 0), null);
});

test('P024 uses the class caption defaults without injecting article styling', () => {
  const config = captionConfiguration(article + '\\usepackage{caption}\n');
  assert.equal(config.source, 'caption');
  assert.equal(config.labelsep, 'colon');
  assert.equal(config.justification, 'justified');
  assert.equal(config.singlelinecheck, true);
  assert.equal(config.format, 'plain');
  assert.equal(config.width, null);
  assert.equal(config.fonts.font.size, null);
  assert.equal(config.fonts.label.weight, null);
  assert.deepEqual(config.diagnostics, []);
});

test('P387-P391 package options map to exact paragraph parameters', () => {
  const p387 = caption('font=normal,labelfont=bf,labelsep=quad');
  assert.deepEqual([p387.fonts.font.size, p387.fonts.text.weight, p387.fonts.label.weight,
    p387.labelsep, p387.justification, p387.singlelinecheck],
  ['normal', 'normal', 'bold', 'quad', 'justified', true]);

  const p388 = caption('font=small,labelfont=bf,labelsep=period,justification=centerlast');
  assert.deepEqual([p388.fonts.text.size, p388.fonts.label.weight, p388.labelsep,
    p388.justification, p388.singlelinecheck], ['small', 'bold', 'period', 'centerlast', true]);

  const p389 = caption('font=small,labelfont=bf,labelsep=period,justification=justified,singlelinecheck=no');
  assert.deepEqual([p389.justification, p389.singlelinecheck], ['justified', false]);

  const p390 = caption('font=small,labelfont=bf,labelsep=period,justification=raggedright,singlelinecheck=no');
  assert.deepEqual([p390.justification, p390.singlelinecheck], ['raggedright', false]);

  const p391 = caption('labelsep=newline');
  assert.equal(p391.labelsep, 'newline');
});

test('P737-P744 keep colors, hanging format, braced font lists and width separate', () => {
  const p737 = caption('font={small,color=lredblack},labelfont=bf,labelsep=period,singlelinecheck=no');
  assert.deepEqual([p737.fonts.font.size, p737.fonts.font.colorHex,
    p737.fonts.label.weight, p737.labelsep, p737.singlelinecheck],
  ['small', '#990000', 'bold', 'period', false]);
  const undefinedColor = caption('font={small,color=lredblack},labelfont=bf,labelsep=period,singlelinecheck=no')
    .diagnostics;
  assert.deepEqual(undefinedColor, []);

  const missing = captionConfiguration(article +
    '\\usepackage[font={small,color=lredblack}]{caption}\n');
  assert.equal(missing.fonts.font.colorHex, null);
  assert.ok(missing.diagnostics.includes('undefined-color:lredblack'));
  assert.deepEqual(missing.rawDeclarations.map(entry => entry.raw),
    ['\\usepackage[font={small,color=lredblack}]{caption}']);

  const p738 = caption('font=small,justification=centerlast');
  assert.deepEqual([p738.fonts.font.size, p738.justification], ['small', 'centerlast']);

  const p739 = caption('font=small,labelfont=bf,labelsep=period,justification=justified,singlelinecheck=no');
  assert.deepEqual([p739.fonts.text.size, p739.fonts.label.weight, p739.justification,
    p739.singlelinecheck], ['small', 'bold', 'justified', false]);

  const p740 = caption('font=small,labelfont=bf,labelsep=period');
  assert.deepEqual([p740.fonts.text.size, p740.labelsep, p740.singlelinecheck, p740.justification],
    ['small', 'period', true, 'justified']);

  const p741 = caption('font=small,labelfont=bf,labelsep=period,singlelinecheck=no');
  assert.deepEqual([p741.justification, p741.singlelinecheck], ['justified', false]);

  const p742 = caption('format=hang,font=bf');
  assert.deepEqual([p742.format, p742.fonts.font.weight, p742.fonts.label.weight,
    p742.fonts.text.weight], ['hang', 'bold', 'bold', 'bold']);

  const p743 = caption('labelfont={bf},textfont={it}');
  assert.deepEqual([p743.fonts.label.weight, p743.fonts.text.style, p743.fonts.font.weight],
    ['bold', 'italic', null]);

  const p744 = caption('labelfont=sl,font=small,width=0.9\\textwidth');
  assert.deepEqual([p744.fonts.label.style, p744.fonts.text.size, p744.width,
    p744.widthCss], ['oblique', 'small', '0.9\\textwidth', '90%']);
});

test('P220 caption2 options stay legacy and P1053 topcapt stays a command provider', () => {
  const legacy = caption2('bf,footnotesize');
  assert.equal(legacy.source, 'caption2');
  assert.deepEqual([legacy.fonts.label.weight, legacy.fonts.font.size, legacy.labelsep,
    legacy.singlelinecheck], ['bold', 'footnotesize', 'colon', true]);
  assert.deepEqual(legacy.rawDeclarations.map(entry => entry.raw),
    ['\\usepackage[bf,footnotesize]{caption2}']);

  const top = captionConfiguration(article + '\\usepackage{topcapt}\n');
  assert.equal(top.topcapt, true);
  assert.equal(top.source, null);
});

test('distinct caption declarations are never deduplicated or rewritten', () => {
  const declarations = [
    '\\usepackage[font=small,labelfont=bf,labelsep=period]{caption}',
    '\\usepackage[font=small,labelfont=bf,labelsep=period,justification=justified,singlelinecheck=no]{caption}',
  ];
  const preamble = article + declarations.join('\n') + '\n';
  const config = captionConfiguration(preamble);
  assert.deepEqual(config.rawDeclarations.map(entry => entry.raw), declarations);
  assert.deepEqual(config.loads.map(entry => entry.optionsRaw),
    ['font=small,labelfont=bf,labelsep=period',
      'font=small,labelfont=bf,labelsep=period,justification=justified,singlelinecheck=no']);
});

test('font precedence is font then labelfont/textfont, and width is a paragraph box', () => {
  const config = caption('font={small,color=lredblack,bf},labelfont=it,textfont=sl,width=0.9\\textwidth');
  const fonts = captionMergedFonts(config);
  assert.deepEqual([fonts.font.size, fonts.font.weight, fonts.font.colorHex],
    ['small', 'bold', '#990000']);
  assert.deepEqual([fonts.label.weight, fonts.label.style, fonts.text.weight, fonts.text.style],
    ['bold', 'italic', 'bold', 'oblique']);
  assert.equal(captionWidthCss('0.9\\textwidth'), '90%');
  assert.equal(captionWidthCss('3cm'), '3cm');
  assert.equal(captionWidthCss('\\dynamicwidth'), null);
});

const figureSource = (captionCommand = '\\caption') =>
  `\\begin{figure}[H]\n\\centering\n\\includegraphics[width=3cm]{a.png}\n` +
  `${captionCommand}[Short]{Long $x$}\n\\label{fig:a}\n\\end{figure}`;

test('figure caption, short title and label edits patch only their source ranges', () => {
  for (const command of ['\\caption', '\\topcaption']) {
    const source = figureSource(command);
    const parsed = parseImageBlock(source);
    assert.equal(parsed.type, 'documentImage');
    assert.equal(parsed.attrs.captionCommand, command);
    assert.equal(parsed.attrs.captionPosition, command === '\\topcaption' ? 'above' : 'below');
    assert.equal(serializeImage(parsed.attrs), source);

    const body = parseImageBlock(source);
    body.attrs.caption = 'New body';
    assert.equal(serializeImage(body.attrs),
      source.replace('{Long $x$}', '{New body}'));

    const short = parseImageBlock(source);
    short.attrs.captionShort = 'New short';
    assert.equal(serializeImage(short.attrs),
      source.replace('[Short]', '[New short]'));

    const label = parseImageBlock(source);
    label.attrs.label = 'fig:b';
    assert.equal(serializeImage(label.attrs),
      source.replace('{fig:a}', '{fig:b}'));
  }
});

test('table caption, short title and label edits preserve topcaption and all other bytes', () => {
  const source = '\\begin{table}[htbp]\n\\centering\n' +
    '\\topcaption[Short]{Long $x$}\n\\label{tab:a}\n' +
    '\\begin{tabular}{ll}\na & b \\\\\n\\end{tabular}\n\\end{table}';
  const node = importBlocks(source)[0];
  assert.equal(node.type, 'table');
  assert.equal(node.attrs.captionCommand, '\\topcaption');
  assert.equal(node.attrs.captionPosition, 'above');
  assert.equal(serialize(node), source);

  const captionNode = importBlocks(source)[0];
  captionNode.attrs.caption = 'New body';
  assert.equal(serialize(captionNode), source.replace('{Long $x$}', '{New body}'));

  const shortNode = importBlocks(source)[0];
  shortNode.attrs.shortCaption = 'New short';
  assert.equal(serialize(shortNode), source.replace('[Short]', '[New short]'));

  const labelNode = importBlocks(source)[0];
  labelNode.attrs.label = 'tab:b';
  assert.equal(serialize(labelNode), source.replace('{tab:a}', '{tab:b}'));
});

test('every option preamble and body survives import-export-import byte for byte', () => {
  const options = [
    '', 'font=normal,labelfont=bf,labelsep=quad',
    'font=small,labelfont=bf,labelsep=period,justification=centerlast',
    'font=small,labelfont=bf,labelsep=period,justification=justified,singlelinecheck=no',
    'font=small,labelfont=bf,labelsep=period,justification=raggedright,singlelinecheck=no',
    'labelsep=newline',
    'font={small,color=lredblack},labelfont=bf,labelsep=period,singlelinecheck=no',
    'font=small,justification=centerlast',
    'font=small,labelfont=bf,labelsep=period',
    'font=small,labelfont=bf,labelsep=period,singlelinecheck=no',
    'format=hang,font=bf',
    'labelfont={bf},textfont={it}',
    'labelfont=sl,font=small,width=0.9\\textwidth',
  ];
  const body = figureSource() + '\n\n' +
    '\\begin{table}[htbp]\n\\centering\n\\topcaption[Short]{Long}\n\\label{tab:a}\n' +
    '\\begin{tabular}{ll}\na & b \\\\\n\\end{tabular}\n\\end{table}';
  for (const option of options) {
    const source = article + '\\usepackage{xcolor}\n\\definecolor{lredblack}{RGB}{153,0,0}\n' +
      `\\usepackage[${option}]{caption}\n\\begin{document}\n${body}\n\\end{document}\n`;
    const parsed = parseDocument(source);
    assert.equal(parsed.start + parsed.blocks.join('') + parsed.end, source, option);
    const nodes = parsed.blocks.flatMap(block => importBlocks(block));
    const exported = exportDocument(parsed, nodes.map(serialize).join(''));
    const split = source.indexOf('\\begin{document}');
    assert.ok(exported.startsWith(source.slice(0, split)), option + ' preamble bytes');
    const squash = value => value.replace(/\s+/g, '');
    assert.equal(squash(exported.slice(exported.indexOf('\\begin{document}'))),
      squash(source.slice(split)), option + ' body bytes');
  }
  const legacy = article + '\\usepackage[bf,footnotesize]{caption2}\n\\begin{document}\n' +
    figureSource() + '\n\\end{document}\n';
  const parsed = parseDocument(legacy);
  const legacyExport = exportDocument(parsed, parsed.blocks.flatMap(importBlocks).map(serialize).join(''));
  const legacySplit = legacy.indexOf('\\begin{document}');
  assert.ok(legacyExport.startsWith(legacy.slice(0, legacySplit)));
  assert.equal(legacyExport.slice(legacyExport.indexOf('\\begin{document}')).replace(/\s+/g, ''),
    legacy.slice(legacySplit).replace(/\s+/g, ''));
});
