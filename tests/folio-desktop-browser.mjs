import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {chromium} from 'playwright';
import {nativeHostInvoke} from '../apps/web/folio/native-session.mjs';
import {startRtex} from '../scripts/folio-rtex-host.mjs';

// Test the packaged UI boundary with controlled, local example text only.
// This emulates IPC. With --native, layout, fonts and edits use real rtex.
const native=process.argv.includes('--native');
const server=spawn(process.execPath,['scripts/serve.mjs','apps/web','0'],{windowsHide:true,stdio:['ignore','pipe','inherit']});
let browser,host,dispatch;
try{
  const url=(await once(server.stdout,'data'))[0].toString().match(/http:\/\/127\.0\.0\.1:\d+\//)[0];
  browser=await chromium.launch({headless:true});
  const page=await browser.newPage({viewport:{width:1350,height:870},locale:'en-US'});
  page.setDefaultTimeout(15000);
  const errors=[],calls=[];
  page.on('pageerror',e=>{errors.push(String(e));console.error(e);});
  await page.exposeFunction('nativeInvoke',async(cmd,args)=>{
    calls.push(cmd);
    if(cmd==='native_tex_open'){
      if(!native)return null;
      assert.equal(args.windowOwner,'example');
      assert.equal(args.xeLayout,false);
      host=await startRtex({source:args.source,mainFile:args.mainFile,files:args.files});
      dispatch=nativeHostInvoke(host);
    }
    if(!dispatch)return;
    const reply=await dispatch(cmd,args);
    if(reply instanceof Uint8Array)return [...reply];
    if(reply?.bytes instanceof Uint8Array)return {...reply,bytes:[...reply.bytes]};
    return reply;
  });
  await page.addInitScript(()=>{
    window.__LINEAE_DESKTOP_ENGINE_TOGGLE__=true;
    window.__LINEAE_TEX_WINDOW__='example';
    window.__TAURI__={core:{invoke:(cmd,args)=>window.nativeInvoke(cmd,args)}};
    window.showSaveFilePicker=async()=>({
      name:'folio.tex',nativePath:'C:/fixture/folio.tex',readVersion:async()=>null,
      createWritable:async()=>({write:async data=>{window.saved=await new Blob([data]).text();},close:async()=>{}})
    });
  });
  await page.goto(url);
  const toggle=page.locator('#native-tex-toggle'),button=page.locator('#folio-toggle');
  await button.waitFor();
  assert.equal(await toggle.textContent(),'XeLaTeX');
  await button.click();
  const surface=page.frameLocator('#folio-workspace');
  const input=surface.locator('#input');
  await input.waitFor({state:'attached'});
  await surface.locator('canvas').first().waitFor();
  assert.equal(await surface.locator('#folio-engine').inputValue(),'folio');
  await input.focus();
  await page.keyboard.type('Paragraph');
  await page.keyboard.press('Enter');
  await page.keyboard.insertText('中文演示');
  const value=()=>surface.locator('#source .cm-content').textContent();
  assert.ok((await value()).includes('Paragraph'));
  assert.ok((await value()).includes('中文演示'));
  if(native)await surface.locator('#typesetter').getByText('LuaLaTeX',{exact:true}).or(surface.locator('#typesetter:text-is("LuaLaTeX")')).first().waitFor({timeout:65000});
  await page.keyboard.press('Control+s');
  await page.waitForFunction(()=>window.saved?.includes('中文演示'));
  const saved=await page.evaluate(()=>window.saved);
  assert.ok(saved.includes('Paragraph')&&!saved.includes('wave'));
  await page.screenshot({path:'test-results/folio-desktop.png'});
  await surface.locator('#folio-engine').focus();
  await page.keyboard.press('Home');
  await page.locator('#folio-workspace').waitFor({state:'detached'});
  const rich=page.locator('#editor .ProseMirror').first();
  assert.match(await rich.innerText(),/Paragraph[\s\S]*中文演示/);
  assert.equal(await toggle.textContent(),'XeLaTeX');
  await button.click();
  await surface.locator('canvas').first().waitFor();
  assert.ok((await value()).includes('中文演示'));
  await surface.locator('#folio-engine').focus();
  await page.keyboard.press('Home');
  await page.locator('#folio-workspace').waitFor({state:'detached'});
  assert.ok(calls.includes('native_tex_open'));
  assert.deepEqual(errors,[]);
  console.log('Folio desktop switch, edit, save and return passed',native?'rtex':'trust declined');
}finally{
  await browser?.close();
  await host?.close();
  server.kill();
}
