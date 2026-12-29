import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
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
  let opened=false,firstSource;
  page.on('pageerror',e=>{errors.push(String(e));console.error(e);});
  await page.exposeFunction('nativeInvoke',async(cmd,args)=>{
    if(cmd==='native_tex_open'){
      assert.equal(args.windowOwner,'example');
      assert.equal(args.xeLayout,false);
      firstSource??=args.source;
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
    Object.defineProperty(navigator,'clipboard',{configurable:true,value:{
      writeText:async text=>{window.clip=text;},readText:async()=>window.clip,
    }});
    window.__LINEAE_DESKTOP_ENGINE_TOGGLE__=true;
    window.__LINEAE_TEX_WINDOW__='example';
    window.__TAURI__={core:{invoke:(cmd,args)=>{
      if(cmd==='save_bytes'){
        (window.exports??=[]).push(String.fromCharCode(...args.bytes.slice(0,5)));
        return Promise.resolve();
      }
      if(cmd==='native_tex_update'&&window.holdUpdate){
        window.holdUpdate=false;
        return new Promise(resolve=>{window.resumeUpdate=resolve;}).then(()=>window.nativeInvoke(cmd,args));
      }
      // Decline the ordinary Lua session requested on leaving Folio.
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
  await toggle.click();
  await page.locator('#native-tex-toggle[data-engine=lua]').waitFor();
  await button.click();
  const surface=page.frameLocator('#folio-workspace');
  const input=surface.locator('#input');
  await surface.locator('canvas').first().waitFor();
  assert.doesNotMatch(await surface.locator('#source .cm-content').evaluate(el=>el.cmView.view.state.doc.toString()),/\\thispagestyle/);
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
  // Updating a conversion candidate must not flash the entire Home ribbon.
  const ime=await page.context().newCDPSession(page);
  await page.evaluate(()=>{
    window.ribbonChanges=[];
    window.watchRibbon=new MutationObserver(ms=>ribbonChanges.push(...ms.map(m=>m.target.dataset.sourceAction??m.target.title)));
    watchRibbon.observe(document.querySelector('header'),{subtree:true,attributes:true,attributeFilter:['disabled']});
  });
  for(const text of ['zhong','中文','中文演示']){
    await ime.send('Input.imeSetComposition',{text,selectionStart:text.length,selectionEnd:text.length});
    await page.evaluate(()=>new Promise(requestAnimationFrame));
  }
  const changes=await page.evaluate(()=>{watchRibbon.disconnect();return ribbonChanges;});
  assert.deepEqual(changes,[],'the ribbon stays stable throughout IME preedit');
  await ime.send('Input.insertText',{text:'中文演示'});
  await ime.detach();
  const value=()=>surface.locator('#source .cm-content').evaluate(el=>el.cmView.view.state.doc.toString());
  const plain=await value();
  assert.ok(plain.includes("Paragraph`one'``two''"));
  assert.match(plain,/Paragraph[\s\S]*中文演示/);
  const clipboard=name=>page.locator('header button[data-en-title="'+name+'"]');
  for(const name of ['Copy','Cut'])assert.ok(await clipboard(name).isDisabled());
  await page.keyboard.press('Shift+ArrowLeft');
  await page.keyboard.press('Shift+ArrowLeft');
  await clipboard('Copy').click();
  assert.equal(await input.evaluate(()=>window.clip),'演示');
  await input.evaluate(()=>{window.clip='';});
  await clipboard('Cut').click();
  assert.equal(await value(),plain.replace('中文演示','中文'));
  await clipboard('Paste').click();
  assert.equal(await value(),plain);
  const bold=plain.replace('中文演示','中文\\textbf{演示}');
  await page.keyboard.press('Shift+ArrowLeft');
  await page.keyboard.press('Shift+ArrowLeft');
  for(const [action,expected] of [['B',bold],['↶',plain],['↷',bold]]){
    await page.locator('header [data-source-action="'+action+'"]:visible').click();
    assert.equal(await value(),expected,action);
  }
  const edited=bold.replace("two''","two''!");
  // An outstanding clipboard read cannot follow the selection into Source.
  await input.evaluate(()=>{navigator.clipboard.readText=()=>new Promise(resolve=>{window.finishPaste=resolve;});});
  await clipboard('Paste').click();
  for(const mode of ['source','split','body']){
    const control=page.locator('[data-source-mode='+mode+']');
    await control.click();
    assert.equal(await control.getAttribute('aria-pressed'),'true');
    assert.equal(await surface.locator('#source').isVisible(),mode!=='body');
    assert.equal(await surface.locator('#paper').isVisible(),mode!=='source');
    if(mode==='source'){
      for(const name of ['Copy','Cut','Paste'])assert.ok(await clipboard(name).isDisabled());
      await input.evaluate(()=>window.finishPaste('late'));
      assert.equal(await value(),bold);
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
  assert.equal(firstSource,readFileSync(new URL('../apps/desktop/src-tauri/src/default-writing-paper.tex',import.meta.url),'utf8'));
  await input.focus();
  if(native){
    // Hold each update across an Export click. Only the second request
    // survives, since typing supersedes the first revision.
    const pdf=page.locator('#native-tex-export');
    for(const key of ['x','Backspace']){
      await page.evaluate(()=>{window.holdUpdate=true;window.resumeUpdate=null;});
      await page.keyboard.press(key);
      // TeX ligates the quotes on this line. It must still be editable
      // after the preceding native frame replaced the draft.
      assert.equal(await value(),edited.replace("''!","''!x"));
      await page.waitForFunction(()=>!!window.resumeUpdate);
      assert.ok(await pdf.isEnabled(),'an outstanding update does not disable Export');
      await pdf.evaluate(el=>el.click());
      if(key==='x')await page.keyboard.press('y');
      await page.evaluate(()=>window.resumeUpdate());
      await page.waitForFunction(()=>document.querySelector('#folio-typeset').getAttribute('aria-label').includes('LuaLaTeX'));
      if(key==='x')assert.deepEqual(await page.evaluate(()=>window.exports??[]),[]);
    }
    await page.waitForFunction(()=>window.exports?.length);
    assert.deepEqual(await page.evaluate(()=>window.exports),['%PDF-']);
    await page.keyboard.press('Backspace');
    assert.equal(await value(),edited);
  }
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
  for(const name of ['Copy','Cut','Paste'])assert.ok(await clipboard(name).isDisabled());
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
  assert.equal(await button.getAttribute('aria-checked'),'false');
  await engineOrder();
  await page.locator('#native-tex-toggle[data-engine=xe]').waitFor();
  assert.deepEqual(errors,[]);
  console.log('Folio desktop switch, edit, save and return passed',native?'rtex':'trust declined');
}finally{
  await browser?.close();
  await host?.close();
  server.kill();
}
