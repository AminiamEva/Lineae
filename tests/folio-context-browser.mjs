import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {pathToFileURL} from 'node:url';
const browser=await chromium.launch(),page=await browser.newPage({viewport:{width:1260,height:780}});
try{
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(6000);
  await page.goto(pathToFileURL('apps/web/folio/index.html').href+'?inspect');
  await page.waitForFunction(()=>window.folio?.layout);
  const source=()=>page.evaluate(()=>folio.model.source);
  const original=await source();
  const position=async text=>page.evaluate(text=>{
    const {model,layout,scale}=folio;
    const pos=model.source.indexOf(text);
    const line=layout.lines.find(l=>l.cells.some(c=>c.from===pos));
    const cell=line.cells.find(c=>c.from===pos);
    const paper=document.getElementById('paper'),stack=document.getElementById('stack');
    paper.scrollTop+=stack.getBoundingClientRect().top+line.y*scale-innerHeight/2;
    const r=stack.getBoundingClientRect();
    return [r.x+(cell.x+cell.width/2)*scale,r.y+(line.y+line.height/2)*scale];
  },text);
  const menu=page.locator('#folio-context');
  const key=name=>page.keyboard.press(name);
  const click=async name=>{
    const [x,y]=await position('Fundamental');
    await page.mouse.click(x,y,{button:'right'});
    await menu.locator('[data-action="'+name+'"]').click();
  };
  for(const name of ['rowAbove','row','columnLeft','column','hline','removeColumn','removeRow','deleteTable']){
    await click(name);
    assert.notEqual(await source(),original,name);
    const count=await page.evaluate(()=>folio.model.doc.blocks.find(b=>b.type==='table')?.rows?.map(r=>r.length));
    if(name==='deleteTable')assert.equal(count,undefined);
    else if(name.includes('olumn'))assert.deepEqual(count,Array(4).fill(name==='removeColumn'?2:4));
    else if(name!=='hline')assert.equal(count.length,name==='removeRow'?3:5);
    await key('Control+z');assert.equal(await source(),original);
  }
  for(const [name,spec] of [['centerCell','ccc'],['rightCell','rcc'],['leftCell','lcc']]){
    await click(name);
    assert.ok((await source()).includes('{tabular}{'+spec+'}'));
  }
  for(let i=0;i<3;i++)await key('Control+z');
  assert.equal(await source(),original);
  const [x,y]=await position('Fundamental');
  await page.mouse.move(x,y);
  const handle=page.locator('#table-tools [data-action="row"]');
  await handle.waitFor();
  await handle.click();
  assert.notEqual(await source(),original);
  await key('Control+z');
  await page.mouse.click(x,y);
  await key('Control+j');
  await page.keyboard.type('Exit');
  assert.ok((await source()).includes('ExitDoubling'));
  await key('Control+z');
  assert.equal(await source(),original);
  await page.evaluate(()=>{
    const s='A \\textbf{bold} word.';
    folio.open({source:s,name:'simple.tex',assets:new Map()});
    folio.select({anchor:s.indexOf('bold')+1,head:s.indexOf('bold')+1});
  });
  await key('Control+j');
  await page.keyboard.type('!');
  assert.equal(await source(),'A \\textbf{bold}! word.');
  const clipboard=(type,plain)=>page.evaluate(({type,plain})=>{
    if(type!=='paste'||plain!==undefined)window.testData=new DataTransfer();
    if(plain!==undefined)testData.setData('text/plain',plain);
    document.getElementById('input').dispatchEvent(new ClipboardEvent(type,{clipboardData:testData,cancelable:true}));
    return testData.getData('text/plain');
  },{type,plain});
  const formula=String.raw`$x^2$`;
  const at=(anchor,head=anchor)=>page.evaluate(s=>folio.select(s),{anchor,head});
  await page.evaluate(source=>folio.open({source,name:'copy.tex',assets:new Map()}),'a'+formula+'b');
  await at(1,6);
  assert.equal(await clipboard('copy'),formula);
  await at(6);
  await clipboard('paste');
  assert.equal(await source(),'a'+formula+'\\(x^2\\)b');
  await page.keyboard.type('!');
  assert.equal(await source(),'a'+formula+'\\(x^2\\)!b');
  await key('Control+z');await key('Control+z');
  assert.equal(await source(),'a'+formula+'b');
  await at(1,6);
  assert.equal(await clipboard('cut'),formula);
  assert.equal(await source(),'ab');
  await at(2);
  await clipboard('paste');
  assert.equal(await source(),'ab'+formula);
  await clipboard('paste',formula);
  assert.equal(await source(),'ab'+formula+'\\$x\\textasciicircum{}2\\$');
  const display='\\[x^2\\]';
  await page.evaluate(source=>folio.open({source,name:'display.tex',assets:new Map()}),display+'\n\nEnd');
  await at(0,display.length);
  assert.equal(await clipboard('copy'),display);
  await at((await source()).length);
  await clipboard('paste');
  assert.equal(await source(),display+'\n\nEnd\n\n'+display);
  await key('Control+z');
  assert.equal(await source(),display+'\n\nEnd');
  await page.evaluate(()=>folio.open({source:'Next',name:'next.tex',assets:new Map()}));
  await at(4);
  await clipboard('paste');
  assert.ok((await source()).startsWith('Next\\textbackslash{}['));
  assert.deepEqual(errors,[]);
  console.log('Folio table controls, contexts, math clipboard, environment exits and undo passed');
}finally{await browser.close();}
