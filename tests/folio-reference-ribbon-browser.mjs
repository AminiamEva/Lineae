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
    window.__TAURI__={core:{invoke:async(cmd,args)=>{
      if(cmd==='native_tex_open'&&args.xeLayout===undefined)return {sessionId:'regular',sourceRevision:1};
      if(cmd==='native_tex_poll')return [];
      return null;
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
  const button=page.locator('#folio-toggle');
  await button.waitFor();
  assert.equal(await button.textContent(),'Enable Beta');
  assert.equal(await button.getAttribute('role'),'switch');
  assert.equal(await button.getAttribute('aria-checked'),'false');

  await page.locator('#native-tex-toggle').click();
  await page.locator('#native-tex-toggle[data-engine=lua]').waitFor();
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
  const original=await value();
  const size=page.locator('select[data-format-attribute=fontSize]');
  const grow=page.getByRole('button',{name:'Increase font size',exact:true});
  const shrink=page.getByRole('button',{name:'Decrease font size',exact:true});
  const base=await size.inputValue();
  assert.equal(base,'10.5394pt');
  await k.press('Shift+Home');
  await size.selectOption('14pt');
  const sized=original.replace('Start','{\\fontsize{14pt}{16.8pt}\\selectfont Start}');
  assert.equal(await value(),sized);
  await grow.click();assert.equal(await size.inputValue(),'16pt');
  assert.equal(await value(),sized.replace('{14pt}{16.8pt}','{16pt}{19.2pt}'));
  await shrink.click();assert.equal(await value(),sized);
  await size.selectOption(base);assert.equal(await value(),original);
  await k.press('ArrowRight');
  await size.selectOption('16pt');await grow.click();assert.equal(await size.inputValue(),'18pt');
  assert.equal(await value(),original);
  await k.type('XYZ');
  const typed=original.replace('Start','Start{\\fontsize{18pt}{21.6pt}\\selectfont XYZ}');
  assert.equal(await value(),typed);assert.equal(await size.inputValue(),'18pt');
  await k.press('Control+z');assert.equal(await value(),original);
  await k.press('Control+Shift+z');assert.equal(await value(),typed);
  await k.press('Control+z');assert.equal(await value(),original);

  const fillField=async (action,key,text)=>{
    await click(action);
    const dialog=surface.locator('dialog[open][data-kind="'+key+'"]');
    await dialog.locator('input').fill(text);
    await dialog.locator('button[type=submit]').click();
  };
  await tab('reference');
  await fillField('title','title','Line & Page');
  await fillField('author','author','Ada');
  await fillField('date','date','2026');
  assert.equal(await value(),original.replace('\\begin{document}',
    '\\title{Line \\& Page}\n\\date{2026}\n\\author{Ada}\n\\begin{document}\n\\maketitle\n'));
  const before=await value();
  await tab('format');
  await click('a.');
  const lower=await value();
  assert.ok(lower.includes('\\alph{enumi}'));
  await click('I.');
  assert.ok((await value()).includes('\\Roman{enumi}.'));
  await k.press('Control+z');assert.equal(await value(),lower);
  await k.press('Control+z');assert.equal(await value(),before);
  await fillField('desc','desc','Term');
  assert.ok((await value()).includes('\\item[Term] Start'));
  await k.press('Control+z');assert.equal(await value(),before);
  await fillField('•','•','*');
  assert.ok((await value()).includes('\\item[*] Start'));
  await k.press('Control+z');assert.equal(await value(),before);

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

  await page.locator('[data-source-mode=source]').click();
  const line=surface.locator('#source .cm-line').filter({hasText:'Start'}).first();
  await line.click();await k.press('Home');await k.insertText('\\section{Heading}\n');
  await page.locator('[data-source-mode=body]').click();
  await tab('reference');await click('大纲');
  const outline=surface.locator('dialog[open][data-kind=outline]');
  await outline.locator('select').selectOption({label:'Heading'});
  await outline.locator('button[type=submit]').click();
  await click('short');
  const short=surface.locator('dialog[open][data-kind=short]');
  await short.locator('input').fill('Abbr');
  await short.locator('button[type=submit]').click();
  assert.ok((await value()).includes('\\section[Abbr]{Heading}'));
  await k.press('Control+z');assert.ok((await value()).includes('\\section{Heading}'));

  await tab('home');await k.press('Shift+End');
  const headingSize=await size.inputValue();
  assert.equal(headingSize,'15.0562pt');
  const headingSource=await value();
  await grow.click();assert.equal(await size.inputValue(),'16pt');
  assert.equal(await value(),headingSource.replace('\\section{Heading}','\\section{{\\fontsize{16pt}{19.2pt}\\selectfont Heading}}'));
  await size.selectOption(headingSize);
  assert.equal(await value(),headingSource);
  await input.focus();await k.press('Control+End');await k.press('Enter');await k.type('Math');

  await tab('math');
  for(const [action,keys,source] of [['\\left','()','\\left(y\\right)'],['\\right','][','\\left[y\\right]']]){
    await click('$');await click(action);await k.type(keys);await k.type('y');await click('退出公式');
    assert.ok((await value()).includes(source));
    await k.press('End');await k.type(' ');
  }
  await click('$');await k.type('x');await click('单括号');await k.type('(');
  await click('退出公式');
  assert.ok((await value()).includes('$x($'));
  await k.press('End');await k.type(' t');await click('$');
  await k.type('u');await click('公式换行');await k.type('v');await click('退出公式');
  assert.ok((await value()).includes('\\begin{gathered}u\\\\ v\\end{gathered}'));
  await k.press('End');await k.type(' z');await click('equation');await k.type('x=1');
  await fillField('equation label','equationLabel','eq:a');
  assert.ok((await value()).includes('\\begin{equation}\\label{eq:a}x=1\\end{equation}'));
  const numbered=await value();
  await surface.locator('math-field[data-from]').last().click({force:true});
  await k.press('End');await k.type('+2');await click('退出公式');
  assert.equal(await value(),numbered.replace('x=1\\end{equation}','x=1+2\\end{equation}'));
  await k.press('Control+z');assert.equal(await value(),numbered);
  await k.press('Control+z');assert.ok((await value()).includes('\\begin{equation}x=1\\end{equation}'));
  await k.press('Control+z');await k.press('Control+z');await click('align*');
  const local=surface.locator('#stack .source-fragment .cm-content');
  assert.equal(await surface.locator('body').getAttribute('data-view'),'paper');
  assert.ok(await local.evaluate(el=>el===document.activeElement));
  const empty=await value();
  await k.type('x&=y');
  assert.ok((await value()).includes('\\begin{align*}\nx&=y\\end{align*}'),await value());
  const filled=await value();
  await k.press('Control+z');assert.equal(await value(),empty);
  await k.press('Control+y');assert.equal(await value(),filled);
  await k.press('Escape');assert.equal(await local.count(),0);
  assert.equal(await surface.locator('body').getAttribute('data-view'),'paper');
  assert.equal(await value(),filled);
  console.log('Beta references, links, format, header, contents, reopen and math passed');
  assert.deepEqual(errors,[]);
}finally{
  await browser?.close();

  server.kill();
}
