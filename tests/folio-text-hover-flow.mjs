import assert from 'node:assert/strict';

// Desktop Beta, blank editable document, native Lua session.
export async function textHoverFlow(page,surface){
  const frame=await page.locator('#folio-workspace').boundingBox();

  const hostFrame=page.frame({url:/\/folio\/index\.html/});
  const k=page.keyboard;
  const painter=page.locator('header .home-ribbon[data-ribbon-page=home] button[data-en-title="Format painter"]');
  const value=()=>surface.locator('#source .cm-content').evaluate(el=>el.cmView.view.state.doc.toString());
  const settle=async()=>hostFrame.waitForFunction(()=>document.querySelector('#typesetter').textContent==='LuaLaTeX'&&document.querySelector('#sheets canvas')?.state?.layout?.phase==='converged',null,{timeout:90000});
  await k.type('Test Mouse Cat Fox');
  await settle();
  const coords=word=>hostFrame.evaluate(({word,frame})=>{
    const {layout,source}=document.querySelector('#sheets canvas').state;
    const at=source.indexOf(word),cells=layout.lines.flatMap(l=>l.cells);
    const first=cells.find(c=>c.from===at),last=cells.find(c=>c.to===at+word.length);
    const el=document.querySelector('#stack'),box=el.getBoundingClientRect(),scale=new DOMMatrix(getComputedStyle(el).transform).a;
    const get=(c,x)=>[frame.x+box.left+(c.x+x*c.width)*scale,frame.y+box.top+(c.y+c.height*.5)*scale];
    return [get(first,.15),get(last,.85)];
  },{word,frame});

  const bar=page.locator('.text-float-toolbar[data-folio-text]');
  const visible=()=>bar.waitFor({state:'visible'});
  const hidden=()=>bar.waitFor({state:'hidden'});
  async function drag(word){
    const [a,b]=await coords(word),before=await value();
    await page.mouse.move(...a);
    await page.mouse.down();
    await page.mouse.move(...b,{steps:6});
    assert.ok(await bar.isHidden());
    assert.equal(await value(),before);
    await page.mouse.up();
  }
  await drag('Test');
  await visible();
  const [start,end]=await coords('Test');
  await page.evaluate(()=>{
    let events=0;
    const track=()=>events++;
    document.addEventListener('folio-text-hover',track);
    window.endTracking=()=>{document.removeEventListener('folio-text-hover',track);return events;};
  });
  await page.mouse.move(...start,{steps:8});
  await page.mouse.move(...end,{steps:8});
  assert.equal(await page.evaluate(()=>window.endTracking()),0,'hovering within the same row is silent');
  await bar.locator('.tft-bold').click();
  await settle();
  assert.match(await value(),/\\textbf\{Test\}/);
  assert.equal(await bar.locator('.tft-bold').getAttribute('aria-pressed'),'true');
  await painter.dblclick();
  for(const word of ['Mouse','Cat']){
    assert.equal(await painter.getAttribute('aria-pressed'),'true');
    await drag(word);
    await settle();
    assert.ok((await value()).includes('\\textbf{'+word+'}'));
    assert.ok(await bar.isHidden());
  }
  await k.press('Escape');
  assert.equal(await painter.getAttribute('aria-pressed'),'false');
  const original=await value();
  await drag('Fox');
  await visible();
  assert.equal(await value(),original);
  const size=bar.locator('[data-format-attribute=fontSize]');
  const base=await size.inputValue();
  await size.selectOption('16pt');
  assert.ok((await value()).includes('\\fontsize{16pt}'));
  await size.selectOption(base);
  assert.equal(await value(),original,'recover default size');
  await settle();
  await k.press('Escape');
  await hidden();
  const [point]=await coords('Fox');
  await page.mouse.move(...point);
  await visible();
  await bar.locator('[data-format-attribute=fontFamily]').selectOption('Arial');
  assert.match(await value(),/\\textsf\{Fox\}/);
  await k.press('Control+z');
  assert.equal(await value(),original);
  await settle();
  await drag('Fox');
  await visible();
  await bar.locator('.color-control').click();
  await page.locator('.color-popover-grid button').nth(2).click();
  const colored=await value();
  assert.match(colored,/\\textcolor\{brown\}\{Fox\}/);
  await k.press('Control+z');
  assert.equal(await value(),original);
  await k.press('Control+Shift+z');
  assert.equal(await value(),colored);
  await settle();
  await k.press('ArrowRight');
  await hidden();
  await drag('Fox');
  await visible();
  await page.mouse.move(point[0]+120,point[1]);
  await hidden();
  await page.mouse.move(...point);
  await visible();
  await page.mouse.wheel(0,140);
  await hidden();
  assert.equal(await value(),colored);
}
