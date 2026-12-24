const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const {createXeReferenceServer}=require('./xe-reference-page.cjs');
const {openFileRibbon}=require('./workspace-ui-helpers.cjs');

const server=createXeReferenceServer();
const pixel=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jB9kAAAAASUVORK5CYII=','base64');
const source=String.raw`\documentclass{article}
\usepackage{graphicx}
\begin{document}
\section{Project}
\includegraphics[width=0.4\textwidth]{pic.png}
\end{document}`;

(async()=>{
  await new Promise(done=>server.listen(0,'127.0.0.1',done));
  const browser=await chromium.launch({headless:true,executablePath:process.env.LINEAE_CHROMIUM_EXECUTABLE});
  try{
    const page=await browser.newPage({locale:'en-US',viewport:{width:1440,height:900}});
    const errors=[];page.on('pageerror',error=>errors.push(error.message));
    await page.goto(`http://127.0.0.1:${server.address().port}`,{waitUntil:'networkidle'});
    await openFileRibbon(page);
    await page.evaluate(async({source,pixel})=>{
      const root=await navigator.storage.getDirectory();
      const dir=await root.getDirectoryHandle('project-recents-'+crypto.randomUUID(),{create:true});
      const put=async(path,data)=>{
        const parts=path.split('/');let folder=dir;
        for(const part of parts.slice(0,-1))folder=await folder.getDirectoryHandle(part,{create:true});
        const handle=await folder.getFileHandle(parts.at(-1),{create:true});
        const writable=await handle.createWritable();await writable.write(data);await writable.close();
      };
      await put('main.tex',source);
      await put('pic.png',Uint8Array.from(atob(pixel),char=>char.charCodeAt(0)));
      window.showDirectoryPicker=async()=>dir;
    },{source,pixel:pixel.toString('base64')});
    await page.locator('#project-open').click();
    await page.waitForFunction(()=>document.querySelector('.document-image[data-resource-state=ready]'));
    await openFileRibbon(page);
    await page.locator('#open-start-page').click();
    const rows=page.locator('.start-recent-row[data-recent-kind=project]');
    await rows.first().waitFor();
    assert.match(await rows.first().locator('.start-recent-path').innerText(),/Project/);
    await rows.first().click();
    await page.waitForFunction(()=>document.querySelector('.document-image[data-resource-state=ready]'));
    await page.locator('[data-source-mode=source]').click();
    await page.locator('.cm-content').click();
    await page.keyboard.press('ControlOrMeta+End');
    await page.keyboard.insertText('% unsaved');
    await openFileRibbon(page); await page.locator('#project-close').click();
    const dialog=page.locator('.save-changes-dialog[open]');
    await dialog.waitFor();
    await dialog.locator('[data-save-choice=cancel]').click();
    assert.equal(await page.locator('#project-explorer').isVisible(),true);
    await openFileRibbon(page); await page.locator('#project-close').click();
    await page.locator('.save-changes-dialog[open] [data-save-choice=discard]').click();
    await page.waitForFunction(()=>!document.querySelector('#project-explorer')?.offsetParent);
    assert.ok(!(await page.locator('.ProseMirror').innerText()).includes('Project'),'closing a project returns to a blank document');
    await openFileRibbon(page);
    await page.locator('#open-start-page').click();
    await page.locator('.start-recent-row[data-recent-kind=project]').first().click();
    await page.waitForFunction(()=>document.querySelector('.document-image[data-resource-state=ready]'));
    assert.deepEqual(errors,[]);
    console.log('PASS: project recents reopen assets, unsaved close prompt and blank page');
  }finally{await browser.close();server.close();}
})().catch(error=>{console.error(error);process.exitCode=1;server.close();});
