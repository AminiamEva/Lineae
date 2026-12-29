import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Manuscript,inside,fields,moveBlock} from '../apps/web/folio/model.mjs';
import {replaceWithBlank,split,remove,textChange,insertObject,blockStyle,tableAction,format,leaveEnvironment,navigate} from '../apps/web/folio/operations.mjs';
import {autoList,changeLevel,listFormatEdit,listMarker} from '../apps/web/folio/lists.mjs';
import {scopesAt} from '../apps/web/folio/prose.mjs';
import {Compositor} from '../apps/web/folio/layout.mjs';
import {parse} from '../apps/web/folio/parse.mjs';

const R=String.raw;
const layout=m=>new Compositor({
  glyph:text=>({text,width:8,height:14,ascent:10}),pair:()=>0,
  math:()=>({width:18,height:20,ascent:14}),image:()=>.5,raw:()=>30,
}).layout(m.source,m.doc);

function select(s){
  const m=new Manuscript(s.replaceAll('↕',''),{xe:true});
  const anchor=s.indexOf('↕');
  assert.ok(anchor>=0);
  m.selection={anchor,head:Math.max(anchor,s.lastIndexOf('↕')-1)};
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

test('clearing the last cell of a one-column table keeps the unterminated row',()=>{
  const m=select(R`\begin{tabular}{l}A\\↕B\end{tabular}`);
  apply(m,remove(m,layout(m),false));
  assert.deepEqual(printed(m),['A','']);
  assertWritable(m);
  apply(m,textChange(m,layout(m),'C'));
  assert.equal(m.source,R`\begin{tabular}{l}A\\C\end{tabular}`);
});
test('a row height protects the following literal bracket through insert and delete',()=>{
  for(const [action,body,expected] of [
    ['row',R`↕A&B\\[3pt][X]&Y`,['A','B','','','[X]','Y']],
    ['removeRow',R`A&B\\↕C&D\\[3pt][X]&Y`,['A','B','[X]','Y']],
  ]){
    const m=select(R`\begin{tabular}{lr}`+body+R`\end{tabular}`);
    apply(m,tableAction(m,action));
    assert.deepEqual(printed(m),expected);
    assertWritable(m);
  }
});
test('removing a style cannot promote text to an optional label or row height',()=>{
  for(const s of [R`\begin{itemize}\item \textbf{↕[X]↕} hi\end{itemize}`,
    R`\begin{tabular}{cc}A&B\\\textbf{↕[X]↕} hi&C\end{tabular}`,
    R`Text\\\textbf{↕[X]↕} hi`]){
    const m=select(s),before=printed(m);
    apply(m,format(m,'bold'));
    assert.deepEqual(printed(m),before);
    assertWritable(m);
  }
});
test('list conversion cannot silently discard a hidden anchor',()=>{
  const m=select(R`\begin{enumerate}\item \label{a}A↕\item B\end{enumerate}`);
  assert.equal(blockStyle(m,'paragraph'),undefined);
});
test('Enter on an empty labelled item never silently reassigns its label',()=>{
  for(const prefix of ['',R`\item A`]){
    const m=select(R`\begin{enumerate}`+prefix+R`\item ↕\label{foo}\end{enumerate}`);
    assert.equal(split(m),undefined);
  }
});
test('changing the term of an existing description keeps the body and caret',()=>{
  const m=select(R`\begin{description}\item[old] Bo↕dy\end{description}`);
  apply(m,listFormatEdit(m,'desc','Longer'));
  assert.equal(m.source,R`\begin{description}\item[Longer] Body\end{description}`);
  assert.equal(m.selection.head,m.source.indexOf('dy'));
});
test('indenting a subtree cannot strand descendants past the maximum depth',()=>{
  const m=select(R`\begin{itemize}\item A\item ↕B\begin{itemize}\item C\begin{itemize}\item D\begin{itemize}\item E\end{itemize}\end{itemize}\end{itemize}\end{itemize}`);
  assert.equal(changeLevel(m,false),undefined);
});
test('a paste starting at one cell cannot overwrite an unmapped neighbour',()=>{
  const m=select(R`\begin{tabular}{lr}↕A&B\\C&D\end{tabular}`);
  const view={lines:[{part:m.doc.blocks[0].rows[0][0]}],xe:true};
  assert.equal(textChange(m,view,'1\t2'),undefined);
});
test('Enter at a heading, wrapper or list end places a separate editable paragraph before adjacent prose',()=>{
  for(const s of [R`\section{Title↕}After`,R`\begin{quote}Body↕\end{quote}After`,
    R`\begin{itemize}\item A\item ↕\end{itemize}After`,R`\[x\]↕ After`]){
    const m=select(s);
    const blank=apply(m,split(m));
    assert.equal(blank?.emptyTo,blank?.bodyFrom+8);
    assert.equal(printed(m).at(-1),'After');
    assertWritable(m);
  }
});
test('replacing a grid or leaving the last empty wrapper cannot fuse paragraphs',()=>{
  for(const body of [R`\begin{itemize}\item ↕\end{itemize}`,R`\begin{quote}↕\strut{}\end{quote}`,
    R`\begin{tabular}{lr}↕A&B\end{tabular}`]){
    const m=select('Before'+body+'After');
    apply(m,body.includes('tabular')?tableAction(m,'deleteTable'):split(m));
    assert.deepEqual(printed(m),['Before','','After']);
    assertWritable(m);
  }
});

test('deleting a selected table preserves both neighbouring paragraphs and a writable insertion point',()=>{
  const m=select(R`Before↕\begin{tabular}{ll}A&B\end{tabular}↕After`);
  const grid=m.doc.blocks.find(b=>b.type==='table');
  apply(m,replaceWithBlank(m,grid));
  assert.deepEqual(printed(m),['Before','','After']);
  apply(m,textChange(m,layout(m),'X'));
  assert.equal(m.source,'Before\n\nX\n\nAfter');
});

test('removing either column keeps an empty survivor in the last unterminated row',()=>{
  for(const row of ['&↕D','↕C&',' & ↕D',' ↕C & ']){
    const m=select(R`\begin{tabular}{lr}A&B\\`+row+R`\end{tabular}`);
    apply(m,tableAction(m,'removeColumn'));
    assert.equal(printed(m).length,2);
    assertWritable(m);
    apply(m,textChange(m,layout(m),'X'));
    assert.equal(printed(m)[1],'X');
  }
});
test('turning a final empty item into a paragraph leaves the caret before its placeholder',()=>{
  const m=select(R`\begin{itemize}\item A\item ↕\end{itemize}`);
  apply(m,blockStyle(m,'paragraph'));
  assertWritable(m);
  apply(m,textChange(m,layout(m),'B'));
  assert.equal(m.source,'A\n\nB');
});
test('automatic list creation keeps the cursor on the first glyph beyond existing trivia',()=>{
  for(const trivia of ['  ','% note\n  ']){
    const m=select('1.↕'+trivia+'[word]');
    apply(m,autoList(m));
    assertWritable(m);
    apply(m,textChange(m,layout(m),'X'));
    assert.deepEqual(printed(m),['X[word]']);
    assert.ok(m.source.includes(trivia));
  }
});
test('third-level enumerate uses roman numbering after the 39th item',()=>{
  const m=select(R`\begin{enumerate}\item A\begin{enumerate}\item B\begin{enumerate}`+
    R`\item C`.repeat(39)+R`\item ↕D\end{enumerate}\end{enumerate}\end{enumerate}`);
  assert.equal(listMarker(inside(m.doc,m.selection.head).part),'xl.');
});
test('pasting a trailing newline leaves the new paragraph available for input',()=>{
  for(const [s,expected] of [['A↕',['AB','X']],['↕A↕',['B','X']],['A↕   C',['AB','XC']],
    ['A↕% note\n C',['AB','XC']],['↕\\strut{}',['B','X']],['↕A\n\nC↕',['B','X']]]){
    const m=select(s);
    apply(m,textChange(m,layout(m),'B\r\n'));
    assertWritable(m);
    apply(m,textChange(m,layout(m),'X'));
    assert.deepEqual(printed(m),expected);
  }
});
test('a pending text mark cannot swallow pasted paragraph boundaries',()=>{
  const m=select('A↕');
  apply(m,textChange(m,layout(m),'B\n\nC',['bold']));
  assert.equal(m.source,'A\\textbf{B}\n\n\\strut{}\n\n\\textbf{C}');
  assert.deepEqual(printed(m),['AB','','C']);
  assertWritable(m);
});
test('deleting the first line keeps the hard break legal and deleting it undoes its strut',()=>{
  for(const s of [R`↕A\\B`,R`\textbf{↕A}\\B`]){
    const m=select(s);
    apply(m,remove(m,layout(m),false));
    assert.equal(m.source,R`\strut{}\\B`);
    assertWritable(m);
    apply(m,remove(m,layout(m),false));
    assert.equal(m.source,'B');
  }
});
test('Enter before a forced line break does not start a paragraph with a bare break',()=>{
  const m=select(R`A↕\\B`);
  apply(m,split(m));
  assert.equal(m.source,'A\n\n'+R`\strut{}\\B`);
  assertWritable(m);
});
test('typing into a leading empty hard line removes the obsolete synthetic strut',()=>{
  const m=select(R`↕\strut{}\\B`);
  apply(m,textChange(m,layout(m),'A'));
  assert.equal(m.source,R`A\\B`);
  assert.deepEqual(printed(m),['A\nB']);
});
test('adding a block image after a heading or list cannot turn it into an inline image',()=>{
  for(const source of [R`\section{A↕}After`,R`\begin{itemize}\item A↕\end{itemize}After`]){
    const m=select(source);
    apply(m,insertObject(m,R`\includegraphics{a.png}`));
    assert.equal(m.doc.blocks.at(-2).type,'image');
    assert.equal(printed(m).at(-1),'After');
  }
});
test('block drag carries the exact paragraph indentation directive',()=>{
  for(const pre of ['\\noindent ','\\indent% retained\r\n ']){
    const m=select(pre+'A↕\r\n\r\nB');
    const edits=moveBlock(m.source,m.doc.blocks,0,1,m);
    apply(m,{edits,next:{anchor:m.source.length,head:m.source.length}});
    assert.equal(m.source,'B\r\n\r\n'+pre+'A');
  }
});
test('vertical arrows follow table baselines rather than neighbouring ascenders',()=>{
  const line=(base,y,x,pos)=>({base,y,stops:[{x,pos}]});
  const lines=[line(20,5,10,1),line(20,10,80,2),line(40,27,10,3),line(40,23,80,4)];
  assert.equal(navigate(null,{lines},{line:lines[0]},'ArrowDown',10),3);
  assert.equal(navigate(null,{lines},{line:lines[3]},'ArrowUp',80),2);
});

test('a user-entered star must never silently become the starred form of a line break',()=>{
  for(const s of [R`A\\↕Word`,'A\\\\% note\n  ↕Word',R`A\\ ↕Word`]){
    const m=select(s);
    apply(m,textChange(m,layout(m),'*'));
    assert.doesNotMatch(m.source,/\\\\\*/);
    assert.equal(printed(m)[0].replaceAll(' ',''),'A\n*Word');
    assertWritable(m);
    apply(m,remove(m,layout(m),true));
    assert.equal(m.source,s.replace('↕',''));
  }
  for(const s of [R`A↕*Word`,R`A\\↕X*Word`]){
    const m=select(s);
    apply(m,s.includes('X')?remove(m,layout(m),false):split(m,true));
    assert.equal(printed(m)[0],'A\n*Word');
    assertWritable(m);
  }
});
test('TSV, row insertion and column removal preserve a visible star at a new row start',()=>{
  for(const [body,action] of [[R`↕A&B\\[3pt]*X&Y`,'row'],[R`A&B\\↕C&*X`,'removeColumn'],[R`A&B\\↕C&D`,'paste']]){
    const m=select(R`\begin{tabular}{lr}`+body+R`\end{tabular}`);
    apply(m,action==='paste'?textChange(m,layout(m),'*X\tY'):tableAction(m,action));
    assert.doesNotMatch(m.source,/\\\\\*X/);
    assert.ok(printed(m).includes('*X'),m.source);
    assertWritable(m);
  }
});
test('bracket lookahead crosses comments and the star form of a hard break',()=>{
  for(const s of [R`A\\*↕Word`,'A\\\\% note\r\n  ↕Word']){
    const m=select(s);
    apply(m,textChange(m,layout(m),'[3pt]'));
    assert.deepEqual(printed(m),['A\n[3pt]Word']);
    assertWritable(m);
  }
});
test('changing a list level cannot move a reference target past its own item',()=>{
  const m=select(R`\begin{enumerate}\item A\item ↕B\label{b}\item C\end{enumerate}`);
  for(const out of [false,true])assert.equal(changeLevel(m,out),undefined);
  assert.equal(remove(m,layout(m),true),undefined);
});
test('a spaced or commented item option remains editable in place',()=>{
  for(const trivia of ['  ','% comment\r\n ']){
    const m=select(R`\begin{description}\item`+trivia+R`[old] Bo↕dy\end{description}`);
    apply(m,listFormatEdit(m,'desc','New'));
    assert.equal(m.source,R`\begin{description}\item`+trivia+R`[New] Body\end{description}`);
    assert.equal(m.selection.head,m.source.indexOf('dy'));
  }
});
test('pasting at a display edge preserves clipboard paragraphs and neighbouring prose',()=>{
  for(const s of [R`↕\[x\] B`,R`A \[x\]↕ B`]){
    const m=select(s);
    apply(m,textChange(m,layout(m),'X\nY'));
    assert.deepEqual(printed(m),s.startsWith('↕')?['X','Y',undefined,'B']:['A',undefined,'X','Y','B']);
    assertWritable(m);
  }
});
test('a selected display is replaced exactly even against the previous paragraph boundary',()=>{
  for(const spaces of ['',' ']){
    const m=select('A'+spaces+R`↕\[x\]↕`+spaces+'B');
    apply(m,textChange(m,layout(m),'X'));
    assert.deepEqual(printed(m),['A','X','B']);
    assertWritable(m);
  }
});
test('consecutive hard breaks at the start share their single horizontal-mode strut',()=>{
  const m=select(R`↕\strut{}\\B`);
  apply(m,split(m,true));
  assert.equal(m.source,R`\strut{}\\\\B`);
  assert.deepEqual(printed(m),['\n\nB']);
  assertWritable(m);
});


test('Enter over a visible span cannot erase an invisible label',()=>{
  const m=select(R`↕A \label{ref} B↕`);
  assert.equal(split(m),undefined);
  assert.equal(m.source,R`A \label{ref} B`);
});
test('dragging a heading cannot silently give its label to a different heading',()=>{
  for(const s of ['\\section{A}\\label{a}\n\n\\section{B}↕\\label{b}','A\n\nB↕\\label{b}','A\n\n\\label{b}B↕']){
    const m=select(s);
    assert.equal(moveBlock(m.source,m.doc.blocks,0,1,m),undefined);
  }
});
test('intervening whitespace and comments do not hide a newly exposed leading break',()=>{
  for(const gap of ['', '  ', '% note\r\n ']){
    for(const action of ['delete','split','paste']){
      const m=select((action==='delete'?'↕A':'A↕')+gap+R`\\B`);
      const change=action==='delete'?remove(m,layout(m),false):action==='split'?split(m):textChange(m,layout(m),'\n');
      apply(m,change);
      assert.ok(m.source.endsWith(gap+R`\strut{}\\B`),m.source);
      assertWritable(m);
    }
  }
});
