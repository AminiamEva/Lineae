import test from 'node:test';
import assert from 'node:assert/strict';
import {Manuscript,caret} from '../apps/web/folio/model.mjs';
import {alignParagraph,paragraphEdit} from '../apps/web/folio/paragraph-tools.mjs';
import {textChange,split} from '../apps/web/folio/operations.mjs';
import {xeRanges} from '../apps/web/folio/xe-source.mjs';

const setup=body=>new Manuscript('\\documentclass{article}\r\n\\begin{document}\r\n'+body+'\r\n\\end{document}',{xe:true});
const apply=(m,op)=>{assert.ok(op);if(op.edits)m.apply(op.edits,op.next);};
test('Spacing, shading and frames keep both paragraphs addressable across reopen and history',()=>{
  const m=setup('Alpha\r\n\r\nBeta'),before=m.source;
  m.selection={anchor:before.indexOf('Beta')+3,head:before.indexOf('Alpha')+2};
  const selection=m.selection;
  for(const [key,value] of [['lineSpacing',1.5],['paragraphSpacing',['6pt','6pt']],['paragraphShading','yellow'],['paragraphBorder']]){
    apply(m,paragraphEdit(m,key,value));
    assert.equal(m.selection.anchor,m.source.indexOf('Beta')+3);
    assert.equal(m.selection.head,m.source.indexOf('Alpha')+2);
  }
  const after=m.source;
  assert.ok(after.includes('\\usepackage{xcolor}\r\n'));
  const reopened=new Manuscript(after,{xe:true});
  assert.deepEqual(xeRanges(after,reopened.doc).map(r=>after.slice(r.start,r.end)),['Alpha','Beta']);
  for(let i=0;i<4;i++)m.history();
  assert.equal(m.source,before);
  assert.deepEqual(m.selection,selection);
  for(let i=0;i<4;i++)m.history(true);
  assert.equal(m.source,after);
});
test('A styled paragraph stays writable on both sides of Enter',()=>{
  const m=setup('Alpha');
  m.selection=caret(m.source.indexOf('Alpha')+2);
  apply(m,paragraphEdit(m,'paragraphBorder'));
  const before=m.source;
  apply(m,split(m));
  apply(m,textChange(m,null,'Z'));
  assert.deepEqual(m.doc.blocks.map(p=>m.source.slice(p.bodyFrom,p.bodyTo)),['Al','Zpha']);
  assert.ok(m.doc.blocks.every(p=>p.paragraphAttrs.border));
  m.history();m.history();
  assert.equal(m.source,before);
});
test('Layout changes only one spacing edge and clears exactly the generated wrapper',()=>{
  const m=setup('Left'),initial=m.source;
  m.selection=caret(initial.indexOf('Left'));
  apply(m,paragraphEdit(m,'spaceAfter','6pt'));
  apply(m,paragraphEdit(m,'spaceBefore','12pt'));
  assert.ok(m.source.includes('{\\vspace*{12pt}Left\\par\\vspace*{6pt}}'));
  apply(m,paragraphEdit(m,'paragraphSpacing',[null,null]));
  assert.equal(m.source,initial);
});
test('Sort keeps the spelling and direction, protects comments and objects',()=>{
  for(const mode of ['alphabet','stroke','pinyin']){
    const m=setup('Zulu\r\n\r\n\\textbf{Alpha}');
    m.selection={anchor:m.doc.blocks[1].bodyTo,head:m.doc.blocks[0].bodyFrom};
    const saved=m.source;
    apply(m,paragraphEdit(m,'sort',mode));
    assert.ok(m.source.includes('\\textbf{Alpha}\r\n\r\nZulu'));
    assert.ok(m.selection.anchor>m.selection.head);
    m.history();assert.equal(m.source,saved);
  }
  const x=setup('Zulu $x$\r\n\r\nAlpha');
  x.selection={anchor:x.doc.blocks[1].bodyTo,head:x.doc.blocks[0].bodyFrom};
  assert.equal(paragraphEdit(x,'sort','alphabet'),undefined);
});

test('Xe alignment and spacing compose in either order without dropping text, formatting or selection',()=>{
  for(const body of ['Hello','{\\centering Hello\\par}','\\begin{center}\r\nHello\r\n\\end{center}']){
    const m=setup(body),before=m.source;
    m.selection=caret(m.source.indexOf('Hello')+3);
    apply(m,paragraphEdit(m,'lineSpacing',1.5));
    assert.ok(m.source.includes('\\linespread{1.5}'));
    apply(m,alignParagraph(m,'flushright'));
    assert.ok(m.source.includes('\\linespread{1.5}'));
    assert.match(m.source,/\\raggedleft|\\begin\{flushright\}/);
    apply(m,textChange(m,null,'!'));
    assert.ok(m.source.includes('Hel!lo'));
    m.history();m.history();m.history();
    assert.equal(m.source,before);
  }
});
