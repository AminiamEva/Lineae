import assert from 'node:assert/strict';
import test from 'node:test';
import {subscribe,unsubscribe} from 'node:diagnostics_channel';
import {spawnSync} from 'node:child_process';
import {mkdtemp,readdir,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createXeHost} from '../scripts/folio-xe-host.mjs';

const source='\\documentclass{article}\r\n\\begin{document}\r\nHello \\input{part}\r\n\\end{document}\r\n';
const part=text=>({path:'part.tex',bytes:Buffer.from(text)});
const fixture={source,xeLayout:true,files:[part('Alpha')]};

test('Xe test host enforces trust and complete, project-relative snapshots before compiling',async()=>{
  const blocked=createXeHost();
  assert.equal(await blocked.invoke('native_tex_open',fixture),null);
  await blocked.close();
  let approved=0;
  const {invoke,close}=createXeHost({trust:()=>++approved});
  try{
    const open=changes=>invoke('native_tex_open',{...fixture,...changes});
    await assert.rejects(open({xeLayout:false}),{code:'engine_mismatch'});
    await assert.rejects(open({source:'a\0b'}),{code:'invalid_source'});
    await assert.rejects(open({mainFile:'a.bin'}),{code:'project_main'});
    const invalid=[['../fake.tex'],['main.TEX'],['a/./b'],['lineae-build/main.pdf'],['foo','FOO/bar'],['A.tex','a.tex']];
    for(const paths of invalid){
      await assert.rejects(open({files:paths.map(path=>({path,bytes:[]}))}),{code:'project_path'});
    }
    assert.equal(approved,0);
    const first=await open({});
    const {sessionId}=first;
    await assert.rejects(invoke('native_tex_update',{sessionId,source}),{code:'project_main'});
    await assert.rejects(invoke('native_tex_update',{sessionId,mainFile:'other.tex',source,files:[]}),{code:'project_main'});
    const next=await invoke('native_tex_update',{sessionId,source,files:[part('Beta')]});
    assert.equal(next.sourceRevision,2);
    await assert.rejects(invoke('native_tex_render_pdf',first),{code:'revision_mismatch'});
    await invoke('native_tex_close',{sessionId});
    await assert.rejects(invoke('native_tex_render_pdf',{sessionId,sourceRevision:2}),{code:'stale_session'});
    assert.equal(approved,1);
  }finally{await close();}
});

test('closing during approval cannot revive the session',async()=>{
  let release,started;
  const pending=new Promise(resolve=>{started=resolve;});
  const {invoke,close}=createXeHost({trust:()=>new Promise(resolve=>{release=resolve;started();})});
  const opening=invoke('native_tex_open',fixture);
  await pending;
  await close();
  release(true);
  await assert.rejects(opening,{code:'revision_mismatch'});
});

const available=spawnSync('xelatex',['--version'],{windowsHide:true,stdio:'ignore'}).status===0&&
  !spawnSync('pdftotext',['-v'],{windowsHide:true,stdio:'ignore'}).error;

test('native XeLaTeX snapshot, dependency changes, error recovery and cancellation',{
  skip:!available&&'Requires XeLaTeX and pdftotext',
},async()=>{
  const dir=await mkdtemp(join(tmpdir(),'folio-xe-verify-'));
  const saved={TEMP:process.env.TEMP,TMP:process.env.TMP,TMPDIR:process.env.TMPDIR};
  for(const key in saved)process.env[key]=dir;
  const {invoke,close}=createXeHost({trust:job=>job.source===source});
  function text(pdf){
    const out=spawnSync('pdftotext',['-','-'],{windowsHide:true,input:pdf,encoding:'utf8'});
    assert.equal(out.status,0,out.stderr);
    return out.stdout.replace(/\s+/g,' ');
  }
  try{
    const first=await invoke('native_tex_open',fixture);
    const render=ack=>invoke('native_tex_render_pdf',{sessionId:first.sessionId,sourceRevision:ack.sourceRevision});
    const update=(files,buffer=source)=>invoke('native_tex_update',{sessionId:first.sessionId,source:buffer,files});
    const [a,b]=await Promise.all([render(first),render(first)]);
    assert.match(text(a),/Hello Alpha/);
    a.fill(0);
    assert.deepEqual(await render(first),b);
    const broken=await update([],source.replace('Hello','\\UndefinedNativeXeTest'));
    await assert.rejects(render(broken),{code:'xe_compile'});
    const next=await update([part('Beta')]);
    assert.match(text(await render(next)),/Hello Beta/);
    assert.deepEqual(await readdir(dir),[]);
    // Wait for the real process, not just the render promise, before closing.
    let started;
    const spawned=new Promise(resolve=>{started=resolve;});
    const track=({process})=>process.once('spawn',()=>started(process));
    subscribe('child_process',track);
    try{
      const flight=render(await update([part('Cancelled')]));
      const child=await Promise.race([spawned,flight.then(()=>assert.fail('Missing compiler process'))]);
      await Promise.all([assert.rejects(flight,{code:'revision_mismatch'}),close()]);
      assert.ok(child.exitCode!==null||child.signalCode!==null);
    }finally{unsubscribe('child_process',track);}
    assert.deepEqual(await readdir(dir),[]);
  }finally{
    await close();
    for(const [key,value] of Object.entries(saved)){
      if(value===undefined)delete process.env[key];
      else process.env[key]=value;
    }
    await rm(dir,{recursive:true,force:true});
  }
});
