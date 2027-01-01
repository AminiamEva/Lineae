const assert=require('node:assert/strict');
const {openEngineReference,createXeReferenceServer}=require('./xe-reference-page.cjs');
const tex=String.raw;

(async()=>{
  const server=createXeReferenceServer();
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const browser=await require('playwright')[process.env.BROWSER||'chromium'].launch();
  try{
    for(const engine of ['xelatex','lualatex']){
      const page=await browser.newPage({locale:'en-US',viewport:{width:1440,height:7500}});
      await openEngineReference(page,'http://127.0.0.1:'+server.address().port+'/',engine);
      async function load(name,options,preamble,body=''){
        const source=[tex`\documentclass[${options}]{article}`,preamble,tex`\begin{document}`,body,name,tex`\end{document}`].join('\n');
        await page.locator('#file').setInputFiles({name:name+'.tex',mimeType:'text/plain',buffer:Buffer.from(source)});
        await page.locator('.ProseMirror').filter({hasText:name}).first().waitFor({state:'attached'});
        await page.evaluate(async()=>{await document.fonts.ready;await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));});
      }
      const input=label=>page.locator('[aria-label="'+label+'"]').first();
      const change=(label,value)=>input(label).evaluate((el,value)=>{
        el.value=value;el.dispatchEvent(new Event('change',{bubbles:true}));
      },value);
      const numbers=()=>page.locator('.document-sheet').evaluateAll(sheets=>sheets.map(sheet=>
        sheet.querySelector('.document-page-number')?.textContent??null));
      await load('Commented','',tex`% \geometry{left=9mm}
\usepackage[margin=2cm]{geometry}`);
      await change('Left margin','1cm');
      assert.equal(await input('Left margin').inputValue(),'1cm');
      await page.locator('.ProseMirror').first().focus();
      await page.keyboard.press('ControlOrMeta+z');
      assert.equal(await input('Left margin').inputValue(),'2cm');
      await page.keyboard.press('ControlOrMeta+Shift+z');
      assert.equal(await input('Left margin').inputValue(),'1cm');
      await page.locator('[data-source-mode="source"]').click();
      const edited=await page.locator('.cm-content').first().innerText();
      assert.ok(edited.includes(tex`% \geometry{left=9mm}`));
      assert.ok(edited.includes(tex`\geometry{left=1cm}`));
      await page.locator('[data-source-mode="body"]').click();
      await page.locator('#file').setInputFiles({name:'Reopen.tex',mimeType:'text/plain',
        buffer:Buffer.from(edited.replace('Commented','Reopened'))});
      await page.locator('.ProseMirror').filter({hasText:'Reopened'}).first().waitFor({state:'attached'});
      assert.equal(await input('Left margin').inputValue(),'1cm');
      await load('Custom','',tex`\usepackage[papersize={160mm,240mm},margin=2cm]{geometry}`);
      assert.equal(await input('Paper').inputValue(),'custom');
      await change('Left margin','1cm');
      assert.equal(await input('Left margin').inputValue(),'1cm');
      assert.equal(await input('Paper').locator('option:checked').textContent(),'160mm × 240mm');
      await change('Paper','letter');
      assert.equal(await input('Paper').inputValue(),'letter');
      assert.equal(await input('Left margin').inputValue(),'1cm');
      await load('Discarded','',tex`\usepackage[left=27mm,reset,top=3cm]{geometry}`);
      await change('Left margin','1cm');
      assert.equal(await input('Left margin').inputValue(),'1cm');
      await load('Divide','',tex`\usepackage[portrait=false,margin=18bp,hdivide={12mm,*,21mm}]{geometry}`);
      assert.equal(await input('Orientation').inputValue(),'landscape');
      assert.equal(await input('Top margin').inputValue(),'6.350mm');
      assert.equal(await input('Left margin').inputValue(),'12mm');
      await load('Columns','twocolumn',tex`\setlength{\columnsep}{24pt}`);
      const gap=await page.locator('.ProseMirror').first().evaluate(el=>parseFloat(getComputedStyle(el).columnGap));
      assert.ok(Math.abs(gap*72.27/96-24)<.01);
      await load('Local','',tex`\usepackage[columnsep=25pt]{geometry}
\usepackage{multicol}`,tex`\begin{multicols}{2}One.

Two.\end{multicols}`);
      assert.equal(await input('Gap').inputValue(),'25');
      const local=await page.locator('[data-multicol]').first().evaluate(el=>
        parseFloat(getComputedStyle(el).getPropertyValue('--multicol-column-width')));
      assert.ok(Math.abs(local*72.27/96-202.5)<.04);
      const title=tex`\begin{titlepage}Title\end{titlepage}`;
      await load('Single','', '',title);
      assert.deepEqual(await numbers(),[null,'1']);
      await load('Facing','twoside','',title);
      assert.deepEqual(await numbers(),[null,'2']);
      await load('Repeated','','',['Before.',title,'Middle.',title].join('\n'));
      assert.deepEqual(await numbers(),['1',null,'1',null,'1']);
      await page.close();
      console.log('PASS',engine);
    }
  }finally{await browser.close();server.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
