const assert=require('node:assert/strict');
async function revealToolbar(page){if(await page.locator('#toolbar-collapse').getAttribute('aria-expanded')==='false')await page.locator('#toolbar-collapse').click();}
async function openFileRibbon(page){
  await revealToolbar(page);
  const fileRibbon=page.locator('.file-ribbon');
  if(!await fileRibbon.isVisible())await page.locator('[data-group=files]').click();
  await fileRibbon.waitFor();
  return fileRibbon;
}
async function revealRibbonControl(page,group,control){
  if(!await control.isVisible()){
    await page.locator(`.ribbon [data-ribbon-group="${group}"] .ribbon-group-toggle`).click();
    await control.waitFor({state:'visible'});
  }
  return control;
}
async function setIndentOnSave(page,enabled){
  await page.locator('#settings-open').click();
  const control=page.locator('[data-setting="editing.indentOnSave"]');
  if(enabled)await control.check();else await control.uncheck();
  await page.locator('#settings-apply').click();
  assert.equal(await control.isChecked(),enabled);
  await page.locator('#settings-close').click();
}
async function createTreeEntry(page,name){
  if(await page.locator('.add-files-dialog').count()){
    await page.locator('[data-add-file-name]').fill(name);
    await page.locator('[data-add-file-create]').click();
    await page.locator('.add-files-dialog').waitFor({state:'detached'});
    return;
  }
  const input=page.locator('[data-project-name]');await input.fill(name);await input.press('Enter');await input.waitFor({state:'detached'});
}
async function openEngineSettings(page){
  await page.locator('#settings-open').click();
  const group=page.locator('[data-settings-group=typesetting]');
  if(!await group.evaluate(n=>n.open))await group.locator('summary').click();
  return group;
}
async function chooseEngine(page,value){
  const group=await openEngineSettings(page);
  await group.locator('#engine-choice').selectOption(value);
  await page.locator('#settings-apply').click();
  await page.locator('#settings-close').click();
}
async function readEngineSettings(page){
  const group=await openEngineSettings(page);
  const state={choice:await group.locator('#engine-choice').inputValue(),status:await group.locator('output').innerText(),
    diagnostics:await group.locator('li').allTextContents()};
  await page.locator('#settings-close').click();
  return state;
}
async function decodeTemplateCovers(cards){
  await cards.locator('img').evaluateAll(async images=>{
    for(const img of images){
      // Exercise the same viewport-driven loading path as a user scrolling the grid.
      img.scrollIntoView({block:'nearest',inline:'nearest'});
      if(!img.getAttribute('src') || !img.complete){
        await new Promise((resolve,reject)=>{
          img.addEventListener('load',resolve,{once:true});
          img.addEventListener('error',()=>reject(new Error('Failed to load '+img.src)),{once:true});
        });
      }
      const bitmap=await createImageBitmap(img);
      bitmap.close();
    }
  });
}
module.exports={decodeTemplateCovers,openEngineSettings,chooseEngine,readEngineSettings,revealToolbar,openFileRibbon,revealRibbonControl,setIndentOnSave,createTreeEntry};
