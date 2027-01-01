const {chromium}=require('playwright');
const {openXeReference,createXeReferenceServer}=require('./xe-reference-page.cjs');
const {revealToolbar}=require('./workspace-ui-helpers.cjs');
const assert=require('node:assert/strict');
const paragraph='This is a paragraph with enough words to wrap';
const head='\\multicolumn{2}{c}{Wide}';
const stack='\\shortstack{\\strut{}A\\\\\\strut{}B}';
const tabular=(spec,body)=>'\\begin{tabular}{'+spec+'}\n'+body+' \\\\\n\\end{tabular}';
const input=['\\documentclass{article}','\\usepackage{array}','\\begin{document}',
  ...['p{72.27pt}p{72.27pt}','p{1in}p{1in}','p{2.54cm}p{25.4mm}','p{ 72.27pt }p{72bp}','p{1in}l']
    .map(cols=>tabular(cols,paragraph+' & Y')),
  tabular('lp{72.27pt}','Z & '+paragraph),
  tabular('lr',head+' \\\\\nLeft & Right'),
  tabular('ll',stack+' & X \\\\\nC & D'),
  '\\begin{table}\n'+tabular('lr','Short & Right')+'\n\\end{table}','\\end{document}'].join('\n\n');
(async()=>{
  const server=createXeReferenceServer();
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const browser=await chromium.launch();
  try{
    const page=await browser.newPage({viewport:{width:1680,height:1100},locale:'en-US'});
    page.setDefaultTimeout(5000);
    await openXeReference(page,process.env.LINEAE_TEST_URL||'http://127.0.0.1:'+server.address().port+'/');
    await revealToolbar(page);
    const editor=page.locator('.ProseMirror').first();
    const tables=editor.locator('table');
    const load=async text=>{
      await page.locator('#file').setInputFiles({name:'width.tex',mimeType:'text/plain',buffer:Buffer.from(text)});
      await tables.nth(8).waitFor();
    };
    const verifyWidths=async()=>{
      const widths=await tables.evaluateAll(ts=>ts.slice(0,6).map(t=>[...t.rows[0].cells].map(c=>{
        const {width,height}=c.getBoundingClientRect();
        return [width,height];
      })));
      console.log(widths);
      for(const [i,cells] of widths.entries()){
        const [width,height]=cells[i===5?1:0];
        assert.ok(Math.abs(width-112)<1);
        assert.ok(height>45&&Math.abs(height-widths[0][0][1])<1);
        if(i>=4)assert.ok(cells[i===5?0:1][0]<45);
      }
    };
    const source=async()=>{
      await page.locator('[data-source-mode=source]').click();
      const text=await page.locator('.tex-code .cm-content').evaluate(el=>el.cmView.view.state.doc.toString());
      await page.locator('[data-source-mode=body]').click();
      return text;
    };
    const fit=async(i,on=true)=>{
      const table=tables.nth(i);
      await table.locator('tr').last().locator('td').first().click();
      await page.locator('.ribbon-tabs [data-group=table]').click();
      const box=page.getByLabel('Fit page width');
      if(!await box.isVisible())await page.locator('.ribbon-group.is-collapsed').filter({has:box}).locator('.ribbon-group-toggle').click();
      await box.setChecked(on);
      return table.evaluate(t=>[t.getBoundingClientRect().width,
        t.getBoundingClientRect().right-t.closest('.ProseMirror').getBoundingClientRect().right]);
    };
    await load(input);
    await verifyWidths();
    await tables.nth(4).locator('td').first().click();
    await page.keyboard.press('Home');
    await page.keyboard.type('M');
    assert.ok((await source()).includes('M'));
    await editor.evaluate(el=>el.editor.commands.undo());
    await tables.nth(7).locator('tr').last().locator('td').first().click();
    await page.locator('.ribbon-tabs [data-group=home]').click();
    await page.getByRole('button',{name:'Center',exact:true}).click();
    const centered=await source();
    assert.ok(centered.includes('{cl}\n'+stack));
    await editor.evaluate(el=>el.editor.commands.undo());
    assert.ok((await source()).includes('{ll}\n'+stack));
    await editor.evaluate(el=>el.editor.commands.redo());
    const [width,overflow]=await fit(6);
    assert.ok(Math.abs(overflow)<1,overflow);
    const [floating]=await fit(8);
    assert.ok(floating-width>18);
    const edited=await source();
    assert.match(edited,/\{p\{[\d.]+pt\}>\{\\raggedleft\\arraybackslash\}p\{[\d.]+pt\}\}\n\\multicolumn/);
    assert.ok(edited.includes('{cl}\n'+stack));
    await load(edited);
    await verifyWidths();
    await fit(6,false);
    assert.ok((await source()).includes('{lr}\n'+head));
  }finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
