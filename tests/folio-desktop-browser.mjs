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
  const errors=[];
  let opened=false;
  page.on('pageerror',e=>{errors.push(String(e));console.error(e);});
  await page.exposeFunction('nativeInvoke',async(cmd,args)=>{
    if(cmd==='native_tex_open'){
      assert.equal(args.windowOwner,'example');
      assert.equal(args.xeLayout,false);
      opened=true;
      if(!native)return null;
      host=await startRtex({source:args.source,mainFile:args.mainFile,files:args.files});
      dispatch=nativeHostInvoke(host);
    }
    if(!dispatch)return;
    const reply=await dispatch(cmd,args);
    // Match Tauri's binary transport without sending millions of individual
    // number properties over the Playwright binding for CJK font files.
    if(reply instanceof Uint8Array)return {base64:Buffer.from(reply).toString('base64')};
    if(reply?.bytes instanceof Uint8Array)return {...reply,bytes:[...reply.bytes]};
    return reply;
  });
  await page.addInitScript(()=>{
    window.__LINEAE_DESKTOP_ENGINE_TOGGLE__=true;
    window.__LINEAE_TEX_WINDOW__='example';
    window.__TAURI__={core:{invoke:(cmd,args)=>{
      // This suite exercises the Lua precision path. Keep the ordinary
      // Lua editor parked until the final engine-switch refusal check.
      if(cmd==='native_tex_open'&&args.xeLayout===undefined){
        if(!window.declineLua)return Promise.resolve({sessionId:'regular',sourceRevision:1});
        window.luaRequested=true;
        return Promise.resolve(null);
      }
      if(args?.sessionId==='regular')return Promise.resolve(cmd==='native_tex_poll'?[]:undefined);
      return window.nativeInvoke(cmd,args).then(result=>result?.base64?Uint8Array.fromBase64(result.base64):result);
    }}};
    window.lineaeDesktop={
      isMac:false,windowControls:{isMaximized:async()=>false},
      setTitle:async()=>{},onMenuAction:async()=>{},onCloseRequested:async()=>{},
      onFinderOpen:async()=>{},takeFinderDocument:async()=>null,
    };
    window.showSaveFilePicker=async()=>({
      name:'folio.tex',nativePath:'C:/fixture/folio.tex',readVersion:async()=>null,
      createWritable:async()=>({write:async data=>{window.saved=await new Blob([data]).text();},close:async()=>{}})
    });
  });
  await page.goto(url);
  await page.locator('#start-page [data-start-action=blank-tile]').dblclick();
  const toggle=page.locator('#native-tex-toggle'),button=page.locator('#folio-toggle');
  await button.waitFor();
  assert.equal(await button.textContent(),'Precision');
  assert.equal(await toggle.textContent(),'XeLaTeX');
  await toggle.click();
  await page.locator('#native-tex-toggle[data-engine=lua]').waitFor();
  await button.click();
  const surface=page.frameLocator('#folio-workspace');
  const input=surface.locator('#input');
  await surface.locator('canvas').first().waitFor();
  assert.equal(await button.getAttribute('aria-pressed'),'true');
  assert.equal(await surface.locator('header:visible,#bar:visible,footer:visible').count(),0);
  assert.doesNotMatch(await page.locator('body').innerText(),/\bFolio\b/i);
  assert.doesNotMatch(await surface.locator('body').innerText(),/\bFolio\b/i);
  for(const selector of ['.desktop-titlebar','.floating-toolbar','.document-status','#document-zoom'])
    assert.ok(await page.locator(selector).isVisible(),selector);
  const frame=await page.locator('#folio-workspace').boundingBox();
  const ribbon=await page.locator('.floating-toolbar').boundingBox();
  const status=await page.locator('.document-status').boundingBox();
  assert.ok(frame.y>=ribbon.y+ribbon.height-1&&frame.y+frame.height<=status.y+1,'Folio stays between ribbon and status');
  const width=async()=>(await surface.locator('#stack').boundingBox()).width;
  const before=await width();
  await page.locator('.document-zoom button').last().click();
  assert.ok(await width()>before,'parent zoom changes the paper');
  await input.focus();
  await page.keyboard.type('Paragraph');
  await page.keyboard.press('Enter');
  await page.keyboard.insertText('中文演示');
  const value=()=>surface.locator('#source .cm-content').evaluate(el=>el.cmView.view.state.doc.toString());
  const plain=await value();
  assert.match(plain,/Paragraph[\s\S]*中文演示/);
  const bold=plain.replace('中文演示','中文\\textbf{演示}');
  await page.keyboard.press('Shift+ArrowLeft');
  await page.keyboard.press('Shift+ArrowLeft');
  for(const [action,expected] of [['B',bold],['↶',plain],['↷',bold]]){
    await page.locator('header [data-source-action="'+action+'"]:visible').click();
    assert.equal(await value(),expected,action);
  }
  const edited=bold.replace('Paragraph','Paragraph!');
  for(const mode of ['source','split','body']){
    const control=page.locator('[data-source-mode='+mode+']');
    await control.click();
    assert.equal(await control.getAttribute('aria-pressed'),'true');
    assert.equal(await surface.locator('#source').isVisible(),mode!=='body');
    assert.equal(await surface.locator('#paper').isVisible(),mode!=='source');
    if(mode==='source'){
      await surface.locator('#source .cm-line').filter({hasText:'Paragraph'}).click();
      await page.keyboard.press('End');
      await page.keyboard.type('!');
    }
    assert.equal(await value(),edited);
  }
  await page.frame({url:/\/folio\/index\.html/}).waitForFunction(
    label=>document.querySelector('#typesetter').textContent===label,native?'LuaLaTeX':'Draft',{timeout:65000});
  assert.ok(opened);
  await input.focus();
  await page.keyboard.press('Control+s');
  await page.waitForFunction(()=>window.saved?.includes('中文'));
  const saved=await page.evaluate(()=>window.saved);
  assert.equal(saved,edited);
  assert.equal(await page.locator('.document-status .tex-foot:visible').count(),0,'parked source cursor stays hidden');
  assert.equal(await surface.locator('#message:visible').count(),0,'the shared status bar owns save confirmation');
  await page.screenshot({path:'test-results/folio-desktop.png'});
  await button.click();
  await page.locator('#folio-workspace').waitFor({state:'detached'});
  assert.equal(await button.getAttribute('aria-pressed'),'false');
  const rich=page.locator('#editor .ProseMirror').first();
  assert.match(await rich.innerText(),/Paragraph![\s\S]*中文演示/);
  assert.equal(await toggle.textContent(),'LuaLaTeX');
  await button.click();
  await surface.locator('canvas').first().waitFor();
  assert.equal(await value(),saved);
  await input.focus();
  await page.keyboard.press('Control+Home');
  await page.locator('[data-group=insert]').click();
  await page.locator('[data-source-action="▦"]:visible').click();
  await page.locator('.table-size-grid [data-rows="2"][data-cols="3"]').click();
  assert.match(await value(),/\\begin\{tabular\}\{lll\}/);
  await page.locator('[data-group=table]').click();
  await page.locator('[data-source-action="＋ Row"]:visible').click();
  assert.equal((await value()).match(/&/g).length,6);
  await page.locator('[data-group=math]').click();
  await page.locator('[data-shortcut="math.frac"]').click();
  await page.keyboard.type('3');
  await page.keyboard.press('Tab');
  await page.keyboard.type('2');
  await page.keyboard.press('Enter');
  assert.match(await value(),/\$\\frac32\$\s*&/);
  await toggle.click();
  await page.locator('#folio-workspace').waitFor({state:'detached'});
  assert.equal(await toggle.textContent(),'XeLaTeX');
  await page.evaluate(()=>{window.declineLua=true;});
  await toggle.click();
  await page.waitForFunction(()=>window.luaRequested);
  await page.locator('#native-tex-toggle[data-engine=xe]').waitFor();
  assert.deepEqual(errors,[]);
  console.log('Folio desktop switch, edit, save and return passed',native?'rtex':'trust declined');
}finally{
  await browser?.close();
  await host?.close();
  server.kill();
}
