const {chromium}=require('playwright');
const {createServer}=require('node:http');
const {readFile}=require('node:fs/promises');
const {resolve,extname,sep}=require('node:path');
const assert=require('node:assert/strict');
const {revealToolbar}=require('./workspace-ui-helpers.cjs');

const root=resolve('apps/web');
const server=createServer(async(request,response)=>{
  const path=resolve(root,'.'+new URL(request.url,'http://localhost').pathname.replace(/\/$/,'/index.html'));
  if(!path.startsWith(root+sep))return response.writeHead(403).end();
  try{
    response.setHeader('Content-Type',{'.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.html':'text/html','.svg':'image/svg+xml'}[extname(path)]??'application/octet-stream');
    response.end(await readFile(path));
  }catch{response.writeHead(404).end();}
});

const booktabs=String.raw`\documentclass{article}
\usepackage{booktabs}
\begin{document}
\begin{tabular}{ll}
\toprule
A & B \\
\midrule
C & D \\
\bottomrule
\end{tabular}
\end{document}`;

const aligned=String.raw`\documentclass{article}
\begin{document}
\begin{tabular}{|llll|}
A & B & C & D \\
\end{tabular}
\end{document}`;

async function revealFitPage(page){
  const box=page.getByLabel('适应页宽');
  if(await box.isVisible())return box;
  const group=page.locator('.ribbon-group.is-collapsed').filter({has:page.getByLabel('适应页宽')});
  await group.locator('.ribbon-group-toggle').click();
  await box.waitFor({state:'visible'});
  return box;
}

async function sourceOf(page){
  await page.locator('[data-source-mode=source]').click();
  const text=await page.locator('.tex-code .cm-content').evaluate(el=>el.cmView.view.state.doc.toString());
  await page.locator('[data-source-mode=body]').click();
  return text;
}

async function hoverInsert(page,edge){
  const cell=page.locator('.ProseMirror table td').first();
  const box=await cell.boundingBox();
  const x=edge==='row'?box.x+3:box.x+box.width-2;
  const y=edge==='row'?box.y+box.height-2:box.y+2;
  await page.mouse.move(x,y);
  await page.waitForSelector(`.${edge==='row'?'table-insert-row':'table-insert-column'}:not([hidden])`);
  await page.locator(`.${edge==='row'?'table-insert-row':'table-insert-column'}`).click();
}

(async()=>{
  await new Promise(done=>server.listen(0,'127.0.0.1',done));
  const browser=await chromium.launch({headless:true});
  try{
    const page=await browser.newPage({viewport:{width:1600,height:960},locale:'zh-CN'});
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.goto('http://127.0.0.1:'+server.address().port,{waitUntil:'networkidle'});
    const load=text=>page.locator('input[type=file]').first().setInputFiles({name:'table.tex',mimeType:'text/plain',buffer:Buffer.from(text)});

    await load('\\documentclass{article}\n\\begin{document}\nText\n\\end{document}');
    await page.locator('.ProseMirror p').first().click();
    await revealToolbar(page);
    await page.locator('[data-group=insert]').click();
    await page.getByRole('button',{name:'▦',exact:true}).click();
    await page.locator('.table-size-grid [data-rows="2"][data-cols="4"]').click();
    await page.waitForSelector('.ProseMirror table');
    assert.equal(await page.evaluate(()=>document.querySelector('.ribbon')?.dataset.ribbonPage),'table','creating a table opens the table tab');
    const created=await sourceOf(page);
    assert.match(created,/\\begin\{tabular\}\{cccc\}/);
    assert.match(created,/\\toprule/);
    assert.match(created,/\\midrule/);
    assert.match(created,/\\bottomrule/);
    assert.doesNotMatch(created,/p\{[\d.]+pt\}/);

    await page.locator('[data-group=home]').click();
    await page.locator('.ProseMirror table td').first().click();
    await page.waitForTimeout(250);
    assert.equal(await page.evaluate(()=>document.querySelector('.ribbon')?.dataset.ribbonPage),'home','later table edits stay on the current tab');

    await page.locator('.ribbon-tabs [data-group=table]').click();
    const labels=await page.locator('.table-rule-grid .table-option span').allTextContents();
    assert.deepEqual(labels,['上边线','下边线','竖线含首行','中间线','线宽','左竖线','中间竖线','右竖线']);
    assert.equal(await page.locator('.table-rule-grid').getByText('线型').count(),0);
    assert.equal(await page.locator('.table-rule-grid input[type=checkbox]').nth(0).isChecked(),true);
    assert.equal(await page.locator('.table-rule-grid input[type=checkbox]').nth(1).isChecked(),true);
    assert.equal(await page.locator('.table-rule-grid input[type=checkbox]').nth(2).isChecked(),true);
    assert.equal(await page.locator('.table-rule-grid select').first().inputValue(),'first');
    assert.equal(await page.locator('.ProseMirror table').first().getAttribute('data-booktabs'),'true');

    await page.locator('.ProseMirror table td').first().click();
    const rowsBefore=await page.locator('.ProseMirror table tr').count();
    await hoverInsert(page,'row');
    await page.waitForFunction(count=>document.querySelectorAll('.ProseMirror table tr').length===count+1,rowsBefore);
    const colsBefore=await page.locator('.ProseMirror table tr').first().locator('td').count();
    await hoverInsert(page,'column');
    await page.waitForFunction(count=>document.querySelector('.ProseMirror table tr').children.length===count+1,colsBefore);
    const afterInsert=await sourceOf(page);
    assert.match(afterInsert,/\\begin\{tabular\}\{ccccc\}/);
    assert.equal((afterInsert.match(/\\\\/g)||[]).length>=3,true,afterInsert);

    await page.locator('.ProseMirror table td').first().click();
    await page.locator('.ribbon-tabs [data-group=table]').click();
    await (await revealFitPage(page)).check();
    const fitted=await sourceOf(page);
    assert.match(fitted,/p\{[\d.]+pt\}/);
    assert.match(fitted,/>\{\\centering\\arraybackslash\}p\{[\d.]+pt\}/);
    await page.locator('[data-group=home]').click();
    await page.locator('.ProseMirror table td').first().click();
    await page.getByRole('button',{name:'居中',exact:true}).click();
    const alignedFit=await sourceOf(page);
    assert.match(alignedFit,/>\{\\centering\\arraybackslash\}p\{[\d.]+pt\}/);
    await page.locator('.ProseMirror table td').first().hover();
    assert.ok(await page.locator('.table-column-resize').count()>0,'aligned fit-page tables stay resizable');
    await page.locator('.ProseMirror table td').first().click();
    await page.locator('.ribbon-tabs [data-group=table]').click();
    await (await revealFitPage(page)).uncheck();
    assert.match(await sourceOf(page),/\\begin\{tabular\}\{ccccc\}/);

    await load(booktabs);
    await page.waitForSelector('.ProseMirror table');
    await page.locator('.ProseMirror table td').first().click();
    const bookRows=await page.locator('.ProseMirror table tr').count();
    await hoverInsert(page,'row');
    await page.waitForFunction(count=>document.querySelectorAll('.ProseMirror table tr').length===count+1,bookRows);
    const bookSource=await sourceOf(page);
    assert.equal((bookSource.match(/\\\\/g)||[]).length,3,bookSource);
    await page.reload({waitUntil:'networkidle'});
    await load(bookSource);
    await page.waitForFunction(()=>document.querySelectorAll('.ProseMirror table tr').length===3);

    await load(aligned);
    await page.waitForSelector('.ProseMirror table');
    await revealToolbar(page);
    await page.locator('[data-group=home]').click();
    await page.locator('.ProseMirror table td').first().click();
    await page.getByRole('button',{name:'居中',exact:true}).click();
    assert.match(await sourceOf(page),/\\begin\{tabular\}\{\|clll\|\}/);

    assert.deepEqual(errors,[]);
    console.log('PASS table editing defaults, hover insert, fit page and column alignment');
  }finally{
    await browser.close();
    server.close();
  }
})().catch(error=>{console.error(error);process.exitCode=1;server.close();});
