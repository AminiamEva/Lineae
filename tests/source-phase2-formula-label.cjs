const assert = require('node:assert/strict');
const {revealToolbar} = require('./workspace-ui-helpers.cjs');

module.exports = async (context,url) => {
  const page = await context.newPage();
  try {
    const equation = '\\begin{equation}\r\n\\label \t{eq:old}\r\n\\frac12+x % keep eq\r\n\\end{equation}';
    const align = '\\begin{alignat}{1}\r\na&=b\\label {row:old}\\\\*[6pt]\r\n'+
      'c&=d\\label{row:other}% keep row\r\n\\end{alignat}';
    const original = '\\documentclass{article}\r\n\\usepackage{amsmath}\r\n\\begin{document}\n'+
      equation+'\n\n'+align+'\r\n\r\nUntouched  words. % keep prose\r\n\\end{document}% tail';
    await page.goto(url);
    await page.evaluate(() => {navigator.clipboard.writeText = async value => {window.formulaSource = value;};});
    await page.locator('#file').setInputFiles({name:'labels.tex',mimeType:'text/plain',buffer:Buffer.from(original)});
    await revealToolbar(page);
    await page.locator('[data-group=math]').click();
    const fields=page.locator('.ProseMirror .math-display math-field');
    const labelButton=page.locator('[data-source-action="equation label"]');
    const dialog=page.locator('.editor-dialog');
    const change = async (index,old,value) => {
      const field=fields.nth(index);
      // Release the previous MathLive field before switching formulas.
      await page.locator('.ProseMirror p').filter({hasText:'Untouched'}).click();
      await field.click();
      await field.evaluate(el=>el.shadowRoot?.querySelector('[part~="keyboard-sink"]')?.focus());
      await page.waitForFunction(index => {
        const field = document.querySelectorAll('.ProseMirror .math-display math-field')[index];
        return document.activeElement === field && !field?._mathfield?.focusBlurInProgress;
      }, index);
      if(index===1){
        await field.evaluate(el=>{
          for(let i=1;i<=el.lastOffset;i++)if(el._mathfield.model.at(i).value==='a'){el.position=i;return;}
          throw Error('Missing first alignment cell');
        });
      }
      await labelButton.evaluate(el=>el.click());
      await dialog.waitFor({timeout:3000});
      const input=dialog.locator('input');
      assert.equal(await input.inputValue(),old);
      await input.fill(value);
      await dialog.locator('button[type=submit]').click();
      await dialog.waitFor({state:'hidden'});
      await page.waitForFunction(value=>JSON.stringify(document.querySelector('.ProseMirror').editor.state.doc.toJSON()).includes(value),value);
    };
    const read = async () => {
      await page.locator('[data-source-mode=source]').click();
      await page.locator('.tex-actions button').nth(2).click();
      return page.evaluate(()=>window.formulaSource);
    };
    await change(0,'eq:old','eq:new');
    assert.ok(await fields.first().evaluate(field=>document.activeElement===field &&
      field.shadowRoot.activeElement?.matches('[part~="keyboard-sink"]')),
      'closing the label dialog restores keyboard input before moving to the next formula');
    await change(1,'row:old','row:new');
    const expected=original.replace('eq:old','eq:new').replace('row:old','row:new');
    assert.equal(await read(),expected,'modify only the label key of each formula');
    await page.locator('[data-source-mode=body]').click();
    await page.keyboard.press('ControlOrMeta+z');
    assert.equal(await read(),expected.replace('row:new','row:old'),'undo preserves align wrapper and comments');
  } finally {await page.close();}
};
