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
  const doc=parse(child,profile),p=doc.blocks[1];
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
  assert.equal(view(parse('A \\local{Hidden} B',profile).blocks[0]),'A [raw] B');
  assert.equal(projectProfile('% \\begin{document}\n\\input{one}'),undefined);
  assert.equal(view(parse(child).blocks[1]),'Before [raw] [raw] [math] after.');
});

test('incremental shift, full reparse, formula edits and history retain the same parent dictionary',()=>{
  const profile=projectProfile(main);
  const m=new Manuscript(child,undefined,profile);
  const verify=()=>{
    assert.equal(m.doc.inherited,profile);
    assert.equal(math(m.doc.blocks[1]).macros,profile.macros);
    assert.deepEqual(m.doc,parse(m.source,profile));
  };
  verify();
  m.apply([{from:1,insert:'𠮷'}]);verify();
  const shifted=m.source;
  const draft=new Manuscript(m.source,m.doc);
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
  const a=new Manuscript(child,undefined,projectProfile(main));
  const b=new Manuscript(child,undefined,projectProfile(main.replace('textit','textbf').replace('mathbb','mathrm')));
  for(const [m,mark,def] of [[a,'italic','\\mathbb{R}'],[b,'bold','\\mathrm{R}'],[a,'italic','\\mathbb{R}']]){
    m.apply([{from:m.source.indexOf('Alpha'),insert:'Q'}]);
    const p=m.doc.blocks[1];
    assert.deepEqual(p.runs.find(r=>r.text?.endsWith('Alpha')).marks,[mark]);
    assert.equal(math(p).macros.RR.def,def);
  }
});

test('standalone files resolve their own declarations, including when undo restores a fragment',()=>{
  const entry=projectProfile(main);
  const m=new Manuscript(child,undefined,entry);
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
  const m=new Manuscript(source,undefined,profile);
  const edits=moveBlock(source,m.doc.blocks,0,1,profile);
  assert.ok(edits);m.apply(edits);
  assert.equal(m.source,'\\begin{equation}\\RR\\end{equation}\r\n\r\n\\uline{Solo}');
  assert.equal(m.doc.blocks[0].macros,profile.macros);
  assert.equal(view(m.doc.blocks[1]),'Solo');
  m.history();assert.equal(m.source,source);
});
