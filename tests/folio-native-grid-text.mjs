// Trusted, fixed fixtures only. Isolated browser, no network or user profile.
import assert from 'node:assert/strict';
import {launchFolio} from '../scripts/folio-native.mjs';
import {source} from '../apps/web/folio/sample.mjs';

const grids=String.raw`\documentclass[fontset=fandol]{ctexart}
\usepackage{booktabs}
\begin{document}
\begin{table}[htbp]
\centering
\caption{一组数据}\label{tab:a}
\begin{tabular}{@{}lcc@{}}
\toprule
类型 & 数值 & \verb|Note|\\
\midrule
蓝色 $x^2$ & 3 & 3\\
\bottomrule
\end{tabular}
\end{table}

\begin{table}[htbp]
\centering
\caption{另一组数据}\label{tab:b}
\begin{tabular}{|l|cc|}
\hline
\rule{0pt}{3ex}\textbf{对象} & \multicolumn{2}{c|}{次数 $k$}\\
\cline{2-3}
 & $A^0$ & $A^1$\\
\hline
$x$ & $1$ & $2$\\
\hline
\end{tabular}

\smallskip
{\small 注：$k=1$。}
\end{table}
\end{document}`;
const {page,close}=await launchFolio({inspect:true,headless:true,trust:({source:s})=>[source,grids].includes(s)});
const errors=[];
page.on('pageerror',e=>errors.push(e.message));
const current=()=>page.evaluate(()=>folio.model.source);
const selection=()=>page.evaluate(()=>folio.model.selection);
const press=k=>page.keyboard.press(k);
async function ready(){
  await page.waitForFunction(()=>window.folio?.layout?.phase==='converged'&&folio.layout.revision===folio.model.revision||
    document.querySelector('#typesetter').textContent.includes('error'),null,{timeout:45000});
  assert.equal(await page.locator('#typesetter').textContent(),'LuaLaTeX',await page.locator('#typesetter').getAttribute('title'));
  assert.deepEqual(errors,[]);
}
async function point(pos,t=.2){
  return page.evaluate(({pos,t})=>{
    const {layout,scale}=folio;
    const cell=layout.lines.flatMap(l=>l.cells).find(c=>c.from===pos)??
      layout.lines.find(l=>l.from===pos&&!l.cells.length);
    if(!cell)throw Error('No target for '+pos);
    const paper=document.getElementById('paper');
    paper.scrollTop=cell.y*scale-paper.clientHeight/2;
    const rect=document.getElementById('stack').getBoundingClientRect();
    return [rect.x+(cell.x+t*cell.width)*scale,rect.y+(cell.y+cell.height*.55)*scale];
  },{pos,t});
}
async function hit(text,offset=0){
  const pos=(await current()).indexOf(text)+offset;
  assert.ok(pos>=offset);
  const xy=await point(pos);
  assert.notEqual(await page.evaluate(([x,y])=>document.elementFromPoint(x,y)?.id,xy),'grip');
  await page.mouse.click(...xy);
  assert.equal((await selection()).head,pos);
}
async function history(key,expected){
  await press(key);
  assert.equal(await current(),expected);
  await ready();
}
try{
  await page.waitForFunction(()=>window.folio?.model);
  await page.evaluate(source=>folio.open({name:'grids.tex',source,assets:new Map()}),grids);
  await ready();
  for(const [needle,offset] of [['对象',1],['蓝色',1],['3 & 3',4],['次数',1]]){
    await hit(needle,offset);
    const sheet=()=>page.locator('#sheets canvas').first().evaluate(c=>c.toDataURL());
    const before=await sheet();
    const start=await page.evaluate(()=>performance.now());
    await page.keyboard.insertText('A');
    const at=grids.indexOf(needle)+offset;
    assert.equal(await current(),grids.slice(0,at)+'A'+grids.slice(at));
    assert.ok(await page.evaluate(()=>folio.layout.veil?.kind==='table'&&
      folio.layout.lines.some(l=>l.local)&&!folio.layout.lockedFrom&&document.activeElement.id==='input'));
    if(needle==='蓝色')assert.ok(await page.evaluate(()=>[...folio.layout.veil.boxes.keys()]
      .some(run=>folio.model.source.slice(run.from,run.to)==='\\verb|Note|')));
    assert.equal(await sheet(),before);
    const caret=await selection();
    await ready();
    assert.ok(await page.evaluate(t=>performance.now()-t>=2990,start));
    assert.deepEqual(await selection(),caret);
    assert.equal(await page.evaluate(()=>document.activeElement.id),'input');
    await hit(needle.slice(0,offset)+'A',offset);
    await history('Control+z',grids);
  }
  await hit('一组数据',2);
  await page.keyboard.insertText('新');
  assert.equal(await current(),grids.replace('一组数据','一组新数据'));
  assert.equal(await page.evaluate(()=>folio.layout.veil?.kind),'caption');
  await ready();
  await history('Control+z',grids);
  await hit('蓝色',1);
  await page.keyboard.insertText('甲');
  await press('Control+z');
  assert.equal(await current(),grids);
  assert.ok(await page.evaluate(()=>folio.layout.restored&&!folio.layout.held));
  await press('Control+y');
  assert.equal(await current(),grids.replace('蓝色','蓝甲色'));
  assert.equal(await page.evaluate(()=>folio.layout.veil?.kind),'table');
  await history('Control+z',grids);
  // Force a parse of the full document, then type upstream while the
  // second table is still waiting for the quiet window.
  await hit('对象',1);
  await page.keyboard.insertText('甲');
  assert.equal(await page.evaluate(()=>folio.layout.veil?.kind),'table');
  await hit('蓝色',1);
  await page.keyboard.insertText('乙');
  const both=grids.replace('对象','对甲象').replace('蓝色','蓝乙色');
  assert.equal(await current(),both);
  assert.equal(await page.evaluate(()=>folio.layout.veil?.kind),'table');
  await ready();
  await history('Control+z',grids.replace('对象','对甲象'));
  await history('Control+z',grids);
  console.log('Padded and spanning cells preserve source through reflow, re-entry and undo');
}catch(error){
  console.log(await page.evaluate(()=>[folio.layout.phase,document.querySelector('#typesetter').title,folio.layout.lines.length,document.querySelector('#message').textContent,document.querySelector('#typesetter').textContent]));
  throw error;
}finally{await close();}
