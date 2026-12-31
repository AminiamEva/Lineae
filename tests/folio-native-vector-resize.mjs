import {launchFolio} from '../scripts/folio-native.mjs';
import {source as sample} from '../apps/web/folio/sample.mjs';
import assert from 'node:assert/strict';
const source=String.raw`\documentclass{article}
\usepackage{tikz,graphicx}
\begin{document}
Before.
\begin{figure}[ht]
\centering
\begin{tikzpicture}
\draw[blue] (0,0) rectangle (3,1);
\node at (1,.5) {A};
\end{tikzpicture}
\caption{Diagram}
\end{figure}

\resizebox{.3\textwidth}{!}{\begin{tikzpicture}\draw (0,0) circle (1);\end{tikzpicture}}

After.
\end{document}`;
const {page,close}=await launchFolio({headless:true,inspect:true,trust:({source:s})=>[sample,source].includes(s)});
const errors=[];
page.on('pageerror',e=>errors.push(e.message));
try{
 await page.waitForFunction(()=>window.folio?.model);
 await page.evaluate(source=>folio.open({name:'measure.tex',source,assets:new Map()}),source);
 const wait=()=>page.waitForFunction(()=>folio.layout.phase==='converged'&&folio.layout.revision===folio.model.revision||document.querySelector('#typesetter').textContent.includes('error'),null,{timeout:60000});
 await wait();
 for(let idx=0;idx<2;idx++)for(const dir of ['se','n','w','nw','ne','s','e','sw']){
   const rect=await page.evaluate(i=>{
      const objs=folio.layout.objects.filter(c=>c.atom.tikzSource);
      const c=objs[i];if(!c)return null;
      const paper=document.getElementById('paper');paper.scrollTop=c.y*folio.scale-200;
      const r=document.getElementById('stack').getBoundingClientRect();
      return [r.x+(c.x+c.width/2)*folio.scale,r.y+(c.y+c.height/2)*folio.scale,c.width,c.height];
   },idx);
   assert.ok(rect);
   await page.mouse.click(...rect.slice(0,2));
   const h=page.locator('.resize-handle:visible');
   assert.equal(await h.count(),8);
   const handle=page.locator('.resize-handle[data-direction='+dir+']');
   await handle.hover();
   const b=await handle.boundingBox();
   const dx=dir.includes('w')?-36:dir.includes('e')?36:0;
   const dy=dir.includes('n')?-28:dir.includes('s')?28:0;
   await page.mouse.down();
   await page.mouse.move(b.x+b.width/2+dx,b.y+b.height/2+dy,{steps:4});
   assert.equal(await page.evaluate(()=>folio.model.source),source);
   await page.mouse.up();
   const updated=await page.evaluate(()=>folio.model.source);
   const prefix=/\\resizebox\{0\.\d{3}\\textwidth\}\{!\}\{/;
   assert.match(updated,prefix);
   assert.equal(idx?updated.replace(prefix,'\\resizebox{.3\\textwidth}{!}{'):
     updated.replace(prefix,'').replace('\\end{tikzpicture}}','\\end{tikzpicture}'),source);
   await wait();
   assert.ok(await page.evaluate(i=>folio.layout.objects[i].width,idx)>rect[2]+10);
   await page.keyboard.press('Control+z');await wait();
   assert.equal(await page.evaluate(()=>folio.model.source),source);
   assert.deepEqual(errors,[]);
   console.log('TikZ resize, reconcile and undo passed',idx,dir);
 }
}finally{await close()}
