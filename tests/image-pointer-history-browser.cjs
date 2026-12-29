const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {openXeReference,createXeReferenceServer}=require('./xe-reference-page.cjs');
const {revealToolbar}=require('./workspace-ui-helpers.cjs');
const cases=['width=100bp','totalheight=50bp','scale=0.5','width=100bp,angle=90','angle=90,width=100bp','height=50bp','width=100bp,height=70bp','width=100bp,trim=5bp 5bp 5bp 5bp,clip','width=100bp,angle=30','width=100bp,angle=-90','width=100bp,scale=0.7','scale=0.7,width=100bp','width=100bp','width=100bp','width=100bp'];
const sources=cases.map((value,i)=>{
const img='\\includegraphics['+value+']{test.png}';
if(i===10)return '\\adjustbox{trim=2bp 0.246cm 4bp 5bp,clip}{'+img+'}';
if(i===11)return '\\includegraphics[width=100bp]{tiny.png}';
return i===12?'\\begin{wrapfigure}{l}{0.35\\textwidth}\n'+img+'\n\\end{wrapfigure}':i===13?'\\begin{figure}\n\\centering\n'+img+'\n\\caption{Image}\n\\end{figure}':i===14?'\\rotatebox{90}{'+img+'}':img;
});
const doc=['\\documentclass{article}','\\usepackage{graphicx,wrapfig,adjustbox}','\\begin{document}',...sources.flatMap(s=>['Text before and after this image.',s]),'Text after.','\\end{document}'].join('\n\n')
;(async()=>{
 const server=createXeReferenceServer();
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const browser=await chromium.launch();
 try{
 const page=await browser.newPage({viewport:{width:1440,height:1100},locale:'en-US'});
 page.setDefaultTimeout(4000);
 page.on('pageerror',e=>console.log('error',e.message));
 await openXeReference(page,process.env.LINEAE_TEST_URL||'http://127.0.0.1:'+server.address().port+'/');
 await page.evaluate(async doc=>{
 const folder=await(await navigator.storage.getDirectory()).getDirectoryHandle('interactive',{create:true});
 const write=async(name,content)=>{
 const stream=await(await folder.getFileHandle(name,{create:true})).createWritable();
 await stream.write(content);
 await stream.close();
 };
 const canvas=document.createElement('canvas');
 canvas.width=200;canvas.height=100;
 canvas.getContext('2d').fillRect(0,0,200,100);
 await write('test.png',await new Promise(resolve=>canvas.toBlob(resolve)));
 canvas.width=20;canvas.height=10;
 await write('tiny.png',await new Promise(resolve=>canvas.toBlob(resolve)));
 await write('main.tex',doc);
 window.showDirectoryPicker=async()=>folder;
 },doc);
 await revealToolbar(page);
 await page.locator('[data-group=files]').click();
 await page.locator('#project-open').click();
 const figures=page.locator('.ProseMirror .document-image');
 await page.locator('.ProseMirror .document-image[data-image-geometry=complete]').nth(8).waitFor({state:'attached'});
 const editor=page.locator('.ProseMirror').first();
 const tick=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
 const source=async()=>{
 await page.locator('[data-source-mode=source]').click();
 const text=await page.locator('.tex-code .cm-content').evaluate(el=>el.cmView.view.state.doc.toString());
 await page.locator('[data-source-mode=body]').click();
 return text;
 };
 const size=async f=>{const b=await f.locator('.document-image-frame').boundingBox();return [b.width,b.height].map(Math.round).join('×')};
 const state=async i=>await editor.evaluate((e,i)=>{let s=e.editor.state,n=e.editor.getJSON().content.filter(n=>n.type==='documentImage')[i];return [n.attrs.width,n.attrs.totalheight,n.attrs.scale,n.attrs.wrapWidth,s.selection.node?.type.name].join('/');},i);
 const drag=async(i,dir,dx,dy,key)=>{
 const f=figures.nth(i);await f.scrollIntoViewIfNeeded();await f.locator('img').click();await tick();
 const h=f.locator('[data-resize-dir='+dir+']'),b=await h.boundingBox(); assert.ok(b,dir);
 const x=b.x+b.width/2,y=b.y+b.height/2;
 const target=await page.evaluate(({x,y})=>document.elementFromPoint(x,y)?.className,{x,y});
 assert.equal(target,'image-resize-handle',i+dir);
 const start=await size(f);
 await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+dx,y+dy,{steps:5});await tick();
 const preview=await size(f);
 if(key&&key!=='noop')await page.keyboard.press(key);
 await page.mouse.up();await tick();
 const result=await size(f);
 console.log(i,dir,key||'',start,preview,result);
 if(key||!dx&&!dy)assert.equal(result,start);
 else{
   assert.notEqual(start,result);
   result.split('×').forEach((v,k)=>assert.ok(Math.abs(Number(v)-Number(preview.split('×')[k]))<=1));
 }
 };

 const original=await source();
 await drag(0,'e',36,0,'Escape');
 await drag(0,'e',36,0,'ArrowRight');
 await drag(0,'e',0,30,'noop');
 assert.equal(await source(),original);
 await drag(1,'e',36,0);
 assert.ok(!(await state(1)).includes('50bp'));
 await page.keyboard.press('ControlOrMeta+z');await tick();
 assert.ok((await state(1)).includes('50bp'));
 await page.keyboard.press('ControlOrMeta+Shift+z');await tick();
 assert.ok(!(await state(1)).includes('50bp'));
 for(const i of [3,4,6,8,9,11,12])await drag(i,'e',24,0);
 for(const dir of ['e','w','n','s','se','sw','ne','nw'])
   await drag(7,dir,dir.includes('w')?-10:dir.includes('e')?10:0,dir.includes('n')?-5:5);
 const crop=async f=>{
   await f.scrollIntoViewIfNeeded();
   await f.locator('img').click({button:'right'});
   await page.locator('[data-command=image-crop]:visible').click();
   await f.locator('.image-crop-layer').waitFor({state:'visible'});await tick();
 };
 const f=figures.first();
 await crop(f);
 assert.equal(await size(f),'133×67');
 await crop(figures.nth(1));
 assert.equal(await page.locator('.image-crop-layer:visible').count(),1);
 await page.keyboard.press('Enter');await tick();
 assert.equal(await size(f),'133×67');
 const before=await source();
 const adjusted=figures.nth(10);
 const closed=await adjusted.locator('.document-image-frame').boundingBox();
 await crop(adjusted);
 const mask=await adjusted.locator('.image-crop-box').boundingBox();
 for(const k of ['width','height'])assert.ok(Math.abs(closed[k]-mask[k])<1);
 await page.keyboard.press('Enter');await tick();
 assert.equal(await source(),before);
 for(const z of ['175','65','100']){
   await page.locator('#document-zoom').fill(z);await tick();
   await crop(f);
   const h=f.locator('.image-crop-handle[data-crop-dir=e]');
   const b=await h.boundingBox(),x=b.x+b.width/2,y=b.y+b.height/2;
   await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x-30,y,{steps:5});await tick();
   const end=await h.boundingBox();await page.mouse.up();
   assert.ok(Math.abs(b.x-end.x-30)<1);
   await page.keyboard.press(z==='100'?'Enter':'Escape');await tick();
 }
 assert.equal(await size(f),'103×67');
 const saved=await source();
 assert.ok(saved.includes('trim=0cm 0cm 0.79cm 0cm'));
 assert.ok(saved.includes('trim=2bp 0.246cm 4bp 5bp'));
 assert.ok(!saved.includes('totalheight=50bp'));
 }finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
