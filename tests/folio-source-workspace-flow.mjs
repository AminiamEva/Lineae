import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const mode=(page,name)=>page.locator('[data-source-mode='+name+']').click();
async function measure(code,preview,divider){
  const styles=await code.evaluate(el=>{
    const css=(selector,...names)=>{
      const style=getComputedStyle(el.querySelector(selector));
      return names.map(name=>style[name]);
    };
    return {font:css('.cm-scroller','fontSize','fontFamily','lineHeight'),
      padding:css('.cm-content','padding'),line:css('.cm-line','padding'),
      gutter:css('.cm-gutters','padding','borderRightWidth','backgroundColor'),
      first:el.querySelector('.cm-line').getBoundingClientRect().x};
  });
  return {...styles,code:await code.boundingBox(),preview:await preview.boundingBox(),divider:await divider.boundingBox()};
}
export async function measureOriginal(page){
  for(const name of ['editor.mjs','folio/folio.js','assets/ui/source-code.css']){
    const response=await page.request.get(new URL(name,page.url()).href);
    assert.ok(response.ok());
    assert.ok((await response.body()).equals(await readFile('apps/web/'+name)),name);
  }
  await mode(page,'split');
  const code=page.locator('.tex-workspace .tex-code-editor');
  await code.locator('.cm-content').waitFor();
  await page.locator('.tex-workspace').evaluate(panel=>Promise.all(panel.getAnimations().map(animation=>animation.finished)));
  const result=await measure(code,page.locator('.tex-workspace .tex-preview'),page.locator('.tex-workspace .tex-divider'));
  await mode(page,'body');
  return result;
}
export async function exerciseBeta(page,surface,expected,native){
  const input=surface.locator('#input'),code=surface.locator('#source'),sheet=surface.locator('#paper');
  const divider=surface.locator('#divider'),cm=code.locator('.cm-content');
  const zoom=async()=>Number(await page.locator('#document-zoom').inputValue());
  const size=()=>code.locator('.cm-scroller').evaluate(el=>getComputedStyle(el).fontSize);
  const docZoom=await zoom(),k=page.keyboard;
  const value=()=>cm.evaluate(el=>el.cmView.view.state.doc.toString());
  const host=page.frame({url:/\/folio\/index\.html/});
  const settle=async()=>{
    if(native)await host.waitForFunction(()=>document.querySelector('#typesetter').textContent==='LuaLaTeX',null,{timeout:60000});
    await host.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
  };
  await k.type('Echo Echo');
  await settle();
  const text=await value();
  assert.match(text,/Echo Echo/);
  await mode(page,'split');
  await cm.waitFor();
  await settle();
  const actual=await measure(code,sheet,divider);
  for(const prop of ['font','padding','line','gutter','first'])assert.deepEqual(actual[prop],expected[prop],prop);
  for(const prop of ['code','preview','divider']){
    for(const dim of ['x','width'])assert.equal(actual[prop][dim],expected[prop][dim],prop+' '+dim);
    assert.equal(actual[prop].height,actual.code.height);
  }
  assert.equal(await zoom(),100);
  const fold=code.locator('.cm-foldGutter .cm-gutterElement span').filter({hasText:'⌄'}).first();
  await fold.click({timeout:3000});
  await code.locator('.cm-foldPlaceholder').first().click({timeout:3000});
  assert.equal(await value(),text);
  for(const [key,percent] of [['ArrowRight',52],['Home',25],['End',75]]){
    await divider.press(key);
    assert.equal(await divider.getAttribute('aria-valuenow'),String(percent));
    assert.equal((await code.boundingBox()).width,1350*percent/100);
  }
  const bar=await divider.boundingBox();
  await page.mouse.move(bar.x+4,bar.y+20);
  await page.mouse.down();await page.mouse.move(675,bar.y+20);await page.mouse.up();
  assert.equal(await divider.getAttribute('aria-valuenow'),'50');

  // Real CodeMirror selection remains visible when the paper owns focus.
  await input.focus();
  for(let i=0;i<4;i++)await k.press('Shift+ArrowLeft');
  await code.locator('.cm-selectionBackground').first().waitFor({state:'visible',timeout:3000});
  const end=text.lastIndexOf('Echo')+4,start=text.indexOf('Echo');
  assert.deepEqual(await cm.evaluate(el=>{
    const {anchor,head}=el.cmView.view.state.selection.main;
    return [anchor,head,el.cmView.view.hasFocus];
  }),[end,end-4,false]);
  await cm.focus();
  await k.press('Home');
  await cm.evaluate((el,pos)=>el.cmView.view.dispatch({selection:{anchor:pos,head:pos}}),start);
  for(let i=0;i<4;i++)await k.press('Shift+ArrowRight');
  assert.deepEqual(await surface.locator('canvas').first().evaluate(canvas=>{
    const {anchor,head}=canvas.state.selection;
    return [anchor,head,canvas.state.source.slice(anchor,head)];
  }),[start,start+4,'Echo']);
  await input.focus();
  await k.type('Edited');
  assert.equal(await value(),text.replace('Echo Echo','Edited Echo'));
  await k.press('Control+z');
  assert.equal(await value(),text);
  await settle();

  await cm.focus();await k.press('Control+Home');await k.press('ArrowRight');
  assert.equal(await input.isDisabled(),true,'a source command has no paper insertion point');
  assert.equal(await surface.locator('#cursor').isVisible(),false);
  await cm.evaluate((el,pos)=>el.cmView.view.dispatch({selection:{anchor:pos,head:pos}}),end);
  assert.equal(await input.isEnabled(),true);
  const wheel=(target,modifier,deltaY=-100)=>target.evaluate((el,{modifier,deltaY})=>
    !el.dispatchEvent(new WheelEvent('wheel',{[modifier]:true,deltaY,bubbles:true,cancelable:true})),{modifier,deltaY});
  await cm.hover();
  await k.down('Control');
  try{await page.mouse.wheel(0,-100);}finally{await k.up('Control');}
  await host.waitForFunction(()=>getComputedStyle(document.querySelector('#source .cm-scroller')).fontSize==='17px',null,{timeout:3000});
  assert.equal(await size(),'17px');
  assert.equal(await zoom(),100);
  assert.equal(await wheel(sheet,'metaKey'),true);
  assert.equal(await zoom(),105);
  await cm.focus();
  await k.press('Control+0');
  assert.equal(await size(),'16px');
  // Re-enter the code pane to start a separate gesture.
  await sheet.hover();await cm.hover();
  assert.equal(await wheel(cm,'metaKey'),true);
  assert.equal(await size(),'17px');
  await mode(page,'body');
  assert.equal(await zoom(),docZoom);
  assert.equal(await wheel(sheet,'ctrlKey'),true);
  assert.equal(await zoom(),docZoom+12);
  await mode(page,'source');
  assert.equal(await size(),'17px');
  assert.equal((await code.boundingBox()).width,1350);
  assert.equal(await sheet.isVisible(),false);
  await mode(page,'split');
  assert.equal(await zoom(),105);
  await page.setViewportSize({width:800,height:720});
  await settle();
  assert.equal(await divider.isVisible(),false);
  const top=await code.boundingBox(),bottom=await sheet.boundingBox();
  assert.equal(top.width,bottom.width);
  assert.equal(top.height,bottom.height);
  assert.equal(top.y+top.height,bottom.y);
  assert.equal(await size(),'17px');
  assert.equal(await value(),text);
  await page.setViewportSize({width:1350,height:870});
  await page.locator('#folio-toggle').click();
  await page.locator('#folio-workspace').waitFor({state:'detached'});
  await mode(page,'source');
  const regular=page.locator('.tex-workspace .cm-scroller');
  await regular.waitFor();
  assert.equal(await regular.evaluate(el=>getComputedStyle(el).fontSize),'17px');
  console.log('Beta split geometry, source selection and independent zoom passed',native?'native':'draft');
}
