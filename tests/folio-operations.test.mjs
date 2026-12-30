import test from 'node:test';
import assert from 'node:assert/strict';
import {Manuscript,caret,moveBlock} from '../apps/web/folio/model.mjs';
import {parse} from '../apps/web/folio/parse.mjs';
import {Compositor} from '../apps/web/folio/layout.mjs';
import {blockStyle,format,insertObject,remove,split,tableAction,textChange} from '../apps/web/folio/operations.mjs';

const metrics={
  glyph:text=>({width:8,height:12,ascent:9,text}),pair:()=>0,
  math:()=>({width:40,height:25,ascent:18}),image:()=>.5,raw:()=>30,
};
const layout=m=>new Compositor(metrics).layout(m.source,m.doc);
const file=body=>'\\documentclass{article}\r\n\\begin{document}\r\n'+body+'\r\n\\end{document}\r\n';
test('local input and a grouped undo preserve old frames, nested ranges and mixed endings',()=>{
  const before=file(['First','Same $x$ tail','Same $x$ tail','\\section{Test}',
    '\\begin{enumerate}\\item A\\item B\\end{enumerate}',
    '\\begin{tabular}{ll} A & B \\\\C&D\\end{tabular}',
    '\\textbf{One \\emph{two}}','\\includegraphics[width=1cm]{a.png}'].join('\r\n\n'));
  const m=new Manuscript(before),old=m.doc;
  const at=before.indexOf('tail')+2;
  m.selection=caret(at);
  for(const insert of ['文','𠮷','本']){
    m.apply([{from:m.selection.head,insert}],undefined,'type');
    assert.equal(m.doc.blocks[0],old.blocks[0]);
    assert.deepEqual(m.doc,parse(m.source));
  }
  const edited=m.source;
  assert.deepEqual(old,parse(before));
  m.history();assert.equal(m.source,before);assert.deepEqual(m.selection,caret(at));
  assert.deepEqual(m.doc,old);
  m.history(true);assert.equal(m.source,edited);assert.deepEqual(m.doc,parse(edited));
  m.apply([{from:at,insert:'\\par\r\n'}]);
  assert.deepEqual(m.doc,parse(m.source));
});
function setup(body,needle,from=0,to=from){
  const m=new Manuscript(file(body)),start=m.source.indexOf(needle,m.doc.from);
  assert.notEqual(start,-1);
  m.selection={anchor:start+from,head:start+to};
  return m;
}
function change(m,op,expected){
  const old=m.source,selection=m.selection;
  assert.ok(op,'edit must be accepted');
  assert.ok(m.apply(op.edits,op.next));
  assert.equal(m.source,file(expected));
  const next=m.selection;
  assert.ok(m.history());
  assert.equal(m.source,old);
  assert.deepEqual(m.selection,selection);
  assert.ok(m.history(true));
  assert.equal(m.source,file(expected));
  assert.deepEqual(m.selection,next);
}

test('selection uses visible leaves, preserving comments and untouched brackets',()=>{
  const m=setup('A% note\r\n  B','A%',0,'A% note\r\n  B'.length);
  change(m,textChange(m,layout(m),'X'),'X% note\r\n  ');
  const n=setup('Start \\textbf{a\\textit{b}c} end','a\\textit',0,'a\\textit{b}c'.length);
  change(n,textChange(n,layout(n),''),'Start  end');
  const k=setup('one \\textbf{two} three','one',2,'one \\textbf{tw'.length);
  change(k,textChange(k,layout(k),'?'),'on?\\textbf{o} three');
});

test('delete last marked grapheme and type again at the empty paragraph',()=>{
  const m=setup('\\textbf{\\textit{👨‍👩‍👧}}','👨‍👩‍👧','👨‍👩‍👧'.length);
  change(m,remove(m,layout(m),true),'\\strut{}');
  change(m,textChange(m,layout(m),'OK',['bold']),'\\textbf{OK}');
  assert.equal(m.source[m.selection.head],'}');
  const n=setup('Left \\textit{a} right','a}',0);
  change(n,remove(n,layout(n),false),'Left  right');
});

test('a single splice never partially edits an escape, formula, source command or table separator',()=>{
  for(const [body,needle,a,b] of [
    ['A\\%B','\\%',1,1],['A $x+y$ B','x+y',0,1],['A \\foreign{abc} B','abc',1,1],
    ['\\begin{tabular}{ll}A & B\\\\\\end{tabular}','A & B',0,5],
    ['One 😀 two','😀',1,1],['One e\u0301 two','e\u0301',1,1],
  ]){
    const m=setup(body,needle,a,b);
    assert.equal(textChange(m,layout(m),'z'),undefined,body);
  }
  const m=setup('A $x+y$ B','$x+y$',0,5);
  change(m,textChange(m,layout(m),'value'),'A value B');
});

test('a list item remains a command when empty, split inside a marked item, then merge items',()=>{
  const list=body=>'\\begin{itemize}\r\n'+body+'\r\n\\end{itemize}';
  const empty=setup(list('\\item'),'\\item',5);
  change(empty,textChange(empty,layout(empty),'First'),list('\\item First'));
  const m=setup(list('\\item \\textit{OneTwo}'),'OneTwo',3);
  change(m,split(m),list('\\item \\textit{One}\r\n\\item \\textit{Two}'));
  const n=setup(list('\\item a\r\n\\item b'),'b\r\n');
  change(n,remove(n,layout(n),true),list('\\item ab'));
  const exit=setup(list('\\item One\r\n\\item '),'\\item ',0);
  exit.selection=caret(exit.doc.blocks[0].items[1].bodyFrom);
  change(exit,split(exit),list('\\item One\r\n')+'\r\n\r\n\\strut{}');
});

test('split reopens exact nested commands and skips an unnecessary empty wrapper at a style edge',()=>{
  const m=setup('\\href{x%20y}{\\textcolor{red}{abcd}}','abcd',2);
  change(m,split(m),'\\href{x%20y}{\\textcolor{red}{ab}}\r\n\r\n\\href{x%20y}{\\textcolor{red}{cd}}');
  assert.equal(m.source.slice(m.selection.head,m.selection.head+2),'cd');
  const n=setup('A\\textbf{B}','B');
  change(n,split(n),'A\r\n\r\n\\textbf{B}');
  const whole=setup('Text','Text',0,4);
  change(whole,split(whole),'\\strut{}');
  const heading=setup('\\section*{\\textit{abc}}','abc',1);
  change(heading,split(heading),'\\section*{\\textit{a}}\r\n\r\n\\textit{bc}');
});

test('toggle styles, including a partial selection in an authored command',()=>{
  const m=setup('\\textbf{abcdef}','abcdef',2,4);
  change(m,format(m,'bold'),'\\textbf{ab}cd\\textbf{ef}');
  const n=setup('A \\emph{xy} B','xy',2,0);
  change(n,format(n,'italic'),'A xy B');
  const k=setup('A \\% and B','\\% and',0,6);
  change(k,format(k,'underline'),'A \\underline{\\% and} B');
  const unsafe=setup('A \\textbf{abc} B','A \\textbf',0,11);
  assert.equal(format(unsafe,'italic'),undefined);
});


test('initial table padding, a new column and a new row all accept typing immediately',()=>{
  const prefix='\\begin{tabular}{ll}\r\n\\hline\r\n';
  const table=prefix+' & \\\\\r\n\\hline\r\n\\end{tabular}';
  const m=setup(table,prefix,prefix.length);
  change(m,textChange(m,layout(m),'A'),table.replace(' & ','A & '));
  for(const [action,value,row,column] of [['column','B',0,1],['row','C',1,0]]){
    const change=tableAction(m,action);
    assert.ok(m.apply(change.edits,change.next));
    const type=textChange(m,layout(m),value);
    assert.ok(m.apply(type.edits,type.next));
    assert.equal(m.doc.blocks[0].rows[row][column].runs[0].text,value);
    const next=m.source;
    m.history();m.history();
    m.history(true);m.history(true);
    assert.equal(m.source,next);
  }
});

test('select-all preserves the document wrapper and authored line endings',()=>{
  const m=setup('First\r\n\r\nSecond','First');
  m.selection={anchor:m.doc.to,head:m.doc.from};
  change(m,textChange(m,layout(m),'A&B\n第二段'),'A\\&B\r\n\r\n第二段');
});

test('repeated spaces, one escaped control and an empty paragraph all delete as units',()=>{
  const m=setup('word','word',4);
  change(m,textChange(m,layout(m),'  '),'word\\space{}\\space{}');
  change(m,remove(m,layout(m),true),'word\\space{}');
  const n=setup('100\\%','\\%',2);
  change(n,remove(n,layout(n),true),'100');
  const k=setup('First\r\n\r\n\\strut{}\r\n\r\nLast','Last');
  change(k,remove(k,layout(k),true),'First\r\n\r\nLast');
});

test('underline cannot remove a hyperlink target',()=>{
  const m=setup('\\href{https://example.org}{label}','label',0,5);
  assert.equal(format(m,'underline'),undefined);
});

test('block conversions keep authored metadata and guard non-text owners',()=>{
  const m=setup('\\section[Short]{Long}','Long');
  change(m,blockStyle(m,'subsection'),'\\subsection[Short]{Long}');
  assert.equal(blockStyle(m,'paragraph'),undefined);
  const n=setup('A% keep\r\nB','A%');
  assert.equal(blockStyle(n,'section'),undefined);
  const k=setup('A\r\n\r\nB','A',0,6);
  change(k,blockStyle(k,'itemize'),'\\begin{itemize}\r\n\\item A\r\n\\item B\r\n\\end{itemize}');
  change(k,blockStyle(k,'enumerate'),'\\begin{enumerate}\r\n\\item A\r\n\\item B\r\n\\end{enumerate}');
  change(k,blockStyle(k,'paragraph'),'A\r\n\r\nB');
});

test('a literal control word cannot absorb subsequent typing or a joined paragraph',()=>{
  const m=setup('A\\space','\\space',6);
  change(m,textChange(m,layout(m),'X'),'A\\space{}X');
  assert.equal(m.doc.blocks[0].runs.map(r=>r.text).join(''),'A X');
  const n=setup('A\\ldots\r\n\r\nB','B');
  change(n,remove(n,layout(n),true),'A\\ldots{}B');
  const k=setup('A \\unknown','\\unknown',8);
  assert.equal(textChange(k,layout(k),'x'),undefined);
  const q=setup('A \\unknown B','B');
  assert.equal(remove(q,layout(q),true),undefined);
});

test('mixed ordinary and protected spaces can be inserted and deleted one by one',()=>{
  const m=setup('AB','A',1);
  for(let i=1;i<=4;i++){
    const step=textChange(m,layout(m),' ');
    assert.ok(m.apply(step.edits,step.next));
    assert.equal(m.doc.blocks[0].runs.map(r=>r.text).join(''),'A'+' '.repeat(i)+'B');
  }
  for(let i=3;i>=0;i--){
    const step=remove(m,layout(m),true);
    assert.ok(m.apply(step.edits,step.next));
    assert.equal(m.doc.blocks[0].runs.map(r=>r.text).join(''),'A'+' '.repeat(i)+'B');
  }
  assert.equal(m.source,file('AB'));
});

test('object insertion cannot split or partially consume source syntax',()=>{
  for(const [body,needle,a,b] of [
    ['A \\textbf{bold} B','textbf',2,2],['A \\textbf{bold} B','A ',1,12],
    ['A \\href{url}{label} B','url',0,3],['A \\% B','\\%',1,1],
    ['A $x+y$ B','x+y',1,1],['A \\foo{arg} B','arg',0,1],
    ['A e\u0301B','e\u0301',1,1],['😀 smile','😀',1,1],
    ['\\section{Title}','section',3,3],['A% note\r\n B','A%',0,11],
    ['\\begin{itemize}\\item A\\item B\\end{itemize}','\\item',2,2],
    ['\\begin{tabular}{ll}A & B\\\\\\end{tabular}','A & B',0,5],
    ['\\includegraphics{test.png}','test',2,2],['\\[x+1\\]','x',1,1],
  ]){
    const m=setup(body,needle,a,b),text=m.source.slice(m.selection.anchor,m.selection.head);
    assert.equal(insertObject(m,'$'+(text||' ')+'$',true),undefined,body);
    assert.equal(insertObject(m,'\\['+text+'\\]'),undefined,body);
    assert.equal(insertObject(m,'\\includegraphics{a.png}'),undefined,body);
  }
});

test('formula insertion wraps a selection exactly once and preserves adjacent math and marks',()=>{
  const inline=setup('A \\textbf{xy} B','xy',2,0);
  change(inline,insertObject(inline,'$xy$',true),'A \\textbf{$xy$} B');
  const display=setup('AxyB','xy',0,2);
  assert.equal(insertObject(display,'\\includegraphics{a.png}'),undefined);
  change(display,insertObject(display,'\\[xy\\]'),'A\r\n\r\n\\[xy\\]\r\n\r\nB');
  assert.equal(display.doc.blocks[1].from,display.selection.head);
  const marked=setup('A \\textit{xy} B','xy',1);
  change(marked,insertObject(marked,'\\[z\\]'),'A \\textit{x}\r\n\r\n\\[z\\]\r\n\r\n\\textit{y} B');
  const adjacent=setup('$x$','$x$',3);
  change(adjacent,insertObject(adjacent,'$ $',true),'$x$\\( \\)');
  assert.deepEqual(adjacent.doc.blocks[0].runs.map(r=>r.type),['math','math']);
  const opaque=setup('\\textbf{a\\unknown{arg}b}','arg}',4);
  change(opaque,insertObject(opaque,'\\[z\\]'),'\\textbf{a\\unknown{arg}}\r\n\r\n\\[z\\]\r\n\r\n\\textbf{b}');
  const between=setup('$x$ $y$','$y$');
  assert.equal(remove(between,layout(between),true),undefined);
  const blank=setup('\\strut{}','\\strut');
  change(blank,insertObject(blank,'$ $',true),'$ $');
});

test('both delete directions merge formatted paragraph and list boundaries without removing labels or comments',()=>{
  const list=x=>'\\begin{enumerate}\r\n'+x+'\r\n\\end{enumerate}';
  for(const back of [true,false]){
    const needle=back?'two':'one',pos=back?0:3;
    const m=setup('\\textit{one}\r\n\r\n\\textbf{two}',needle,pos);
    change(m,remove(m,layout(m),back),'\\textit{one}\\textbf{two}');
    const n=setup(list('\\item \\textit{one}\r\n\\item \\textbf{two}'),needle,pos);
    change(n,remove(n,layout(n),back),list('\\item \\textit{one}\\textbf{two}'));
    for(const boundary of ['% note\r\n\\item ','\r\n\\item[tag] ']){
      const k=setup(list('\\item one'+boundary+'two'),needle,pos);
      assert.equal(remove(k,layout(k),back),undefined);
    }
  }
});

test('typing stays live after deleting between spaces or splitting before whitespace',()=>{
  for(const [body,needle,after] of [['A B','A',' XB'],['A B C','B','A  XC'],['A B','B','AX ']]){
    const m=setup(body,needle,1);
    const del=remove(m,layout(m),true);
    assert.ok(m.apply(del.edits,del.next));
    change(m,textChange(m,layout(m),'X'),after);
  }
  const note='A% note\r\n B';
  for(const [needle,after] of [['A','% note\r\n XB'],['B','AX% note\r\n ']]){
    const m=setup(note,needle,1);
    const del=remove(m,layout(m),true);
    assert.ok(m.apply(del.edits,del.next));
    change(m,textChange(m,layout(m),'X'),after);
  }
  const m=setup('A B','A',1);
  change(m,split(m),'A\r\n\r\n B');
  change(m,textChange(m,layout(m),'X'),'A\r\n\r\n XB');
  const n=setup('\\begin{itemize}\\item A B\\end{itemize}','A',1);
  change(n,split(n),'\\begin{itemize}\\item A\r\n\\item  B\\end{itemize}');
  change(n,textChange(n,layout(n),'X'),'\\begin{itemize}\\item A\r\n\\item  XB\\end{itemize}');
});

test('moving a heading never fuses the paragraphs it separated',()=>{
  const original='first\\section*{Move}second';
  const m=new Manuscript(original);
  m.apply(moveBlock(original,m.doc.blocks,1,2));
  assert.deepEqual(m.doc.blocks.map(b=>m.source.slice(b.from,b.to)),['first','second','\\section*{Move}']);
  m.history();
  assert.equal(m.source,original);
});

test('Enter inside an abstract preserves one environment, CRLF and history',()=>{
  const source='\\begin{abstract}\r\n甲乙丙丁\r\n\\end{abstract}';
  const m=new Manuscript(source),pos=source.indexOf('丙');
  m.selection=caret(pos);
  const op=split(m);
  m.apply(op.edits,op.next);
  assert.equal(m.source,source.replace('乙丙','乙\r\n\r\n丙'));
  assert.equal(m.doc.blocks.length,2);
  assert.ok(m.history(false));
  assert.equal(m.source,source);
});
