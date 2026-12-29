// Run after build:folio. Replay the desktop XeTeX paragraph driver for a
// fixed pair of inputs. No user text, assets or fonts are accepted here.
import assert from 'node:assert/strict';
import {spawn,execFileSync} from 'node:child_process';
import {once} from 'node:events';
import {readFile,writeFile,mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {chromium} from 'playwright';
import {xeProbe} from '../apps/web/folio/xe-source.mjs';
import {createXeHost} from '../scripts/folio-xe-host.mjs';

const preamble=String.raw`\documentclass[a4paper]{article}
\usepackage[margin=2.2cm]{geometry}
\begin{document}`;
const body=['First paragraph has a few words.','Second paragraph does not change.','Last paragraph stays here.'];
const source=preamble+'\n'+body.join('\n\n')+'\n\\end{document}';
const edit=source.replace('First','XFirst');
const fixture=new Map();
const driver=(await readFile('apps/desktop/src-tauri/src/tex_session/xe_resident.rs','utf8'))
  .match(/const DRIVER: &str = r"([^"]+)";/)[1];
const cwd=await mkdtemp(join(tmpdir(),'lineae-xe-spacing-'));
const host=createXeHost({trust:job=>job.source===source});
const server=spawn(process.execPath,['scripts/serve.mjs','apps/web','0'],{windowsHide:true,stdio:['ignore','pipe','inherit']});
let browser;
try{
  const url=(await once(server.stdout,'data'))[0].toString().match(/http:\/\/127\.0\.0\.1:\d+\//)[0];
  const font=await readFile(execFileSync('kpsewhich',['lmroman10-regular.otf'],{encoding:'utf8',windowsHide:true}).trim());
  const allowed=new Set();
  for(const text of [source,edit]){
    const probe=xeProbe(text);
    allowed.add(text);allowed.add(probe);
    const pair=[];
    for(const [i,value] of [text,probe].entries()){
      const paragraphs=value.split('\\begin{document}')[1].split('\\end{document}')[0].trim().split('\n\n');
      const input=paragraphs.map((p,j)=>'\\LineaePara{'+(i?'p':'c')+j+'}{'+p+'}').join('\n');
      await writeFile(join(cwd,'part-1.tex'),(i?'\\LineaeObservedtrue\n':'')+input);
      await writeFile(join(cwd,'main.tex'),preamble+'\n\\def\\LineaeZeros{'+('0'.repeat(1024))+'}\n'+driver);
      execFileSync('xelatex',['-no-pdf','-interaction=scrollmode','-halt-on-error','-no-shell-escape','-no-parse-first-line','./main.tex'],
        {cwd,input:'1\n0\n',windowsHide:true,timeout:30000});
      const bytes=await readFile(join(cwd,'main.xdv'));
      const last=bytes.lastIndexOf(249,bytes.length-10);
      const post=bytes.readUInt32BE(last+1),dummy=bytes.readUInt32BE(post+1);
      const page=bytes.readUInt32BE(dummy+41);
      assert.equal(bytes[page],139);assert.equal(bytes[dummy-1],140);
      pair.push(bytes.subarray(page,dummy));
    }
    const header=Buffer.alloc(4);
    header.writeUInt32LE(pair[0].length);
    fixture.set(text,[...Buffer.concat([header,...pair])]);
  }
  browser=await chromium.launch();
  const page=await browser.newPage({viewport:{width:1120,height:965}});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.exposeFunction('dispatch',async(cmd,args)=>{
    if(cmd==='native_tex_open'||cmd==='native_tex_update'){
      assert.ok(allowed.has(args.source));
      assert.equal(args.files.length,0);
    }
    if(cmd==='native_tex_xe_page')return fixture.get(args.source);
    if(cmd==='native_tex_font'){
      assert.equal(args.key,'file:lmroman10-regular.otf#0');
      return [...font];
    }
    const result=await host.invoke(cmd,args);
    return result instanceof Uint8Array?[...result]:result;
  });
  await page.route(url+'fixture',route=>route.fulfill({contentType:'text/html',body:'<body style="margin:0"></body>'}));
  await page.goto(url+'fixture');
  await page.evaluate(source=>{
    const el=document.createElement('iframe');
    el.style='width:100%;height:940px;border:0';
    el.folioHost={
      data:{engine:'xe',source,name:'main.tex',embedded:true,language:'en',zoom:115,view:'paper',assets:new Map()},
      runtime:{xeLive:true,windowOwner:'test',async invoke(cmd,args){
        if(cmd==='native_tex_render_pdf'&&window.block)await new Promise(r=>window.resume=r);
        const data=await window.dispatch(cmd,args);
        if(cmd==='native_tex_xe_page'&&window.block)await new Promise(r=>window.showPage=r);
        return data;
      }},
      ready(client){window.client=client;},sync(){return true;},state(s){window.statusData=s;}
    };
    el.src='/folio/index.html?inspect';document.body.append(el);
  },source);
  await page.waitForFunction(()=>window.client);
  const frame=page.frames().at(-1);
  const ready=()=>frame.waitForFunction(()=>folio.layout.phase==='converged'&&folio.layout.revision===folio.model.revision);
  await ready();
  const at=await frame.evaluate(()=>{
    const {lines,views}=folio.layout;
    const canvas=document.querySelector('#sheets canvas'),stack=document.querySelector('#stack');
    const r=stack.getBoundingClientRect(),s=canvas.native.ratio;
    const ctx=canvas.getContext('2d');
    const x=Math.floor((lines[1].x-views[0].left-2)*s),y=Math.floor(lines[1].y*s);
    const w=Math.ceil((lines[1].width+4)*s),h=Math.floor((lines[2].base-lines[1].y+2)*s);
    const read=()=>ctx.getImageData(x,y,w,h).data;
    const original=read();
    const first=lines[0],firstY=Math.floor(first.y*s);
    const ink=()=>ctx.getImageData(x,firstY,w,Math.floor(first.height*s)).data;
    const originalFirst=ink();
    window.steps=[];
    window.observe=()=>{
      const {phase,lines,revision}=folio.layout;
      const name=phase+revision;
      const diff=read().reduce((n,v,i)=>n+Number(i%4===0&&v!==original[i]),0);
      const changed=ink().some((v,i)=>v!==originalFirst[i]);
      const last=steps.at(-1);
      const rect=stack.getBoundingClientRect(),row=lines[1];
      if(last?.name!==name||last.diff!==diff)steps.push({name,diff,changed,x:rect.x,y:rect.y,
        start:row?.x,base:row?.base,end:row&&row.x+row.width});
    };
    function check(){observe();window.job=requestAnimationFrame(check);}
    check();
    return [r.x+(lines[0].x+1)*folio.scale,r.y+lines[0].base*folio.scale];
  });
  await page.mouse.click(...at);
  await page.evaluate(()=>window.block=true);
  await page.keyboard.type('X');
  await page.waitForFunction(()=>window.showPage&&window.resume);
  await frame.evaluate(()=>observe());
  const suffix=await frame.evaluate(()=>{
    const tail=document.querySelector('.folio-input-context canvas');
    return tail&&[tail.textContent,tail.width,tail.height];
  });
  assert.equal(suffix?.[0],body[0]);
  assert.ok(suffix[1]>0&&suffix[2]>0);
  await page.evaluate(()=>window.showPage());
  await frame.waitForFunction(()=>folio.layout.live,null,{timeout:4000});
  await frame.evaluate(()=>observe());
  await page.evaluate(()=>{window.block=false;window.resume();});
  await ready();
  const states=await frame.evaluate(()=>{cancelAnimationFrame(job);observe();return steps;});
  console.log(states);
  assert.deepEqual(errors,[]);
  assert.equal(await frame.evaluate(()=>folio.model.source),edit);
  assert.ok(states.some(s=>s.name==='paragraph1'&&s.changed));
  assert.ok(states.at(-1).changed);
  assert.ok(states.every(s=>!s.diff&&s.x===states[0].x&&s.y===states[0].y));
  await page.evaluate(()=>client.close());
}finally{
  await browser?.close();server.kill();await host.close();
  await rm(cwd,{recursive:true,force:true});
}
