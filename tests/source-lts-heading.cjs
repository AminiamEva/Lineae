const assert=require('node:assert/strict');

module.exports=async (context,url)=>{
  const page=await context.newPage();
  try{
    const original='\\documentclass{article}\r\n\\begin{document}\n' +
      'Unrelated  text. % retain comment\r\n\r\n' +
      'A \\emph {proof}\r\n\r\nTail.\n\\end{document}% tail';
    await page.goto(url);
    await page.evaluate(()=>{navigator.clipboard.writeText=async value=>{window.sourceForTest=value;};});
    await page.locator('#file').setInputFiles({name:'style.tex',mimeType:'text/plain',buffer:Buffer.from(original)});
    const proof=page.locator('.ProseMirror p').filter({hasText:'A proof'});
    await proof.click();
    const paper=page.locator('main .ProseMirror');
    assert.ok(await paper.evaluate(el=>el.editor.commands.setHeading({level:1})));
    assert.equal(await paper.locator('h1').textContent(),'A proof');
    const copy=async()=>{
      await page.locator('[data-source-mode=source]').click();
      await page.locator('.tex-actions button').nth(2).click();
      return page.evaluate(()=>window.sourceForTest);
    };
    const expected=original.replace('A \\emph {proof}', '\\section{A \\emph {proof}}');
    assert.equal(await copy(),expected,'style change owns only the added control word and braces');
    await page.locator('[data-source-mode=body]').click();
    await page.keyboard.press('ControlOrMeta+z');
    assert.equal(await copy(),original,'undo removes the wrapper without rewriting its title');
    await page.locator('[data-source-mode=body]').click();
    await page.keyboard.press('ControlOrMeta+y');
    assert.equal(await copy(),expected,'redo reapplies exactly the styled source');
    await page.locator('[data-source-mode=body]').click();
    await paper.locator('h1').click();
    assert.ok(await paper.evaluate(el=>el.editor.commands.setParagraph()));
    assert.equal(await copy(),original,'demoting a simple heading does not canonicalize its inline TeX');
  }finally{await page.close();}
};
