import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Manuscript,caret} from '../apps/web/folio/model.mjs';
import {textChange} from '../apps/web/folio/operations.mjs';
import {pageSettings} from '../apps/web/folio/settings.mjs';
import {pageEdit} from '../apps/web/folio/ribbon-page.mjs';
import {fieldDraft} from '../apps/web/folio/ribbon-fields.mjs';
import {furnitureDraft} from '../apps/web/folio/furniture.mjs';
import {columnsEdit,columnBreak,theoremEdit} from '../apps/web/folio/ribbon-edits.mjs';
import {namedFontSizes} from '../apps/web/latex/typeset-layout.mjs';

const tex=String.raw;
function paper(body='Alpha Beta',{options='',xe=false,pre=''}={}){
  const m=new Manuscript(['\\documentclass'+options+'{article}',pre,'\\begin{document}',body,'\\end{document}'].join('\r\n'),{xe});
  m.selection=caret(m.source.indexOf('Alpha')+2);
  return m;
}

function apply(m,op){
  const {source,selection}=m;
  assert.ok(op);
  assert.ok(m.apply(op.edits,op.next));
  const edited=m.source,next=m.selection;
  assert.ok(m.history());
  assert.equal(m.source,source);
  assert.deepEqual(m.selection,selection);
  assert.ok(m.history(true));
  assert.equal(m.source,edited);
  assert.deepEqual(m.selection,next);
}

test('the type size slider does not edit comma-separated values inside a grouped class option',()=>{
  const options='[custom={small,12pt,large},% keep\r\n twoside]';
  const m=paper(undefined,{options});
  assert.equal(pageSettings(m).spec.find(s=>s.id==='size').value,10);
  const {source}=m,edits=pageSettings(m).edits({size:11});
  apply(m,{edits,next:caret(m.selection.head+5)});
  assert.equal(m.source,source.replace(options,'[11pt,'+options.slice(1)));
  assert.equal(pageSettings(m).spec.find(s=>s.id==='size').value,11);
  assert.equal(m.source[m.selection.head],'p');
});

test('font metrics use the same top-level class options before and after a size edit',()=>{
  for(const cls of ['article','ctexart','report','amsart','extarticle','scrartcl']){
    for(const size of ['',',11pt']){
      const base='\\documentclass'+(size?'[11pt]':'')+'{'+cls+'}';
      const grouped='\\documentclass[custom={small,12pt,large}'+size+']{'+cls+'}';
      assert.deepEqual(namedFontSizes(grouped),namedFontSizes(base),cls+size);
    }
  }
});

test('a second class declaration prevents the settings dialog from choosing an arbitrary owner',()=>{
  assert.equal(pageSettings(paper(undefined,{pre:'\\documentclass{book}'})),undefined);
});

test('a sub-scaled-point gap cannot turn into an exponent in a TeX length',()=>{
  for(const field of ['columnsep','columnseprule']){
    const m=paper();
    assert.equal(pageEdit(m,{field,value:'0.0000001'}),undefined);
    apply(m,pageEdit(m,{field,value:'0.1'}));
    assert.ok(m.source.includes('\\setlength{\\'+field+'}{0.1pt}'));
  }
});

test('page marks terminate before Unicode letters and preserve a following space',()=>{
  const m=paper();
  const draft=furnitureDraft(m);
  const input={...draft.values,headerEnabled:true,'header-left':tex`\thepageé`,
    'header-center':tex`\leftmark 中`,'header-right':tex`\rightmark页`};
  apply(m,draft.apply(input));
  for(const slot of [tex`\thepage{}é`,tex`\leftmark{} 中`,tex`\rightmark{}页`])
    assert.ok(m.source.includes(slot),slot);
  const reopened=furnitureDraft(new Manuscript(m.source));
  assert.deepEqual(reopened.values,input);
  assert.equal(reopened.apply({...input,'header-left':'\\thepagebreak'}),undefined);
  const old=m.source.replace(/(\\(?:thepage|leftmark|rightmark))\{\}/g,'$1');
  assert.ok(furnitureDraft(new Manuscript(old)),'previously generated slots must remain editable');
});

test('a short title with brackets and literal TeX specials remains editable after reopening',()=>{
  const m=paper(tex`\section % keep
[Short] {Alpha}\label{sec:a}`);
  const value='A [a_{b}] & \\';
  apply(m,fieldDraft(m,'short').apply(value));
  assert.ok(m.source.includes(tex`{Alpha}\label{sec:a}`));
  const next=paper(m.source.slice(m.doc.from,m.doc.to).trim());
  assert.equal(fieldDraft(next,'short')?.initial,value);
  apply(next,fieldDraft(next,'short').apply('Revised'));
  assert.ok(next.source.includes('[Revised] {Alpha}'));
});

test('a local column group never consumes a leading literal bracket as its optional title',()=>{
  for(const text of ['[Alpha','[A] Alpha']){
    const m=paper(text);
    m.selection={anchor:m.source.indexOf('Alpha')+5,head:m.source.indexOf('[')};
    apply(m,columnsEdit(m,{count:2}));
    const visible='\\lbrack{}'+text.slice(1);
    assert.equal(m.source.slice(m.selection.head,m.selection.anchor),visible);
    const selection=m.selection;
    m.selection=caret(selection.head);
    assert.ok(textChange(m,null,'X'));
    m.selection=selection;
    apply(m,columnsEdit(m,{count:1}));
    assert.equal(m.source.slice(m.selection.head,m.selection.anchor),visible);
  }
});

test('unwrapping a compact column section keeps paragraphs on both sides independent',()=>{
  const m=paper(tex`Before\begin{multicols}{2}Alpha\end{multicols}After`);
  apply(m,columnsEdit(m,{count:1}));
  assert.deepEqual(m.doc.blocks.map(b=>m.source.slice(b.from,b.to)),['Before','Alpha','After']);
  apply(m,textChange(m,null,'X'));
  assert.ok(m.source.includes('AlXpha'));
});

test('a Xe selection traversing the end of an abstract cannot create crossed environments',()=>{
  const m=paper('\\begin{abstract}Alpha\\end{abstract}\r\n\r\nBeta',{xe:true});
  m.selection={head:m.source.indexOf('Alpha'),anchor:m.source.indexOf('Beta')+4};
  assert.equal(columnsEdit(m,{count:2}),undefined);
  assert.equal(theoremEdit(m,'theorem'),undefined);
  m.selection=caret(m.source.indexOf('Beta'));
  assert.ok(columnsEdit(m,{count:2}));
  assert.ok(theoremEdit(m,'theorem'));
});

test('Xe intertext within a display remains an argument, never a wrappable layout block',()=>{
  const m=paper(tex`\begin{align}A&=B\\\intertext{Alpha}C&=D\end{align}`,
    {xe:true,pre:tex`\usepackage{amsmath}`});
  assert.ok(textChange(m,null,'Z'));
  assert.equal(columnsEdit(m,{count:2}),undefined);
  assert.equal(theoremEdit(m,'theorem'),undefined);
});

test('inserting a column break before spaces or a comment resumes typing before the next word',()=>{
  for(const gap of ['   ','% keep\r\n ']){
    const m=paper('\\begin{multicols}{2}Alpha'+gap+'Beta\\end{multicols}');
    m.selection=caret(m.source.indexOf('Alpha')+5);
    apply(m,columnBreak(m));
    assert.equal(m.selection.head,m.source.indexOf('Beta'));
    apply(m,textChange(m,null,'Z'));
    assert.ok(m.source.includes(gap+'ZBeta'));
  }
});

test('a bracketed word following a column break remains text and can be unwrapped',()=>{
  const m=paper(tex`\begin{multicols}{2}Alpha[Beta] tail\end{multicols}`);
  m.selection=caret(m.source.indexOf('Alpha')+5);
  apply(m,columnBreak(m));
  apply(m,textChange(m,null,'Z'));
  assert.ok(m.source.includes('Z\\lbrack{}Beta] tail'));
  apply(m,columnsEdit(m,{count:1}));
  assert.ok(m.source.includes('Z\\lbrack{}Beta] tail'));
});
