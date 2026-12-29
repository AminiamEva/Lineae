// Hold shipout events so a wrapped paragraph has to stand on its own.
import assert from 'node:assert/strict';
import {launchFolio} from '../scripts/folio-native.mjs';
import {source as sample} from '../apps/web/folio/sample.mjs';

const source=String.raw`\documentclass{article}
\begin{document}
First page.

\clearpage
Second page.

\clearpage
Start with some text then finish with $x+y$ here.

Below the changing paragraph.

\clearpage
Last page.
\end{document}`;
const {page,close}=await launchFolio({headless:true,inspect:true,
  trust:({source:s})=>[sample,source].includes(s)});
const errors=[];
page.on('pageerror',e=>errors.push(e.message));
try{
  await page.waitForFunction(()=>window.folio?.model);
  await page.evaluate(source=>folio.open({name:'main.tex',source,assets:new Map()}),source);
  await page.waitForFunction(s=>folio.layout.source===s&&folio.layout.phase==='converged',source,{timeout:90000});
  const pos=source.indexOf('with $x+y$');
  const point=await page.evaluate(pos=>{
    const {layout:l}=folio;
    const c=l.lines.flatMap(l=>l.cells).find(c=>c.from===pos);
    document.querySelector('#paper').scrollTop=c.y*folio.scale-200;
    const rect=document.querySelector('#stack').getBoundingClientRect();
    const canvas=document.querySelectorAll('#sheets canvas')[2];
    window.footer=()=>{
      const height=Math.floor(canvas.height/3);
      const data=canvas.getContext('2d').getImageData(0,canvas.height-height,canvas.width,height).data;
      let dark=0,hash=0;
      for(let i=0;i<data.length;i+=4){
        if(data[i]<150)dark++;
        hash=(Math.imul(hash,31)+data[i])|0;
      }
      return [dark,hash];
    };
    const dispatch=window.dispatchEvent,queue=[];
    window.events=[];
    window.dispatchEvent=function(e){
      if(e.type==='lineae-native-tex'){
        const event=e.detail.event;
        events.push([event.event,event.pages_changed?.at(-1)?.page,event.pagination_stale]);
        if(queue.length||['LayoutUpdate','PagePreview'].includes(event.event)){
          queue.push(e);
          return true;
        }
      }
      return dispatch.call(window,e);
    };
    window.release=()=>{
      window.dispatchEvent=dispatch;
      for(const event of queue)dispatchEvent(event);
    };
    return [rect.x+(c.x+1)*folio.scale,rect.y+(c.y+c.height/2)*folio.scale];
  },pos);
  await page.mouse.click(...point);
  assert.equal(await page.evaluate(()=>folio.model.selection.head),pos);
  const footer=await page.evaluate(()=>footer());
  assert.ok(footer[0]>0);
  const text='more ordinary text '.repeat(7);
  await page.keyboard.insertText(text);
  await page.waitForFunction(()=>folio.layout.lockedFrom);
  await page.waitForFunction(()=>events.some(([name])=>name==='LayoutUpdate'),null,{timeout:30000});
  const state=await page.evaluate(()=>({
    events,preview:folio.layout.preview?.lines.length,live:folio.layout.liveLines?.length,
    readOnly:document.querySelector('#input').readOnly
  }));
  console.log(state);
  assert.equal(state.readOnly,false);
  assert.ok(state.preview>1);
  assert.ok(state.events.some(([name,n])=>name==='PagePreview'&&n===3),'edited sheet 3 did not arrive separately');
  assert.deepEqual(await page.evaluate(()=>footer()),footer);
  const shade=await page.evaluate(()=>{
    const cover=document.querySelector('.rendering-sheet.has-preview');
    const end=folio.layout.preview.lines.at(-1);
    return {top:parseFloat(cover.style.top),bottom:end.y+end.height,
      color:getComputedStyle(cover).backgroundColor};
  });
  assert.ok(shade.top>=shade.bottom-.1);
  assert.match(shade.color,/0\.55/);
  await page.keyboard.type('A');
  await page.waitForFunction(()=>folio.layout.lockedFrom);
  assert.equal(await page.locator('#input').evaluate(e=>e.readOnly),false);
  await page.keyboard.type('BD');
  await page.keyboard.press('Backspace');
  await page.keyboard.type('C');
  const expected=source.slice(0,pos)+text+'ABC'+source.slice(pos);
  assert.equal(await page.evaluate(()=>folio.model.source),expected);
  await page.evaluate(()=>release());
  await page.waitForFunction(s=>folio.layout.phase==='converged'&&folio.layout.source===s,expected,{timeout:60000});
  // Withhold even the paragraph event. Only the plain first paragraph
  // may use temporary ink, with no new clickable geometry.
  const first=expected.indexOf('page.');
  const start=await page.evaluate(pos=>{
    document.querySelector('#paper').scrollTop=0;
    const c=folio.layout.lines.flatMap(l=>l.cells).find(c=>c.from===pos);
    const r=document.querySelector('#stack').getBoundingClientRect();
    const dispatch=window.dispatchEvent,queue=[];
    window.dispatchEvent=e=>e.type==='lineae-native-tex'
      ?!!queue.push(e):dispatch.call(window,e);
    window.release=()=>{
      window.dispatchEvent=dispatch;
      for(const event of queue)dispatchEvent(event);
    };
    return [r.x+(c.x+1)*folio.scale,r.y+(c.y+c.height/2)*folio.scale];
  },first);
  await page.mouse.click(...start);
  assert.equal(await page.evaluate(()=>folio.model.selection.head),first);
  await page.keyboard.insertText(text);
  await page.waitForFunction(()=>folio.layout.lockedFrom);
  const local=await page.evaluate(()=>({
    temporary:folio.layout.preview?.keyboardOnly,lines:folio.layout.preview?.lines.length,
    readOnly:document.querySelector('#input').readOnly,live:!!folio.layout.liveLines
  }));
  console.log(local,errors);
  assert.equal(local.temporary,true);
  assert.ok(local.lines>1);
  assert.equal(local.readOnly,false);
  assert.equal(local.live,false);
  const dark=await page.evaluate(()=>{
    const canvas=document.querySelector('#sheets canvas');
    const {preview,views}=folio.layout;
    const line=preview.lines[1],ratio=canvas.native.ratio;
    const data=canvas.getContext('2d').getImageData((line.x-views[0].left)*ratio,
      (line.y-views[0].top)*ratio,line.width*ratio,line.height*ratio).data;
    let count=0;
    for(let i=0;i<data.length;i+=4)if(data[i]<150)count++;
    return count;
  });
  assert.ok(dark>20,'wrapped text missing from the paper canvas');
  await page.keyboard.type('Z');
  await page.waitForFunction(()=>folio.layout.preview?.revision===folio.model.revision);
  const final=expected.slice(0,first)+text+'Z'+expected.slice(first);
  assert.equal(await page.evaluate(()=>folio.model.source),final);
  await page.evaluate(()=>release());
  await page.waitForFunction(s=>folio.layout.phase==='converged'&&folio.layout.source===s,final,{timeout:60000});
  assert.deepEqual(errors,[]);
}finally{await close()}
