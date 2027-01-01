// Reuse the packaged desktop ribbon and native host from folio-desktop-browser.mjs --table-tools.
import assert from 'node:assert/strict';

export async function tableControls(page,surface,native){
  const k=page.keyboard,read=()=>surface.locator('#source .cm-content').evaluate(el=>el.cmView.view.state.doc.toString());
  const ready=()=>native?page.frame({url:/\/folio\/index\.html/}).waitForFunction(
    ()=>document.querySelector('#typesetter').textContent==='LuaLaTeX',null,{timeout:60000}):Promise.resolve();
  const input=surface.locator('#input');
  await input.focus();
  await page.locator('[data-group=insert]').click();
  await page.locator('[data-source-action="▦"]:visible').click();
  await page.locator('.table-size-grid [data-rows="2"][data-cols="2"]').click();
  await k.type('Alpha');
  for(const word of ['Beta','One','Two']){
    await k.press('Tab');await k.type(word);
  }
  await ready();
  const base=await read();
  await page.locator('[data-group=table]').click();
  const repeat=page.locator('header [data-source-action="续表"]:visible');
  assert.equal(await repeat.isDisabled({timeout:4000}),native);
  if(!native){
    const was=await repeat.getAttribute('aria-pressed');
    await repeat.click();
    assert.notEqual(await repeat.getAttribute('aria-pressed'),was);
    await repeat.click();
    assert.equal(await repeat.getAttribute('aria-pressed'),was);
    assert.equal(await read(),base);
  }
  const merge=page.locator('header [data-source-action="merge"]:visible'),split=page.locator('header [data-source-action="split"]:visible');
  await input.focus();
  for(let i=0;i<3;i++)await k.press('Shift+Tab');
  await k.press('Home');
  for(let i=0;i<10;i++)await k.press('Shift+ArrowRight');
  await merge.click({timeout:3000});
  const changed=await read();
  assert.match(changed,/\\multicolumn\{2\}\{l\}\{Alpha Beta\}/);
  await ready();
  await k.type('X');
  assert.match(await read(),/Alpha BetaX\}/);
  await split.click({timeout:3000});
  await ready();
  assert.match(await read(),/\\multicolumn\{1\}\{l\}\{Alpha BetaX\}/);
  for(let i=0;i<3;i++)await k.press('Control+z');
  assert.equal(await read(),base);
  await k.press('ArrowLeft');
  // A default table has a row separator. Remove it explicitly before
  // selecting the first column; a multirow may not cover a printed rule.
  const borders=page.locator('header [aria-label="Border style"]:visible');
  await borders.click();
  await page.locator('select[aria-label="Middle rule"]:visible').selectOption('none');
  await k.press('Escape');
  await input.focus();
  await k.press('Home');
  for(let i=0;i<14;i++)await k.press('Shift+ArrowRight');
  await merge.click({timeout:3000});
  assert.match(await read(),/\\multirow\{2\}\{\*\}\{Alpha One\}/);
  await ready();
  await split.click({timeout:3000});
  assert.doesNotMatch(await read(),/\\multirow\{/);
  await ready();
  for(let i=0;i<3;i++)await k.press('Control+z');
  assert.equal(await read(),base);
  await k.press('ArrowLeft');
  await k.press('Control+e');
  await k.press('i');
  assert.match(await read(),/\\begin\{tabular\}\{cl\}/);
  await k.press('Control+z');
  assert.equal(await read(),base);
  await page.locator('header [data-source-action="线宽"]:visible').click();
  const field=surface.locator('dialog input');
  await field.fill('0.8pt');await k.press('Enter');
  assert.match(await read(),/\\setlength\{\\arrayrulewidth\}\{0.8pt\}/);
  await ready();
  await borders.click();
  await page.locator('[aria-label="Left rule"]:visible').check();
  assert.match(await read(),/\\begin\{tabular\}\{\|ll\}/);
  await k.press('Escape');
  await page.locator('header [aria-label="Size & spacing"]:visible').click();
  const size=page.locator('select[aria-label="Font size"]:visible');
  await size.selectOption('small');
  assert.match(await read(),/\\small/);
  await k.press('Escape');
  await page.locator('[aria-label="Enable table caption"]:visible').check();
  const caption=page.locator('input[aria-label="Table caption"]:visible');
  await caption.fill('Fields #1');
  await caption.press('Tab');
  assert.match(await read(),/\\caption\{Fields \\#1\}/);
  await ready();
  await input.focus();
  await k.press('Control+s');
  await page.waitForFunction(()=>!!window.saved);
  assert.equal(await page.evaluate(()=>window.saved),await read());
  console.log('Table merge, split, rule width, styles, caption and save passed',native?'LuaLaTeX':'Draft');
}
