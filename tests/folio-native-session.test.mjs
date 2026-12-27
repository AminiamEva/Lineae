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
  post(layout(2));
  assert.equal((await result).revision,11);
  assert.deepEqual(await api.exportPdf(11),pdf);
  await api.close();
  assert.equal(closed,1);
});
