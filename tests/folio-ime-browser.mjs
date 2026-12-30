import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {chromium} from 'playwright';
import {source,empty} from '../apps/web/folio/sample.mjs';
import {launchFolio} from '../scripts/folio-native.mjs';

// Only these fixed fixtures can enter the optional native test.
const native=process.argv.includes('--native');
const article='\\documentclass{article}\r\n% keep\r\n\\begin{document}\r\nText here.\r\n\\end{document}\r\n';
const cjk=empty.replace('\\strut{}','段落中的甲乙，最后两个字。\n\n后续内容。');
const runtime=native?await launchFolio({inspect:true,headless:true,
  trust:args=>[source,article,cjk,empty].includes(args.source)}):await chromium.launch();
const page=native?runtime.page:await runtime.newPage({viewport:{width:1420,height:940}});
const errors=[];
page.on('pageerror',e=>errors.push(e.message));
const cdp=await page.context().newCDPSession(page);
const compose=(text,pos=text.length)=>cdp.send('Input.imeSetComposition',{text,selectionStart:pos,selectionEnd:pos});
const commit=text=>cdp.send('Input.insertText',{text});
const key=k=>page.keyboard.press(k);
const read=()=>page.evaluate(()=>folio.model.source);
const history=()=>page.evaluate(()=>folio.model.undo.length);
const cmText=()=>page.evaluate(()=>folio.cm.state.doc.toString());
const select=(anchor,head=anchor)=>page.evaluate(selection=>folio.select(selection),{anchor,head});
const open=source=>page.evaluate(source=>folio.open({name:'test.tex',source,assets:new Map()}),source);
async function ready(){
  if(native)await page.waitForFunction(()=>window.folio?.layout.phase==='converged'&&
    folio.model.revision===folio.layout.revision&&!document.querySelector('#pdf').disabled,null,{timeout:60000});
  assert.deepEqual(errors,[]);
}
async function marks(needle,indent=false){
  const sample=()=>page.evaluate(needle=>{
    const {layout,model}=folio,at=model.source.indexOf(needle);
    const paragraph=layout.lines.filter(l=>l.part.from<=at&&l.part.to>at);
    const first=paragraph[0],last=paragraph.at(-1),view=layout.views?.[0];
    const paper=document.querySelector('#sheets canvas');
    const canvas=view?document.querySelector('#interactions canvas'):paper,ctx=canvas.getContext('2d');
    const ratio=canvas.width/(view?.width??800);
    function pixels(x,y,w,h){
      const p=ctx.getImageData(Math.floor((x-(view?.left??0))*ratio),Math.floor(y*ratio),
        Math.ceil(w*ratio),Math.ceil(h*ratio)).data;
      let hash=0;
      for(const value of p)hash=(hash*31+value)|0;
      return hash;
    }
    const space=first.cells.find(c=>c.text===' ');
    return {backing:view&&paper.getContext('2d').getImageData(0,0,paper.width,paper.height)
        .data.reduce((hash,value)=>(hash*31+value)|0,0),
      tail:pixels(last.stops.at(-1).x+1,last.base-14,20,19),
      indent:pixels(first.stops[0].x-15,first.base-12,13,15),
      space:space&&pixels(space.x,first.base-10,space.width,12)};
  },needle);
  const plain=await sample(),text=await read(),n=await history();
  await key('Control+8');
  const shown=await sample();
  if(native)assert.equal(shown.backing,plain.backing);
  assert.notEqual(shown.tail,plain.tail);
  if(indent)assert.notEqual(shown.indent,plain.indent);
  if(plain.space!=null)assert.notEqual(shown.space,plain.space);
  await key('Control+8');
  assert.deepEqual(await sample(),plain);
  assert.equal(await read(),text);assert.equal(await history(),n);
}
const caret=()=>page.evaluate(()=>{
  const el=document.getElementById('input'),cursor=document.getElementById('cursor');
  const a=el.getBoundingClientRect(),b=cursor.getBoundingClientRect();
  return {offset:el.selectionEnd,preedit:el.classList.contains('preedit')&&
    getComputedStyle(el).opacity==='1'&&getComputedStyle(cursor).visibility==='hidden',
    x:a.x,y:a.y,align:a.x===b.x&&a.y===b.y,scroll:el.scrollTop,focused:document.activeElement===el&&!cursor.hidden};
});
try{
  if(!native)await page.goto(pathToFileURL('apps/web/folio/index.html').href+'?inspect');
  await page.waitForFunction(()=>window.folio?.layout);
  await ready();
  const at=source.indexOf('string')+6;
  await select(at);
  await marks('A plucked');
  await marks('Doubling the frequency',true);
  const original=await caret();
  await compose('zhongwen');
  const before=await caret();
  await compose('zhongwen',3);
  const after=await caret();
  if(native){
    // The browser owns the candidate cursor within a fixed textarea.
    assert.ok(before.preedit&&after.preedit);
    assert.equal(before.offset,8);assert.equal(after.offset,3);
    assert.equal(before.x,original.x);assert.equal(after.x,original.x);
  }else assert.ok(after.x<before.x&&after.x>original.x);
  assert.equal(before.y,original.y);assert.equal(after.y,original.y);
  assert.ok(before.align&&after.align&&after.focused);
  assert.equal(await read(),source);assert.equal(await history(),0);
  await commit('中文');await ready();
  const typed=await read();
  assert.ok(typed.includes('string中文 moves')&&typed.includes('fontset=fandol'));
  assert.equal(await history(),1);
  assert.equal((await caret()).y,original.y);
  await key('Control+z');assert.equal(await read(),source);
  console.log('Wave example, candidate cursor, CJK output and one-step undo');
  await ready();
  const first=source.indexOf('Fundamental')+'Fundamental'.length;
  await select(first);
  await key('Enter');
  const cell=source.replace('Fundamental','\\shortstack{\\strut{}Fundamental\\\\\\strut{}}');
  assert.equal(await read(),cell);
  assert.equal(await page.evaluate(()=>folio.layout.lines.filter(l=>l.part.stacked).length),2);
  await compose('se');await commit('second');
  const two=cell.replace('strut{}} &','strut{}second} &');
  assert.equal(await read(),two);
  await ready();
  assert.equal(await page.evaluate(()=>folio.layout.lines.filter(l=>l.part.stacked).length),2);
  await key('Tab');
  assert.equal(await page.evaluate(()=>{
    const {source,selection:{anchor,head}}=folio.model;return source.slice(anchor,head);
  }),'$2L$');
  await key('Shift+Tab');
  await key('Control+z');assert.equal(await read(),cell);
  await key('Control+z');assert.equal(await read(),source);
  console.log('Table cell Enter, trailing empty line, IME commit, Tab and undo');

  await open(cjk);await ready();
  const start=cjk.indexOf('甲乙');
  await select(start,start+2);
  await compose('z');await compose('zhong');await compose('');
  assert.equal(await read(),cjk);assert.equal(await history(),0);
  assert.deepEqual(await page.evaluate(()=>folio.model.selection),{anchor:start,head:start+2});
  await compose('wen');await commit('文');
  await compose('zi');await commit('字');
  assert.equal(await read(),cjk.replace('甲乙','文字'));
  await key('Control+z');assert.equal(await read(),cjk.replace('甲乙','文'));
  await key('Control+y');assert.equal(await read(),cjk.replace('甲乙','文字'));
  await key('Backspace');assert.equal(await read(),cjk.replace('甲乙','文'));
  await ready();
  const lineEnd=(await read()).indexOf('字。')+2;
  await select(lineEnd);await page.evaluate(()=>folio.action('zoom',150));
  const saved=await read(),depth=await history();
  for(const value of ['z','zhongwen'.repeat(14),'中文排版输入'.repeat(9),'#','$','\\']){
    await compose(value);
    const pos=await caret();
    assert.ok(pos.align&&pos.focused);assert.equal(pos.scroll,0);
    assert.equal(await read(),saved);assert.equal(await history(),depth);
  }
  await compose('');
  await marks('段落中的',true);
  console.log('Paper replacement, cancellation, consecutive commits, zoom and wrapping');

  await open(cjk);await ready();
  await select(start,start+2);
  await page.evaluate(()=>folio.cm.focus());
  for(const value of ['d','diyici','第一ci']){
    await compose(value);
    assert.equal(await read(),cjk);assert.equal(await history(),0);
    assert.equal(await cmText(),cjk.replace('甲乙',value));
  }
  await compose('');
  assert.equal(await read(),cjk);assert.equal(await cmText(),cjk);
  assert.equal(await history(),0);
  await compose('hou');await commit('后');
  assert.equal(await read(),cjk.replace('甲乙','后'));
  await key('Control+z');assert.equal(await read(),cjk);
  await key('Control+y');assert.equal(await read(),cjk.replace('甲乙','后'));
  console.log('Source replacement, cancellation, one-step undo/redo');

  await open(article);await ready();
  const end=article.indexOf('here');
  await select(end);
  await compose('zhongwen');await commit('中文');
  const unchanged=article.replace('here','中文here');
  assert.equal(await read(),unchanged);
  await page.locator('#enable-ctex').click();
  await ready();
  assert.ok((await read()).includes('fontset=fandol'));
  assert.ok((await read()).includes('% keep\r\n'));
  assert.equal(await page.locator('#enable-ctex').isVisible(),false);
  await key('Control+z');assert.equal(await read(),unchanged);
  assert.deepEqual(errors,[]);
  console.log('Imported CRLF, explicit CTeX support, reversible preamble patch');
}finally{await runtime.close();}
