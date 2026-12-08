const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {readFile}=require('node:fs/promises');
const {extname,resolve,sep}=require('node:path');
const {chromium}=require('playwright');
const {openFileRibbon}=require('./workspace-ui-helpers.cjs');

const root=resolve(__dirname,'..','apps/web');
const mime={'.html':'text/html','.mjs':'text/javascript','.js':'text/javascript','.css':'text/css'};
const seed='\uFEFF\\documentclass{article}\r\n\\begin{document}\r\nOriginal.\r\n\\end{document}\r\n';
const server=createServer(async(req,res)=>{
  const url=new URL(req.url,'http://localhost');
  const path=resolve(root,'.'+(url.pathname==='/'?'/index.html':url.pathname));
  if(!path.startsWith(root+sep))return res.writeHead(403).end();
  try{res.writeHead(200,{'Content-Type':mime[extname(path)]??'application/octet-stream'}).end(await readFile(path));}
  catch{res.writeHead(404).end();}
});

async function fixture(page,url) {
  await page.goto(url);
  await page.locator('.document-page .ProseMirror').waitFor();
  await page.evaluate(async()=>{
    const storage=await navigator.storage.getDirectory();
    const directory=await storage.getDirectoryHandle('shared-project',{create:true});
    window.readFixture=async name=>{
      const handle=await (name==='main.tex'?directory:storage).getFileHandle(name);
      return Array.from(new Uint8Array(await (await handle.getFile()).arrayBuffer()));
    };
    window.writeFixture=async(text)=>{
      const handle=await directory.getFileHandle('main.tex',{create:true});
      const stream=await handle.createWritable();
      await stream.write(text);await stream.close();
    };
    window.showOpenFilePicker=async()=>[await directory.getFileHandle('main.tex')];
    window.showDirectoryPicker=async()=>directory;
    window.showSaveFilePicker=async()=>window.pickOriginal
      ?directory.getFileHandle('main.tex')
      :storage.getFileHandle('copied.tex',{create:true});
    // Model a browser that ignores the exclusive stream flag. The handles,
    // IndexedDB identities, Web Locks and swap-file commits remain real.
    const createWritable=FileSystemFileHandle.prototype.createWritable;
    FileSystemFileHandle.prototype.createWritable=async function(options){
      if(this.name==='main.tex')window.requestedWriteMode=options?.mode;
      const writer=await createWritable.call(this,{...options,mode:'siloed'});
      if(!window.pauseWrite||this.name!=='main.tex')return writer;
      window.pauseWrite=false;
      return {
        async write(bytes){
          await writer.write(bytes);
          await new Promise(resolve=>{window.finishWrite=resolve;});
        },
        close:()=>writer.close(),
        abort:()=>writer.abort(),
      };
    };
  });
}

async function edit(page,text) {
  await page.locator('[data-source-mode=source]').click();
  await page.locator('.cm-content').press('Control+End');
  await page.keyboard.insertText(text);
}

const conflict=(page,action)=>page.locator('[data-file-conflict='+action+']');
const disk=async(page,name='main.tex')=>Buffer.from(await page.evaluate(name=>readFixture(name),name)).toString();
const status=page=>page.locator('#status');
const saved=page=>page.waitForFunction(()=>document.querySelector('#status').textContent==='Saved');

async function verify(context,url) {
  const [first,second,project]=await Promise.all([context.newPage(),context.newPage(),context.newPage()]);
  const errors=[];
  for(const page of [first,second,project])page.on('pageerror',error=>errors.push(error.message));
  await Promise.all([first,second,project].map(page=>fixture(page,url)));
  await first.evaluate(text=>writeFixture(text),seed);
  const ribbon=await openFileRibbon(first);
  assert.equal(await first.locator('dialog[open]').count(),0,'File tab uses the existing ribbon');
  await ribbon.locator('[data-tool=open]').click();
  await first.locator('.ProseMirror').getByText('Original.',{exact:true}).waitFor();
  await second.keyboard.press('Control+o');
  await second.locator('.ProseMirror').getByText('Original.',{exact:true}).waitFor();
  await (await openFileRibbon(project)).locator('#project-open').click();
  await project.locator('.project-file[data-path="main.tex"]').waitFor();
  await Promise.all([edit(first,'% first draft'),edit(second,'% second draft'),edit(project,'% project draft')]);

  await first.evaluate(()=>{window.pauseWrite=true;});
  await first.keyboard.press('Control+s');
  await first.waitForFunction(()=>typeof window.finishWrite==='function');
  await Promise.all([second.keyboard.press('Control+s'),project.keyboard.press('Control+s')]);
  await Promise.all([conflict(second,'retry').waitFor(),conflict(project,'retry').waitFor()]);
  assert.equal(await first.evaluate(()=>window.requestedWriteMode),'exclusive');
  assert.equal(await disk(first),seed,'A staged write has not committed and other editors cannot publish');
  await first.evaluate(()=>finishWrite());
  await saved(first);
  assert.equal(await disk(first),seed+'% first draft');

  await conflict(second,'retry').click();
  await conflict(second,'reload').waitFor();
  assert.match(await status(second).textContent(),/File changed on disk/);
  assert.match(await second.locator('.cm-content').textContent(),/second draft/);
  await conflict(second,'reload').click();
  await second.locator('.editor-dialog').getByRole('button',{name:'Cancel'}).click();
  assert.match(await second.locator('.cm-content').textContent(),/second draft/);

  await second.evaluate(()=>{window.pickOriginal=true;});
  await conflict(second,'copy').click();
  await status(second).filter({hasText:'Choose a different name or location'}).waitFor();
  assert.equal(await disk(first),seed+'% first draft');
  await second.evaluate(()=>{window.pickOriginal=false;});
  await conflict(second,'copy').click();
  await saved(second);
  assert.equal(await second.locator('.tex-filename').textContent(),'copied.tex');
  assert.equal(await disk(second,'copied.tex'),seed+'% second draft');
  await second.locator('.cm-content').press('Control+End');
  await second.keyboard.insertText(' persists');
  assert.match(await second.locator('.cm-content').textContent(),/second draft persists/);
  await second.keyboard.press('Control+s');
  await second.locator('.document-status-save').waitFor({state:'hidden'});
  await saved(second);
  assert.equal(await disk(second,'copied.tex'),seed+'% second draft persists');
  assert.equal(await disk(first),seed+'% first draft');

  await conflict(project,'retry').click();
  await conflict(project,'reload').waitFor();
  assert.match(await project.locator('.cm-content').textContent(),/project draft/);
  project.once('dialog',dialog=>dialog.accept());
  await conflict(project,'reload').click();
  await project.waitForFunction(()=>document.querySelector('.cm-content').textContent.includes('first draft'));
  assert.doesNotMatch(await project.locator('.cm-content').textContent(),/project draft/);
  assert.equal(await disk(first),seed+'% first draft');

  await first.locator('.cm-content').press('Control+End');
  await first.keyboard.insertText(' still unsaved');
  await first.evaluate(()=>{window.finishWrite=null;window.pauseWrite=true;});
  await first.keyboard.press('Control+s');
  await first.waitForFunction(()=>typeof window.finishWrite==='function');
  const external=seed+'% independent disk update';
  await second.evaluate(text=>writeFixture(text),external);
  await first.evaluate(()=>finishWrite());
  await conflict(first,'reload').waitFor();
  assert.equal(await disk(first),external,'An independent write during staging is not overwritten');
  assert.match(await first.locator('.cm-content').textContent(),/first draft still unsaved/);

  await openFileRibbon(first);
  const fileTab=first.locator('.ribbon-tabs [data-group=files]');
  assert.equal(await first.evaluate(()=>getComputedStyle(document.documentElement).getPropertyValue('--brand-green').trim()),'#d5dac8');
  assert.equal(await fileTab.evaluate(node=>getComputedStyle(node).backgroundColor),'rgb(213, 218, 200)');
  await first.emulateMedia({colorScheme:'dark'});
  await first.waitForFunction(()=>document.documentElement.dataset.theme==='dark');
  const darkColor=await fileTab.evaluate(node=>getComputedStyle(node).backgroundColor);
  const [red,green,blue]=darkColor.match(/\d+/g).map(Number);
  assert.ok(green>red&&green>blue,'Dark selection uses a logo-green shade');
  await first.setViewportSize({width:390,height:790});
  assert.equal(await first.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  assert.deepEqual(errors,[]);
  console.log('PASS File ribbon, direct open, serialized multi-editor saves, explicit copy and reload, exact bytes, and logo-green light and dark UI');
}

(async()=>{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  let browser;
  try{
    browser=await chromium.launch({headless:true,executablePath:process.env.LINEAE_CHROMIUM_EXECUTABLE});
    const context=await browser.newContext({locale:'en-US',colorScheme:'light',viewport:{width:1440,height:920}});
    const url='http://127.0.0.1:'+server.address().port;
    assert.deepEqual(await (await context.request.get(url+'/editor.mjs')).body(),await readFile(resolve(root,'editor.mjs')));
    await verify(context,url);
  }finally{await browser?.close();server.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
