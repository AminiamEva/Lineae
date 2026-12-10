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
    await page.keyboard.press('Escape');

    await page.evaluate(()=>{
      standaloneSave.saveTarget='copy';
      standaloneSave.pause=true;
    });
    await code.press('F12');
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

    // A picker read/decoding failure must be reported without replacing the
    // active draft or falling back to another picker with no explanation.
    const savedCopy=await page.evaluate(()=>standaloneSave.disk.copy);
    await code.focus();await page.keyboard.press('Control+End');
    await page.keyboard.insertText('% retained after rejected open');
    await page.evaluate(()=>{
      standaloneSave.invalidWrites=0;
      standaloneSave.validPicker=window.showOpenFilePicker;
      window.showOpenFilePicker=async()=>[{
        name:'invalid.tex',
        getFile:async()=>new File([new Uint8Array([0xff])],'invalid.tex'),
        createWritable:async()=>{standaloneSave.invalidWrites++;throw new Error('Invalid input must not be written');},
      }];
    });
    await revealToolbar(page);await page.locator('[data-group=files]').click();
    await page.locator('[data-tool=open]').click();
    await page.waitForFunction(()=>/valid|UTF-8|encoding/i.test(document.querySelector('#status')?.textContent??'') &&
      !document.querySelector('#status').hidden);
    assert.equal(await page.locator('.tex-filename').textContent(),'copy.tex');
    assert.match(await code.textContent(),/% retained after rejected open/);
    assert.equal(await page.locator('.tex-dirty').isVisible(),true);
    assert.equal(await page.evaluate(()=>standaloneSave.invalidWrites),0);
    assert.equal(await page.evaluate(()=>standaloneSave.disk.copy),savedCopy);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Control+s');
    await page.waitForFunction(()=>document.querySelector('#status')?.textContent==='Saved');
    assert.equal(await page.evaluate(()=>standaloneSave.disk.copy),savedCopy+'% retained after rejected open');
    assert.equal(await page.evaluate(()=>standaloneSave.disk.original),externallyChanged);
    await page.evaluate(()=>{
      standaloneSave.fallbacks=0;
      standaloneSave.fileClick=document.querySelector('#file').click;
      document.querySelector('#file').click=()=>{standaloneSave.fallbacks++;};
      window.showOpenFilePicker=async()=>{throw new DOMException('Permission denied','NotAllowedError');};
    });
    await revealToolbar(page);await page.locator('[data-group=files]').click();
    await page.locator('[data-tool=open]').click();
    await page.waitForFunction(()=>standaloneSave.fallbacks===1);
    assert.equal(await page.locator('.tex-filename').textContent(),'copy.tex');
    await page.evaluate(()=>{
      document.querySelector('#file').click=standaloneSave.fileClick;
      window.showOpenFilePicker=async()=>[{getFile:async()=>{throw new DOMException('File disappeared','NotFoundError');}}];
    });
    await page.locator('[data-tool=open]').click();
    await page.waitForFunction(()=>document.querySelector('#status')?.textContent==='File disappeared');
    assert.equal(await page.locator('.tex-filename').textContent(),'copy.tex');
    assert.equal(await page.evaluate(()=>standaloneSave.disk.copy),savedCopy+'% retained after rejected open');
    await page.evaluate(()=>{window.showOpenFilePicker=standaloneSave.validPicker;});
    await page.locator('[data-tool=open]').click();
    await page.waitForFunction(()=>document.querySelector('.tex-filename')?.textContent==='original.tex');
    assert.match(await code.textContent(),/External edit/,'retry opens the current on-disk content');
    assert.equal(await page.evaluate(()=>standaloneSave.disk.original),externallyChanged);
    console.log('PASS standalone picker rejects invalid encoding and retains draft and save target');
    console.log('PASS standalone save protects external changes and retains newer edits');
  } finally {
    await isolated.close();
  }
};
