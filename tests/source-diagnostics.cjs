const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');

module.exports=async function(context,url) {
  const page=await context.newPage();
  const fixture=readFileSync('tests/native-math/fixtures/xelatex-source-fallback.tex','utf8');
  const cdLine=fixture.slice(0,fixture.indexOf('\\begin{CD}')).split(/\r\n|\r|\n/).length;
  try{
    await page.goto(url);
    await page.waitForFunction(()=>document.querySelector('.ProseMirror')?.editor);
    await page.locator('input[type=file]').setInputFiles({
      name:'xelatex-source-fallback.tex',mimeType:'text/plain',buffer:Buffer.from(fixture),
    });
    const status=page.locator('.document-status-problems');
    const panel=page.locator('.tex-problems');
    await status.waitFor({state:'hidden'});
    await panel.waitFor({state:'hidden'});
    await page.locator('[data-source-mode=source]').click();
    await status.waitFor();
    assert.equal(await status.getAttribute('aria-expanded'),'false');
    assert.ok(await status.evaluate(button=>button.nextElementSibling.matches('.document-status-counts') &&
      getComputedStyle(button.nextElementSibling).borderInlineStartWidth==='1px'));
    assert.match(await status.textContent(),/4/);
    assert.equal(await status.locator('[data-severity=error]').count(),0);
    assert.equal(await status.locator('[data-severity=warning]').count(),1);
    const dock=page.locator('.tex-problems-toggle');
    assert.equal(await dock.getAttribute('aria-expanded'),'false');
    assert.equal(await dock.locator('[data-severity=warning]').count(),1);
    assert.ok(await dock.evaluate(button=>{
      const path=button.querySelector('.ui-icon path')?.getAttribute('d')||'';
      const closed=getComputedStyle(button);
      const project=getComputedStyle(document.querySelector('#project-toggle'));
      return path.includes('M12 8v5.5') && closed.backgroundColor===project.backgroundColor &&
        closed.boxShadow==='none';
    }));
    await status.click();
    await panel.waitFor();
    assert.ok(await panel.evaluate(node=>{
      const dock=document.querySelector('.tex-problems-dock');
      const code=document.querySelector('.tex-code');
      const status=document.querySelector('.document-status');
      return dock.previousElementSibling.id==='project-toggle' && dock.nextElementSibling.id==='project-search-toggle' &&
        code.contains(node) && node.getBoundingClientRect().bottom<=status.getBoundingClientRect().top+1;
    }));
    await page.locator('.tex-problems-close').click();
    await panel.waitFor({state:'hidden'});
    await status.click();
    await panel.waitFor();
    await page.keyboard.press('Escape');
    await panel.waitFor({state:'hidden'});
    assert.ok(await status.evaluate(button=>button===document.activeElement));
    await status.click();
    assert.equal(await panel.locator('.tex-problem[data-severity=warning]').count(),4);
    const cd=panel.locator('.tex-problem').filter({hasText:'· CD'});
    assert.match(await cd.locator('.tex-problem-location').textContent(),new RegExp(cdLine+':1'));
    const expand=cd.locator('.tex-problem-expand');
    const jump=cd.locator('.tex-problem-jump');
    assert.ok((await expand.boundingBox()).x < (await jump.boundingBox()).x);
    const arrow=expand.locator('svg');
    assert.equal(await arrow.evaluate(svg=>getComputedStyle(svg).transitionProperty),'transform');
    await expand.click();
    assert.equal(await expand.getAttribute('aria-expanded'),'true');
    await page.waitForFunction(()=>[...document.querySelectorAll('.tex-problem-expand[aria-expanded=true] svg')]
      .some(svg=>Math.abs(new DOMMatrixReadOnly(getComputedStyle(svg).transform).b-1)<.001));
    assert.match(await cd.locator('.tex-problem-detail').textContent(),/\\rightarrow/);
    await jump.click();
    assert.equal(await page.evaluate(()=>getSelection().toString()),'\\begin{CD}');
    const wave=page.locator('.cm-line').filter({hasText:'\\begin{CD}'}).locator('.tex-problem-range[data-severity=warning]');
    assert.equal(await wave.allTextContents().then(parts=>parts.join('')),'\\begin{CD}');
    assert.equal(await wave.first().evaluate(mark=>getComputedStyle(mark).textDecorationStyle),'wavy');
    const dot=page.locator('.cm-tex-problems [title*="environment CD"]');
    await dot.waitFor();
    assert.match(await dot.getAttribute('title'),/MathLive/);
    await page.locator('[data-source-mode=split]').click();
    await panel.waitFor();
    assert.match(await cd.locator('.tex-problem-location').textContent(),new RegExp(cdLine+':1'));
    await cd.locator('.tex-problem-jump').click();
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('Enter');
    await page.waitForFunction(line=>[...document.querySelectorAll('.tex-problem-location')]
      .some(location=>location.textContent.endsWith(' '+line+':1')),cdLine+1);
    await page.locator('[data-source-mode=body]').click();
    await panel.waitFor({state:'hidden'});
    await status.waitFor({state:'hidden'});
    await page.locator('[data-source-mode=split]').click();
    await status.waitFor();
    assert.equal(await status.getAttribute('aria-expanded'),'false');

    await page.locator('input[type=file]').setInputFiles({
      name:'clean.tex',mimeType:'text/plain',buffer:Buffer.from('\\begin{document}\n$x$\n\\end{document}\n'),
    });
    for(const mode of ['source','split']){
      await page.locator('[data-source-mode='+mode+']').click();
      await status.waitFor();
      assert.equal(await status.textContent(),'Problems 0');
      assert.equal(await page.locator('.tex-problems-toggle [data-severity]').count(),0);
      await status.click();
      await panel.getByText('No problems found').waitFor();
      await page.keyboard.press('Escape');
      await panel.waitFor({state:'hidden'});
    }
    await page.locator('[data-source-mode=source]').click();
    const input=page.locator('.tex-code .cm-content');
    await input.click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.insertText('\\begin{document}\n} \\label{x}\\label{x}\n\\end{document}\nunused');
    await status.click();
    for(const severity of ['error','warning','info']){
      await panel.locator('.tex-problem[data-severity='+severity+']').waitFor();
      await status.locator('[data-severity='+severity+']').waitFor();
      await page.locator('.tex-problems-toggle [data-severity='+severity+']').waitFor();
    }
    await panel.locator('[data-severity=error] .tex-problem-jump').click();
    assert.equal(await page.evaluate(()=>getSelection().toString()),'}');
    await page.keyboard.press('Backspace');
    await panel.locator('[data-severity=error]').waitFor({state:'detached'});
    await panel.locator('[data-severity=info] .tex-problem-jump').click();
    assert.equal(await page.evaluate(()=>getSelection().toString()),'unused');

    await input.click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.insertText('\\documentclass{article}\n\\begin{document}\n\\sectoin{A}\n\\begin{tabular}{ll}\nA & B & C\\\\\n\\end{tabular}\n\\end{document}\n');
    await panel.locator('.tex-problem').filter({hasText:'Unknown command'}).waitFor();
    await panel.locator('.tex-problem').filter({hasText:'Extra alignment tab'}).waitFor();

    const client=await page.context().newCDPSession(page);
    await input.click();
    await page.keyboard.press('ControlOrMeta+End');
    await client.send('Input.imeSetComposition',{text:'ni',selectionStart:2,selectionEnd:2});
    await client.send('Input.insertText',{text:'你'});
    await page.waitForFunction(()=>document.querySelector('.tex-code .cm-content')?.textContent.includes('你'));
    await panel.locator('.tex-problem').filter({hasText:'Unknown command'}).waitFor();

    const hiDpi=await context.browser().newContext({
      locale:'en-US',viewport:{width:1280,height:800},deviceScaleFactor:2,
    });
    const sharp=await hiDpi.newPage();
    try{
      await sharp.goto(url);
      await sharp.waitForFunction(()=>document.querySelector('.ProseMirror')?.editor);
      await sharp.locator('input[type=file]').setInputFiles({
        name:'hidpi.tex',mimeType:'text/plain',
        buffer:Buffer.from('\\documentclass{article}\n\\begin{document}\n\\sectoin{A}\n\\end{document}\n'),
      });
      await sharp.locator('[data-source-mode=source]').click();
      const sharpStatus=sharp.locator('.document-status-problems');
      await sharpStatus.waitFor();
      await sharpStatus.click();
      const sharpPanel=sharp.locator('.tex-problems');
      await sharpPanel.waitFor();
      assert.ok(await sharpPanel.evaluate(node=>{
        const dock=document.querySelector('.tex-problems-dock');
        const code=document.querySelector('.tex-code');
        return dock && code.contains(node) && node.getBoundingClientRect().height>=96;
      }));
      await sharpPanel.locator('.tex-problem').filter({hasText:'Unknown command'}).waitFor();
    } finally {
      await sharp.close();
      await hiDpi.close();
    }
  } finally { await page.close(); }
};
