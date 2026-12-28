import test from 'node:test';
import assert from 'node:assert/strict';
import {Manuscript,caret} from '../apps/web/folio/model.mjs';
import {Compositor} from '../apps/web/folio/layout.mjs';
import {textChange,remove} from '../apps/web/folio/operations.mjs';
import {saveFiles,openFiles} from '../apps/web/folio/files.mjs';

const engine=new Compositor({
  glyph:(text,size)=>({text,size,width:8,ascent:10,height:14}),pair:()=>0,
  math:()=>({width:20,ascent:15,height:20}),image:()=>null,raw:()=>20,
});
const layout=m=>engine.layout(m.source,m.doc);
const visible=m=>layout(m).lines.flatMap(l=>l.cells).map(c=>c.text).join('');
function type(m,text,group=''){
  const op=textChange(m,layout(m),text);
  assert.ok(op,'expected text to be editable');
  assert.ok(m.apply(op.edits,op.next,group));
}
function keys(m,text,group=''){
  for(const c of text)type(m,c,group);
}
function erase(m,back=true){
  const op=remove(m,layout(m),back);
  assert.ok(op?.edits,'expected deletion to be editable');
  assert.ok(m.apply(op.edits,op.next));
}

test('ordinary word boundaries have the same source whether typed or pasted, including after export',async()=>{
  const phrase='one two three, four! 5 times.';
  const before='\\documentclass{article}\r\n\\begin{document}\r\n',after='\r\n\\end{document}\r\n';
  const m=new Manuscript(before+'\\strut{}'+after);
  keys(m,phrase,'type');
  assert.equal(m.source,before+phrase+after);
  assert.equal(visible(m),phrase);
  assert.equal(m.selection.head,before.length+phrase.length);
  const n=new Manuscript('');
  type(n,phrase);
  assert.equal(n.source,phrase);
  for(const zip of [false,true]){
    const {name,blob}=await saveFiles({path:'main.tex',name:'main.tex',assets:new Map()},m.source,zip);
    const reopened=await openFiles([new File([blob],name)]);
    assert.equal(reopened.source,m.source);
  }
  assert.ok(m.history());
  assert.equal(m.source,before+'\\strut{}'+after);
  assert.ok(m.history(true));
  assert.equal(m.source,before+phrase+after);
});

test('a typed end space is visible while pending and returns on backspace, undo and redo',()=>{
  const m=new Manuscript('one');
  m.selection=caret(3);
  type(m,' ');
  assert.equal(m.source,'one\\space{}');
  type(m,'x');
  assert.equal(m.source,'one x');
  assert.ok(m.history());assert.equal(m.source,'one\\space{}');
  assert.ok(m.history(true));assert.equal(m.source,'one x');
  erase(m);
  assert.equal(m.source,'one\\space{}');
  assert.equal(visible(m),'one ');
  type(m,'xyz');assert.equal(m.source,'one xyz');
  for(const s of ['one xy','one x','one ','one','on','o','']){
    erase(m);
    assert.equal(visible(m),s);
  }
});

test('leading, repeated and embedded spaces remain individually editable',()=>{
  for(const phrase of [' two ', 'x  y', 'x   y', ' x  y ']){
    const a=new Manuscript(''),b=new Manuscript('');
    keys(a,phrase);type(b,phrase);
    assert.equal(a.source,b.source);
    assert.equal(visible(a),phrase);
  }
  const m=new Manuscript('');
  type(m,'A B C');
  m.selection=caret(3);
  erase(m);
  assert.equal(visible(m),'A  C');
  assert.equal(m.source,'A\\space{}\\space{}C');
  erase(m);
  assert.equal(m.source,'A C');
  m.selection=caret(0);
  erase(m,false);
  assert.equal(visible(m),' C');
  assert.equal(m.source,'\\space{}C');
  type(m,'B');assert.equal(m.source,'B C');
});

test('source-authored spaces and imported escape spellings are never recanonicalized by neighboring edits',()=>{
  for(const raw of ['\\space{}','\\ ','~','\\space{}\\space{}']){
    const m=new Manuscript('one'+raw);
    m.selection=caret(m.source.length);
    type(m,'two');
    assert.equal(m.source,'one'+raw+'two');
    assert.ok(m.history());assert.equal(m.source,'one'+raw);
  }
  const m=new Manuscript('one');
  m.apply([{from:3,insert:'\\space{}'}],caret(11),'source');
  type(m,'two');assert.equal(m.source,'one\\space{}two');
  const n=new Manuscript('left\\space{} right');
  n.selection=caret(5);
  assert.equal(textChange(n,layout(n),'X'),undefined);
});

test('a generated separator is tied to its occurrence through unrelated edits and history',()=>{
  const m=new Manuscript('A\\space{}\r\n\r\nA');
  m.selection=caret(m.source.length);
  type(m,' ');
  const old=m.source;
  m.apply([{from:0,insert:'before '}],caret(0),'source');
  m.selection=caret(m.source.length);
  type(m,'B');
  assert.equal(m.source,'before A\\space{}\r\n\r\nA B');
  assert.ok(m.history()&&m.history());assert.equal(m.source,old);
  m.selection=caret(m.source.length);type(m,'C');
  assert.equal(m.source,'A\\space{}\r\n\r\nA C');
});

test('fields retain their delimiters, marks and padding while prose spaces normalize',()=>{
  for(const [prefix,suffix] of [
    ['\\section{','}'],['\\textbf{','}'],['\\begin{itemize}\\item ','\\end{itemize}'],
    ['\\begin{tabular}{ll}',' & R \\\\\\end{tabular}'],
    ['\\begin{figure}\\includegraphics{a.png}\\caption{','}\\end{figure}'],
    ['$x$',''],['one% keep\r\n  ',''],
  ]){
    const m=new Manuscript(prefix+'A'+suffix);
    m.selection=caret(prefix.length+1);
    keys(m,' B C');
    assert.equal(m.source,prefix+'A B C'+suffix);
  }
});

test('CJK joins use a TeX control space and preserve physical source lines',()=>{
  const m=new Manuscript('');
  keys(m,'甲 乙 中文 2');
  assert.equal(m.source,'甲\\ 乙\\ 中文 2');
  assert.equal(visible(m),'甲 乙 中文 2');
  const n=new Manuscript('甲\r\n  乙');
  n.selection=caret(1);
  type(n,' ');type(n,'A');
  assert.equal(visible(n),'甲 A乙');
  assert.match(n.source,/%\r\n  乙/);
});
