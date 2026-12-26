const {openFileRibbon,decodeTemplateCovers}=require('./workspace-ui-helpers.cjs');
const {chromium}=require('playwright');
const {createServer}=require('node:http');
const {readFile}=require('node:fs/promises');
const {resolve,sep,extname}=require('node:path');
const assert=require('node:assert/strict');

const root=resolve(__dirname,'..','apps/web');const catalog=JSON.parse(require('node:fs').readFileSync(resolve(root,'templates/projects/catalog.json'),'utf8'));

const colors = {
  light: { selected:'rgb(216, 230, 206)',
    workspace:'rgb(242, 242, 242)', panel:'rgb(247, 247, 247)', control:'rgb(239, 239, 239)', ink:'rgb(32, 32, 32)' },
  dark: { selected:'rgb(56, 60, 56)',
    workspace:'rgb(22, 22, 22)', panel:'rgb(38, 38, 38)', control:'rgb(51, 51, 51)', ink:'rgb(237, 237, 237)' },
};

async function checkWordmark(start,scheme) {
  const wordmark=start.locator('.start-brand img:visible');
  assert.equal(await wordmark.count(),1);
  assert.equal(await wordmark.getAttribute('src'),'./assets/brand/lineae-logo.png');
  await wordmark.evaluate(img=>img.decode());
}

async function applySystemAppearance(page, scheme) {
  await page.emulateMedia({colorScheme:scheme});
  await page.waitForFunction(scheme=>document.documentElement.dataset.theme===scheme,scheme);
}

function readColors(control) {
  return control.evaluate(async el=>{
    await Promise.allSettled(el.getAnimations().map(animation=>animation.finished));
    const style=getComputedStyle(el);
    return [style.backgroundColor,style.color];
  });
}

async function openTemplates(page){
  await (await openFileRibbon(page)).locator('#open-start-page').click();
  await page.locator('#start-page[open]').waitFor();
}

const server=createServer(async(req,res)=>{
  const path=resolve(root,'.'+decodeURIComponent(new URL(req.url,'http://localhost').pathname).replace(/\/$/,'/index.html'));
  if(!path.startsWith(root+sep))return res.writeHead(403).end();
  try{
    res.setHeader('Content-Type',{'.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.html':'text/html','.png':'image/png','.svg':'image/svg+xml','.json':'application/json','.tex':'text/plain','.bib':'text/plain'}[extname(path)]??'application/octet-stream');
    res.end(await readFile(path));
  }catch{res.writeHead(404).end();}
});

(async()=>{
  await new Promise(done=>server.listen(0,'127.0.0.1',done));
  const browser=await chromium.launch({headless:true,executablePath:process.env.LINEAE_CHROMIUM_EXECUTABLE});
  try{
    const page=await browser.newPage({locale:'en-US',viewport:{width:1440,height:1000}});
    const errors=[];page.on('pageerror',error=>errors.push(error.message));
    await page.goto('http://127.0.0.1:'+server.address().port);
    await page.locator('.ProseMirror').waitFor();
    await page.evaluate(async()=>{
      const root=await navigator.storage.getDirectory();
      window.pickEmptyDirectory=async()=>{
        window.currentDirectory=await root.getDirectoryHandle('template-'+crypto.randomUUID(),{create:true});
        return window.currentDirectory;
      };
      window.showDirectoryPicker=async()=>window.pickEmptyDirectory();
    });

    const start=page.locator('#start-page');
    const templates=start.locator('[data-kind=project][data-template-id]');
    await openTemplates(page);
    assert.equal(await page.locator(':focus').getAttribute('data-start-action'),'blank');
    const footer=start.locator('footer button:visible');
    assert.deepEqual(await footer.evaluateAll(nodes=>nodes.map(node=>node.dataset.startAction)),
      ['new-project','file','project','cancel','blank']);
    await footer.first().focus();
    for(const key of ['file','project','cancel','blank']){
      await page.keyboard.press('Tab');
      assert.equal(await page.locator(':focus').getAttribute('data-start-action'),key);
      assert.equal(await page.locator(':focus').evaluate(el=>getComputedStyle(el).outlineStyle),'solid');
    }
    await page.mouse.move(0,0);
    for (const scheme of ['dark','light']) {
      await applySystemAppearance(page,scheme);
      const { workspace, ink, selected }=colors[scheme];
      for(const current of ['recent','home']){
        await start.locator('[data-start-action='+current+']').click();
        const selectedIcon=start.locator('.start-nav [aria-current] svg');
        await selectedIcon.evaluate(el=>Promise.allSettled(el.closest('button').getAnimations({subtree:true}).map(animation=>animation.finished)));
        assert.equal(await selectedIcon.evaluate(el=>getComputedStyle(el).fill),
          scheme==='dark'?'rgb(213, 218, 200)':'rgb(81, 88, 64)');
        const other=current==='recent'?'home':'recent';
        assert.equal(await start.locator('[data-start-action='+other+'] svg').evaluate(el=>getComputedStyle(el).fill),'none');
      }
      await start.locator('.desk-tabs button').first().focus();
      await checkWordmark(start,scheme);
      const actionInk=ink;
      const ordinaryFill=scheme==='light'?'rgb(255, 255, 255)':'rgb(44, 44, 44)';
      assert.deepEqual(await readColors(start.locator('.start-home').first()),[ordinaryFill,actionInk]);
      assert.deepEqual(await readColors(page.locator('html')),[workspace,ink],scheme+': workspace and ink are neutral');
      assert.deepEqual(await readColors(start.locator('.start-home footer button').first()),['rgba(0, 0, 0, 0)',actionInk],scheme+': ordinary actions are neutral');
      const home=page.locator('.tools.home-ribbon[data-ribbon-page=home]');
      for(const selector of ['[data-ribbon-group=paragraph] button[aria-pressed=true]','.style-card[aria-pressed=true]']){
        assert.deepEqual(await readColors(home.locator(selector).first()),[selected,ink],scheme+': active Home command uses the theme selection colors');
      }
      assert.deepEqual(await readColors(home.locator('.rb-find')),['rgba(0, 0, 0, 0)',ink]);
    }
    await start.locator('[data-start-action=library]').click();
    assert.equal(await start.locator('h1').textContent(),'Template library');
    await templates.first().waitFor();
    const badgeFor=id=>start.locator('[data-template-id="'+id+'"] .start-caption .start-official-class');
    for(const [id,cls] of [['elsevier-journal-en','elsarticle'],['ieee-journal-en','IEEEtran']]){
      const badge=badgeFor(id);
      assert.equal(await badge.textContent(),'Official class');
      assert.equal(await badge.getAttribute('title'),cls);
      assert.ok(await badge.evaluate(el=>{
        const name=el.parentElement.querySelector('.start-tile-name').getBoundingClientRect();
        const lang=el.parentElement.querySelector('small').getBoundingClientRect();
        const tag=el.getBoundingClientRect();
        return name.right<=lang.left && lang.top<name.bottom && lang.bottom>name.top &&
          tag.top>=Math.max(name.bottom,lang.bottom) && Math.abs(tag.left-name.left)<1;
      }),id+' keeps the language next to the title and the badge below it on the left');
    }
    assert.equal(await badgeFor('academic-paper-zh').count(),0);
    for(const scheme of ['dark','light']){
      await applySystemAppearance(page,scheme);
      await checkWordmark(start,scheme);
    }
    // Measure at rest so the panel's animated translation cannot round each row's bounds differently.
    await start.locator('.start-library-panel').evaluate(panel=>
      Promise.all(panel.getAnimations().map(animation=>animation.finished)));
    const tiles=await start.locator('[data-template-id] .start-cover').evaluateAll(nodes=>nodes.map(node=>{
      const {width,height}=node.getBoundingClientRect();
      return {width,height};
    }));
    assert.equal(tiles.length,catalog.templates.length+2);
    assert.ok(Math.abs(tiles[0].width/tiles[0].height-198/207)<0.001,'Cover panels match the design proportions');
    // Equal fractional grid tracks can differ by one Chromium layout unit.
    const layoutUnit=1/64;
    assert.ok(tiles.every(({width,height})=>
      Math.abs(width-tiles[0].width)<=layoutUnit && Math.abs(height-tiles[0].height)<=layoutUnit
    ),'Both template groups use the same card size');
    await page.setViewportSize({width:390,height:620});
    const mobileLayout=await start.evaluate(dialog=>{
      const body=dialog.querySelector('.start-library-panel');
      const footer=dialog.querySelector('[data-library-back]').getBoundingClientRect();
      return {
        fits:footer.bottom<=innerHeight,
        scrollsVertically:body.scrollHeight>body.clientHeight,
        fitsHorizontally:body.scrollWidth===body.clientWidth,
      };
    });
    assert.deepEqual(mobileLayout,{fits:true,scrollsVertically:true,fitsHorizontally:true});
    await page.setViewportSize({width:1440,height:1000});
    const firstRow=['business-plan-zh','formal-letter-en','technical-manual-zh','critical-reading-zh','physics-lab-zh'];
    const recommended=[...firstRow.map(id=>catalog.templates.find(t=>t.id===id)),...catalog.templates.filter(t=>!firstRow.includes(t.id))];
    await decodeTemplateCovers(templates);
    const cards=await templates.evaluateAll(nodes=>nodes.map(node=>{
      const image=node.querySelector('img');
      return [node.dataset.templateId,node.querySelector('.start-tile-name').textContent,image.getAttribute('src'),image.naturalWidth];
    }));
    assert.deepEqual(cards.map(([id])=>id),recommended.map(template=>template.id),'Start page lists the project catalog');
    for(const [id,,src,width] of cards){
      const template=catalog.templates.find(entry=>entry.id===id);
      assert.equal(src,template.language==='en'?template.preview:'assets/templates/editions/en/'+id+'.png');
      assert.ok(width>0,id+': preview did not load');
    }

    const editions=catalog.templates.flatMap(template=>(template.directory?['en']:['en','zh']).map(language=>({template,language})));
    for(const [index,{template,language}] of editions.entries()){
      await start.locator('[data-template-id="'+template.id+'"]').click();
      const choice=start.getByRole('combobox',{name:'Document language'});
      assert.equal(await choice.inputValue(),'en');
      await choice.selectOption(language);
      assert.equal(await start.locator('.start-name input').inputValue(),template.entry);
      await start.locator('[data-create-template]').click();
      await start.waitFor({state:'hidden'});
      const entryName=template.entry.split('/').pop();
      await page.waitForFunction(name=>document.querySelector('.tex-filename')?.textContent===name,entryName);
      assert.equal(await page.locator('[data-source-mode=body]').getAttribute('aria-pressed'),'true',template.id+': opens in Document mode');

      const directory=template.directory??(language===template.language?`templates/projects/${template.id}`:`templates/editions/${language}/${template.id}`);
      const [disk,expectedFiles]=await Promise.all([
        page.evaluate(async()=>{
          const files={};
          const walk=async(directory,prefix)=>{
            for await(const [name,handle] of directory.entries()){
              const path=prefix?prefix+'/'+name:name;
              if(handle.kind==='directory')await walk(handle,path);
              else files[path]=await (await handle.getFile()).text();
            }
          };
          await walk(window.currentDirectory,'');
          return files;
        }),
        Promise.all(template.files.map(async path=>[path,await readFile(resolve(root,directory,path),'utf8')])),
      ]);
      assert.deepEqual(disk,Object.fromEntries(expectedFiles),template.id+': project copy differs from the template source');

      const mainTextLength=await page.locator('.ProseMirror').evaluate(el=>el.innerText.trim().length);
      if(!(template.source?.package==='revtex'))assert.ok(mainTextLength>20,template.id+': main document is empty in the editor');
      if(template.id==='academic-paper-zh'){
        const cites=page.locator('.ProseMirror .cite-node');
        assert.deepEqual(await cites.allTextContents(),['[1]','[2]']);
        assert.deepEqual(await cites.evaluateAll(nodes=>nodes.map(node=>
          [node.dataset.referenceState,getComputedStyle(node).textIndent])),[['resolved','0px'],['resolved','0px']]);
      }
      if(template.id==='math-homework'){
        const author=page.locator('#document-meta .doc-author');
        const fields=language==='zh'?['姓名','学号','班级']:['Name','Student ID','Class'];
        assert.equal(await author.textContent(),fields.join('\u2003'));
        await author.focus();
        await author.blur();
        await page.locator('[data-source-mode=source]').click();
        assert.ok((await page.locator('.cm-line').allTextContents()).includes('\\author{'+fields.join('\\quad ')+'}'));
        await page.locator('[data-source-mode=body]').click();
      }
      if(index===0){
        const currentFile=page.locator('.project-file[data-path="main.tex"][aria-current=true]');
        const source=page.locator('[data-source-mode=source]');
        await source.click();
        for(const scheme of ['dark','light']){
          await applySystemAppearance(page,scheme);
          assert.equal((await readColors(currentFile))[0],colors[scheme].selected);
          await page.waitForFunction(() => {
            const selected=document.querySelector('.tex-modes [aria-pressed=true]');
            const pill=getComputedStyle(selected.parentElement,'::before');
            return selected.dataset.sourceMode==='source' && Math.abs(parseFloat(pill.left)-selected.offsetLeft)<0.1 &&
              Math.abs(parseFloat(pill.width)-selected.offsetWidth)<0.1;
          });
          assert.equal(await source.evaluate(button=>getComputedStyle(button.parentElement,'::before').backgroundColor),colors[scheme].selected);
          assert.deepEqual(await readColors(page.locator('.tex-workspace')),
            [colors[scheme].panel, colors[scheme].ink],scheme+': source workspace is neutral');
        }
        await page.locator('[data-source-mode=body]').click();
      }
      if(index<editions.length-1){
        page.once('dialog',dialog=>dialog.accept());
        await openTemplates(page);
        await start.locator('[data-start-action=library]').click();
        await start.locator('[data-template-id]').first().waitFor();
      }
    }
    assert.deepEqual(errors,[],'No page errors while creating projects from templates');
    console.log('project templates: '+editions.length+' editions created and verified');
  }finally{
    await browser.close();
    server.close();
  }
})().catch(error=>{console.error(error);process.exitCode=1;});
