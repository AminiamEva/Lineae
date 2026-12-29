// Run with LINEAE_RTEX_PATH set as for tests/folio-native-browser.mjs.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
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
const trusted=new Set([sample,source]);
const {page,close}=await launchFolio({inspect:true,headless:true,trust:args=>trusted.has(args.source)});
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

  const read=()=>page.evaluate(()=>folio.model.source);
  const action=name=>page.evaluate(name=>folio.action(name),name);
  const check=async(index,count,at)=>{
    await ready();
    const state=await page.evaluate(index=>{
      const {model,layout}=folio;
      const cells=model.doc.blocks.filter(b=>b.type==='table')[index].rows.flat();
      return {mapped:cells.filter(c=>layout.lines.some(l=>l.part===c)).length,
        selected:cells.findIndex(c=>c.bodyFrom<=model.selection.head&&model.selection.head<=c.bodyTo)};
    },index);
    assert.equal(state.mapped,count);
    if(at!=null)assert.equal(state.selected,at);
  };
  for(const index of [0,1]){
    await page.evaluate(index=>{
      const pos=folio.model.doc.blocks.filter(b=>b.type==='table')[index].rows[1][1].bodyFrom;
      folio.select({anchor:pos,head:pos});
    },index);
    // One printed body row cannot establish the stride of a blank row.
    // Typing in the new row must still bring the native grid back.
    await action('row');await key('S');await check(index,6,4);
    await action('removeRow');await check(index,4,2);
    await key('Tab');await check(index,4,3);
    await action('column');await check(index,6,5);
    await action('removeColumn');await check(index,4,3);
    const before=await read();
    await page.evaluate(()=>{
      const data=new DataTransfer();
      data.setData('text/plain','AA\tBB\nCC\tDD');
      document.querySelector('#input').dispatchEvent(new ClipboardEvent('paste',
        {bubbles:true,cancelable:true,clipboardData:data}));
    });
    await key('Tab');await check(index,12,9);
    const grown=await read();
    const position=()=>page.evaluate(index=>{
      const part=folio.model.doc.blocks.filter(b=>b.type==='table')[index].rows[3][0];
      const line=folio.layout.lines.find(l=>l.part===part);
      return [line.stops[0].x,line.base];
    },index);
    const blank=await position();
    await key('R');await check(index,12,9);
    const printed=await position();
    assert.ok(printed.every((v,i)=>Math.abs(v-blank[i])<.001));
    await action('row');await check(index,15,12);
    await action('removeRow');await check(index,12,9);
    await action('column');await check(index,16,13);
    await action('removeColumn');await check(index,12,9);
    const edited=await read();
    const start=source.indexOf(index?'\\begin{tabularx}':'\\begin{tabular}');
    const end=source.indexOf('\\end{tabular',start);
    assert.ok(edited.startsWith(source.slice(0,start))&&edited.endsWith(source.slice(end)));
    const rules=text=>text.match(/\\(?:toprule|midrule|bottomrule)\b/g);
    assert.deepEqual(rules(edited),rules(source));
    const content=await page.evaluate(index=>{
      const {doc,source}=folio.model;
      const table=doc.blocks.filter(b=>b.type==='table')[index];
      return {spec:table.columns,values:table.rows.map(row=>row.map(c=>source.slice(c.bodyFrom,c.bodyTo)))};
    },index);
    assert.equal(content.spec,index?'>{\\raggedright\\arraybackslash}Xrc':'@{}lrc@{}');
    assert.deepEqual(content.values,[['Repeated',index?'Third':'First',''],['Repeated','AA','BB'],
      ['','CC','DD'],['R','','']]);
    for(let i=0;i<5;i++)await key('Control+z');
    await check(index,12,9);
    assert.ok(await read()===grown);
    await key('Control+z');await check(index,9,8);
    await key('Control+z');await check(index,4,3);
    assert.ok(await read()===before);
    for(let i=0;i<7;i++)await key('Control+Shift+z');
    await check(index,12,9);
    assert.ok(await read()===edited);
    const [download]=await Promise.all([page.waitForEvent('download'),action('save')]);
    const saved=await readFile(await download.path(),'utf8');
    assert.ok(saved===edited);
    trusted.add(saved);
    await page.evaluate(source=>folio.open({name:'tables.tex',source,assets:new Map()}),saved);
    await check(index,12);
    assert.ok(await read()===edited);
    await page.evaluate(source=>folio.open({name:'tables.tex',source,assets:new Map()}),source);
    await verify(source);
    console.log('Verified native structural edits, paste, Tab, history and reopen',index+1);
  }
  assert.deepEqual(errors,[]);
}finally{await close();}
