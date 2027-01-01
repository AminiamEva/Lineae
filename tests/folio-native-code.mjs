import assert from 'node:assert/strict';
import {launchFolio} from '../scripts/folio-native.mjs';
import {source as sample} from '../apps/web/folio/sample.mjs';

const source=[
  '\\documentclass{article}','\\usepackage{listings,fancyvrb}',
  '\\DefineVerbatimEnvironment{Demo}{Verbatim}{numbers=left}',
  '\\begin{document}', 'Left \\verb|ABC| then \\lstinline!ABC! right.',
  '', '\\begin{Demo}','print(1)','\\end{Demo}', '',
  '\\begin{lstlisting}[language=Python,caption={First},label={lst:a}]',
  'x = 1','\\end{lstlisting}', '', 'Tail.', '\\end{document}',
].join('\r\n');
const {page,close}=await launchFolio({inspect:true,headless:true,trust:({source:s})=>[sample,source].includes(s)});
const errors=[];
page.on('pageerror',e=>errors.push(e.stack));
const dialog=page.locator('dialog[data-kind=codeBlock]');
async function verify(expected){
  await page.waitForFunction(()=>folio.layout?.phase==='converged'&&folio.layout.revision===folio.model.revision,
    null,{timeout:45000});
  assert.equal(await page.locator('#typesetter').textContent(),'LuaLaTeX');
  assert.equal(await page.evaluate(()=>folio.model.source),expected);
  assert.deepEqual(errors,[]);
}
async function edit(prefix,values){
  const point=await page.evaluate(prefix=>{
    const {layout,model,scale}=folio,pos=model.source.indexOf(prefix);
    const cell=layout.objects.find(c=>c.from===pos)??layout.targets?.find(c=>c.from===pos);
    if(!cell)throw Error('No target for '+prefix);
    const paper=document.getElementById('paper');
    paper.scrollTop=cell.y*scale-paper.clientHeight/2;
    const r=document.getElementById('stack').getBoundingClientRect();
    return [r.x+(cell.x+cell.width*.4)*scale,r.y+(cell.y+cell.height*.5)*scale];
  },prefix);
  await page.mouse.dblclick(...point);
  await dialog.waitFor({timeout:4000});
  for(const [name,value] of Object.entries(values))await dialog.locator('[name="'+name+'"]').fill(value);
  await dialog.locator('button[type=submit]').click();
}
try{
  await page.waitForFunction(()=>window.folio?.layout);
  await page.evaluate(source=>folio.open({name:'code.tex',source,assets:new Map()}),source);
  await verify(source);
  let next=source;
  for(const [prefix,values,before,after] of [
    ['\\lstinline!',{code:'XYZ'},'!ABC!','!XYZ!'],
    ['\\begin{Demo}',{code:'print(2)'},'print(1)','print(2)'],
    ['\\begin{lstlisting}',{caption:'Second',label:'lst:b'},'{First},label={lst:a}','{Second},label={lst:b}'],
  ]){
    await edit(prefix,values);
    next=next.replace(before,after);
    await verify(next);
  }
  for(let i=0;i<3;i++)await page.keyboard.press('Control+z');
  await verify(source);
  for(let i=0;i<3;i++)await page.keyboard.press('Control+y');
  await verify(next);
  console.log('LuaLaTeX inline literals, local Verbatim and listing metadata edited in place with exact CRLF history');
}finally{await close();}
