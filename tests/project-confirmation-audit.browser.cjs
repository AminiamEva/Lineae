// Use only the editor's in-memory project adapter interface. No user files.
const {chromium}=require('playwright');
const {test,before,after}=require('node:test');
const assert=require('node:assert/strict');
const {createXeReferenceServer}=require('./xe-reference-page.cjs');
const {openFileRibbon,revealToolbar}=require('./workspace-ui-helpers.cjs');
const server=createXeReferenceServer();
let browser;
before(async()=>{
  await new Promise(done=>server.listen(0,'127.0.0.1',done));
  browser=await chromium.launch();
});
after(async()=>{await browser?.close();server.close();});
async function project(t,mode){
  const page=await browser.newPage({locale:'en-US',viewport:{width:1440,height:960}});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  t.after(async()=>{await page.close();assert.deepEqual(errors,[]);});
  page.setDefaultTimeout(5000);
  await page.addInitScript(mode=>{
    const main='\\documentclass{article}\n\\begin{document}\nOriginal. \\cite{x}\n\\end{document}\n';
    const disk={'main.tex':main,'child.tex':'Child.','refs.bib':'@book{x,title={First}}\n@book{y,title={Second}}'};
    const drafts=[{path:'main.tex',saved:main,draft:main.replace('Original.','Recovered.')}];
    window.operations=[];
    window.confirm=()=>new Promise(resolve=>{window.decide=resolve;});
    window.lineaeProject={open:async()=>({
      root:'memory-test',name:'Memory',
      list:async()=>Object.keys(disk).map(path=>({path,kind:'file'})),
      read:async path=>new TextEncoder().encode(disk[path]),
      remove:async path=>{operations.push(path);delete disk[path];},
      loadState:async()=>({files:{},drafts:mode==='drafts'?drafts:[],
        recoveryVersions:mode==='versions'?[{id:'v1',drafts}]:[]}),
      skipRecovery:async()=>operations.push('skip'),
      acknowledge:async()=>operations.push('accept'),
    })};
  },mode);
  await page.goto('http://127.0.0.1:'+server.address().port,{waitUntil:'networkidle'});
  await (await openFileRibbon(page)).locator('#project-open').click();
  if(!mode)await page.locator('.project-file[data-path="main.tex"]').waitFor();
  return page;
}
const idle=page=>page.waitForFunction(()=>document.querySelector('#project-explorer').getAttribute('aria-busy')==='false');
const waiting=page=>page.waitForFunction(()=>typeof window.decide==='function');
for(const mode of ['drafts','versions'])for(const approved of [false,true])test('desktop recovery for '+mode+', approved='+approved,async t=>{
  const page=await project(t,mode);
  await waiting(page);
  assert.deepEqual(await page.evaluate(()=>operations),[]);
  await page.evaluate(yes=>decide(yes),approved);
  await idle(page);
  assert.match(await page.locator('.ProseMirror').first().innerText(),approved?/Recovered\./:/Original\./);
  assert.deepEqual(await page.evaluate(()=>operations),mode==='versions'?[approved?'accept':'skip']:[]);
});
for(const action of ['Delete','Reload'])for(const outcome of ['cancel','changed','approved']){
  test(action+' waits for approval, decision='+outcome,async t=>{
    const changed=outcome==='changed';
    const page=await project(t);
    const child=page.locator('.project-file[data-path="child.tex"]');
    await child.click();
    await idle(page);
    await page.locator('[data-source-mode=source]').click();
    const code=page.locator('.tex-code .cm-content');
    const append=text=>code.evaluate((el,text)=>{
      const view=el.cmView.view;
      view.dispatch({changes:{from:view.state.doc.length,insert:text}});
    },text);
    await append(' draft');
    await child.click({button:'right'});
    await page.locator('#project-context-menu').getByRole('menuitem',{name:action,exact:true}).click();
    await waiting(page);
    if(changed)await append(' pending');
    assert.deepEqual(await page.evaluate(()=>operations),[]);
    await page.evaluate(yes=>decide(yes),outcome!=='cancel');
    await idle(page);
    if(outcome==='approved'){
      assert.deepEqual(await page.evaluate(()=>operations),action==='Delete'?['child.tex']:[]);
      if(action==='Delete')assert.equal(await child.count(),0);
      else assert.equal(await code.evaluate(el=>el.cmView.view.state.doc.toString()),'Child.');
      return;
    }
    assert.deepEqual(await page.evaluate(()=>operations),[]);
    assert.equal(await child.count(),1);
    assert.equal(await code.evaluate(el=>el.cmView.view.state.doc.toString()),'Child. draft'+(changed?' pending':''));
    assert.ok(await page.locator('.tex-dirty').isVisible());
  });
}
test('bibliography manager keeps the record when desktop confirmation is cancelled',async t=>{
  const page=await project(t);
  await revealToolbar(page);
  await page.locator('.ribbon-tabs').getByRole('button',{name:'Modules',exact:true}).click();
  await page.locator('#modules-panel').getByRole('button',{name:'Bibliography'}).click();
  const modal=page.getByRole('dialog',{name:'Bibliography'});
  const first=modal.getByRole('button',{name:/First.*x/});
  await first.click();
  await modal.getByRole('button',{name:'Delete entry'}).click();
  await waiting(page);
  const pending=await first.count();
  await page.evaluate(()=>decide(false));
  assert.equal(pending,1);
  assert.equal(await first.count(),1);
  await page.evaluate(()=>{window.decide=null;});
  await modal.getByRole('button',{name:'Delete entry'}).click();
  await waiting(page);
  await modal.getByRole('button',{name:/Second.*y/}).click();
  await page.evaluate(()=>decide(true));
  assert.equal(await first.count(),1);
  assert.equal(await modal.getByRole('textbox',{name:'Title',exact:true}).inputValue(),'Second');
});
