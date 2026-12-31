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

test('an interrupted pass can identify the next paragraph context but never becomes editable',async()=>{
  const f=fixture({native_tex_update:()=>ack(4)});
  const first=await f.session.update(source(1));
  const pending=f.session.update(source(4));
  await new Promise(resolve=>setImmediate(resolve));
  const interrupted=layout(2,3,{convergence:{state:'Stale'}});
  f.push(interrupted);
  f.push(paragraph(4));
  const [live]=f.warm;
  assert.equal(live.layout,first.event);
  assert.equal(live.previewBase.layout,interrupted);
  assert.equal(f.frames.length,1);
  assert.equal(live.isCurrent(),true);
  await assert.rejects(live.getPdf(),{code:'revision_mismatch'});
  f.push(layout(3,4,{convergence:{state:'Stale'}}));
  assert.equal(live.isCurrent(),false);
  f.push(layout(4,5));
  assert.equal((await pending).previewBase,null);
  assert.equal(f.frames.length,2);
  await f.session.close();
});

test('only a successful registered opening pass primes fonts without publishing page addresses',async()=>{
  const prepared=[];
  const pass=extra=>layout(1,1,{convergence:{state:'Converging'},...extra});
  const f=fixture({native_tex_poll:()=>[pass({}),pass({pdf_fallback_registered:true}),layout(1,2)],
    native_tex_font:args=>args.key},{onPrepare:data=>prepared.push(data)});
  const final=await f.session.update(source(1));
  assert.equal(final.layoutVersion,2);
  assert.equal(f.frames.length,1);
  assert.equal(prepared.length,1);
  const [preload]=prepared;
  assert.equal(preload.pages.size,1);
  assert.equal(preload.getPdf,undefined);
  assert.equal(preload.source,undefined);
  assert.equal(await preload.getFont('known'),'known');
  assert.deepEqual(f.calls.at(-1).args,{sessionId:'one',key:'known'});
  await f.session.close();
});

test('the local launcher exposes versioned layout PDF bytes without exposing build paths',async()=>{
  const result=layout(1,7,{pdf_fallback:'private/build/bg/layout-7.pdf'});
  const bridge=nativeHostInvoke({
    open:async source=>({source,revision:1,spans:[],events:[result]}),
    layoutPdf:(rev,version)=>[rev,version],
  });
  await bridge('native_tex_open',{source:'text',mainFile:'main.tex'});
  const [event]=await bridge('native_tex_poll',{});
  assert.equal(event.pdf_fallback,undefined);
  assert.equal(event.pdf_fallback_registered,true);
  assert.deepEqual(await bridge('native_tex_pdf',{sourceRevision:1,layoutVersion:7}),[1,7]);
});

test('intermediate passes allow registered ink but cannot export or outlive a newer edit',async()=>{
  const passes=[],waiting=deferred();
  const pass=(rev,v)=>layout(rev,v,{convergence:{state:'Converging'},pdf_fallback_registered:true});
  const f=fixture({native_tex_poll:()=>[pass(1,1)],native_tex_update:()=>ack(2),
    native_tex_pdf:args=>args.layoutVersion===1?pdf:waiting.promise},
    {onIntermediate:frame=>passes.push(frame)});
  const opening=f.session.update(source(1));
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(passes.length,1);
  assert.equal(f.session.current,null);
  assert.deepEqual(await passes[0].getPdf(),{registered:true,bytes:pdf});
  await assert.rejects(f.session.exportPdf(1),{code:'revision_mismatch'});
  f.push(pass(1,2));
  assert.equal(passes[0].isCurrent(),false);
  const late=passes[1].getPdf();
  await new Promise(resolve=>setImmediate(resolve));
  const editing=f.session.update(source(2));
  waiting.resolve(pdf);
  await assert.rejects(late,{code:'revision_mismatch'});
  assert.equal(await opening,null);
  await new Promise(resolve=>setImmediate(resolve));
  f.push(layout(1,3));
  assert.equal(f.frames.length,0);
  f.push(pass(2,4));
  f.push(layout(2,5,{pages_changed:[]}));
  assert.equal((await editing).layoutVersion,5);
  assert.equal(passes[2].isCurrent(),false);
  assert.equal(f.frames.length,1);
  assert.ok(!f.calls.some(c=>c.cmd==='native_tex_render_pdf'));
  await f.session.close();
});

test('single-sheet previews may cover the document without committing a layout',async()=>{
  const batches=[];
  const f=fixture({native_tex_poll:()=>[layout(1,1)],native_tex_update:()=>ack(2)},
    {onPrefix:frame=>batches.push(frame)});
  await f.session.update(source(1));
  const pending=f.session.update(source(2));
  await new Promise(resolve=>setImmediate(resolve));
  const preview={event:'PagePreview',source_revision:2,placements:[]};
  f.push({...preview,pages_changed:[page(1),page(2)]});
  f.push({...preview,pages_changed:[page(1)]});
  assert.deepEqual(batches.map(frame=>frame.pages.size),[1]);
  assert.equal(f.session.current,null);
  await assert.rejects(f.session.exportPdf(2),{code:'revision_mismatch'});
  f.push(layout(2,2));
  assert.equal((await pending).layoutVersion,2);
  assert.equal(batches[0].isCurrent(),false);
  await f.session.close();
});

test('shipout batches use a private page map and never seed full pass deltas',async()=>{
  const batches=[];
  const original=Array.from({length:6},(_,i)=>page(i+1));
  const f=fixture({native_tex_poll:()=>[layout(1,1,{pages_total:6,pages_changed:original})],
    native_tex_update:()=>ack(2)},{onPrefix:frame=>batches.push(frame)});
  await f.session.update(source(1));
  const pending=f.session.update(source(2));
  await new Promise(resolve=>setImmediate(resolve));
  const batch=(revision,numbers)=>({event:'PagePreview',source_revision:revision,
    pages_changed:numbers.map(n=>({...page(n),exact:true})),placements:[]});
  f.push(batch(1,[1,2]));
  f.push(batch(2,[1,3]));
  f.push(batch(2,[1,2]));
  f.push(batch(2,[1,2]));
  f.push(batch(2,[3,4]));
  assert.deepEqual(batches.map(f=>f.pages.size),[2,4]);
  assert.ok(batches[1].isCurrent());
  assert.equal(f.session.current,null);
  f.push(layout(2,2,{pages_total:6,pages_changed:[]}));
  const final=await pending;
  assert.ok(!batches.some(b=>b.isCurrent()));
  assert.equal(final.pages.get(1),original[0]);
  f.push(batch(2,[1,2]));
  assert.equal(batches.length,2);
  await f.session.close();
});

test('editing a displayed intermediate pass retains its warm context without promoting it',async()=>{
  const passes=[];
  const f=fixture({native_tex_poll:()=>[layout(1,1,{convergence:{state:'Converging'}})],
    native_tex_update:()=>ack(2)},{onIntermediate:frame=>passes.push(frame)});
  const opening=f.session.update(source(1));
  await new Promise(resolve=>setImmediate(resolve));
  passes[0].displayed();
  const pending=f.session.update(source(2));
  assert.equal(await opening,null);
  await new Promise(resolve=>setImmediate(resolve));
  f.push(paragraph(2));
  assert.equal(f.warm[0].layout,passes[0].layout);
  assert.ok(f.warm[0].isCurrent());
  assert.equal(f.session.current,null);
  await assert.rejects(f.session.exportPdf(2),{code:'revision_mismatch'});
  f.push(layout(2,2));
  assert.equal((await pending).layoutVersion,2);
  assert.ok(!f.warm[0].isCurrent());
  await f.session.close();
});

test('Veil invalidates old PDFs immediately and dispatches just the latest continuation',async()=>{
  const sent=[];
  const f=fixture({native_tex_update:({source})=>{
    sent.push(source);
    const version=sent.length+1;
    f.push(layout(version));
    return ack(version);
  }});
  const edit=revision=>f.session.update({...source(revision),continuation:true});
  try{
    const initial=await f.session.update(source(1));
    const second=edit(2);
    assert.equal(initial.isCurrent(),false);
    await assert.rejects(f.session.exportPdf(1),{code:'revision_mismatch'});
    await new Promise(resolve=>setTimeout(resolve,10));
    assert.deepEqual(sent,[]);
    const latest=edit(3);
    assert.equal(await second,null);
    assert.equal((await latest).revision,3);
    assert.deepEqual(sent,['Revision 3']);
    const pending=edit(4);
    const immediate=f.session.update(source(5));
    assert.equal(await pending,null);
    assert.equal((await immediate).revision,5);
    assert.deepEqual(sent,['Revision 3','Revision 5']);
    const closing=edit(6);
    await f.session.close();
    assert.equal(await closing,null);
    assert.deepEqual(sent,['Revision 3','Revision 5']);
  }finally{await f.session.close();}
});

test('initial source progress belongs to the active revision and ends with layout',async()=>{
  const seen=[];
  const progress={event:'TypesetProgress',source_revision:1,page:2,line:13};
  const f=fixture({native_tex_poll:()=>[{...progress,source_revision:0},progress,layout(1)]},
    {onProgress:(page,line)=>seen.push([page,line])});
  await f.session.update(source(1));
  f.push({...progress,line:14});
  assert.deepEqual(seen,[[0,undefined],[2,13]]);
  f.session.close();
});
