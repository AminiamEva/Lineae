// Hold every reply, including warm paragraphs. The original paper must
// remain available while keyboard input is bound to one verified text run.
import assert from 'node:assert/strict';
import {launchFolio} from '../scripts/folio-native.mjs';
import {source as sample} from '../apps/web/folio/sample.mjs';

const long=String.raw`\documentclass{article}
\usepackage{graphicx}
\newcommand{\squareof}[1]{#1^{2}}
\setlength{\textheight}{220pt}
\begin{document}
Start with $\squareof{x}+y$ and ordinary words. ${'Continue reading this line of text. '.repeat(43)} Edit here before $\squareof{z}$ and more text.

\begin{tabular}{cc}
Alpha & Beta \\
Gamma & Delta
\end{tabular}
\end{document}`;
const short=long.replace('Continue reading this line of text. '.repeat(43),'')
  .replace(/\\begin\{tabular\}[\s\S]*?\\end\{tabular\}/,String.raw`\includegraphics[width=35pt]{block.png}`);
const {page,close}=await launchFolio({headless:true,inspect:true,
  trust:({source:s})=>[sample,long,short].includes(s)});
const errors=[];
page.on('pageerror',e=>errors.push(e.message));
async function check(source){
  await page.evaluate(async({source,picture})=>{
    const assets=new Map();
    if(picture){
      const canvas=document.createElement('canvas');
      canvas.width=canvas.height=32;
      canvas.getContext('2d').fillRect(0,0,32,32);
      assets.set('block.png',await new Promise(resolve=>canvas.toBlob(resolve)));
    }
    return folio.open({name:'main.tex',source,assets});
  },{source,picture:source===short});
  await page.waitForFunction(s=>folio.layout.source===s&&folio.layout.phase==='converged',source,{timeout:120000});
  const pos=source.indexOf('here before');
  const where=await page.evaluate(pos=>{
    const l=folio.layout.lines.find(l=>l.cells.some(c=>c.from===pos));
    if(!l)throw Error('Target missing from native rows');
    const c=l.cells.find(c=>c.from===pos);
    document.querySelector('#paper').scrollTop=c.y*folio.scale-200;
    const r=document.querySelector('#stack').getBoundingClientRect();
    const dispatch=window.dispatchEvent,queue=[];
    window.dispatchEvent=e=>e.type==='lineae-native-tex'?!!queue.push(e):dispatch.call(window,e);
    window.release=()=>{
      window.dispatchEvent=dispatch;
      for(const e of queue)dispatchEvent(e);
    };
    return {page:l.page,pages:new Set(folio.layout.lines.filter(t=>t.block===l.block).map(t=>t.page)).size,
      point:[r.x+(c.x+1)*folio.scale,r.y+(c.y+c.height/2)*folio.scale]};
  },pos);
  console.log(where);
  if(source===long)assert.ok(where.pages>1);
  else{
    assert.equal(where.pages,1);
    assert.ok(await page.evaluate(()=>folio.layout.objects.some(c=>c.atom.type==='image')));
  }
  await page.waitForFunction(n=>folio.layout.views[n-1].ready!==false,where.page);
  await page.mouse.click(...where.point);
  assert.equal(await page.evaluate(()=>folio.model.selection.head),pos);
  const text='ordinary inserted words '.repeat(6);
  await page.keyboard.insertText(text);
  const checkLive=async word=>{
    const state=await page.evaluate(()=>({
      draft:!!folio.layout.paragraph,
      text:folio.layout.lines.filter(l=>l.local).flatMap(l=>l.cells.map(c=>c.text)).join(''),
      caret:folio.layout.lines.some(l=>l.local&&l.stops.some(s=>s.pos===folio.model.selection.head)),
      locked:document.querySelector('#input').readOnly,
      covers:document.querySelectorAll('.rendering-sheet:not([hidden])').length
    }));
    assert.ok(state.draft&&state.caret&&!state.locked&&state.covers===0,JSON.stringify(state).slice(0,180));
    assert.ok(state.text.includes(word));
  };
  await checkLive('inserted');
  await page.waitForTimeout(850);
  await checkLive('inserted');
  await page.keyboard.type('AB');
  await page.keyboard.press('Backspace');
  await page.keyboard.type('C');
  const final=source.slice(0,pos)+text+'AC'+source.slice(pos);
  assert.equal(await page.evaluate(()=>folio.model.source),final);
  await checkLive('AChere');
  await page.evaluate(()=>release());
  await page.waitForFunction(s=>folio.layout.phase==='converged'&&folio.layout.source===s,final,{timeout:90000});
  assert.ok(!await page.evaluate(()=>!!folio.layout.paragraph));
  assert.deepEqual(errors,[]);
}
try{
  await page.waitForFunction(()=>window.folio?.model);
  await check(long);
  await check(short);
}finally{await close()}
