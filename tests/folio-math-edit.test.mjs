import test from 'node:test';
import assert from 'node:assert/strict';
import {formulaEdit} from '../apps/web/folio/math-edit.mjs';
import {Manuscript} from '../apps/web/folio/model.mjs';
import {projectProfile} from '../apps/web/folio/parse.mjs';

const doc=(preamble='',formula='X')=>'\\documentclass{article}\r\n'+preamble+'\\begin{document}\r\nBefore $'+formula+'$ then $X$.\r\n\\end{document}';
const first=m=>m.doc.blocks[0].runs.find(r=>r.type==='math');

test('Math ribbon commands acquire their native providers without overriding user definitions',()=>{
  const tex='\\mathfrak{g}+\\oiint x';
  const m=new Manuscript(doc());
  const change=formulaEdit(m,first(m),tex);
  m.apply(change.edits,change.next);
  assert.equal(m.source,doc('\\usepackage{amsfonts}\r\n\\usepackage{esint}\r\n',tex));
  assert.equal(formulaEdit(m,first(m),tex+'+y').edits.length,1);
  for(const preamble of ['\\usepackage{unicode-math}','\\usepackage{amssymb,esint}',
    '\\newcommand{\\mathfrak}[1]{#1}\r\n\\newcommand{\\oiint}{\\oint}']){
    const owned=new Manuscript(doc(preamble+'\r\n'));
    assert.equal(formulaEdit(owned,first(owned),tex).edits.length,1);
  }
  const commented=new Manuscript(doc());
  assert.equal(formulaEdit(commented,first(commented),'X % '+tex+'\\boxed{x}\n+y').edits.length,1);
});

test('a formula and its new dependencies are one source edit with a rebased caret',()=>{
  const original=doc(),m=new Manuscript(original),node=first(m);
  const tex=String.raw`\textcolor[HTML]{AABBCC}{\boxed{\mathbb{X}}}`;
  const change=formulaEdit(m,node,tex);
  m.apply(change.edits,change.next);
  assert.equal(m.source,doc('\\usepackage{xcolor}\r\n\\usepackage{amsfonts}\r\n\\usepackage{amsmath}\r\n',tex));
  assert.equal(m.selection.head,m.source.indexOf(' then'));
  const saved=m.source;
  assert.equal(formulaEdit(m,first(m),tex+'+y').edits.length,1);
  m.history(false);assert.equal(m.source,original);
  m.history(true);assert.equal(m.source,saved);
});

test('preserve existing font providers, parent ownership and unrelated unresolved commands',()=>{
  for(const [prefix,term] of [
    ['\\usepackage{amssymb}','\\mathbb{X}'],
    ['\\usepackage{mathtools}','\\boxed{X}'],
    ['\\newcommand{\\mathscr}[1]{\\mathcal{#1}}','\\mathscr{X}'],
  ]){
    const m=new Manuscript(doc(prefix+'\r\n'));
    assert.equal(formulaEdit(m,first(m),term).edits.length,1);
  }
  const original=doc('','\\mathscr{X}'),m=new Manuscript(original);
  assert.equal(formulaEdit(m,first(m),'\\mathscr{X}+x').edits.length,1);
  const child=new Manuscript('Before $X$.',{inherited:projectProfile(original)});
  assert.deepEqual(formulaEdit(child,first(child),'\\mathbb{X}',false,original),{missing:'amsfonts'});
  assert.equal(child.undo.length,0);
  assert.equal(child.source,'Before $X$.');
});
