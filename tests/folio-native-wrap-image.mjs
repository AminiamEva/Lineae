// Trusted, fixed fixtures only. Isolated browser, no network or user profile.
import assert from 'node:assert/strict';
import {launchFolio} from '../scripts/folio-native.mjs';
import {source} from '../apps/web/folio/sample.mjs';

const right=String.raw`\documentclass{article}
\usepackage{graphicx,wrapfig}
\begin{document}
Opening words.

\begin{wrapfigure}{r}{0.4\textwidth}
\centering
\includegraphics[width=0.4\textwidth]{box.png}
\caption{Example}
\end{wrapfigure}
Surrounding text continues beside this picture. More words with a short formula $x^2$ before the next sentence.
${'Another sentence for line breaking. '.repeat(24)}

Closing words.
\end{document}
`;
const samples=[right,right.replace('{r}', '{l}'),right.replace('}\nSurrounding','}\n\nSurrounding')];
const {page,close}=await launchFolio({inspect:true,headless:true,trust:({source:s})=>[source,...samples].includes(s)});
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
  await page.mouse.click(...await point(pos));
  assert.equal((await selection()).head,pos);
}
async function imageColor(path){
  return page.evaluate(path=>{
    const image=folio.layout.objects.find(c=>c.atom.path===path);
    if(!image)throw Error('Image without native position: '+path);
    const [sheet]=document.querySelectorAll('#sheets canvas');
    const view=folio.layout.views[0],k=sheet.width/view.width;
    return Array.from(sheet.native.bitmap.getContext('2d').getImageData((image.x+image.width*.5-view.left)*k,
      (image.y+image.height*.5)*k,1,1).data);
  },path);
}
try{
  await ready();
  for(const wrapped of samples){
    await page.evaluate(async source=>{
      const canvas=document.createElement('canvas');
      canvas.width=180;canvas.height=60;
      const ctx=canvas.getContext('2d');
      ctx.fillStyle='#ef1234';ctx.fillRect(0,0,180,60);
      const file=new File([await new Promise(r=>canvas.toBlob(r))],'box.png',{type:'image/png'});
      folio.open({name:'wrap.tex',source,assets:new Map([['box.png',file]])});
    },wrapped);
    await ready();
    assert.deepEqual(await imageColor('box.png'),[239,18,52,255]);
    await page.mouse.click(...await point(wrapped.indexOf('\\begin{wrapfigure}')));
    const from=wrapped.indexOf('\\begin{wrapfigure}'),to=wrapped.indexOf('\\end{wrapfigure}')+'\\end{wrapfigure}'.length;
    assert.deepEqual(await selection(),{anchor:from,head:to});
    if(wrapped===samples.at(-1)){
      const handle=page.locator('#handle');
      assert.equal(await page.locator('.resize-handle:visible').count(),8);
      await page.evaluate(()=>window.addEventListener('lineae-image-resize',e=>window.lastSize=e.detail));
      for(const dir of ['w','nw','n','ne','e','sw','s']){
        const h=page.locator('.resize-handle[data-direction='+dir+']');
        await h.hover();
        const pos=await h.boundingBox();
        await page.mouse.down();
        const dx=dir.includes('w')?-20:dir.includes('e')?20:0;
        await page.mouse.move(pos.x+pos.width/2+dx,pos.y+pos.height/2+(dir.includes('n')?-15:15));
        const size=await page.evaluate(()=>window.lastSize);
        assert.equal(size.width,size.wrapWidth);
        assert.ok(parseFloat(size.width)>.4,dir);
        await page.keyboard.press('Escape');await page.mouse.up();
        assert.equal(await current(),wrapped);
      }
      await handle.hover();
      const box=await handle.boundingBox();
      const frame=()=>page.locator('#sheets canvas').first().evaluate(el=>el.toDataURL());
      const before=await frame();
      await page.mouse.down();
      await page.mouse.move(box.x-22,box.y,{steps:5});
      assert.equal(await current(),wrapped);
      assert.ok(await page.locator('.resize-shade').count()>0);
      assert.ok(await frame()===before,'drag changed native pixels');
      await page.mouse.up();
      assert.equal(await page.locator('.resize-shade').count(),0);
      assert.equal(await page.evaluate(()=>folio.layout.veil?.kind),'image');
      assert.equal(await page.locator('.resize-handle:visible').count(),8);
      assert.ok(await frame()===before,'resize release replaced native pixels too early');
      await ready();
      const resized=await current();
      assert.notEqual(resized,wrapped);
      const width=/width=(0\.\d+)/.exec(resized)[1];
      assert.equal(resized,wrapped.replace('{0.4','{'+width).replace('width=0.4','width='+width));
      assert.deepEqual(await imageColor('box.png'),[239,18,52,255]);
      await press('Control+z');await ready();
      assert.equal(await current(),wrapped);
    }
    await hit('Surrounding');
    await page.keyboard.type('New ');
    await ready();
    assert.equal(await current(),wrapped.replace('Surrounding','New Surrounding'));
    await press('Control+z');await ready();
    assert.equal(await current(),wrapped);
    console.log('Raster, text hit, edit and undo passed',samples.indexOf(wrapped));
  }
}finally{await close();}
