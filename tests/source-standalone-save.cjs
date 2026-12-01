const assert = require('node:assert/strict');
const {revealToolbar} = require('./workspace-ui-helpers.cjs');

module.exports = async (context, url) => {
  const isolated = await context.browser().newContext({locale:'en-US',viewport:{width:1280,height:900}});
  const page = await isolated.newPage();
  try {
    await page.addInitScript(() => {
      const original = '\ufeff\\documentclass{article}\r\n\\begin{document}\r\nOriginal text.\r\n\\end{document}\r\n';
      const disk = {original, copy:''};
      window.standaloneSave = {disk, pending:null, aborts:0, saveTarget:'original', pause:false};
      function handle(key) {
        return {
          name:key+'.tex',
          async isSameEntry(other) { return this.name===other.name; },
          async getFile() { return new File([disk[key]],this.name); },
          async createWritable() {
            let text;
            return {
              async write(value) { text=value; },
              async close() {
                if(standaloneSave.pause) {
                  await new Promise(resolve=>{standaloneSave.pending=resolve;});
                }
                disk[key]=text;
              },
              async abort() { standaloneSave.aborts++; },
            };
          },
        };
      }
      window.showOpenFilePicker=async()=>[handle('original')];
      window.showSaveFilePicker=async()=>handle(standaloneSave.saveTarget);
    });
    await page.goto(url);
    await revealToolbar(page);
    await page.locator('[data-group=files]').click();
    await page.locator('[data-tool=open]').click();
    await page.locator('.ProseMirror').getByText('Original text.').waitFor();
    await page.locator('[data-source-mode=source]').click();
    const code=page.locator('.cm-content');
    await code.click();
    await page.keyboard.press('Control+End');
    await page.keyboard.insertText('% before save');
    const externallyChanged=await page.evaluate(()=>{
      const {disk}=standaloneSave;
      return disk.original=disk.original.replace('Original text.','External edit.');
    });

    const status=page.locator('#status');
    const saveAs=async()=>{
      await revealToolbar(page);
      await page.locator('[data-group=files]').click();
      await page.locator('[data-tool=saveAs]').click();
    };
    await page.keyboard.press('Control+s');
    await page.waitForFunction(()=>standaloneSave.aborts===1);
    assert.match(await status.textContent(),/File changed on disk/);
    await saveAs();
    await page.waitForFunction(()=>standaloneSave.aborts===2);
    assert.equal(await page.evaluate(()=>standaloneSave.disk.original),externallyChanged);
    assert.match(await status.textContent(),/File changed on disk/);
    assert.match(await code.textContent(),/% before save/);
    assert.equal(await page.locator('.tex-dirty').isVisible(),true);

    await page.evaluate(()=>{
      standaloneSave.saveTarget='copy';
      standaloneSave.pause=true;
    });
    await saveAs();
    await page.waitForFunction(()=>typeof standaloneSave.pending==='function');
    await code.focus();
    await page.keyboard.press('Control+End');
    await page.keyboard.insertText(' and after');
    await page.evaluate(()=>{
      standaloneSave.pause=false;
      standaloneSave.pending();
    });
    await page.waitForFunction(()=>document.querySelector('#status').textContent==='Saved snapshot. Newer changes are unsaved.');
    assert.equal(await page.evaluate(()=>standaloneSave.disk.copy),
      externallyChanged.replace('External edit.','Original text.')+'% before save');
    assert.match(await code.textContent(),/% before save and after/);
    assert.equal(await page.locator('.tex-dirty').isVisible(),true);

    await page.keyboard.press('Control+s');
    await page.waitForFunction(()=>standaloneSave.disk.copy.endsWith(' and after') &&
      document.querySelector('#status').textContent==='Saved');
    assert.equal(await page.locator('.tex-dirty').isVisible(),false);
    assert.equal(await page.evaluate(()=>standaloneSave.disk.original),externallyChanged);
    console.log('PASS standalone save protects external changes and retains newer edits');
  } finally {
    await isolated.close();
  }
};
