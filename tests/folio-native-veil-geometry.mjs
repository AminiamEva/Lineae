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
\begin{tabular}{@{}lcc@{}}
\toprule
对象名称 & 维数 & 系数 \\
\midrule
圆盘 $D$ & 3 & 3 \\
球面 $S$ & 2 & 4 \\
\bottomrule
\end{tabular}
\end{table}

\begin{tabular}{|l|*{2}{c|}}
\hline
Alpha & 1 & 2 \\
Beta & 3 & 4 \\
\hline
\end{tabular}
\end{document}`;
const {page,close}=await launchFolio({headless:true,inspect:true,trust:({source:s})=>[sample,source].includes(s)});
const errors=[];
page.on('pageerror',e=>errors.push(e.message));
try{
  await page.waitForFunction(()=>window.folio?.model);
  await page.evaluate(source=>folio.open({name:'measure.tex',source,assets:new Map()}),source);
  async function ready(){
    await page.waitForFunction(()=>folio.layout.phase==='converged'&&folio.layout.revision===folio.model.revision||
      document.querySelector('#typesetter').textContent.includes('error'),null,{timeout:60000});
    assert.equal(await page.locator('#typesetter').textContent(),'LuaLaTeX',await page.locator('#typesetter').getAttribute('title'));
    assert.deepEqual(errors,[]);
  }
  await ready();
  for(const [word,added,count] of [['暂时','连续的中文',4],['question','second ',5],['圆盘','半',9],['Beta','X',6]]){
    const at=source.indexOf(word);
    const measure=()=>page.evaluate(at=>{
      const l=folio.layout,b=folio.model.doc.blocks.find(b=>b.from<=at&&b.to>=at);
      const rows=l.lines.filter(r=>r.block===b);
      return {phase:l.phase,kind:l.veil?.kind,rows:rows.map(r=>({to:r.to,x:r.x,y:r.base,width:r.width})),
        copied:[...l.veil?.boxes.keys()??[]].filter(n=>n.type==='math').length,
        hit:rows.some(r=>r.stops.some(s=>s.pos===folio.model.selection.head))};
    },at);
    await page.evaluate(at=>folio.select({anchor:at,head:at}),at);
    await page.keyboard.insertText(added);
    const draft=await measure();
    assert.equal(draft.phase,'draft');
    assert.equal(draft.kind,count>5?'table':'paragraph');
    assert.ok(draft.hit);
    if(word==='暂时'||word==='圆盘')assert.ok(draft.copied>=2);
    await ready();
    const actual=await measure();
    assert.equal(actual.rows.length,count,word);
    assert.deepEqual(draft.rows.map(r=>r.to),actual.rows.map(r=>r.to),word);
    for(const [i,r] of draft.rows.entries()){
      const final=actual.rows[i];
      assert.ok(Math.abs(r.x-final.x)<3&&Math.abs(r.y-final.y)<1,JSON.stringify({word,i,r,final}));
      assert.ok(Math.abs(r.width-final.width)<8,JSON.stringify({word,i,r,final}));
    }
    assert.equal(await page.evaluate(()=>folio.model.source),source.slice(0,at)+added+source.slice(at));
    await page.keyboard.press('Control+z');
    await ready();
    assert.equal(await page.evaluate(()=>folio.model.source),source);
    console.log(word,count,'rows matched');
  }
}finally{await close()}
