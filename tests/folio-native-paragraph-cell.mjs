import {launchFolio} from '../scripts/folio-native.mjs';
import {source as sample} from '../apps/web/folio/sample.mjs';
import assert from 'node:assert/strict';
const source=String.raw`\documentclass[11pt]{article}
\usepackage[UTF8,fontset=fandol]{ctex}
\usepackage{booktabs,amsmath,amssymb}
\begin{document}
设 $R$ 是含单位元的交换环。我们通常取 $R=\mathbb Z$ 或 $R=\mathbb R$。先暂时忘记拓扑空间，研究一列模及其间的同态。这里需要考虑标点、文字间距和连续编辑时的断行。为了验证这些结果，我们将这个例子延长到多行，并继续讨论不同映射的性质以及它们的核与像。

The first question is whether the orange and purple lines remain in the same place when we type near the beginning of a longer sentence. We are testing a document with several different words and some short words to make sure that the paragraph can grow without moving the next paragraph while the user is still typing.

\begin{table}[ht]
\centering
\renewcommand{\arraystretch}{1.35}
\setlength{\tabcolsep}{9pt}
\begin{tabular}{@{}p{100pt}cc@{}}
\toprule
对象名称 & 维数 & 系数 \\
\midrule
圆盘 $D$ 这里需要更长的文字来测试多行表格。 & 3 & 3 \\
球面 $S$ & 2 & 4 \\
\bottomrule
\end{tabular}
\end{table}
\end{document}`;
const {page,close}=await launchFolio({headless:true,inspect:true,trust:({source:s})=>[sample,source].includes(s)});
const errors=[];
page.on('pageerror',e=>errors.push(e.message));
try{
  await page.waitForFunction(()=>window.folio?.model);
  await page.evaluate(source=>folio.open({name:'wrapped-cell.tex',source,assets:new Map()}),source);
  const wait=()=>page.waitForFunction(()=>folio.layout.phase==='converged'&&folio.layout.revision===folio.model.revision,null,{timeout:60000});
  await wait();
  for(const index of [1,2]){
    const [x,y,at]=await page.evaluate(index=>{
      const b=folio.model.doc.blocks.find(b=>b.type==='table');
      const lines=folio.layout.lines.filter(r=>r.part===b.rows[1][0]);
      if(lines.length<3)throw Error('Multiline grid lost its native mapping');
      const c=lines[index].cells[0],scale=folio.scale;
      document.querySelector('#paper').scrollTop=c.y*scale-200;
      const rect=document.querySelector('#stack').getBoundingClientRect();
      return [rect.x+(c.x+2)*scale,rect.y+lines[index].base*scale,c.from];
    },index);
    await page.mouse.click(x,y);
    assert.equal(await page.evaluate(()=>folio.model.selection.head),at);
    await page.keyboard.insertText('改');
    assert.equal(await page.evaluate(()=>folio.layout.veil?.kind),'table');
    const expected=source.slice(0,at)+'改'+source.slice(at);
    assert.equal(await page.evaluate(()=>folio.model.source),expected);
    await wait();
    assert.ok(await page.evaluate(()=>folio.layout.lines.some(l=>l.stops.some(s=>s.pos===folio.model.selection.head))));
    await page.keyboard.press('Control+z');await wait();
    assert.equal(await page.evaluate(()=>folio.model.source),source);
    console.log('Wrapped cell line',index+1,'click, edit, reconcile, undo passed');
  }
  assert.deepEqual(errors,[]);
}finally{await close()}
