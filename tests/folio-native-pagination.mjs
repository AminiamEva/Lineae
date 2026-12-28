// Real offline launcher, trusted repository fixtures only. Run after
// npm run build and npm run build:folio with LINEAE_RTEX_PATH configured.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {launchFolio} from '../scripts/folio-native.mjs';
import {source as sample} from '../apps/web/folio/sample.mjs';

const fixture=await readFile('tests/native-math/fixtures/degraded-page.tex','utf8');
const image=await readFile('tests/dual-engine/plot.png');
const sheets=Array.from({length:29},(_,i)=>'Content on sheet '+(i+2)+'.').join('\n\n\\clearpage\n\n');
const source=fixture.slice(0,fixture.indexOf('\\[')).replaceAll('\r\n','\n')+
  '\\clearpage\n\n'+sheets+'\n\n\\end{document}';
const insert=String.raw`

\begin{figure}[p]
\centering
\includegraphics[width=.45\linewidth]{plot.png}
\end{figure}
`;
const at=source.indexOf('\n',source.indexOf('Content on sheet 10.'));
const edited=source.slice(0,at)+insert+source.slice(at);
const {page,close}=await launchFolio({headless:true,inspect:true,
  trust:args=>[source,sample,edited].includes(args.source)});
const errors=[];
page.on('pageerror',err=>errors.push(err.message));
async function settled(text){
  await page.waitForFunction(text=>folio.layout.source===text&&folio.layout.phase==='converged',
    text,{timeout:90000});
}
async function state(){
  return page.evaluate(()=>{
    const {views,pages,lines,registered}=folio.layout;
    const tail=folio.model.source.indexOf('Content on sheet 30.');
    return {registered,pages,last:lines.find(l=>l.from===tail)?.page,
      ready:views.flatMap((v,i)=>v.ready?[i+1]:[])};
  });
}
try{
  await page.waitForFunction(()=>window.folio?.model);
  await page.evaluate(({source,image})=>folio.open({name:'main.tex',source,
    assets:new Map([['plot.png',new Blob([image],{type:'image/png'})]])}),
    {source,image:new Uint8Array(image)});
  await settled(source);
  const initial=await state();
  console.log('Initial',initial);
  assert.ok(initial.registered);
  assert.equal(initial.pages,30);
  assert.equal(initial.last,30);
  await page.evaluate(()=>{
    document.querySelector('#paper').scrollTop=folio.layout.views[9].top*folio.scale+24;
  });
  await page.waitForFunction(()=>folio.layout.views[9].ready);
  await page.evaluate(({at,insert})=>folio.cm.dispatch({
    changes:{from:at,insert},selection:{anchor:at+insert.length}}),{at,insert});
  await settled(edited);
  const result=await state();
  console.log('After float',result);
  assert.equal(result.pages,31);
  assert.equal(result.last,31);
  assert.ok(result.ready.includes(10)&&!result.ready.includes(31));
  assert.ok(result.ready.length<=4);
  await page.evaluate(()=>{document.querySelector('#paper').scrollTop=1e9;});
  await page.waitForFunction(()=>folio.layout.views.at(-1).ready);
  const end=await state();
  console.log('After scroll',end);
  assert.ok(end.ready.includes(31)&&!end.ready.includes(10));
  assert.deepEqual(errors,[]);
}finally{await close();}
