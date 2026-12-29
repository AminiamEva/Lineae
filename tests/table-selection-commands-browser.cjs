const {chromium,webkit}=require('playwright');
const assert=require('node:assert/strict');
const {createXeReferenceServer}=require('./xe-reference-page.cjs');

const plain=String.raw`\documentclass{article}
\usepackage{booktabs,array}
\begin{document}
Start

\begin{tabular}{ccc}
Alpha & Bravo & Charlie \\
Delta & Echo & Foxtrot \\
Golf & Hotel & India \\
\end{tabular}

Tail
\end{document}`;
const rich=plain.replace('Alpha','\\toprule\nAlpha').replace('\\end{tabular}','\\bottomrule\n\\end{tabular}');
const tblr=plain.replace('booktabs,array','tabularray').replace('tabular}{ccc}','tblr}{ccc}').replace('end{tabular}','end{tblr}');
(async()=>{
  const server=createXeReferenceServer();
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const browser=await(process.env.WK?webkit:chromium).launch();
  try{
    const page=await browser.newPage({viewport:{width:1450,height:1050}});
    page.setDefaultTimeout(4500);
    await page.goto(process.env.LINEAE_TEST_URL||'http://127.0.0.1:'+server.address().port+'/',{waitUntil:'networkidle'});
    const root=page.locator('.ProseMirror').first(),table=root.locator('table').first();
    let seq=0;
    const load=async doc=>{
      const id='Tail'+(++seq);
      await page.locator('#file').setInputFiles({name:'case'+seq+'.tex',mimeType:'text/plain',buffer:Buffer.from(doc.replace(/Tail[0-9]*/,id))});
      await root.getByText(id,{exact:true}).waitFor();
      await page.waitForFunction(()=>!document.querySelector('.file-load-progress'));
    };
    const cell=i=>table.locator('td').nth(i);
    const center=async i=>{const b=await cell(i).boundingBox();return [b.x+b.width/2,b.y+b.height/2];};
    const drag=async(i,j)=>{
      await page.mouse.move(...await center(i));await page.mouse.down();
      await page.mouse.move(...await center(j),{steps:16});await page.mouse.up();
    };
    const selected=()=>table.locator('.selectedCell').count();
    const rows=()=>table.evaluate(t=>[...t.rows].map(r=>[...r.cells].map(c=>c.textContent).join(':')));
    const menu=async(name,i)=>{
      await cell(i).click({button:'right'});
      await page.locator('.editor-context-menu [data-command='+name+']').click();
      await page.waitForFunction(()=>document.activeElement?.matches('main .ProseMirror'));
    };
    const state=()=>root.evaluate(el=>el.editor.state.selection.$from.parent.textContent);
    const undo=()=>page.keyboard.press('ControlOrMeta+z');
    const redo=()=>page.keyboard.press('ControlOrMeta+Shift+z');
    const source=async()=>{
      await page.locator('[data-source-mode=source]').click();
      const text=await page.locator('.tex-code .cm-content').first().evaluate(e=>e.cmView.view.state.doc.toString());
      await page.locator('[data-source-mode=body]').click();
      return text;
    };
    await load(plain);
    assert.ok(!await root.evaluate(el=>el.contains(document.activeElement)));
    await root.getByText('Start',{exact:true}).click();
    assert.equal(await state(),'Start');
    await load(plain);
    await root.getByText('Start',{exact:true}).click();
    assert.equal(await state(),'Start');
    for(const key of ['Shift+r','Shift+c','x','y']){
      await load(plain);
      await cell(4).click();
      assert.equal(await state(),'Echo');
      await page.keyboard.press('ControlOrMeta+e');await page.keyboard.press(key);
      const shape=await table.evaluate(t=>[t.rows.length,t.rows[0].cells.length]);
      assert.deepEqual(shape,{'Shift+r':[4,3],'Shift+c':[3,4],x:[2,3],y:[3,2]}[key]);
      await undo();assert.equal((await rows())[1],'Delta:Echo:Foxtrot');
    }
    for(const doc of [rich,plain.replace('ccc','*{3}{c}'),tblr]){
      await load(doc);
      await cell(8).click();await page.keyboard.press('Tab');
      await page.keyboard.press('Shift+Tab');assert.equal(await state(),'India');
      await page.keyboard.press('Tab');await page.keyboard.insertText('Z');
      assert.equal((await rows()).at(-1),'Z::');
      await undo();await redo();
      const saved=await source();
      if(doc===rich)assert.ok(saved.includes('\\bottomrule'));
      if(doc.includes('*{3}'))assert.ok(saved.includes('*{3}{c}'));
      await load(saved);assert.equal((await rows()).at(-1),'Z::');
    }
    for(const doc of [plain,rich,tblr]){
      for(const [i,j,command,expected] of [[0,4,'delete-column',['Charlie','Foxtrot','India']],[4,0,'delete-row',['Golf:Hotel:India']]]){
        await load(doc);
        const initial=await rows();
        await drag(i,j);assert.equal(await selected(),4);
        await menu(command,i);
        assert.deepEqual(await rows(),expected);
        await undo();assert.deepEqual(await rows(),initial);
        await redo();assert.deepEqual(await rows(),expected);
      }
    }
    for(const doc of [rich,tblr]){
      await load(doc.replace('Alpha & Bravo',doc===rich?'\\multicolumn{2}{c}{Alpha}':'\\SetCell[c=2]{c} Alpha &'));
      await menu('column-after',0);await page.keyboard.insertText('Z');
      assert.equal((await rows())[0],'Alpha:Z:Charlie');
      await load(doc.replace('Alpha & Bravo',doc===rich?'\\multicolumn{2}{c}{Alpha}':'\\SetCell[c=2]{c} Alpha &'));
      await menu('delete-column',1);
      assert.deepEqual(await rows(),['Alpha','Delta:Echo','Golf:Hotel']);
      await load(doc.replace('booktabs,array','booktabs,array,multirow').replace('Alpha',doc===rich?'\\multirow{2}{*}{Alpha}':'\\SetCell[r=2]{c} Alpha').replace('Delta &',' &'));
      await menu('column-after',3);await page.keyboard.insertText('Z');
      assert.equal((await rows())[1],'Echo:Z:Foxtrot');
    }
    console.log('PASS AD01–05');
  }finally{await browser.close();server.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
