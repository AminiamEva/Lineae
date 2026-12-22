const assert=require('node:assert/strict');
const installMockNativeTex=require('./native-math/mock-bridge.cjs');

module.exports=async function(context,url){
  // Isolate the persisted desktop engine preference from the remaining editor tests.
  const page=await context.browser().newPage();
  page.setDefaultTimeout(6000);
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  try{
    await page.addInitScript(installMockNativeTex);
    await page.addInitScript(()=>{
      window.__LINEAE_DESKTOP_ENGINE_TOGGLE__=true;
      const {core}=window.__TAURI__;
      const invoke=core.invoke;
      let first=true;
      core.invoke=async(name,args)=>{
        if(name==='native_tex_open' && first){
          first=false;
          return null; // the native trust window was dismissed
        }
        return invoke(name,args);
      };
    });
    await page.goto(url,{waitUntil:'networkidle'});
    const editor=page.locator('.document-page .ProseMirror');
    const engine=page.locator('#native-tex-toggle');
    await editor.click();
    await page.keyboard.insertText('Before');
    await engine.click();
    await page.waitForFunction(()=>['off','error'].includes(document.querySelector('#native-tex-preview').dataset.state));
    assert.equal(await engine.getAttribute('data-engine'),'xe');
    assert.equal(await page.locator('.tex-problem[data-source=compiler]').count(),0);
    assert.equal(await page.evaluate(()=>localStorage.getItem('lineae.native-document-workspace')),'1');
    await editor.click();
    await page.keyboard.press('End');
    await page.keyboard.insertText('After');
    await engine.click();
    await page.waitForFunction(()=>nativeProbe.source?.includes('After') && nativeProbe.source.includes('Before'));
    assert.equal(await engine.getAttribute('data-engine'),'lua');
    assert.deepEqual(errors,[]);
  }finally{await page.close();}
};
