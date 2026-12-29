import assert from 'node:assert/strict';
import {chromium,webkit} from 'playwright';
import {pathToFileURL} from 'node:url';

const url=new URL(process.argv[2]??pathToFileURL('apps/web/folio/index.html'));
url.searchParams.set('inspect','');
for(const engine of [chromium,webkit]){
  const browser=await engine.launch();
  try{
    const page=await browser.newPage({viewport:{width:1320,height:900}});
    page.setDefaultTimeout(5000);
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.goto(url.href);
    await page.waitForFunction(()=>window.folio?.layout);
    await page.evaluate(()=>document.fonts.ready);
    const key=k=>page.keyboard.press(k);
    const select=(anchor,head)=>page.evaluate(s=>folio.select(s),{anchor,head});
    const open=(source,anchor=0,head=anchor)=>page.evaluate(({source,anchor,head})=>{
      folio.open({name:'Example.tex',source,assets:new Map()});
      folio.select({anchor,head});
    },{source,anchor,head});
    const field=name=>page.locator('[data-find="'+name+'"]');
    const count=()=>page.locator('#searchbar output').textContent();
    const source=()=>page.evaluate(()=>folio.model.source);
    const range=()=>page.evaluate(()=>folio.model.selection);
    const active=()=>page.evaluate(()=>document.activeElement.dataset.find||document.activeElement.id);
    const find=async (query,replacement)=>{
      await key('Control+h');
      if(query!=null)await field('query').fill(query);
      if(replacement!=null)await field('replacement').fill(replacement);
    };
    await open('one two one',11,8);
    await find();
    assert.equal(await count(),'2 / 2');
    await key('Escape');
    assert.deepEqual(await range(),{anchor:11,head:8});
    await key('Shift+ArrowRight');
    assert.deepEqual(await range(),{anchor:11,head:9});
    for(const method of ['replace','all','keyboard']){
      await open('one');
      await find('one','xxx');
      if(method==='keyboard'){
        await field('all').focus();await key('Enter');
      }else await field(method).click();
      assert.equal(await source(),'xxx');
      assert.equal(await active(),'query');
      await key('Escape');
      assert.equal(await active(),'input');
      assert.equal(await page.locator('#searchbar').isVisible(),false);
    }
    await open('ABC def ABC');
    await find('ABC','x');
    await select(11,8);
    assert.equal(await count(),'2 / 2');
    await field('replace').click();
    assert.equal(await source(),'ABC def x');
    assert.equal(await count(),'1 / 1');
    await select(0,9);
    await key('x');
    assert.equal(await count(),'0 / 0');
    assert.equal(await field('replace').isDisabled(),true);
    await key('Control+z');
    assert.equal(await source(),'ABC def x');
    assert.equal(await field('replace').isDisabled(),false);
    await key('Control+Shift+z');
    assert.equal(await count(),'0 / 0');
    await open('abc abc');
    await find('zz','y');
    await select(0,7);
    await page.keyboard.type('zz');
    assert.equal(await count(),'0 / 1');
    assert.equal(await field('next').isEnabled(),true);
    await open('alpha alpha',2);
    await find('alpha');
    assert.deepEqual(await range(),{anchor:6,head:11});
    await field('query').fill('alphaz');
    await field('query').fill('');
    await key('Escape');await key('x');
    assert.equal(await source(),'alxpha alpha');
    await find('alpha');
    await open('New',1);
    assert.equal(await page.locator('#searchbar').isVisible(),false);
    await find('absent');
    await key('Escape');await key('x');
    assert.equal(await source(),'Nxew');
    assert.deepEqual(errors,[]);
    console.log('PASS '+engine.name()+' Folio find focus, selection, history and document changes');
  }finally{await browser.close()}
}
