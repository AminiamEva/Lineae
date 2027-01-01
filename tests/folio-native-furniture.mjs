import assert from 'node:assert/strict';
import {launchFolio} from '../scripts/folio-native.mjs';
import {source} from '../apps/web/folio/sample.mjs';

const {page,close}=await launchFolio({inspect:true,headless:true,trust:args=>args.source===source});
const errors=[];
page.on('pageerror',error=>errors.push(error.message));
async function settled(){
  await page.waitForFunction(()=>window.folio?.layout?.phase==='converged'&&
    folio.layout.revision===folio.model.revision,null,{timeout:45000});
  assert.deepEqual(errors,[]);
}
try{
  await settled();
  const dialog=page.locator('dialog[data-kind=furniture]');
  const open=async()=>{
    await page.locator('[data-action=more]').click();
    await page.locator('[data-action=furniture]:visible').click();
    await dialog.waitFor({state:'visible'});
  };
  const input=name=>dialog.locator('[name="'+name+'"]');
  await open();
  await input('header-left').fill('Folio & Waves');
  await input('header-right').fill('Sheet ');
  await dialog.getByRole('button',{name:'Insert page number'}).click();
  await input('footer-left').fill('End');
  await input('footerRule').check();
  await dialog.locator('button[type=submit]').click();
  await dialog.waitFor({state:'hidden'});
  await settled();
  const result=await page.evaluate(()=>{
    const dl=folio.layout.views[0].dl;
    const items=[...dl.other,...dl.lines.flatMap(l=>l.items)];
    return {source:folio.model.source,
      glyphs:items.filter(x=>x[0]==='g').map(x=>String.fromCodePoint(x[2])).join('')};
  });
  assert.ok(result.source.includes('\\fancyhead[L]{Folio \\& Waves}'));
  assert.ok(result.source.includes('\\fancyhead[R]{Sheet \\thepage}'));
  assert.ok(result.source.includes('\\fancyfoot[L]{End}'));
  assert.ok(result.source.endsWith(source.slice(source.indexOf('\\begin{document}'))));
  assert.match(result.glyphs,/Folio&Waves/);
  assert.match(result.glyphs,/Sheet1/);
  assert.match(result.glyphs,/End/);
  await open();
  assert.equal(await input('header-left').inputValue(),'Folio & Waves');
  await input('header-center').fill('Unused');
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'hidden'});
  assert.equal(await page.evaluate(()=>folio.model.source),result.source);
  await page.keyboard.press('Control+z');await settled();
  assert.equal(await page.evaluate(()=>folio.model.source),source);
  await page.keyboard.press('Control+y');await settled();
  assert.equal(await page.evaluate(()=>folio.model.source),result.source);
  await open();
  await input('oddEven').check();
  assert.equal(await input('header-left-even').inputValue(),'Folio & Waves');
  await input('header-left-even').fill('Second');
  await input('header-center').focus();
  await dialog.getByRole('button',{name:'Insert left mark'}).click();
  await input('footer-right-even').focus();
  await dialog.getByRole('button',{name:'Insert right mark'}).click();
  await input('headerWidth').selectOption('0.8pt');
  await input('footerColor').fill('#205060');
  await dialog.locator('button[type=submit]').click();
  await dialog.waitFor({state:'hidden'});await settled();
  const split=await page.evaluate(()=>folio.model.source);
  assert.match(split,/\\fancyhead\[LE\]\{Second\}/);
  assert.match(split,/\\fancyhead\[CO\]\{\\leftmark\}/);
  assert.match(split,/\\fancyfoot\[RE\]\{\\rightmark\}/);
  assert.match(split,/\\color\[HTML\]\{205060\}/);
  await open();
  assert.ok(await input('oddEven').isChecked());
  assert.equal(await input('headerWidth').inputValue(),'0.8pt');
  assert.equal(await input('footerColor').inputValue(),'#205060');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+z');await settled();
  assert.equal(await page.evaluate(()=>folio.model.source),result.source);
  console.log('Native header, footer, page field, rule and undo/redo passed.');
}finally{await close();}
