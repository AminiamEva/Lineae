import assert from 'node:assert/strict';
import test from 'node:test';
import {Manuscript,caret} from '../apps/web/folio/model.mjs';
import {Compositor} from '../apps/web/folio/layout.mjs';
import {tiedSpaceEdit,rawContext} from '../apps/web/folio/prose-context.mjs';

const layout=m=>({
  ...new Compositor({glyph:text=>({text,width:8,height:15,ascent:12}),pair:()=>0,
    math:()=>({width:12,height:15,ascent:12}),image:()=>1,raw:()=>30}).layout(m.source,m.doc),
  revision:m.revision,source:m.source,
});

test('Xe converts only selected text ties in one reversible edit, keeping the selection direction',()=>{
  const prefix='before~selection ',tail=' after~it';
  const body='one~two \\textbf{a~~b} 甲~乙 $u~v$ \\textasciitilde{} \\texttt{a~b} \\verb|a~b|%a~b\r\nZ\u00a0Q';
  const ordinary='one two \\textbf{a\\space{}\\space{}b} 甲\\ 乙 $u~v$ \\textasciitilde{} \\texttt{a~b} \\verb|a~b|%a~b\r\nZ Q';
  const m=new Manuscript(prefix+body+tail,{xe:true});
  const initial=m.selection={anchor:prefix.length+body.length,head:prefix.length};
  const {edits,next}=tiedSpaceEdit(m,layout(m));
  assert.ok(m.apply(edits,next));
  assert.equal(m.source,prefix+ordinary+tail);
  assert.deepEqual(m.selection,{anchor:prefix.length+ordinary.length,head:prefix.length});
  assert.equal(m.undo.length,1);
  assert.ok(m.history());
  assert.equal(m.source,prefix+body+tail);
  assert.deepEqual(m.selection,initial);
  assert.ok(m.history(true));
  assert.equal(m.source,prefix+ordinary+tail);
});

test('Xe offers no conversion for a collapsed, obsolete, or unmapped tie',()=>{
  const m=new Manuscript('a~b',{xe:true}),sheet=layout(m);
  m.selection=caret(1);
  assert.equal(tiedSpaceEdit(m,sheet),undefined);
  m.selection={anchor:1,head:2};
  assert.equal(tiedSpaceEdit(m,{...sheet,lines:[]}),undefined);
  assert.equal(tiedSpaceEdit(m,{...sheet,inputOnly:true}),undefined);
  assert.equal(tiedSpaceEdit(m,{...sheet,source:'x~y'}),undefined);
  assert.equal(tiedSpaceEdit(m,{...sheet,revision:1}),undefined);
  assert.deepEqual(tiedSpaceEdit(m,sheet).next,m.selection);
});

test('Xe context menu dispatches only references and index entries with exact source arguments',()=>{
  for(const [body,name] of [['\\ref{label}','editReference'],['\\cite{a,b}','editCitation'],
    ['\\index{sample}','editIndex'],['\\ref{\\custom}',undefined],['\\unknown{x}',undefined]]){
    const m=new Manuscript('Start '+body+' end',{xe:true});
    const atom=m.doc.blocks[0].runs.find(r=>r.type==='raw');
    m.selection={anchor:atom.from,head:atom.to};
    const items=[];
    rawContext(m,atom,(key,en,zh,run)=>{items.push(key);run();},target=>assert.equal(target,atom));
    assert.deepEqual(items,name?[name]:[],body);
  }
});
