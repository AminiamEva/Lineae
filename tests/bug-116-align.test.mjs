import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {mathDocumentSource,mathEditorSource,numberedMathRows,alignmentEditorValue} from '../apps/web/latex/math-environments.mjs';
import {containedMathEdit} from '../apps/web/src/editor/math-align.mjs';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {importBlocks} from '../apps/web/src/editor/latex-codec.js';
import {sourceProjection,standaloneMathChanges} from '../apps/web/src/editor/source-sync.js';
const original=readFileSync(new URL('./fixtures/bug-116-original.tex',import.meta.url),'utf8');
const source=original.match(/\\begin\{align\}[\s\S]*?\\end\{align\}/)[0];
const normalized=String.raw`\begin{aligned}a & =1\\ b & =x6\end{aligned}`;
test('BUG-116 root suffix preserves numbered environment and row ownership',()=>{
  const saved=mathDocumentSource(normalized+'g',source);
  assert.match(saved,/^\\begin\{align\}/);
  assert.deepEqual(numberedMathRows({latex:saved}),[{index:0,label:'eq:a'},{index:1,label:null,unnumbered:true}]);
  assert.match(saved,/x6g\\notag/);
});
test('BUG-116 input deletion retains row metadata after intermediate Save As',()=>{
  const first=mathDocumentSource(normalized+'g',source);
  const last=mathDocumentSource(normalized,first);
  assert.deepEqual(numberedMathRows({latex:last}),numberedMathRows({latex:source}));
  assert.equal(mathEditorSource(last).replace(/\s/g,''),normalized.replace(/\s/g,''));
});
test('BUG-116 row-end insert and deletion never consume hidden annotations',()=>{
  const typed=normalized.replace('x6','x6g');
  const edit=containedMathEdit(source,normalized,typed);
  assert.equal(edit.latex,source.replace('x6','x6g'));
  assert.equal(containedMathEdit(edit.latex,typed,normalized).latex,source);
});
test('BUG-116 source sync patches only the align and preserves the untouched tail',()=>{
  const doc={type:'doc',content:parseDocument(original).blocks.flatMap(importBlocks)};
  const projection=sourceProjection(original,doc);
  doc.content.find(n=>n.type==='mathBlock').attrs.latex=source.replace('x6','x6g');
  const changes=standaloneMathChanges(projection,doc);
  assert.ok(changes);
  const saved=changes.toReversed().reduce((s,c)=>s.slice(0,c.from)+c.insert+s.slice(c.to),original);
  assert.equal(saved,original.replace('x6','x6g'));
});
for(const [name,previous] of [
  ['nonumber',source.replace('\\notag','\\nonumber')],
  ['two labels',source.replace('\\notag','\\label{eq:b}')],
  ['explicit tag',source.replace('\\label{eq:a}','\\tag{A}\\label{eq:a}')],
  ['starred tag',source.replace('\\label{eq:a}','\\tag*{A}\\label{eq:a}')],
  ['CRLF',source.replaceAll('\n','\r\n')],
  ['nested matrix',source.replace('a&=1','a&=\\begin{pmatrix}1&2\\\\3&4\\end{pmatrix}')],
])test('BUG-116 retains row metadata and source spelling: '+name,()=>{
  const old=mathEditorSource(previous),next=alignmentEditorValue(old+'g',previous);
  assert.equal(next,old.replace('x6','x6g'));
  const edit=containedMathEdit(previous,old,next);
  assert.equal(edit.latex,previous.replace('x6','x6g'));
  assert.equal(containedMathEdit(edit.latex,next,old).latex,previous);
  assert.deepEqual(numberedMathRows({latex:mathDocumentSource(old+'g',previous)}),numberedMathRows({latex:previous}));
});
test('BUG-116 first-row boundary keeps label on that row',()=>{
  const next=normalized.replace('=1','=1g');
  const edit=containedMathEdit(source,normalized,next);
  assert.equal(edit.latex,source.replace('=1','=1g'));
  assert.equal(containedMathEdit(edit.latex,next,normalized).latex,source);
});
test('BUG-116 does not reinterpret unrelated formula environments',()=>{
  for(const previous of ['x+y',String.raw`\begin{align*}a&=1\end{align*}`,String.raw`\begin{equation}x\end{equation}`]){
    assert.equal(alignmentEditorValue(normalized+'g',previous),normalized+'g');
  }
  const two=normalized+normalized;
  assert.equal(alignmentEditorValue(two,source),two);
});
