import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createNativeSession,nativeHostInvoke} from '../apps/web/folio/native-session.mjs';
import {nativeAttachedSnapshot} from '../apps/web/src/typesetting/rtex/project-snapshot.mjs';

const source=revision=>({source:'Revision '+revision,revision});
const ack=(revision,id='one')=>({sessionId:id,sourceRevision:revision,sourceSpans:{'main.tex':[{id:revision}]}});
const page=page=>({page,dl:{lines:[]}});
const layout=(revision,version=revision,extra={})=>({
  event:'LayoutUpdate',versions:{source_revision:revision,layout_version:version},
  compile:{state:'Ok'},convergence:{state:'Converged'},pages_total:1,pages_changed:[page(1)],...extra,
});
const paragraph=revision=>({
  event:'ParagraphUpdate',versions:{source_revision:revision,layout_version:revision-1},
  status:'ok',pagination_stale:false,context_stale:false,
});
function deferred(){
  let resolve;
  const promise=new Promise(done=>{resolve=done;});
  return {promise,resolve};
}
const pdf=new TextEncoder().encode('%PDF-1.7\n');

function fixture(handlers={},options={}){
  const frames=[],warm=[],errors=[],calls=[],status=[];
  let listener,removed=false;
  const defaults={
    native_tex_open:()=>ack(1),
    native_tex_poll:()=>[layout(1)],
    native_tex_close:()=>{},
    native_tex_render_pdf:()=>pdf,
  };
  const session=createNativeSession({
    ...options,
    async invoke(cmd,args){
      calls.push({cmd,args});
      return (handlers[cmd]??defaults[cmd])(args);
    },
    async listen(name,fn){
      assert.equal(name,'lineae-native-tex');
      listener=fn;return ()=>removed=true;
    },
    windowOwner:'123',language:'zh',
    onFrame:frame=>frames.push(frame),onWarm:frame=>warm.push(frame),
    onStatus:(value,rev)=>status.push([value,rev]),onError:e=>errors.push(e),
  });
  return {session,frames,warm,errors,calls,status,get removed(){return removed;},
    push:(event,sessionId='one')=>listener({payload:{sessionId,event}})};
}

test('desktop standalone stages only the active references as the same folder is edited',async()=>{
  const assets=new Map([['paper.tex',new Blob(['old'])],['notes.txt',new Blob(['private'])],
    ['chapter.tex',new Blob(['\\includegraphics{plot}'])],['plot.png',new Blob(['image'])]]);
  let revision=1;
  const f=fixture({native_tex_update:()=>{
    const reply=ack(++revision);
    f.push(layout(revision));
    return reply;
  }},{attachedSnapshot:(text,files)=>nativeAttachedSnapshot(text,[...files],{filename:'paper.tex',engine:'lualatex'})});
  const linked='\\input{chapter}';
  for(const source of [linked,linked+' body','body',linked]){
    assert.ok(await f.session.update({source,revision:f.frames.length+1,assets}));
  }
  const sent=f.calls.filter(c=>['native_tex_open','native_tex_update'].includes(c.cmd));
  const expected=['chapter.tex','plot.png'];
  assert.deepEqual(sent.map(c=>c.args.files?.map(file=>file.path)),[expected,undefined,[],expected]);
  await f.session.close();
});

test('a main-only update still enforces the UTF-8 source limit before IPC',async()=>{
  const f=fixture();
  try{
    await f.session.update(source(1));
    assert.equal(await f.session.update({source:'中'.repeat(700000),revision:2}),null);
    assert.deepEqual(f.errors.map(e=>e.code),['invalid_source']);
    assert.ok(!f.calls.some(c=>c.cmd==='native_tex_update'));
  }finally{await f.session.close();}
});

test('chapter edits compile the project entry but bind only the active file at the acknowledged revision',async()=>{
  const path='b/body.tex',sibling='a/body.tex',mainFile='book.tex';
  const entry={mainFile,source:'\\input{a/body}\\input{b/body}',path};
  const assets=new Map([[mainFile,new Blob([entry.source])],[sibling,new Blob(['Same.'])],
    ['refs.aux',new Blob(['\\relax'])],['images/plot.jpg',new Blob(['image'])]]);
  const delayed=deferred(),acknowledged=deferred();
  const f=fixture({
    native_tex_open:()=>({sessionId:'one',sourceRevision:1,
      sourceSpans:{[mainFile]:[{id:1}],[sibling]:[{id:2}],[path]:[{id:3}]}}),
    native_tex_update:async()=>{
      acknowledged.resolve();
      await delayed.promise;
      // TeX can ship the full book without placing the active file.
      return {sourceRevision:2,sourceSpans:{[mainFile]:[{id:1}],[sibling]:[{id:2}]}};
    },
  },{entry});
  const edit=(revision,source)=>f.session.update({revision,source,assets,mainFile:path});
  try{
    const first=await edit(30,'Same.');
    assert.equal(first.mainFile,mainFile);
    assert.equal(first.path,path);
    assert.deepEqual(first.sourceSpans,[{id:3}]);
    const second=edit(31,'正文。\r\n');
    await acknowledged.promise;
    assert.equal(first.isCurrent(),false);
    f.push(layout(1,2));
    f.push(layout(2,3));
    delayed.resolve();
    const next=await second;
    assert.deepEqual(next.sourceSpans,[]);
    assert.deepEqual(f.frames.map(frame=>frame.revision),[30,31]);
    assert.equal(next.source,'正文。\r\n');
    const [open,update]=f.calls.filter(c=>['native_tex_open','native_tex_update'].includes(c.cmd)).map(c=>c.args);
    assert.equal(open.mainFile,mainFile);
    assert.equal(update.mainFile,undefined);
    for(const args of [open,update]){
      assert.equal(args.source,entry.source);
      assert.deepEqual(args.spanPaths,[path]);
      assert.deepEqual(args.files.map(file=>file.path),[sibling,'refs.aux','images/plot.jpg',path]);
      assert.equal(new TextDecoder().decode(Uint8Array.from(args.files.at(-1).bytes)),args===open?'Same.':'正文。\r\n');
      assert.equal(args.files[2].bytes,open.files[2].bytes);
    }
    assert.throws(()=>f.session.update({source:'wrong',revision:32,mainFile:sibling,assets}),{code:'project_path'});
  }finally{delayed.resolve();await f.session.close();}
});

test('real rtex maps only the edited occurrence across identically named and worded files',
  {skip:!process.env.LINEAE_RTEX_PATH,timeout:90000},async()=>{
  const {startRtex}=await import('../scripts/folio-rtex-host.mjs');
  const {nativeRows}=await import('../apps/web/folio/native-rows.mjs');
  const path='b/body.tex',sibling='a/body.tex',mainFile='book.tex';
  const source='\\documentclass{article}\n\\begin{document}\nSome text.\n\n\\input{a/body}\n\n\\newpage\\input{b/body}\n\nSome text.\n\\end{document}';
  const assets=new Map([[mainFile,new Blob([source])],[sibling,new Blob(['Some text.'])]]);
  let host,f;
  const compile=async args=>{
    if(!host)host=await startRtex({source:args.source,mainFile:args.mainFile,files:args.files,activeFile:args.spanPaths[0]});
    const active=args.files.find(file=>file.path===path);
    const result=await host.update(new TextDecoder().decode(Uint8Array.from(active.bytes)));
    const events=result.events;
    if(args.sessionId)events.forEach(event=>f.push(event));
    else first=events;
    return {sessionId:'one',sourceRevision:result.revision,sourceSpans:{[result.path]:result.spans}};
  };
  let first;
  f=fixture({native_tex_open:compile,native_tex_update:compile,native_tex_poll:()=>first},{entry:{mainFile,path,source}});
  try{
    for(const text of ['Some text.','Changed text here.','Some text.']){
      const frame=await f.session.update({revision:f.frames.length+1,source:text,mainFile:path,assets});
      assert.ok(frame,f.errors[0]?.message);
      assert.equal(frame.pages.size,2);
      const rows=nativeRows(frame);
      assert.equal(rows.length,1);
      assert.equal(rows[0].page,2);
      assert.equal(rows[0].cells.at(-1).to,text.length);
    }
  }finally{await f.session.close();await host?.close();}
});

test('a trusted open stages image bytes once, then updates only the main buffer and binds native source spans',async()=>{
  const img=new Blob([Uint8Array.of(255,216,255)]);
  const assets=new Map([['images/例.jpg',img]]);
  const f=fixture({native_tex_update:()=>ack(4)});
  const first=await f.session.update({...source(20),assets});
  assert.deepEqual(f.calls[0],{cmd:'native_tex_open',args:{
    windowOwner:'123',language:'zh',xeLayout:false,mainFile:'main.tex',spanPaths:['main.tex'],
    source:'Revision 20',files:[{path:'images/例.jpg',bytes:[255,216,255]}],
  }});
  assert.equal(first.sourceRevision,1);
  assert.equal(first.revision,20);
  assert.deepEqual(first.sourceSpans,[{id:1}]);
  const update=f.session.update({...source(21),assets});
  assert.equal(f.session.current,null);
  assert.equal(first.isCurrent(),false);
  await assert.rejects(f.session.exportPdf(20),{code:'revision_mismatch'});
  f.push(layout(9),'old-session');
  await new Promise(resolve=>setImmediate(resolve));
  f.push(paragraph(4));
  assert.equal(f.warm[0].layout,first.event);
  assert.equal(f.warm[0].isCurrent(),true);
  await assert.rejects(f.warm[0].getPdf(),{code:'revision_mismatch'});
  f.push(layout(4));
  assert.equal((await update).revision,21);
  assert.equal(f.warm[0].isCurrent(),false);
  assert.equal(f.calls.find(c=>c.cmd==='native_tex_update').args.files,undefined);
  assert.equal(f.calls.find(c=>c.cmd==='native_tex_update').args.language,'zh');
  assert.equal(f.calls.filter(c=>c.cmd==='native_tex_open').length,1);
  assert.deepEqual(await f.session.exportPdf(21),pdf);
  assert.equal(f.calls.at(-1).args.sourceRevision,4);
  await f.session.close();
  assert.equal(f.removed,true);
});

test('a burst coalesces while native work runs; a skipped frame is still the next page-delta base',async()=>{
  const entered=deferred(),pending=deferred();
  const f=fixture({
    native_tex_update:async args=>{
      if(args.source===source(2).source){entered.resolve();return pending.promise;}
      // The desktop event can arrive before its own acknowledgement.
      f.push(layout(3,3,{pages_total:2,pages_changed:[page(2)]}));
      return ack(3);
    }
  });
  await f.session.update(source(1));
  const second=f.session.update(source(2));await entered.promise;
  const skipped=f.session.update(source(3)),latest=f.session.update(source(4));
  assert.equal(await second,null);assert.equal(await skipped,null);
  const changed={...page(1),ink:'retained'};
  f.push(layout(2,2,{pages_total:2,pages_changed:[changed,page(2)]}));
  pending.resolve(ack(2));
  assert.equal((await latest).pages.get(1).ink,'retained');
  assert.deepEqual(f.frames.map(x=>x.revision),[1,4]);
  assert.deepEqual(f.calls.filter(c=>c.cmd==='native_tex_update').map(c=>c.args.source),['Revision 2','Revision 4']);
  assert.equal(await f.session.update(source(2)),null);
  assert.equal(f.session.current.revision,4);
  await f.session.close();
});

test('a rejected update preserves queued page deltas without publishing the old layout',async()=>{
  const f=fixture({
    native_tex_poll:()=>[layout(1,1,{convergence:{state:'Converging'},pages_total:2,
      pages_changed:[{...page(1),ink:'a'},{...page(2),ink:'old'}]})],
    native_tex_update:({source:text})=>{
      if(text===source(2).source){
        f.push(layout(1,2,{pages_total:2,pages_changed:[{...page(2),ink:'updated'}]}));
        throw {code:'project_limit'};
      }
      f.push(layout(2,3,{pages_total:2,pages_changed:[{...page(1),ink:'new'}]}));
      return ack(2);
    },
  });
  const initial=f.session.update(source(1));
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(await f.session.update(source(2)),null);
  assert.equal(await initial,null);
  assert.deepEqual(f.errors.map(e=>e.code),['project_limit']);
  assert.equal(f.session.current,null);
  await assert.rejects(f.session.exportPdf(1),{code:'revision_mismatch'});
  const next=await f.session.update(source(3));
  assert.deepEqual([...next.pages.values()].map(p=>p.ink),['new','updated']);
  assert.deepEqual(f.frames.map(frame=>frame.revision),[3]);
  await f.session.close();
});

test('failed, partial, out-of-order and wrong-session frames do not authorize exports',async()=>{
  const f=fixture({native_tex_poll:()=>[
    {...layout(1,2,{compile:{state:'CompiledWithErrors'}}),lineaeSequence:2},
    {event:'Diagnostics',items:[{severity:'error',message:'Missing brace'}],lineaeSequence:1}
  ],native_tex_update:()=>ack(2)});
  assert.equal(await f.session.update(source(1)),null);
  assert.equal(f.errors[0].message,'Missing brace');
  assert.equal(f.frames.length,0);
  await assert.rejects(f.session.exportPdf(1),{code:'revision_mismatch'});
  const latest=f.session.update(source(2));
  await new Promise(resolve=>setImmediate(resolve));
  f.push({...layout(2,4,{convergence:{state:'Converging'}}),lineaeSequence:3});
  assert.equal(f.session.current,null);
  f.push({...layout(2,5),lineaeSequence:5});
  assert.equal(f.session.current,null);
  f.push({...layout(1,3),lineaeSequence:4});
  const frame=await latest;
  f.push(layout(2,2,{compile:{state:'Failed'}}));
  f.push(layout(15),'unknown');
  assert.equal(f.session.current,frame);
  assert.equal(f.errors.length,1);
  await f.session.close();
});

test('registered PDF reads bind both native stamps and cannot outlive the layout',async()=>{
  const delayed=deferred(),started=deferred();
  const f=fixture({
    native_tex_poll:()=>[layout(1,4,{pdf_fallback_registered:true})],
    native_tex_pdf:({layoutVersion})=>{
      if(layoutVersion===4)return pdf.buffer;
      started.resolve();
      return delayed.promise;
    },
  });
  const first=await f.session.update(source(27));
  assert.deepEqual(await first.getPdf(),{bytes:pdf,registered:true});
  assert.deepEqual(f.calls.at(-1),{cmd:'native_tex_pdf',args:{sessionId:'one',sourceRevision:1,layoutVersion:4}});
  assert.equal(first.pages.size,1);
  assert.deepEqual(await f.session.exportPdf(27),pdf);
  assert.equal(f.calls.at(-1).cmd,'native_tex_render_pdf');
  f.push(layout(1,5,{pdf_fallback_registered:true}));
  await assert.rejects(first.getPdf(),{code:'revision_mismatch'});
  const late=f.session.current.getPdf();
  await started.promise;
  f.push(layout(1,6));
  delayed.resolve(pdf);
  await assert.rejects(late,{code:'revision_mismatch'});
  assert.equal(f.calls.at(-1).cmd,'native_tex_pdf');
  await f.session.close();
});

test('expired or cropped captures use clean PDF without geometry or an untrusted path',async()=>{
  for(const cropped of [false,true]){
    const f=fixture({
      native_tex_poll:()=>[layout(1,5,{pdf_fallback_registered:true,pages_changed:[]})],
      native_tex_pdf:()=>{throw {code:'pdf_unavailable'};},
    });
    const frame=await f.session.update({revision:12,source:cropped?'\\documentclass{standalone}':'Body'});
    assert.equal(frame.pages.size,0);
    assert.deepEqual(await frame.getPdf(),{bytes:pdf,registered:false});
    assert.deepEqual(f.calls.at(-1),{cmd:'native_tex_render_pdf',args:{sessionId:'one',sourceRevision:1}});
    assert.equal(f.calls.some(c=>c.cmd==='native_tex_pdf'),!cropped);
    await f.session.close();
  }
});

test('incomplete pages invalidate the whole delta base until all geometry is supplied again',async()=>{
  const changes=[
    [{page:1},page(2)], [page(1)], [page(2)], [page(1),page(2)], [],
  ];
  let rev=1;
  const f=fixture({native_tex_update:()=>{
    ++rev;
    f.push(paragraph(rev));
    f.push(layout(rev,rev,{pages_total:2,pages_changed:changes[rev-2]}));
    return ack(rev);
  }});
  await f.session.update(source(1));
  for(const revision of [2,3,4,5,6]){
    const frame=await f.session.update(source(revision));
    assert.equal(frame.pages.size,revision<5?0:2);
    if(revision===2)f.push(layout(1,12,{pages_total:2,pages_changed:[page(1),page(2)]}));
    assert.deepEqual(await frame.getPdf(),{bytes:pdf,registered:false});
  }
  assert.deepEqual(f.warm.map(frame=>frame.revision),[2,6]);
  assert.deepEqual(f.errors,[]);
  await f.session.close();
});

test('invalid geometry, denied access and invalid clean PDFs do not authorize a presentation',async()=>{
  const invalid=fixture({native_tex_poll:()=>[layout(1,1,{pages_changed:[page(0)]})]});
  assert.equal(await invalid.session.update(source(1)),null);
  assert.equal(invalid.errors.length,1);
  await invalid.session.close();
  const f=fixture({
    native_tex_poll:()=>[layout(1,1,{pdf_fallback_registered:true})],
    native_tex_pdf:()=>{throw {code:'permission_denied'};},
    native_tex_render_pdf:()=>[1,2,3],
  });
  const frame=await f.session.update(source(20));
  await assert.rejects(frame.getPdf(),{code:'permission_denied'});
  assert.equal(f.calls.at(-1).cmd,'native_tex_pdf');
  f.push(layout(1,2));
  await assert.rejects(f.session.current.getPdf(),{code:'pdf'});
  await assert.rejects(f.session.exportPdf(20),{code:'pdf'});
  await f.session.close();
});

test('a registered PDF does not bypass compile or convergence checks or revive a failed delta',async()=>{
  const capture={pdf_fallback_registered:true,pages_changed:[]};
  const f=fixture({
    native_tex_poll:()=>[layout(1,1,{...capture,compile:{state:'CompiledWithErrors'}})],
    native_tex_update:()=>{
      f.push(layout(2,2,{...capture,convergence:{state:'Converging'}}));
      f.push(layout(2,3,capture));
      return ack(2);
    },
    native_tex_pdf:()=>pdf,
  });
  assert.equal(await f.session.update(source(1)),null);
  assert.deepEqual(f.errors.map(e=>e.code),['compile']);
  await assert.rejects(f.session.exportPdf(1),{code:'revision_mismatch'});
  const frame=await f.session.update(source(2));
  assert.deepEqual(f.frames.map(x=>x.layoutVersion),[3]);
  assert.equal(frame.pages.size,0);
  assert.deepEqual(await frame.getPdf(),{bytes:pdf,registered:true});
  await f.session.close();
  await assert.rejects(frame.getPdf(),{code:'revision_mismatch'});
});

test('dependency replacement rotates the session, resets deltas and drops old PDF bytes',async()=>{
  const exporting=deferred();
  const f=fixture({
    native_tex_render_pdf:()=>exporting.promise,
    native_tex_update:()=>ack(1,'replacement'),
  });
  await f.session.update(source(7));
  const save=f.session.exportPdf(7);
  const frame=await f.session.update({...source(8),assets:new Map([['img.png',new Blob(['abc'])]])});
  assert.equal(frame.sessionId,'replacement');
  assert.equal(frame.sourceRevision,1);
  exporting.resolve(pdf);
  await assert.rejects(save,{code:'revision_mismatch'});
  await f.session.close();await f.session.close();
  assert.deepEqual(f.calls.filter(c=>c.cmd==='native_tex_close').map(c=>c.args.sessionId),['replacement']);
});

test('declining native trust never retries on typing; closing during open releases a late session',async()=>{
  const refused=fixture({native_tex_open:()=>null});
  assert.equal(await refused.session.update(source(1)),null);
  assert.equal(await refused.session.update(source(2)),null);
  assert.equal(refused.calls.length,1);
  assert.deepEqual(refused.status.at(-1),['declined',1]);
  await refused.session.close();
  const start=deferred(),reply=deferred();
  const f=fixture({native_tex_open:()=>{start.resolve();return reply.promise;}});
  const request=f.session.update(source(3));await start.promise;
  const cleanup=f.session.close();reply.resolve(ack(1,'late'));
  assert.equal(await request,null);
  await cleanup;
  assert.equal(f.frames.length,0);
  assert.equal(f.calls.at(-1).args.sessionId,'late');
  assert.equal(f.calls.at(-1).cmd,'native_tex_close');
});

test('declining a scripted edit preserves the session for the next ordinary revision',async()=>{
  const f=fixture({native_tex_update:args=>{
    if(args.source.includes('\\directlua'))throw {code:'trust_declined',message:'Declined'};
    f.push(layout(2));return ack(2);
  }});
  try{
    assert.equal((await f.session.update(source(1))).sourceRevision,1);
    assert.equal(await f.session.update({source:'\\directlua{}',revision:2}),null);
    assert.equal(f.session.current,null);
    assert.equal((await f.session.update(source(3))).sourceRevision,2);
    assert.equal(f.calls.filter(c=>c.cmd==='native_tex_open').length,1);
  }finally{await f.session.close();}
});

test('large packets assemble atomically and release their native storage',async()=>{
  const data=new TextEncoder().encode(JSON.stringify({...page(1),ink:'字'}));
  const f=fixture({
    native_tex_poll:()=>[{...layout(1),pages_changed:[],lineaeSequence:1,lineaePageGroups:[data.length]}],
    native_tex_layout_chunk:({offset})=>data.slice(offset,offset+3),native_tex_release_layout:()=>{},
  });
  const frame=await f.session.update(source(1));
  assert.equal(frame.pages.get(1).ink,'字');
  assert.equal(f.calls.at(-1).cmd,'native_tex_release_layout');
  await f.session.close();
});

test('invalid asset paths fail before opening native compilation; browser-only mode stays unavailable',async()=>{
  const f=fixture();
  assert.equal(await f.session.update({...source(1),assets:new Map([['../file.tex',new Blob()]])}),null);
  assert.equal(f.calls.length,0);
  assert.equal(f.errors.length,1);
  await f.session.close();
  const browser=createNativeSession();
  assert.equal(browser.available,false);
  assert.equal(await browser.update(source(1)),null);
  await browser.close();
});

test('an injected host streams a warm paragraph before convergence and only then exports',async()=>{
  const warm=deferred();
  let post,closed=0;
  const host={
    update:async source=>({source,revision:1,events:[layout(1)],spans:[]}),
    edit:async(source,{onEvent})=>{
      post=onEvent;
      return {source,revision:2,events:[paragraph(2)],spans:[{id:11}]};
    },
    exportPdf:async rev=>{assert.equal(rev,2);return pdf;},
    close:async()=>closed++,
  };
  const api=createNativeSession({invoke:nativeHostInvoke(host),onWarm:warm.resolve});
  await api.update(source(10));
  const result=api.update(source(11));
  const early=await warm.promise;
  assert.equal(early.revision,11);
  assert.equal(early.sourceSpans[0].id,11);
  assert.equal(api.current,null);
  await assert.rejects(api.exportPdf(11),{code:'revision_mismatch'});
  post(layout(2,2,{pdf_fallback_registered:true}));
  assert.equal((await result).revision,11);
  assert.deepEqual(await api.current.getPdf(),{bytes:pdf,registered:false});
  assert.deepEqual(await api.exportPdf(11),pdf);
  await api.close();
  assert.equal(closed,1);
});

test('the streaming host returns only the requested staged TeX paths and keeps the entry as the edit buffer',
  {skip:!process.env.LINEAE_RTEX_PATH,timeout:90000},async()=>{
  const {startRtex}=await import('../scripts/folio-rtex-host.mjs');
  const source='\\documentclass{article}\n\\begin{document}\nHead.\n\n\\input{a/body}\n\n\\newpage\\input{b/body}\n\\end{document}';
  const a='a/body.tex',b='b/body.tex',mainFile='main.tex';
  const files=new Map([[a,'Same text.'],[b,'Same text.']]);
  const host=await startRtex({source,files,mainFile});
  try{
    const invoke=nativeHostInvoke(host);
    const one=await invoke('native_tex_open',{source,mainFile,spanPaths:[b]});
    assert.deepEqual(Object.keys(one.sourceSpans),[b]);
    assert.ok(one.sourceSpans[b].length);
    const two=await invoke('native_tex_update',{source:source.replace('Head','Revised'),spanPaths:[a,b]});
    assert.ok(two.sourceRevision>one.sourceRevision);
    assert.deepEqual(Object.keys(two.sourceSpans),[a,b]);
    assert.ok(two.sourceSpans[a].length&&two.sourceSpans[b].length);
    await assert.rejects(invoke('native_tex_update',{source,spanPaths:['../bad.tex']}),/relative project path/);
    await assert.rejects(invoke('native_tex_update',{source,spanPaths:['absent.tex']}),/not staged/);
  }finally{await host.close();}
});
