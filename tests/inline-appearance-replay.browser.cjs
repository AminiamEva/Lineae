const assert=require('node:assert/strict');
const {chromium,webkit}=require('playwright');
const {createXeReferenceServer,openXeReference}=require('./xe-reference-page.cjs');
const server=createXeReferenceServer();
const source=[
  '\\documentclass{article}',
  '\\usepackage[dvipsnames,svgnames,x11names]{xcolor}',
  '\\usepackage{soul}',
  '\\definecolor{Red}{HTML}{193BCD}',
  '\\definecolor{green}{HTML}{F58225}',
  '\\begin{document}',
  'Letters {\\sethlcolor{Red}\\hl{Delta}} and {\\sethlcolor{green}\\hl{Gamma}}.',
  'Nested \\textcolor{blue}{Blue \\textcolor[HTML]{FF0000}{Red \\textcolor{.}{Current}} Blue}.',
  'Math $\\textcolor{AntiqueWhite2}{y}$.',
  'Bold \\textbf{Begin \\textmd{Normal} End} and \\textit{One \\textup{Two} Three}.',
  'Italics \\textit{First \\emph{Second} Third}.',
  'Size {\\Large Huge \\textnormal{Unchanged} Huge}.',
  'Control paragraph.',
  '\\end{document}',
].join('\n\n');
(async()=>{
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const browser=await (process.env.BROWSER==='webkit'?webkit:chromium).launch();
  try{
    const page=await browser.newPage({viewport:{width:1440,height:940}});
    await openXeReference(page,'http://127.0.0.1:'+server.address().port,{waitUntil:'networkidle'});
    await page.locator('#file').setInputFiles({name:'marks.tex',mimeType:'text/plain',buffer:Buffer.from(source)});
    await page.waitForFunction(()=>document.querySelector('math-field')?.shadowRoot?.textContent.includes('y') &&
      document.querySelector('.ProseMirror')?.innerText.includes('Unchanged'));
    const css=await page.evaluate(async()=>{
      await document.fonts.ready;
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      const out={};
      const w=document.createTreeWalker(document.querySelector('.ProseMirror'),NodeFilter.SHOW_TEXT);
      while(w.nextNode()){
        const n=w.currentNode,s=getComputedStyle(n.parentElement);
        for(const word of n.data.split(/\s+/))if(word)out[word]={
          bg:s.backgroundColor,fg:s.color,bold:Number(s.fontWeight)>500,it:s.fontStyle==='italic',pt:parseFloat(s.fontSize)
        };
      }
      const glyph=[...document.querySelector('math-field').shadowRoot.querySelectorAll('span')]
        .find(n=>n.textContent==='y'&&!n.childElementCount);
      out.math=getComputedStyle(glyph).color;
      return out;
    });
    const checks=[
      ['M01',css.Delta.bg, 'rgb(25, 59, 205)'],['M01',css.Gamma.bg,'rgb(245, 130, 37)'],
      ['M02',css.Current.fg,'rgb(255, 0, 0)'],['M02',css.Blue.fg,'rgb(0, 0, 255)'],
      ['M03',css.math,'rgb(238, 223, 204)'],
      ['M04',[css.Begin.bold,css.Normal.bold,css.End.bold,css.One.it,css.Two.it],[true,false,true,true,false]],
      ['M05',[css.First.it,css.Second.it],[true,false]],
      ['M06',css.Unchanged.pt,css.Huge.pt],['M06',css.Huge.pt>css.Control.pt,true],
    ];
    const failures=checks.filter(([,a,b])=>JSON.stringify(a)!==JSON.stringify(b));
    assert.deepEqual(failures,[]);
    await page.locator('[data-source-mode=source]').click();
    const saved=await page.locator('.tex-code .cm-content').evaluate(e=>e.cmView.view.state.doc.toString());
    assert.equal(saved,source);
    console.log('PASS M01–06 foreground, highlights, extended math names, typeface, emphasis, size, exact source');
  }finally{
    await browser.close();
    server.close();
  }
})().catch(e=>{console.error(e);process.exitCode=1;server.close()});
