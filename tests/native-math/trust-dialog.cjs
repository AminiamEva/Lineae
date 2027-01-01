const assert=require('node:assert/strict');

module.exports=async function checkTrustDialog(browser,address) {
  for(const [locale,xe,platform,scale] of [
    ['en',false,'Win32',1],['en',true,'MacIntel',2],
    ['zh-CN',false,'Win32',1.25],['zh-Hant',true,'Linux x86_64',1.5],
  ]){
    const page=await browser.newPage({viewport:{width:460,height:264},deviceScaleFactor:scale});
    try{
      await page.addInitScript(({locale,xe,platform})=>{
        window.trustLocale=locale;window.trustXe=xe;
        Object.defineProperty(navigator,'platform',{value:platform});
      },{locale,xe,platform});
      await page.goto(address+'/assets/trust/index.html');
      const ui=await page.evaluate(()=>{
        const buttons=[...document.querySelectorAll('button')];
        const first=buttons[0].getBoundingClientRect(),last=buttons[1].getBoundingClientRect();
        return {
          focus:document.activeElement.tagName,
          outline:getComputedStyle(document.activeElement).outlineStyle,
          order:buttons.map(button=>button.id),
          appearance:buttons.map(button=>getComputedStyle(button).backgroundColor),
          width:document.documentElement.scrollWidth,height:document.documentElement.scrollHeight,
          right:innerWidth-last.right,bottom:innerHeight-last.bottom,
          gap:last.left-first.right,aligned:last.top===first.top&&last.bottom===first.bottom,
        };
      });
      assert.equal(ui.focus,'H1');
      assert.equal(ui.outline,'none','initial heading should not look selected');
      assert.deepEqual(ui.order,platform==='Win32'?['approve','cancel']:['cancel','approve']);
      assert.equal(ui.appearance[0],ui.appearance[1]);
      assert.deepEqual([ui.width,ui.height,ui.right,ui.bottom,ui.gap,ui.aligned],[460,264,14,10,8,true]);
      assert.match(await page.locator('h1').textContent(),xe?/XeLaTeX/:/LuaLaTeX/);
      await page.keyboard.press('Enter');
      await page.keyboard.press('Space');
      await page.evaluate(()=>document.querySelector('#approve').click());
      assert.equal(await page.title(),'Lineae');
      await page.keyboard.press('Tab');
      assert.equal(await page.evaluate(()=>document.activeElement.id),ui.order[0]);
      assert.equal(await page.evaluate(()=>getComputedStyle(document.activeElement).outlineStyle),'solid');
      await page.keyboard.press('Escape');
      assert.equal(await page.title(),'Lineae:cancel');
      await page.reload();
      await page.locator('#approve').click();
      assert.equal(await page.title(),'Lineae:approve');
    }finally{
      await page.close();
    }
  }
};
