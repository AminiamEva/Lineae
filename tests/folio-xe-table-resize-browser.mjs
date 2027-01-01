// npm run build:folio && node tests/folio-xe-table-resize-browser.mjs
import {once} from 'node:events';
import {spawn} from 'node:child_process';
import {chromium} from 'playwright';
import {createXeHost} from '../scripts/folio-xe-host.mjs';
import {xeProbe} from '../apps/web/folio/xe-source.mjs';
import assert from 'node:assert/strict';
const source=String.raw`\documentclass{article}
\usepackage{array}
\begin{document}
\begin{tabular}{|p{70pt}|p{50pt}|}\hline A & B\\\hline C & D\\\hline\end{tabular}
\end{document}`;
const host=createXeHost({trust:job=>job.source===source});
const server=spawn(process.execPath,['scripts/serve.mjs','apps/web','0'],{windowsHide:true,stdio:['ignore','pipe','inherit']});
const allowed=new Set([source,xeProbe(source)]);
function accept(text){
  if(!allowed.has(text)){
    const strip=text.replace(/>\{\\(?:centering|raggedright)\\arraybackslash\}/g,'')
      .replace(/\{\\renewcommand\{\\arraystretch\}\{[\d.]+\}\s*/g,'').replace(/\\end\{tabular\}\s*\}/,'\\end{tabular}')
      .replace(/\|(?:p\{\d+(?:\.\d+)?pt\}\|)+/,'|p{70pt}|p{50pt}|')
      .replace(/[&\s]|\\\\/g,'');
    assert.equal(strip,source.replace(/[&\s]|\\\\/g,''));
    allowed.add(text);
    allowed.add(xeProbe(text));
  }
}
let browser;
try{
  const url=(await once(server.stdout,'data'))[0].toString().match(/http:\/\/127\.0\.0\.1:\d+\//)[0];
  browser=await chromium.launch();
  const p=await browser.newPage({viewport:{width:1280,height:1024}});
  p.setDefaultTimeout(10000);
  const errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  await p.route(url+'fixture',r=>r.fulfill({contentType:'text/html',body:'<body style="margin:0"></body>'}));
  await p.exposeFunction('dispatch',async(cmd,args)=>{
    if(cmd==='native_tex_open'||cmd==='native_tex_update'){
      accept(args.source);
      assert.equal(args.mainFile,'main.tex');assert.equal(args.files.length,0);
    }
    const reply=await host.invoke(cmd,args);
    return reply instanceof Uint8Array?[...reply]:reply;
  });
  await p.goto(url+'fixture');
  await p.evaluate(source=>{
    const el=document.createElement('iframe');el.style='display:block;border:0;width:100%;height:100vh';
    el.folioHost={
      data:{source,engine:'xe',embedded:true,view:'paper',language:'en',name:'main.tex',zoom:95,assets:new Map()},
      runtime:{invoke:window.dispatch,windowOwner:'example'},
      ready(c){window.client=c;},state(s){window.latest=s;},sync(t){window.saved=t;return true;}
    };
    el.src='/folio/index.html?inspect';document.body.append(el);
  },source);
  await p.waitForFunction(()=>window.client);
  const f=p.frames().find(f=>f.url().endsWith('index.html?inspect'));
  const text=()=>f.evaluate(()=>folio.model.source);
  const ready=async()=>{
    await f.waitForFunction(()=>folio.layout.phase==='converged'&&folio.layout.revision===folio.model.revision||
      parent.latest?.phase==='error',null,{timeout:40000});
    assert.equal(await f.evaluate(()=>folio.layout.phase),'converged',await text());
    return text();
  };
  const hover=async()=>{
    const xy=await f.evaluate(()=>{
      const l=folio.layout.lines[0],rect=document.getElementById('stack').getBoundingClientRect();
      return [rect.x+(l.x+1)*folio.scale,rect.y+(l.y+l.height/2)*folio.scale];
    });
    await p.mouse.move(...xy);
    await f.locator('.table-column-resize').first().waitFor({state:'visible'});
  };
  const drag=async(corner,cancel=false)=>{
    await hover();
    const original=await text();
    const b=await f.locator(corner?'.table-resize-handle':'.table-column-resize').boundingBox();
    const x=b.x+b.width/2,y=b.y+b.height/2;
    await p.mouse.move(x,y);
    await p.mouse.down();
    await p.mouse.move(x+16,y+(corner?10:0),{steps:4});
    assert.equal(await text(),original);
    assert.equal(await f.locator('.table-resize-guide').count(),1);
    if(cancel)await p.keyboard.press('Escape');
    await p.mouse.up();
    return ready();
  };
  async function command(name){
    await p.evaluate(key=>client.command(key),name);
    return ready();
  }
  await ready();
  // Drag through the padding, far from all ordinary character stops.
  const points=await f.evaluate(()=>{
    const rect=document.getElementById('stack').getBoundingClientRect();
    return folio.layout.lines.map(l=>[rect.x+(l.x+35)*folio.scale,rect.y+l.base*folio.scale]);
  });
  const painted=()=>f.evaluate(()=>{
    const canvas=document.querySelector('#sheets canvas'),view=folio.layout.views[0];
    const ctx=canvas.getContext('2d');
    return folio.layout.lines.map(l=>{
      const pixel=ctx.getImageData((l.x+35-view.left)*canvas.width/view.width,l.base*canvas.height/view.height,1,1).data;
      return pixel[1]>pixel[0]+5;
    });
  });
  const clipboard=(type,plain)=>f.evaluate(({type,plain})=>{
    if(type!=='paste'||plain!==undefined)window.testData=new DataTransfer();
    if(plain!==undefined)testData.setData('text/plain',plain);
    document.getElementById('input').dispatchEvent(new ClipboardEvent(type,{clipboardData:testData,cancelable:true}));
    return testData.getData('text/plain');
  },{type,plain});
  await p.mouse.move(...points[2]);
  await p.mouse.down();
  await p.mouse.move(...points[0],{steps:5});
  await p.mouse.up();
  assert.equal(await clipboard('copy'),'A\nC');
  assert.deepEqual(await painted(),[true,false,true,false]);
  const cleared=source.replace(' A &','  &').replace(' C &','  &');
  for(const t of [cleared]){allowed.add(t);allowed.add(xeProbe(t));}
  await p.keyboard.press('Delete');
  assert.equal(await ready(),cleared);
  assert.equal(await command('undo'),source);
  assert.equal(await clipboard('copy'),'A\nC');
  assert.equal(await clipboard('cut'),'A\nC');
  assert.equal(await ready(),cleared);
  await clipboard('paste');
  assert.equal(await ready(),source);
  await p.mouse.click(...points[0]);
  await p.keyboard.press('Shift+ArrowDown');
  assert.equal(await clipboard('copy'),'A\nC');
  await p.keyboard.press('Shift+ArrowRight');
  assert.equal(await clipboard('copy'),'A\tB\nC\tD');
  await p.mouse.click(...points[0]);
  await p.keyboard.press('Tab');
  assert.equal(await clipboard('copy'),'B');
  await p.keyboard.press('Shift+Tab');
  assert.equal(await clipboard('copy'),'A');
  assert.equal(await drag(false,true),source);
  const resize=await drag(false);
  assert.match(resize,/arraybackslash/);
  assert.equal(await command('undo'),source);
  assert.equal(await command('redo'),resize);
  const size=await drag(true);
  assert.match(size,/arraystretch/);
  assert.equal(await command('undo'),resize);
  for(const key of ['columnLeft','column','rowAbove','row']){
    await hover();
    await f.locator('#table-tools [data-action="'+key+'"]').click();
    const inserted=await ready();
    assert.notEqual(inserted,resize,key);
    const shape=await f.evaluate(()=>folio.model.doc.blocks[0].rows.map(r=>r.length));
    assert.deepEqual(shape,key.startsWith('row')?[2,2,2]:[3,3]);
    if(key.startsWith('column')){
      const total=s=>Array.from(s.matchAll(/p\{([\d.]+)pt\}/g),m=>Number(m[1])).reduce((a,b)=>a+b,0);
      assert.ok(Math.abs(total(resize)-total(inserted)-12.4)<.003);
      assert.notEqual(await command('removeColumn'),inserted);
      assert.equal(await command('undo'),inserted);
    }
    assert.equal(await command('undo'),resize);
  }
  assert.equal(await command('undo'),source);
  assert.deepEqual(errors,[]);
  await p.evaluate(()=>client.close());
  console.log('Xe native table dividers, corner, cancellation, insertion, deletion and history passed.');
}finally{await browser?.close();server.kill();await host.close();}
