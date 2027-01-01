import {launchFolio} from '../scripts/folio-native.mjs';
import {source as sample} from '../apps/web/folio/sample.mjs';
import assert from 'node:assert/strict';

const fixture=['\\documentclass{article}','\\begin{document}','Before.','','\\begin{tabular}{|l|c|}',
  '\\hline Alpha & Beta \\\\ \\hline','One & Two \\\\ \\hline','\\end{tabular}','','After.','\\end{document}'].join('\r\n');
const {page,close}=await launchFolio({inspect:true,headless:true,trust:args=>[sample,fixture].includes(args.source)});
const errors=[];
page.on('pageerror',e=>errors.push(e.message));
const ready=async()=>{
  await page.waitForFunction(()=>window.folio?.layout?.phase==='converged'&&
    folio.layout.revision===folio.model.revision,null,{timeout:45000});
  assert.equal(await page.locator('#typesetter').textContent(),'LuaLaTeX');
  assert.deepEqual(errors,[]);
};
const source=()=>page.evaluate(()=>folio.model.source);
const hover=async()=>{
  const point=await page.evaluate(()=>{
    const {layout,scale}=folio,rect=document.querySelector('#stack').getBoundingClientRect();
    const a=layout.areas[0];
    return {x:rect.x+scale*(a.x+a.width/2),y:rect.y+scale*(a.y+a.height/2),count:layout.areas.length};
  });
  assert.equal(point.count,4);
  await page.mouse.move(point.x,point.y);
};
async function drag(what,dx,dy,cancel=false){
  await hover();
  const handle=page.locator('#table-tools [data-resize="'+what+'"]').first();
  const box=await handle.boundingBox({timeout:2500});
  assert.ok(box);
  const x=box.x+box.width/2,y=box.y+box.height/2;
  await page.mouse.move(x,y);await page.mouse.down();
  const before=await source();
  await page.mouse.move(x+dx,y+dy,{steps:5});
  assert.equal(await source(),before,'a drag paints a guide and no source changes');
  if(cancel)await page.keyboard.press('Escape');
  await page.mouse.up();
  if(cancel)assert.equal(await source(),before);
  else assert.notEqual(await source(),before);
  await ready();
}
try{
  await ready();
  await page.evaluate(source=>{
    folio.open({source,name:'resize.tex',assets:new Map()});
    const pos=source.indexOf('Alpha');
    folio.select({anchor:pos+4,head:pos});
  },fixture);
  await ready();
  await drag('column',25,0,true);
  await drag('column',29,0);
  const first=await source();
  assert.match(first,/\\usepackage\{array\}/);
  assert.match(first,/\\begin\{tabular\}\{\|p\{[\d.]+pt\}\|>\{\\centering\\arraybackslash\}p\{[\d.]+pt\}\|\}/);
  const pos=first.indexOf('Alpha');
  assert.deepEqual(await page.evaluate(()=>folio.model.selection),{anchor:pos+4,head:pos});
  await drag('table',31,12);
  const second=await source();
  assert.match(second,/\\arraystretch/);
  assert.equal(await page.evaluate(()=>folio.model.undo.length),2);
  await page.keyboard.press('Control+z');
  assert.equal(await source(),first);
  await page.keyboard.press('Control+z');
  assert.equal(await source(),fixture);
  await page.keyboard.press('Control+y');await page.keyboard.press('Control+y');
  await ready();assert.equal(await source(),second);
  await hover();
  console.log('Lua table width and corner resizing, cancellation, reversed selection and history passed');
}finally{await close();}
