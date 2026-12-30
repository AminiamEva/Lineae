// Requires the patched rtex. Hold complete passes at the browser boundary
// so even a fast machine must use the actual shipout coordinates to edit.
import assert from 'node:assert/strict';
import {launchFolio} from '../scripts/folio-native.mjs';
import {source as sample} from '../apps/web/folio/sample.mjs';

const body=Array.from({length:20},(_,n)=>
  'Content on sheet '+(n+1)+'. Another short paragraph.').join('\n\n\\clearpage\n\n');
const source='\\documentclass{article}\n\\begin{document}\n\n'+body+'\n\n\\end{document}';
const at=source.indexOf('Content');
const insert='Initial text.\n\n';
const edited=source.slice(0,at)+insert+source.slice(at);
const pos=edited.indexOf('Content on sheet 2.');
const final=edited.slice(0,pos)+'Q'+edited.slice(pos);
const {page,close}=await launchFolio({headless:true,inspect:true,
  trust:({source:s})=>[sample,source,edited,final].includes(s)});
const errors=[];
page.on('pageerror',error=>errors.push(error.message));
try{
  await page.waitForFunction(()=>window.folio?.model);
  await page.evaluate(source=>folio.open({name:'main.tex',source,assets:new Map()}),source);
  await page.waitForFunction(s=>folio.layout.source===s&&folio.layout.phase==='converged',source,{timeout:90000});
  const start=Date.now();
  await page.evaluate(({at,insert})=>{
    const queue=[],dispatch=window.dispatchEvent;
    window.dispatchEvent=function(e){
      if(e.type==='lineae-native-tex'){
        const event=e.detail.event;
        if(queue.length||event.event==='LayoutUpdate'||event.event==='PagePreview'&&event.pages_changed[0].page>1){
          queue.push(e);
          return true;
        }
      }
      return dispatch.call(window,e);
    };
    window.advancePrefix=()=>{
      if(queue[0]?.detail.event.event!=='PagePreview')return false;
      dispatch.call(window,queue.shift());
      return true;
    };
    window.releasePass=()=>{
      window.dispatchEvent=dispatch;
      for(const event of queue)dispatchEvent(event);
    };
    folio.cm.dispatch({changes:{from:at,insert},selection:{anchor:at+insert.length}});
  },{at,insert});
  await page.waitForFunction(()=>folio.layout.phase==='prefix',null,{timeout:30000});
  console.log('First sheet',Date.now()-start,'ms');
  assert.equal(await page.evaluate(()=>folio.layout.lockedFrom),2);
  assert.ok(await page.evaluate(()=>folio.layout.lines.every(line=>line.page===1)));
  // The inserted paragraph must be printed where its new source maps.
  // Compare the actual backing pixels before and after the sheet-2 edit.
  const firstInk=()=>page.evaluate(at=>{
    const {layout:l}=folio,view=l.views[0];
    const line=l.lines.find(l=>l.from===at);
    const canvas=document.querySelector('#sheets canvas');
    const k=canvas.width/view.width;
    const ctx=canvas.getContext('2d');
    const rgba=ctx.getImageData((line.x-view.left)*k,(line.y-view.top)*k,
      Math.ceil(line.width*k),Math.ceil(line.height*k)).data;
    let dark=0,hash=0;
    for(let i=0;i<rgba.length;i+=4){
      if(rgba[i]<180)dark++;
      hash=(Math.imul(hash,31)+rgba[i])|0;
    }
    return {dark,hash,x:line.x,y:line.y};
  },at);
  const ink=await firstInk();
  assert.ok(ink.dark>10);
  await page.waitForFunction(()=>advancePrefix(),null,{timeout:10000});
  await page.waitForFunction(()=>folio.layout.lockedFrom===3);
  const state=await page.evaluate(pos=>{
    const {layout:l}=folio;
    const c=l.lines.flatMap(line=>line.cells).find(c=>c.from===pos);
    document.querySelector('#paper').scrollTop=c.y*folio.scale-220;
    const rect=document.querySelector('#stack').getBoundingClientRect();
    return {count:l.pages,pending:l.lockedFrom,mapped:[...new Set(l.lines.map(line=>line.page))],
      exportDisabled:document.querySelector('#pdf').disabled,
      point:[rect.x+(c.x+1)*folio.scale,rect.y+(c.y+c.height/2)*folio.scale]};
  },pos);
  assert.equal(state.count,20);
  assert.equal(state.pending,3);
  assert.deepEqual(state.mapped,[1,2]);
  assert.equal(state.exportDisabled,true);
  await page.mouse.click(...state.point);
  assert.equal(await page.evaluate(()=>folio.model.selection.head),pos);
  for(const count of [4,8,16]){
    await page.waitForFunction(()=>advancePrefix(),null,{timeout:10000});
    await page.waitForFunction(n=>folio.layout.lockedFrom===n+1,count,{timeout:10000});
    const mapped=await page.evaluate(()=>[...new Set(folio.layout.lines.map(l=>l.page))]);
    assert.deepEqual(mapped,Array.from({length:count},(_,i)=>i+1));
    assert.equal(await page.evaluate(()=>folio.model.selection.head),pos);
    console.log('Available',count,Date.now()-start,'ms');
  }
  await page.keyboard.insertText('Q');
  assert.equal(await page.evaluate(()=>folio.model.source),final);
  assert.ok(await page.evaluate(()=>!!folio.layout.paragraph&&!document.querySelector('.rendering-sheet')),
    'typing on an early sheet must start a local paragraph on that sheet');
  await page.evaluate(()=>releasePass());
  await page.waitForFunction(s=>folio.layout.source===s&&folio.layout.phase==='converged',final,{timeout:90000});
  assert.equal(await page.evaluate(()=>folio.layout.pages),20);
  await page.evaluate(()=>{document.querySelector('#paper').scrollTop=0;});
  await page.waitForFunction(()=>document.querySelector('#sheets canvas').width>0);
  assert.deepEqual(await firstInk(),ink);
  assert.deepEqual(errors,[]);
  console.log('Edited sheet 2 before full delivery and converged on the new source.');
}finally{await close()}
