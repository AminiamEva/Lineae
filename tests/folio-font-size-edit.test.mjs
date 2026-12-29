import test from 'node:test';
import assert from 'node:assert/strict';
import {Manuscript,bounds,caret,inside} from '../apps/web/folio/model.mjs';
import {projectProfile} from '../apps/web/folio/parse.mjs';
import {fontSizeEdit,fontSizeState} from '../apps/web/folio/font-size-edit.mjs';
import {textChange} from '../apps/web/folio/operations.mjs';
import {folioControl} from '../apps/web/src/ui/folio-ribbon.mjs';

function state(m,pending=[]){
  const [a,b]=bounds(m.selection),{block,part}=inside(m.doc,b);
  return fontSizeState(m,pending,block,part,part?.runs?.filter(r=>r.to>a&&r.from<b));
}
function set(m,value){
  const op=fontSizeEdit(m,value);
  assert.ok(m.apply(op.edits,op.next));
}

test('reverse selection, size steps, default restoration and undo preserve exact TeX',()=>{
  const source='Intro\r\n\r\n\\textbf{Word} % untouched\r\n';
  const m=new Manuscript(source),at=source.indexOf('Word');
  m.selection={anchor:at+4,head:at};
  for(const size of ['12pt','14pt','18pt','8pt']){
    set(m,size);
    assert.equal(m.source.match(/\\fontsize/g).length,1);
    assert.equal(m.source.slice(m.selection.head,m.selection.anchor),'Word');
    assert.equal(state(m).fontSize,size);
  }
  set(m,'10pt');assert.equal(m.source,source);
  assert.ok(m.history());assert.equal(state(m).fontSize,'8pt');
  assert.ok(m.history(true));assert.equal(m.source,source);
});

test('inherited and heading sizes distinguish the menu default from a numeric override',()=>{
  const entry='\\documentclass[11pt]{article}\n\\begin{document}\\input{b}\\end{document}';
  const m=new Manuscript('\\section[Short]{Head}\r\nText',{inherited:projectProfile(entry)});
  const at=m.source.indexOf('Head');
  m.selection={anchor:at,head:at+4};
  assert.equal(state(m).fontSize,'14.4pt');
  set(m,'16pt');assert.equal(state(m).defaultFontSize,'14.4pt');
  set(m,'14.4pt');assert.equal(m.source,'\\section[Short]{Head}\r\nText');
  m.selection=caret(m.source.indexOf('Text'));
  assert.equal(state(m).fontSize,'10.95pt');
  const pending=fontSizeEdit(m,'16pt',['italic','size:14']).pending;
  assert.deepEqual(pending,['italic','size:16']);
  assert.equal(state(m,pending).fontSize,'16pt');
  assert.deepEqual(fontSizeEdit(m,'10.95pt',pending).pending,['italic']);
  const edit=textChange(m,null,'X',pending);
  assert.ok(m.apply(edit.edits,edit.next));
  assert.ok(m.source.includes('\\textit{{\\fontsize{16pt}{19.2pt}\\selectfont X}}Text'));
});

test('mixed and partial sizes preserve neighbouring groups, fragments and protected markup',()=>{
  const m=new Manuscript('{\\large abc} def');
  m.selection={anchor:9,head:10};
  set(m,'14pt');
  assert.equal(m.source,'{\\large a}{\\fontsize{14pt}{16.8pt}\\selectfont b}{\\large c} def');
  m.selection={anchor:0,head:m.source.length};
  assert.equal(state(m).fontSize,'');
  set(m,'16pt');
  assert.equal(m.source,'{\\fontsize{16pt}{19.2pt}\\selectfont abc def}');
  for(const s of ['{\\large % preserve\r\nWord}','{\\large\\bfseries Word}','A $x$ B','A \\unknown{B} C','A\n\nB']){
    const doc=new Manuscript(s);
    doc.selection={anchor:0,head:s.length};
    assert.equal(state(doc).canSetFontSize,false,s);
    assert.equal(fontSizeEdit(doc,'20pt'),undefined,s);
    assert.equal(doc.undo.length,0);
  }
});

test('size controls use the live selection, reject unknown values and stop at both ends',()=>{
  const refs={fontGrow:{dataset:{}},fontShrink:{dataset:{}}};
  const menu={dataset:{formatAttribute:'fontSize'},value:'16pt'};
  const get=(control,fontSize)=>folioControl('home',control,refs,{fontSize,canSetFontSize:true,math:false});
  assert.deepEqual(get(menu,'14.4pt'),{key:'fontSize',value:'16pt',displayValue:'14.4pt',disabled:false});
  assert.equal(get(refs.fontGrow,'14.4pt').value,'16pt');
  assert.equal(get(refs.fontShrink,'14.4pt').value,'14pt');
  assert.ok(get(refs.fontGrow,'72pt').disabled);
  assert.ok(get(refs.fontShrink,'8pt').disabled);
  assert.ok(get(refs.fontShrink,'').disabled);
  assert.equal(fontSizeEdit(new Manuscript('Body'),'13pt'),undefined);
});
