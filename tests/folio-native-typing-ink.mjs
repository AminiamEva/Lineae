import assert from 'node:assert/strict';
import {launchFolio} from '../scripts/folio-native.mjs';
import {source} from '../apps/web/folio/sample.mjs';

const paragraphs=Array.from({length:40},(_,i)=>'Row'+i+' Alpha 中文文字 and symbols $x+2$ end.');
const tex=rows=>'\\documentclass{article}\n\\usepackage[fontset=fandol]{ctex}\n\\begin{document}\n'+
  rows.join('\n\n')+'\n\\end{document}\n';
const fixture=tex(paragraphs);
const {page,close}=await launchFolio({inspect:true,headless:true,trust:a=>[source,fixture].includes(a.source)});
try{
  await page.waitForFunction(()=>window.folio?.layout?.phase==='converged');
  await page.evaluate(source=>{
    folio.open({source,name:'paper.tex',assets:new Map()});
    folio.action('linked');
    folio.action('mode','paper');
  },fixture);
  const settled=()=>page.waitForFunction(()=>folio.layout?.phase==='converged'&&
    folio.model.revision===folio.layout.revision,null,{timeout:45000});
  await settled();
  await page.evaluate(()=>{
    const sheets=document.querySelector('#sheets'),c=sheets.firstElementChild;
    const orig=folio.layout.lines[0],v=folio.layout.views[0],ratio=c.height/v.height;
    const x=Math.ceil((orig.x-v.left)*c.width/v.width)-2,y=Math.floor((orig.y-v.top)*ratio)-1;
    const pixels=()=>sheets.firstElementChild.getContext('2d').getImageData(x,y,90,Math.ceil(orig.height*ratio)+3).data;
    const first=pixels();
    if(!first.some((v,i)=>i%4===0&&v<128))throw Error('Prefix does not contain ink');
    const trace=window.trace={frames:0,changed:0,disabled:0};
    function sample(){
      const data=pixels();
      if(data.some((v,i)=>first[i]!==v))trace.changed++;
      if(document.getElementById('input').disabled)trace.disabled++;
      trace.frames++;
      trace.id=requestAnimationFrame(sample);
    }
    sample();
  });
  for(const [i,suffix] of ['abcdefghijklmnop','abcdefghijklmnop','0123456789'.repeat(10)].entries()){
    const point=await page.evaluate(n=>{
      const {x,y}=document.querySelector('#stack').getBoundingClientRect(),line=folio.layout.lines[n];
      return [x+(line.x+line.width-1)*folio.scale,y+line.base*folio.scale];
    },i);
    await page.mouse.click(...point);
    await page.keyboard.type(suffix);
    paragraphs[i]+=suffix;
  }
  await settled();
  const trace=await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>{
    cancelAnimationFrame(window.trace.id);
    resolve(window.trace);
  })));
  assert.equal(await page.evaluate(()=>folio.model.source),tex(paragraphs));
  assert.ok(trace.frames>1);
  assert.equal(trace.disabled,0);
  assert.equal(trace.changed,0);
  console.log('Unedited prefix preserved on every frame',trace);
}finally{await close()}
