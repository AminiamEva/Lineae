import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {pathToFileURL} from 'node:url';
import {launchFolio} from '../scripts/folio-native.mjs';
import {source as sample} from '../apps/web/folio/sample.mjs';

export async function paperFixture(source){
  const native=process.argv.includes('--native');
  async function draft(){
    const browser=await chromium.launch();
    const page=await browser.newPage({viewport:{width:1200,height:900}});
    await page.goto(pathToFileURL('apps/web/folio/index.html').href+'?inspect');
    return {page,close:()=>browser.close()};
  }
  const {page,close}=native?
    await launchFolio({headless:true,inspect:true,trust:({source:s})=>s===sample||s===source}):
    await draft();
  const errors=[];
  page.on('pageerror',e=>errors.push(e.stack??e.message));
  const read=()=>page.evaluate(()=>folio.model.source);
  async function ready(){
    if(!native)return;
    await page.waitForFunction(()=>folio.layout?.phase==='converged'&&folio.layout.revision===folio.model.revision,
      null,{timeout:45000});
    assert.equal(await page.locator('#typesetter').textContent(),'LuaLaTeX');
  }
  try{
    await page.waitForFunction(()=>window.folio?.layout);
    await page.evaluate(source=>folio.open({name:'paper.tex',source,assets:new Map()}),source);
    await ready();
    return {page,read,ready,close,errors,native};
  }catch(e){
    await close();
    throw e;
  }
}
