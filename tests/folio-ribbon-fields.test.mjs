import assert from 'node:assert/strict';
import test from 'node:test';
import {Manuscript,caret} from '../apps/web/folio/model.mjs';
import {fieldDraft} from '../apps/web/folio/ribbon-fields.mjs';
import {listFormatEdit,listMarker} from '../apps/web/folio/lists.mjs';
import {missingProjectPackage} from '../apps/web/folio/prose.mjs';
import {projectProfile} from '../apps/web/folio/parse.mjs';
import {textChange} from '../apps/web/folio/operations.mjs';

function apply(m,op){
  assert.ok(op);
  assert.ok(m.apply(op.edits,op.next));
}

test('metadata and short titles preserve heading trivia, body selection and adjacent fields',()=>{
  const source='\\documentclass{article}\r\n% \\title{Ignore}\r\n\\begin{document}\n\\section % keep\r\n[Old] {Long}\\label{a}\r\nBody\n\\end{document}';
  const m=new Manuscript(source);
  const a=source.indexOf('Long');
  m.selection={anchor:a+4,head:a};
  apply(m,fieldDraft(m,'short').apply('A&B'));
  assert.equal(m.source,source.replace('[Old]','[A\\&B]'));
  for(const [key,text] of [['title','Book'],['date','2026'],['author','A & B']])
    apply(m,fieldDraft(m,key).apply(text));
  assert.equal(m.source.slice(m.selection.head,m.selection.anchor),'Long');
  assert.equal(m.source.match(/\\maketitle/g).length,1);
  assert.equal(m.source,source.replace('[Old]','[A\\&B]').replace('\\begin{document}\n',
    '\\title{Book}\n\\date{2026}\n\\author{A \\& B}\n\\begin{document}\n\\maketitle\r\n\r\n'));
  assert.equal(fieldDraft(m,'outline').apply('0').next.head,m.source.indexOf('Long'));
  for(let i=0;i<4;i++)assert.ok(m.history());
  assert.equal(m.source,source);
  assert.equal(fieldDraft(new Manuscript(source.replace('% \\title{Ignore}','\\title{\\emph{Keep}}')),'title'),undefined);
  assert.equal(fieldDraft(new Manuscript('Body'),'title'),undefined);
});

test('an equation label stays outside subsequent MathLive body replacements and undo',()=>{
  for(const xe of [false,true])for(const body of ['x','\\label{old}x','x\\label{old}']){
    const source='Intro\r\n\\begin{equation}'+body+'\\end{equation}\r\nAfter';
    const m=new Manuscript(source,{xe});
    m.selection=caret(source.indexOf('x'));
    apply(m,fieldDraft(m,'equationLabel').apply('eq:new'));
    const node=m.doc.blocks[1];
    assert.equal(m.source.slice(node.bodyFrom,node.bodyTo),'x');
    apply(m,{edits:[{from:node.bodyFrom,to:node.bodyTo,insert:'x+1'}],next:caret(node.bodyFrom+3)});
    assert.equal(m.source,source.replace(body,body.endsWith('}')?'x+1\\label{eq:new}':'\\label{eq:new}x+1'));
    assert.ok(m.history());assert.ok(m.history());assert.equal(m.source,source);
  }
  assert.equal(fieldDraft(new Manuscript('$x$'),'equationLabel'),undefined);
});

test('list markers preserve nested inline markup, reverse selection and following prose',()=>{
  const source='One \\textbf{word}\r\n\r\nTwo $x$\r\n\r\nAfter';
  const m=new Manuscript(source);
  m.selection={anchor:source.indexOf('Two')+3,head:0};
  for(const [style,markers] of [['a.',['a.','b.']],['切换标记',['A.','B.']],['I.',['I.','II.']],['甲',['甲、','乙、']],['1.',['1.','2.']]]){
    apply(m,listFormatEdit(m,style));
    assert.deepEqual(m.doc.blocks[0].items.map(listMarker),markers);
    assert.equal(m.source.slice(m.selection.head,m.selection.anchor),'One \\textbf{word}\r\n\r\n\\item Two');
    assert.ok(m.source.endsWith('Two $x$\r\n\\end{enumerate}\r\n\r\nAfter'));
    assert.equal(m.source.match(/\\renewcommand/g).length,1);
  }
  for(let i=0;i<5;i++)assert.ok(m.history());
  assert.equal(m.source,source);
  const guarded=new Manuscript('\\begin{enumerate}[start=3]\\item Test\\end{enumerate}');
  guarded.selection=caret(guarded.source.indexOf('Test'));
  assert.equal(listFormatEdit(guarded,'a.'),undefined);
});

test('description terms and custom markers stay protected while bodies remain editable',()=>{
  for(const style of ['desc','•']){
    const m=new Manuscript('Word');
    assert.equal(listFormatEdit(m,style,'bad]'),undefined);
    apply(m,listFormatEdit(m,style,'Term'));
    const before=m.source;
    m.selection=caret(before.indexOf('Term')+1);
    assert.equal(textChange(m,null,'X'),undefined);
    m.selection=caret(before.indexOf('Word')+1);
    apply(m,textChange(m,null,'X'));
    assert.equal(m.source,before.replace('Word','WXord'));
    assert.ok(m.history());assert.ok(m.history());assert.equal(m.source,'Word');
  }
});

test('an eqref alias cannot grant an AMS environment and chapters need a link provider',()=>{
  const open=p=>new Manuscript('Body',{inherited:projectProfile(p+'\\begin{document}\\input{b}\\end{document}')});
  const m=open('\\let\\eqref\\ref');
  assert.equal(missingProjectPackage(m,['amsmath']),undefined);
  assert.equal(missingProjectPackage(m,['mathEnvironment']),'amsmath');
  assert.equal(missingProjectPackage(m,['hyperref']),'hyperref');
  assert.equal(missingProjectPackage(open('\\usepackage{mathtools,hyperref}'),['mathEnvironment','hyperref']),undefined);
});
