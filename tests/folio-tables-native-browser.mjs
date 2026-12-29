// Run with LINEAE_RTEX_PATH set as for tests/folio-native-browser.mjs.
import assert from 'node:assert/strict';
import {launchFolio} from '../scripts/folio-native.mjs';
import {source as sample} from '../apps/web/folio/sample.mjs';

const source=String.raw`\documentclass{article}
\usepackage{booktabs,tabularx}
\begin{document}
Before.

\begin{table}[ht]
\centering
\begin{tabular}{@{}lr@{}}
\toprule
Repeated & First \\
\midrule
Repeated & Second \\
\bottomrule
\end{tabular}
\caption{Repeated}\label{tab:a}
\end{table}

\begin{table}[ht]
\caption{Above}
\centering
\begin{tabularx}{.8\linewidth}{>{\raggedright\arraybackslash}Xr}
\toprule
Repeated & Third \\
\midrule
Repeated &  \\
\bottomrule
\end{tabularx}
\end{table}

\begin{tabular}{|l|r|}
\hline
Left & Right \\
\hline
 & \\
\hline
\end{tabular}

After.
\end{document}
`;
const {page,close}=await launchFolio({inspect:true,headless:true,trust:args=>[sample,source].includes(args.source)});
const errors=[];
page.on('pageerror',e=>errors.push(e.message));
const ready=async()=>{
  await page.waitForFunction(()=>folio.layout?.phase==='converged'&&folio.layout.revision===folio.model.revision,null,{timeout:45000});
  assert.equal(await page.locator('#typesetter').textContent(),'LuaLaTeX');
};
const key=k=>page.keyboard.press(k);
const verify=async expected=>{
  await ready();
  assert.equal(await page.evaluate(expected=>folio.model.source===expected,expected),true);
  assert.deepEqual(await page.evaluate(()=>folio.model.doc.blocks.filter(b=>b.type==='table')
    .map(b=>b.rows.flat().filter(part=>folio.layout.lines.some(l=>l.part===part)).length)),[4,4,4]);
};
try{
  await page.waitForFunction(()=>window.folio?.model);
  await ready();
  await page.evaluate(source=>folio.open({name:'tables.tex',source,assets:new Map()}),source);
  await verify(source);
  for(const index of [0,1,2]){
    const {x,y,pos}=await page.evaluate(index=>{
      const {model,layout,scale}=folio;
      const part=model.doc.blocks.filter(b=>b.type==='table')[index].rows[1][index===1?1:0];
      const line=layout.lines.find(l=>l.part===part);
      const stop=line.stops[0];
      const paper=document.getElementById('paper');
      paper.scrollTop=line.y*scale-paper.clientHeight/2;
      const r=document.getElementById('stack').getBoundingClientRect();
      return {x:r.x+(stop.x+(line.cells.length?1:index===1?-1:1))*scale,y:r.y+(line.y+line.height*.5)*scale,pos:part.bodyFrom};
    },index);
    await page.mouse.click(x,y);
    assert.equal(await page.evaluate(()=>folio.model.selection.head),pos);
    await key('X');
    const changed=source.slice(0,pos)+'X'+source.slice(pos);
    await verify(changed);
    await key('Control+z');await verify(source);
    await key('Control+Shift+z');await verify(changed);
    await key('Control+z');await verify(source);
    console.log('Verified native table',index+1);
  }
  assert.deepEqual(errors,[]);
}finally{await close();}
