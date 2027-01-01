import test from 'node:test';
import assert from 'node:assert/strict';
import {Manuscript} from '../apps/web/folio/model.mjs';
import {parse,projectProfile} from '../apps/web/folio/parse.mjs';
import {paragraphEdit} from '../apps/web/folio/paragraph-edit.mjs';
import {textStyleEdit} from '../apps/web/folio/text-style-edit.mjs';
import {formatDelimiters} from '../apps/web/folio/format-painter.mjs';
import {formulaEdit} from '../apps/web/folio/math-edit.mjs';
import {insertDraft} from '../apps/web/folio/insert-dialog.mjs';

const pre='\\documentclass{article}\r\n% \\begin{document}\r\n\\iffalse\\begin{document}Dead\\end{document}\\fi\r\n';
const file=(gap,body='Hello')=>pre+'\\begin'+gap+'{document}\r\n'+body+'\r\n\\end'+gap+'{document}\r\n';
function select(source){
  const m=new Manuscript(source);
  const at=source.indexOf('Hello');
  m.selection={anchor:at+5,head:at};
  return m;
}
function apply(m,op,expected){
  const {source,selection}=m;
  assert.ok(op?.edits);
  m.apply(op.edits,op.next);
  assert.equal(m.source,expected);
  assert.deepEqual(m.doc,parse(expected));
  m.history(false);
  assert.equal(m.source,source);
  assert.deepEqual(m.selection,selection);
  m.history(true);
  assert.equal(m.source,expected);
}

for(const gap of ['', ' ', '\r\n', ' % note\r\n  ']){
  test('only the live document body receives a paragraph frame, gap '+JSON.stringify(gap),()=>{
    const s=file(gap);
    const m=select(s);
    assert.equal(m.doc.from,s.indexOf('Hello')-2);
    assert.equal(m.doc.to,s.lastIndexOf('\\end'));
    assert.deepEqual(m.doc.blocks.map(b=>b.type),['paragraph']);
    apply(m,paragraphEdit(m,'border'),file(gap,'{\\fbox{\\parbox{\\linewidth}{Hello}}}'));
    assert.equal(m.source.slice(m.selection.head,m.selection.anchor),'Hello');
  });
}

test('formatting, hyperlink and formula providers use the same opening and one history step',()=>{
  const gap=' % opening comment\r\n ';
  const s=file(gap);
  const styled=select(s),link=select(s);
  apply(styled,textStyleEdit(styled,'highlight','yellow'),
    file(gap,'{\\sethlcolor{yellow}\\hl{Hello}}').replace(pre,pre+'\\usepackage{xcolor}\r\n\\usepackage{soul}\r\n'));
  const {anchor:to,head:from}=link.selection;
  const draft=insertDraft('link',link,{lines:[{part:link.doc.blocks[0],cells:[{from,to,text:'Hello'}]}]});
  apply(link,draft.apply({url:'https://example.org',label:'Hello'}),
    file(gap,'\\href{https://example.org}{Hello}').replace(pre,pre+'\\usepackage{hyperref}\r\n'));
  const math=select(file(gap,'Hello $x$'));
  apply(math,formulaEdit(math,math.doc.blocks[0].runs.find(r=>r.type==='math'),'\\mathfrak{x}'),
    file(gap,'Hello $\\mathfrak{x}$').replace(pre,pre+'\\usepackage{amsfonts}\r\n'));
});

test('the active preamble owns chapter providers and shadowed controls after a commented opener',()=>{
  const source=file(' ').replace(pre,pre+'\\usepackage{ulem}\r\n\\renewcommand{\\textcolor}[2]{Override}\r\n');
  const m=select(source);
  assert.ok(projectProfile(source)?.loaded.has('ulem'));
  assert.equal(textStyleEdit(m,'color','red'),undefined);
  assert.equal(formatDelimiters(m,['color:red']),undefined);
});

test('chapter math inherits the active entry preamble without writing into the child or sample',()=>{
  const prefix=pre+'\\usepackage{amsfonts}\r\n';
  const main=file(' % main\r\n ', '\\input{chapter}').replace(pre,prefix);
  const inherited=projectProfile(main);
  assert.equal(inherited.preamble,prefix);
  const child=new Manuscript('Hello $x$',{inherited});
  const node=child.doc.blocks[0].runs.find(r=>r.type==='math');
  const updated=formulaEdit(child,node,'\\mathfrak{g}',false,main);
  assert.equal(updated.edits.length,1);
  assert.deepEqual(formulaEdit(child,node,'\\boxed{x}',false,main),{missing:'amsmath'});
  child.apply(updated.edits,updated.next);
  assert.equal(child.source,'Hello $\\mathfrak{g}$');
  child.history(false);
  assert.equal(child.source,'Hello $x$');
});

test('an incomplete formula cannot capture a separated document closer',()=>{
  for(const gap of [' ', '\n','% close\n ']){
    const s=file(gap,'Hello $unfinished');
    const doc=parse(s);
    assert.equal(doc.to,s.lastIndexOf('\\end'));
    assert.ok(doc.blocks.every(b=>b.to<=doc.to));
  }
});

test('an unresolved document macro protects the class prefix from wrapping, leaving other paragraphs alone',()=>{
  const source='\\documentclass{article}\n\\newcommand{\\openDoc}{\\begin{document}}\\openDoc Hello\n\nEditable\n\n\\end{document}';
  const m=select(source);
  assert.equal(paragraphEdit(m,'border'),undefined);
  m.selection={anchor:source.indexOf('Editable'),head:source.indexOf('Editable')+8};
  apply(m,paragraphEdit(m,'border'),source.replace('Editable','{\\fbox{\\parbox{\\linewidth}{Editable}}}'));
});
