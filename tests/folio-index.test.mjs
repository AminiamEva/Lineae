import test from 'node:test';
import assert from 'node:assert/strict';
import {Manuscript} from '../apps/web/folio/model.mjs';
import {projectProfile,referenceAt} from '../apps/web/folio/parse.mjs';
import {availableProseCommands,editReference,proseCommandEdit} from '../apps/web/folio/commands.mjs';
import {Compositor,hit,locate} from '../apps/web/folio/layout.mjs';
import {textChange} from '../apps/web/folio/operations.mjs';

const p='\\documentclass{article}\r\n\\usepackage{makeidx}\r\n\\makeindex';
const document=(body,preamble=p)=>preamble+'\r\n\\begin{document}\r\n'+body+'\r\n\\end{document}';
const composer=new Compositor({glyph:(text,size)=>({text,size,width:10,ascent:15,height:20}),pair:()=>0});
const atom=m=>m.doc.blocks[0].runs.find(c=>c.type==='raw');

test('inline labels keep separate editable stops at one horizontal position',()=>{
  const m=new Manuscript(document('A\\label{p}BC')),node=atom(m);
  const layout=composer.layout(m.source,m.doc);
  assert.equal(locate(layout,node.from).x,locate(layout,node.to).x);
  assert.equal(layout.objects[0].width,0);
  assert.equal(referenceAt(m.source,node).kind,'label');
  const shadow=new Manuscript(document('A\\label{p}B',p+'\n\\renewcommand{\\label}[1]{#1}'));
  assert.ok(!atom(shadow).writeMark);
});

test('A verified index marker consumes no width and leaves distinct text boundaries around it',()=>{
  for(const [before,key,after] of [['Here','A, B',' now.'],['汉字','abc@索引','后面'],['First','Alpha','']]){
    const body=before+'\\index{'+key+'}'+after;
    const m=new Manuscript(document(body)),node=atom(m);
    const ref=referenceAt(m.source,node);
    assert.equal(ref?.kind,'index');assert.equal(ref.key,key);
    assert.equal(m.source.slice(node.to,m.doc.blocks[0].bodyTo),after);
    const layout=composer.layout(m.source,m.doc);
    const left=locate(layout,node.from),right=locate(layout,node.to);
    assert.equal(left.pos,node.from);assert.equal(right.pos,node.to);assert.equal(left.x,right.x);
    assert.equal(left.line.width,10*(before+after).length);
    const mark=layout.objects.find(o=>o.atom===node);
    assert.equal(hit(layout,left.x,mark.y+1).cell?.atom,node);
    assert.equal(hit(layout,left.x,mark.y+mark.height-.5).cell?.atom,undefined);
    m.selection={anchor:node.to,head:node.to};
    const op=textChange(m,layout,'Z');
    m.apply(op.edits,op.next);
    assert.equal(m.source,document(body.slice(0,body.length-after.length)+'Z'+after));
  }
});

test('A named index term edit preserves option spelling, comments and history in the active chapter',()=>{
  const preamble=p.replace('makeidx','imakeidx')+'[name=people,title={People}]';
  const main=document('\\input{part}',preamble);
  const body='Named\\index % keep\r\n [people] {lex@原文} end.';
  const m=new Manuscript(body,{inherited:projectProfile(main)});
  const node=atom(m);
  m.selection={anchor:node.from,head:node.to};
  assert.equal(referenceAt(body,node)?.kind,'index');
  for(const key of ['', 'a!b','B\\textit{a}','a@@b','x}{y'])assert.equal(editReference(m,node,[key]),undefined);
  const edit=editReference(m,node,['lex@New term']);
  m.apply(edit.edits,edit.next);
  assert.equal(m.source,body.replace('lex@原文','lex@New term'));
  assert.equal(m.selection.head,m.source.indexOf(' end.'));
  m.history();assert.equal(m.source,body);assert.equal(m.selection.anchor,node.from);
  m.history(true);assert.equal(m.source,body.replace('lex@原文','lex@New term'));
});

test('Only a configured, unambiguous default index accepts a new static term',()=>{
  const commands=preamble=>availableProseCommands({preamble,loaded:new Set(['makeidx'])});
  assert.ok(commands(p).includes('index'));
  const m=new Manuscript(document('Here now.'));
  const at=m.source.indexOf(' now.');
  m.selection={anchor:at,head:at};
  const edit=proseCommandEdit(m,'index',{key:'Abc 1'});
  m.apply(edit.edits,edit.next);
  assert.equal(m.source,document('Here\\index{Abc 1} now.'));
  for(const header of ['',p.replace('\\makeindex',''),p.replace('\\makeindex','\\iffalse\\makeindex\\fi'),
    p+'\n\\makeindex',p+'\n\\usepackage{index}']){
    const x=new Manuscript(document('A\\index{Abc 1} B',header));
    assert.ok(!commands(header).includes('index'));
    assert.equal(proseCommandEdit(x,'index',{key:'One'}),undefined);
    assert.equal(referenceAt(x.source,atom(x)),undefined);
  }
  for(const [cmd,header] of [['\\index[unknown]{A}',p],['\\index{a!b}',p],['\\index{A}',p+'\n\\renewcommand{\\index}[1]{#1}']]){
    const x=new Manuscript(document('A'+cmd+' B',header));
    assert.equal(referenceAt(x.source,atom(x)),undefined);
  }
});
