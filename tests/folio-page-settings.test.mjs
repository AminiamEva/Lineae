import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Manuscript} from '../apps/web/folio/model.mjs';
import {pageSettings} from '../apps/web/folio/settings.mjs';
import {Compositor} from '../apps/web/folio/layout.mjs';
const tex=String.raw;
const documentWith=(pre='',options='')=>new Manuscript(
  ['\\documentclass'+options+'{article}',pre,'\\begin{document}Hello World\\end{document}'].join('\r\n'));
const spec=(m,id)=>pageSettings(m).spec.find(e=>e.id===id);

test('Draft margin comes from active geometry settings only',()=>{
  const compositor=new Compositor({glyph:(text,size)=>({text,size,width:10,ascent:15,height:20}),pair:()=>0});
  const left=m=>compositor.layout(m.source,m.doc).left;
  for(const pre of [tex`\usepackage[margin=1.5cm]{caption}`,tex`\newcommand{\fake}{\geometry{margin=15mm}}`]){
    const m=documentWith(pre);
    assert.equal(left(m),left(documentWith()));
    m.apply(pageSettings(m).edits({margin:31}));
    assert.ok(Math.abs(left(m)-31*96/25.4)<.001);
    assert.ok(m.source.includes(pre));
  }
  for(const pre of [tex`\usepackage[margin=24mm] {geometry}`,tex`\usepackage[margin=24mm]{geometry,xcolor}`]){
    const m=documentWith(pre);
    assert.ok(Math.abs(left(m)-24*96/25.4)<.001);
    assert.deepEqual(pageSettings(m).edits({margin:31}),[]);
  }
  const mixed=documentWith(tex`\newcommand{\p}{\%} \usepackage[margin=15mm,margin=33mm]{geometry}`);
  assert.ok(Math.abs(left(mixed)-33*96/25.4)<.001);
  assert.equal(compositor.layout(mixed.source,mixed.doc,{x:122,width:500}).left,122);
});
test('unused commands do not block controls, active conflicts remain protected',()=>{
  const fake=documentWith(tex`\newcommand{\fake}{\setstretch{2}\ctexset{zihao=5}}`);
  for(const id of ['spacing','size'])assert.equal(spec(fake,id).disabled,false);
  assert.equal(spec(documentWith(tex`\setstretch{2}`),'spacing').disabled,true);
  assert.equal(spec(documentWith(tex`\ctexset{zihao=5}`),'size').disabled,true);
  assert.equal(spec(documentWith(tex`\ctexset{scheme={plain},zihao=5}`),'size').disabled,true);
  assert.equal(spec(documentWith(tex`\usepackage[zihao=5]{ctex}`),'size').disabled,true);
});
test('ambiguous standard class sizes show effective nominal size and leave the class alone',()=>{
  for(const [options,value] of [['[10pt,12pt]',12],['[12pt,10pt]',12],['[10pt,11pt]',11],['[11pt,10pt]',11]]){
    const m=documentWith('',options);
    assert.equal(spec(m,'size').value,value);
    assert.deepEqual(pageSettings(m).edits({size:10}),[]);
  }
  const single=documentWith('','[a4paper, 11pt]');
  single.apply(pageSettings(single).edits({size:12}));
  assert.ok(single.source.includes('[a4paper, 12pt]'));
});
test('line spacing accepts command trivia, but duplicate or dynamic arguments remain protected',()=>{
  const single=documentWith(tex`\linespread % note
 {1.35}`);
  const expected=single.source.replace('1.35','1.2');
  single.apply(pageSettings(single).edits({spacing:1.2}));
  assert.equal(single.source,expected);
  for(const pre of [tex`\linespread{1.1}\linespread {1.3}`,tex`\linespread{\stretchfactor}`])
    assert.deepEqual(pageSettings(documentWith(pre)).edits({spacing:1.2}),[]);
});
