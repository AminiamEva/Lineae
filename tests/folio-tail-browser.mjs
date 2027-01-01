import assert from 'node:assert/strict';
import {paperFixture} from './folio-paper-fixture.mjs';

const source=['\\documentclass{article}','\\begin{document}','First paragraph.','','Last paragraph.','\\end{document}'].join('\r\n');
const {page,close,native,read,ready,errors}=await paperFixture(source);
try{
  const point=await page.evaluate(()=>{
    const {layout,scale}=folio,[a,b]=layout.lines;
    const step=b.base-a.base;
    const rect=document.querySelector('#stack').getBoundingClientRect();
    return {x:rect.x+(b.x+12)*scale,y:rect.y+(b.base+4*step-2)*scale,base:b.base+4*step,step};
  });
  await page.mouse.click(point.x,point.y);
  assert.equal(await read(),source);
  await page.mouse.dblclick(point.x,point.y);
  const expected=source.replace('Last paragraph.','Last paragraph.'+'\r\n\r\n\\strut{}'.repeat(4));
  assert.equal(await read(),expected);
  await ready();
  const base=await page.evaluate(()=>folio.layout.lines.at(-1).base);
  assert.ok(Math.abs(base-point.base)<point.step/2,JSON.stringify({base,point}));
  assert.equal(await page.evaluate(()=>document.activeElement.id),'input');
  await page.keyboard.insertText('New');
  assert.equal(await read(),expected.replace(/\\strut\{\}(?=\r\n\\end)/,'New'));
  await page.keyboard.press('Control+z');assert.equal(await read(),expected);
  await page.keyboard.press('Control+z');assert.equal(await read(),source);
  await page.keyboard.press('Control+y');assert.equal(await read(),expected);
  await ready();
  // Empty paragraphs have a caret stop but no printable glyph boxes.
  const blanks=()=>page.evaluate(()=>{
    const canvas=document.querySelector('#sheets canvas'),view=folio.layout.views?.[0];
    const sx=canvas.width/parseFloat(canvas.style.width),sy=canvas.height/parseFloat(canvas.style.height);
    const ctx=canvas.getContext('2d');
    return folio.layout.lines.slice(-4).map(l=>{
      const x=l.stops[0].x-(view?.left??0),y=l.y+l.height/2-(view?.top??0);
      const [r,g,b]=ctx.getImageData(Math.floor((x+2)*sx),Math.floor(y*sy),1,1).data;
      return g>r+5&&g>b+5;
    });
  });
  for(const marks of [false,true]){
    await page.evaluate(value=>folio.action('marks',value),marks);
    assert.deepEqual(await blanks(),[false,false,false,false]);
    for(let i=0;i<3;i++)await page.keyboard.press('Shift+ArrowUp');
    assert.deepEqual(await blanks(),[true,true,true,false]);
    for(let i=0;i<3;i++)await page.keyboard.press('Shift+ArrowDown');
    assert.deepEqual(await blanks(),[false,false,false,false]);
  }
  assert.equal(await read(),expected);
  assert.deepEqual(errors,[]);
  console.log(native?'LuaLaTeX':'Draft','inserted 4 blank paragraphs as a single edit, baseline delta',base-point.base);
}finally{await close();}
