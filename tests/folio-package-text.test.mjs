import test from 'node:test';
import assert from 'node:assert/strict';
import {clearStyle} from '../apps/web/folio/prose.mjs';
import {parse} from '../apps/web/folio/parse.mjs';
import {Manuscript} from '../apps/web/folio/model.mjs';
import {textChange,split} from '../apps/web/folio/operations.mjs';

const file=(body,setup='')=>['\\documentclass[11pt]{article}',setup,'\\begin{document}',body,'\\end{document}',''].join('\r\n');
const view=p=>p.runs.map(r=>r.text??'['+r.type+']').join('');
function insert(s,word){
  const m=new Manuscript(s),at=s.lastIndexOf(word)+1;
  m.selection={anchor:at,head:at};
  const op=textChange(m,null,'中');
  assert.ok(op);
  assert.ok(m.apply(op.edits,op.next));
  const changed=s.slice(0,at)+'中'+s.slice(at);
  assert.equal(m.source,changed);
  assert.deepEqual(m.doc,parse(changed));
  assert.ok(m.history());assert.equal(m.source,s);
  assert.ok(m.history(true));assert.equal(m.source,changed);
}

test('declarations share one brace pair and preserve comments, CRLF, nesting and exact UTF-16',()=>{
  const s=file('Before {\\bfseries % retain\r\n  \\itshape Bold {\\mdseries Regular} tail} after.');
  const [p]=parse(s).blocks;
  assert.equal(view(p),'Before Bold Regular tail after.');
  const words=p.runs.filter(r=>r.text.trim());
  assert.deepEqual(words.map(r=>r.marks),[[],['bold','italic'],['italic'],['bold','italic'],[]]);
  assert.equal(words[1].scopes.length,1);
  insert(s,'Bold');insert(s,'Regular');insert(s,'after');
});
test('a line split repeats a declaration once and preserves both groups',()=>{
  const s=file('{\\sffamily\\bfseries Name}');
  const m=new Manuscript(s),at=s.indexOf('Name')+2;
  m.selection={anchor:at,head:at};
  const op=split(m);assert.ok(op);m.apply(op.edits,op.next);
  assert.equal(m.source,file('{\\sffamily\\bfseries Na}\r\n\r\n{\\sffamily\\bfseries me}'));
  assert.ok(m.history());assert.equal(m.source,s);
});
test('size, family and shape resets remain local to editable text',()=>{
  const s=file('{\\large\\ttfamily Code} {\\scshape Case} \\textbf{B\\textnormal{Plain}\\textmd{Light}} \\textit{\\textup{Up}}');
  const [p]=parse(s).blocks;
  assert.equal(view(p),'Code Case BPlainLight Up');
  assert.deepEqual(p.runs.filter(r=>r.text.trim()).map(r=>r.marks),[['size:12','mono'],['smallcaps'],['bold'],[],[],[]]);
  insert(s,'Plain');insert(s,'Code');
});
const wrappers={
  ulem:['\\uline{Word}','\\uwave % note\r\n {\\textit{Word}}'],
  soul:['\\hl{Word}','\\st{Word} \\ul{Again}'],
  hyperref:['\\hyperlink{Word}{Word}','\\hyperlink % key\r\n {dest}{\\textbf{Word}}'],
  relsize:['\\textlarger{Word}','\\textsmaller[2]{Word} \\textscale{1.3}{Again}'],
  letterspace:['\\textls{Word}','\\textls[120]{\\textit{Word}}'],
  graphicx:['\\scalebox{2}{Word}','\\scalebox{1.2}[0.8]{\\textbf{Word}}'],
};
for(const [pkg,cases] of Object.entries(wrappers))for(const [i,body] of cases.entries())
  test(pkg+' editable label '+i,()=>{
    const s=file('Before '+body+' after','\\RequirePackage{'+pkg+'} % unchanged');
    const [p]=parse(s).blocks;
    assert.equal(view(p),body.includes('Again')?'Before Word Again after':'Before Word after');
    const r=p.runs.find(t=>t.text==='Word');
    assert.equal(s.slice(r.from,r.to),'Word');assert.equal(r.from,s.lastIndexOf('Word'));
    insert(s,'Word');insert(s,'after');
  });

test('table cells, list items and headings inherit package declarations',()=>{
  const s=file('\\section{\\uline{Title}}\r\n\\begin{itemize}\\item {\\itshape Item}\\end{itemize}\r\n'+
    '\\begin{tabular}{ll}\\uline{Cell}&{\\ttfamily Code}\\\\\\end{tabular}','\\usepackage{ulem}');
  const [h,l,t]=parse(s).blocks;
  assert.equal(view(h),'Title');assert.equal(view(l.items[0]),'Item');assert.deepEqual(t.rows[0].map(view),['Cell','Code']);
  for(const w of ['Title','Item','Cell','Code'])insert(s,w);
});

test('unknown calls, shadows and conditional loads never expose guessed arguments',()=>{
  for(const setup of ['','\\iffalse\\usepackage{ulem}\\fi','\\usepackage{ulem}\\renewcommand{\\uline}[1]{#1#1}',
    '\\usepackage{ulem}\\let\\uline\\other']){
    const [p]=parse(file('A \\uline{\\textbf{Hidden}} B',setup)).blocks;
    assert.equal(view(p),'A [raw] B',setup);
  }
  const src=file('Left {\\bfseries A \\unknown[x]{\\uline{Hidden}} B} Right','\\usepackage{ulem}');
  const [p]=parse(src).blocks;
  assert.equal(view(p),'Left A [raw] B Right');
  assert.equal(p.runs.filter(r=>r.type==='raw').length,1);
  insert(src,'Right');
});

test('clear formatting preserves an internal destination and its untouched label',()=>{
  const s=file('See \\hyperlink{inside}{\\textbf{Word}} here.','\\usepackage{hyperref}');
  const m=new Manuscript(s),pos=s.indexOf('Word');
  m.selection={anchor:pos,head:pos+4};
  const op=clearStyle(m);
  assert.ok(m.apply(op.edits,op.next));
  assert.equal(m.source,s.replace('\\textbf{Word}','Word'));
  assert.ok(m.history());assert.equal(m.source,s);
});

test('explicit size retains its original mark and clearing behavior',()=>{
  const group='{\\fontsize{12pt}{15pt}\\selectfont Word}',s=file(group);
  const m=new Manuscript(s),pos=s.indexOf('Word');
  m.selection={anchor:pos,head:pos+4};
  const op=clearStyle(m,'size');
  assert.ok(m.apply(op.edits,op.next));
  assert.equal(m.source,s.replace(group,'Word'));
});

test('static one-argument aliases edit only the visible argument, opaque redefinitions stay raw',()=>{
  const s=file('A \\accentword{Word} \\textbf{Hidden} B',
    '\\usepackage{ulem}\\newcommand{\\accentword}[1]{\\uline{#1}}\\renewcommand{\\textbf}[1]{#1#1}');
  const [p]=parse(s).blocks;
  assert.equal(view(p),'A Word [raw] B');
  assert.deepEqual(p.runs.find(r=>r.text==='Word').marks,['underline']);
  insert(s,'Word');
});
