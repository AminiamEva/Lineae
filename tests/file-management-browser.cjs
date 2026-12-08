const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {readFile}=require('node:fs/promises');
const {extname,resolve,sep}=require('node:path');
const {chromium}=require('playwright');

const root=resolve(__dirname,'..','apps/web');
const mime={'.html':'text/html','.mjs':'text/javascript','.js':'text/javascript','.css':'text/css'};
const source=body=>'\\documentclass{article}\r\n\\begin{document}\r\n'+body+'\r\n\\end{document}\r\n';
const server=createServer(async(req,res)=>{
  const pathname=new URL(req.url,'http://localhost').pathname;
  const path=resolve(root,'.'+(pathname==='/'?'/index.html':pathname));
  if(!path.startsWith(root+sep))return res.writeHead(403).end();
  try {
    const bytes=await readFile(path);
    res.writeHead(200,{'Content-Type':mime[extname(path)]??'application/octet-stream'}).end(bytes);
  }catch{res.writeHead(404).end();}
});

async function verify(page,url) {
  const first=source('Draft A');
  const updated=source('Edited on disk');
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.goto(url);
  await page.locator('.ProseMirror').waitFor();
  await page.evaluate(async first=>{
    const root=await navigator.storage.getDirectory();
    window.writeFile=async(directory,name,text)=>{
      const handle=await directory.getFileHandle(name,{create:true});
      const writer=await handle.createWritable();
      await writer.write(text);
      await writer.close();
    };
    const project=await root.getDirectoryHandle('Book project',{create:true});
    await writeFile(root,'notes.tex',first);
    await writeFile(project,'main.tex',first);
    window.showOpenFilePicker=async()=>[await root.getFileHandle('notes.tex')];
  },first);
  const file=page.locator('#start-page');
  const action=key=>file.locator('[data-start-action='+key+']');
  const fileButton=page.locator('[data-group=files]');
  const row=name=>file.locator('.start-recent').filter({has:page.getByText(name,{exact:true})});
  const choose=command=>page.locator('.save-changes-dialog[open] [data-save-choice='+command+']').click();
  const closed=()=>file.waitFor({state:'hidden'});
  const opened=()=>file.waitFor({state:'visible'});
  const goToFile=async()=>{await fileButton.click();await opened();};

  await page.keyboard.press('Control+o');
  await opened();
  assert.equal(await file.locator('h1').textContent(),'Open');
  await action('file').click();
  await closed();
  await goToFile();
  await row('notes.tex').locator('[data-recent-action=favorite]').click();
  await action('favorites').click();
  await row('notes.tex').waitFor();
  await page.keyboard.press('Escape');
  await closed();
  await page.evaluate(async updated=>{
    await writeFile(await navigator.storage.getDirectory(),'notes.tex',updated);
  },updated);
  await page.reload();
  await goToFile();
  await action('favorites').click();
  await row('notes.tex').locator('.start-recent-open').click();
  await closed();
  await page.locator('.ProseMirror').getByText('Edited on disk').waitFor();

  // Cancelling Close leaves the document and its original disk bytes available.
  await page.locator('[data-source-mode=source]').click();
  const editor=page.locator('.cm-content');
  await editor.press('Control+End');
  await page.keyboard.insertText('% unsaved');
  await goToFile();
  await action('close').click();
  await choose('cancel');
  await page.keyboard.press('Escape');
  await closed();
  assert.match(await editor.textContent(),/% unsaved/);
  assert.equal(await page.evaluate(async()=>{
    const root=await navigator.storage.getDirectory();
    return (await (await root.getFileHandle('notes.tex')).getFile()).text();
  }),updated);

  // A failed write on Close may not discard the draft or overwrite a disk edit.
  const conflict=source('External replacement');
  await page.evaluate(async conflict=>{
    const root=await navigator.storage.getDirectory();
    const writer=await (await root.getFileHandle('notes.tex')).createWritable();
    await writer.write(conflict);
    await writer.close();
  },conflict);
  await goToFile();
  await action('close').click();
  await choose('save');
  await file.locator('.start-status').filter({hasText:'File changed on disk'}).waitFor();
  assert.match(await editor.textContent(),/% unsaved/);

  await page.evaluate(()=>{
    window.showSaveFilePicker=async()=>await (await navigator.storage.getDirectory()).getFileHandle('copy.tex',{create:true});
  });
  await action('save-as').click();
  await closed();
  assert.equal(await page.locator('.tex-filename').textContent(),'copy.tex');
  await editor.press('Control+End');
  await page.keyboard.insertText(' then saved');
  await goToFile();
  await action('close').click();
  await choose('save');
  await file.locator('h1').filter({hasText:'Home'}).waitFor();
  await page.waitForFunction(()=>document.querySelector('#start-page').getAttribute('aria-busy')==='false');
  const disk=await page.evaluate(async()=>{
    const root=await navigator.storage.getDirectory();
    return Promise.all(['notes.tex','copy.tex'].map(async name=>(await (await root.getFileHandle(name)).getFile()).text()));
  });
  assert.deepEqual(disk,[conflict,updated+'% unsaved then saved']);

  await action('blank').click();
  await closed();
  await page.locator('[data-source-mode=source]').click();
  await editor.press('Control+End');
  await page.keyboard.insertText('% another draft');
  await page.evaluate(()=>{
    window.showSaveFilePicker=async()=>{throw new DOMException('Cancelled','AbortError');};
  });
  await goToFile();
  await action('close').click();
  await choose('save');
  await file.locator('.start-status').filter({hasText:'Save cancelled'}).waitFor();
  assert.match(await editor.textContent(),/% another draft/);
  await action('close').click();
  await choose('discard');
  await page.waitForFunction(()=>document.querySelector('#start-page').getAttribute('aria-busy')==='false');

  await page.evaluate(()=>{
    window.showDirectoryPicker=async()=>(await navigator.storage.getDirectory()).getDirectoryHandle('Book project');
  });
  await action('project').click();
  await closed();
  await page.locator('.project-file[data-path="main.tex"]').waitFor();
  await page.locator('[data-source-mode=source]').click();
  await editor.press('Control+End');
  await page.keyboard.insertText('% project edit');
  await goToFile();
  await action('save').click();
  await closed();
  assert.match(await page.evaluate(async()=>{
    const dir=await showDirectoryPicker();
    return (await (await dir.getFileHandle('main.tex')).getFile()).text();
  }),/% project edit/);
  await goToFile();
  await row('Book project').waitFor();
  await action('close').click();
  await page.waitForFunction(()=>document.querySelector('#project-explorer').dataset.state==='empty');
  await row('Book project').locator('.start-recent-open').click();
  await closed();
  await page.locator('.project-file[data-path="main.tex"]').waitFor();
  await goToFile();
  await row('copy.tex').locator('[data-recent-action=remove]').click();
  await row('copy.tex').waitFor({state:'detached'});
  assert.deepEqual(await page.evaluate(async()=>{
    const handle=await (await navigator.storage.getDirectory()).getFileHandle('copy.tex');
    return (await handle.getFile()).text();
  }),disk[1],'Removing a recent item leaves the actual file intact');
  await page.setViewportSize({width:390,height:790});
  assert.equal(await file.evaluate(node=>node.scrollWidth<=innerWidth&&node.scrollHeight<=innerHeight),true);
  assert.deepEqual(errors,[]);
  console.log('PASS File page, favorites, disk conflicts, close choices, Save As, project saves, recent projects and mobile layout');
}

(async()=>{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  let browser;
  try{
    browser=await chromium.launch({headless:true,executablePath:process.env.LINEAE_CHROMIUM_EXECUTABLE});
    const page=await browser.newPage({locale:'en-US',viewport:{width:1400,height:920}});
    const url='http://127.0.0.1:'+server.address().port;
    assert.deepEqual(await (await page.request.get(url+'/editor.mjs')).body(),await readFile(resolve(root,'editor.mjs')));
    await verify(page,url);
  }finally{await browser?.close();server.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
