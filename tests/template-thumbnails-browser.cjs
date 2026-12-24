const assert=require('node:assert/strict');
const {readFile}=require('node:fs/promises');
const {resolve}=require('node:path');
const {pathToFileURL}=require('node:url');
const {chromium}=require('playwright');
const mockNative=require('./native-math/mock-bridge.cjs');
const {decodeTemplateCovers}=require('./workspace-ui-helpers.cjs');

// Serve only packaged bytes through a local protocol stand-in with network access disabled.
const root=resolve(process.argv[2]??'apps/desktop/dist');
const templates=resolve(root,'../src-tauri/resources/templates');
function asset(path){
  if(path.startsWith('/assets/templates/'))return resolve(templates,'covers',path.slice('/assets/templates/'.length));
  if(path.startsWith('/templates/'))return resolve(templates,path.slice('/templates/'.length));
  return resolve(root,'.'+path);
}
const origin='https://lineae.test';
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.LINEAE_CHROMIUM_EXECUTABLE});
  try{
    const context=await browser.newContext({offline:true,locale:'en-US',viewport:{width:1280,height:800}});
    const page=await context.newPage();
    const requests=[],failures=[];
    const index=JSON.parse(await readFile(asset('/assets/templates/thumbnails/index.json')));
    const catalog=JSON.parse(await readFile(asset('/templates/projects/catalog.json')));
    page.on('pageerror',error=>failures.push(error.message));
    await page.route('**/*',async route=>{
      const url=new URL(route.request().url());
      if(url.origin!==origin){failures.push(url.href);await route.abort();return;}
      requests.push(url.pathname);
      try{await route.fulfill({path:asset(url.pathname)});}
      catch(error){failures.push(url.pathname);await route.fulfill({status:404,body:''});}
    });
    await page.addInitScript(mockNative);
    await page.addInitScript(()=>{
      window.__LINEAE_DESKTOP_ENGINE_TOGGLE__=true;
      window.lineaeDesktop={isMac:true,setTitle:async()=>{},onCloseRequested:async()=>{},onMenuAction:async()=>{},
        onFinderOpen:async()=>{},takeFinderDocument:async()=>null};
    });
    await page.goto(origin+'/index.html');
    const start=page.locator('#start-page');
    await start.locator('[data-start-action=library]').click();
    const cards=start.locator('[data-template-id]');
    await cards.locator('img').first().waitFor({state:'attached'});
    await start.locator('[data-template-id][data-kind=project]').first().waitFor();
    await page.waitForFunction(()=>document.querySelector('.start-featured img')?.naturalWidth>0);
    assert.equal(await cards.last().locator('img').getAttribute('src'),null,'far-offscreen cover deferred');
    for(const category of ['reports','education','all']){
      await start.locator('[data-category="'+category+'"]').click();
    }
    const search=start.locator('.start-search input[type=search]');
    await search.fill('XeLaTeX');
    assert.ok(await cards.count()>0);
    await search.clear();
    await decodeTemplateCovers(cards);
    const visibleVersions=await cards.locator('img').evaluateAll(images=>images.map(img=>({
      cover:img.getAttribute('src'),loaded:new URL(img.currentSrc).pathname,
      dimensions:[img.naturalWidth,img.naturalHeight],
    })));
    const {listTexTemplates}=await import(pathToFileURL(resolve(__dirname,'../apps/web/src/ui/tex-templates.mjs')).href);
    assert.equal(visibleVersions.length,catalog.templates.length+listTexTemplates().length);
    for(const {cover,loaded,dimensions} of visibleVersions){
      assert.equal(loaded,'/assets/templates/thumbnails/'+index[cover].thumbnail+'.webp');
      assert.equal(Math.max(...dimensions),512);
    }
    assert.ok(!requests.some(path=>path.startsWith('/assets/templates/') && path.endsWith('.png')),
      'browsing must not fetch full-size detail images');
    await cards.last().click();
    const detailPages=start.locator('.start-preview-pages');
    const detailCount=await detailPages.locator('img').count();
    assert.ok(detailCount>1,'multi-page templates expose every page in the detail preview');
    await detailPages.locator('img').evaluateAll(images=>Promise.all(images.map(img=>img.decode())));
    assert.ok(await detailPages.evaluate(el=>el.scrollWidth>el.clientWidth),'the detail preview scrolls horizontally');
    await start.locator('[data-enlarge]').click();
    const largePages=start.locator('.start-large-preview-pages');
    assert.equal(await largePages.locator('img').count(),detailCount,'the enlarged preview keeps every page');
    await largePages.locator('img').evaluateAll(images=>Promise.all(images.map(img=>img.decode())));
    assert.ok(await largePages.evaluate(el=>el.scrollWidth>el.clientWidth),'the enlarged preview scrolls horizontally');
    assert.ok(!requests.some(path=>/\.(?:tex|sty|bib|pdf)$/.test(path)),'browsing must not load template source or PDFs');
    const calls=await page.evaluate(()=>nativeProbe.calls.map(({command})=>command));
    assert.deepEqual(calls.filter(command=>/native_tex_(?:open|update)|compile|typeset/.test(command)),[]);
    // Decode all shipped language variants and pages, including those outside the selected interface language.
    let pageCount=0;
    for(const [cover,{pages}] of Object.entries(index)){
      for(const {preview,thumbnail} of pages){
        pageCount++;
        await page.evaluate(async({cover,preview,thumbnail})=>{
          const [full,small]=await Promise.all([preview,'assets/templates/thumbnails/'+thumbnail+'.webp'].map(async path=>{
            const response=await fetch(path);
            if(!response.ok)throw Error(path+' '+response.status);
            const bitmap=await createImageBitmap(await response.blob());
            const dimensions={width:bitmap.width,height:bitmap.height};
            bitmap.close();
            return dimensions;
          }));
          if(Math.max(small.width,small.height)!==512 ||
              Math.abs(small.width-full.width*small.height/full.height)>2)throw Error(cover+' page proportions');
        },{cover,preview,thumbnail});
      }
    }
    assert.deepEqual(failures,[]);
    console.log(visibleVersions.length+' template cards, '+pageCount+' offline preview pairs across '+Object.keys(index).length+' editions, zero thumbnail compilation calls');
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
