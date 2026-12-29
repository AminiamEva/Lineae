import assert from 'node:assert/strict';
import {test} from 'node:test';
import {Manuscript,caret} from '../apps/web/folio/model.mjs';
import {Compositor} from '../apps/web/folio/layout.mjs';
import {remove} from '../apps/web/folio/operations.mjs';
import {proseCommandEdit,proseCommands,editReference,availableProseCommands} from '../apps/web/folio/commands.mjs';

function apply(m,name,args){
  const {source,selection}=m;
  const op=proseCommandEdit(m,name,args);
  assert.ok(op,name);
  m.apply(op.edits,op.next);
  const expected=m.source;
  assert.ok(m.history(false));
  assert.equal(m.source,source);
  assert.deepEqual(m.selection,selection);
  assert.ok(m.history(true));
  assert.equal(m.source,expected);
}
const engine=new Compositor({
  glyph:text=>({text,width:8,ascent:12,height:16}),pair:()=>0,
  math:()=>({width:30,ascent:20,height:30}),raw:()=>40,image:()=>.5,
});

test('TeX logos insert as complete selectable units, one undo step each',()=>{
  const m=new Manuscript('a b');
  m.selection=caret(1);
  for(const name of ['TeX','LaTeX']){
    apply(m,name);
    const layout=engine.layout(m.source,m.doc);
    const cell=layout.lines[0].cells.find(c=>c.text===name);
    assert.equal(m.source.slice(cell.from,cell.to),'\\'+name+'{}');
    assert.equal(cell.to,m.selection.head);
    const op=remove(m,layout,true);
    m.apply(op.edits,op.next);
    assert.equal(m.source,'a b');
    m.history(false);
    m.history(false);
  }
});

test('spacing and box commands use source lengths and do not edit a neighboring occurrence',()=>{
  const m=new Manuscript('Twin Twin!');
  m.selection={anchor:9,head:5};
  apply(m,'raisebox',{shift:'-1.75pt'});
  assert.equal(m.source,'Twin \\raisebox{-1.75pt}{Twin}!');
  assert.deepEqual(m.doc.blocks[0].runs[2].marks,['raise:-1.75pt']);
  apply(m,'makebox',{width:'3em'});
  assert.equal(m.source,'Twin \\raisebox{-1.75pt}{\\makebox[3em]{Twin}}!');
  assert.equal(m.source.slice(m.selection.head,m.selection.anchor),'Twin');
  m.selection=caret(4);
  apply(m,'quad');
  apply(m,'hspace',{length:'1.5em'});
  assert.deepEqual(m.doc.blocks[0].runs.filter(r=>r.glue).map(r=>r.glue),['1em','1.5em']);
  assert.equal(m.source,'Twin\\quad{}\\hspace{1.5em} \\raisebox{-1.75pt}{\\makebox[3em]{Twin}}!');
});

test('paragraph prefixes keep indentation, selection, CRLF and comments',()=>{
  const m=new Manuscript('One\r\n\r\n% keep\r\n\\noindent Two\r\n\r\nThree');
  m.selection={anchor:m.source.indexOf('Two'),head:m.source.length};
  apply(m,'indent');
  assert.equal(m.source,'One\r\n\r\n% keep\r\n\\indent Two\r\n\r\n\\indent Three');
  assert.ok(m.source.startsWith('Two',m.selection.anchor));
  apply(m,'vspace',{length:'6pt'});
  assert.equal(m.source,'One\r\n\r\n% keep\r\n\\vspace{6pt}\\indent Two\r\n\r\n\\vspace{6pt}\\indent Three');
  apply(m,'noindent');
  assert.ok(m.source.includes('\\vspace{6pt}\\noindent Two'));
  assert.equal(m.doc.blocks.length,3);
  assert.equal(m.doc.blocks[1].runs[0].text,'Two');
  m.selection=caret(m.source.length);
  apply(m,'newpage');
  assert.ok(m.source.endsWith('Three\r\n\r\n\\newpage\r\n\\strut{}'));
  assert.equal(m.doc.blocks.at(-1).bodyFrom,m.selection.head);
});

test('references, dimensions and literal footnote text validate their argument boundaries',()=>{
  const m=new Manuscript('\\documentclass{article}\r\n\\begin{document}\r\nA.\r\n\\end{document}');
  m.selection=caret(m.source.indexOf('A.')+1);
  for(const length of ['1pt}\\input{x}','bad','90in\\relax','1e999pt','90000cm'])
    assert.equal(proseCommandEdit(m,'hspace',{length}),undefined);
  assert.equal(proseCommandEdit(m,'ref',{key:'a}x{'}),undefined);
  apply(m,'eqref',{key:'eq:x_1'});
  apply(m,'eqref',{key:'eq:x_2'});
  apply(m,'resizebox',{width:'3em',height:'!',text:'50%'});
  apply(m,'footnote',{text:'abc&123'});
  assert.equal(m.source,'\\documentclass{article}\r\n\\usepackage{amsmath}\r\n\\usepackage{graphicx}\r\n\\begin{document}\r\n'+
    'A\\eqref{eq:x_1}\\eqref{eq:x_2}\\resizebox{3em}{!}{50\\%}\\footnote{abc\\&123}.\r\n\\end{document}');
  assert.equal(new Set(proseCommands).size,proseCommands.length);
});

test('paper edits only the selected key arguments, preserving options, comments and CRLF',()=>{
  for(const [call,keys,expected] of [
    ['\\ref*  {old}',['new'],'\\ref*  {new}'],
    ['\\citep*[see {p. 2}][p.~3] % keep\r\n {a, % note, preserved\r\n b}',['a, longer'],
      '\\citep*[see {p. 2}][p.~3] % keep\r\n {a, % note, preserved\r\n longer}'],
    ['\\parencite{A, B}',['new'],'\\parencite{new }'],
    ['\\textcite[notes]{A}',['A,B'],'\\textcite[notes]{A,B}'],
    ['\\cref{a,b}',['a, c'],'\\cref{a,c}'],
    ['\\Crefrange{a} {b}',['A','B'],'\\Crefrange{A} {B}'],
    ['\\parencites[see]{A}[ch. 3]{B}',['A','C,D'],'\\parencites[see]{A}[ch. 3]{C,D}'],
  ]){
    const source=call+' and '+call+'.',m=new Manuscript(source,{xe:true});
    const target=m.doc.blocks[0].runs.at(-2);
    assert.equal(target.type,'raw',call);
    const selection=m.selection={anchor:target.from,head:target.to};
    const op=editReference(m,target,keys);
    assert.ok(op,call);
    m.apply(op.edits,op.next);
    assert.equal(m.source,call+' and '+expected+'.');
    assert.equal(m.selection.head,m.source.length-1);
    m.history();
    assert.equal(m.source,source);assert.deepEqual(m.selection,selection);
    m.history(true);assert.equal(m.source,call+' and '+expected+'.');
  }
});
test('only static, complete references get paper controls and package commands follow the preamble',()=>{
  for(const call of ['\\ref{a}','\\cite{a}','\\cite{\\key}','\\ref{a}{b}','\\url{x}']){
    const m=new Manuscript('Before '+call+' after',{xe:true});
    const target=m.doc.blocks[0].runs.find(r=>r.type==='raw');
    assert.ok(target,call);
    m.selection={anchor:target.from,head:target.to};
    for(const key of ['','a,,b','a,','a{bad}','a }\\input{file}','a b','%x'])
      assert.equal(editReference(m,target,[key]),undefined);
    if(call!=='\\cite{a}')assert.equal(editReference(m,target,['x,y']),undefined);
    if(!['\\ref{a}','\\cite{a}'].includes(call))assert.equal(editReference(m,target,['x']),undefined);
  }
  const custom=new Manuscript('\\renewcommand{\\cite}[1]{2}\\begin{document}Text \\cite{A}.\\end{document}',{xe:true});
  const node=custom.doc.blocks[0].runs.find(r=>r.type==='raw');
  assert.ok(node);
  custom.selection={anchor:node.from,head:node.to};
  assert.equal(editReference(custom,node,['B']),undefined);
  const plain=availableProseCommands({});
  assert.ok(!plain.includes('citep')&&!plain.includes('cref'));
  const commands=availableProseCommands({loaded:new Set(['natbib','cleveref']),shadowed:new Set(['citet'])});
  assert.ok(commands.includes('citep')&&commands.includes('cref')&&!commands.includes('citet'));
});

test('bracketed prose after citations stays editable and multicite preambles survive individual edits',()=>{
  for(const [call,keys,result] of [
    ['\\citep[see][p.~3]{a,b}',['a,c'],'\\citep[see][p.~3]{a,c}'],
    ['\\ref{a}',['c'],'\\ref{c}'],
    ['\\parencites(see)(also)[page]{a}{b}',['x','y'],'\\parencites(see)(also)[page]{x}{y}'],
  ]){
    const suffix=keys.length===1?' [note].':' end.';
    const m=new Manuscript('X '+call+suffix,{xe:true});
    const node=m.doc.blocks[0].runs[2];
    assert.equal(m.source.slice(node.from,node.to),call);
    assert.equal(m.doc.blocks[0].runs.at(-1).type,'text');
    m.selection={anchor:node.from,head:node.to};
    const change=editReference(m,node,keys);
    m.apply(change.edits,change.next);
    assert.equal(m.source,'X '+result+suffix);
    m.history();assert.equal(m.source,'X '+call+suffix);
  }
});
