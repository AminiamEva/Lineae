import {Compositor} from '../apps/web/folio/layout.mjs';
import {selectionStyle} from '../apps/web/folio/controls.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {Manuscript,caret} from '../apps/web/folio/model.mjs';
import {textChange,split,remove} from '../apps/web/folio/operations.mjs';
import {listFormatEdit,listMarker} from '../apps/web/folio/lists.mjs';
import {paragraphEdit,toggleFirstIndent,toggleHeadingNumber} from '../apps/web/folio/paragraph-edit.mjs';
import {unwrapParagraphWrappers} from '../apps/web/latex/blocks.mjs';

const apply=(m,op)=>{assert.ok(op?.edits?.length,m.source);m.apply(op.edits,op.next);};
const manuscript=body=>new Manuscript(['\\documentclass{article}','\\begin{document}',body,'\\end{document}'].join('\r\n'));
const text=b=>b.runs.map(r=>r.text).join('');
test('paragraph controls update exact source ranges and preserve backwards selections and wrappers',()=>{
  const m=manuscript('Beta \\textbf{Two}\r\n\r\nAlpha $x$ line\r\n\r\nLast');
  const old=m.source;
  const sel=m.selection={anchor:old.indexOf(' line'),head:old.indexOf('Beta')};
  for(const [name,value] of [['lineSpacing',1.5],['paragraphSpacing',['6pt','12pt']],['border',true],['shading','green']]){
    apply(m,paragraphEdit(m,name,value));
    assert.equal(m.source.slice(m.selection.head,m.selection.head+4),'Beta');
    assert.equal(m.source.slice(m.selection.anchor,m.selection.anchor+5),' line');
    assert.equal(m.doc.blocks.length,3);
    assert.equal(text(m.doc.blocks[0]),'Beta Two');
    assert.ok(m.source.endsWith('Last\r\n\\end{document}'));
  }
  for(const b of m.doc.blocks.slice(0,2)){
    assert.deepEqual(unwrapParagraphWrappers(m.source.slice(b.from,b.to)).attrs,
      {lineSpacing:1.5,spaceBefore:'6pt',spaceAfter:'12pt',border:true,shading:'green'});
  }
  assert.equal(m.source.match(/\\usepackage\{xcolor\}/g).length,1);
  const after=m.source;
  for(let i=0;i<4;i++)m.history(false);
  assert.equal(m.source,old);assert.deepEqual(m.selection,sel);
  for(let i=0;i<4;i++)m.history(true);
  assert.equal(m.source,after);
  apply(m,paragraphEdit(m,'spaceAfter','0pt'));
  apply(m,paragraphEdit(m,'lineSpacing',2));
  assert.equal(m.source.match(/\\linespread\{2\}/g).length,2);
  assert.ok(!m.source.includes('12pt'));
  assert.equal(text(new Manuscript(m.source).doc.blocks[0]),'Beta Two');
});

test('spacing preserves input, Enter, hard breaks and multiple pasted lines',()=>{
  for(const command of ['enter','paste','hard']){
    const m=manuscript('prefixend');
    m.selection=caret(m.source.indexOf('end'));
    apply(m,paragraphEdit(m,'lineSpacing',1.5));
    apply(m,command==='paste'?textChange(m,null,'one\ntwo'):split(m,command==='hard'));
    assert.deepEqual(m.doc.blocks.map(text),command==='hard'?['prefix\nend']:command==='enter'?['prefix','end']:['prefixone','twoend']);
    for(const block of m.doc.blocks)assert.equal(block.paragraphAttrs.lineSpacing,1.5);
    apply(m,textChange(m,null,'!'));
    assert.ok(m.source.includes('!end'));
  }
});

test('alphabetical and Chinese sorts move full original paragraphs and retain separators',()=>{
  for(const [mode,body,first] of [['alphabet','Zebra\r\n\r\n\\textbf{Alpha}','Alpha'],['pinyin','重庆\r\n\r\n北京','北京'],['stroke','火\r\n\r\n人','人']]){
    const m=manuscript(body),[a,b]=m.doc.blocks;
    const old=m.source;
    m.selection={anchor:b.bodyTo,head:a.bodyFrom};
    apply(m,paragraphEdit(m,'sort',mode));
    assert.equal(text(m.doc.blocks[0]),first);
    assert.equal(m.source,old.replace(body,body.split('\r\n\r\n').reverse().join('\r\n\r\n')));
    assert.ok(m.selection.anchor>m.selection.head);
    m.history(false);assert.equal(m.source,old);
  }
  const x=manuscript('Zebra\r\n\r\n% do not move\r\nAlpha');
  x.selection={anchor:x.doc.blocks[0].bodyFrom,head:x.doc.blocks.at(-1).bodyTo};
  assert.equal(paragraphEdit(x,'sort','alphabet'),undefined);
});

test('Home list markers survive input and reopen without changing item bodies',()=>{
  for(const [style,expected] of [['i.','ii.'],['中文','二、'],['圈','②'],['天干','乙'],['•','•'],['◦','◦'],['▪','▪'],['–','–'],['*','*']]){
    const m=manuscript('First\r\n\r\nSecond');
    const before=m.source;
    m.selection={anchor:before.indexOf('First'),head:before.indexOf('Second')+6};
    apply(m,listFormatEdit(m,style));
    const [list]=new Manuscript(m.source).doc.blocks;
    assert.equal(list.type,'list',style);
    assert.equal(listMarker(list.items[1]),expected);
    assert.equal(text(list.items[1]),'Second');
    m.history(false);assert.equal(m.source,before);
  }
});

test('joining different paragraph styles retains the left wrapper and the right text',()=>{
  for(const back of [false,true])for(const mode of ['first','last','both']){
    const m=manuscript('First\r\n\r\n\\textbf{Last}');
    if(mode!=='last'){
      m.selection=caret(m.source.indexOf('First'));
      apply(m,paragraphEdit(m,'border'));
    }
    if(mode!=='first'){
      m.selection=caret(m.source.indexOf('Last'));
      apply(m,paragraphEdit(m,'lineSpacing',1.5));
    }
    const before=m.source,[left,right]=m.doc.blocks;
    const selection=m.selection=caret(back?right.bodyFrom:left.bodyTo);
    apply(m,remove(m,null,back));
    assert.equal(m.source,before.slice(0,left.bodyTo)+'\\textbf{Last}'+before.slice(left.bodyTo,left.to)+before.slice(right.to));
    assert.equal(m.doc.blocks.length,1);
    assert.equal(text(m.doc.blocks[0]),'FirstLast');
    assert.deepEqual(m.selection,caret(left.bodyTo));
    m.history(false);assert.equal(m.source,before);assert.deepEqual(m.selection,selection);
  }
});

test('draft hit positions, spacing and alignment follow the foreground paragraph after style changes',()=>{
  const m=manuscript('First\\\\Second\r\n\r\nNext');
  const view=new Compositor({glyph:text=>({text,width:8,ascent:12,height:16}),pair:()=>0});
  const read=()=>view.layout(m.source,m.doc).lines;
  const [a,b]=read();
  m.selection=caret(m.source.indexOf('First'));
  apply(m,paragraphEdit(m,'lineSpacing',2));
  apply(m,paragraphEdit(m,'paragraphSpacing',['6pt','12pt']));
  apply(m,paragraphEdit(m,'flushright'));
  const [top,bottom,last]=read();
  assert.ok(top.y>a.y+7);
  assert.ok(bottom.y-top.y>1.9*(b.y-a.y));
  assert.ok(last.y>bottom.y+bottom.height+15);
  assert.ok(top.x>a.x+100);
  assert.equal(selectionStyle(m.doc.blocks[0],null,[]).flushright,true);
  assert.ok(Math.abs(top.x+top.width-bottom.x-bottom.width)<.01);
  m.history(false);m.history(false);m.history(false);
  assert.equal(read()[0].x,a.x);
});

test('local list style binds to its own counter rather than total nesting depth',()=>{
  const source='\\begin{enumerate}\r\n\\item Outer\r\n\\begin{itemize}\\item Mid\r\n'+
    '\\begin{enumerate}\\item Inner $x$\\item Last\\end{enumerate}\r\n\\end{itemize}\r\n\\item End\r\n\\end{enumerate}';
  const m=manuscript(source);
  const before=m.source;
  m.selection=caret(before.indexOf('Inner')+2);
  for(const name of ['a.','I.']){
    apply(m,listFormatEdit(m,name));
    assert.ok(m.source.includes('\\renewcommand{\\labelenumii}'));
    assert.equal(m.source.match(/\\renewcommand/g).length,1);
    assert.equal(m.source.slice(m.selection.head-2,m.selection.head+3),'Inner');
    const items=new Manuscript(m.source).doc.blocks[0].items;
    assert.deepEqual(items.map(listMarker),['1.','•',...name==='a.'?['a.','b.']:['I.','II.'],'2.']);
  }
  m.selection=caret(m.source.indexOf('Mid'));
  apply(m,listFormatEdit(m,'切换标记'));
  assert.deepEqual(m.doc.blocks[0].items.map(listMarker),['1.','◦','I.','II.','2.']);
  for(let n=0;n<3;n++)m.history();
  assert.equal(m.source,before);
});

test('heading numbering and first indent map the selection across TeX prefixes',()=>{
  const m=manuscript('\\section*{Heading}\r\n\r\n\\noindent One\r\n\r\nTwo');
  const original=m.source;
  m.selection=caret(m.source.indexOf('Heading'));
  apply(m,toggleHeadingNumber(m,m.doc.blocks[0]));
  assert.equal(m.source.slice(m.selection.head-1,m.selection.head+2),'{He');
  m.selection={anchor:m.source.indexOf('Two')+3,head:m.source.indexOf('One')};
  apply(m,toggleFirstIndent(m));
  assert.ok(m.source.includes('\\indent One\r\n\r\n\\indent Two'));
  assert.equal(m.source.slice(m.selection.head,m.selection.anchor),'One\r\n\r\n\\indent Two');
  m.history();m.history();assert.equal(m.source,original);
});

test('changing the paragraph frame does not erase a leading TeX comment or copy it to the next paragraph',()=>{
  const m=manuscript('{\\linespread{1.5}\\selectfont %Hidden\r\nText\\par}');
  const before=m.source;
  m.selection=caret(m.source.indexOf('Text')+2);
  apply(m,paragraphEdit(m,'lineSpacing',2));
  assert.equal(m.source,before.replace('1.5','2'));
  assert.equal(m.selection.head,m.source.indexOf('Text')+2);
  apply(m,split(m,false));
  assert.equal(m.source.match(/%Hidden/g).length,1);
  assert.equal(m.doc.blocks.length,2);
  m.history();m.history();
  assert.equal(m.source,before);
});

test('legacy empty aligned paragraphs still print a line with explicit indentation',async()=>{
  const {serialize}=await import('../apps/web/src/editor/latex-codec.js');
  for(const [attrs,command] of [[{indent:false},'noindent'],[{explicitIndent:true},'indent']]){
    assert.equal(serialize({type:'paragraph',attrs:{...attrs,align:'center'}}),
      '{\\centering \\'+command+' \\strut{}\\par}\n\n');
  }
});
