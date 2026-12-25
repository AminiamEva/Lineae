const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const {createXeReferenceServer,openXeReference}=require('./xe-reference-page.cjs');
const {openFileRibbon}=require('./workspace-ui-helpers.cjs');

const server=createXeReferenceServer();
const source='\\documentclass{article}\n\\begin{document}\nHello world\n\\end{document}\n';
(async()=>{
  await new Promise(done=>server.listen(0,'127.0.0.1',done));
  const browser=await chromium.launch({headless:true,executablePath:process.env.LINEAE_CHROMIUM_EXECUTABLE});
  try{
    const page=await browser.newPage({viewport:{width:1200,height:800},locale:'en-US'});
    const errors=[];page.on('pageerror',error=>errors.push(error.message));
    await openXeReference(page,`http://127.0.0.1:${server.address().port}`,{waitUntil:'networkidle'});
    await openFileRibbon(page);
    await page.locator('input#file').setInputFiles({name:'highlight.tex',mimeType:'text/plain',buffer:Buffer.from(source)});
    await page.locator('.ProseMirror').waitFor();
    await page.waitForTimeout(300);
    await page.locator('.ProseMirror').evaluate(root=>{
      const editor=root.editor;
      editor.commands.selectAll();
      editor.chain().setMark('textStyle',{backgroundColor:'#fff3a3'}).run();
    });
    await page.waitForTimeout(300);
    assert.equal(await page.locator('#status').isHidden(),true,'background colour writes back without a round-trip refusal');
    await page.locator('[data-source-mode=source]').click();
    const written=await page.locator('.cm-content').innerText();
    assert.match(written,/\\colorbox\[HTML\]\{fff3a3\}\{Hello world\}/);
    await page.locator('[data-source-mode=body]').click();
    await page.locator('.ProseMirror').evaluate(root=>{
      const editor=root.editor;
      editor.commands.selectAll();
      editor.chain().unsetMark('textStyle').run();
    });
    await page.waitForTimeout(300);
    await page.locator('[data-source-mode=source]').click();
    const removed=await page.locator('.cm-content').innerText();
    assert.doesNotMatch(removed,/\\colorbox/);

    await page.locator('[data-source-mode=body]').click();
    await page.locator('.ProseMirror').waitFor();
    const soulSource='\\documentclass{article}\n\\begin{document}\nHello brave new world today\n\\end{document}\n';
    await page.locator('input#file').setInputFiles({name:'soul-highlight.tex',mimeType:'text/plain',buffer:Buffer.from(soulSource)});
    await page.locator('.ProseMirror').waitFor();
    await page.waitForTimeout(300);
    const selectPart=part=>page.locator('.ProseMirror').evaluate((root,part)=>{
      const editor=root.editor;
      const text=editor.state.doc.textContent;
      const from=text.indexOf(part)+1;
      editor.commands.setTextSelection({from,to:from+part.length});
    },part);
    const homeTab=page.locator('.ribbon-tabs [data-group="home"]');
    const readerSource=async()=>{
      await page.locator('[data-source-mode=source]').click();
      const text=await page.locator('.cm-content').innerText();
      await page.locator('[data-source-mode=body]').click();
      await page.locator('.ProseMirror').waitFor();
      return text;
    };
    await selectPart('brave new');
    await homeTab.click();
    await page.locator('.ribbon [aria-label="Text highlight"]').first().click();
    await page.locator('.color-popover').waitFor({state:'visible'});
    assert.equal(await page.locator('.color-swatch').count(),19,'highlight reuses the font-colour xcolor palette');
    assert.equal(await page.locator('.color-popover-auto').innerText(),'No highlight');
    await page.locator('.color-swatch[data-color=red]').click();
    await page.waitForTimeout(400);
    assert.equal(await page.locator('#status').isHidden(),true,'soul highlight writes back cleanly');
    const partial=await page.evaluate(()=>{
      const root=document.querySelector('.ProseMirror');
      const paragraph=root.querySelector('p');
      const spans=[...root.querySelectorAll('span[data-text-style]')].map(span=>({
        text:span.textContent,background:getComputedStyle(span).backgroundColor,
        command:span.dataset.backgroundColorCommand,name:span.dataset.backgroundColorName,
      }));
      const node=root.editor.getJSON().content.find(item=>item.type==='paragraph');
      return {text:paragraph.textContent,spans,texts:node.content.map(item=>item.text)};
    });
    assert.equal(partial.text,'Hello brave new world today');
    assert.deepEqual(partial.spans,[{text:'brave new',background:'rgb(255, 0, 0)',command:'soul',name:'red'}],
      'only the selected range is highlighted');
    assert.deepEqual(partial.texts,['Hello ','brave new',' world today']);
    let live=await readerSource();
    assert.match(live,/\\usepackage\{xcolor\}\r?\n\\usepackage\{soul\}/,'xcolor loads before soul');
    assert.match(live,/Hello \{\\sethlcolor\{red\}\\hl\{brave new\}\} world today/);
    await selectPart('world');
    await homeTab.click();
    await page.locator('.ribbon [aria-label="Text highlight"]').first().click();
    await page.locator('.color-popover-custom').click();
    await page.locator('.color-popover input[type=color]').evaluate(input=>{
      input.value='#12ab34';input.dispatchEvent(new Event('change',{bubbles:true}));
    });
    await page.waitForTimeout(400);
    live=await readerSource();
    assert.match(live,/\\definecolor\{lineaehl\}\{HTML\}\{12ab34\}\\sethlcolor\{lineaehl\}\\hl\{world\}/);
    await selectPart('brave new');
    await homeTab.click();
    await page.locator('.ribbon .color-control').first().click();
    await page.locator('.color-swatch[data-color=blue]').click();
    await page.waitForTimeout(400);
    live=await readerSource();
    assert.match(live,/\\textcolor\{blue\}\{\{\\sethlcolor\{red\}\\hl\{brave new\}\}\}/,
      'text colour wraps outside the soul highlight for compatibility');
    await selectPart('world');
    await homeTab.click();
    await page.locator('.ribbon [aria-label="Text highlight"]').first().click();
    await page.locator('.color-popover-auto').click();
    await page.waitForTimeout(400);
    live=await readerSource();
    assert.doesNotMatch(live,/\\hl\{world\}/);
    assert.match(live,/\{\\sethlcolor\{red\}\\hl\{brave new\}\}/);
    const restored=await page.evaluate(()=>{
      const root=document.querySelector('.ProseMirror');
      return [...root.querySelectorAll('span[data-text-style]')].map(span=>({
        text:span.textContent,background:getComputedStyle(span).backgroundColor,
        color:getComputedStyle(span).color,
      }));
    });
    assert.deepEqual(restored,[{text:'brave new',background:'rgb(255, 0, 0)',color:'rgb(0, 0, 255)'}]);
    assert.deepEqual(errors,[]);
    console.log('PASS: text background colour and soul highlight apply, colour, remove and round-trip');
  }finally{await browser.close();server.close();}
})().catch(error=>{console.error(error);process.exitCode=1;server.close();});
