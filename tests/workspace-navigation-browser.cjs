const {revealToolbar,createTreeEntry}=require('./workspace-ui-helpers.cjs');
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
  await revealToolbar(page);await page.locator('[data-group=files]').click();
  const start=page.locator('#start-page');
  assert.equal(await start.isVisible(),false,'The browser launches the editor');
  await page.locator('#open-start-page').click();
  await start.waitFor();
  const catalog=await templateCards(start);
  assert.deepEqual(catalog.map(([id,,cover])=>[id,cover]),[
    ['report-xetex','assets/templates/report-xetex.png'],['book-xetex','assets/templates/book-xetex.png'],
  ]);
  await page.keyboard.press('Escape');
  await start.waitFor({state:'hidden'});
  assert.match(await page.locator('.cm-content').textContent(),/Document typing/,'Leaving the start page preserves the source workspace');
  await page.locator('#open-start-page').click();
  page.once('dialog',d=>d.accept());await start.locator('[data-template-id=book-xetex]').click();
  await start.waitFor({state:'hidden'});
  await revealToolbar(page);await page.locator('[data-source-mode=source]').click();
  const book=await readFile(resolve(root,'templates/bare-book-xetex.tex'),'utf8');
  assert.equal(await page.locator('.cm-content').evaluate(content=>Array.from(content.children,line=>line.textContent).join('\n')),book.replace(/\r\n/g,'\n'));
  await revealToolbar(page);await page.locator('[data-group=files]').click();await page.locator('#open-start-page').click();
  page.once('dialog',d=>d.accept());await start.locator('[data-start-action=new-project]').click();
  await start.waitFor({state:'hidden'});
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
  assert.deepEqual(await templateCards(addFiles),catalog,'Both entry points show the same names and compiled covers');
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
   window.showOpenFilePicker=async()=>{throw new DOMException('Cancelled','AbortError');};
  });
  const url='http://127.0.0.1:'+server.address().port;
  await desktop.goto(url);
  const launch=desktop.locator('#start-page');
  await launch.waitFor();
  await desktop.waitForFunction(()=>startTitles.some(({name,dirty})=>name===''&&!dirty));
  assert.equal(await desktop.evaluate(()=>nativeProbe.calls.some(({command})=>command==='native_tex_open')),false,
    'Desktop startup waits to typeset until a document is shown');
  await launch.locator('[data-start-action=file]').click();
  await desktop.waitForFunction(()=>document.querySelector('#start-page').getAttribute('aria-busy')==='false');
  assert.equal(await launch.isVisible(),true,'Cancelling the picker keeps the start page open');
  await launch.locator('[data-start-action=blank]').click();
  await launch.waitFor({state:'hidden'});
  await desktop.waitForFunction(()=>document.querySelector('#native-tex-preview')?.dataset.state==='current');
  assert.equal(await desktop.locator('#native-tex-preview').isVisible(),false);
  const body=desktop.locator('.document-page .ProseMirror');
  await body.click();
  await desktop.keyboard.type('Hello world');
  await desktop.waitForFunction(()=>document.querySelector('#native-tex-preview').dataset.state==='current');
  assert.equal(await body.evaluate(el=>el.contains(document.activeElement)&&el.editor.state.doc.textContent.includes('Hello world')),true);
  await desktop.waitForFunction(()=>startTitles.some(({name,dirty})=>name==='lineae.tex'&&dirty));

  const openCount=()=>desktop.evaluate(()=>nativeProbe.calls.filter(({command})=>command==='native_tex_open').length);
  const openBefore=await openCount();
  await desktop.locator('[data-source-mode=split]').click();
  await desktop.locator('#native-tex-preview[data-split] canvas').first().waitFor();
  await desktop.locator('[data-source-mode=body]').click();
  await body.waitFor();
  assert.equal(await openCount(),openBefore,'Switching proof views reuses the open document session');
  await desktop.locator('[data-source-mode=source]').click();
  const desktopSource=desktop.locator('.cm-content');
  await desktopSource.click();await desktop.keyboard.press('Control+End');await desktop.keyboard.insertText('% Keep this draft');
  await desktop.evaluate(()=>{
    window.exitRequests=0;window.prompts=0;
    window.confirm=()=>{prompts++;return new Promise(resolve=>{window.answerDiscard=resolve;});};
    menuAction('new');
  });
  await desktop.waitForFunction(()=>window.prompts===1);
  await desktop.evaluate(()=>{closeRequest();menuAction('quit');});
  await desktop.waitForTimeout(100);
  assert.match(await desktopSource.textContent(),/Keep this draft/,'Draft must survive while the desktop prompt is pending');
  assert.deepEqual(await desktop.evaluate(()=>[prompts,exitRequests]),[1,0]);
  await desktop.evaluate(()=>answerDiscard(false));
  await desktopSource.press('End');await desktop.keyboard.insertText(' still editable');
  assert.match(await desktopSource.textContent(),/Keep this draft still editable/);
  await desktop.evaluate(()=>menuAction('quit'));
  await desktop.waitForFunction(()=>prompts===2);
  await desktop.evaluate(()=>answerDiscard(true));
  await desktop.waitForFunction(()=>exitRequests===1);

  await desktop.goto(url+'/?finder=1');
  await desktop.locator('.ProseMirror').getByText('Opened from Finder',{exact:true}).waitFor({state:'attached'});
  await launch.waitFor({state:'hidden'});
  await desktop.waitForFunction(()=>startTitles.some(({name,dirty})=>name==='finder.tex'&&!dirty));
  const repeated='好了朱墨涵坏坏感觉没有那么'.repeat(40);
  const wrappedSource='\\documentclass[UTF8]{ctexart}\n\\usepackage[margin=22.3mm,paperwidth=12.2cm]{geometry}\n\\begin{document}\n前页\n\\newpage\n\n'+repeated+'\n\\end{document}';
  await desktop.locator('input#file').setInputFiles({name:'wrapped.tex',mimeType:'text/plain',buffer:Buffer.from(wrappedSource)});
  const wrapped=body.locator('p').filter({hasText:repeated.slice(0,12)}).first();
  await desktop.locator('.document-status input[type=range]').evaluate(el=>{el.value='146';el.dispatchEvent(new Event('input',{bubbles:true}));});
  await wrapped.scrollIntoViewIfNeeded();
  await desktop.evaluate(()=>document.fonts.ready);
  const rows=await wrapped.evaluate(block=>{
    const range=document.createRange(),walker=document.createTreeWalker(block,NodeFilter.SHOW_TEXT),rows=new Map();
    while(walker.nextNode()){
      const node=walker.currentNode;
      if(node.parentElement.closest('.ProseMirror-widget'))continue;
      for(let i=0;i<node.length;i++){
        range.setStart(node,i);range.setEnd(node,i+1);
        const rect=range.getBoundingClientRect(),y=rect.top+rect.height/2;
        if(y<160||y>innerHeight-100)continue;
        rows.set(y,{x:rect.right,y,head:block.closest('.ProseMirror').editor.view.posAtDOM(node,i+1)});
      }
    }
    return [...rows.values()];
  });
  const row=rows[1];
  await desktop.mouse.click(row.x+4,row.y);
  await desktop.waitForFunction(({x,y,head})=>{
    const box=document.querySelector('.document-caret').getBoundingClientRect();
    return document.querySelector('.document-page .ProseMirror').editor.state.selection.head===head &&
      Math.abs(box.x-x)<3 && box.top<=y && box.bottom>=y;
  },row);
  await desktop.mouse.move(row.x-80,row.y);await desktop.mouse.down();
  await desktop.mouse.move(rows[3].x-75,rows[3].y,{steps:8});await desktop.mouse.up();
  await desktop.waitForFunction(()=>document.querySelectorAll('.document-selection span').length===3);
  await desktop.close();

  const fallback=await browser.newPage({viewport:{width:390,height:810},locale:'en-US'});
  fallback.on('pageerror',e=>errors.push(e.message));
  await fallback.addInitScript(()=>{window.showOpenFilePicker=undefined;});
  await fallback.goto(url);
  await revealToolbar(fallback);
  await fallback.locator('[data-group=files]').click();
  const openStart=fallback.locator('#open-start-page');
  if(!await openStart.isVisible())await fallback.locator('[data-ribbon-group=file-document] .ribbon-group-toggle').click();
  await openStart.click();
  const choose=fallback.waitForEvent('filechooser');
  await fallback.locator('#start-page [data-start-action=file]').click();
  await (await choose).setFiles({name:'local.tex',mimeType:'text/plain',
    buffer:Buffer.from('\\documentclass{article}\n\\begin{document}\nBrowser file selection\n\\end{document}\n')});
  await fallback.locator('#start-page').waitFor({state:'hidden'});
  await fallback.locator('.ProseMirror').getByText('Browser file selection',{exact:true}).waitFor();
  assert.equal(await fallback.locator('input[type=file]').count(),1,'The launcher releases its file chooser');
  await fallback.close();
  assert.deepEqual(errors,[]);console.log('PASS: mode-aware toolbar, settings, Normal template, inline create, global mode, include graph, sidebar, and desktop start page');
 }finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;server.close();});
