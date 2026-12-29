import assert from 'node:assert/strict';
import test from 'node:test';
import {parse,projectProfile} from '../apps/web/folio/parse.mjs';
import {Manuscript,moveBlock} from '../apps/web/folio/model.mjs';
import {textChange} from '../apps/web/folio/operations.mjs';

const main=['\\documentclass[12pt]{article}','% \\begin{document}','\\usepackage[normalem]{ulem}',
  '\\newcommand{\\term}[1]{\\textit{#1}}','\\newcommand{\\RR}{\\mathbb{R}}',
  '\\begin{document}','\\newcommand{\\local}[1]{\\textbf{#1}}','\\input{chapters/one}','\\end{document}'].join('\r\n');
const child='Intro\r\n\r\nBefore \\term{Alpha} \\uline{Beta} $\\RR$ after.\r\n';
const view=p=>p.runs.map(r=>r.text??'['+r.type+']').join('');
const math=p=>p.runs.find(r=>r.type==='math');

test('a chapter uses only the entry preamble and keeps chapter-local source offsets',()=>{
  const profile=projectProfile(main);
  const doc=parse(child,{inherited:profile}),p=doc.blocks[1];
  assert.equal(doc.from,0);
  assert.equal(doc.to,child.length);
  assert.equal(view(p),'Before Alpha Beta [math] after.');
  for(const [text,mark] of [['Alpha','italic'],['Beta','underline']]){
    const run=p.runs.find(r=>r.text===text);
    assert.equal(run.from,child.indexOf(text));
    assert.equal(child.slice(run.from,run.to),text);
    assert.deepEqual(run.marks,[mark]);
  }
  assert.equal(math(p).macros.RR.def,'\\mathbb{R}');
  assert.equal(view(parse('A \\local{Hidden} B',{inherited:profile}).blocks[0]),'A [raw] B');
  assert.equal(projectProfile('% \\begin{document}\n\\input{one}'),undefined);
  assert.equal(view(parse(child).blocks[1]),'Before [raw] [raw] [math] after.');
});

test('incremental shift, full reparse, formula edits and history retain the same parent dictionary',()=>{
  const profile=projectProfile(main);
  const m=new Manuscript(child,{inherited:profile});
  const verify=()=>{
    assert.equal(m.doc.inherited,profile);
    assert.equal(math(m.doc.blocks[1]).macros,profile.macros);
    assert.deepEqual(m.doc,parse(m.source,{inherited:profile}));
  };
  verify();
  m.apply([{from:1,insert:'𠮷'}]);verify();
  const shifted=m.source;
  const draft=new Manuscript(m.source,m);
  const at=m.source.indexOf('Beta')+2;
  m.selection={anchor:at,head:at};
  const op=textChange(m,null,'中文');
  m.apply(op.edits,op.next);verify();
  assert.equal(m.source,shifted.replace('Beta','Be中文ta'));
  const formula=math(m.doc.blocks[1]);
  m.apply([{from:formula.bodyTo,insert:'+1'}]);verify();
  assert.equal(m.source,shifted.replace('Beta','Be中文ta').replace('$\\RR$','$\\RR+1$'));
  for(let i=0;i<3;i++){assert.ok(m.history());verify();}
  assert.equal(m.source,child);
  for(let i=0;i<3;i++){assert.ok(m.history(true));verify();}
  draft.apply([{from:at,insert:'Q'}]);
  assert.equal(draft.source,shifted.replace('Beta','BeQta'));
  assert.equal(math(draft.doc.blocks[1]).macros,profile.macros);
});

test('different projects can edit identical chapters without sharing marks or formula bindings',()=>{
  const a=new Manuscript(child,{inherited:projectProfile(main)});
  const b=new Manuscript(child,{inherited:projectProfile(main.replace('textit','textbf').replace('mathbb','mathrm'))});
  for(const [m,mark,def] of [[a,'italic','\\mathbb{R}'],[b,'bold','\\mathrm{R}'],[a,'italic','\\mathbb{R}']]){
    m.apply([{from:m.source.indexOf('Alpha'),insert:'Q'}]);
    const p=m.doc.blocks[1];
    assert.deepEqual(p.runs.find(r=>r.text?.endsWith('Alpha')).marks,[mark]);
    assert.equal(math(p).macros.RR.def,def);
  }
});

test('standalone files resolve their own declarations, including when undo restores a fragment',()=>{
  const entry=projectProfile(main);
  const m=new Manuscript(child,{inherited:entry});
  const standalone=main.replace('textit','textsf').replace('mathbb','mathrm').replace('\\input{chapters/one}',child);
  m.apply([{from:0,to:child.length,insert:standalone}]);
  assert.deepEqual(m.doc.blocks,parse(standalone).blocks);
  assert.equal(math(m.doc.blocks.at(-1)).macros.RR.def,'\\mathrm{R}');
  m.history();assert.equal(m.source,child);
  assert.equal(math(m.doc.blocks[1]).macros,entry.macros);
});

test('moving a standalone package label preserves its type, display macros and byte spelling',()=>{
  const profile=projectProfile(main);
  const source='\\uline{Solo}\r\n\r\n\\begin{equation}\\RR\\end{equation}';
  const m=new Manuscript(source,{inherited:profile});
  const edits=moveBlock(source,m.doc.blocks,0,1,{inherited:profile});
  assert.ok(edits);m.apply(edits);
  assert.equal(m.source,'\\begin{equation}\\RR\\end{equation}\r\n\r\n\\uline{Solo}');
  assert.equal(m.doc.blocks[0].macros,profile.macros);
  assert.equal(view(m.doc.blocks[1]),'Solo');
  m.history();assert.equal(m.source,source);
});

test('consecutive environment options and a styled title stay outside chapter edits',()=>{
  const entry=main.replace('\\begin{document}\r\n\\newcommand',
    '\\newcommand{\\marked}[1]{\\uline{#1}}\r\n\\NewDocumentEnvironment{callout}{o o m}{#3}{}\r\n\\begin{document}\r\n\\newcommand');
  const open=source=>new Manuscript(source,{inherited:projectProfile(entry)});
  for(const args of ['[one] [two]','[one][two]','[one][{two}]','[{one}][two]']){
    const source='\\begin{callout}'+args+'{\\bfseries Title}First \\marked{\\term{Body}} last.\\end{callout}\r\n';
    const m=open(source);
    for(const key of ['one','two','Title']){
      m.selection={anchor:source.indexOf(key)+1,head:source.indexOf(key)+1};
      assert.equal(textChange(m,null,'X'),undefined,args+' '+key);
    }
    const [p]=m.doc.blocks[0].prose;
    assert.equal(view(p),'First Body last.');
    assert.deepEqual(p.runs.find(r=>r.text==='Body').marks,['underline','italic']);
    const at=source.indexOf('Body')+2;
    m.selection={anchor:at,head:at};
    const op=textChange(m,null,'X');
    assert.ok(m.apply(op.edits,op.next));
    assert.equal(m.source,source.replace('Body','BoXdy'));
    assert.ok(m.history());assert.equal(m.source,source);
    assert.ok(m.history(true));
    assert.equal(view(open(m.source).doc.blocks[0].prose[0]),'First BoXdy last.');
  }
});
