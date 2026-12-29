import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {chromium} from 'playwright';
const server=spawn(process.execPath,['scripts/serve.mjs','apps/web','0'],{windowsHide:true,stdio:['ignore','pipe','inherit']});
let browser;
try{
  const url=(await once(server.stdout,'data'))[0].toString().match(/http:\/\/127\.0\.0\.1:\d+\//)[0];
  browser=await chromium.launch({headless:true});
  const page=await browser.newPage({viewport:{width:1350,height:870},locale:'en-US'});
  page.setDefaultTimeout(15000);
  const errors=[];
  page.on('pageerror',e=>{errors.push(String(e));console.error(e);});
  await page.addInitScript(()=>{
    window.__LINEAE_DESKTOP_ENGINE_TOGGLE__=true;
    window.__LINEAE_TEX_WINDOW__='example';
    window.__TAURI__={core:{invoke:async()=>null}};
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
  const button=page.locator('#folio-toggle');
  await button.waitFor();
  assert.equal(await button.textContent(),'Enable Beta');
  assert.equal(await button.getAttribute('role'),'switch');
  assert.equal(await button.getAttribute('aria-checked'),'false');

  await button.click();
  const surface=page.frameLocator('#folio-workspace'),input=surface.locator('#input');
  await surface.locator('canvas').first().waitFor();
  const value=()=>surface.locator('#source .cm-content').evaluate(el=>el.cmView.view.state.doc.toString());
  for(const path of ['editor.mjs','folio/folio.js']){
    const data=await (await page.request.get(url+path)).body();
    assert.ok(data.equals(readFileSync('apps/web/'+path)),path);
  }
  const tab=name=>page.locator('[data-group='+name+']').click();

  const click=async name=>{
    const buttons=page.locator('header [data-source-action]:visible');
    const i=await buttons.evaluateAll((es,n)=>es.findIndex(e=>e.dataset.sourceAction===n),name);
    assert.notEqual(i,-1,name);
    assert.ok(await buttons.nth(i).isEnabled(),name);
    await buttons.nth(i).click();
  };
  const k=page.keyboard;
  await input.focus();
  await k.type('Start');
  const before=await value();

  await tab('reference');
  await click('link');
  const link=surface.locator('dialog[open][data-kind=link]');
  await link.locator('[name=label]').fill('Docs');
  await link.locator('[name=url]').fill('https://example.org/a#b');
  await link.locator('button[type=submit]').click();
  const linked=await value();
  assert.match(linked,/\\usepackage\{hyperref\}/);
  assert.ok(linked.includes('\\href{https://example.org/a\\#b}{Docs}'));
  await click('unlink');
  assert.equal(await value(),linked.replace('\\href{https://example.org/a\\#b}{Docs}','Docs'));
  await k.press('Control+z');assert.equal(await value(),linked);
  await k.press('Control+z');assert.equal(await value(),before);


  await tab('reference');
  for(const [action,name,text] of [['label','label','sec:a'],['refs','ref','sec:a'],['ref','ref','sec:a'],
      ['eqref','eqref','sec:a'],['cite','cite','knuth'],['fn','footnote','A&B']]){
    await click(action);
    const dialog=surface.locator('dialog[open][data-kind='+name+']');
    if(action==='refs')assert.equal(await dialog.locator('select').inputValue(),text);
    else await dialog.locator('input').fill(text);
    await dialog.locator('button[type=submit]').click();
    assert.ok((await value()).includes('\\'+name+'{'+text.replace('&','\\&')+'}'),action);
  }
  const refs=await value();
  await tab('format');
  await click('\\TeX');await click('\\LaTeX');
  const logos=await value();
  assert.equal(logos,refs.replace('A\\&B}', 'A\\&B}\\TeX{}\\LaTeX{}'));
  await k.press('Control+z');assert.equal(await value(),logos.replace('\\LaTeX{}',''));
  await k.press('Control+Shift+z');assert.equal(await value(),logos);
  await tab('headerFooter');
  const header=surface.locator('dialog[open][data-kind=furniture]');
  await header.locator('[name=header-left]').fill('Book');
  await header.locator('button[type=submit]').click();
  assert.match(await value(),/Book/);
  await k.press('Control+z');assert.equal(await value(),logos);
  await tab('reference');await click('toc');
  assert.match(await value(),/\\tableofcontents/);
  const saved=await value();
  await k.press('Control+s');
  await page.waitForFunction(tex=>window.saved===tex,saved);
  await button.click();await page.locator('#folio-workspace').waitFor({state:'detached'});
  assert.ok(await page.locator('[data-source-action=link]').isHidden());
  await button.click();await surface.locator('canvas').first().waitFor();
  assert.equal(await value(),saved);
  await input.focus();await k.press('Control+End');await k.press('Enter');await k.type('Math');

  await tab('math');
  await click('$');await k.type('x');await click('单括号');await k.type('(');
  await click('退出公式');
  assert.ok((await value()).includes('$x($'));
  await k.press('End');await k.type(' t');await click('$');
  await k.type('u');await click('公式换行');await k.type('v');await click('退出公式');
  assert.ok((await value()).includes('\\begin{gathered}u\\\\ v\\end{gathered}'));
  await k.press('End');await k.type(' z');await click('align*');

  await k.type('x&=y');
  assert.ok((await value()).includes('\\begin{align*}\nx&=y\\end{align*}'),await value());assert.deepEqual(errors,[]);

  console.log('Beta references, links, format, header, contents, reopen and math passed');
  assert.deepEqual(errors,[]);
}finally{
  await browser?.close();

  server.kill();
}
