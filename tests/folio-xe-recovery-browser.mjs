// Run after build and build:folio with a local XeLaTeX installation.
// Only two exact fixtures and their annotations reach the real compiler.
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {spawn} from 'node:child_process';
import {chromium} from 'playwright';
import {createXeHost} from '../scripts/folio-xe-host.mjs';
import {xeProbe} from '../apps/web/folio/xe-source.mjs';

const first=String.raw`\documentclass{article}
\usepackage{amsmath}
\usepackage[paperheight=11cm,paperwidth=13cm,margin=2cm]{geometry}
\pagestyle{headings}
\begin{document}
Hello $y$ today.

\newpage

Second page $x$. ${'These are words that flow from one page to another. '.repeat(20)}End.
\end{document}`;
const after=first.replace('Hello','JHello');
const host=createXeHost({trust:({source})=>source===first});
const fixtures=new Map();
const server=spawn(process.execPath,['scripts/serve.mjs','apps/web','0'],{windowsHide:true,stdio:['ignore','pipe','inherit']});
let browser;
try{
  const url=(await once(server.stdout,'data'))[0].toString().match(/http:\/\/127\.0\.0\.1:\d+\//)[0];
  let sessionId;
  for(const text of [first,after]){
    const probe=xeProbe(text);
    for(const source of [text,probe]){
      const result=await host.invoke(sessionId?'native_tex_update':'native_tex_open',
        {xeLayout:true,source,sessionId,files:[],mainFile:'main.tex'});
      sessionId??=result.sessionId;
      const bytes=await host.invoke('native_tex_render_pdf',{sessionId,sourceRevision:result.sourceRevision});
      fixtures.set(source,[...bytes]);
    }
  }
  await host.close();
  browser=await chromium.launch();
  const page=await browser.newPage({viewport:{width:1040,height:900}});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route(url+'fixture',route=>route.fulfill({contentType:'text/html',body:'<body style="margin:0"></body>'}));
  await page.goto(url+'fixture');
  await page.evaluate(({source,fixtures})=>{
    const el=document.createElement('iframe');
    el.style='display:block;border:0;width:100%;height:880px';
    const snapshots=new Map(fixtures);
    let stamp=0,text;
    window.saved=source;
    window.decline=true;
    el.folioHost={
      data:{source,engine:'xe',embedded:true,view:'paper',language:'en',name:'main.tex',zoom:95,assets:new Map()},
      runtime:{windowOwner:'fixture',async invoke(key,args){
        if(key==='native_tex_close')return;
        if(key==='native_tex_open'&&window.decline)return null;
        if(key==='native_tex_render_pdf'){
          if(window.pause)await new Promise(done=>window.release=done);
          const result=snapshots.get(text);
          if(!result)throw Object.assign(Error('Fixture failed'),{code:'xe_compile'});
          return Uint8Array.from(result);
        }
        text=args.source;
        return {sessionId:'fixture',sourceRevision:++stamp};
      }},
      ready(c){window.client=c;},state(s){window.latest=s;},
      sync(t){window.saved=t;return true;}
    };
    el.src='/folio/index.html?inspect';
    document.body.append(el);
  },{source:first,fixtures:[...fixtures]});
  await page.waitForFunction(()=>window.latest&&!latest.native);
  const frame=page.frames().find(f=>f.url().endsWith('index.html?inspect'));
  const ready=()=>frame.waitForFunction(()=>folio.layout.phase==='converged'&&folio.model.revision===folio.layout.revision);
  const click=async()=>{
    const [x,y]=await frame.evaluate(()=>{
      const c=folio.layout.lines[0].cells[0],r=document.getElementById('stack').getBoundingClientRect();
      return [r.x+(c.x+.2*c.width)*folio.scale,r.y+(c.y+.5*c.height)*folio.scale];
    });
    await page.mouse.click(x,y);
  };
  assert.equal(await frame.locator('#sheets canvas').count(),0);
  await page.evaluate(()=>{window.decline=false;client.command('typesetter');});
  await ready();
  const flow=await frame.evaluate(()=>{
    window.old=folio.layout.views;
    window.field=document.querySelector('math-field[data-native]');
    const {lines}=folio.layout;
    return {pages:[...new Set(lines.map(l=>l.page))],to:lines.at(-1).to,
      crossed:lines.at(-1).part===lines.find(l=>l.page===2)?.part};
  });
  assert.ok(flow.pages.length>=3&&flow.crossed);
  assert.equal(flow.to,first.indexOf('End.')+4);
  await click();
  await page.keyboard.type('J');
  await ready();
  assert.equal(await page.evaluate(()=>saved),after);
  assert.deepEqual(await frame.evaluate(()=>folio.layout.views.map((v,i)=>v===old[i])),flow.pages.map(p=>p!==1));
  assert.ok(await frame.evaluate(()=>field&&field===document.querySelector('math-field[data-native]')));
  await click();
  await page.evaluate(()=>window.pause=true);
  await page.keyboard.type('w');
  await page.waitForFunction(()=>window.release!==undefined);
  await page.keyboard.type('rong');
  await page.evaluate(()=>{window.pause=false;window.release();});
  await page.waitForFunction(()=>latest.phase==='error');
  assert.equal(await page.evaluate(()=>saved),after.replace('JHello','wrongJHello'));
  assert.equal(await page.evaluate(()=>latest.canExport),false);
  assert.ok(await frame.evaluate(()=>folio.layout.inputOnly&&folio.layout.views[1]===old[1]));
  await page.keyboard.press('Control+z');
  await ready();
  assert.equal(await page.evaluate(()=>saved),after);
  await click();
  await page.evaluate(()=>{window.pause=true;delete window.release;});
  await frame.evaluate(()=>{
    const at=folio.model.source.indexOf('$y$');
    folio.select({anchor:at,head:at+3});
  });
  await page.keyboard.press('Enter');
  await frame.locator('math-field[data-lineae-editing]').waitFor({timeout:4000});
  await page.keyboard.press('End');
  await page.keyboard.type('z');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Q');
  assert.equal(await page.evaluate(()=>saved),after.replace('$y$','$yz$Q'));
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await page.evaluate(()=>{window.pause=false;window.release?.();});
  await ready();
  await click();
  await page.evaluate(()=>{window.pause=true;delete window.release;});
  await page.keyboard.type('##');
  await frame.locator('math-field[data-lineae-editing]').waitFor({timeout:4000});
  await page.keyboard.type('a');
  await page.keyboard.press('Enter');
  assert.ok((await page.evaluate(()=>saved)).includes('\\[a\\]'));
  await page.evaluate(()=>{window.pause=false;window.release?.();});
  await page.evaluate(()=>client.close());
  assert.deepEqual(errors,[]);
  console.log('Xe Precision decline, retry, page reuse, delayed failure, undo and new display math passed.');
}finally{
  await browser?.close();
  await host.close();
  server.kill();
}
