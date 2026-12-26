const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {chromium}=require('playwright');
const {createXeReferenceServer}=require('./xe-reference-page.cjs');
const {openFileRibbon,setIndentOnSave}=require('./workspace-ui-helpers.cjs');

const dir=path.join(__dirname,'fixtures','optics-report');
const source=fs.readFileSync(path.join(dir,'main.tex'),'utf8');
const server=createXeReferenceServer();

async function openReport(page){
  await page.goto('http://127.0.0.1:'+server.address().port,{waitUntil:'networkidle'});
  await openFileRibbon(page);
  await setIndentOnSave(page,false);
  await page.evaluate(async source=>{
    const root=await navigator.storage.getDirectory();
    const folder=await root.getDirectoryHandle('report',{create:true});
    window.showDirectoryPicker=async()=>folder;
    window.put=async(path,data)=>{
      let dir=folder;
      const parts=path.split('/');
      for(const name of parts.slice(0,-1))dir=await dir.getDirectoryHandle(name,{create:true});
      const file=await dir.getFileHandle(parts.at(-1),{create:true});
      const stream=await file.createWritable();
      await stream.write(data);
      await stream.close();
    };
    await put('main.tex',source);
  },source);
  for(const file of fs.readdirSync(dir,{recursive:true})){
    if(!/\.(jpg|jpeg|png)$/i.test(file))continue;
    await page.evaluate(([file,data])=>put(file,Uint8Array.from(atob(data),c=>c.charCodeAt(0))),
      [file.split(path.sep).join('/'),fs.readFileSync(path.join(dir,file)).toString('base64')]);
  }
  if(await page.locator('[data-formatting-marks="true"]').count()){
    await page.locator('.ProseMirror').first().focus();
    await page.keyboard.press('Control+8');
    await openFileRibbon(page);
  }
  await page.locator('#project-open').click();
  await page.waitForFunction(()=>{
    const images=[...document.querySelectorAll('.ProseMirror .document-image img')];
    return images.length>0&&images.every(img=>img.complete&&img.naturalWidth)&&
      document.querySelectorAll('.document-sheets > *').length>1;
  });
  await page.evaluate(()=>document.fonts.ready);
}

function measure(){
  const pm=document.querySelector('.ProseMirror');
  const sheets=Array.from(document.querySelectorAll('.document-page .document-sheets > *'),s=>s.getBoundingClientRect());
  const sheetOf=node=>{
    const r=node.getBoundingClientRect();
    return sheets.findIndex(s=>r.top>=s.top-1&&r.bottom<=s.bottom+1&&r.left>=s.left-1&&r.right<=s.right+1)+1;
  };
  const figures=[...pm.querySelectorAll(':scope > .document-image,:scope > .document-subfigures')];
  const equations=[...pm.querySelectorAll('.math-display[data-numbered=true]')];
  const images=[...pm.querySelectorAll('.document-image img')];
  const grid=figures.find(group=>group.querySelectorAll('.document-image img').length===8);
  return {
    pages:sheets.length,images:images.length,
    broken:images.filter(i=>!i.naturalWidth||!i.width||!sheetOf(i)).map(i=>i.alt),
    figures:figures.map(sheetOf),equations:equations.map(sheetOf),
    headings:[...pm.children].filter(n=>/^H[1-3]$/.test(n.tagName)).map(sheetOf),
    numbers:figures.map(f=>f.querySelector(':scope > figcaption .document-caption-label')?.dataset.captionValue),
    rows:Array.from(grid?.querySelectorAll('img')??[],i=>Math.round(i.getBoundingClientRect().top)),
    theta:[...pm.querySelectorAll('.toc-block math-field')].map(f=>f.value),
    mathErrors:[...pm.querySelectorAll('math-field')].filter(f=>f.errors?.length).map(f=>f.value),
    indent:getComputedStyle(pm.querySelector('.math-display+p')).textIndent,
    separator:pm.querySelector('.document-subfigures-caption').dataset.captionLabelsep,
    pairs:figures.filter(n=>n.dataset.rawSource?.includes('bapair')).length,
  };
}

(async()=>{
  await new Promise(done=>server.listen(0,'127.0.0.1',done));
  const browser=await chromium.launch({executablePath:process.env.LINEAE_CHROMIUM_EXECUTABLE});
  try{
    const page=await browser.newPage({locale:'en-US',viewport:{width:1440,height:1360}});
    page.setDefaultTimeout(12*60*1000);
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await openReport(page);
    const report=await page.evaluate(measure);
    console.log(report);
    assert.deepEqual(errors,[]);
    assert.equal(report.images,80);
    assert.deepEqual(report.broken,[]);
    assert.equal(report.pairs,7);
    assert.equal(report.separator,'quad');
    assert.equal(report.indent,'0px');
    assert.ok(report.theta.includes('\\theta'));
    assert.deepEqual(report.mathErrors,[]);
    assert.deepEqual(report.numbers.slice(0,36),Array.from({length:36},(_,i)=>String(i+1)));
    assert.equal(report.rows.length,8);
    const [first,,,,second]=report.rows;
    assert.ok(second>first);
    assert.deepEqual(report.rows,[first,first,first,first,second,second,second,second]);
    // XeLaTeX, three passes. The final two panels have no parent caption.
    assert.equal(report.pages,22);
    assert.deepEqual(report.headings,[2,2,2,3,3,4,4,4,5,5,6,7,7,8,9,9,10,10,10,10,11,11,11,14,14,14,14,15,16,16,17,18,18,18,20,20,20,21,21,21,22,22]);
    assert.deepEqual(report.figures,[3,3,4,4,5,5,6,6,7,7,8,8,9,9,10,10,12,12,12,13,13,13,14,14,15,15,16,16,17,18,18,19,19,20,21,21,22]);
    assert.deepEqual(report.equations,[2,3,3,4,4,5,5,6,7,7,8,11,11,11,11,14,18,18,20,20]);
  }finally{await browser.close();server.close();}
})().catch(error=>{console.error(error);process.exitCode=1;server.close();});
