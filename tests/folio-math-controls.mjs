import assert from 'node:assert/strict';

// Used by folio-desktop-browser.mjs --math-controls [--native [--missing-type1]].
export async function mathControls(page,surface,native){
  const frame=page.frame({url:/\/folio\/index\.html/});
  const k=page.keyboard;
  const read=()=>surface.locator('#source .cm-content').evaluate(el=>el.cmView.view.state.doc.toString());
  const ready=async()=>{
    if(!native)return;
    await frame.waitForFunction(()=>/^(LuaLaTeX|Local layout|.*error)$/.test(document.querySelector('#typesetter').textContent),
      null,{timeout:60000});
    const status=surface.locator('#typesetter');
    const label=await status.textContent();
    if(process.argv.includes('--missing-type1')&&label==='Local layout')return;
    assert.equal(label,'LuaLaTeX',await status.getAttribute('title'));
  };
  const click=async action=>{
    const selector='[data-source-action='+JSON.stringify(action)+']';
    const control=page.locator(selector+':visible').first();
    if(!await control.isVisible())
      await page.locator('header .ribbon-group.is-collapsed:visible').filter({has:page.locator(selector)})
        .locator('.ribbon-group-toggle').click();
    assert.ok(await control.isEnabled(),action);
    await control.click();
  };
  await k.type('Formula ');
  await ready();
  await page.locator('.ribbon-tabs [data-group=math]').click();
  await click('$');
  await click('mathfrak');await k.type('g');
  await click('退出公式');await ready();
  await k.type('+');
  await click('$');
  const before=await read();
  await click('\\oiint');await k.type('x');
  await click('退出公式');
  const after=await read();
  assert.match(after,/\\mathfrak\{g\}/);
  assert.match(after,/\\oiint\s*x/);
  assert.match(after,/\\usepackage\{esint\}/);
  await ready();
  await k.press('Control+z');
  assert.equal(await read(),before);
  await k.press('Control+y');
  assert.equal(await read(),after);
  await ready();
  if(native&&process.argv.includes('--missing-type1')){
    // An unregistered export is useful for viewing but owns no edit map.
    const input=surface.locator('#input');
    assert.equal(await page.locator('#folio-typeset').count(),0);
    assert.equal(await surface.locator('#typesetter').textContent(),'Local layout');
    assert.ok(await input.isEnabled());
    await input.focus();await k.press('End');await k.type(' revised');
    const saved=await read();
    assert.equal(saved,after.replace('$\\oiint x$',()=>'$\\oiint x$ revised'));
    await k.press('Control+z');assert.equal(await read(),after);
    await k.press('Control+y');assert.equal(await read(),saved);
    await k.press('Control+s');await page.waitForFunction(text=>window.saved===text,saved);
    console.log('Missing Type 1 outline, protected PDF, Draft editing, undo and save passed');
    return;
  }
  assert.ok(await surface.locator('#input').isEnabled(),'reopenable equation must not lock the paragraph');
  await k.press('End');await k.type(' and ');
  await click('frac');
  await click('sqrt');await k.type('x');
  await k.press('Tab');await click('alpha');
  await click('退出公式');
  assert.match(await read(),/\\frac\{\\sqrt\{x\}\}\{\\alpha\}/);
  await ready();
  await k.press('End');await k.type(' then ');
  await click('$$');await click('matrix');
  for(const value of '1234'){
    if(value!=='1')await k.press('Tab');
    await k.type(value);
  }
  const field=surface.locator('math-field[data-lineae-editing]');
  const matrix=await field.evaluate(f=>f.value);
  await page.locator('.ribbon-tabs [data-group=insert]').click();
  // The formula is still a local draft. Leaving the matrix changes the
  // available controls even though it makes no change to the source.
  await k.press('Home');
  await page.waitForFunction(()=>document.querySelector('[data-source-action="＋ Row"]').disabled);
  await k.press('End');
  await page.waitForFunction(()=>!document.querySelector('[data-source-action="＋ Row"]').disabled);
  for(const [action,shape] of [['＋ Row',[3,2]],['＋ Column',[2,3]]]){
    await click(action);
    assert.deepEqual(await field.evaluate(f=>{
      const a=f._mathfield.model.root.body[1];
      return [a.rowCount,a.colCount];
    }),shape);
    await k.press('Control+z');
    assert.equal(await field.evaluate(f=>f.value),matrix);
  }
  await page.locator('.ribbon-tabs [data-group=math]').click();
  await click('退出公式');
  const saved=await read();
  assert.match(saved,/\\begin\{matrix\}1\s*&\s*2\s*\\\\\s*3\s*&\s*4\\end\{matrix\}/);
  await ready();
  await k.press('Control+s');
  await page.waitForFunction(text=>window.saved===text,saved);
  console.log('Math ribbon providers, nested fraction, Greek menu, display matrix and save passed',native?'LuaLaTeX':'draft');
}
