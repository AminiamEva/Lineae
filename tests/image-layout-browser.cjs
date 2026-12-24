const { chromium } = require('playwright');
const { createServer } = require('node:http');
const { readFile } = require('node:fs/promises');
const { resolve, extname, sep } = require('node:path');
const assert = require('node:assert/strict');
const {openEngineReference}=require('./xe-reference-page.cjs');
const {revealToolbar,setIndentOnSave}=require('./workspace-ui-helpers.cjs');
const root=resolve('apps/web');
const server=createServer(async(req,res)=>{const pn=new URL(req.url,'http://localhost').pathname.replace(/\/$/,'/index.html');const p=resolve(root,'.'+pn);if(!p.startsWith(root+sep))return res.writeHead(403).end();try{res.setHeader('Content-Type',{'.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.html':'text/html','.svg':'image/svg+xml'}[extname(p)]??'application/octet-stream');res.end(await readFile(p));}catch{res.writeHead(404).end();}});

async function checkProjectGraphicspath(browser,origin,engine) {
  const page=await browser.newPage({viewport:{width:1440,height:1000},locale:'en-US'});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  const inOrder='\\graphicspath{{wide/}{small/}}';
  const main=['\\documentclass{article}','\\usepackage{graphicx}',inOrder,
    '\\begin{document}','\\input{parts/figure}','\\end{document}',''].join('\r\n');
  const child='% keep comment and path\r\n\\includegraphics[width=18pt]{plot}\r\n';
  const reorderedPath='\\graphicspath{{small/}{wide/}}';
  const reordered=main.replace(inOrder,reorderedPath);
  try{
    await openEngineReference(page,origin,engine);
    const assets=await Promise.all([['wide',128],['small',32]].map(async([directory,size])=>
      [directory,Array.from(await readFile('apps/desktop/src-tauri/icons/'+size+'x'+size+'.png'))]));
    await page.evaluate(async({main,child,assets})=>{
      const folder=await (await navigator.storage.getDirectory()).getDirectoryHandle('graphicspath-order',{create:true});
      const write=async(parent,name,bytes)=>{
        const writer=await(await parent.getFileHandle(name,{create:true})).createWritable();
        await writer.write(bytes);
        await writer.close();
      };
      await write(folder,'main.tex',main);
      await write(await folder.getDirectoryHandle('parts',{create:true}),'figure.tex',child);
      for(const [name,data] of assets)
        await write(await folder.getDirectoryHandle(name,{create:true}),'plot.png',Uint8Array.from(data));
      window.showDirectoryPicker=async()=>folder;
      window.readGraphicspathSources=async()=>Promise.all([
        folder.getFileHandle('main.tex'),folder.getDirectoryHandle('parts').then(parts=>parts.getFileHandle('figure.tex')),
      ].map(handle=>handle.then(file=>file.getFile()).then(file=>file.text())));
    },{main,child,assets});
    const open=async()=>{
      await revealToolbar(page);
      await page.locator('[data-group=files]').click();
      await page.locator('#project-open').click();
    };
    const checkImage=width=>page.waitForFunction(width=>{
      const figure=document.querySelector('[data-file-path="parts/figure.tex"] figure.document-image');
      const image=figure?.querySelector('img');
      return figure?.dataset.resourceState==='ready' && image?.alt==='plot' && image.naturalWidth===width;
    },width);
    await open();
    await checkImage(128);
    await setIndentOnSave(page,false);

    const source=page.locator('[data-source-mode=source]'),body=page.locator('[data-source-mode=body]');
    await source.click();
    await page.locator('.tex-code .cm-line').filter({hasText:inOrder}).click();
    await page.keyboard.press(process.platform==='darwin'?'Meta+ArrowLeft':'Home');
    await page.keyboard.press(process.platform==='darwin'?'Meta+Shift+ArrowRight':'Shift+End');
    await page.keyboard.insertText(reorderedPath);
    await body.click();
    await checkImage(32);
    await source.click();
    await page.locator('.tex-code .cm-content').click();
    await page.keyboard.press('ControlOrMeta+z');
    await body.click();
    await checkImage(128);
    await source.click();
    await page.locator('.tex-code .cm-content').click();
    await page.keyboard.press('ControlOrMeta+Shift+z');
    await body.click();
    await checkImage(32);

    await page.keyboard.press('ControlOrMeta+s');
    await page.waitForFunction(()=>document.querySelector('#project-explorer>[role=status]')?.textContent==='Saved');
    assert.deepEqual(await page.evaluate(()=>window.readGraphicspathSources()),[reordered,child]);
    await page.locator('#project-close').click();
    await page.waitForFunction(() => document.querySelector('#project-save')?.hidden &&
      !document.querySelector('[data-file-path="parts/figure.tex"]'));
    await open();
    await checkImage(32);
    assert.deepEqual(errors,[]);
  }finally{
    await page.close();
  }
}

(async()=>{await new Promise(d=>server.listen(0,'127.0.0.1',d));const browser=await chromium.launch({headless:true});try{const page=await browser.newPage({viewport:{width:1440,height:1000},locale:'en-US'});const errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(`http://127.0.0.1:${server.address().port}`,{waitUntil:'networkidle'});await page.waitForTimeout(700);
const body=String.raw`\section{Images}
Before the figure.

\begin{figure}[H]
\centering
\includegraphics[width=0.8\linewidth]{figures/a.png}
\caption{Centered image}
\end{figure}

Before wrap. \begin{wrapfigure}{r}{0.4\textwidth}
\centering
\includegraphics[width=\linewidth]{figures/b.png}
\caption{Wrapped image}
\end{wrapfigure}
After wrap text continues.`;
await page.locator('input[type=file]').setInputFiles({name:'images.tex',mimeType:'text/plain',buffer:Buffer.from('\\documentclass{article}\n\\usepackage{graphicx}\n\\usepackage{wrapfig}\n\\begin{document}\n'+body+'\n\\end{document}\n')});await page.waitForTimeout(1200);
const result=await page.evaluate(()=>{const images=[...document.querySelectorAll('.document-image')];const figure=images.find(d=>d.dataset.wrap==='false');const wrap=images.find(d=>d.dataset.wrap==='true');const frame=figure?.querySelector('.document-image-frame');const page=document.querySelector('.ProseMirror').getBoundingClientRect();return {count:images.length,figure:{centered:figure?.dataset.centered,align:figure?.dataset.align,frameLeft:frame?.getBoundingClientRect().left,frameWidth:frame?.getBoundingClientRect().width,pageLeft:page.left,pageWidth:page.width},wrap:{width:wrap?.style.width,float:wrap?.style.float,frameWidth:wrap?.querySelector('.document-image-frame')?.style.width}};});
assert.equal(result.count,2);assert.equal(result.figure.centered,'true');assert.equal(result.figure.align,'center');assert.ok(result.figure.frameWidth>0&&Math.abs((result.figure.frameLeft-result.figure.pageLeft)-(result.figure.pageWidth-result.figure.frameWidth)/2)<3,'centered figure frame is horizontally centered');assert.equal(result.wrap.float,'right');assert.equal(result.wrap.width,'40%');assert.equal(result.wrap.frameWidth,'100%');
await page.evaluate(()=>{ window.testFigure=document.querySelector('.document-image'); });
for(const mode of ['split','source','split','body']){
  await page.locator('[data-source-mode='+mode+']').click();
  if(mode==='source') continue;
  await page.locator('.document-image').first().waitFor();
  const geometry=await page.evaluate(()=>{
    const figure=document.querySelector('.document-image');
    return {
      same:figure===window.testFigure,
      width:figure.querySelector('.document-image-frame').getBoundingClientRect().width,
      pages:document.querySelector('.document-page').dataset.pageCount,
    };
  });
  assert.equal(geometry.same,true,'Switching views preserves the image node');
  assert.ok(Math.abs(geometry.width-result.figure.frameWidth)<1,'Image width is shared across modes');
  assert.equal(geometry.pages,'1');
}
const editor=page.locator('.ProseMirror');
await editor.evaluate(element=>{
  let position;
  element.editor.state.doc.forEach((node,offset)=>{
    if(position===undefined && node.type.name==='documentImage') position=offset;
  });
  element.editor.commands.setNodeSelection(position);
});
const replace=page.locator('[data-en="Replace image"]');
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/X5sAAAAASUVORK5CYII=','base64');
for(const expected of ['a.png','a-2.png']){
  const chooser=page.waitForEvent('filechooser');
  await replace.click();
  await (await chooser).setFiles({name:'a.png',mimeType:'image/png',buffer:png});
  await page.waitForFunction(path=>document.querySelector('.document-image img')?.alt===path,expected);
}
assert.equal(await editor.evaluate(element=>element.editor.commands.undo()),true);
await page.waitForFunction(()=>document.querySelector('.document-image img')?.alt==='a.png');
assert.equal(await editor.evaluate(element=>element.editor.commands.redo()),true);
await page.waitForFunction(()=>document.querySelector('.document-image img')?.alt==='a-2.png');
assert.deepEqual(errors,[]);
for(const engine of ['xelatex','lualatex'])
  await checkProjectGraphicspath(browser,'http://127.0.0.1:'+server.address().port,engine);
console.log('PASS image geometry, replacement history and project graphics paths in Xe and Lua profiles');
}finally{await browser.close();server.close();}})().catch(e=>{console.error(e);process.exitCode=1;server.close();});
