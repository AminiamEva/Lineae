// 2A-4: theorem environments come from real preamble declarations.
import test from 'node:test';
import assert from 'node:assert/strict';

import {theoremDeclarations, theoremEnvironments} from '../apps/web/latex/theorem.mjs';
import {
  packageDeclarations, resolvePackages, resolveTheoremDeclarations, exportDocument,
} from '../apps/web/latex/packages.mjs';

const declare = source => theoremEnvironments(source);

test('newtheorem reads both optional forms and keeps exact environment names', () => {
  const source = [
    '\\theoremstyle{definition}',
    '\\newtheorem{theorem}{Theorem}[section]',
    '\\newtheorem{lemma}[theorem]{Lemma}',
    '\\newtheorem*{note}{Note}',
    '\\newtheorem{remark}{Remark}',
    '\\newtheorem{satz*}{Satz}',
    '\\begin{document}',
  ].join('\n');
  const records = theoremDeclarations(source).filter(record => record.env);
  assert.deepEqual(records.map(record => record.env),
    ['theorem', 'lemma', 'note', 'remark', 'satz*']);
  const environments = declare(source);
  assert.deepEqual(environments.get('theorem'),
    {...environments.get('theorem'), command: 'newtheorem', title: 'Theorem',
      style: 'definition', numbered: true, counter: null, parent: 'section', swap: false});
  assert.equal(environments.get('lemma').counter, 'theorem');
  assert.equal(environments.get('lemma').parent, null);
  assert.equal(environments.get('note').numbered, false);
  assert.equal(environments.get('satz*').numbered, true);
  for (const record of records) {
    assert.equal(source.slice(record.start, record.end),
      source.slice(record.start, record.end).trim(), record.env);
    assert.ok(source.slice(record.start, record.end).startsWith('\\newtheorem'), record.env);
  }
});

test('theoremstyle, swapnumbers and the nine-argument newtheoremstyle apply in order', () => {
  const source = [
    '\\swapnumbers',
    '\\newtheoremstyle{mine}{1pt}{2pt}{\\itshape}{0pt}{\\bfseries}{:}{ }{}',
    '\\theoremstyle{mine}',
    '\\newtheorem{claim}{Claim}',
    '\\newtheoremstyle{broken}{1pt}{2pt}',
  ].join('\n');
  const records = theoremDeclarations(source);
  assert.deepEqual(records.map(record => record.command),
    ['swapnumbers', 'newtheoremstyle', 'theoremstyle', 'newtheorem', 'newtheoremstyle']);
  const defined = records[1];
  assert.equal(defined.style, 'mine');
  assert.equal(defined.complete, true);
  assert.deepEqual(defined.args, ['1pt', '2pt', '\\itshape', '0pt', '\\bfseries', ':', ' ', '']);
  const claim = records[3];
  assert.equal(claim.style, 'mine');
  assert.equal(claim.swap, true);
  assert.equal(records[4].complete, false);
});

test('thmtools declaretheorem keeps keys, nested brackets and sibling precedence', () => {
  const source = [
    '\\declaretheoremstyle[headfont=\\bfseries,headpunct={:}]{exercise}',
    '\\declaretheorem[style=exercise,name=Exercise]{exercise}',
    '\\declaretheorem[name={Theorem [A]},numberwithin=section,sibling=thm]{claim}',
    '\\declaretheorem[numbered=no,title={\\cite[p.~37]{x} Note}]{aside}',
    '\\declaretheorem[headformat=swapnumber]{swap}',
  ].join('\n');
  const style = theoremDeclarations(source)[0];
  assert.equal(style.command, 'declaretheoremstyle');
  assert.equal(style.style, 'exercise');
  assert.deepEqual(style.keys, [['headfont', '\\bfseries'], ['headpunct', ':']]);
  const environments = declare(source);
  assert.equal(environments.get('exercise').style, 'exercise');
  assert.equal(environments.get('exercise').title, 'Exercise');
  const claim = environments.get('claim');
  assert.equal(claim.title, 'Theorem [A]');
  assert.equal(claim.parent, 'section');
  assert.equal(claim.counter, null);
  assert.equal(environments.get('aside').numbered, false);
  assert.equal(environments.get('aside').title, '\\cite[p.~37]{x} Note');
  assert.equal(environments.get('swap').swap, true);
});

test('ntheorem styles and body fonts reach the declaration without losing options', () => {
  const preamble = [
    '\\documentclass{book}',
    '\\usepackage[framed,amsmath,thmmarks,hyperref]{ntheorem}',
    '\\theoremstyle{nonumberbreak}',
    '\\theorembodyfont{\\itshape}',
    '\\newtheorem{satz}{Satz}',
  ].join('\n');
  const declaration = declare(preamble).get('satz');
  assert.equal(declaration.style, 'nonumberbreak');
  assert.equal(declaration.numbered, false);
  assert.equal(declaration.bodyfont, '\\itshape');
  const [record] = packageDeclarations(preamble).filter(item => item.name === 'ntheorem');
  assert.equal(record.optionsRaw, 'framed,amsmath,thmmarks,hyperref');
  const saved = exportDocument({start: preamble + '\n', end: '\\end{document}\n', eol: '\n'}, 'Body.\n');
  assert.ok(saved.includes('\\usepackage[framed,amsmath,thmmarks,hyperref]{ntheorem}'));
});

test('local ntheorem styles stay unnamed instead of being invented', () => {
  const preamble = '\\documentclass{book}\n\\usepackage{saetze-schmoeger}\n';
  const environments = declare(preamble);
  assert.equal(environments.size, 0);
  assert.deepEqual(resolveTheoremDeclarations(preamble, '\\begin{satz}x\\end{satz}'), []);
});

test('conditional declarations are not active declarations', () => {
  const source = '\\ifdefined\\foo \\newtheorem{ghost}{Ghost} \\fi \\newtheorem{real}{Real}';
  const environments = declare(source);
  assert.equal(environments.has('ghost'), false);
  assert.equal(environments.get('real').title, 'Real');
});

test('editor declarations stop once the preamble defines the environment', () => {
  const body = '\\begin{theorem}x\\end{theorem}';
  assert.deepEqual(resolveTheoremDeclarations('\\documentclass{article}', body),
    ['\\ifcsname theorem\\endcsname\\else\\newtheorem{theorem}{Theorem}\\fi']);
  const declared = '\\documentclass{article}\n\\declaretheorem[name=Theorem]{theorem}';
  assert.deepEqual(resolveTheoremDeclarations(declared, body), []);
  const starred = '\\documentclass{article}\n\\newtheorem*{lemma}{Lemma}';
  assert.deepEqual(resolveTheoremDeclarations(starred, '\\begin{lemma}x\\end{lemma}'), []);
});

test('amsclass includes amsthm, so the proof body adds no package', () => {
  const proof = '\\begin{proof}x\\end{proof}';
  assert.deepEqual(resolvePackages('\\documentclass{amsart}', proof).map(rule => rule.name), []);
  assert.deepEqual(resolvePackages('\\documentclass{article}', proof).map(rule => rule.name), ['amsthm']);
});
