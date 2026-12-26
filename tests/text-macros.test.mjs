import test from 'node:test';
import assert from 'node:assert/strict';
import {staticMacroCommands} from '../apps/web/latex/environment-definitions.mjs';
import {importEditorBlocks,inlineSourceRange} from '../apps/web/src/editor/source-sync.js';
import {serialize} from '../apps/web/src/editor/latex-codec.js';

const tex=String.raw;
const macroCommands=staticMacroCommands(tex`\newcommand{\important}[1]{\textbf{#1}}
\def\hello#1{Hello, \important{#1}!}
\def\swap#1#2{#2#1}
\newcommand{\reversepair}[2]{#2#1}
\newcommand{\pair}[2][A]{#1:#2}
\newcommand{\brand}{Old}
\renewcommand{\brand}{New}
\providecommand{\brand}{Ignored}
\providecommand{\fallback}{OK}
\def\looping#1{\looping{#1}}
\def\splitpair#1,#2{#1:#2}
\def\many#1{#1#1#1#1#1#1#1#1}
\begin{document}`);

function previews(raw){
  const [node]=importEditorBlocks(raw,{macroCommands});
  assert.equal(node.type,'paragraph');
  assert.equal(serialize(node).trim(),raw);
  return node.content.flatMap((child,index)=>{
    if(child.type!=='rawInline')return [];
    const {from,to}=inlineSourceRange(raw,node,index);
    assert.equal(raw.slice(from,to),child.attrs.source);
    return [child.attrs];
  });
}

test('one source atom owns the complete nested formatted expansion',()=>{
  const [hello]=previews('\\hello {World}');
  assert.equal(hello.label,'Hello, World!');
  assert.equal(hello.runs.find(run=>run.text==='World').marks[0].type,'bold');
});

test('undelimited parameters take one token each and leave following text alone',()=>{
  const calls=previews('\\swap ab, \\reversepair 甲乙丙');
  assert.deepEqual(calls.map(({source,label})=>[source,label]),[['\\swap ab','ba'],['\\reversepair 甲乙','乙甲']]);
});

test('optional arguments, redefinition, provide and empty groups preserve exact calls',()=>{
  assert.deepEqual(previews('See \\pair{B}, \\pair[X]{Y}, \\brand{} and \\fallback.').map(a=>a.label),
    ['A:B','X:Y','New','OK']);
  assert.equal(previews('\\brand word')[0].source,'\\brand ');
});

test('unsafe calls stay opaque',()=>{
  for(const raw of ['\\looping{x}','\\splitpair a,b','\\important','\\important{\\unknown{x}}',
    '\\many{\\many{\\many{\\many{\\many{abc}}}}}']){
    const [node]=importEditorBlocks(raw,{macroCommands});
    assert.equal(node.type,'raw',raw);
    assert.equal(node.attrs.source,raw);
  }
});
