import test from 'node:test';
import assert from 'node:assert/strict';
import {loadEnvironmentDefinitions,staticMacroCommands} from '../apps/web/latex/environment-definitions.mjs';
import {editorSourceBlocks,importEditorBlocks,inlineSourceRange,sourceProjection} from '../apps/web/src/editor/source-sync.js';
import {parseDocument} from '../apps/web/latex/document.mjs';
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

function previews(raw,preamble){
  const environmentDefinitions=preamble&&loadEnvironmentDefinitions(preamble);
  const [node]=importEditorBlocks(raw,preamble?{environmentDefinitions,engine:'xelatex',
    macroCommands:staticMacroCommands(preamble,environmentDefinitions)}:{macroCommands});
  assert.equal(node.type,'paragraph');
  assert.equal(serialize(node).trim(),raw);
  return node.content.flatMap((child,index)=>{
    if(child.type!=='rawInline')return [];
    const {from,to}=inlineSourceRange(raw,node,index);
    assert.equal(raw.slice(from,to),child.attrs.source);
    return [child.attrs];
  });
}

test('substitution preserves TeX control words on both sides of parameters',()=>{
  const preamble=tex`\newcommand{\barx}{OK}\newcommand{\barxy}{WRONG}
\newcommand{\foo}[1]{#1y}\def\prefix#1{\barx#1}
\def\join#1#2#3{#1#2#3}\def\wrap#1{\foo{#1}}
\def\mathwrap#1{\ensuremath{#1y}}`;
  for(const call of [tex`\foo{\barx}`,tex`\foo\barx `,tex`\prefix{y}`,
    tex`\join{\barx}{}{y}`,tex`\wrap{\barx}`]){
    const [atom]=previews('A'+call+'B',preamble);
    assert.equal(atom.source,call);
    assert.equal(atom.label,'OKy',call);
  }
  assert.equal(previews(tex`A\mathwrap{\alpha}B`,preamble)[0].mathPreview,tex`\alpha y`);
});

test('a later static binding supersedes the declaration without erasing its source',()=>{
  const original=tex`\newcommand{\name}{John}`;
  const raw=tex`Value: \name after`;
  for(const binding of [tex`\let\name\relax`,tex`\let \name = \relax`]){
    const [atom]=previews(raw,original+binding);
    assert.equal(atom.source,'\\name ');
    assert.equal(atom.label,'');
    assert.equal(previews(raw,original+binding+tex`\def\name{Jane}`)[0].label,'Jane');
    assert.equal(previews(raw,original+binding+tex`\providecommand{\name}{Jane}`)[0].label,'Jane');
  }
  for(const local of [tex`{\let\name\relax}`,tex`\iffalse\let\name\relax\fi`])
    assert.equal(previews(raw,original+local)[0].label,'John');
  for(const binding of [tex`\let\name\unknown`,tex`\RenewCommandCopy{\name}{\unknown}`])
    assert.ok(!staticMacroCommands(original+binding).has('name'));
});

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

test('a standalone figure macro projects verified subfigures and serializes the original call',()=>{
  const definition=tex`\newcommand{\panels}[4]{%
\begin{figure}[H]
  \centering
  \begin{subfigure}[t]{0.38\textwidth}
    \centering
    \includegraphics[width=\textwidth]{#3}
    \caption{}
  \end{subfigure}\hfill
  \begin{subfigure}[t]{0.38\textwidth}
    \centering
    \includegraphics[width=\textwidth]{#4}
    \caption{}
  \end{subfigure}
  \caption{#2}
  \label{#1}
\end{figure}}`;
  const raw=tex`\panels {fig:x}{方孔 $x$}{imgs/a.jpg}{imgs/b.jpg}`;
  const project=(call,decl=definition)=>importEditorBlocks(call,{macroCommands:staticMacroCommands(decl+'\n\\begin{document}')});
  const [node]=project(raw);
  assert.equal(serialize(node),raw);
  const {preview}=node.attrs;
  assert.equal(preview.type,'subfigures');
  assert.equal(preview.attrs.label,'fig:x');
  assert.equal(preview.attrs.caption,'方孔 $x$');
  assert.equal(preview.attrs.spacing,'\\hfill');
  assert.deepEqual(preview.content.map(child=>child.attrs.path),['imgs/a.jpg','imgs/b.jpg']);
  assert.equal(project(raw,definition.replace('[4]','[5]'))[0].attrs.preview,undefined);
  assert.equal(project(raw+'{}',definition.replace('[4]','[5]'))[0].attrs.preview.type,'subfigures');
  for(const eol of ['\n','\r\n']){
    const calls=[raw,raw.replace('fig:x','fig:y')];
    const text=['\\begin{document}',raw,'',definition,'',...calls,'','\\end{document}'].join('\n').replaceAll('\n',eol);
    const parsed=parseDocument(text);
    const parts=editorSourceBlocks(parsed.blocks,macroCommands);
    assert.equal(parts.map(p=>p.raw).join(''),parsed.blocks.join(''));
    assert.equal(macroCommands.has('panels'),false);
    const content=parts.flatMap(p=>importEditorBlocks(p.raw,p));
    assert.ok(!content[0].attrs?.preview);
    assert.deepEqual(content.slice(-2).map(n=>n.attrs.preview.attrs.label),['fig:x','fig:y']);
    assert.deepEqual(content.slice(-2).map(n=>serialize(n).trim()),calls);
    const mapped=sourceProjection(text,{type:'doc',content});
    for(const call of calls){
      const range=mapped.blocks.find(b=>b.from===text.lastIndexOf(call));
      assert.equal(range.count,1);
      assert.equal(text.slice(range.from,range.to).trim(),call);
      assert.ok(range.macroCommands.has('panels'));
    }
    const mixed=calls.join(eol)+' extra';
    assert.equal(editorSourceBlocks([definition,mixed],macroCommands).at(-1).raw,mixed);
  }
  for(const call of [raw+' extra',raw.replace('imgs/a.jpg','a'.repeat(16384))])
    assert.ok(project(call).every(n=>!n.attrs?.preview));
});
