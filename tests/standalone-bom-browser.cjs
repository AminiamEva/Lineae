const assert=require('node:assert/strict');
const {readFile}=require('node:fs/promises');
const {openFileRibbon}=require('./workspace-ui-helpers.cjs');

module.exports=async function checkStandaloneBom(context,url){
  const isolated=await context.browser().newContext({locale:'en-US',viewport:{width:1440,height:900}});
  const page=await isolated.newPage();
  try{
    await page.addInitScript(()=>{
      window.bomWrites=[];
      window.showSaveFilePicker=async()=>({
        name:'bom.tex',
        createWritable:async()=>({write:async value=>window.bomWrites.push(value),close:async()=>{}}),
      });
    });
    await page.goto(url);
    const source=Buffer.from('\uFEFF\\documentclass{article}\r\n\\begin{document}\r\nBOM sample.\r\n\\end{document}\r\n');
    const open=(name,buffer)=>page.locator('input#file').setInputFiles({name,mimeType:'text/plain',buffer});
    await open('bom.tex',source);
    await page.locator('.ProseMirror').getByText('BOM sample.').waitFor();
    await openFileRibbon(page);

    const download=page.waitForEvent('download');
    await page.locator('#download').click();
    const zip=await readFile(await (await download).path());
    assert.equal(zip.readUInt32LE(0),0x04034b50);
    const offset=30+zip.readUInt16LE(26)+zip.readUInt16LE(28);
    assert.deepEqual(zip.subarray(offset,offset+zip.readUInt32LE(18)),source,'Standalone ZIP preserves the BOM and CRLF');

    const saveCopy=async index=>{
      await openFileRibbon(page);
      await page.locator('[data-tool=saveAs]').click();
      await page.waitForFunction(index=>window.bomWrites.length>index &&
        document.querySelector('#status')?.textContent==='Saved',index);
      const text=await page.evaluate(index=>window.bomWrites[index],index);
      assert.deepEqual(Buffer.from(text),source,'Save As preserves the loaded file byte for byte');
    };
    await page.evaluate(()=>{window.testPicker=window.showSaveFilePicker;window.showSaveFilePicker=undefined;});
    const [plain]=await Promise.all([page.waitForEvent('download'),page.keyboard.press('ControlOrMeta+s')]);
    assert.equal(plain.suggestedFilename(),'bom.tex');
    assert.deepEqual(await readFile(await plain.path()),source);
    await page.evaluate(()=>{window.showSaveFilePicker=window.testPicker;});
    await saveCopy(0);
    await open('invalid.tex',Buffer.from([0xff,0xfe,0xff,0x41]));
    await page.waitForFunction(()=>/valid|UTF-8/i.test(document.querySelector('#status')?.textContent??''));
    await page.locator('.ProseMirror').getByText('BOM sample.').waitFor();
    await saveCopy(1);
    console.log('PASS: standalone BOM survives Save As, ZIP, and a failed replacement open');
  }finally{await isolated.close();}
};
