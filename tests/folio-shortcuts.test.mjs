import assert from 'node:assert/strict';
import test from 'node:test';
import {Manuscript,bounds,caret} from '../apps/web/folio/model.mjs';
import {toggleIndent,toggleMarker} from '../apps/web/folio/shortcuts.mjs';

function manuscript(body,preamble=''){
  return new Manuscript('\\documentclass{article}\n'+preamble+'\\begin{document}\n'+body+'\n\\end{document}',{xe:true});
}
function commit(m,op){
  const before=m.source,selection=m.selection;
  assert.ok(op?.edits);
  assert.ok(m.apply(op.edits,op.next));
  const after=m.source;
  assert.ok(m.history());
  assert.equal(m.source,before);
  assert.deepEqual(m.selection,selection);
  assert.ok(m.history(true));
  assert.equal(m.source,after);
  assert.deepEqual(m.selection,op.next);
}
test('toggleIndent updates whole paragraphs in a single reversed selection without losing comments or braces',()=>{
  const m=manuscript('One\r\n\r\n% Keep\r\n\\indent{}Two\r\n\r\nThird');
  m.selection={anchor:m.source.indexOf('Two')+2,head:m.source.indexOf('One')+1};
  commit(m,toggleIndent(m));
  assert.ok(m.source.includes('\\noindent One\r\n\r\n% Keep\r\n\\noindent{}Two\r\n\r\nThird'));
  assert.ok(m.selection.anchor>m.selection.head);
  assert.equal(m.source.slice(...bounds(m.selection)),'ne\r\n\r\n% Keep\r\n\\noindent{}Tw');
  commit(m,toggleIndent(m));
  assert.ok(m.source.includes('\\indent One\r\n\r\n% Keep\r\n\\indent{}Two'));
});
test('first paragraph after a section uses the same default and indentfirst as the Home ribbon',()=>{
  for(const preamble of ['','\\usepackage{indentfirst}\n']){
    const m=manuscript('\\section{A}\nBody',preamble);
    m.selection=caret(m.source.indexOf('Body')+2);
    commit(m,toggleIndent(m));
    assert.ok(m.source.includes((preamble?'\\noindent':'\\indent')+' Body'));
    assert.equal(m.source[m.selection.head],'d');
  }
});
test('heading numbering is reversible, preserving trivia and protecting short titles and labels',()=>{
  const m=manuscript('\\section % keep\n{Title}');
  const before=m.source;
  m.selection=caret(m.source.indexOf('Title')+1);
  commit(m,toggleMarker(m));
  assert.ok(m.source.includes('\\section* % keep\n{Title}'));
  commit(m,toggleMarker(m));
  assert.equal(m.source,before);
  for(const heading of ['\\section[Short]{Title}','\\section{Title}\\label{sec:1}']){
    const protectedHeading=manuscript(heading);
    protectedHeading.selection=caret(protectedHeading.source.indexOf('Title'));
    assert.equal(toggleMarker(protectedHeading),undefined);
    assert.equal(toggleIndent(protectedHeading),undefined);
  }
});
test('context marker cycles number and bullet shapes without changing list type',()=>{
  for(const [env,mark] of [['enumerate','(\\arabic{enumi})'],['itemize','\\ensuremath{\\circ}']]){
    const m=manuscript('\\begin{'+env+'}\n\\item First\n\\item Second\n\\end{'+env+'}');
    m.selection=caret(m.source.indexOf('Second'));
    commit(m,toggleMarker(m));
    assert.ok(m.source.includes(mark),m.source);
    assert.ok(m.source.includes('\\begin{'+env+'}'));
    assert.ok(m.source.startsWith('Second',m.selection.head));
  }
});
