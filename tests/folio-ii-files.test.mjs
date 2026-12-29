import test from 'node:test';
import assert from 'node:assert/strict';
import {openFiles,saveFiles,resolveImage,addImage} from '../apps/web/folio/files.mjs';

const tex='\\documentclass{article}\\usepackage{graphicx}\\begin{document}X\\end{document}';
const file=(name,text='image')=>new File([text],name);
const project=()=>({source:tex,name:'main.tex',path:'main.tex',assets:new Map()});
const reopen=({blob,name})=>openFiles([new File([blob],name)]);

test('Extensionless references follow the current driver even with the same preamble',() => {
  const p=project();
  p.assets.set('plot.PNG',file('plot.PNG'));
  p.assets.set('plot.jpg',file('plot.jpg'));
  p.engine='lua';
  assert.equal(resolveImage(p,'plot').name,'plot.jpg');
  p.engine='xe';
  assert.equal(resolveImage(p,'plot').name,'plot.PNG');
});

test('An image added in a chapter can be resolved from its compilation entry',() => {
  const p=project();
  p.path='book/chapters/one.tex';
  p.entry={mainFile:'book/main.tex',source:'\\graphicspath{{fig/}}'+tex};
  const path=addImage(p,file('chart.png'));
  assert.equal(path,'fig/chart.png');
  assert.equal(resolveImage(p,path),p.assets.get('book/fig/chart.png'));
  assert.ok(resolveImage(p,path));
});

test('A picture gets a fresh name when a directory already owns its portable name',async()=>{
  const p=project();
  p.assets.set('a.PNG/notes.txt',file('notes.txt'));
  const path=addImage(p,file('a.png'));
  assert.equal(path,'a-2.png');
  const q=await reopen(await saveFiles(p,tex.replace('X','\\includegraphics{'+path+'}'),true));
  assert.equal(q.assets.size,2);
});

test('A blocked graphics directory falls back to an extractable root name',async()=>{
  const p=project();
  p.source='\\graphicspath{{fig/plots/}}'+p.source;
  p.assets.set('FIG',file('FIG'));
  const path=addImage(p,file('a.png'));
  assert.equal(path,'a.png');
  const q=await reopen(await saveFiles(p,p.source.replace('X','\\includegraphics{'+path+'}'),true));
  assert.ok(resolveImage(q,path));
});

test('Project import rejects a file used as a directory in either order',async()=>{
  const entries=[file('notes'),file('Notes/part.tex')];
  for(const files of [entries,entries.slice().reverse()])
    await assert.rejects(openFiles([file('main.tex',tex),...files]),/conflict/i);
});

test('File export refuses lossy UTF-8 replacement for both ZIP and plain TeX',async()=>{
  for(const zip of [false,true])await assert.rejects(saveFiles(project(),'\uD840',zip),/Unicode/);
});

test('A lone top-level fragment cannot mask the unique nested manuscript',async()=>{
  const p=await openFiles([file('notes.tex','Appendix'),file('book/main.tex',tex)]);
  assert.equal(p.path,'book/main.tex');
  assert.equal(await p.assets.get('notes.tex').text(),'Appendix');
});
