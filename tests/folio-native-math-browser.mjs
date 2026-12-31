import assert from 'node:assert/strict';
import {launchFolio} from '../scripts/folio-native.mjs';
import {source as sample} from '../apps/web/folio/sample.mjs';

const source=String.raw`\documentclass[11pt]{article}
\usepackage{amsmath,amssymb}
\begin{document}
Type here for a new formula. Omit $\widehat{v_i}$.

Repeated $x+1$ then $x+1$.

Keep $\mathord{x} + y$ and $\frac{}{x}$.
\end{document}
`;
const {page,close}=await launchFolio({inspect:true,headless:true,trust:args=>args.source===sample||args.source===source});
const errors=[];
page.on('pageerror',e=>errors.push(e.message));
const current=()=>page.evaluate(()=>folio.model.source);
const press=k=>page.keyboard.press(k);
const type=s=>page.keyboard.type(s);
const field=page.locator('math-field[data-lineae-editing]');
const value=()=>field.evaluate(f=>f.value);
async function ready(){
  await page.waitForFunction(()=>window.folio?.layout?.phase==='converged'&&folio.layout.revision===folio.model.revision||
    document.querySelector('#typesetter')?.textContent.includes('error'),null,{timeout:45000});
  assert.equal(await page.locator('#typesetter').textContent(),'LuaLaTeX',await page.locator('#typesetter').getAttribute('title'));
  assert.deepEqual(errors,[]);
}
async function hit(text,last=false){
  const {x,y}=await page.evaluate(({text,last})=>{
    const {model,layout,scale}=folio;
    const pos=last?model.source.lastIndexOf(text):model.source.indexOf(text);
    const cell=layout.lines.flatMap(l=>l.cells).find(c=>c.from===pos);
    if(!cell)throw Error('missing native object '+text+' at '+pos);
    const rect=document.getElementById('stack').getBoundingClientRect();
    return {x:rect.x+(cell.x+cell.width*.2)*scale,y:rect.y+(cell.y+cell.height*.5)*scale};
  },{text,last});
  await page.mouse.click(x,y);
}
const cmd=async name=>{await press('\\');await type(name);await press('Enter');};
const frames=()=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
const visibleDraft=async()=>{
  const offenders=await page.locator('math-field:not([data-lineae-editing])').evaluateAll(fields=>fields.filter(f=>{
    const style=getComputedStyle(f);
    if(style.opacity==='0'||style.visibility==='hidden')return false;
    if(f.hasAttribute('data-empty')&&style.outlineStyle!=='none')return true;
    return [...f.shadowRoot.querySelectorAll('.lineae-placeholder,.ML__placeholder')].some(p=>
      getComputedStyle(p).visibility!=='hidden'&&p.getBoundingClientRect().width>0);
  }).map(f=>f.value));
  assert.deepEqual(offenders,[],'Inactive input slots must not paint on the page');
};
async function slots(count){
  await frames();
  const boxes=await field.evaluate(f=>{
    const outer=f.getBoundingClientRect();
    return [...f.shadowRoot.querySelectorAll('.lineae-placeholder')].map(p=>{
      const r=p.getBoundingClientRect();
      return {left:r.left-outer.left,top:r.top-outer.top,right:outer.right-r.right,bottom:outer.bottom-r.bottom};
    });
  });
  assert.equal(boxes.length,count);
  // Host/strut boxes can differ by a fractional CSS pixel at paper zoom.
  for(const b of boxes)assert.ok(Math.min(...Object.values(b))>=-0.5,JSON.stringify(b));
}
async function begin(keys){
  await hit('here');
  await page.evaluate(()=>{window.mathFrames=[];});
  await type(keys);
  assert.equal(await field.count(),1);
  assert.equal(await value(),'');
  assert.equal(await field.evaluate(f=>f.hasAttribute('data-display')),keys==='##');
  await field.evaluate(f=>{
    const observed=[];
    window.monitor={field:f,observed};
    const watch=()=>{
      const r=f.getBoundingClientRect();
      // As in the ribbon editor, the real completion filter temporarily
      // owns focus. No other input or replacement formula may take it.
      const filtering=f.hasAttribute('data-lineae-command-open')&&
        document.activeElement.matches('.folio-math-menu:not([hidden]) > input[role=combobox]');
      const sample=[f.isConnected,f.hasAttribute('data-lineae-editing')&&(f.matches(':focus-within')||filtering),
        r.left,r.top,r.width,r.height];
      if(sample.some((v,i)=>v!==observed.at(-1)?.[i]))observed.push(sample);
      monitor.request=requestAnimationFrame(watch);
    };
    watch();
  });
  await page.waitForFunction(()=>mathFrames.includes('Converged'),null,{timeout:30000});
  await frames();
  const samples=await page.evaluate(()=>monitor.observed);
  assert.ok(samples.every(([mounted,focused,x,y,w,h])=>mounted&&focused&&w>0&&h>0&&
    Math.abs(samples[0][2]-x)<.5&&Math.abs(samples[0][3]-y)<.5),JSON.stringify(samples));
  assert.equal(await value(),'');
  await visibleDraft();
}
async function stable(){
  await frames();
  const snapshot=await page.evaluate(()=>{
    cancelAnimationFrame(monitor.request);
    return {same:monitor.field===document.activeElement&&monitor.field===document.querySelector('math-field[data-lineae-editing]'),
      samples:monitor.observed};
  });
  assert.ok(snapshot.same&&snapshot.samples.every(([present,focus])=>present&&focus),JSON.stringify(snapshot));
}
// Measure the actual editing strut against the printed baseline. The
// native row top is its ink extent, not the top of a MathLive text box.
async function aligned(){
  await frames();
  const box=await field.evaluate(f=>{
    const {layout,scale}=folio;
    const stack=document.getElementById('stack').getBoundingClientRect();
    const row=layout.lines.find(l=>l.cells.some(c=>c.from===Number(f.dataset.from)&&c.atom?.type==='math'));
    const index=row.cells.findIndex(c=>c.from===Number(f.dataset.from));
    const next=row.cells.slice(index+1).find(c=>c.text.trim());
    const actual=f.getBoundingClientRect();
    let ink=true;
    if(next&&layout.views){
      const sheet=document.querySelectorAll('#sheets canvas')[row.page-1];
      const {ratio,view}=sheet.native;
      // Test the composited pixels a reader sees, including any shifted
      // neighbours of the live field. The page itself stays pristine.
      const tile=document.createElement('canvas');
      tile.width=Math.ceil(next.width*ratio);tile.height=Math.ceil(row.height*ratio);
      const ctx=tile.getContext('2d');
      ctx.fillStyle='white';ctx.fillRect(0,0,tile.width,tile.height);
      for(const layer of [sheet,document.querySelectorAll('#interactions canvas')[row.page-1]])
        ctx.drawImage(layer,-Math.ceil((next.x-view.left)*ratio),-Math.floor((row.y-view.top)*ratio));
      const pixels=ctx.getImageData(0,0,tile.width,tile.height).data;
      ink=pixels.some((channel,i)=>i%4===0&&channel<255);
    }
    return {base:stack.top+row.base*scale,ink,
      drawn:f.shadowRoot.querySelector('.ML__strut').getBoundingClientRect().bottom,
      right:actual.right,next:next?stack.left+next.x*scale:null};
  });
  assert.ok(Math.abs(box.base-box.drawn)<.5,'MathLive baseline '+JSON.stringify(box));
  if(box.next!=null)assert.ok(box.right<=box.next+.5,'Formula overlaps the next printed word '+JSON.stringify(box));
  assert.ok(box.ink,'Missing glyph after a live formula '+JSON.stringify(box));
  return box;
}
try{
  await ready();
  await page.evaluate(s=>{
    const invoke=window.__folioInvoke;
    window.__folioInvoke=async(cmd,args)=>{
      if(cmd==='native_tex_open'){
        window.__folioInvoke=invoke;
        await new Promise(resolve=>window.releaseOpen=resolve);
      }
      return invoke(cmd,args);
    };
    folio.open({name:'Math.tex',source:s,assets:new Map()});
  },source);
  await page.locator('.folio-loading').waitFor({timeout:4000});
  assert.match(await page.locator('.folio-loading').innerText(),/Math\.tex/);
  await page.evaluate(()=>{
    const drawing=document.querySelector('.folio-loading li:last-child small');
    const typesetting=document.querySelector('.folio-loading li:nth-child(2) small');
    window.sourceProgress=[];
    new MutationObserver(records=>{
      for(const record of records)for(const node of record.addedNodes)sourceProgress.push(node.textContent);
    }).observe(typesetting,{childList:true});
    window.drawProgress=[];
    new MutationObserver(()=>drawProgress.push(drawing.textContent))
      .observe(drawing,{childList:true});
    releaseOpen();
  });
  await ready();
  assert.equal(await page.locator('.folio-loading').count(),0);
  const lines=await page.evaluate(()=>sourceProgress);
  assert.ok(lines.some(value=>value.includes(' / '+source.split('\n').length)),JSON.stringify(lines));
  const progress=await page.evaluate(()=>drawProgress);
  assert.ok(progress.some(value=>/\d+ \/ [1-9]\d*/.test(value)),JSON.stringify(progress));
  const script=await page.evaluate(()=>{
    const {model,layout,scale}=folio;
    const c=layout.objects.find(c=>c.from===model.source.indexOf('$\\widehat'));
    const rect=document.getElementById('stack').getBoundingClientRect();
    return [rect.left+(c.x+c.width*.8)*scale,rect.top+(c.y+c.height*.82)*scale];
  });
  await page.mouse.click(...script);
  await frames();
  const offset=await field.evaluate(f=>f.position);
  assert.ok([3,4].includes(offset),'expected subscript hit, got '+offset);
  if(offset===3)await press('ArrowRight');
  await press('Backspace');
  await type('j');await press('Control+Shift+j');await ready();
  assert.equal(await current(),source.replace('v_i','v_{j}'));
  await press('Control+z');await ready();
  console.log('First-open progress and direct native accent subscript editing passed');
  await page.evaluate(()=>window.addEventListener('lineae-native-tex',({detail:{event}})=>{
    if(event.event==='LayoutUpdate')window.mathFrames?.push(event.convergence?.state);
  }));

  // Selection must start on the first pointer gesture over the native
  // glyphs. An invisible MathLive shadow child must not intercept that hit.
  const point=await page.evaluate(()=>{
    const {model,layout,scale}=folio;
    const cell=layout.lines.flatMap(l=>l.cells).find(c=>c.from===model.source.indexOf('$x+1$'));
    const rect=document.getElementById('stack').getBoundingClientRect();
    return {x:rect.left+(cell.x+1)*scale,y:rect.top+(cell.y+cell.height/2)*scale,w:cell.width*scale};
  });
  await page.mouse.move(point.x,point.y);await page.mouse.down();await frames();
  await page.mouse.move(point.x+point.w-2,point.y,{steps:8});await page.mouse.up();await frames();
  assert.deepEqual(await field.evaluate(f=>f.selection.ranges),[[0,3]]);
  assert.ok(await field.evaluate(f=>[...f.shadowRoot.querySelectorAll('.ML__selection')].some(el=>el.getBoundingClientRect().width>0)));
  assert.equal(await page.evaluate(()=>folio.model.source.slice(folio.model.selection.anchor,folio.model.selection.head)),'x+1');
  await type('t');await press('Control+Shift+j');await ready();
  assert.equal(await current(),source.replace('$x+1$',()=>'$t$'));
  await press('Control+z');await ready();assert.equal(await current(),source);
  console.log('Drag from native ink, visible selection, replacement, sibling preservation and undo');

  // A native zero-width math list normally has no drawable content. Input
  // must survive its full layout, including a subsequent resize notification.
  await begin('#');
  await press('\\');await type('fr');
  const menu=page.locator('.folio-math-menu');
  assert.equal(await menu.locator('[aria-selected=true]').getAttribute('data-command'),'frac');
  await press('Enter');await slots(2);
  await type('i');await press('Tab');await type('2');await slots(0);
  await stable();
  assert.equal(await value(),'\\frac{i}{2}');
  await press('Enter');await ready();
  const fraction=source.replace('here',()=>'$\\frac{i}{2}$here');
  assert.equal(await current(),fraction);
  console.log('Converged empty inline, fraction completion and source commit');

  await begin('##');
  await press('\\');await type('pmat');
  await menu.locator('[data-command=pmatrix]').click();
  await slots(4);
  await press('Shift+Tab');
  for(const letter of 'abcd'){await press('Tab');await type(letter);}
  await stable();
  await slots(0);
  const matrix='\\begin{pmatrix}a & b\\\\ c & d\\end{pmatrix}';
  assert.equal(await value(),matrix);
  await press('Control+Shift+j');await ready();
  const afterMatrix=await current();
  assert.ok(afterMatrix.includes('\\['+matrix+'\\]'));
  assert.ok(!afterMatrix.includes('\\placeholder'));
  await visibleDraft();
  console.log('Consecutive hashes, display matrix, four aligned slots and navigation');

  await hit('$x+1$');
  const first=await aligned();
  await type('z');await aligned();
  await hit('$x+1$',true);
  const second=await aligned();
  assert.ok(Math.abs(first.base-second.base)<.5,'Switching identical formulas must keep the line on screen');
  assert.equal(await value(),'x+1');
  await type('q');await aligned();
  assert.equal(await value(),'x+1q');
  await press('Escape');await ready();
  const changed=afterMatrix.replace('$x+1$',()=>'$x+1z$');
  assert.equal(await current(),changed);
  await hit('$x+1$',true);await cmd('sum');await type('_i^n');await press('Tab');await type('t');
  await press('Enter');await ready();
  const operator=changed.replace('$x+1$',()=>'$x+1\\sum_{i}^{n}t$');
  assert.equal(await current(),operator);
  await hit('$\\mathord');await type('+z');await press('Enter');await ready();
  const authored=operator.replace('\\mathord{x} + y','\\mathord{x} + y+z');
  assert.equal(await current(),authored);
  await visibleDraft();
  console.log('Duplicate formula ownership, cancel, scripts and authored mathord');

  // Escape cancels the current field draft. The preceding insertion is
  // a document transaction and Ctrl+Z undoes it independently.
  await hit('here');await page.evaluate(()=>{window.mathFrames=[];});
  await press('#');await type('b');await press('Escape');
  await visibleDraft();
  assert.equal(await current(),authored.replace('here',()=>'$ $here'));
  await page.waitForFunction(()=>mathFrames.includes('Converged'),null,{timeout:30000});
  await frames();await visibleDraft();
  await hit('$ $');await frames();
  assert.equal(await field.count(),1,'The empty input must still be editable after TeX emits zero ink');
  assert.equal(await value(),'');
  await press('Escape');await press('Control+z');await ready();
  assert.equal(await current(),authored);
  assert.deepEqual(errors,[]);
  console.log('No inactive boxes, Escape and insertion undo');
}finally{await close();}
