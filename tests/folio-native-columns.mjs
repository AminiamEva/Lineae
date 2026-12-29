// Exercise real TeX results, including focus transfer while a new section is pending.
import assert from 'node:assert/strict';
import {launchFolio} from '../scripts/folio-native.mjs';
import {source} from '../apps/web/folio/sample.mjs';

const fixture='\\documentclass{article}\n\\begin{document}\nAlpha one.\n\nBeta two.\n\nOutside.\n\\end{document}';
const {page,close}=await launchFolio({inspect:true,headless:true,trust:args=>[source,fixture].includes(args.source)});
const ready=()=>page.waitForFunction(()=>window.folio?.layout?.phase==='converged'&&
  folio.model.revision===folio.layout.revision,null,{timeout:45000});
const read=()=>page.evaluate(()=>folio.model.source);
const select=(a,b)=>page.evaluate(([a,b])=>
  folio.select({anchor:folio.model.source.indexOf(a),head:folio.model.source.indexOf(b)}),[a,b]);
async function mapped(){
  await ready();
  assert.ok(await page.evaluate(()=>document.activeElement.id==='input'&&
    folio.layout.lines.some(l=>l.stops.some(s=>s.pos===folio.model.selection.head))));
}
try{
  await ready();
  await page.evaluate(source=>folio.open({source,name:'section.tex',assets:new Map()}),fixture);
  await ready();
  await select('two','Alpha');
  await page.evaluate(()=>folio.action('columns',{count:2}));
  await mapped();
  const wrapped=await read();
  assert.ok(wrapped.includes('\\begin{multicols}{2}'));
  await select('one','one');
  await page.evaluate(()=>folio.action('columnBreak'));
  await mapped();
  const split=await read();
  assert.ok(split.includes('\\columnbreak'));
  await page.keyboard.type('Z');
  await mapped();
  assert.ok((await read()).includes('Zone'));
  for(const expected of [split,wrapped,fixture]){
    await page.keyboard.press('Control+z');
    await mapped();
    assert.ok(await read()===expected);
  }
  await select('two','Alpha');
  await page.evaluate(()=>{
    folio.action('columns',{count:2});
    folio.action('source');
  });
  await ready();
  assert.ok(await page.evaluate(()=>document.activeElement.classList.contains('cm-content')));
  assert.ok(await read()===wrapped);
  console.log('Native columns, column break, typing, history and Source focus passed');
}finally{await close();}
