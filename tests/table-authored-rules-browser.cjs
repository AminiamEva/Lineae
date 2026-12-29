const {chromium}=require('playwright');
const {openXeReference,createXeReferenceServer}=require('./xe-reference-page.cjs');
const {revealToolbar}=require('./workspace-ui-helpers.cjs');
const assert=require('node:assert/strict');
const input=String.raw`\documentclass{article}
\begin{document}
\begin{tabular}{|l|l|}
\hline
\multicolumn{2}{c}{Wide} \\
\hline
A & X \\
\hline
\end{tabular}

\begin{tabular}{ll}
\hline\hline
\multicolumn{1}{|r|}{Q} & R \\
A & X \\
\hline\hline
\end{tabular}

\begin{table}
\begin{tabular}{ll}
A & X \\
B & X \\
\hline
\end{tabular}
\end{table}

\begin{tabular}{|ll|}
\hline
A & X \\
\hline
B & X \\
\hline
\end{tabular}

\begin{tabular}{ll}
\hline\hline
A & X \\
\hline\hline
B & X \\
\hline\hline
\end{tabular}
\end{document}`;
(async()=>{
  const server=createXeReferenceServer();
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const browser=await chromium.launch();
  try{
    const page=await browser.newPage({viewport:{width:1440,height:1100},locale:'en-US'});
    page.setDefaultTimeout(5000);
    await openXeReference(page,process.env.LINEAE_TEST_URL||'http://127.0.0.1:'+server.address().port+'/');
    await revealToolbar(page);
    const load=async text=>{
      await page.locator('#file').setInputFiles({name:'authored.tex',mimeType:'text/plain',buffer:Buffer.from(text)});
      await page.locator('.ProseMirror table').nth(4).waitFor();
    };
    await load(input);
    const editor=page.locator('.ProseMirror').first();
    const tables=editor.locator('table');
    const check=async()=>{
      const borders=await tables.evaluateAll(ts=>ts.map(t=>[...t.querySelectorAll('td')].map(c=>{
        const s=getComputedStyle(c);
        return ['Top','Right','Bottom','Left'].map((edge,i)=>parseFloat(s['border'+edge+'Width'])?'TRBL'[i]:'.').join('');
      })));
      assert.deepEqual(borders[0],['T.B.','TRBL','TRBL']);
      assert.equal(borders[1][0].replace(/[TB]/g,'.'),'.R.L');
      assert.deepEqual(borders[2],['....','....','..B.','..B.']);
      const paints=await tables.nth(4).locator('td').evaluateAll(cells=>cells.map(c=>getComputedStyle(c).backgroundImage));
      assert.equal(paints[0].match(/repeating-linear-gradient/g)?.length,1);
      assert.equal(paints[2].match(/repeating-linear-gradient/g)?.length,2);
    };
    await check();
    const source=async()=>{
      await page.locator('[data-source-mode=source]').click();
      const text=await page.locator('.tex-code .cm-content').evaluate(el=>el.cmView.view.state.doc.toString());
      await page.locator('[data-source-mode=body]').click();
      return text;
    };
    for(const i of [1,2,3]){
      await tables.nth(i).locator('td').first().click();
      await page.locator('.ribbon-tabs [data-group=home]').click();
      await page.getByRole('button',{name:'Center',exact:true}).click();
    }
    const edited=await source();
    assert.ok(edited.includes('\\multicolumn{1}{|r|}{Q}'));
    assert.ok(edited.includes('{|cl|}'));
    assert.equal(edited.match(/\\hline/g).length,input.match(/\\hline/g).length);
    await editor.evaluate(el=>el.editor.commands.undo());
    assert.ok((await source()).includes('{|ll|}'));
    await editor.evaluate(el=>el.editor.commands.redo());
    assert.equal(await source(),edited);
    await load(edited);
    await check();
    console.log('T01–T05, K26 column alignment, undo and reload passed');
  }finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
