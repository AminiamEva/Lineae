import assert from 'node:assert/strict';
import {paperFixture} from './folio-paper-fixture.mjs';

// Draft and native sheets share the same physical canvas window.
const body=Array.from({length:180},(_,i)=>'Page '+(i+1)+'.').join('\n\n\\newpage\n\n');
const source='\\documentclass{article}\n\\begin{document}\n'+body+'\n\\end{document}';
const {page,read,close,errors}=await paperFixture(source);
try{
  const metrics=await page.evaluate(async()=>{
    const paper=document.querySelector('#paper'),sheets=[...document.querySelectorAll('#sheets canvas')];
    const frame=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    paper.scrollTop=0;
    await frame();
    const active=()=>sheets.filter(s=>s.width>0).map(s=>Number(s.dataset.page));
    let writes=0;
    for(const sheet of sheets.slice(4)){
      let value=sheet.state;
      Object.defineProperty(sheet,'state',{configurable:true,get:()=>value,set:s=>{writes++;value=s;}});
    }
    const start=performance.now();
    for(let i=0;i<200;i++)paper.dispatchEvent(new Event('scroll'));
    const elapsed=performance.now()-start;
    const redundant=writes;
    const positions=[active()];
    for(const fraction of [1,.5,0]){
      paper.scrollTop=fraction*paper.scrollHeight;
      await frame();
      positions.push(active());
    }
    return {pages:sheets.length,redundant,elapsed,positions};
  });
  console.log(metrics);
  assert.equal(metrics.pages,180);
  assert.ok(metrics.positions[0].includes(0)&&metrics.positions[1].includes(179));
  assert.ok(metrics.positions[2].includes(90));
  assert.deepEqual(metrics.positions[3],metrics.positions[0]);
  assert.ok(metrics.positions.every(list=>list.length<=4));
  assert.equal(metrics.redundant,0);
  assert.equal(await read(),source);
  assert.deepEqual(errors,[]);
}finally{await close();}
