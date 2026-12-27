import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import path from 'node:path';

const base=new URL(process.argv[2]||pathToFileURL(path.resolve('apps/web/folio/index.html')));
base.searchParams.set('inspect','');
const browser=await chromium.launch();
const page=await browser.newPage({viewport:{width:1440,height:960}});
const errors=[];
page.on('pageerror',error=>errors.push(error.message));
page.setDefaultTimeout(6000);
const source=[
  '\\begin{document}','alpha start here','',
  'al\\textbf{ph\\textit{a}} 中文。 $x+y$ next','',
  '\\begin{tabular}{ll}','one word & $x$ \\\\',' & two \\\\','\\end{tabular}','',
  '\\includegraphics[width=104px]{photo.png}','\\end{document}'
].join('\r\n');
const frame=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
const boxes=()=>page.evaluate(()=>['#stack','#source'].map(id=>
  [...document.querySelectorAll(id+' .folio-focus i')].map(el=>{
    const {left,top,right,bottom}=el.getBoundingClientRect();
    return {left,top,right,bottom};
  })));
const snapshot=()=>page.evaluate(()=>{
  const m=folio.model;
  return [m.source,m.selection,folio.cm.state.selection.toJSON(),m.undo.length,m.redo.length,document.activeElement.id];
});
const paper=pos=>page.evaluate(pos=>{
  const line=folio.layout.lines.find(l=>l.cells.some(c=>c.from===pos));
  const c=line.cells.find(c=>c.from===pos);
  const r=document.getElementById('stack').getBoundingClientRect(),k=folio.scale;
  return {left:r.left+c.x*k,right:r.left+(c.x+c.width)*k,top:r.top+c.y*k,bottom:r.top+(c.y+c.height)*k};
},pos);
const visual=(pos,tex=source)=>tex.slice(0,pos).replaceAll('\r\n','\n').length;
const code=(pos,tex)=>page.evaluate(pos=>{
  const {left,right,top,bottom}=folio.cm.coordsForChar(pos);
  return {left,right,top,bottom};
},visual(pos,tex));
async function hover(rect){
  await page.mouse.move(rect.left+(rect.right-rect.left)*.75,(rect.top+rect.bottom)/2);
  await frame();
  return boxes();
}
function near(actual,expected){
  for(const [edge,value] of Object.entries(expected))
    assert.ok(Math.abs(actual[edge]-value)<1,edge+' '+actual[edge]+' expected '+value);
}

try{
  await page.goto(base.href);
  await page.waitForFunction(()=>window.folio?.layout);
  await page.evaluate(async source=>{
    const canvas=document.createElement('canvas');
    const png=await new Promise(resolve=>canvas.toBlob(resolve));
    folio.open({source,name:'focus.tex',assets:new Map([['photo.png',png]])});
    folio.action('zoom',87);
    await document.fonts.ready;
  },source);
  await frame();
  const toggle=page.locator('[data-action=linked]');
  assert.equal(await toggle.getAttribute('aria-pressed'),'true');
  const initial=await boxes();
  assert.deepEqual(initial.map(v=>v.length),[1,1]);
  const before=await snapshot(),start=source.indexOf('al\\'),last=source.indexOf('{a}')+1;
  const nested=await hover(await paper(start));
  assert.deepEqual(nested.map(v=>v.length),[1,3]);
  near(nested[0][0],{left:(await paper(start)).left,right:(await paper(last)).right});
  near(nested[1][2],await code(last));
  assert.deepEqual(await hover(await code(source.indexOf('ph\\')+1)),nested);
  const chinese=await hover(await code(source.indexOf('文')));
  near(chinese[0][0],{left:(await paper(source.indexOf('中'))).left,right:(await paper(source.indexOf('文'))).right});
  for(const [label,token] of [['x+y','$x+y$'],['photo.png','\\includegraphics']]){
    const match=await hover(await code(source.indexOf(label)));
    near(match[0][0],await paper(source.indexOf(token)));
    assert.deepEqual(await hover(await paper(source.indexOf(token))),match);
  }
  const cell=await hover(await paper(source.indexOf('one word')));
  near(cell[1][0],{left:(await code(source.indexOf('one word'))).left,right:(await code(source.indexOf('word')+3)).right});
  await page.mouse.move(4,3);await frame();
  assert.deepEqual(await boxes(),initial);
  assert.deepEqual(await snapshot(),before);

  await page.evaluate(at=>{
    folio.cm.focus();
    folio.cm.dispatch({selection:{anchor:at,head:at+1}});
  },visual(source.indexOf('two')));
  await frame();
  const selected=await snapshot(),atCaret=await boxes();
  assert.deepEqual(atCaret,await hover(await paper(source.indexOf('two'))));
  await hover(await paper(start));
  await page.mouse.move(4,3);await frame();
  assert.deepEqual(await snapshot(),selected);
  assert.deepEqual(await boxes(),atCaret);

  await toggle.click();
  assert.deepEqual(await hover(await paper(start)),[[],[]]);
  await toggle.click();
  await page.locator('#range').click();
  assert.deepEqual(await hover(await paper(start)),nested);
  assert.equal(await page.locator('#details').isVisible(),true);
  await page.locator('#range').click();

  // Record every frame, including the first one after each input. A final
  // screenshot alone misses a brief return to the original insertion point.
  const prose='initial second third fourth\r\n\r\n'+
    '在中文正文中选择一个单词时，编辑器应当准确识别当前光标所在的位置。'.repeat(12);
  await page.evaluate(source=>{
    folio.open({name:'words.tex',source,assets:new Map()});
    folio.select({anchor:2,head:2});
  },prose);
  await frame();
  const startTrace=()=>page.evaluate(()=>{
    const points=[0,8,15,21].map(pos=>{
      const c=folio.layout.lines[0].cells.find(cell=>cell.from===pos);
      return [pos,c.x,folio.cm.coordsForChar(pos).left];
    });
    window.trace=[];
    const read=()=>{
      const paper=document.querySelector('#stack .folio-focus i');
      const code=document.querySelector('#source .folio-focus i');
      const p=points.find(([,x])=>Math.abs(parseFloat(paper?.style.left)-x)<1);
      const c=points.find(([,,x])=>Math.abs(code?.getBoundingClientRect().left-x)<1);
      const state=[folio.model.selection.head,p?.[0],c?.[0]];
      if(String(state)!==String(trace.at(-1)))trace.push(state);
      window.recording=requestAnimationFrame(read);
    };
    read();
  });
  const finishTrace=()=>page.evaluate(()=>{cancelAnimationFrame(recording);return trace;});
  for(const locate of [paper,pos=>code(pos,prose)]){
    await hover(await locate(10));
    await startTrace();
    for(const pos of [14,17,20,23])await hover(await locate(pos));
    assert.deepEqual(await finishTrace(),[[2,8,8],[2,15,15],[2,21,21]]);
  }
  await page.mouse.move(4,3);await frame();
  await startTrace();
  for(const key of ['End','Home',...Array(8).fill('ArrowRight')]){
    await page.keyboard.press(key);
    await frame();
  }
  const path=await finishTrace();
  assert.equal(path.at(-1)[0],8);
  for(const [head,p,c] of path){
    const expected=head===27?21:head===8?8:0;
    assert.deepEqual([p,c],[expected,expected],JSON.stringify(path));
  }

  // Browser ICU data can differ from Node's. Check the actual paper glyphs
  // and the synchronized CodeMirror range inside a long Chinese paragraph.
  for(const token of ['中文','单词','编辑器','识别','光标']){
    const i=prose.indexOf(token),j=i+token.length-1;
    const hit=await hover(await paper(i+1));
    near(hit[0][0],{left:(await paper(i)).left,right:(await paper(j)).right});
    near(hit[1][0],{left:(await code(i,prose)).left,right:(await code(j,prose)).right});
  }
  assert.deepEqual(errors,[]);
  console.log('Folio linked focus passed');
}finally{await browser.close();}
