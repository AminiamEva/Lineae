import test from 'node:test';
import assert from 'node:assert/strict';
import {Manuscript,caret,inside} from '../apps/web/folio/model.mjs';
import {parse} from '../apps/web/folio/parse.mjs';
import {Compositor} from '../apps/web/folio/layout.mjs';
import {blockStyle,format,insertObject,leaveEnvironment,remove,resizeImage,split,tableAction,textChange} from '../apps/web/folio/operations.mjs';
import {clearStyle,paragraphStyle,withPackages} from '../apps/web/folio/prose.mjs';
import {insertDraft} from '../apps/web/folio/insert-dialog.mjs';
import {proseCommandEdit} from '../apps/web/folio/commands.mjs';
import {changeLevel,listMarker} from '../apps/web/folio/lists.mjs';
import {pageSettings} from '../apps/web/folio/settings.mjs';
import {findMatches,replaceMatches} from '../apps/web/folio/find.mjs';

const layout=m=>new Compositor({
  glyph:text=>({text,width:8,height:14,ascent:10}),pair:()=>0,
  math:()=>({width:18,height:20,ascent:14}),image:()=>.5,raw:()=>30,
}).layout(m.source,m.doc);
function manuscript(source,needle,offset=0,length=0){
  const m=new Manuscript(source);
  if(needle!=null){
    const pos=source.indexOf(needle);
    assert.notEqual(pos,-1,needle);
    m.selection={anchor:pos+offset,head:pos+offset+length};
  }
  return m;
}
function apply(m,op,expected){
  const before=m.source,selection=m.selection;
  assert.ok(op?.edits);
  assert.ok(m.apply(op.edits,op.next));
  const after=m.source,next=m.selection;
  if(expected!=null)assert.equal(after,expected);
  assert.deepEqual(m.doc,parse(after),'incremental parse matches fresh import');
  assert.ok(m.history());
  assert.equal(m.source,before);
  assert.deepEqual(m.selection,selection);
  assert.ok(m.history(true));
  assert.equal(m.source,after);
  assert.deepEqual(m.selection,next);
}
const image=options=>'\\includegraphics['+options+']{p.png}';
test('B01 image resize preserves a nested option containing a comma and width-like text',()=>{
  const alt='alt={data,width=12cm,continued}';
  const m=manuscript(image(alt));
  assert.equal(m.doc.blocks[0].width,null);
  apply(m,resizeImage(m,m.doc.blocks[0],.5),image(alt+',width=0.500\\linewidth'));
});
test('B02 resize and import agree on the effective last width assignment',()=>{
  const m=manuscript(image('width=1cm,width=3cm'));
  assert.equal(m.doc.blocks[0].width,'3cm');
  apply(m,resizeImage(m,m.doc.blocks[0],.5),image('width=1cm,width=0.500\\linewidth'));
});
test('B03 resize retains horizontal trivia, comment and CRLF after a width',()=>{
  const options='width = 2cm % keep\r\n ,angle=0';
  const m=manuscript(image(options));
  apply(m,resizeImage(m,m.doc.blocks[0],.5),image(options.replace('2cm','0.500\\linewidth')));
});
test('B04 clearing a style cannot split a protected token, surrogate or math body',()=>{
  for(const needle of ['\\%','🐈','$x$','\\unknown{a}']){
    const m=manuscript('\\textbf{A'+needle+'B}',needle,1,1);
    assert.equal(clearStyle(m),undefined,needle);
  }
});
test('B05 clearing a style preserves control-word boundaries on both sides',()=>{
  const m=manuscript('\\TeX\\textbf{abc\\ldots}xyz','abc',0,'abc\\ldots'.length);
  apply(m,clearStyle(m),'\\TeX{}abc\\ldots{}xyz');
});
test('B06 a paragraph style at a shared block boundary applies to the actual prose',()=>{
  const m=manuscript('\\section{Title}After','After');
  apply(m,paragraphStyle(m,'center'),'\\section{Title}\\begin{center}\nAfter\n\\end{center}');
});
test('B07 changing one heading to text cannot fuse adjacent prose blocks',()=>{
  const m=manuscript('Before\\section{Title}After','Title');
  apply(m,blockStyle(m,'paragraph'),'Before\n\nTitle\n\nAfter');
});
test('B08 selection-to-list conversion preserves directives hidden between paragraphs',()=>{
  const m=manuscript('first\n\n\\newpage\nsecond');
  m.selection={anchor:0,head:m.source.length};
  assert.equal(blockStyle(m,'itemize'),undefined);
});
test('B09 resizing a box adds graphicx even when the preamble only mentions it in a macro',()=>{
  const macro='\\newcommand{\\example}{\\usepackage{graphicx}}\n';
  const src='\\documentclass{article}\n'+macro+'\\begin{document}Hello\\end{document}';
  const m=manuscript(src,'Hello',0,5);
  apply(m,proseCommandEdit(m,'resizebox',{width:'3em',height:'!'}),
    src.replace('\\begin','\\usepackage{graphicx}\n\\begin').replace('Hello','\\resizebox{3em}{!}{Hello}'));
});
test('B11 converting a selection to code cannot silently discard a source comment',()=>{
  const m=manuscript('start A% preserved\r\nB end','A%',0,'A% preserved\r\nB'.length);
  const draft=insertDraft('codeBlock',m,layout(m));
  assert.equal(draft.code,'A% preserved\nB');
  apply(m,draft.apply({code:draft.code}));
  assert.ok(m.source.includes('A% preserved\r\nB'));
});
test('B12 a label-only hyperlink edit cannot drop a formatting wrapper',()=>{
  const m=manuscript('Start \\textbf{abc} end','abc',0,3);
  const link=insertDraft('link',m,layout(m));
  apply(m,link.apply({url:'address',label:'def'}),'Start \\textbf{\\href{address}{def}} end');
});
test('B13 editing inside a mixed paragraph cannot leave protected spaces as literal source text',()=>{
  const m=manuscript('AB $z$','AB',1);
  apply(m,textChange(m,layout(m),'  '),'A\\space{}\\space{}B $z$');
});
test('B14 deleting a wrapper around an entire list item cannot join letters to the item command',()=>{
  const m=manuscript('\\begin{itemize}\\item\\textbf{abc}\\end{itemize}','abc',0,3);
  apply(m,format(m,'bold'),'\\begin{itemize}\\item abc\\end{itemize}');
});
test('B15 a custom item label is not silently discarded by Enter on the final empty body',()=>{
  const m=manuscript('\\begin{itemize}\\item one\\item[custom]\\end{itemize}','[custom]',8);
  assert.equal(split(m),undefined);
});
test('B16 exiting a list cannot leave a child list without its owning item',()=>{
  const m=manuscript('\\begin{itemize}\\item one\\item \\begin{itemize}\\item nested\\end{itemize}\\end{itemize}');
  m.selection=caret(m.doc.blocks[0].items[1].bodyFrom);
  assert.equal(split(m),undefined);
});
test('B17 an authored optional list with a space before the option still owns its options',()=>{
  const m=manuscript('\\begin{itemize} [nosep]\\item One\\item Two\\end{itemize}','Two');
  assert.equal(changeLevel(m,false),undefined);
});
test('B18 custom enumerate labels do not advance the automatic number',()=>{
  const m=manuscript('\\begin{enumerate}\\item One\\item[custom]Note\\item Two\\end{enumerate}');
  assert.deepEqual(m.doc.blocks[0].items.map(listMarker),['1.','custom','2.']);
});
test('B19 switching a custom-formatted numbered list to bullets never strands a numbering declaration',()=>{
  const m=manuscript('\\begin{enumerate}\\renewcommand{\\labelenumi}{(\\arabic{enumi})}\\item One\\end{enumerate}','One');
  assert.equal(blockStyle(m,'itemize'),undefined);
});
const R=String.raw;
function documentWith(preamble){
  return manuscript('\\documentclass{article}'+preamble+'\\begin{document}Body\\end{document}','Body');
}
test('B20 page controls never edit inactive definitions or insert at a quoted document opening',()=>{
  const macro=R`\newcommand{\foo}{\usepackage[margin=21mm]{geometry}\linespread{1.2}\begin{document}}`;
  const m=documentWith(macro);
  const edits=pageSettings(m).edits({margin:30,spacing:1.5});
  apply(m,{edits,next:m.selection},documentWith(macro+'\\usepackage[margin=30mm]{geometry}\n\\linespread{1.5}\n').source);
});
test('B21 page controls see declarations after a literal percent',()=>{
  const m=documentWith(R`\newcommand{\p}{\%}\usepackage[margin=21mm]{geometry}`);
  apply(m,{edits:pageSettings(m).edits({margin:30}),next:m.selection},m.source.replace('21mm','30mm'));
});
test('B22 a repeated margin changes the effective assignment alone',()=>{
  const m=documentWith(R`\usepackage[margin=21mm,margin=23mm]{geometry}`);
  const settings=pageSettings(m);
  assert.equal(settings.spec.find(s=>s.id==='margin').value,23);
  apply(m,{edits:settings.edits({margin:30}),next:m.selection},m.source.replace('23mm','30mm'));
});
test('B23 margin units inside a comment never serve as the replacement boundary',()=>{
  const m=documentWith('\\usepackage{geometry}\\geometry{margin=21% mm keep\r\nmm}');
  apply(m,{edits:pageSettings(m).edits({margin:30}),next:m.selection},m.source.replace('21%','30%'));
});
test('B24 changing columns cannot strand cline references',()=>{
  const m=manuscript(R`\begin{tabular}{lr}A&B\\\cline{1-2}C&D\\\end{tabular}`,'D');
  for(const key of ['removeColumn','columnLeft','column'])assert.equal(tableAction(m,key),undefined);
  assert.ok(tableAction(m,'row'));
});
test('B25 literal brackets cannot become a list marker or row spacing',()=>{
  for(const source of [R`\begin{itemize}\item A\end{itemize}`,R`\begin{tabular}{lr}a&b\\A&B\end{tabular}`]){
    const m=manuscript(source,'A');
    apply(m,textChange(m,null,'[x]'),source.replace('A',R`\lbrack{}x]A`));
    const part=inside(m.doc,m.selection.head).part;
    assert.equal(part.runs.map(r=>r.text).join(''),'[x]A');
  }
});
test('B26 nested mixed lists count the depth of each marker family independently',()=>{
  const m=manuscript(R`\begin{enumerate}\item A\begin{itemize}\item B\begin{enumerate}\item C\end{enumerate}\end{itemize}\end{enumerate}`);
  assert.deepEqual(m.doc.blocks[0].items.map(listMarker),['1.','•','(a)']);
});
test('B06 indentation targets the same writable body as paragraph alignment',()=>{
  const m=manuscript(R`\section{Title}After`,'After');
  apply(m,proseCommandEdit(m,'indent'),R`\section{Title}\indent After`);
});
test('B07 removing adjacent container boundaries preserves distinct paragraphs',()=>{
  const m=manuscript(R`\begin{center}One\end{center}\begin{center}Two\end{center}`,'One');
  m.selection.head=m.source.indexOf('Two')+3;
  apply(m,paragraphStyle(m,'justify'),'One\n\nTwo');
  const n=manuscript(R`Before\begin{itemize}\item A\end{itemize}After`,'A');
  apply(n,changeLevel(n,true),'Before\n\nA\n\nAfter');
  const k=manuscript(R`\section{Title}After`,'Title',2);
  apply(k,split(k),'\\section{Ti}\n\ntle\n\nAfter');
});
import {tokenPatch} from '../apps/web/folio/math-source.mjs';
test('B31 replacing the sole argument of a braced script never duplicates the outer braces',()=>{
  for(const marker of ['^','_']){
    const source='x'+marker+'{ 2% keep\r\n } + y',initial='x'+marker+'2+y';
    for(const body of ['23','','123']){
      const current='x'+marker+'{'+body+'}+y';
      assert.equal(tokenPatch(source,initial,current),source.replace('2',body));
    }
    assert.equal(tokenPatch(initial,initial,'x'+marker+'{23}+y'),'x'+marker+'{23}+y');
  }
});

test('breaking, converting or trimming text never promotes a bracket to an item label or a row height',()=>{
  const list=R`\begin{itemize}\item A [note] text\end{itemize}`;
  const row=R`\begin{tabular}{cc}a&b\\A [note]&B\end{tabular}`;
  const hard=R`Before\\A [note]`;
  for(const source of [list,row,hard]){
    const m=manuscript(source,'A [',0,1);
    apply(m,remove(m,layout(m),false),source.replace('A [',R` \lbrack{}`));
    assert.equal(m.selection.head,m.source.indexOf('\\lbrack'));
  }
  const splitList=manuscript(list,'A [',1);
  apply(splitList,split(splitList),list.replace('A [','A\n\\item  \\lbrack{}'));
  assert.equal(splitList.selection.head,splitList.source.indexOf('\\lbrack'));
  const line=manuscript('A [note] text','A',1);
  apply(line,split(line,true),R`A\\ \lbrack{}note] text`);
  const convert=manuscript('[note] text','[');
  apply(convert,blockStyle(convert,'itemize'),R`\begin{itemize}
\item \lbrack{}note] text
\end{itemize}`);
});
