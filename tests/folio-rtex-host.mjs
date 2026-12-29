// A fixed trusted integration fixture. No arbitrary input files or listeners.
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {completePageDeltas} from '../apps/web/src/typesetting/rtex/page-deltas.mjs';
import {startRtex} from '../scripts/folio-rtex-host.mjs';

const source="\\documentclass{article}\n\\usepackage{amsmath}\n\\begin{document}\nFirst words $x+1$ after.\n\nSecond words.\n\\end{document}\n";
const host=await startRtex({source});
try{
  const first=await host.update(source);
  const layout=first.events.findLast(e=>e.event==='LayoutUpdate');
  assert.equal(layout.versions.source_revision,first.revision);
  assert.equal(layout.convergence.state,'Converged');
  assert.ok(first.spans.some(s=>s.kind==='Body'));
  // Convergence can confirm a page without resending its display list.
  const deltas=completePageDeltas();
  let pages;
  for(const event of first.events){
    if(event.event==='LayoutUpdate')pages=deltas.apply(event,first.revision);
  }
  assert.equal(pages.size,1);
  const page=pages.get(1);
  assert.ok(page.dl);
  await mkdir(new URL('../test-results/',import.meta.url),{recursive:true});
  await writeFile(new URL('../test-results/folio-rtex-frame.json',import.meta.url),JSON.stringify(first));
  console.log('Initial layout',first.revision,layout.versions,first.spans.length);
  const fonts=Object.values(page.dl.fonts);
  const file=fonts.find(f=>f.filename);
  assert.ok((await host.getFont('file:'+file.filename+'#'+(file.subfont??0))).length>100);
  const names=[...new Set(fonts.filter(f=>!f.filename).map(f=>f.name))];
  assert.ok(names.length>1);
  const faces=await Promise.all(names.map(name=>host.getTypeOneFont('tfm:'+name)));
  for(const [i,face] of faces.entries()){
    assert.ok(face.bytes.length>100);
    assert.equal(face.mapEntry.trimStart().split(/\s+/)[0],names[i]);
  }
  await assert.rejects(host.getFont('file:unregistered.otf#0'));
  await assert.rejects(host.getTypeOneFont('tfm:unregistered'));
  const changed=source.replace('Second words.','Second words changed.');
  const next=await host.update(changed);
  console.log('Edit',next.edit,next.events.map(e=>e.event));
  assert.ok(next.revision>first.revision);
  assert.equal(next.source,changed);
  const final=next.events.findLast(e=>e.event==='LayoutUpdate');
  assert.equal(final.versions.source_revision,next.revision);
  assert.ok(final.versions.layout_version>layout.versions.layout_version);
  assert.equal(next.spans.find(s=>s.kind==='Body').id,first.spans.find(s=>s.kind==='Body').id);
  const packets=[];
  let resolveFrame,ack,timer;
  const ready=new Promise(resolve=>resolveFrame=resolve);
  const onEvent=e=>{
    packets.push(e);
    if(e.event==='LayoutUpdate'&&e.versions.source_revision===ack?.revision&&
      e.convergence?.state==='Converged')resolveFrame(e);
  };
  const elapsed=[];
  for(const word of ['café','cafè','café!']){
    const before=performance.now();
    const text=changed.replace('words changed',word+' words changed');
    const prev=ack?.revision??next.revision;
    ack=await host.edit(text,{onEvent});
    elapsed.push(Math.round(performance.now()-before));
    console.log('ACK',ack.revision,ack.edit.routed,ack.events.map(e=>e.event));
    assert.ok(ack.revision>prev);
    assert.equal(ack.source,text);
    assert.equal(ack.spans.at(-1).range.end,Buffer.byteLength(text));
    assert.equal(ack.spans.findLast(s=>s.kind==='Body').last_revision,ack.revision);
    assert.equal(ack.spans.find(s=>s.kind==='Body').last_revision,first.revision);
    assert.ok(!ack.events.some(e=>e.event==='LayoutUpdate'&&e.versions.source_revision===ack.revision));
    packets.push(...ack.events);
  }
  const deadline=new Promise((_,reject)=>timer=setTimeout(()=>reject(Error('Missing streamed layout')),60000));
  const painted=await Promise.race([ready,deadline]).finally(()=>clearTimeout(timer));
  const warm=packets.filter(e=>e.event==='ParagraphUpdate');
  console.log('ACK times (ms)',elapsed,'frames',packets.map(e=>[e.event,e.versions?.source_revision]));
  assert.ok(warm.length>0);
  assert.equal(new Set(packets).size,packets.length);
  const settled=await host.update(ack.source);
  assert.deepEqual(settled.events.findLast(e=>e.event==='LayoutUpdate'),painted);
  await assert.rejects(host.exportPdf(next.revision),{code:'revision_mismatch'});
  const pdf=await host.exportPdf(ack.revision);
  assert.equal(pdf.toString('ascii',0,5),'%PDF-');
  console.log('PDF',ack.revision,pdf.length);
}finally{await host.close();}
