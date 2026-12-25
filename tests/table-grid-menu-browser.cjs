const assert=require('node:assert/strict');
const {chromium,webkit}=require('playwright');
const {createXeReferenceServer}=require('./xe-reference-page.cjs');
const {chooseEngine,revealToolbar}=require('./workspace-ui-helpers.cjs');

const documentFor=columns=>[
  '\\documentclass{article}','\\begin{document}','Before the table.','',
  '{\\centering','{\\renewcommand{\\arraystretch}{1.5}',
  '\\begin{tabular}{'+columns+'}','\\hline','Alpha & Beta \\\\',
  '\\hline','Gamma & Delta \\\\','\\hline','\\end{tabular}','}\\par}',
  '','After the table.','\\end{document}',
].join('\n');

async function verify(browserType,url){
  const browser=await browserType.launch();
  try{
    const page=await browser.newPage({viewport:{width:1400,height:960}});
    page.setDefaultTimeout(8000);
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.goto(url,{waitUntil:'networkidle'});
    const paper=page.locator('.ProseMirror').first(),table=paper.locator('table').first();
    const menu=page.locator('.editor-context-menu');
    const load=source=>page.locator('input#file').setInputFiles({
      name:'grid.tex',mimeType:'text/plain',buffer:Buffer.from(source),
    });
    const command=name=>menu.locator('[data-command="'+name+'"]');
    const open=async text=>{
      await table.getByText(text,{exact:true}).click({button:'right'});
      await menu.waitFor();
    };
    const widths=()=>table.evaluate(t=>Array.from(t.rows[0].cells,cell=>cell.getBoundingClientRect().width));
    const rows=()=>table.evaluate(t=>Array.from(t.rows,row=>Array.from(row.cells,cell=>cell.textContent)));
    const undo=()=>paper.evaluate(el=>el.editor.commands.undo());
    const readSource=async()=>{
      await page.locator('[data-source-mode=split]').click();
      const source=await page.locator('.tex-code .cm-content').first().evaluate(el=>el.cmView.view.state.doc.toString());
      await page.locator('[data-source-mode=body]').click();
      return source;
    };

    await load(documentFor('|p{80.00pt}|p{120.00pt}|'));
    await table.waitFor();
    const initial=await widths();
    assert.ok(initial[1]-initial[0]>25);
    await open('Beta');
    await command('column-before').click();
    const resized=await widths();
    assert.ok(resized[0]<resized[2]);
    assert.ok(Math.abs(resized[0]+resized[1]+resized[2]-initial[0]-initial[1])<1);
    assert.match(await readSource(),/\\begin\{tabular\}\{\|(?:p\{[\d.]+pt\}\|){3}\}/);
    await undo();
    assert.deepEqual(await widths(),initial);
    await open('Alpha');
    await command('distribute-columns').click();
    const equal=await widths();
    assert.ok(Math.abs(equal[0]-equal[1])<1);
    assert.ok(Math.abs(equal[0]+equal[1]-initial[0]-initial[1])<1);
    const source=await readSource();
    assert.ok(source.includes('|p{100.00pt}|p{100.00pt}|'),source);
    await undo();
    assert.deepEqual(await widths(),initial);
    await paper.evaluate(el=>el.editor.commands.redo());
    assert.deepEqual(await widths(),equal);

    await open('Delta');
    assert.equal(await command('distribute-columns').count(),0);
    await command('row-before').click();
    assert.deepEqual(await rows(),[['Alpha','Beta'],['',''],['Gamma','Delta']]);
    await open('Delta');
    await command('column-before').click();
    assert.deepEqual(await rows(),[['Alpha','','Beta'],['','',''],['Gamma','','Delta']]);
    const expanded=await widths();
    assert.ok(Math.max(...expanded)-Math.min(...expanded)<1);
    assert.ok(Math.abs(expanded.reduce((a,b)=>a+b)-equal[0]-equal[1])<1);
    const updated=await readSource();
    assert.equal(updated.match(/\\hline/g)?.length,4,updated);
    assert.equal(updated.match(/p\{[\d.]+pt\}/g)?.length,3,updated);
    await undo();
    assert.deepEqual(await rows(),[['Alpha','Beta'],['',''],['Gamma','Delta']]);
    await undo();
    assert.deepEqual(await rows(),[['Alpha','Beta'],['Gamma','Delta']]);
    await load(updated.replace('Before the table.','Reopened.'));
    await paper.getByText('Reopened.').waitFor();
    assert.deepEqual(await rows(),[['Alpha','','Beta'],['','',''],['Gamma','','Delta']]);

    await load(documentFor('|l|r|').replace('Before the table.','Custom columns.'));
    await paper.getByText('Custom columns.').waitFor();
    await open('Delta');
    for(const id of ['distribute-columns','column-before','row-before'])assert.equal(await command(id).count(),0);
    await page.keyboard.press('Escape');
    assert.ok((await readSource()).includes('{|l|r|}'));

    // At 121% zoom, shrinking a divider or the corner formerly left barely
    // 1pt for Chinese text once the grid and both tabcolseps were removed.
    await chooseEngine(page,'lualatex');
    await load('\\documentclass{article}\n\\usepackage[a4paper,margin=2.2cm]{geometry}\n\\begin{document}\nNew grid\n\\end{document}');
    await paper.getByText('New grid').click();
    await page.keyboard.press(process.platform==='darwin'?'Meta+ArrowRight':'End');
    await page.keyboard.press('Enter');
    await page.locator('#document-zoom').evaluate(el=>{
      el.value='121';
      el.dispatchEvent(new Event('input',{bubbles:true}));
    });
    await revealToolbar(page);
    await page.locator('[data-group=insert]').click();
    await page.getByRole('button',{name:'▦',exact:true}).click();
    await page.locator('.table-size-grid [data-rows="6"][data-cols="7"]').click();
    await table.waitFor();
    await table.locator('td').first().click();
    await page.locator('.ribbon-tabs [data-group=table]').click();
    const fitPage=page.getByLabel(/适应页宽|Fit page width/);
    if(!await fitPage.isVisible()){
      await page.locator('.ribbon-group.is-collapsed').filter({has:fitPage}).locator('.ribbon-group-toggle').click();
      await fitPage.waitFor({state:'visible'});
    }
    await fitPage.check();
    const startingWidth=(await table.boundingBox()).width;
    assert.ok(Math.abs(startingWidth-(await paper.boundingBox()).width)<2);
    const drag=async(selector,dx)=>{
      await table.locator('td').first().hover();
      const box=await page.locator(selector).first().boundingBox();
      const x=box.x+box.width/2,y=box.y+box.height/2;
      await page.mouse.move(x,y);
      await page.mouse.down();
      await page.mouse.move(x+dx,y,{steps:5});
      await page.mouse.up();
      const fits=await table.evaluate(t=>Array.from(t.rows[0].cells).every(cell=>{
        const p=cell.querySelector('p');
        return p.clientWidth>=parseFloat(getComputedStyle(p).fontSize);
      }));
      assert.ok(fits,'One full-width character fits after dragging '+selector);
    };
    await drag('.table-column-resize',-90);
    await drag('.table-resize-handle',-680);
    assert.ok((await table.boundingBox()).width<startingWidth*.6);
    await table.locator('td').nth(2).click();
    await page.keyboard.insertText('中文测试');
    assert.equal((await rows())[0][2],'中文测试');
    const narrow=await readSource();
    const points=Array.from(narrow.matchAll(/p\{([\d.]+)pt\}/g),match=>Number(match[1]));
    assert.equal(points.length,7);
    assert.ok(Math.min(...points)>=12);
    await load(narrow.replace('New grid','Reopened grid'));
    await paper.getByText('Reopened grid').waitFor();
    assert.equal((await rows())[0][2],'中文测试');

    const legacy='|p{1.00pt}|p{1.00pt}|p{30.86pt}|p{1.02pt}|p{1.00pt}|p{10.13pt}|p{1.00pt}|';
    await load(narrow.replace('New grid','Legacy grid').replace(/\|(?:p\{[\d.]+pt\}\|){7}/,legacy));
    await paper.getByText('Legacy grid').waitFor();
    assert.equal(await table.getAttribute('data-columns'),legacy);
    await table.locator('td').nth(2).click({button:'right'});
    await command('distribute-columns').click();
    assert.ok((await widths()).every(width=>width>30));
    await undo();
    assert.equal(await table.getAttribute('data-columns'),legacy);
    assert.deepEqual(errors,[]);
    console.log('PASS',browserType.name(),'grid context menu, distribution, insertion, history and reload');
  }finally{await browser.close();}
}

(async()=>{
  const server=createXeReferenceServer();
  await new Promise(done=>server.listen(0,'127.0.0.1',done));
  try{await verify(process.env.WEBKIT?webkit:chromium,'http://127.0.0.1:'+server.address().port);}
  finally{server.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
