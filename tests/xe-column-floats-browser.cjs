const assert=require('node:assert/strict');
const {readFile}=require('node:fs/promises');
const {resolve}=require('node:path');
const {chromium}=require('playwright');
const {openEngineReference}=require('./xe-reference-page.cjs');

async function verifyColumns(url='http://127.0.0.1:8000/'){
  const browser=await chromium.launch();
  try{
    for(const engine of ['xelatex','lualatex']){
      const page=await browser.newPage({viewport:{width:1600,height:1100}});
      try{await verifyColumnLayout(page,url,engine);}
      finally{await page.close();}
    }
  }finally{await browser.close();}
}

async function verifyColumnLayout(page,url,engine){
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await openEngineReference(page,url,engine);
  const fixture=resolve('tests/fixtures/environments/step11-twocolumn.tex');
  await page.locator('input[type=file]').first().setInputFiles(fixture);
  const paper=page.locator('.document-page[data-column-shipout][data-page-count="2"]');
  await paper.waitFor({timeout:8000});
  await page.evaluate(()=>document.fonts.ready);
  const {words,captionTop,tableTop}=await paper.evaluate(root=>{
    const sheets=[...root.querySelectorAll('.document-sheet')].map(sheet=>sheet.getBoundingClientRect());
    const captionTop=root.querySelector('.table-caption-text').getBoundingClientRect().top;
    const tableTop=root.querySelector('.ProseMirror table').getBoundingClientRect().top;
    const words=[...root.querySelectorAll('.ProseMirror p')].map(p=>{
      const range=document.createRange();
      range.selectNodeContents(p);
      const ink=range.getClientRects()[0],index=sheets.findIndex(sheet=>ink.top>=sheet.top&&ink.bottom<=sheet.bottom);
      const baseline=document.createElement('i');
      baseline.style.cssText='display:inline-block;width:0;height:0;vertical-align:baseline';
      p.append(baseline);
      const result={text:p.textContent,sheet:index,x:ink.left-sheets[index].left,y:baseline.getBoundingClientRect().top-sheets[index].top};
      baseline.remove();
      return result;
    });
    return {words,captionTop,tableTop};
  });
  const find=text=>words.find(word=>word.text===text);
  const left=find('LeftStart.'),right=find('RightStart.'),secondLeft=find('SecondLeft.'),secondRight=find('SecondRight.'),cell=find('Widecell');
  assert.deepEqual([left.sheet,right.sheet,secondLeft.sheet,secondRight.sheet,cell.sheet],[0,0,1,1,1]);
  // Independently compiled XeLaTeX and LuaLaTeX PDFs have the same column
  // origins and relative baselines for this fixture.
  const stride=(312.100-81.963)*4/3;
  for(const [a,b] of [[left,right],[secondLeft,secondRight]]){
    assert.ok(Math.abs(b.x-a.x-stride)<1);
    assert.ok(Math.abs(b.y-a.y)<.5);
  }
  assert.ok(Math.abs(cell.x-278.476*4/3)<1);
  assert.ok(captionTop<tableTop,`${engine} preserves the authored caption above the table`);
  assert.ok(Math.abs(secondLeft.y-left.y-(179.975144-127.731144)*4/3)<.5,
    `${engine} relative baseline ${secondLeft.y-left.y} px, PDF ${(179.975144-127.731144)*4/3} px`);
  await page.locator('[data-source-mode=split]').click();
  await page.evaluate(()=>{navigator.clipboard.writeText=async source=>{window.columnSource=source;};});
  await page.locator('.tex-actions button').nth(2).click();
  assert.equal(await page.evaluate(()=>window.columnSource),await readFile(fixture,'utf8'));
  assert.deepEqual(errors,[]);
}

if(require.main===module)verifyColumns(process.argv[2]).catch(error=>{console.error(error);process.exitCode=1;});
module.exports=verifyColumns;
module.exports.verifyColumnLayout=verifyColumnLayout;
