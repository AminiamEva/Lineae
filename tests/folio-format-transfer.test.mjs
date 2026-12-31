import test from 'node:test';
import assert from 'node:assert/strict';
import {Manuscript,bounds,caret,inside} from '../apps/web/folio/model.mjs';
import {capturePaint,applyPaint,copyTypography,pasteTypography} from '../apps/web/folio/format-transfer.mjs';

const raw=String.raw;
function doc(body){
  return new Manuscript('\\documentclass{article}\n\\usepackage{xcolor,soul}\n\\usepackage[normalem]{ulem}\n\\begin{document}\n'+body+'\n\\end{document}',{xe:true});
}
function select(m,word){
  const anchor=m.source.indexOf(word,m.doc.from);
  assert.notEqual(anchor,-1);
  m.selection={anchor,head:anchor+word.length};
  const {part}=inside(m.doc,anchor);
  return {lines:[{part,cells:part.runs.flatMap(r=>r.offsets?[r]:
    Array.from(r.text??'',(c,i)=>({from:r.from+i,to:r.from+i+1,text:c})))}]};
}
function verify(m,op){
  const before=m.source,selection=m.selection;
  assert.ok(op?.edits);
  assert.ok(m.apply(op.edits,op.next));
  const after=m.source;
  assert.ok(m.history());
  assert.equal(m.source,before);
  assert.deepEqual(m.selection,selection);
  assert.ok(m.history(true));
  assert.equal(m.source,after);
}
test('paint the complete stack once without copying an anchor or destination',()=>{
  const m=doc(raw`\href{https://example.org}{\textbf{\textcolor{red}{{\sethlcolor{yellow}\hl{Original}}}}} and \textit{Target}`);
  const marks=capturePaint(m,select(m,'Original'));
  assert.deepEqual(marks,['bold','color:red','highlight:yellow']);
  verify(m,applyPaint(m,select(m,'Target'),marks));
  assert.ok(m.source.includes(raw`and \textbf{\textcolor{red}{{\sethlcolor{yellow}\hl{Target}}}}`));
  assert.equal(m.source.slice(...bounds(m.selection)),'Target');
  assert.equal(m.source.match(/href/g).length,1);
});

test('paint unformatted text to clear the target but preserve its link',()=>{
  const m=doc(raw`Original and \href{dest}{\textit{Target}}`);
  const marks=capturePaint(m,select(m,'Original'));
  verify(m,applyPaint(m,select(m,'Target'),marks));
  assert.ok(m.source.includes(raw`\href{dest}{Target}`));
});

test('partial geometry does not authorize capture, painting or clipboard replacement',()=>{
  const m=doc(raw`\textbf{Original} and Target`);
  const layout=select(m,'Original');
  layout.lines[0].cells.splice(1,1);
  assert.equal(capturePaint(m,layout),undefined);
  assert.equal(copyTypography(m,layout,'Original'),undefined);
  assert.equal(applyPaint(m,layout,['italic']),undefined);
  assert.equal(pasteTypography(m,layout,[{text:'No',marks:['italic']}],'keep'),undefined);
});

for(const mode of ['keep','merge'])test('paste '+mode+' reconstructs only permitted visual properties',()=>{
  const m=doc(raw`\textcolor{blue}{\textbf{Original}} and Target`);
  const chunks=copyTypography(m,select(m,'Original'),'Original');
  const layout=select(m,'Target');
  verify(m,pasteTypography(m,layout,chunks,mode));
  const inserted=mode==='keep'?raw`\textbf{\textcolor{blue}{Original}}`:raw`\textbf{Original}`;
  assert.ok(m.source.includes('and '+inserted));
  assert.equal(m.selection.head,m.source.indexOf('and ')+4+inserted.length);
});

test('mixed formatted clipboard content retains source escapes and repeated explicit spaces',()=>{
  const m=doc(raw`\textbf{A\&B}\space{}\space{}\textit{Two} and Target`);
  const chunks=copyTypography(m,select(m,raw`A\&B}\space{}\space{}\textit{Two`),'A&B  Two');
  const layout=select(m,'Target');
  m.selection=caret(m.selection.head);
  verify(m,pasteTypography(m,layout,chunks,'keep'));
  assert.ok(m.source.includes(raw`Target\textbf{A\&B}\space{}\space{}\textit{Two}`));
});
