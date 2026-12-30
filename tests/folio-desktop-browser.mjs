import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {chromium} from 'playwright';
import {nativeHostInvoke} from '../apps/web/folio/native-session.mjs';
import {startRtex} from '../scripts/folio-rtex-host.mjs';

// Test the packaged UI boundary with controlled, local example text only.
// This emulates IPC. With --native, layout, fonts and edits use real rtex.
const native=process.argv.includes('--native');
// Opt in with --native --long. Each character travels through the browser
// text input path. No preloaded body, document setter or paste.
async function continuousInput(page,surface){
  const k=page.keyboard;
  const read=()=>surface.locator('#source .cm-content').evaluate(el=>el.cmView.view.state.doc.toString());
  const body=src=>src.split('\\begin{document}')[1].split('\\end{document}')[0].trim();
  const frame=page.frame({url:/\/folio\/index\.html/});
  const settled=()=>frame.waitForFunction(()=>document.querySelector('#typesetter').textContent==='LuaLaTeX',null,{timeout:90000});
  await k.type('(1) ');await k.insertText('研究目的');await k.press('Enter');
  await k.insertText('研究结果');await k.press('Enter');await k.press('Enter');
  let expected=body(await read()).replace(/\\strut\{\}$/,'');
  assert.match(expected,/\\item 研究目的\s+\\item 研究结果/);
  const prose='本文讨论连续编辑时的排版问题。第一种方法把实验条件记录在表格里，根据测量结果，可以得到下面的关系。'+
    '这一段补充了公式中的变量和样本分布。分析误差时应当注意不同样本之间的联系。对于相同的输入，研究者还需要复核最后一页。';
  for(let i=0;i<100;i++){
    const sentence=(prose+prose).slice(i,i+100),times=[];
    for(const [j,char] of [...sentence].entries()){
      // The previous paragraphs have settled. An abandoned provisional
      // layout used to force two bounding-box reads per field on every key.
      if(i===99&&j===20)await frame.evaluate(()=>{
        const fields=[...document.querySelectorAll('math-field')];
        let reads=0;
        for(const field of fields){
          const measure=field.getBoundingClientRect.bind(field);
          field.getBoundingClientRect=()=>{reads++;return measure();};
        }
        window.finishProbe=()=>{
          for(const field of fields)delete field.getBoundingClientRect;
          return {count:fields.length,reads};
        };
      });
      if(i===99&&j===50){
        const {count,reads}=await frame.evaluate(()=>window.finishProbe());
        console.log('30 prose characters, existing formulas',count,'geometry reads',reads);
        assert.ok(count>0&&reads<count*30,'unchanged formulas remeasured on every key');
      }
      if(j===55){
        await k.press('#');
        if(i%4===0){
          await k.type('\\frac');await k.press('Enter');await k.type('1');await k.press('Tab');await k.type('2');
          expected+='$\\frac12$';
        }else{
          await k.type('x+'+(i+1));expected+='$x+'+(i+1)+'$';
        }
        await k.press('Control+Shift+j');
      }
      const start=performance.now();
      await k.insertText(char);times.push(performance.now()-start);
      expected+=char;
    }
    const source=await read();
    assert.equal(body(source),expected);
    if(i===9||i===99){
      await k.press('Enter');await k.press('Control+z');assert.equal(await read(),source);
      await k.press('Control+Shift+z');assert.notEqual(await read(),source);
      await k.press('Control+z');assert.equal(await read(),source);
      await k.press('Control+s');await page.waitForFunction(s=>window.saved===s,source);
      await settled();
      assert.equal(await frame.evaluate(()=>document.activeElement.id),'input');
      assert.equal(await read(),source);
      console.log((i+1)*100,'characters, formulas',i+1,'last paragraph input p95 ms',times.sort((a,b)=>a-b)[94]);
    }
    if(i!==99){await k.press('Enter');expected+='\n\n';}
  }
  await k.press('Control+a');
}
const server=spawn(process.execPath,['scripts/serve.mjs','apps/web','0'],{windowsHide:true,stdio:['ignore','pipe','inherit']});
let browser,host,dispatch;
try{
  const url=(await once(server.stdout,'data'))[0].toString().match(/http:\/\/127\.0\.0\.1:\d+\//)[0];
  browser=await chromium.launch({headless:true});
  const page=await browser.newPage({viewport:{width:1350,height:870},locale:'en-US'});
  page.setDefaultTimeout(15000);
  const errors=[];
  let opened=false,hostVersion=0,entryFile;
  page.on('pageerror',e=>{errors.push(String(e));console.error(e);});
  await page.exposeFunction('nativeInvoke',async(cmd,args)=>{
    if(cmd==='native_tex_open'){
      assert.equal(args.windowOwner,'example');
      assert.equal(args.xeLayout,false);
      opened=true;
      if(!native)return null;
      entryFile=args.mainFile;
    }else if(cmd==='native_tex_update'&&native&&(args.files||args.mainFile)){
      // A new asset restages the project in Tauri. The fixture's local
      // host owns one immutable snapshot and needs a fresh session ID.
      await host.close();
      entryFile=args.mainFile??entryFile;
      cmd='native_tex_open';
    }else if(args?.sessionId&&args.sessionId!=='fixture-'+hostVersion)return [];
    if(cmd==='native_tex_open'&&native){
      hostVersion++;
      args={...args,mainFile:entryFile};
      host=await startRtex({source:args.source,mainFile:entryFile,files:args.files});
      dispatch=nativeHostInvoke(host);
    }
    if(!dispatch)return;
    const reply=await dispatch(cmd,{...args,sessionId:'local'});
    if(reply?.sessionId)reply.sessionId='fixture-'+hostVersion;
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
      // Decline the ordinary Lua session requested on leaving Folio.
      if(cmd==='native_tex_open'&&args.xeLayout===undefined){
        window.luaRequested=true;
        return Promise.resolve(null);
      }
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
  assert.equal(await button.textContent(),'Enable Beta');
  assert.equal(await button.getAttribute('role'),'switch');
  assert.equal(await button.getAttribute('aria-checked'),'false');
  const engineOrder=async()=>{
    assert.equal(await page.locator('#folio-toggle + #native-tex-toggle').count(),1);
    const [beta,engine]=await Promise.all([button.boundingBox(),toggle.boundingBox()]);
    assert.ok(beta.x+beta.width<=engine.x&&Math.abs(beta.y-engine.y)<4);
    assert.doesNotMatch(await page.locator('.document-status').innerText(),/Precision|精确编辑/);
  };
  for(const width of [960,800,720]){
    await page.setViewportSize({width,height:720});
    await engineOrder();
    const bounds=await toggle.boundingBox();
    assert.ok(bounds.x+bounds.width<width,'engine switch stays in the viewport');
    if(width>=800)assert.ok(await page.locator('.document-status-actions').evaluate(
      el=>el.scrollWidth<=el.clientWidth+1),'status controls fit without horizontal scrolling');
  }
  await page.setViewportSize({width:1350,height:870});
  assert.equal(await toggle.textContent(),'XeLaTeX');
  if(process.argv.includes('--ribbon')){
    const repeated='Same，目标！  A  B';
    const source='\\documentclass{article}\r\n\\begin{document}\r\n\\strut{}\r\n\r\n'+
      Array.from({length:native?4:46},()=>repeated).join('\r\n\r\n')+'\r\n\\end{document}\r\n';
    await page.evaluate(source=>{
      window.showOpenFilePicker=async()=>[{
        name:'a.tex',nativePath:'C:/fixture/a.tex',readVersion:async()=>null,
        getFile:async()=>new File([source],'a.tex',{type:'text/plain'}),
        createWritable:async()=>({write:async data=>{window.saved=await new Blob([data]).text();},close:async()=>{}})
      }];
    },source);
    await page.keyboard.press('Control+o');
    await page.locator('#editor .ProseMirror').getByText('Same，目标！',{exact:false}).first().waitFor();
  }
  await button.click();
  const surface=page.frameLocator('#folio-workspace');
  const input=surface.locator('#input');
  await surface.locator('canvas').first().waitFor();
  await page.evaluate(()=>{
    const host=document.querySelector('#folio-workspace').folioHost,state=host.state;
    host.state=next=>{window.folioState=next;state(next);};
  });
  assert.equal(await button.getAttribute('aria-checked'),'true');
  await engineOrder();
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
  if(process.argv.includes('--environments')){
    const read=()=>surface.locator('#source .cm-content').evaluate(el=>el.cmView.view.state.doc.toString());
    const before=await read();
    for(const name of ['align','align*','gather','multline']){
      await input.focus();
      await page.keyboard.press('Control+Home');
      await page.locator('[data-group=math]').click();
      await page.locator('header [data-source-action="'+name+'"]:visible').click({timeout:4000});
      const field=surface.locator('math-field[data-lineae-editing]');
      await field.waitFor({timeout:4000});
      assert.ok(!(await read()).includes('\\placeholder'));
      await page.keyboard.type('7');
      await input.focus();
      await field.waitFor({state:'detached',timeout:4000});
      const source=await read();
      assert.ok(source.includes('\\begin{'+name+'}7'),source);
      assert.ok(!source.includes('\\placeholder'));
      await page.locator('[data-group=home]').click();
      for(let n=0;n<2&&(await read())!==before;n++)
        await page.locator('header [data-source-action="↶"]:visible').click();
      assert.equal(await read(),before);
    }
    assert.deepEqual(errors,[]);
  }else if(process.argv.includes('--ribbon')){
    const {verifyRibbon}=await import('./folio-v04-ribbon.mjs');
    await verifyRibbon({page,surface,button,input,native});
    assert.deepEqual(errors,[]);
  }else{
  if(native&&process.argv.includes('--long'))await continuousInput(page,surface);
  if(!native){
    await page.keyboard.type('abc \\ref');await page.keyboard.press('Enter');
    await surface.locator('dialog input[name=key]').fill('eq');await page.keyboard.press('Enter');
    await page.keyboard.type(' here');
    assert.equal(await surface.locator('#sheets canvas').count(),1);
    assert.match(await surface.locator('#source .cm-content').evaluate(el=>el.cmView.view.state.doc.toString()),/abc \\ref\{eq\} here/);
    await page.keyboard.press('Control+a');
  }
  await page.keyboard.type('Paragraph');
  await page.keyboard.press('Alt+Backquote');
  await page.keyboard.type("one'");
  await page.keyboard.press('Alt+Backquote');
  await page.keyboard.press('Alt+Backquote');
  await page.keyboard.type("two''");
  await page.keyboard.press('Enter');
  await page.keyboard.insertText('中文演示');
  const value=()=>surface.locator('#source .cm-content').evaluate(el=>el.cmView.view.state.doc.toString());
  const plain=await value();
  assert.ok(plain.includes("Paragraph`one'``two''"));
  assert.match(plain,/Paragraph[\s\S]*中文演示/);
  const bold=plain.replace('中文演示','中文\\textbf{演示}');
  await page.keyboard.press('Shift+ArrowLeft');
  await page.keyboard.press('Shift+ArrowLeft');
  for(const [action,expected] of [['B',bold],['↶',plain],['↷',bold]]){
    await page.locator('header [data-source-action="'+action+'"]:visible').click();
    assert.equal(await value(),expected,action);
  }
  const edited=bold.replace("two''","two''!");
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
  const typeset=page.locator('#folio-typeset');
  assert.equal(await typeset.innerText(),'');
  assert.equal(await typeset.getAttribute('aria-pressed'),String(native));
  assert.match(await typeset.getAttribute('aria-label'),native?/LuaLaTeX/:/Draft/);
  await engineOrder();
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
  assert.equal(await button.getAttribute('aria-checked'),'false');
  await engineOrder();
  const rich=page.locator('#editor .ProseMirror').first();
  assert.match(await rich.innerText(),/Paragraph`one'``two''![\s\S]*中文演示/);
  assert.equal(await toggle.textContent(),'XeLaTeX');
  await button.click();
  await surface.locator('canvas').first().waitFor();
  assert.equal(await value(),saved);
  await input.focus();
  await page.keyboard.press('Control+Home');
  await page.locator('[data-group=insert]').click();
  await page.locator('[data-source-action="▦"]:visible').click();
  await page.locator('.table-size-grid [data-rows="2"][data-cols="3"]').click();
  assert.match(await value(),/\\begin\{tabular\}\{ccc\}/);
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
  await page.waitForFunction(()=>window.luaRequested);
  assert.equal(await button.getAttribute('aria-checked'),'false');
  await engineOrder();
  await page.locator('#native-tex-toggle[data-engine=xe]').waitFor();
  assert.deepEqual(errors,[]);
  console.log('Folio desktop switch, edit, save and return passed',native?'rtex':'trust declined');
  }
}finally{
  await browser?.close();
  await host?.close();
  server.kill();
}
