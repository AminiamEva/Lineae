// Exercise the actual desktop host, independently of the compiler and page
// renderer. The child fixture reports the same states as a precision session.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {chromium} from 'playwright';

const server=spawn(process.execPath,['scripts/serve.mjs','apps/web','0'],{windowsHide:true,stdio:['ignore','pipe','inherit']});
let browser;
try{
  const url=(await once(server.stdout,'data'))[0].toString().match(/http:\/\/127\.0\.0\.1:\d+\//)[0];
  browser=await chromium.launch();
  const page=await browser.newPage({locale:'en-US'});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.setDefaultTimeout(8000);
  await page.addInitScript(()=>{
    window.__LINEAE_DESKTOP_ENGINE_TOGGLE__=true;
    window.__LINEAE_TEX_WINDOW__='fixture';
    window.__TAURI__={core:{invoke:async()=>null}};
  });
  await page.route(url+'folio/index.html',route=>route.fulfill({contentType:'text/html',body:
    '<script>window.folioLoaded=true;const host=frameElement.folioHost;'+
    'host.ready({finish:()=>true,close(){},command(key){window.lastCommand=key;}});</script>'}));
  await page.goto(url);
  const button=page.locator('#folio-toggle'),selector=page.locator('#native-tex-toggle');
  assert.equal(await selector.getAttribute('data-engine'),'xe');
  await button.click();
  const frame=page.locator('#folio-workspace');
  await page.waitForFunction(()=>document.querySelector('#folio-workspace')?.contentWindow.folioLoaded);
  const snapshot=await frame.evaluate(async frame=>{
    const {engine,attachedSnapshot}=frame.folioHost.data;
    const files=['local.sty','diagram.pdf','diagram.png','other.tex'].map(path=>[path,new Blob(['sample'])]);
    const tex='\\documentclass{article}\\usepackage{local}\\begin{document}\\includegraphics{diagram}\\end{document}';
    const result=await attachedSnapshot(tex,new Map(files));
    return [engine,result.files.map(file=>file.path)];
  });
  assert.deepEqual(snapshot,['xe',['diagram.pdf','local.sty']]);
  const control=page.locator('#folio-typeset');
  const state=(phase,status,native=true)=>frame.evaluate((frame,values)=>
    frame.folioHost.state({...values,view:'paper',page:1,pages:1}),{phase,status,native});
  await state('pending','Typesetting…');
  assert.ok(await control.isDisabled());
  await state('converged','XeLaTeX');
  assert.ok(await control.isHidden(),'the engine selector already identifies XeLaTeX');
  for(const native of [true,false]){
    await state('error','XeLaTeX unavailable',native);
    assert.equal(await control.textContent(),'Retry XeLaTeX');
    assert.equal(await control.getAttribute('aria-pressed'),null);
    await control.click();
    assert.equal(await frame.evaluate(el=>el.contentWindow.lastCommand),'typesetter');
    await frame.evaluate(el=>{el.contentWindow.lastCommand=null;});
  }
  await button.click();
  await frame.waitFor({state:'detached'});
  assert.equal(await selector.getAttribute('data-engine'),'xe');
  assert.deepEqual(errors,[]);
  console.log('Precision uses Xe resources and keeps recovery separate from Draft.');
}finally{
  await browser?.close();
  server.kill();
}
