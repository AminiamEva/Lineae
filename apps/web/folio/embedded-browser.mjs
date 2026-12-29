// npm run build:folio && node apps/web/folio/embedded-browser.mjs [--native]
// The host owns only controls. Accept native input from this fixed fixture only.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {chromium} from 'playwright';
import {nativeHostInvoke} from './native-session.mjs';
import {selectionStyle} from './controls.mjs';
import {parse} from './parse.mjs';
import {startRtex} from '../../../scripts/folio-rtex-host.mjs';

const native=process.argv.includes('--native');
const [chapter,quote]=parse('\\chapter{Introduction}\n\n\\begin{quote}\\fbox{Example}\\end{quote}').blocks;
assert.equal(selectionStyle(chapter,null,[]).style,'chapter');
const boxed=selectionStyle(quote,quote.runs[0],[]);
assert.ok(boxed.quote&&boxed.box&&!boxed.center);
const original=['\\documentclass{article}','\\usepackage{amsmath}','\\begin{document}',
  'Hello there.','','Next line.','\\end{document}',''].join('\r\n');
const server=spawn(process.execPath,['scripts/serve.mjs','apps/web','0'],{
  windowsHide:true,stdio:['ignore','pipe','inherit']});
let browser,host,invoke;
try{
  const url=(await once(server.stdout,'data'))[0].toString().match(/http:\/\/127\.0\.0\.1:\d+\//)[0];
  browser=await chromium.launch();
  const page=await browser.newPage({viewport:{width:1280,height:820}});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(8000);
  await page.exposeFunction('dispatch',async(cmd,args)=>{
    if(cmd==='native_tex_open'){
      if(!native)return null;
      assert.equal(args.source,original);
      host=await startRtex({source:original});
      invoke=nativeHostInvoke(host);
    }
    const result=await invoke?.(cmd,args);
    if(result instanceof Uint8Array)return [...result];
    return result?.bytes instanceof Uint8Array?{...result,bytes:[...result.bytes]}:result;
  });
  await page.route(url+'frame-test',route=>route.fulfill({contentType:'text/html',body:
    '<html data-theme="light" style="margin:0"><body style="margin:0"><button>Formula</button></body></html>'}));
  await page.goto(url+'frame-test');
  await page.evaluate(source=>{
    const frame=document.createElement('iframe');
    frame.style='display:block;border:0;width:100%;height:740px';
    window.states=[];
    frame.folioHost={
      data:{name:'main.tex',language:'en',embedded:true,view:'split',zoom:105,source,assets:new Map()},
      runtime:{invoke:window.dispatch,windowOwner:'example'},
      ready(c){window.client=c;},
      state(s){states.push(s);window.latest=s;},
      sync(text){window.saved=text;return true;},
      async download(blob){window.exported=blob.size;}
    };
    const button=document.querySelector('button');
    button.onmousedown=e=>e.preventDefault();
    button.onclick=()=>client.command('formula','\\alpha');
    frame.src='/folio/index.html';
    document.body.append(frame);
  },original);
  await page.waitForFunction(()=>window.latest);
  const frame=page.frames().find(f=>f.url().endsWith('/folio/index.html'));
  const command=(key,value)=>page.evaluate(([k,v])=>client.command(k,v),[key,value]);
  const read=()=>page.evaluate(()=>window.saved);
  const state=()=>page.evaluate(()=>latest);
  const press=k=>page.keyboard.press(k);
  const settle=async()=>{
    if(native)await page.waitForFunction(()=>latest.canExport,null,{timeout:45000});
    assert.deepEqual(errors,[]);
  };
  const geometry=()=>frame.evaluate(()=>{
    const el=s=>document.querySelector(s);
    return {
      chrome:['header','#bar','footer','#codehead'].some(s=>!!el(s).getClientRects().length),
      theme:document.documentElement.dataset.theme,
      height:innerHeight,paper:el('#paper').clientHeight,source:el('#source').clientHeight,
      canvas:getComputedStyle(el('canvas')).backgroundColor,workspace:getComputedStyle(el('#paper')).backgroundColor,
    };
  });
  await settle();
  const light=await geometry();
  assert.equal(light.chrome,false);
  assert.equal(light.height,light.paper);
  assert.equal(light.height,light.source);
  assert.equal((await state()).view,'split');
  assert.equal((await state()).zoom,105);
  assert.equal((await state()).canExport,native);
  await command('pdf');
  assert.equal(await page.evaluate(()=>!!window.exported),native);
  await page.evaluate(()=>document.documentElement.dataset.theme='dark');
  await frame.waitForFunction(()=>document.documentElement.dataset.theme==='dark');
  const dark=await geometry();
  assert.equal(dark.canvas,light.canvas);
  assert.notEqual(dark.workspace,light.workspace);
  await command('mode','source');
  await command('find');
  await frame.locator('.cm-search').waitFor();
  await press('Escape');
  assert.equal((await state()).view,'source');
  await command('mode','paper');
  assert.equal((await geometry()).source,0);
  await command('zoom',260);
  assert.equal((await state()).zoom,260);
  await command('zoom',100);
  await command('marks');
  assert.equal((await state()).marks,true);
  const count=await page.evaluate(()=>states.length);
  await command('zoom',100);
  assert.equal(await page.evaluate(()=>states.length),count);
  await command('bold');
  assert.ok((await state()).bold);
  await command('bold');
  await command('center');
  assert.ok((await state()).center&&!(await state()).justify);
  await command('undo');
  assert.ok((await state()).justify&&!(await state()).center);
  assert.equal(await read(),original);
  const cdp=await page.context().newCDPSession(page);
  const preedit=text=>cdp.send('Input.imeSetComposition',{text,selectionStart:text.length,selectionEnd:text.length});
  await preedit('zhongwen');
  assert.equal((await state()).composing,true);
  assert.equal((await state()).canExport,false);
  assert.equal(await command('mode','source'),false);
  assert.equal(await page.evaluate(()=>client.finish()),false);
  await preedit('');
  assert.equal((await state()).composing,false);
  assert.equal((await state()).view,'paper');
  await page.keyboard.type('\\frac');
  const filter=frame.locator('.folio-math-menu input');
  assert.equal(await filter.inputValue(),'frac');
  const box=await filter.boundingBox(),windowBox=await page.locator('iframe').boundingBox();
  assert.ok(box.y>=windowBox.y&&box.y+box.height<=windowBox.y+windowBox.height);
  await press('Escape');
  await press('Shift+ArrowRight');
  await press('Shift+ArrowRight');
  await command('bold');
  assert.equal(await read(),original.replace('Hello','\\textbf{He}llo'));
  assert.ok((await state()).bold,'Forward selection reflects its applied mark');
  await command('undo');
  assert.equal(await read(),original);
  await press('ArrowLeft');
  await command('table',{rows:1,cols:1});
  assert.equal((await state()).rows,1);
  assert.equal((await state()).cols,1);
  await command('undo');
  await command('table',{rows:2,cols:4});
  const grid=await read();
  assert.ok(grid.includes('\\begin{tabular}{cccc}\r\n'));
  assert.equal((await state()).rows,2);
  assert.equal((await state()).cols,4);
  assert.ok((await state()).table&&(await state()).canUndo);
  await page.keyboard.type('A');
  await settle();
  await press('Tab');
  await page.keyboard.type('B');
  assert.ok((await read()).includes('A &B'));
  for(let i=0;i<3;i++)await command('undo');
  assert.equal(await read(),original);
  assert.ok((await state()).canRedo);
  await command('redo');
  assert.equal(await read(),grid);
  await command('undo');
  await command('formula','\\frac{\\placeholder{}}{\\placeholder{}}');
  await command('marks',false);
  assert.equal((await state()).marks,false);
  assert.equal((await state()).math,true);
  assert.equal((await state()).canExport,false);
  await page.locator('button').click();
  await press('Tab');
  await page.keyboard.type('2');
  await page.waitForFunction(()=>latest.canUndo&&latest.math);
  await command('undo');
  assert.ok((await state()).math);
  await page.waitForFunction(()=>latest.canRedo);
  await command('redo');
  await press('Control+Shift+j');
  assert.equal(await read(),original.replace('Hello','$\\frac{\\alpha}{2}$Hello'));
  await settle();
  await page.evaluate(()=>client.close());
  assert.deepEqual(errors,[]);
  console.log('Embedded Folio views, theme, PDF gating, tables and formula history passed',native?'rtex':'Draft');
}finally{
  await browser?.close();
  await host?.close();
  server.kill();
}
