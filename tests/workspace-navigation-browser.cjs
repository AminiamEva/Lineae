const {revealToolbar,openFileRibbon,revealRibbonControl,createTreeEntry}=require('./workspace-ui-helpers.cjs');
const {chromium}=require('playwright');
const installMockNativeTex=require('./native-math/mock-bridge.cjs');
const {createServer}=require('node:http');
const {readFile}=require('node:fs/promises');
const {resolve,extname,sep}=require('node:path');
const assert=require('node:assert/strict');
const root=resolve('apps/web');
const server=createServer(async(req,res)=>{
 const path=resolve(root,'.'+new URL(req.url,'http://localhost').pathname.replace(/\/$/,'/index.html'));
 if(!path.startsWith(root+sep))return res.writeHead(403).end();
 try{res.setHeader('Content-Type',{'.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.html':'text/html','.png':'image/png'}[extname(path)]??'application/octet-stream');res.end(await readFile(path));}catch{res.writeHead(404).end();}
});
async function templateCards(container){
 const cards=container.locator('[data-template-id]');
 await cards.locator('img').evaluateAll(images=>Promise.all(images.map(img=>img.decode())));
 return cards.evaluateAll(nodes=>nodes.map(card=>[card.dataset.templateId,card.textContent,card.querySelector('img').getAttribute('src')]));
}
(async()=>{
 await new Promise(done=>server.listen(0,'127.0.0.1',done));const browser=await chromium.launch({headless:true,executablePath:process.env.LINEAE_CHROMIUM_EXECUTABLE});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:1000},locale:'en-US'}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));await page.goto('http://127.0.0.1:'+server.address().port);
  await page.locator('.ProseMirror').waitFor();
  await page.locator('.ProseMirror').click();await page.keyboard.insertText('Document typing');await page.waitForTimeout(1100);
  assert.equal(await page.locator('#toolbar-collapse').evaluate(node=>node.getAttribute('aria-expanded')==='true'),true,'Document toolbar stays open while typing');
  await page.locator('#toolbar-collapse').click();assert.equal(await page.locator('#toolbar-collapse').evaluate(node=>node.getAttribute('aria-expanded')==='true'),false,'Document allows manual folding');await revealToolbar(page);
  await page.locator('#settings-open').click();
  assert.equal(await page.locator('[data-setting="editing.indentOnSave"]').isChecked(),false);
  assert.equal(await page.locator('[data-setting="interface.toolbarAutoHide"]').isChecked(),false);
  assert.equal(await page.locator('[data-setting="interface.sourceToolbarAutoHide"]').isChecked(),true);
  assert.equal(await page.locator('.document-status .tex-indent-setting').count(),0);
  await page.locator('#settings-close').click();
  await page.locator('[data-source-mode=split]').click();await page.waitForTimeout(50);
  assert.equal(await page.locator('#toolbar-collapse').evaluate(node=>node.getAttribute('aria-expanded')==='true'),false,'Split toolbar initially folds');
  assert.equal(await page.locator('.ribbon-tabs').isVisible(),true,'Tabs remain visible when folded');
  await page.evaluate(async()=>{const storage=await navigator.storage.getDirectory();window.folder=await storage.getDirectoryHandle('workspace-navigation',{create:true});window.showDirectoryPicker=async()=>folder;});
  const startPage=page.locator('#start-page');
  assert.equal(await startPage.isVisible(),false,'The browser launches the editor');
  const fileRibbon=await openFileRibbon(page);
  assert.equal(await page.locator('dialog[open]').count(),0,'The File tab stays in the editor');
  await fileRibbon.locator('#open-start-page').click();
  assert.deepEqual((await templateCards(startPage.locator('#start-document-templates'))).map(([id])=>id),['report-xetex','book-xetex'],'Start page keeps the document templates');
  const projectTemplates=startPage.locator('#start-project-templates');
  await projectTemplates.locator('[data-template-id]').first().waitFor();
  const catalog=await templateCards(projectTemplates);
  assert.deepEqual(catalog.map(([id,,cover])=>[id,cover]),[
    ['academic-paper-zh','assets/templates/projects/academic-paper-zh.png'],
    ['cs-lab-report','assets/templates/projects/cs-lab-report.png'],
    ['thesis-multifile','assets/templates/projects/thesis-multifile.png'],
    ['math-homework','assets/templates/projects/math-homework.png'],
  ]);
  await page.keyboard.press('Escape');
  await startPage.waitFor({state:'hidden'});
  assert.match(await page.locator('.cm-content').textContent(),/Document typing/,'Leaving the start page preserves the source workspace');
  await openFileRibbon(page);
  page.once('dialog',d=>d.accept());await fileRibbon.locator('#project-new').click();
  await page.waitForFunction(()=>document.querySelector('.project-file[data-path="main.tex"]'));
  assert.equal(await page.locator('[data-source-mode=body]').getAttribute('aria-pressed'),'true','Opening project always enters Document');
  assert.equal(await page.locator('#toolbar-collapse').evaluate(node=>node.getAttribute('aria-expanded')==='true'),true,'Project Document toolbar starts open');
  const disk=await page.evaluate(async()=>(await (await folder.getFileHandle('main.tex')).getFile()).text());
  assert.match(disk,/\\usepackage\[margin=2\.2cm\]\{geometry\}/,'Fresh project writes Normal margins');
  await page.locator('#settings-open').click();assert.equal(await page.locator('[data-document-setting=marginPreset]').inputValue(),'normal');
  await page.locator('#settings-close').click();
  if(!await page.locator('#project-explorer').isVisible())await page.locator('#project-toggle').click();
  for(const key of ['files','includes','outline','citations'])assert.equal(await page.locator('#sidebar-'+key+'>summary').count(),1);
  await page.locator('[data-source-mode=split]').click();
  await page.locator('.project-tree').click({button:'right'});await page.getByRole('menuitem',{name:/^(新建文件|New file)$/}).click();
  await createTreeEntry(page,'chapter.tex');assert.equal(await page.locator('[data-source-mode=split]').getAttribute('aria-pressed'),'true','New file preserves Split');
  assert.equal(await page.evaluate(()=>!!document.activeElement.closest('.tex-code')),true,'New Source file focuses the document body');await page.keyboard.insertText('\\section{Chapter heading}\nChapter body.');await page.locator('[data-source-mode=body]').click();
  await page.locator('#sidebar-outline [data-heading-position]').filter({hasText:'Chapter heading'}).waitFor();
  await page.locator('.project-file[data-path="main.tex"]').click();assert.equal(await page.locator('[data-source-mode=body]').getAttribute('aria-pressed'),'true','Existing file preserves Document');
  await page.locator('[data-include-target]').selectOption({label:'chapter.tex'});await page.locator('[data-include-add]').click();
  await page.locator('[data-project-region][data-file-path="chapter.tex"]').waitFor();
  assert.match(await page.locator('.ProseMirror').innerText(),/Chapter heading/);
  await page.locator('.include-row [aria-label="Remove reference (keep file)"]').click();
  await page.waitForFunction(()=>!document.querySelector('[data-project-region][data-file-path="chapter.tex"]'));
  assert.equal(await page.locator('.project-file[data-path="chapter.tex"]').count(),1);
  await page.locator('.project-tree').click({button:'right'});await page.getByRole('menuitem',{name:/^(新建文件|New file)$/}).click();
  await page.locator('[data-add-files-tab=template]').click();
  const addFiles=page.locator('.add-files-dialog');
  assert.deepEqual((await templateCards(addFiles)).map(([id,,cover])=>[id,cover]),[
    ['report-xetex','assets/templates/report-xetex.png'],['book-xetex','assets/templates/book-xetex.png'],
  ],'File templates remain available when adding a file');
  await addFiles.locator('[data-template-id=report-xetex]').click();
  await page.locator('.project-file[data-path="report.tex"]').waitFor();
  const report=await readFile(resolve(root,'templates/bare-report-xetex.tex'),'utf8');
  assert.equal(await page.evaluate(async()=>(await (await folder.getFileHandle('report.tex')).getFile()).text()),report);
  await page.locator('#sidebar-includes>summary').click();await page.locator('#settings-open').click();
  assert.equal(await page.locator('[data-setting="interface.sidebar.includes"]').isChecked(),false,'Section state is stored in YAML');await page.locator('#settings-close').click();
  const ribbonBox=await page.locator('.floating-toolbar').boundingBox(),sidebarBox=await page.locator('#project-explorer').boundingBox();
  assert.ok(Math.abs(ribbonBox.x+ribbonBox.width/2-(1440+sidebarBox.width)/2)<2,'Toolbar centered over editing surface');
  const desktop=await browser.newPage({viewport:{width:1280,height:900},locale:'en-US'});
  desktop.on('pageerror',e=>errors.push(e.message));
  await desktop.addInitScript(installMockNativeTex);
  await desktop.addInitScript(()=>{
   window.__LINEAE_DESKTOP_ENGINE_TOGGLE__=true;
   window.startTitles=[];
   window.lineaeDesktop={
    isMac:false,
    setTitle:async(name,dirty)=>startTitles.push({name,dirty}),
    onMenuAction:async fn=>{window.menuAction=fn;},
    onCloseRequested:async fn=>{window.closeRequest=fn;},
    quitApp:async()=>{window.exitRequests++;},
    closeWindow:async()=>{window.exitRequests++;},
    onFinderOpen:async()=>{},
    async takeFinderDocument(){
     if(!new URLSearchParams(location.search).has('finder')||window.finderDelivered)return null;
     window.finderDelivered=true;
     const name='finder.tex';
     const text='\\documentclass{article}\n\\begin{document}\nOpened from Finder\n\\end{document}\n';
     return {file:new File([text],name),handle:{name}};
    },
   };
   window.openAttempts=0;
   window.showOpenFilePicker=async()=>{openAttempts++;throw new DOMException('Cancelled','AbortError');};
  });
  const url='http://127.0.0.1:'+server.address().port;
  await desktop.goto(url);
  await desktop.locator('#native-tex-toggle').waitFor({state:'attached'});
  assert.equal(await desktop.locator('#native-tex-toggle').getAttribute('data-engine'),'xe','A fresh desktop uses XeLaTeX');
  assert.equal(await desktop.locator('.ProseMirror').getAttribute('data-paragraph-profile'),'xelatex');
  assert.equal(await desktop.locator('#native-tex-preview').isVisible(),false);
  await desktop.locator('#start-page[open]').waitFor();
  await desktop.keyboard.press('Escape');
  await desktop.locator('#start-page[open]').waitFor({state:'hidden'});
  assert.equal(await desktop.locator('dialog[open]').count(),0,'Dismissing the start page returns to the document');
  await desktop.waitForFunction(()=>startTitles.some(({name,dirty})=>name==='lineae.tex'&&dirty));
  await desktop.locator('#settings-open').click();
  assert.equal(await desktop.locator('[data-setting="typesetting.defaultEngine"]').inputValue(),'xelatex');
  await desktop.locator('#settings-close').click();
  await desktop.keyboard.press('Control+o');
  await desktop.waitForFunction(()=>openAttempts===1);
  assert.equal(await desktop.locator('dialog[open]').count(),0,'Cancelling the system picker leaves the editor in place');

  await desktop.locator('[data-source-mode=source]').click();
  const desktopSource=desktop.locator('.cm-content');
  await desktopSource.click();await desktop.keyboard.press('Control+End');await desktop.keyboard.insertText('% Keep this draft');
  await desktop.evaluate(()=>{
    window.exitRequests=0;
    menuAction('new');
  });
  const confirmation=desktop.locator('.save-changes-dialog[open]');
  await confirmation.waitFor();
  await desktop.evaluate(()=>{closeRequest();menuAction('quit');});
  await desktop.waitForTimeout(100);
  assert.match(await desktopSource.textContent(),/Keep this draft/,'Draft must survive while the desktop prompt is pending');
  assert.equal(await confirmation.count(),1);
  assert.equal(await desktop.evaluate(()=>exitRequests),0);
  await confirmation.locator('[data-save-choice=cancel]').click();
  await desktopSource.press('End');await desktop.keyboard.insertText(' still editable');
  assert.match(await desktopSource.textContent(),/Keep this draft still editable/);
  await desktop.evaluate(()=>menuAction('quit'));
  await confirmation.locator('[data-save-choice=discard]').click();
  await desktop.waitForFunction(()=>exitRequests===1);

  await desktop.goto(url+'/?finder=1');
  await desktop.locator('.ProseMirror').getByText('Opened from Finder',{exact:true}).waitFor({state:'attached'});
  await desktop.waitForFunction(()=>startTitles.some(({name,dirty})=>name==='finder.tex'&&!dirty));
  await desktop.close();

  const fallback=await browser.newPage({viewport:{width:390,height:810},locale:'en-US'});
  fallback.on('pageerror',e=>errors.push(e.message));
  await fallback.addInitScript(()=>{window.showOpenFilePicker=undefined;});
  await fallback.goto(url);
  await openFileRibbon(fallback);
  const browse=await revealRibbonControl(fallback,'file-document',fallback.locator('[data-tool=open]'));
  const choose=fallback.waitForEvent('filechooser');
  await browse.click();
  await (await choose).setFiles({name:'local.tex',mimeType:'text/plain',
    buffer:Buffer.from('\\documentclass{article}\n\\begin{document}\nBrowser file selection\n\\end{document}\n')});
  await fallback.locator('.ProseMirror').getByText('Browser file selection',{exact:true}).waitFor();
  assert.equal(await fallback.locator('input[type=file]').count(),1,'The editor reuses the local file chooser');
  await fallback.close();
  assert.deepEqual(errors,[]);console.log('PASS: file ribbon, template picker, project navigation, native startup and browser file chooser');
 }finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;server.close();});
