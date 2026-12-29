const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {chromium}=require('playwright');
const {createXeReferenceServer,openEngineReference}=require('./xe-reference-page.cjs');

(async()=>{
  const server=createXeReferenceServer();
  await new Promise(done=>server.listen(0,'127.0.0.1',done));
  const browser=await chromium.launch();
  try{
    for(const engine of ['xelatex','lualatex']){
      const page=await browser.newPage({locale:'en-US',viewport:{width:1400,height:850}});
      const errors=[];
      page.on('pageerror',e=>errors.push(e.message));
      page.setDefaultTimeout(15000);
      const bundle=page.waitForResponse(response=>new URL(response.url()).pathname==='/editor.mjs');
      await openEngineReference(page,'http://127.0.0.1:'+server.address().port,engine);
      assert.ok((await (await bundle).body()).equals(readFileSync('apps/web/editor.mjs')));
      const body=page.locator('.ProseMirror').first(),menu=page.locator('.command-menu input');
      const key=page.keyboard;
      const load=async source=>{
        await page.locator('#file').setInputFiles({name:'commands.tex',mimeType:'text/plain',buffer:Buffer.from(source)});
        await body.getByText('Alpha',{exact:false}).first().waitFor();
      };
      const source=String.raw`\documentclass{article}
% preserve
\begin{document}
Alpha
\end{document}
`;
      await load(source);
      await body.locator('p').first().click();
      await key.press('End');
      const slash=async()=>{
        await key.type('\\');
        await menu.waitFor();
      };
      const choose=async name=>{
        await slash();
        await menu.fill(name);
        await page.locator('#complete-'+name).waitFor();
        await key.press('Enter');
      };
      await slash();
      for(const name of ['frac','sqrt','matrix','equation','mathbb','align','alpha']){
        await menu.fill(name);
        assert.equal(await page.locator('#complete-'+name).count(),0,name);
      }
      await menu.fill('');
      await key.press('Backslash');
      await key.type('B');
      await choose('quad');
      await key.type('C');
      await choose('qquad');
      await key.type('D');
      assert.equal(await body.locator('math-field').count(),0);
      assert.equal(await body.locator('[data-text-command=quad]').count(),1);
      await choose('footnote');
      const note=page.locator('.page-footnote-input');
      await note.waitFor();
      assert.ok(await note.evaluate(el=>document.activeElement===el));
      const rect=await note.boundingBox(),sheet=await page.locator('.document-sheet').first().boundingBox();
      assert.ok(rect.y>sheet.y+sheet.height*.7&&rect.y+rect.height<=sheet.y+sheet.height&&rect.y<850,JSON.stringify({rect,sheet}));
      await key.insertText('Note 50% & test');
      await key.press('Enter');
      await body.locator('.footnote-node').waitFor();
      await key.type('E');
      await page.locator('.page-footnote').first().waitFor();
      assert.match(await page.locator('.page-footnote').first().innerText(),/Note 50% & test/);
      await page.locator('[data-source-mode=source]').click();
      const result=await page.locator('.tex-code .cm-content').evaluate(el=>el.cmView.view.state.doc.toString());
      assert.equal(result,source.replace('Alpha',String.raw`Alpha\textbackslash{}B\quad{}C\qquad{}D\footnote{Note 50\% \& test}E`));
      await page.locator('[data-source-mode=body]').click();
      await load(result);
      await body.locator('.footnote-node').waitFor();
      assert.equal(await body.locator('[data-text-command=qquad]').count(),1);
      await body.locator('p').first().click();
      await key.press('End');
      await choose('footnote');
      await key.type('cancel');
      await key.press('Escape');
      assert.equal(await body.locator('.footnote-node').count(),1);
      await key.type('$');
      await page.waitForFunction(()=>document.activeElement?.tagName==='MATH-FIELD');
      await choose('frac');
      await key.type('1');
      assert.match(await body.locator('math-field').last().evaluate(f=>f.value),/\\frac\{1\}/);
      await load(source);
      await body.locator('p').first().click();
      await key.press('End');
      await choose('footnote');
      await note.waitFor();
      await key.type('Value $x^2$ and $\\frac{a + b}{2}$, price \\$5 & 50%.');
      const preview=page.locator('.page-footnote-preview');
      await preview.locator('msup').waitFor();
      await preview.locator('mfrac').waitFor();
      assert.ok(await note.evaluate(input=>document.activeElement===input));
      await key.press('Enter');
      const notes=page.locator('.page-footnote');
      await notes.locator('mfrac').waitFor();
      assert.equal(await notes.locator('msup').count(),1);
      assert.match(await notes.first().textContent(),/price \$5 & 50%/);
      await key.press('ControlOrMeta+z');
      assert.equal(await body.locator('.footnote-node').count(),0);
      await key.press('ControlOrMeta+Shift+z');
      await notes.locator('mfrac').waitFor();
      await page.locator('[data-source-mode=source]').click();
      const saved=await page.locator('.tex-code .cm-content').evaluate(el=>el.cmView.view.state.doc.toString());
      assert.equal(saved,source.replace('Alpha',String.raw`Alpha\footnote{Value $x^2$ and $\frac{a + b}{2}$, price \$5 \& 50\%.}`));
      await page.locator('[data-source-mode=body]').click();
      await load(saved);
      await notes.locator('mfrac').waitFor();
      await load(source.replace('Alpha',String.raw`Alpha\footnote[3]{See \(\sqrt{x}\) and $y_1$.}`));
      await notes.locator('msqrt').waitFor();
      await notes.locator('msub').waitFor();
      assert.equal(await notes.locator('sup').first().textContent(),'3');
      await page.locator('#file').setInputFiles('tests/fixtures/xelatex-2c/footnote-mixed.tex');
      const mixed=notes.filter({hasText:'第二条脚注'});
      await mixed.locator('math[aria-label="x+y=z"]').waitFor();
      assert.ok(await mixed.evaluate(row=>{
        const formula=row.querySelector('math').getBoundingClientRect();
        const box=row.getBoundingClientRect();
        return formula.width>0 && formula.height>0 && formula.top>=box.top && formula.bottom<=box.bottom;
      }));

      await load(source.replace('Alpha','Alpha\n\n\\newpage\n\nSecond page.'));
      const second=body.locator('p').filter({hasText:'Second page.'});
      await second.click();
      await key.press('End');
      await choose('footnote');
      await note.waitFor();
      const secondSheet=await page.locator('.document-sheet[data-physical-page="2"]').boundingBox();
      const box=await note.boundingBox();
      assert.ok(box.y>secondSheet.y+secondSheet.height*.7&&box.y<850,JSON.stringify({box,secondSheet}));
      await key.insertText('Second note');
      await key.press('Enter');
      await page.locator('.page-footnote').filter({hasText:'Second note'}).waitFor();
      await key.press('ControlOrMeta+z');
      assert.equal(await body.locator('.footnote-node').count(),0);
      await key.press('ControlOrMeta+Shift+z');
      await body.locator('.footnote-node').waitFor();
      await second.click();
      await key.press('End');
      await key.type('$$');
      await body.locator('.math-display math-field').waitFor();
      await choose('quad');
      await key.type('x');
      assert.match(await body.locator('.math-display math-field').evaluate(f=>f.value),/\\quad\s*x/);
      assert.deepEqual(errors,[]);
      await page.close();
      console.log('PASS prose and math commands',engine);
    }
  }finally{await browser.close();server.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
