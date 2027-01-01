import assert from 'node:assert/strict';
import test from 'node:test';
import {Manuscript,caret,inside} from '../apps/web/folio/model.mjs';
import {Compositor} from '../apps/web/folio/layout.mjs';
import {autoList,changeLevel,listMarker} from '../apps/web/folio/lists.mjs';
import {blockStyle,remove,split,textChange} from '../apps/web/folio/operations.mjs';
import {DEFAULT_DOCUMENT_SOURCE} from '../apps/web/src/editor/default-document.mjs';

const setup=(body='')=>new Manuscript(DEFAULT_DOCUMENT_SOURCE.replace('\\begin{document}',
  '\\begin{document}\n'+body),{xe:true});
function edit(m,change){
  const before=m.source,start=m.selection;
  assert.ok(change?.edits.length,'missing edit: '+before);
  assert.ok(m.apply(change.edits,change.next));
  const after=m.source,end=m.selection;
  assert.ok(m.history());
  assert.equal(m.source,before);
  assert.deepEqual(m.selection,start);
  assert.ok(m.history(true));
  assert.equal(m.source,after);
  assert.deepEqual(m.selection,end);
  assert.ok(inside(m.doc,m.selection.head).part,'selection detached: '+after);
}
const layout=m=>new Compositor({glyph:text=>({text,width:8,height:15,ascent:12}),pair:()=>0,
  math:()=>({width:12,height:15,ascent:12}),image:()=>1,raw:()=>30}).layout(m.source,m.doc);
const type=(m,text)=>edit(m,textChange(m,layout(m),text));
const labels=m=>m.doc.blocks[0].items.map(listMarker);

test('Xe converts the shared list input forms, materializes the typed ordinal and keeps it through Enter',()=>{
  const cases={'A.':['A.','B.'],'iii.':['iii.','iv.'],'（Ｂ）':['(B)','(C)'],'七、':['七、','八、'],
    '③':['③','④'],'甲':['甲','乙'],'3）':['3)','4)'],'aa.':['aa.','ab.'],'II.':['II.','III.'],'•':['•','•']};
  for(const [marker,expected] of Object.entries(cases)){
    const m=setup();
    type(m,marker);
    edit(m,autoList(m));
    type(m,'One');
    edit(m,split(m));
    type(m,'Two');
    assert.deepEqual(labels(m),expected);
    assert.deepEqual(labels(new Manuscript(m.source,{xe:true})),expected);
  }
  for(const marker of ['it.','00.','A','1','一','(A.','zzzzzzz.']){
    const m=setup(marker);
    m.selection=caret(m.doc.blocks[0].bodyTo);
    assert.equal(autoList(m),undefined,marker);
  }
});

test('Numbered input resumes only a consecutive list of the same style',()=>{
  for(const [next,join] of [['b.',true],['c.',false],['B.',false],['2.',false]]){
    const m=setup('a.');
    m.selection=caret(m.doc.blocks[0].bodyTo);
    edit(m,autoList(m));type(m,'One');
    edit(m,split(m));edit(m,split(m));
    type(m,next);edit(m,autoList(m));type(m,'Two');
    assert.equal(m.doc.blocks.length,join?1:2,m.source);
    if(join)assert.deepEqual(labels(m),['a.','b.']);
    assert.equal(m.source.at(m.selection.head-1),'o');
  }
});

test('An implicit blank paragraph counts as the first line, even on the first Enter',()=>{
  const m=setup();
  for(let i=2;i<=4;i++){
    edit(m,split(m));
    assert.equal(m.doc.blocks.length,i);
    assert.equal(m.selection.head,m.doc.blocks.at(-1).bodyFrom);
  }
  type(m,'Text');
  assert.equal(m.doc.blocks.filter(b=>b.emptyTo).length,3);
  assert.ok(m.source.includes('\\strut{}\n\nText'));
});

test('Heading start inserts a blank before the existing title and Backspace reverses both edges',()=>{
  const m=setup();
  edit(m,blockStyle(m,'section'));
  type(m,'Title');
  const title=m.source;
  m.selection=caret(m.source.indexOf('Title'));
  edit(m,split(m));
  assert.ok(m.source.includes('\\strut{}\n\n\\section*{Title}'));
  assert.equal(m.selection.head,m.source.indexOf('Title'));
  edit(m,remove(m,layout(m),true));assert.equal(m.source,title);
  m.selection=caret(m.doc.blocks[0].bodyTo);
  edit(m,split(m));
  edit(m,remove(m,layout(m),true));assert.equal(m.source,title);
  type(m,'!');
  assert.ok(m.source.includes('\\section*{Title!}'));
});

test('A split or join keeps the long title, short title and external label in their original roles',()=>{
  for(const at of [3,5]){
    const m=setup('\\section[Abbr]{Title} % keep\n\\label{sec:t}');
    m.selection=caret(m.source.indexOf('Title')+at);
    const source=m.source;
    edit(m,split(m));
    assert.ok(m.source.includes('} % keep\n\\label{sec:t}\n\n'));
    edit(m,remove(m,layout(m),true));
    assert.equal(m.source,source);
    m.selection=caret(m.doc.blocks[0].bodyFrom);
    assert.equal(remove(m,layout(m),true),undefined);
  }
});

test('A reverse sibling selection nests together, lifts together and exits to paragraphs',()=>{
  const m=setup('\\begin{enumerate}\n\\item One\n\\item Two\n\\item Three\n\\item Four\n\\end{enumerate}');
  m.selection={anchor:m.source.indexOf('Three')+5,head:m.source.indexOf('Two')};
  for(const [out,depths] of [[false,[0,1,1,0]],[true,[0,0,0,0]]]){
    edit(m,changeLevel(m,out));
    assert.deepEqual(m.doc.blocks[0].items.map(i=>i.depth),depths);
    assert.equal(m.selection.head,m.source.indexOf('Two'));
    assert.equal(m.selection.anchor,m.source.indexOf('Three')+5);
  }
  edit(m,changeLevel(m,true));
  assert.deepEqual(m.doc.blocks.map(p=>p.type),['list','paragraph','paragraph','list']);
  assert.equal(m.source.slice(m.selection.head,m.selection.anchor),'Two\n\nThree');
});

test('Backspace lifts automatic counters and joins nested siblings, Enter leaves one level at a time',()=>{
  const m=setup();
  type(m,'(2)');edit(m,autoList(m));edit(m,remove(m,layout(m),true));type(m,'ok');
  assert.equal(m.doc.blocks.length,1);assert.equal(m.doc.blocks[0].type,'paragraph');
  const n=setup();
  type(n,'1.');edit(n,autoList(n));type(n,'A');edit(n,split(n));edit(n,changeLevel(n,false));
  type(n,'B');edit(n,split(n));type(n,'C');
  n.selection=caret(n.source.indexOf('item C')+5);
  edit(n,remove(n,layout(n),true));assert.ok(n.source.includes('\\item BC'));
  n.selection=caret(n.doc.blocks[0].items[1].bodyTo);
  edit(n,split(n));edit(n,split(n));assert.deepEqual(labels(n),['1.','(a)','2.']);
  edit(n,split(n));assert.equal(n.doc.blocks[1].type,'paragraph');
  edit(n,remove(n,layout(n),true));assert.equal(n.doc.blocks.length,1);
  type(n,'D');assert.ok(n.source.includes('\\item BCD'));
});

test('Heading shortcut toggles only its own level; hard breaks preserve the heading',()=>{
  const m=setup('Title');
  m.selection=caret(m.source.indexOf('Title')+2);
  for(const kind of ['section','subsection','subsubsection']){
    const before=m.source;
    edit(m,blockStyle(m,kind,true));
    assert.ok(m.source.includes('\\'+kind+'*{Title}'));
    edit(m,blockStyle(m,kind,true));
    assert.equal(m.source,before);
  }
  edit(m,blockStyle(m,'section',true));
  edit(m,split(m,true));
  assert.ok(m.source.includes('\\section*{Ti\\\\tle}'));
});

test('A live interior heading label cannot be moved into prose or detached by a shortcut',()=>{
  const m=setup('\\section{Title\\label{sec:t} and more}');
  m.selection=caret(m.source.indexOf('Title')+1);
  assert.equal(split(m),undefined);
  assert.equal(blockStyle(m,'section',true),undefined);
});

test('Enter exits a newly created empty description entry without discarding a real term',()=>{
  const m=setup('\\begin{description}\\item[Name] Value\\end{description}');
  m.selection=caret(m.doc.blocks[0].items[0].bodyTo);
  edit(m,split(m));
  edit(m,split(m));
  type(m,'Next');
  assert.ok(m.source.includes('\\item[Name] Value'));
  assert.equal(m.doc.blocks[1].runs[0].text,'Next');
  const named=setup('\\begin{description}\\item[Name] \\end{description}');
  named.selection=caret(named.doc.blocks[0].items[0].bodyFrom);
  assert.equal(split(named),undefined);
});
