import test from 'node:test';
import assert from 'node:assert/strict';
import {Manuscript} from '../apps/web/folio/model.mjs';
import {localReferences,referenceChoices} from '../apps/web/folio/reference-choices.mjs';

test('Reference choices filter inactive and duplicate labels and classify equation environments',()=>{
  const found=localReferences([
    '% \\label{comment}', '\\iffalse\\label{ignored}\\fi',
    '\\newcommand{\\demo}{\\label{example}}','\\verb|\\label{literal}|',
    '\\section{A}\\label{intro}', '\\begin{align}a &= b \\label{energy}\\end{align}',
    '\\label{duplicate}\\label{duplicate}'
  ].join('\r\n'));
  assert.deepEqual(found,[{key:'intro',equation:false},{key:'energy',equation:true},
    {key:'duplicate',equation:false,duplicate:true}]);
});

test('The active chapter wins over snapshots, sibling and xr labels are scoped and cycles terminate',async()=>{
  const entry={mainFile:'main.tex',path:'ch/live.tex',source:[
    '\\documentclass{article}', '\\usepackage{xr}', '\\externaldocument[old-]{published}',
    '\\begin{document}', '\\input{ch/live}', '\\include{ch/next}', '\\label{parent}', '\\label{ambiguous}', '\\end{document}'
  ].join('\n')};
  const m=new Manuscript('Live\\label{current}'),assets=new Map([
    ['ch/live.tex',new Blob(['Live\\label{stale}'])],
    ['ch/next.tex',new Blob(['\\begin{equation}\\label{E}x=1\\end{equation}\\input{live}\\label{ambiguous}'])],
    ['other.tex',new Blob(['\\label{orphan}'])],
    ['published.aux',new Blob(['\\newlabel{r}{{1}{2}{Title}{equation.1}{}}'])],
  ]);
  const records=await referenceChoices(m,{entry,path:entry.path,assets});
  assert.deepEqual(records.map(item=>item.key).sort(),['E','current','old-r','parent']);
  assert.deepEqual(records.filter(item=>item.equation).map(item=>item.key).sort(),['E','old-r']);
});

test('the reference picker includes listing labels, never their literal commands',()=>{
  const found=localReferences([
    '\\begin{lstlisting}[caption={Sample},label={lst:a}]',
    '\\label{example}', '\\end{lstlisting}',
    '\\begin{equation}\\label{eq:x}x=1\\end{equation}',
    '\\label{normal}',
  ].join('\r\n'));
  assert.deepEqual(found,[{key:'lst:a',equation:false},{key:'eq:x',equation:true},{key:'normal',equation:false}]);
});