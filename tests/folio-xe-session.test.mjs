import test from 'node:test';
import assert from 'node:assert/strict';
import {createXeSession,xePacket} from '../apps/web/folio/xe-session.mjs';
import {xeEntryProbe} from '../apps/web/folio/xe-source.mjs';
import {nativeAttachedSnapshot} from '../apps/web/src/typesetting/rtex/project-snapshot.mjs';

const pdf=text=>new TextEncoder().encode('%PDF-1.7\n'+text);
const projectSource=text=>'observed '+text;
const doc=(revision,source='Body '+revision,assets)=>({revision,source,assets});
function deferred(){
  let resolve;
  const promise=new Promise(done=>{resolve=done;});
  return {promise,resolve};
}
function fixture(options={},hooks={}){
  let stamp=0,source,main;
  const calls=[],frames=[],errors=[],status=[],renders=[];
  const session=createXeSession({
    windowOwner:'test',language:'zh',...options,
    onFrame:frame=>frames.push(frame),onError:(e,revision)=>errors.push([e.code,revision]),
    onStatus:state=>status.push(state),
    async invoke(cmd,args){
      calls.push({cmd,args});
      if(cmd==='native_tex_open'||cmd==='native_tex_update'){
        assert.ok(Array.isArray(args.files));
        if(cmd==='native_tex_open'){
          assert.equal(args.xeLayout,true);
          assert.equal(args.language,'zh');
          assert.equal(args.windowOwner,'test');
        }else{
          assert.equal(args.sessionId,'one');
          if(args.mainFile&&args.mainFile!==main)assert.ok(args.files.some(f=>f.path===args.mainFile));
        }
        source=args.source;
        main=args.mainFile??main;
        const response={sessionId:stamp?null:'one',sourceRevision:++stamp};
        return hooks.stage?hooks.stage(response,source):response;
      }
      if(cmd==='native_tex_render_pdf'){
        assert.equal(args.xeEditing,true);
        assert.equal(args.sessionId,'one');
        assert.equal(args.sourceRevision,stamp);
        renders.push(source);
        return hooks.render?hooks.render(source,stamp):pdf(source).buffer;
      }
      if(cmd==='native_tex_xe_cancel')return hooks.cancel?.(args);
      if(cmd==='native_tex_xe_page')return hooks.page(args);
      assert.equal(cmd,'native_tex_close');
      assert.equal(args.sessionId,'one');
      hooks.close?.();
    },
  });
  return {session,calls,frames,errors,status,renders,latest:()=>source};
}

test('Xe snapshots pair a clean export with a disposable projection and restore the authored source',async()=>{
  const f=fixture({projectSource});
  const source='汉字 $x$.\r\n% original\r\n';
  const assets=new Map([['fig.png',new Blob([Uint8Array.of(3,4)])]]);
  const a=await f.session.update(doc(8,source,assets));
  assert.ok(a.isCurrent());
  assert.equal(a.source,source);
  assert.equal(a.revision,8);
  assert.equal(a.sessionId,'one');
  assert.deepEqual(a.bytes,pdf(source));
  assert.deepEqual(a.observed,pdf(projectSource(source)));
  assert.equal(f.latest(),source);
  assert.equal(f.frames.length,1);
  for(const {args} of f.calls.filter(c=>c.cmd!=='native_tex_render_pdf'))
    assert.deepEqual(args.files,[{path:'fig.png',bytes:[3,4]}]);
  // PDF.js transfers its input. An export must remain usable and unannotated.
  structuredClone(a.bytes,{transfer:[a.bytes.buffer]});
  assert.deepEqual(await f.session.exportPdf(8),pdf(source));
  const b=f.session.update(doc(9,'Next',assets));
  assert.equal(f.session.current,null);
  assert.equal(a.isCurrent(),false);
  await assert.rejects(f.session.exportPdf(8),{code:'revision_mismatch'});
  assert.deepEqual((await b).bytes,pdf('Next'));
  assert.deepEqual(f.errors,[]);
  await f.session.close();
  await assert.rejects(f.session.exportPdf(9),{code:'revision_mismatch'});
});

test('one Xe request keeps the clean snapshot staged and exports only the clean part',async()=>{
  const f=fixture({projectSource},{render(source){
    if(source==='Broken')return [25,0,0,0,1];
    const clean=pdf(source),probe=source==='Plain'?[]:pdf(projectSource(source));
    const bytes=new Uint8Array(4+clean.length+probe.length);
    new DataView(bytes.buffer).setUint32(0,clean.length,true);
    bytes.set(clean,4);bytes.set(probe,4+clean.length);
    return bytes.buffer;
  }});
  const a=await f.session.update(doc(0,'A'));
  assert.equal(f.calls.length,2);
  assert.equal(f.calls[1].args.xeProbe,projectSource('A'));
  assert.deepEqual(a.observed,pdf(projectSource('A')));
  assert.deepEqual(await f.session.exportPdf(0),pdf('A'));
  const b=f.session.update(doc(1,'B'));
  assert.equal(a.isCurrent(),false);
  await assert.rejects(f.session.exportPdf(0),{code:'revision_mismatch'});
  const c=f.session.update(doc(2,'Plain'));
  assert.equal(await b,null);
  assert.equal((await c).observed,null);
  assert.deepEqual(f.renders,['A','Plain']);
  assert.equal(f.latest(),'Plain');
  assert.equal(await f.session.update(doc(3,'Broken')),null);
  assert.deepEqual(f.errors,[['protocol',3]]);
  const closing=f.session.update(doc(4,'D'));
  await f.session.close();
  assert.equal(await closing,null);
  assert.deepEqual(f.renders,['A','Plain','Broken']);
});

test('a project chapter is projected by full path without changing either sibling or entry',async()=>{
  const root='\\documentclass{article}\\begin{document}\\input{a/same}\\input{b/same}\\end{document}';
  const entry={mainFile:'root.tex',source:root,path:'b/same.tex'};
  const assets=new Map([['root.tex',new Blob([root])],['a/same.tex',new Blob(['Alpha'])]]);
  const f=fixture({entry,projectSource,xeLive:true},{render(){
    const clean=pdf('original'),observed=pdf('observation');
    return [clean.length,0,0,0,...clean,...observed];
  }});
  for(const [revision,text] of ['Alpha','Beta','Alpha'].entries()){
    const frame=await f.session.update({...doc(revision,text,assets),mainFile:entry.path});
    assert.equal(frame.source,text);
    assert.equal(frame.mainFile,'root.tex');
    assert.deepEqual(frame.observed,pdf('observation'));
    assert.deepEqual(await f.session.exportPdf(revision),pdf('original'));
    const args=f.calls.filter(c=>c.cmd==='native_tex_open'||c.cmd==='native_tex_update').at(-1).args;
    assert.equal(args.source,root);
    assert.deepEqual(args.files.map(file=>[file.path,Buffer.from(file.bytes).toString()]),
      [['a/same.tex','Alpha'],['b/same.tex',text]]);
  }
  assert.deepEqual(f.calls.filter(c=>c.cmd==='native_tex_render_pdf').map(c=>c.args.xeProbe),
    ['Alpha','Beta'].map(text=>({entrySource:xeEntryProbe(root),path:entry.path,source:projectSource(text)})));
  assert.ok(!f.calls.some(c=>c.cmd==='native_tex_xe_page'));
  assert.throws(()=>f.session.update({...doc(4),mainFile:'a/same.tex'}),{code:'project_main'});
  assert.deepEqual(f.errors,[]);
  await f.session.close();
});

test('a burst cancels one obsolete native pair without waiting for it or compiling intermediate edits',async()=>{
  const entered=deferred(),pending=deferred(),cancelled=[];
  const f=fixture({xeLive:true},{page:()=>[],cancel(args){
    cancelled.push(args);
    pending.resolve();
  },async render(source){
    if(source==='A'){entered.resolve();await pending.promise;throw Error('cancelled');}
    return pdf(source);
  }});
  const old=f.session.update(doc(42,'A'));
  await entered.promise;
  const middle=f.session.update(doc(43,'B'));
  const current=f.session.update(doc(44,'C'));
  assert.deepEqual(cancelled,[{sessionId:'one',sourceRevision:1}]);
  assert.equal(await old,null);
  assert.equal(await middle,null);
  assert.ok((await current).isCurrent());
  assert.deepEqual(f.renders,['A','C']);
  assert.deepEqual(f.frames.map(frame=>frame.source),['C']);
  assert.deepEqual(f.errors,[]);
  await f.session.close();
});

test('resident Xe edits get ahead of a blocked PDF without reviving an older edit or authorizing export',async()=>{
  const entered=deferred(),release=deferred(),started=deferred(),seen=[],warm=[];
  const f=fixture({xeLive:true,onWarm(frame){warm.push(frame);}},{async page(args){
    seen.push(args.source);
    if(args.source==='B'){started.resolve();await release.promise;}
    return Uint8Array.of(1,0,0,0,1,2);
  },async render(source){
    if(source==='A'){entered.resolve();await pending.promise;}
    return pdf(source);
  }});
  const pending=deferred();
  const first=f.session.update(doc(1,'A'));
  await entered.promise;
  const second=f.session.update(doc(2,'B'));
  await started.promise;
  const third=f.session.update(doc(3,'C'));
  const fourth=f.session.update(doc(4,'D'));
  release.resolve();
  await Promise.all([first,second,third]);
  await new Promise(done=>setImmediate(done));
  assert.deepEqual(seen,['A','B','D']);
  const live=warm.at(-1);
  assert.equal(live.source,'D');
  assert.ok(live.isCurrent());
  assert.equal(f.session.current,null);
  await assert.rejects(f.session.exportPdf(4),{code:'revision_mismatch'});
  pending.resolve();
  assert.ok(await fourth);
  assert.equal(live.isCurrent(),false);
  assert.deepEqual(await f.session.exportPdf(4),pdf('D'));
  await f.session.close();
});

test('resident failure leaves the PDF path intact, and assets never enter a resident engine',async()=>{
  const f=fixture({xeLive:true,onWarm(){assert.fail('No warm frame expected');}},
    {async page(){throw Error('Unsupported');}});
  assert.ok(await f.session.update(doc(1,'A')));
  assert.ok(await f.session.update(doc(2,'B',new Map([['figure.png',new Blob(['image'])]]))));
  assert.deepEqual(f.errors,[]);
  assert.equal(f.calls.filter(c=>c.cmd==='native_tex_xe_page').length,1);
  await f.session.close();
});

test('superseded clean and observed renders never publish, and a burst compiles only the newest queued edit',async()=>{
  for(const waitFor of ['A',projectSource('A')]){
    const entered=deferred(),pending=deferred();
    const f=fixture({projectSource},{render(source){
      if(source===waitFor){entered.resolve();return pending.promise;}
      return pdf(source);
    }});
    const a=f.session.update(doc(1,'A'));
    await entered.promise;
    const b=f.session.update(doc(2,'B')),c=f.session.update(doc(3,'C'));
    assert.equal(await a,null);
    assert.equal(await b,null);
    pending.resolve(pdf(waitFor));
    const current=await c;
    assert.equal(current.source,'C');
    assert.deepEqual(current.observed,pdf(projectSource('C')));
    assert.deepEqual(f.frames.map(frame=>frame.revision),[3]);
    assert.ok(!f.renders.some(text=>text.endsWith('B')));
    assert.equal(await f.session.update(doc(2)),null);
    assert.deepEqual(f.errors,[]);
    await f.session.close();
  }
});

test('undo rebinds exact cached PDFs within one trusted dependency snapshot only',async()=>{
  const f=fixture({projectSource});
  const a=new Map([['a.png',new Blob(['a'])]]);
  for(const [i,s] of ['A','B','A','B'].entries()){
    const frame=await f.session.update(doc(i,s,a));
    assert.equal(f.latest(),s);
    assert.deepEqual(frame.bytes,pdf(s));
    assert.deepEqual(frame.observed,pdf(projectSource(s)));
    assert.deepEqual(await f.session.exportPdf(i),pdf(s));
  }
  assert.equal(f.renders.length,4);
  a.set('a.png',new Blob(['b']));
  await f.session.update(doc(4,'B',a));
  assert.equal(f.renders.length,6);
  await f.session.update({...doc(5,'B',a),mainFile:'chapter.tex'});
  assert.equal(f.renders.length,8);
  assert.deepEqual(f.errors,[]);
  await f.session.close();
});

test('mutating the caller map and byte array after update cannot change submitted assets',async()=>{
  const f=fixture();
  const bytes=Uint8Array.of(12,13),assets=new Map([['pic.png',bytes]]);
  const promise=f.session.update(doc(0,'Source',assets));
  bytes[0]=33;
  assets.clear();
  assert.ok(await promise);
  assert.deepEqual(f.calls[0].args.files,[{path:'pic.png',bytes:[12,13]}]);
  await f.session.close();
});

test('frozen byte dependencies permit undo reuse and invalidate it on a byte change',async()=>{
  const f=fixture();
  const bytes=Uint8Array.of(10,20);
  const files=[{path:'test.png',bytes}];
  for(const [revision,source] of ['A','B','A','C','B'].entries())
    assert.ok(await f.session.update({revision,source,files}));
  assert.deepEqual(f.renders,['A','B','C','B']);
  bytes[1]=21;
  assert.ok(await f.session.update({revision:5,source:'B',files}));
  assert.deepEqual(f.renders,['A','B','C','B','B']);
  assert.deepEqual(f.calls.at(-2).args.files[0].bytes,[10,21]);
  await f.session.close();
});

test('attachments without a dependency signature cannot authorize reuse',async()=>{
  let i=0;
  const f=fixture({attachedSnapshot:()=>({mainFile:'main.tex',files:[{path:'image.png',bytes:[++i]}]})});
  await f.session.update(doc(0,'Body'));
  await f.session.update(doc(1,'Body'));
  assert.deepEqual(f.renders,['Body','Body']);
  assert.deepEqual(f.calls.at(-2).args.files[0].bytes,[2]);
  await f.session.close();
});

test('blank shipout and annotations stay out of the manuscript, including on undo',async()=>{
  const f=fixture({blankSource:text=>text||'strut',projectSource});
  for(const [revision,source] of ['','a',''].entries()){
    const frame=await f.session.update(doc(revision,source));
    assert.equal(frame.source,source);
    assert.deepEqual(frame.bytes,pdf(source||'strut'));
    assert.deepEqual(frame.observed,pdf(projectSource(source)));
    assert.deepEqual(await f.session.exportPdf(revision),pdf(source||'strut'));
  }
  assert.equal(f.renders.length,4);
  await f.session.close();
});

test('the observation pass stages only dependencies of the clean attached document',async()=>{
  const assets=new Map([['private.txt',new Blob(['private'])],['used.tex',new Blob(['visible'])]]);
  const f=fixture({
    attachedSnapshot:(source,files)=>nativeAttachedSnapshot(source,[...files],{engine:'xelatex'}),
    projectSource:source=>source+'\\input{private.txt}',
  });
  await f.session.update(doc(1,'\\input{used}',assets));
  await f.session.update(doc(2,'No references',assets));
  const submissions=f.calls.filter(c=>c.args.files).map(c=>c.args);
  for(const {source,files} of submissions)
    assert.deepEqual(files.map(file=>file.path),source.includes('used')?['used.tex']:[]);
  assert.deepEqual(f.errors,[]);
  await f.session.close();
});

test('invalid clean output disarms export; observation failure keeps only the clean PDF and a later edit recovers',async()=>{
  const f=fixture({projectSource},{render(source){
    if(source==='Bad')return [1,2,3];
    if(source===projectSource('Plain'))throw {code:'xe_compile'};
    return pdf(source);
  }});
  assert.equal(await f.session.update(doc(1,'Bad')),null);
  await assert.rejects(f.session.exportPdf(1),{code:'revision_mismatch'});
  const plain=await f.session.update(doc(2,'Plain'));
  assert.equal(plain.observed,null);
  assert.deepEqual(plain.bytes,pdf('Plain'));
  assert.equal(f.latest(),'Plain');
  assert.deepEqual(f.errors,[['pdf',1]]);
  const next=await f.session.update(doc(3,'OK'));
  assert.deepEqual(next.observed,pdf(projectSource('OK')));
  await f.session.close();
});

test('decline does not prompt on every edit; a pending open is released once on close',async()=>{
  const f=fixture({}, {stage:()=>null});
  assert.equal(await f.session.update(doc(1)),null);
  assert.equal(await f.session.update(doc(2)),null);
  assert.equal(f.calls.length,1);
  assert.equal(f.status.at(-1),'declined');
  await f.session.close();
  const started=deferred(),pending=deferred();
  const g=fixture({}, {stage(ack){started.resolve();return pending.promise.then(()=>ack);}});
  const update=g.session.update(doc(0));
  await started.promise;
  const close=g.session.close();
  assert.equal(await update,null);
  pending.resolve();
  await close;
  assert.deepEqual(g.calls.map(c=>c.cmd),['native_tex_open','native_tex_close']);
  assert.equal(g.frames.length,0);
});

test('oversized projects skip the resident job until a current PDF is within the page limit',async()=>{
  const pages=[];
  const f=fixture({xeLive:true},{page:({source})=>{pages.push(source);}});
  const large=await f.session.update(doc(1,'long'));
  large.pageCount(33);
  const shorter=await f.session.update(doc(2,'shorter'));
  shorter.pageCount(3);
  large.pageCount(33);
  await f.session.update(doc(3,'short'));
  await f.session.close();
  assert.deepEqual(pages,['long','short']);
  assert.deepEqual(f.renders,['long','shorter','short']);
});

test('Xe frame carries all pages or none and respects view offsets',()=>{
  const pair=Uint8Array.of(0,0,0,0,2,0,0,0, 2,0,0,0,1,0,0,0,10,11,12, 1,0,0,0,2,0,0,0,20,21,22);
  const padded=Uint8Array.of(91,...pair,92);
  const pages=xePacket(padded.subarray(1,-1));
  assert.deepEqual(pages.map(p=>[[...p.clean],[...p.probe]]),[[[10,11],[12]],[[20],[21,22]]]);
  for(let i=0;i<pair.length;i++)assert.equal(xePacket(pair.subarray(0,i)),undefined);
  assert.equal(xePacket(padded.subarray(1)),undefined);
  for(const position of [4,8,12,19,23]){
    const invalid=pair.slice();
    invalid[position]=0;
    assert.equal(xePacket(invalid),undefined);
  }
});
