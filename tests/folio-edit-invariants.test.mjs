import assert from 'node:assert/strict';
import test from 'node:test';
import {Manuscript,caret,inside} from '../apps/web/folio/model.mjs';
import {parse} from '../apps/web/folio/parse.mjs';
import {Compositor} from '../apps/web/folio/layout.mjs';
import {autoList,changeLevel,listFormatEdit,listMarker} from '../apps/web/folio/lists.mjs';
import {blockStyle,format,headingInput,leaveEnvironment,remove,split,textChange} from '../apps/web/folio/operations.mjs';
import {clearStyle} from '../apps/web/folio/prose.mjs';
import {proseCommandEdit} from '../apps/web/folio/commands.mjs';

const R=String.raw;
const layout=m=>new Compositor({
  glyph:text=>({text,width:8,height:14,ascent:10}),pair:()=>0,
  math:()=>({width:18,height:20,ascent:14}),image:()=>.5,raw:()=>30,
}).layout(m.source,m.doc);
const list=(body,name='itemize')=>'\\begin{'+name+'}'+body+'\\end{'+name+'}';
function setup(marked,xe=false){
  const a=marked.indexOf('|'),b=Math.max(a,marked.lastIndexOf('|')-1);
  assert.ok(a>=0);
  const m=new Manuscript(marked.replaceAll('|',''),{xe});
  m.selection={anchor:b,head:a};
  return m;
}
function edit(m,op,expected){
  const before=m.source,selection=m.selection;
  assert.ok(op?.edits?.length,'edit accepted');
  assert.ok(m.apply(op.edits,op.next));
  const after=m.source,next=m.selection;
  if(expected!=null)assert.equal(after,expected);
  assert.deepEqual(m.doc,parse(after,m),'reopening keeps the edit');
  assert.ok(m.history());
  assert.equal(m.source,before);
  assert.deepEqual(m.selection,selection);
  assert.ok(m.history(true));
  assert.equal(m.source,after);
  assert.deepEqual(m.selection,next);
}
function type(m,text,expected){
  edit(m,textChange(m,layout(m),text),expected);
}

test('automatic markers protect a bracket beyond a comment and resume at the first body glyph',()=>{
  const n=setup('2.|% note\r\n  [edit] body');
  edit(n,autoList(n));
  assert.equal(n.doc.blocks[0].items[0].label,undefined);
  assert.ok(n.source.includes('% note\r\n  \\lbrack{}edit] body'));
  type(n,'A',n.source.replace('\\lbrack','A\\lbrack'));
  const k=setup('1.|   Alpha');
  edit(k,autoList(k));
  type(k,'X',k.source.replace('Alpha','XAlpha'));
});

test('automatic numbering from two permits Tab without dropping the initial counter',()=>{
  const m=setup('2.|First');
  edit(m,autoList(m));
  m.selection=caret(m.doc.blocks[0].items[0].bodyTo);
  edit(m,split(m));
  type(m,'Second');
  edit(m,changeLevel(m,false));
  assert.deepEqual(m.doc.blocks[0].items.map(listMarker),['2.','(a)']);
  edit(m,changeLevel(m,true));
  assert.deepEqual(m.doc.blocks[0].items.map(listMarker),['2.','3.']);
});

test('lifting a middle item preserves the local label format of the remaining items',()=>{
  const label=R`\renewcommand{\labelenumi}{(\arabic{enumi})}`;
  const m=setup(list(label+R`\item One\item |Two\item Three`,'enumerate'));
  edit(m,changeLevel(m,true));
  assert.equal(m.doc.blocks[1].runs[0].text,'Two');
  assert.deepEqual(m.doc.blocks[2].items.map(listMarker),['(1)']);
  type(m,'X',m.source.replace('Two','XTwo'));
});

test('indent cannot push an existing descendant beyond the fourth list level',()=>{
  const m=setup(list(R`\item A\item |B`+list(R`\item C`+list(R`\item D`+list(R`\item E`)))));
  assert.equal(m.doc.blocks[0].items.at(-1).depth,3);
  assert.equal(changeLevel(m,false),undefined);
});

test('leaving a nested list once stops in its parent even with a following outer item',()=>{
  const m=setup(list(R`\item A`+list(R`\item B`+list(R`\item C|`))+R`\item D`));
  edit(m,leaveEnvironment(m));
  assert.equal(inside(m.doc,m.selection.head).part.depth,1);
  type(m,'Inner');
  assert.deepEqual(m.doc.blocks[0].items.map(p=>[p.depth,m.source.slice(p.bodyFrom,p.bodyTo)]),
    [[0,'A'],[1,'B'],[2,'C'],[1,'Inner'],[0,'D']]);
});

test('the Format ribbon can revise a description term without changing its content',()=>{
  const m=setup(list(R`\item[Term] |Body|\item[Next] Rest`,'description'));
  edit(m,listFormatEdit(m,'desc','New term'),m.source.replace('Term','New term'));
  assert.equal(m.source.slice(m.selection.head,m.selection.anchor),'Body');
  const guarded=setup(list(R`\item[\textbf{Term}] |Body`,'description'));
  assert.equal(listFormatEdit(guarded,'desc','Other'),undefined);
});

test('Format numbered markers accept prose beginning with a literal bracket',()=>{
  const m=setup('|[one]\r\n\r\n[two]|');
  edit(m,listFormatEdit(m,'a.'));
  assert.deepEqual(m.doc.blocks[0].items.map(listMarker),['a.','b.']);
  assert.deepEqual(m.doc.blocks[0].items.map(p=>p.runs.map(r=>r.text).join('')),['[one]','[two]']);
  assert.equal(m.selection.head,m.doc.blocks[0].items[0].bodyFrom);
  assert.equal(m.selection.anchor,m.doc.blocks[0].items[1].bodyTo);
});

test('the third enumerate level keeps its Roman marker on the fortieth item',()=>{
  const m=setup(list(R`\item A`+list(R`\item B`+list(R`\item C`.repeat(39)+R`\item |Last`,
    'enumerate'),'enumerate'),'enumerate'));
  assert.equal(listMarker(m.doc.blocks[0].items.at(-1)),'xl.');
});

test('list type changes retain the reverse selection instead of collapsing to its start',()=>{
  const m=setup(list(R`\item |First\item Last|`));
  edit(m,blockStyle(m,'enumerate'));
  assert.equal(m.source.slice(m.selection.head,m.selection.anchor),R`First\item Last`);
});

test('a trailing pasted line break leaves a writable final paragraph after redo',()=>{
  for(const input of ['End|','One\n\n|Two|','|One\n\nTwo|']){
    const m=setup(input);
    type(m,'Extra\r\n');
    const p=m.doc.blocks.at(-1);
    assert.ok(p.emptyTo);
    assert.equal(m.selection.head,p.bodyFrom);
    type(m,'Next',m.source.replace('\\strut{}','Next'));
  }
  const m=setup('A|   tail');
  type(m,'B\n');
  type(m,'X','AB\n\n   Xtail');
});

test('a multiline paste into centered prose yields two editable centered paragraphs',()=>{
  const m=setup(R`\begin{center}A|X|B\end{center}`);
  type(m,'One\nTwo');
  assert.deepEqual(m.doc.blocks.map(p=>p.wrapper),['center','center']);
  type(m,'Z',m.source.replace('TwoB','TwoZB'));
  const marked=setup(R`\begin{center}A|B\end{center}`);
  edit(marked,textChange(marked,layout(marked),'One\nTwo',['bold']));
  assert.deepEqual(marked.doc.blocks.map(p=>p.wrapper),['center','center']);
  assert.deepEqual(marked.doc.blocks.flatMap(p=>p.runs.filter(r=>r.marks.includes('bold')).map(r=>r.text)),['One','Two']);
  const insideMark=setup(R`\begin{center}|\textbf{A}|B\end{center}`);
  type(insideMark,'One\nTwo',R`\begin{center}\textbf{One\space{}Two}B\end{center}`);
});

test('Ctrl+J can type just outside an inner group when no neighboring glyph has that scope',()=>{
  const m=setup(R`\textbf{A\textit{B|}}\emph{C}`);
  m.selection=leaveEnvironment(m).next;
  type(m,'X',R`\textbf{A\textit{B}X}\emph{C}`);
  m.selection=leaveEnvironment(m).next;
  type(m,'Y',R`\textbf{A\textit{B}X}Y\emph{C}`);
});

test('clearing formatting cannot turn a leading bracket into a list label or a line height',()=>{
  for(const source of [list(R`\item \textbf{|[abc]|}`),R`A\\\textbf{|[abc]|}`,R`A\\*\textbf{|[abc]|}`]){
    for(const action of [m=>clearStyle(m),m=>format(m,'bold')]){
      const m=setup(source);
      edit(m,action(m),m.source.replace(R`\textbf{[abc]}`,R`\lbrack{}abc]`));
      assert.equal(m.source.slice(m.selection.head,m.selection.anchor),R`\lbrack{}abc]`);
    }
  }
  const n=setup(list(R`\item \textbf{| [abc]|}`));
  edit(n,clearStyle(n),list(R`\item  \lbrack{}abc]`));
});

test('a Unicode letter following an authored control word cannot extend its name',()=>{
  for(const letter of ['é','中','𠮷']){
    const m=setup(R`A\TeX|!`);
    type(m,letter,R`A\TeX{}`+letter+'!');
    const n=setup(R`A\ldots|-`+letter);
    edit(n,remove(n,layout(n),false),R`A\ldots{}`+letter);
    const u=setup(R`A\unknown|!`);
    assert.equal(textChange(u,layout(u),letter),undefined);
  }
});

test('removing the first line text still gives the retained hard break horizontal mode',()=>{
  for(const initial of [R`A|\\B`,R`\textbf{|A|}\\B`]){
    const m=setup(initial);
    edit(m,remove(m,layout(m),true),R`\strut{}\\B`);
    assert.equal(m.selection.head,0);
    type(m,'X');
    assert.equal(m.doc.blocks[0].runs.map(r=>r.text).join(''),'X\nB');
  }
  const padded=setup(R`A| \\B`);
  edit(padded,remove(padded,layout(padded),true),R` \strut{}\\B`);
  const separated=setup(R`A|\\B`);
  edit(separated,split(separated),'A\n\n'+R`\strut{}\\B`);
});

test('a leading strut belongs to the break and cannot hide its optional argument',()=>{
  type(setup(R`\strut{}\\|B`),'[2pt]',R`\strut{}\\\lbrack{}2pt]B`);
  type(setup(R`\strut{}\\*|B`),'[a]',R`\strut{}\\*\lbrack{}a]B`);
  type(setup(R`\strut{}\\[2pt]|B`),'[a]',R`\strut{}\\[2pt][a]B`);
});

test('an unbreakable line still accepts an optional skip until a length has been given',()=>{
  type(setup(R`\strut{}\\|B`),'[2pt]',R`\strut{}\\\lbrack{}2pt]B`);
  type(setup(R`\strut{}\\*|B`),'[a]',R`\strut{}\\*\lbrack{}a]B`);
  const m=setup(R`A\\*|B`);
  type(m,'[item]',R`A\\*\lbrack{}item]B`);
  const n=setup(R`A\\*|x|[a]B`);
  edit(n,remove(n,layout(n),true),R`A\\*\lbrack{}a]B`);
  type(setup(R`A\\*|B`),'*',R`A\\**B`);
  type(setup(R`A\\*[3pt]|B`),'[a]',R`A\\*[3pt][a]B`);
});

test('a literal star after a break does not become the unbreakable-line modifier',()=>{
  const expected=R`A\\[0pt]*B`;
  const m=setup(R`A|*B`);
  edit(m,split(m,true),expected);
  const n=setup(R`A\\|B`);
  type(n,'*',expected);
  const k=setup(R`A\\X|*B`);
  edit(k,remove(k,layout(k),true),expected);
});

test('leaving a single empty list or aligned paragraph does not fuse its neighbors',()=>{
  for(const content of [list(R`\item |`),R`\begin{center}|\strut{}\end{center}`]){
    const m=setup('Left'+content+'Right');
    edit(m,split(m),'Left\n\n\\strut{}\n\nRight');
    type(m,'Here','Left\n\nHere\n\nRight');
  }
});

test('Enter after a compact heading creates its own paragraph before existing prose',()=>{
  for(const start of [R`\section{Title|}`,R`\begin{quote}Note|\end{quote}`,list(R`\item A\item |`)]){
    const m=setup(start+'After');
    edit(m,split(m));
    assert.equal(m.doc.blocks.length,3);
    assert.equal(inside(m.doc,m.selection.head).part,m.doc.blocks[1]);
    type(m,'Inserted',m.source.replace('\\strut{}','Inserted'));
  }
});

test('turning a list ending in a blank item into prose keeps the insertion point writable',()=>{
  const m=setup(list(R`\item First\item |`));
  edit(m,blockStyle(m,'paragraph'),'First\n\n\\strut{}');
  type(m,'Last','First\n\nLast');
});

test('page breaks cannot be smuggled into a footnote argument at its boundary',()=>{
  for(const body of ['|Note','Note|']){
    const m=setup('A\\footnote{'+body+'} end.',true);
    assert.ok(inside(m.doc,m.selection.head).part.argument);
    assert.equal(proseCommandEdit(m,'newpage'),undefined);
  }
});

test('the newline command at paragraph start uses a valid leading break',()=>{
  const m=setup('|Alpha');
  edit(m,proseCommandEdit(m,'newline'),R`\strut{}\\Alpha`);
  type(m,'X',R`\strut{}\\XAlpha`);
});

test('deleting whole interior paragraphs retains one writable line at the cut',()=>{
  const m=setup('Before\n\n|One\n\nTwo|\n\nAfter');
  edit(m,remove(m,layout(m),false),'Before\n\n\\strut{}\n\nAfter');
  type(m,'Next','Before\n\nNext\n\nAfter');
});

test('multiline paste repeats only the paragraph frame, never the surrounding document',()=>{
  const doc=body=>'\\documentclass{article}\r\n\\begin{document}\r\n'+body+'\r\n\\end{document}';
  const frame=text=>'{\\fbox{\\parbox{\\linewidth}{'+text+'}}}';
  for(const xe of [true,false]){
    const m=setup(doc(frame('Al|pha')),xe);
    type(m,'A\nB',doc(frame('AlA')+'\r\n\r\n'+frame('Bpha')));
    assert.equal(m.selection.head,m.source.indexOf('Bpha')+1);
  }
});

for(const xe of [false,true]){
  const engine=xe?'Xe':'Lua';
  test(engine+' hashes create numbered headings only on an empty paragraph',()=>{
    for(const source of ['|','Body\r\n\r\n|\\strut{}']){
      const m=setup(source,xe),prefix=source.split('|')[0];
      let prior;
      for(const kind of ['section','subsection','subsubsection']){
        edit(m,headingInput(m,'#',prior),prefix+'\\'+kind+'{}');
        assert.equal(m.selection.head,m.source.length-1);
        prior={doc:m.doc,head:m.selection.head};
      }
      assert.equal(headingInput(m,'#',prior),undefined);
      assert.deepEqual(headingInput(m,' ',prior),{next:m.selection});
      type(m,'标题',prefix+'\\subsubsection{标题}');
      assert.equal(headingInput(m,'#',prior),undefined);
    }
    for(const source of ['B|ody','|Body','\\section{|}','\\begin{itemize}\\item |\\end{itemize}']){
      assert.equal(headingInput(setup(source,xe),'#'),undefined);
    }
    const m=setup('|',xe);
    edit(m,headingInput(m,'##'),'\\subsection{}');
    type(m,'#','\\subsection{\\#}');
  });

  test(engine+' Backspace and Delete cross both heading boundaries and continue at the join',()=>{
    for(const back of [false,true]){
      const left=setup(back?'\\section{Head}\r\n\r\n|Body':'\\section{Head|}\r\n\r\nBody',xe);
      edit(left,remove(left,layout(left),back),'\\section{HeadBody}');
      assert.equal(left.selection.head,left.source.indexOf('Body'));
      edit(left,remove(left,layout(left),back),back?'\\section{HeaBody}':'\\section{Headody}');
      const right=setup(back?'Body\r\n\r\n\\section{|Head}':'Body|\r\n\r\n\\section{Head}',xe);
      edit(right,remove(right,layout(right),back),'BodyHead');
      assert.equal(right.selection.head,4);
      edit(right,remove(right,layout(right),back),back?'BodHead':'Bodyead');
      const empty=setup(back?'\\strut{}\n\n\\section{|Head}':'|\\strut{}\n\n\\section{Head}',xe);
      edit(empty,remove(empty,layout(empty),back),'\\section{Head}');
      assert.equal(empty.selection.head,empty.source.indexOf('Head'));
    }
    for(const right of ['\\section[Short]{Title}','\\section{Title}\\label{x}','% keep\r\n\\section{Title}']){
      const m=setup('Body|\r\n\r\n'+right,xe);
      assert.equal(remove(m,layout(m),false),undefined);
    }
    const compact=setup('One|\\par\\section{Two}Three',xe);
    edit(compact,remove(compact,layout(compact),false),'OneTwo\n\nThree');
    const explicit=setup('\\section[Short]{Head}\\par\n|Body',xe);
    edit(explicit,remove(explicit,layout(explicit),true),'\\section[Short]{HeadBody}');
    for(const back of [true,false]){
      const marked=back?'\\section[Short]{\\textbf{Head}}\\label{x}\n\n|Body':
        '\\section[Short]{\\textbf{Head|}}\\label{x}\n\nBody';
      const grouped=setup(marked,xe);
      edit(grouped,remove(grouped,layout(grouped),back),'\\section[Short]{\\textbf{Head}Body}\\label{x}');
      edit(grouped,remove(grouped,layout(grouped),back),back?
        '\\section[Short]{\\textbf{Hea}Body}\\label{x}':'\\section[Short]{\\textbf{Head}ody}\\label{x}');
    }
  });
}

for(const xe of [false,true]){
  test((xe?'Xe':'Lua')+' paper writes through heading, styled and formula boundaries',()=>{
    type(setup('Pre|fix\n\n\\section{Title}\n\nBo|dy',xe),'中','Pre中dy');
    type(setup('\\section[Short]{He|ading}\\label{s}\n\nNe|xt',xe),'x','\\section[Short]{Hexxt}\\label{s}');
    type(setup('A\\textbf{ab|cd}\n\n$x^2$\n\n\\emph{12|34}Z',xe),'X','A\\textbf{abX}\\emph{34}Z');
    const m=setup('Pre|fix\r\n\r\n\\section{Ti|tle}',xe);
    edit(m,split(m,false,layout(m)),'Pre\r\n\r\ntle');
    for(const hidden of ['\\label{k}','\\input{x}','% author\n']){
      const n=setup('A|BC\n\n'+hidden+'DEF\n\nG|H',xe);
      assert.equal(textChange(n,layout(n),'X'),undefined);
    }
  });
}
