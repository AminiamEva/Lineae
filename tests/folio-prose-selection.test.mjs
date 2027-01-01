import test from 'node:test';
import assert from 'node:assert/strict';
import {Manuscript,caret} from '../apps/web/folio/model.mjs';
import {format,remove,split,textChange} from '../apps/web/folio/operations.mjs';
import {addRange,replaceRanges} from '../apps/web/folio/prose-ranges.mjs';
import {Compositor} from '../apps/web/folio/layout.mjs';

function layout(m){
  return new Compositor({glyph:text=>({width:8,height:12,ascent:9,text}),pair:()=>0,
    math:()=>({width:40,height:25,ascent:18}),image:()=>.5,raw:()=>30}).layout(m.source,m.doc);
}

const file=body=>'\\documentclass{article}\r\n\\begin{document}\r\n'+body+'\r\n\\end{document}';
function all(body,reverse=false){
  const m=new Manuscript(file(body));
  const {from,to}=m.doc;
  m.selection=reverse?{anchor:to,head:from}:{anchor:from,head:to};
  return m;
}
function apply(m,op,body){
  const before=m.source,selection=m.selection;
  assert.ok(op?.edits?.length);
  assert.ok(m.apply(op.edits,op.next));
  assert.equal(m.source,file(body));
  assert.ok(m.history());
  assert.equal(m.source,before);
  assert.deepEqual(m.selection,selection);
  assert.ok(m.history(true));
  assert.equal(m.source,file(body));
  assert.deepEqual(m.selection,op.next);
}

test('Enter replaces plain Select All including outer whitespace with a single writable paragraph',()=>{
  for(const body of ['One','One\r\n\r\nTwo','甲文\\par\r\n乙文','\\textbf{One}','A\r\n\r\n\\strut{}\r\n\r\nB']){
    const m=all(body,true);
    apply(m,split(m),'\\strut{}');
    assert.deepEqual(m.selection,caret(m.source.indexOf('\\strut{}')));
    assert.equal(m.doc.blocks.length,1);
  }
});
test('Select All does not erase a hidden label, comment, environment or source command on Enter',()=>{
  for(const body of ['One% comment\nTwo','A\\label{a}B','\\centering One',
    'A\r\n\r\n\\begin{custom}B\\end{custom}','\\newcommand{\\X}{Y}One']){
    assert.equal(split(all(body)),undefined,body);
  }
});
test('Enter, input and Delete preserve the exact trivia around the selected body',()=>{
  const left='% 留下\n  ',right='\t % tail\r\n% footer';
  const body=left+'One\r\n\r\nTwo'+right;
  for(const action of [m=>split(m),m=>remove(m,layout(m),false),m=>remove(m,layout(m),true)]){
    const m=all(body,true);
    apply(m,action(m),left+'\\strut{}'+right);
    apply(m,textChange(m,layout(m),'New'),left+'New'+right);
  }
  const m=all(body);
  apply(m,textChange(m,layout(m),'A&B\n第二段'),left+'A\\&B\r\n\r\n第二段'+right);
  const n=all('A% note\n B');
  apply(n,textChange(n,layout(n),'X'),'X% note\n ');
  const p=all('\\noindent\\textbf{One}\\par');
  apply(p,textChange(p,layout(p),'X'),'\\noindent X\\par');
});
test('Select All refuses to erase hidden source in prose with or without document padding',()=>{
  for(const body of ['One\\label{a}Two','\\newcommand{\\X}{Y}\nOne','One\\input{x}Two',
    'One\n\n\\index{term}Two','One\n\n% note\n\nTwo','One\\par\n\\noindent Two']){
    const compact=new Manuscript('\\begin{document}'+body+'\\end{document}');
    compact.selection={anchor:compact.doc.from,head:compact.doc.to};
    for(const m of [all(body),compact]){
      const view=layout(m);
      assert.equal(textChange(m,view,'X'),undefined,body);
      assert.equal(remove(m,view,true),undefined,body);
    }
  }
});
test('a margin or disjoint selection cannot remove a protected inline command',()=>{
  for(const opaque of ['\\label{a}','\\input{x}','\\unknown{argument}']){
    const m=all('A'+opaque+'BC\r\n\r\nGHIJKL');
    const {bodyFrom:anchor,bodyTo:head}=m.doc.blocks[0],view=layout(m);
    m.selection={anchor,head};
    assert.equal(remove(m,view,true),undefined,opaque);
    const hi=m.source.indexOf('HI');
    m.selection=addRange(m.selection,hi+2,hi);
    assert.equal(replaceRanges(m,view,'X'),undefined,opaque);
    assert.equal(m.undo.length,0);
  }
});

test('deleting two typed words protects their shared space exactly once',()=>{
  const m=all('Start');
  const p=m.doc.blocks[0].bodyTo;
  m.selection=caret(p);
  const op=textChange(m,layout(m),' ABC DEF GHI');
  assert.ok(m.apply(op.edits,op.next));
  const a=m.source.indexOf('ABC'),d=m.source.indexOf('DEF');
  m.selection=addRange({anchor:a,head:a+3},d,d+3);
  apply(m,replaceRanges(m,layout(m),''),'Start\\space{}\\space{}\\space{}GHI');
});

test('disjoint deletions settle a surviving space using both new neighbours',()=>{
  for(const [text,i,j,expected] of [
    ['A  B C',0,2,'\\space{}B C'],
    ['甲 乙 A',2,4,'甲\\ \\ '],
    ['甲A B乙',1,3,'甲\\ 乙'],
    ['A   B',1,4,'A\\space{}\\space{}'],
    ['A  X  B',0,2,'\\space{}X\\space{}\\space{}B']
  ]){
    const m=all('Start');
    const op=textChange(m,layout(m),text);
    assert.ok(m.apply(op.edits,op.next));
    const start=m.doc.blocks[0].bodyFrom;
    const {cells}=layout(m).lines[0];
    const a=cells[i],b=cells[j];
    m.selection=addRange({anchor:b.to,head:b.from},a.from,a.to);
    apply(m,replaceRanges(m,layout(m),''),expected);
    assert.equal(layout(m).lines[0].cells.map(c=>c.text).join(''),[...text].filter((_,k)=>k!==i&&k!==j).join(''));
    assert.ok(m.selection.head>=start);
  }
});

test('a paper-wide replacement never discards commands inside list items and cells',()=>{
  for(const hidden of ['\\label{secret}','\\input{x}','\\unknown{argument}']){
    for(const body of ['\\begin{itemize}\n\\item A'+hidden+'BC\n\\end{itemize}',
      '\\begin{tabular}{c}A'+hidden+'BC\\end{tabular}']){
      const m=all(body+'\n\nGHIJKL'),view=layout(m);
      assert.equal(textChange(m,view,'Z'),undefined,body);
      assert.equal(remove(m,view,true),undefined,body);
      assert.equal(m.undo.length,0);
    }
  }
});

test('visible objects remain replaceable both alone and as part of the whole paper',()=>{
  const image='\\includegraphics[width=1cm]{plot.png}';
  const body='\\section{Title}\r\n\r\nA $x$ B \\ref{a} \\cite{b}\r\n\r\n'+image+'\r\n\r\n\\[y\\]';
  const m=all(body);
  apply(m,textChange(m,layout(m),'X'),'X');
  const n=all('% keep\r\n'+image+' % tail');
  const at=n.source.indexOf(image);
  n.selection={anchor:at,head:at+image.length};
  apply(n,textChange(n,layout(n),'X'),'% keep\r\nX % tail');
});
test('Ctrl+A then Ctrl+B toggles complete paragraphs with CRLF, empty lines and explicit breaks intact',()=>{
  for(const body of ['One','One\r\n\r\nTwo','One\\par\r\nTwo','One\r\n\r\n\\strut{}\r\n\r\nTwo']){
    const m=all(body,true);
    apply(m,format(m,'bold'),body.replace(/One|Two/g,'\\textbf{$&}'));
    assert.ok(m.selection.anchor>m.selection.head);
    apply(m,format(m,'bold'),body);
  }
});
test('multi-paragraph formatting keeps direction and partial endpoints, with one toggle for mixed weight',()=>{
  const m=all('Before One\r\n\r\nTwo after');
  const selection={anchor:m.source.indexOf('One'),head:m.source.indexOf('Two')+3};
  m.selection=selection;
  apply(m,format(m,'italic'),'Before \\textit{One}\r\n\r\n\\textit{Two} after');
  apply(m,format(m,'italic'),'Before One\r\n\r\nTwo after');
  assert.deepEqual(m.selection,selection);
  const n=all('\\textbf{One}\r\n\r\nTwo');
  apply(n,format(n,'bold'),'\\textbf{One}\r\n\r\n\\textbf{Two}');
  apply(n,format(n,'bold'),'One\r\n\r\nTwo');
});
test('crossing unsupported owners or hidden commands rejects the entire formatting gesture',()=>{
  for(const body of ['One\r\n\r\n\\begin{special}Two\\end{special}\r\n\r\nThree',
    'One\r\n\r\nA\\unknown{B}C','One\r\n\r\n\\section{Two}','One\r\n\r\n\\href{file}{link}']){
    assert.equal(format(all(body),'bold'),undefined,body);
  }
});
test('a physical CJK join stays inside one wrapper and nested formatting survives toggling',()=>{
  const body='中文\r\n文稿\r\n\r\n第二段';
  const m=all(body);
  apply(m,format(m,'bold'),'\\textbf{中文\r\n文稿}\r\n\r\n\\textbf{第二段}');
  apply(m,format(m,'bold'),body);
  const n=all('\\textbf{One \\emph{Two}}\r\n\r\nThree');
  apply(n,format(n,'bold'),'\\textbf{One \\emph{Two}}\r\n\r\n\\textbf{Three}');
  apply(n,format(n,'bold'),'One \\emph{Two}\r\n\r\nThree');
});
test('selecting an already-styled compact body removes the mark and never invokes a redefined command',()=>{
  const source='\\begin{document}\\textbf{One}\\end{document}';
  const m=new Manuscript(source);
  m.selection={anchor:m.doc.from,head:m.doc.to};
  const op=format(m,'bold');
  assert.ok(m.apply(op.edits,op.next));
  assert.equal(m.source,'\\begin{document}One\\end{document}');
  const custom=new Manuscript('\\renewcommand{\\textbf}[1]{#1#1}\n'+file('One\r\n\r\nTwo'));
  custom.selection={anchor:custom.doc.from,head:custom.doc.to};
  assert.equal(format(custom,'bold'),undefined);
});
