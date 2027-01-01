import {chromium,webkit} from 'playwright';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';

const browser=await (process.env.BROWSER==='webkit'?webkit:chromium).launch();
try{
  const page=await browser.newPage({viewport:{width:1300,height:900}});
  page.setDefaultTimeout(5000);
  const url=process.env.FOLIO_URL??pathToFileURL('apps/web/folio/index.html').href;
  await page.goto(url+'?inspect');
  await page.waitForFunction(()=>window.folio?.layout);
  const open=async(source,kind='reverse')=>page.evaluate(({source,kind})=>{
    folio.open({source,name:'test.tex',assets:new Map()});
    const at=source.indexOf('Hello');
    folio.select(kind==='source'?{anchor:2,head:2}:kind==='reverse'?{anchor:at+5,head:at}:{anchor:at,head:at+5});
    folio.action('settings');
  },{source,kind});
  const input=name=>page.locator('#settings input[name='+name+']');
  const set=(name,value)=>input(name).evaluate((el,value)=>{
    el.value=value;el.dispatchEvent(new Event('input'));
  },value);
  const close=async value=>{
    await page.locator('#settings button[value='+value+']').click();
    await page.locator('#settings').waitFor({state:'detached'});
  };
  const state=()=>page.evaluate(()=>({source:folio.model.source,selection:folio.model.selection,left:folio.layout.left}));
  const doc=pre=>['\\documentclass{article}',pre,'\\begin{document}Hello World\\end{document}'].join('\r\n');
  for(const spread of [1,1.05,1.2,1.35,1.6]){
    const source=doc('\\linespread{'+spread+'}');
    await open(source);
    const spacing=input('spacing');
    assert.equal(+await spacing.inputValue(),spread);
    await spacing.press(spread===1.6?'ArrowLeft':'ArrowRight');
    assert.ok(Math.abs(+await spacing.inputValue()-(spread===1.6?1.55:spread+.05))<.0001);
    await close('cancel');
    assert.equal((await state()).source,source);
  }
  for(const kind of ['reverse','forward','source']){
    const source=doc('\\usepackage[margin=1.5cm]{caption}');
    await open(source,kind);
    const before=await state();
    assert.equal(before.left,94);
    await set('size','11');
    await set('margin','31');
    await set('spacing','1.2');
    await close('apply');
    const after=await state();
    assert.ok(Math.abs(after.left-31*96/25.4)<.001);
    assert.ok(after.source.includes('\\usepackage[margin=1.5cm]{caption}'));
    assert.ok(after.source.includes('\\usepackage[margin=31mm]{geometry}\r\n\\linespread{1.2}\r\n'));
    const at=after.source.indexOf('Hello');
    assert.deepEqual(after.selection,kind==='source'?{anchor:2,head:2}:
      kind==='reverse'?{anchor:at+5,head:at}:{anchor:at,head:at+5});
    await page.evaluate(()=>folio.action('undo'));
    assert.deepEqual(await state(),before);
    await page.evaluate(()=>folio.action('redo'));
    assert.deepEqual(await state(),after);
  }
  console.log('PASS Folio settings and history');
}finally{await browser.close();}
