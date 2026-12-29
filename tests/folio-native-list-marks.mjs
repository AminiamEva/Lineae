import assert from 'node:assert/strict';
import {launchFolio} from '../scripts/folio-native.mjs';
import {source} from '../apps/web/folio/sample.mjs';

const fixture=String.raw`\documentclass[a4paper]{article}
\usepackage[margin=2.2cm]{geometry}
\usepackage{amsmath}
\ifdefined\directlua\PassOptionsToPackage{fontset=fandol}{ctex}\fi
\usepackage[UTF8]{ctex}
\usepackage{indentfirst}
\begin{document}

\begin{enumerate}
\renewcommand{\labelenumi}{(\arabic{enumi})}
\item 研究目的
\item 研究结果

\end{enumerate}
\end{document}
`;
const {page,close}=await launchFolio({inspect:true,headless:true,trust:args=>[source,fixture].includes(args.source)});
const settled=()=>page.waitForFunction(()=>window.folio?.layout?.phase==='converged'&&
  folio.layout.revision===folio.model.revision,null,{timeout:45000});
const state=()=>page.evaluate(()=>{
  const {model,layout}=folio;
  return [model.source,model.selection,model.undo.length,model.redo.length,layout.lines.map(l=>l.stops)];
});
try{
  await settled();
  await page.evaluate(source=>folio.open({name:'marks.tex',source,assets:new Map()}),fixture);
  await settled();
  await page.locator("#input").focus();
  const before=await state();
  assert.equal(before[0],fixture);
  const sample=()=>page.evaluate(()=>{
    const {layout,scale}=folio;
    const canvas=document.querySelector('#sheets canvas');
    const {bitmap,ratio,view}=canvas.native;
    // Only the native number and the E1 mark can occupy this blank margin.
    return layout.lines.filter(l=>l.block.type==='list').map(line=>{
      const right=Math.floor((line.stops[0].x-view.left-2)*ratio);
      const top=Math.floor((line.base-16)*ratio);
      const width=Math.floor(74*ratio),height=Math.floor(22*ratio);
      const read=c=>c.getContext('2d').getImageData(right-width,top,width,height).data;
      const ink=read(bitmap),paper=read(canvas);
      let left=width,last=-1,overlap=0,changed=0;
      for(let i=0;i<ink.length;i+=4){
        const x=(i/4)%width;
        if(ink[i]<180)left=Math.min(left,x);
        if(Math.abs(ink[i]-paper[i])<12)continue;
        changed++;
        last=Math.max(last,x);
        if(ink[i]<180)overlap++;
      }
      return {changed,overlap,number:left<width,gap:(left-last-1)*scale/ratio};
    });
  });
  assert.deepEqual((await sample()).map(r=>r.changed),[0,0]);
  await page.keyboard.press('Control+8');
  const rows=await sample();
  console.log(rows);
  assert.deepEqual(await state(),before);
  await page.keyboard.press('Control+8');
  assert.deepEqual((await sample()).map(r=>r.changed),[0,0]);
  assert.deepEqual(await state(),before);
  for(const row of rows){
    assert.ok(row.changed>0&&row.number);
    assert.equal(row.overlap,0);
    assert.ok(row.gap>=2);
  }
}finally{await close()}
