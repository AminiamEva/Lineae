import assert from 'node:assert/strict';
import {paperFixture} from './folio-paper-fixture.mjs';
const source=['\\documentclass{article}','\\begin{document}',
 'First paragraph.','','Second paragraph.','','\\begin{enumerate}','\\item Alpha row',
 '\\item Bravo row','\\begin{itemize}','\\item Child with $x^2$.','\\end{itemize}',
 '\\end{enumerate}','','End.','\\end{document}'].join('\r\n');
const {page,close,read,ready,native,errors}=await paperFixture(source);
const pos=text=>source.indexOf(text);
const range=(a,b=a)=>({anchor:pos(a),head:pos(b)+b.length});
const selection=()=>page.evaluate(()=>folio.model.selection);
const coord=text=>page.evaluate(text=>{
  const {layout,model,scale}=folio;
  const p=model.source.indexOf(text);
  const row=layout.lines.find(l=>l.from<=p&&p<l.to);
  const r=document.getElementById('stack').getBoundingClientRect();
  const left=(layout.views?.[0].left??0)+24;
  return [r.left+left*scale,r.top+(row.y+row.height/2)*scale];
},text);
const drag=async(a,b)=>{
  await page.mouse.move(...await coord(a));
  await page.mouse.down();
  await page.mouse.move(...await coord(b),{steps:8});
  await page.mouse.up();
};
try{
  const first='First paragraph.',second='Second paragraph.';
  await page.mouse.click(...await coord(first));
  assert.deepEqual(await selection(),range(first));
  await page.keyboard.press('Enter');
  assert.equal(await read(),source.replace(first,'\\strut{}'));
  await page.keyboard.press('Control+z');
  assert.equal(await read(),source);
  await ready();
  await drag(first,second);
  assert.deepEqual(await selection(),range(first,second));
  await drag(second,first);
  assert.deepEqual(await selection(),{anchor:pos(second)+second.length,head:pos(first)});
  await page.mouse.click(...await coord('Alpha'));
  assert.deepEqual(await selection(),range('Alpha row'));
  await drag('Alpha','Bravo');
  assert.deepEqual(await selection(),range('Alpha row','Bravo row'));
  await page.mouse.click(...await coord('Child'));
  assert.deepEqual(await selection(),range('Child with $x^2$.'));
  assert.equal(await read(),source);
  assert.deepEqual(errors,[]);
  console.log(native?'LuaLaTeX':'Draft','paragraph and nested list margin selection passed');
}finally{await close();}
