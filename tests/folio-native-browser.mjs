// A real, isolated Chromium plus one real resident rtex process. Only the
// bundled example and the fixed fixture below may enter the synthetic host.
import assert from 'node:assert/strict';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {launchFolio} from '../scripts/folio-native.mjs';
import {source} from '../apps/web/folio/sample.mjs';

const han=String.raw`\documentclass[fontset=fandol]{ctexart}
\usepackage{amsmath}
\begin{document}
第一句话讨论闭链与上同调群。

重复公式 $x+1$ 和 $x+1$。

\newpage

第二页不应闪烁。
\end{document}
`;
await mkdir('test-results',{recursive:true});
const {page,close}=await launchFolio({inspect:true,headless:true,trust:args=>[source,han].includes(args.source)});
const errors=[];
page.on('pageerror',error=>errors.push(error.message));
const current=()=>page.evaluate(()=>folio.model.source);
async function ready(){
  await page.waitForFunction(()=>folio?.layout?.phase==='converged'&&folio.layout.revision===folio.model.revision||
    document.querySelector('#typesetter').textContent.includes('error'),null,{timeout:45000});
  assert.equal(await page.locator('#typesetter').textContent(),'LuaLaTeX',await page.locator('#typesetter').getAttribute('title'));
  assert.deepEqual(errors,[]);
}
async function hit(text,offset=0,last=false){
  const point=await page.evaluate(({text,offset,last})=>{
    const {layout,model,scale}=folio;
    const pos=(last?model.source.lastIndexOf(text):model.source.indexOf(text))+offset;
    const c=layout.lines.flatMap(l=>l.cells).find(c=>c.from===pos);
    if(!c)throw Error('No native cell at '+pos+' in '+text);
    const paper=document.getElementById('paper');
    paper.scrollTop=c.y*scale-paper.clientHeight/2;
    const rect=document.getElementById('stack').getBoundingClientRect();
    return {x:rect.x+(c.x+.23*c.width)*scale,y:rect.y+(c.y+c.height*.55)*scale,pos};
  },{text,offset,last});
  await page.mouse.click(point.x,point.y);
  if(!text.startsWith('$')&&!text.startsWith('\\includegraphics'))
    assert.equal(await page.evaluate(()=>folio.model.selection.head),point.pos);
}
async function undo(before){
  await page.keyboard.press('Control+z');assert.equal(await current(),before);await ready();
}
try{
  await page.waitForFunction(()=>window.folio?.model);
  await ready();
  const blocks=await page.evaluate(()=>({
    mapped:new Set(folio.layout.lines.map(l=>l.block)).size,blocks:folio.model.doc.blocks.length,
    cells:new Set(folio.layout.lines.filter(l=>l.block.type==='table').map(l=>l.part)).size,
    fields:folio.layout.objects.filter(c=>c.atom.type==='math').length}));
  assert.equal(blocks.mapped,blocks.blocks);
  assert.equal(blocks.cells,12);assert.equal(blocks.fields,11);
  assert.equal(await page.locator('math-field[data-native]').count(),0);
  console.log('Native wave',blocks);
  await page.screenshot({path:'test-results/folio-real.png'});
  const raster=await page.locator('#sheets canvas').evaluate(canvas=>canvas.toDataURL().split(',')[1]);
  await writeFile('test-results/folio-native-ink.png',Buffer.from(raster,'base64'));
  await hit('plucked',3);
  await page.evaluate(()=>{
    const sheet=document.querySelector('#sheets canvas');
    const probe=folio.layout.lines.find(l=>l.block.type==='image');
    const ratio=sheet.width/folio.layout.views[0].width;
    const start=performance.now();
    window.sampleInk=()=>{
      const data=sheet.getContext('2d').getImageData((probe.x-folio.layout.views[0].left)*ratio,probe.y*ratio,probe.width*ratio,probe.height*ratio).data;
      let hash=0;
      for(let i=0;i<data.length;i+=16)hash=Math.imul(31,hash)+data[i]|0;
      return hash;
    };
    window.sequence=[];
    const expected=sampleInk();
    window.watch=()=>{
      const {layout,model}=folio;
      const stage=[layout.phase,layout.revision,model.revision,sampleInk()===expected];
      if(stage.join()!==sequence.at(-1)?.slice(0,4).join())sequence.push([...stage,Math.round(performance.now()-start)]);
      window.pending=requestAnimationFrame(watch);
    };
    watch();
  });
  await page.keyboard.type('x');
  await page.waitForFunction(()=>folio.layout.veil?.kind==='paragraph'&&
    folio.layout.revision===folio.model.revision&&folio.model.source.includes('pluxcked'),null,{timeout:5000});
  assert.ok(await page.locator('#pdf').isDisabled());
  await page.keyboard.type('yz');
  await ready();
  assert.equal(await current(),source.replace('plucked','pluxyzcked'));
  const states=await page.evaluate(()=>{cancelAnimationFrame(pending);return sequence;});
  console.log('Frame sequence',states);
  assert.ok(states.every(([phase,ink,revision,stable])=>phase&&ink===revision&&stable));
  await undo(source);
  // Splitting and pasting change the line count. Sample the graphic
  // before and after convergence. Provisional ink must not move it.
  for(const text of ['\n','A longer sentence to force new line breaks without losing the graphic. '.repeat(3)]){
    await hit('moves through');
    await page.evaluate(()=>{
      const before=folio.layout.objects.find(c=>c.atom.type==='image');
      const initial=before.y;
      window.shiftSamples=[];
      function check(){
        const {layout}=folio;
        // Both a Veil and a locked sheet keep downstream pixels in the
        // backing layout while deliberately dropping stale hit targets.
        const backing=layout.veil?.base??(layout.lockedFrom?layout.held:layout);
        const c=backing.objects.find(cell=>cell.atom.type==='image');
        const sheet=document.querySelector('#sheets canvas'),view=layout.views?.[0];
        const r=sheet.width/(view?.width??800);
        let ink=0;
        if(c){
          const data=sheet.getContext('2d').getImageData((c.x-(view?.left??0))*r,c.y*r,c.width*r,c.height*r).data;
          for(let i=1;i<data.length;i+=4)if(data[i]<190)ink++;
        }
        const sample=[layout.phase,Math.round(c?.y-initial),ink];
        if(shiftSamples.at(-1)?.join()!==sample.join())shiftSamples.push(sample);
        window.pending=requestAnimationFrame(check);
      }
      check();
    });
    if(text==='\n')await page.keyboard.press('Enter');
    else await page.keyboard.insertText(text);
    await ready();
    const samples=await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>{
      cancelAnimationFrame(pending);resolve(shiftSamples);
    })));
    console.log('Reflow',samples);
    assert.ok(samples.every(([phase,,ink])=>phase&&ink>0));
    assert.ok(samples.every(([phase,dy])=>phase==='converged'||dy===0));
    assert.ok(samples.at(-1)[1]>0);
    assert.equal(await current(),source.replace('moves through',(text==='\n'?'\n\n':text)+'moves through'));
    await undo(source);
  }
  await hit('first mode',1);
  await page.keyboard.type('T');await ready();
  assert.equal(await current(),source.replace('first mode','fTirst mode'));
  await undo(source);
  await hit('Fundamental',1);
  await page.keyboard.type('V');await ready();
  assert.equal(await current(),source.replace('Fundamental','FVundamental'));
  await undo(source);
  await hit('\\includegraphics');
  const selected=await page.evaluate(()=>{const {source,selection:{anchor,head}}=folio.model;return source.slice(anchor,head);});
  assert.ok(selected.startsWith('\\includegraphics'));
  await hit('$L$');
  await page.locator('math-field[data-lineae-editing]').waitFor();
  await page.keyboard.type('z');await page.keyboard.press('Enter');await ready();
  assert.equal(await current(),source.replace('$L$','$Lz$'));
  const [download]=await Promise.all([page.waitForEvent('download'),page.click('#pdf')]);
  assert.equal((await readFile(await download.path())).subarray(0,5).toString(),'%PDF-');
  console.log('Paper edits, history, image hit, live formula and PDF export');
  await page.evaluate(text=>folio.open({name:'han.tex',source:text,assets:new Map()}),han);
  await ready();
  assert.equal(await page.evaluate(()=>folio.layout.pages),2);
  await hit('第二页',1);
  const ime=await page.context().newCDPSession(page);
  await ime.send('Input.imeSetComposition',{text:'中文',selectionStart:2,selectionEnd:2});
  assert.equal(await current(),han);
  await page.locator('#input.preedit').waitFor();
  assert.ok(await page.locator('#input').evaluate(input=>input.getBoundingClientRect().width>2));
  await ime.send('Input.insertText',{text:'中文'});
  assert.equal(await current(),han.replace('第二页','第中文二页'));
  await ready();
  await undo(han);
  await hit('$x+1$',0,true);
  await page.keyboard.type('z');await page.keyboard.press('Enter');
  await ready();
  assert.equal(await current(),han.replace('和 $x+1$','和 $x+1z$'));
  console.log('Two-page CJK, IME and repeated formula ownership');
}finally{await close();}
