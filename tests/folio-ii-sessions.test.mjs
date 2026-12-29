import test from 'node:test';
import assert from 'node:assert/strict';
import {createXeSession} from '../apps/web/folio/xe-session.mjs';
import {createNativeSession} from '../apps/web/folio/native-session.mjs';

const encode=s=>new TextEncoder().encode(s);
function host(engine,options={}){
  const calls=[],errors=[];
  let rev=0,notify;
  const session=engine({windowOwner:'paper',onError:e=>errors.push(e.code),
    async listen(_,f){notify=f;return ()=>{};},
    async invoke(cmd,args){
      if(cmd==='native_tex_close')return;
      if(cmd==='native_tex_render_pdf')return encode('%PDF-1.7\n'+rev);
      if(cmd==='native_tex_poll')return [];
      assert.ok(cmd==='native_tex_open'||cmd==='native_tex_update');
      calls.push(args);
      const r=++rev;
      if(engine===createNativeSession)setImmediate(()=>notify({payload:{sessionId:'one',event:{
        event:'LayoutUpdate',versions:{source_revision:r,layout_version:r},
        compile:{state:'Ok'},convergence:{state:'Converged'},pages_total:1,pages_changed:[{page:1,dl:{lines:[]}}],
      }}}));
      return {sourceRevision:r,sessionId:'one',sourceSpans:Object.fromEntries((args.spanPaths??[]).map(p=>[p,[r]]))};
    },...options});
  return {session,calls,errors};
}
const doc={source:'text',revision:1};

test('Lua stages immutable asset bytes at submission, not at the next microtask',async()=>{
  const {session,calls}=host(createNativeSession);
  const bytes=new Uint8Array([7,9]);
  const done=session.update({...doc,assets:new Map([['x.jpg',bytes]])});
  bytes[0]=8;
  try{
    assert.ok(await done);
    assert.deepEqual(calls[0].files[0].bytes,[7,9]);
  }finally{await session.close();}
});

test('Reusing a caller buffer after an in-place edit invalidates the old Lua sheet',async()=>{
  const {session,calls}=host(createNativeSession);
  const bytes=[1],assets=new Map([['fig.png',bytes]]);
  try{
    await session.update({...doc,assets});
    bytes[0]=2;
    await session.update({...doc,assets,revision:2});
    assert.deepEqual(calls.at(-1).files[0].bytes,[2]);
  }finally{await session.close();}
});

test('A valid raw ArrayBuffer attachment can enter an Xe snapshot',async()=>{
  const {session,calls}=host(createXeSession);
  try{
    const bytes=new Uint8Array([3,5]).buffer;
    assert.ok(await session.update({...doc,files:[{path:'image.png',bytes}]}));
    assert.deepEqual(calls[0].files[0].bytes,[3,5]);
  }finally{await session.close();}
});

test('Duplicate input paths are rejected before a snapshot drops a dependency',async()=>{
  for(const engine of [createXeSession,createNativeSession]){
    const {session,calls}=host(engine);
    try{
      const files=[1,2].map(x=>({path:'a.tex',bytes:[x]}));
      await assert.rejects(async()=>session.update({...doc,files}),{code:'project_path'});
      assert.equal(calls.length,0);
    }finally{await session.close();}
  }
});

test('Missing dependency signatures never authorize reuse of attached Lua files',async()=>{
  let epoch=0;
  const {session,calls}=host(createNativeSession,{attachedSnapshot:source=>({source,mainFile:'main.tex',
    files:[{path:'x.png',bytes:[++epoch]}]})});
  try{
    await session.update(doc);
    await session.update({...doc,revision:2});
    assert.deepEqual(calls.at(-1).files[0].bytes,[2]);
  }finally{await session.close();}
});

test('Requesting additional source span paths triggers new bindings for an unchanged manuscript',async()=>{
  const {session}=host(createNativeSession);
  try{
    const assets=new Map([['child.tex',new Blob(['X'])]]);
    await session.update({...doc,assets});
    const next=await session.update({...doc,assets,spanPaths:['main.tex','child.tex']});
    assert.deepEqual(next.spansByPath['child.tex'],[2]);
  }finally{await session.close();}
});

test('An updated host entry invalidates a cached layout even when the visible fragment is identical',async()=>{
  let n=0;
  const {session,calls}=host(createNativeSession,{attachedSnapshot:source=>({
    source:source+(++n),mainFile:'main.tex',dependencySignature:'',files:[]})});
  try{
    await session.update(doc);
    await session.update({...doc,revision:2});
    assert.equal(calls.at(-1).source,'text2');
  }finally{await session.close();}
});

test('An invalid framed observation does not suppress a valid clean Xe export',async()=>{
  const clean=encode('%PDF-1.7\nclean');
  const data=new Uint8Array(4+clean.length+4);
  new DataView(data.buffer).setUint32(0,clean.length,true);
  data.set(clean,4);
  const {session}=host(createXeSession,{projectSource:s=>s+' probe',async invoke(cmd){
    if(cmd==='native_tex_open')return {sourceRevision:1,sessionId:'one'};
    if(cmd==='native_tex_render_pdf')return data;
  }});
  try{
    const frame=await session.update(doc);
    assert.ok(frame);
    assert.equal(frame.observed,null);
    assert.deepEqual(await session.exportPdf(1),clean);
  }finally{await session.close();}
});

test('Incomplete surrogate pairs in chapter source never compile as replacement characters',async()=>{
  const entry={mainFile:'main.tex',path:'part.tex',source:'\\input{part}'};
  const {session,calls,errors}=host(createXeSession,{entry});
  try{
    assert.equal(await session.update({...doc,source:'\ud83d',mainFile:entry.path}),null);
    assert.deepEqual(errors,['invalid_source']);
    assert.equal(calls.length,0);
  }finally{await session.close();}
});
