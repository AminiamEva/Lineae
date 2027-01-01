import assert from 'node:assert/strict';
import {PITCH} from '../apps/web/folio/layout.mjs';
import {paperFixture} from './folio-paper-fixture.mjs';

const source=['\\documentclass{article}','\\begin{document}','Alpha first.','','\\newpage',
  'Beta second.','','More text.','\\end{document}'].join('\r\n');
const {page,close,native,read,ready,errors}=await paperFixture(source);
const seam=page.locator('.paper-page-gap').first();
const frame=()=>page.evaluate(pitch=>{
  const {model,layout,scale}=folio;
  const canvases=[...document.querySelectorAll('#sheets canvas')];
  const line=layout.lines.find(l=>l.cells.some(c=>c.from===model.source.indexOf('Beta')));
  const cell=line.cells.find(c=>c.from===model.source.indexOf('Beta'));
  const paper=document.querySelector('#paper'),box=canvases[1].getBoundingClientRect();
  const gap=document.querySelector('.paper-page-gap')?.getBoundingClientRect();
  const caret=document.querySelector('#cursor').getBoundingClientRect();
  return {top:gap&&gap.top+gap.height/2,height:document.querySelector('#space').offsetHeight,
    pos:model.selection.head,rev:model.revision,history:model.undo.length,base:line.base,
    caretX:caret.x,caretY:caret.y+caret.height/2,
    x:box.x+(cell.x-(layout.views?.[1].left??0)+cell.width*.1)*scale,
    y:box.y+(line.y+line.height/2-pitch)*scale,
    scroll:paper.scrollTop,pages:layout.pages};
},PITCH);
try{
  assert.equal(await page.evaluate(()=>folio.layout.pages),2);
  assert.equal(await seam.count(),1);
  await seam.evaluate(el=>el.scrollIntoView({block:'center'}));
  const before=await frame();
  await seam.dblclick();
  const hidden=await frame();
  assert.ok(hidden.height<before.height-120,JSON.stringify({before,hidden}));
  assert.ok(Math.abs(hidden.top-before.top)<2);
  assert.equal(hidden.base,before.base);
  assert.equal(hidden.rev,before.rev);assert.equal(hidden.history,before.history);
  assert.equal(await read(),source);
  await page.mouse.click(hidden.x,hidden.y);
  const after=await frame();
  assert.equal(after.pos,source.indexOf('Beta'));
  assert.ok(Math.abs(after.caretY-after.y)<8);
  await page.keyboard.insertText('X');
  assert.equal(await read(),source.replace('Beta','XBeta'));
  await ready();
  await page.keyboard.press('Control+z');
  assert.equal(await read(),source);
  await ready();
  const prior=await frame();
  await seam.dblclick();
  const expanded=await frame();
  assert.equal(expanded.height,before.height);
  assert.ok(Math.abs(expanded.top-prior.top)<2);
  assert.equal(expanded.pos,prior.pos);
  await page.mouse.click(expanded.x,expanded.y);
  assert.equal((await frame()).pos,source.indexOf('Beta'));
  await page.setViewportSize({width:1230,height:550});
  await page.keyboard.press('ControlOrMeta+Home');
  const first=source.indexOf('Alpha'),second=source.indexOf('Beta');
  await page.keyboard.press('Shift+PageDown');
  assert.deepEqual(await page.evaluate(()=>folio.model.selection),{anchor:first,head:second});
  await page.keyboard.press('Shift+PageUp');
  assert.deepEqual(await page.evaluate(()=>folio.model.selection),{anchor:first,head:first});
  assert.deepEqual(errors,[]);
  console.log(native?'LuaLaTeX':'Draft','page gap, second-sheet click, typing, undo, anchor passed',before.height,hidden.height);
}finally{await close();}
