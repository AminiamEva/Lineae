import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Compositor} from '../apps/web/folio/layout.mjs';
import {Manuscript,caret} from '../apps/web/folio/model.mjs';
import {copyTextRuns,pasteTextRuns} from '../apps/web/folio/rich-clipboard.mjs';

const engine=new Compositor({
  glyph:text=>({text,width:8,ascent:12,height:16}),pair:()=>0,
  math:()=>({width:30,ascent:20,height:30}),raw:()=>40,image:()=>.5,
});
const doc=body=>new Manuscript('\\documentclass{article}\r\n\\usepackage{xcolor}\r\n\\begin{document}\r\n'+body+'\r\n\\end{document}');
const layout=m=>engine.layout(m.source,m.doc);
test('copy preserves verified marks across text runs and merge retains only emphasis',()=>{
  for(const mode of ['keep','merge']){
    const m=doc('A\\textbf{B}\\textcolor{red}{C}\\%\\_D\r\n\r\nEnd');
    const [start,end]=m.doc.blocks;
    m.selection={head:start.bodyFrom,anchor:start.bodyTo};
    const runs=copyTextRuns(m,layout(m),'ABC%_D');
    assert.ok(runs);
    const before=m.source,selection=m.selection=caret(end.bodyTo);
    const op=pasteTextRuns(m,layout(m),runs,mode);
    m.apply(op.edits,op.next);
    const after=before.replace('End','EndA\\textbf{B}'+(mode==='keep'?'\\textcolor{red}{C}':'C')+'\\%\\_D');
    assert.equal(m.source,after);
    assert.equal(m.selection.head,after.indexOf('\r\n\\end'));
    m.history(false);
    assert.equal(m.source,before);
    assert.deepEqual(m.selection,selection);
    m.history(true);
    assert.equal(m.source,after);
  }
});
test('clips never inject control words or rewrite opaque content',()=>{
  const m=doc('A\\textbf{B} $x$\r\n\r\nNext');
  const [a,b]=m.doc.blocks;
  m.selection={anchor:a.bodyFrom,head:a.bodyTo};
  assert.equal(copyTextRuns(m,layout(m),'AB $other$'),undefined);
  m.selection=caret(b.bodyTo);
  const runs=[{text:'\\input{evil}',marks:['bold']}];
  assert.equal(pasteTextRuns(m,layout(m),runs,'text'),undefined);
  assert.equal(pasteTextRuns(m,layout(m),[{text:'x',marks:['color:red}evil{']}]),undefined);
  const op=pasteTextRuns(m,layout(m),runs);
  m.apply(op.edits,op.next);
  assert.ok(!m.source.includes('\\input'));
  assert.ok(m.source.includes('\\textbf{\\textbackslash'));
});

test('a multi-paragraph clipboard retains styles and blank paragraphs in one undo step',()=>{
  const m=doc('Once \\textbf{bold}.\r\n\r\n\\strut{}\r\n\r\n\\textit{Next}.\r\n\r\nEnd');
  const [a,,b,target]=m.doc.blocks;
  m.selection={anchor:b.bodyTo,head:a.bodyFrom};
  const runs=copyTextRuns(m,layout(m),'Once bold.\n\nNext.');
  assert.ok(runs);
  const saved=m.source,caretEnd=m.selection=caret(target.bodyTo);
  const op=pasteTextRuns(m,layout(m),runs,'keep');
  assert.ok(op);
  m.apply(op.edits,op.next);
  assert.equal(m.doc.blocks.length,6);
  assert.match(m.source,/EndOnce(?:\\space\{\}| )\\textbf\{bold\}\.\r\n\r\n\\strut\{\}\r\n\r\n\\textit\{Next\}\./);
  assert.equal(m.selection.head,m.source.indexOf('\r\n\\end'));
  m.history(false);
  assert.equal(m.source,saved);
  assert.deepEqual(m.selection,caretEnd);
  m.history(true);
  assert.equal(m.doc.blocks.length,6);
});

test('a hole in the printed cell map cannot become a verified rich clipboard',()=>{
  const m=doc('A\\textbf{BCD}E');
  const page=layout(m),[part]=m.doc.blocks;
  m.selection={anchor:part.bodyFrom,head:part.bodyTo};
  const cells=page.lines[0].cells.filter(c=>c.text!=='C');
  assert.equal(cells.map(c=>c.text).join(''),'ABDE');
  assert.equal(copyTextRuns(m,{lines:[{part,cells}]},'ABDE'),undefined);
});

test('mixed prose and exact inline math retain their distinct owners on local paste',()=>{
  const m=doc('A\\textbf{B}$x_1+\\frac12$\r\n\r\n$y$.');
  const [a,b]=m.doc.blocks;
  m.selection={anchor:a.bodyFrom,head:a.bodyTo};
  const runs=copyTextRuns(m,layout(m),'AB$x_1+\\frac12$');
  assert.ok(runs);
  const saved=m.source;
  m.selection=caret(b.bodyFrom);
  const op=pasteTextRuns(m,layout(m),runs,'keep');
  assert.ok(op);
  m.apply(op.edits,op.next);
  assert.equal(m.source,saved.replace('$y$', 'A\\textbf{B}\\(x_1+\\frac12\\)$y$'));
  assert.equal(m.doc.blocks[1].runs.filter(r=>r.type==='math').length,2);
  assert.equal(m.source[m.selection.head],'$');
  m.history(false);
  assert.equal(m.source,saved);
  m.history(true);
  assert.equal(m.doc.blocks[1].runs.filter(r=>r.type==='math').length,2);
});
