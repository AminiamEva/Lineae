import assert from 'node:assert/strict';

export async function pageFootnoteFlow(page,surface){
  const input=surface.locator('#input'),frame=await page.locator('#folio-workspace').boundingBox();
  const hostFrame=page.frame({url:/\/folio\/index\.html/});
  const k=page.keyboard;
  const value=()=>surface.locator('#source .cm-content').evaluate(el=>el.cmView.view.state.doc.toString());
  const settle=async()=>hostFrame.waitForFunction(()=>document.querySelector('#typesetter').textContent==='LuaLaTeX'&&document.querySelector('#sheets canvas')?.state?.layout?.phase==='converged',null,{timeout:90000});

  await k.type('Alpha Omega');await k.press('Home');for(let i=0;i<5;i++)await k.press('ArrowRight');await settle();
  const tab=page.locator('[data-group=reference]');
  await tab.click();
  const fn=page.locator('header [data-source-action="fn"]:visible');
  const dlg=surface.locator('dialog[open][data-kind=footnote]'),draft=dlg.locator('input');
  await fn.click();await draft.waitFor();
  const paper=await surface.locator('#sheets canvas').first().boundingBox(),rect=await draft.boundingBox();
  const original=await value();
  assert.ok(rect.y>paper.y+paper.height*.85&&rect.y+rect.height<=paper.y+paper.height);
  const focused=()=>draft.evaluate(el=>el===document.activeElement);
  assert.ok(await focused());
  await k.type('Cost $x^2$ and A&B');
  assert.equal(await value(),original);
  await k.press('Enter');
  const first=original.replace('Alpha','Alpha\\footnote{Cost $x^2$ and A\\&B}');
  assert.equal(await value(),first);
  await settle();
  const focus=()=>hostFrame.evaluate(()=>document.activeElement.id);
  assert.equal(await focus(),'input');
  await k.press('Control+z');assert.equal(await value(),original);
  await k.press('Control+Shift+z');assert.equal(await value(),first);
  await settle();
  async function marker(){
    const point=await hostFrame.evaluate(()=>{
      const {layout}=document.querySelector('#sheets canvas').state;
      const c=layout.lines.flatMap(l=>l.cells).find(c=>c.atom?.type==='raw');
      const el=document.querySelector('#stack'),box=el.getBoundingClientRect(),scale=new DOMMatrix(getComputedStyle(el).transform).a;
      return [box.left+(c.x+c.width/2)*scale,box.top+(c.y+c.height/2)*scale];
    });
    await page.mouse.dblclick(frame.x+point[0],frame.y+point[1]);
    await draft.waitFor({timeout:3000});
  }
  await marker();
  assert.equal(await draft.inputValue(),'Cost $x^2$ and A&B');
  await draft.fill('Changed');await k.press('Enter');
  const changed=original.replace('Alpha','Alpha\\footnote{Changed}');
  assert.equal(await value(),changed);
  await settle();
  await k.press('Control+z');assert.equal(await value(),first);
  await k.press('Control+z');assert.equal(await value(),original);
  await settle();
  await fn.click();await draft.fill('Cancel me');await k.press('Escape');
  assert.equal(await value(),original);assert.equal(await focus(),'input');
  await fn.click();await draft.fill('    ');await k.press('Enter');assert.equal(await value(),original);
  await fn.click();await draft.fill('Blur');await draft.blur();
  const blurred=original.replace('Alpha','Alpha\\footnote{Blur}');
  assert.equal(await value(),blurred);
  await input.focus();await k.press('Control+z');assert.equal(await value(),original);
  await settle();
  await k.type('\\footnote');await k.press('Enter');await draft.waitFor({timeout:3000});
  await draft.fill('Save');await k.press('Control+s');
  const saved=original.replace('Alpha','Alpha\\footnote{Save}');
  assert.equal(await value(),saved);await page.waitForFunction(s=>window.saved===s,saved);
  await settle();
  await k.type('X');
  assert.equal(await value(),saved.replace('} Omega','}X Omega'));
  await k.press('Control+z');assert.equal(await value(),saved);
  for(const mode of ['source','split','body']){
    await page.locator('[data-source-mode='+mode+']').click();
    assert.equal(await value(),saved);
  }
  const toggle=page.locator('#folio-toggle');
  await toggle.click();
  await page.locator('#folio-workspace').waitFor({state:'detached'});
  await toggle.click();
  await surface.locator('#sheets canvas').first().waitFor();
  assert.equal(await value(),saved);
}
