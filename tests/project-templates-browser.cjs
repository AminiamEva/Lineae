const {revealToolbar}=require('./workspace-ui-helpers.cjs');
const {chromium}=require('playwright');
const {createServer}=require('node:http');
const {readFile}=require('node:fs/promises');
const {resolve,sep,extname}=require('node:path');
const assert=require('node:assert/strict');

const root=resolve(__dirname,'..','apps/web');const catalog=JSON.parse(require('node:fs').readFileSync(resolve(root,'templates/projects/catalog.json'),'utf8'));

async function openStartPage(page){
  await revealToolbar(page);
  await page.locator('[data-group=files]').click();
  await page.locator('#start-page [data-start-action=new]').click();
}

const server=createServer(async(req,res)=>{
  const path=resolve(root,'.'+new URL(req.url,'http://localhost').pathname.replace(/\/$/,'/index.html'));
  if(!path.startsWith(root+sep))return res.writeHead(403).end();
  try{
    res.setHeader('Content-Type',{'.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.html':'text/html','.png':'image/png','.json':'application/json','.tex':'text/plain','.bib':'text/plain'}[extname(path)]??'application/octet-stream');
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
    const templates=start.locator('#start-project-templates');
    await openStartPage(page);
    await templates.locator('[data-template-id]').first().waitFor();
    const cards=await templates.locator('[data-template-id]').evaluateAll(async nodes=>{
      await Promise.all(nodes.map(node=>node.querySelector('img').decode()));
      return nodes.map(node=>{
      const image=node.querySelector('img');
      return [node.dataset.templateId,node.querySelector('.tex-template-name').textContent,image.getAttribute('src'),image.naturalWidth];
      });
    });
    assert.deepEqual(cards.map(([id])=>id),catalog.templates.map(template=>template.id),'Start page lists the template catalog');
    for(const [id,,src,width] of cards){
      const template=catalog.templates.find(entry=>entry.id===id);
      assert.equal(src,template.preview);
      assert.ok(width>0,id+': preview did not load');
    }

    for(const template of catalog.templates){
      await start.locator('[data-template-id="'+template.id+'"]').click();
      await start.waitFor({state:'hidden'});
      await page.waitForFunction(()=>document.querySelector('.tex-filename')?.textContent==='main.tex');
      assert.equal(await page.locator('[data-source-mode=body]').getAttribute('aria-pressed'),'true',template.id+': opens in Document mode');

      const disk=await page.evaluate(async()=>{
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
      });
      const expected={};
      for(const path of template.files)expected[path]=await readFile(resolve(root,'templates/projects',template.id,path),'utf8');
      assert.deepEqual(disk,expected,template.id+': project copy differs from the template source');

      const mainText=await page.locator('.ProseMirror').innerText();
      assert.ok(mainText.trim().length>20,template.id+': main document is empty in the editor');
      if(template.id!==catalog.templates.at(-1).id){
        page.once('dialog',dialog=>dialog.accept());
        await openStartPage(page);
        await start.locator('[data-template-id]').first().waitFor();
      }
    }
    assert.deepEqual(errors,[],'No page errors while creating projects from templates');
    console.log('project templates: '+catalog.templates.length+' created and verified');
  }finally{
    await browser.close();
    server.close();
  }
})().catch(error=>{console.error(error);process.exitCode=1;});
