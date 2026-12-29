import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Manuscript,inside,fields,caret} from '../apps/web/folio/model.mjs';
import {resizeImage,split,remove,textChange,insertObject,blockStyle,tableAction,format,leaveEnvironment,navigate,cellMove} from '../apps/web/folio/operations.mjs';
import {autoList,changeLevel,listFormatEdit,listMarker} from '../apps/web/folio/lists.mjs';
import {copyCells,pasteCells} from '../apps/web/folio/table-paste.mjs';
import {scopesAt} from '../apps/web/folio/prose.mjs';
import {Compositor} from '../apps/web/folio/layout.mjs';
import {parse} from '../apps/web/folio/parse.mjs';

const R=String.raw;
const layout=m=>new Compositor({
  glyph:text=>({text,width:8,height:14,ascent:10}),pair:()=>0,
  math:()=>({width:18,height:20,ascent:14}),image:()=>.5,raw:()=>30,
}).layout(m.source,m.doc);

function select(s,reverse=false){
  const m=new Manuscript(s.replaceAll('↕',''),{xe:true});
  const anchor=s.indexOf('↕'),head=Math.max(anchor,s.lastIndexOf('↕')-1);
  assert.ok(anchor>=0);
  m.selection=reverse?{head:anchor,anchor:head}:{anchor,head};
  return m;
}
function apply(m,op){
  const {source,selection}=m;
  assert.ok(op?.edits);
  assert.ok(m.apply(op.edits,op.next));
  const updated=m.source;
  assert.deepEqual(m.doc,parse(updated,{xe:true}));
  assert.ok(m.history());
  assert.equal(m.source,source);
  assert.deepEqual(m.selection,selection);
  assert.ok(m.history(true));
  assert.equal(m.source,updated);
  assert.deepEqual(m.selection,op.next);
  return inside(m.doc,m.selection.head).part;
}
const printed=m=>fields(m.doc).map(p=>p.runs?.map(r=>r.text??r.type).join(''));
function assertWritable(m){
  const p=inside(m.doc,m.selection.head).part;
  assert.ok(scopesAt(p,m.selection.head),m.source);
}
function protect(m,fn){
  const {source,selection}=m;
  assert.equal(fn(),undefined);
  assert.equal(m.source,source);
  assert.deepEqual(m.selection,selection);
  assert.equal(m.undo.length,0);
}
const type=(m,t)=>apply(m,textChange(m,layout(m),t));

test("table actions cannot act on a cross-boundary selection",()=>{
  for(const backwards of [false,true]){
    const m=select(backwards?R`\begin{tabular}{lr}↕A&B\\C&D\end{tabular} ↕After`:
      R`Before↕ \begin{tabular}{lr}A&B\\C&↕D\end{tabular}`,backwards);
    for(const action of ['removeRow','removeColumn','row','deleteTable'])protect(m,()=>tableAction(m,action));
  }
});

test("row and column removal never erase hidden cell anchors or source comments",()=>{
  for(const tail of [R`\label{cost}`,'% retained\r\n']){
    const m=select(R`\begin{tabular}{lr}A&B\\C&↕D`+tail+R`\end{tabular}`);
    for(const action of ['removeRow','removeColumn'])protect(m,()=>tableAction(m,action));
    m.selection=caret(m.source.indexOf('A'));
    apply(m,tableAction(m,'removeColumn'));
    assert.ok(m.source.includes(tail));
  }
});

test("splitting a heading retains the trailing label on its original heading",()=>{
  const m=select(R`\section{Intro↕duction\label{intro}}`);
  apply(m,split(m));
  assert.equal(m.source,R`\section{Intro\label{intro}}`+'\n\nduction');
  assert.equal(m.selection.head,m.source.indexOf('duction'));
});

test("leaving an empty quote cannot discard hidden labels flanking its strut",()=>{
  const m=select(R`\begin{quote}\label{left}↕\strut{}\label{right}\end{quote}`);
  protect(m,()=>split(m));
});

test("paragraph style conversion does not silently drop labels outside the visible body",()=>{
  for(const s of [R`\begin{quote}\label{x}A↕B\end{quote}`,R`\section{A↕B\label{x}}`]){
    const m=select(s);
    protect(m,()=>blockStyle(m,'itemize'));
    if(s.includes('section'))protect(m,()=>blockStyle(m,'paragraph'));
  }
});

test("heading promotion demotion and level changes preserve the selected text and direction",()=>{
  for(const [s,kind] of [['A↕bc↕d','section'],[R`\section{A↕bc↕d}`,'subsection'],[R`\section{A↕bc↕d}`,'paragraph']]){
    const m=select(s,true);
    apply(m,blockStyle(m,kind));
    assert.ok(m.selection.anchor>m.selection.head);
    assert.equal(m.source.slice(m.selection.head,m.selection.anchor),'bc');
    type(m,'X');
    assert.deepEqual(printed(m),['AXd']);
  }
});

test("deleting text after a control word preserves the following visible separator",()=>{
  const m=select(R`\ldots ↕Z CD`);
  apply(m,remove(m,layout(m),false));
  assert.deepEqual(printed(m),['… CD']);
  assertWritable(m);
  type(m,'B');
  assert.deepEqual(printed(m),['…B CD']);
});

test("deleting a final word after a control delimiter leaves a writable caret",()=>{
  const m=select(R`\ldots ↕Z`);
  apply(m,remove(m,layout(m),false));
  assertWritable(m);
  type(m,'X');
  assert.deepEqual(printed(m),['…X']);
});

test("a missing interior source glyph blocks partial replacement of a selected span",()=>{
  const m=select('A↕BCD↕E'),view=layout(m);
  view.lines=[{part:view.lines[0].part,cells:view.lines[0].cells.filter(c=>c.text!=='C')}];
  protect(m,()=>textChange(m,view,'X'));
  type(m,'X');
  assert.equal(m.source,'AXE');
});

test("backspace and delete never jump past a missing neighbouring source glyph",()=>{
  for(const [s,back] of [['ABC↕D',true],['AB↕CD',false]]){
    const m=select(s),view=layout(m);
    view.lines=[{part:view.lines[0].part,cells:view.lines[0].cells.filter(c=>c.text!=='C')}];
    protect(m,()=>remove(m,view,back));
    apply(m,remove(m,layout(m),back));
    assert.equal(m.source,'ABD');
  }
});


test("indenting after a grandchild continues the direct child counter",()=>{
  const m=select(R`\begin{enumerate}\item A\begin{enumerate}\item B\begin{enumerate}\item C\end{enumerate}\end{enumerate}\item ↕D\end{enumerate}`);
  const p=apply(m,changeLevel(m,false));
  assert.equal(listMarker(p),'(b)');
  assert.equal(p.group,m.doc.blocks[0].items[1].group);
  assertWritable(m);
});

test("a plain indentation directive does not prevent merging adjacent paragraphs",()=>{
  for(const back of [true,false]){
    const m=select('\\noindent A'+(back?'':'↕')+'\r\n\r\n\\indent '+(back?'↕':'')+'B');
    apply(m,remove(m,layout(m),back));
    assert.equal(m.source,'\\noindent AB');
    type(m,'X');
    assert.equal(m.source,'\\noindent AXB');
  }
  const protectedNote=select('A\n\n\\indent% note\n ↕B');
  protect(protectedNote,()=>remove(protectedNote,layout(protectedNote),true));
});

test("a forced break in list prose stays inside the same item",()=>{
  for(const source of [R`\begin{enumerate}\item A↕B\item C\end{enumerate}`,
    R`\begin{description}\item[Term] A↕B\item[End] C\end{description}`]){
    const m=select(source);
    apply(m,split(m,true));
    assert.deepEqual(printed(m),['A\nB','C']);
    type(m,'X');
    assert.equal(m.source,source.replace('↕',R`\\X`));
  }
});

test("Enter over a cross paragraph selection stops after right hand trivia",()=>{
  for(const gap of ['  ',' % preserved\r\n  ']){
    const m=select('A↕B\r\n\r\nC↕'+gap+'D');
    apply(m,split(m));
    assertWritable(m);
    type(m,'X');
    assert.equal(m.source,'A\r\n\r\n'+gap+'XD');
  }
});

test("cross paragraph deletion keeps the caret on a surviving glyph boundary",()=>{
  for(const [s,expected] of [['↕A\n\nB↕ C','XC'],['A ↕B\n\nC↕','AX'],['A ↕B\n\nC↕ D','A XD']]){
    const m=select(s,true);
    apply(m,remove(m,layout(m),true));
    assertWritable(m);
    type(m,'X');
    assert.deepEqual(printed(m),[expected]);
  }
});

test("cross paragraph edits suppress exposed physical CJK line joins on both sides",()=>{
  for(const insert of ['','X']){
    const m=select('甲\n↕乙\n\n丙↕\n丁');
    type(m,insert);
    assert.deepEqual(printed(m),['甲'+insert+'丁']);
    assertWritable(m);
    type(m,'Y');
    assert.deepEqual(printed(m),['甲'+insert+'Y丁']);
  }
});


test("splitting at a hidden item label keeps the original numbered owner",()=>{
  const m=select(R`\begin{enumerate}\item A↕\label{original}B\end{enumerate}`);
  apply(m,split(m));
  assert.ok(m.source.includes(R`\item A\label{original}`));
  assertWritable(m);
  type(m,'X');
  assert.deepEqual(printed(m),['A','XB']);
});

test("deleting the prefix before a hidden anchor lands on the next editable run",()=>{
  const m=select(R`↕A\label{anchor}\textit{B}`);
  apply(m,remove(m,layout(m),false));
  assert.equal(m.selection.head,m.source.indexOf('\\textit'));
  type(m,'X');
  assert.equal(m.source,R`\label{anchor}X\textit{B}`);
});

test("empty list item selection follows trailing item delimiter spaces",()=>{
  for(const marker of ['','[Tag]']){
    const m=select(R`\begin{itemize}\item`+marker+' ↕A  '+R`\item B\end{itemize}`);
    apply(m,remove(m,layout(m),false));
    assertWritable(m);
    type(m,'X');
    assert.deepEqual(printed(m),['X','B']);
  }
});

test("clearing a padded grid cell returns to the native empty cell stop",()=>{
  const m=select(R`\begin{tabular}{lr} A & ↕B \\ C&D\end{tabular}`);
  const p=apply(m,remove(m,layout(m),false));
  assert.equal(m.selection.head,p.bodyFrom);
  assertWritable(m);
  type(m,'X');
  assert.deepEqual(printed(m),['A','X','C','D']);
});

test("a one cell selection cannot expand a clipboard rectangle over neighbours",()=>{
  for(const reverse of [false,true]){
    const m=select(R`\begin{tabular}{lr}↕A↕&B\end{tabular}`,reverse);
    protect(m,()=>textChange(m,layout(m),'X\tY'));
    protect(m,()=>pasteCells(m,layout(m),'X\tY',[['X','Y']]));
    type(m,'X');
    assert.deepEqual(printed(m),['X','B']);
  }
});

test("an insertion point inside the command spelling cannot authorize TSV paste",()=>{
  const m=select(R`\begin{tabular}{lr}\text↕bf{A}&B\end{tabular}`);
  protect(m,()=>textChange(m,layout(m),'X\tY'));
  m.selection=caret(m.source.indexOf('A'));
  type(m,'X\tY');
  assert.deepEqual(printed(m),['X','Y']);
});

test("a single mapped line cannot authorize a cut of an entire multiline cell",()=>{
  const m=select(R`\begin{tabular}{lr}↕A&\shortstack{\strut{}B\\\strut{}C↕}\end{tabular}`);
  const full=layout(m);
  const last=m.source.indexOf('C');
  const partial={lines:full.lines.map(l=>({part:l.part,cells:l.cells.filter(c=>c.from!==last)}))};
  assert.equal(copyCells(m,partial),undefined);
  protect(m,()=>textChange(m,partial,''));
  assert.equal(copyCells(m,full)?.text,'A\t"B\nC"');
  apply(m,textChange(m,full,''));
  assert.deepEqual(printed(m),['','']);
});


test("row removal and rule toggling cannot stack conflicting partial dividers",()=>{
  for(const rule of [R`\cline{1-2}`,R`\cmidrule(lr){1-2}`]){
    const m=select(R`\begin{tabular}{lr}A&B\\`+rule+R`↕C&D\\`+rule+R`E&F\end{tabular}`);
    protect(m,()=>tableAction(m,'removeRow'));
    protect(m,()=>tableAction(m,'hline'));
    apply(m,tableAction(m,'row'));
    assert.equal(m.doc.blocks[0].rows.length,4);
  }
});

test("removing an outer row also removes its orphaned booktabs spacer",()=>{
  for(const body of [R`↕A&B\\\addlinespace[9pt] C&D\\`,R`A&B\\\addlinespace[9pt] ↕C&D\\`]){
    const m=select(R`\begin{tabular}{lr}\toprule `+body+R`\bottomrule\end{tabular}`);
    apply(m,tableAction(m,'removeRow'));
    assert.ok(!m.source.includes('addlinespace'));
    assert.ok(m.source.includes('\\toprule')&&m.source.includes('\\bottomrule'));
    assertWritable(m);
    type(m,'X');
    assert.ok(printed(m)[0].startsWith('X'));
  }
});

test("drag resizing a rotated graphic measures the post rotation width",()=>{
  const old=R`\includegraphics[width=.4\linewidth,angle=90,clip]{fixed.pdf}`;
  const m=select('↕'+old);
  apply(m,resizeImage(m,m.doc.blocks[0],.5));
  assert.ok(m.source.includes(R`angle=90,clip,width=0.500\linewidth`));
  apply(m,resizeImage(m,m.doc.blocks[0],.6));
  assert.equal(m.source,old.replace('clip]',R`clip,width=0.600\linewidth]`));
});

test("a constrained aspect preserving graphic can grow beyond its old height cap",()=>{
  for(const key of ['height','totalheight']){
    const m=select('↕\\includegraphics['+key+'=1cm,keepaspectratio]{fixed.pdf}');
    apply(m,resizeImage(m,m.doc.blocks[0],.5));
    assert.ok(m.source.includes(R`height=!,width=0.500\linewidth`));
    apply(m,resizeImage(m,m.doc.blocks[0],.6));
    assert.equal(m.source.match(/height=!/g)?.length,1);
  }
  const free=select(R`↕\includegraphics[height=1cm,keepaspectratio=false]{fixed.pdf}`);
  apply(free,resizeImage(free,free.doc.blocks[0],.5));
  assert.ok(!free.source.includes('height=!'));
});
