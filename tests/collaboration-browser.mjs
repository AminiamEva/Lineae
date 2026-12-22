import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {readFile,writeFile,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {chromium} from 'playwright';

const dir=await mkdtemp(join(tmpdir(),'lineae-collab-'));
const file=join(dir,'sample.tex');
const original=['\\documentclass{article}','\\begin{document}','Alpha.','','Beta.','','% untouched','\\end{document}',''].join('\r\n');
await writeFile(file,original);
const server=spawn(process.execPath,['scripts/serve.mjs','apps/web','0','--collab',file],
  {stdio:['ignore','pipe','inherit'],windowsHide:true,env:{...process.env,LINEAE_COLLAB_STATE:join(dir,'room')}});
let browser;
try{
  const [output]=await once(server.stdout,'data');
  const url=String(output).trim().split(' ').at(-1);
  assert.equal(await (await fetch(new URL('/editor.mjs',url))).text(),await readFile('apps/web/editor.mjs','utf8'));
  assert.equal((await fetch(new URL('/collab',url),{method:'POST'})).status,403);
  browser=await chromium.launch({headless:true,executablePath:process.env.LINEAE_CHROMIUM_EXECUTABLE});
  const errors=[];
  async function client(){
    const page=await browser.newPage({locale:'en-US'});
    page.setDefaultTimeout(10000);
    page.on('pageerror',error=>{errors.push(error.message);console.error(error.message);});
    await page.goto(url);
    await page.waitForSelector('body[data-collaboration=connected]',{state:'attached'});
    return page;
  }
  const [a,b]=await Promise.all([client(),client()]);
  const rich='.document-page .ProseMirror';
  const code='.tex-code .cm-content';
  const contains=(page,selector,text)=>page.waitForFunction(([selector,text])=>
    document.querySelector(selector)?.textContent.includes(text),[selector,text]);
  await b.click('[data-source-mode=source]');
  await contains(b,code,'Beta.');
  await a.locator(rich+' p').filter({hasText:'Alpha.'}).first().click();
  await a.keyboard.press('End');
  await b.locator(code+' .cm-line').filter({hasText:'Beta.'}).click();
  await b.keyboard.press('End');
  // Hold both writes until both users have edited the same version.
  let bases=[],release,ready=new Promise(resolve=>release=resolve);
  for(const page of [a,b])await page.route('**/collab',async route=>{
    const data=route.request().postDataJSON();
    if(data.change && bases.length<2){
      bases.push(data.version);
      if(bases.length===2)release();
      await ready;
    }
    await route.continue();
  });
  await Promise.all([a.keyboard.insertText('中文'),b.keyboard.insertText('Other')]);
  await Promise.all([contains(a,rich,'Beta.Other'),contains(b,code,'Alpha.中文')]);
  assert.deepEqual(bases,[0,0]);
  await a.keyboard.press('Control+z');
  await b.waitForFunction(selector=>!document.querySelector(selector).textContent.includes('中文'),code);
  assert.match(await a.locator(rich).first().textContent(),/Beta\.Other/);
  await a.keyboard.press('Control+y');
  await contains(b,code,'Alpha.中文');
  await b.keyboard.press('Control+z');
  await a.waitForFunction(selector=>!document.querySelector(selector).textContent.includes('Other'),rich);
  assert.match(await a.locator(rich).first().textContent(),/Alpha\.中文/);
  await b.keyboard.press('Control+y');
  await contains(a,rich,'Beta.Other');
  const expected=original.replace('Alpha.','Alpha.中文').replace('Beta.','Beta.Other');
  async function checkSaved(page,expected){
    await page.evaluate(()=>{
      window.showSaveFilePicker=async()=>({name:'sample.tex',createWritable:async()=>({
        async write(text){window.savedText=text;},async close(){},
      })});
    });
    await page.keyboard.press('Control+s');
    await page.waitForFunction(()=>window.savedText!==undefined);
    assert.equal(await page.evaluate(()=>window.savedText),expected);
  }
  for(const page of [a,b])await checkSaved(page,expected);
  assert.equal(await readFile(file,'utf8'),original);
  const c=await client();
  await contains(c,rich,'Beta.Other');
  await contains(c,rich,'Alpha.中文');
  // A remote edit during preedit must not publish the pinyin or break the IME.
  await c.locator(rich+' p').filter({hasText:'Alpha.'}).first().click();
  await c.keyboard.press('End');
  const ime=await c.context().newCDPSession(c);
  await ime.send('Input.imeSetComposition',{text:'han',selectionStart:3,selectionEnd:3});
  await b.keyboard.insertText('!');
  await contains(a,rich,'!');
  assert.ok(!(await a.locator(rich).first().textContent()).includes('han'));
  await ime.send('Input.insertText',{text:'汉'});
  await contains(c,rich,'!');
  await contains(a,rich,'中文汉');
  await contains(b,code,'中文汉');
  // A client opening another file must neither leak it nor receive more edits.
  c.on('dialog',d=>d.accept());
  await c.locator('#file').setInputFiles({name:'private.tex',mimeType:'text/plain',
    buffer:Buffer.from(original.replace('Alpha.','Private.'))});
  await contains(c,rich,'Private.');
  assert.equal(await c.getAttribute('body','data-collaboration'),null);
  await a.click('[data-source-mode=source]');
  for(const page of [a,b]){
    await page.locator(code+' .cm-line').filter({hasText:'Alpha.'}).click();
    await page.keyboard.press('Home');
    await page.keyboard.press('Shift+ArrowRight');
  }
  bases=[];
  ready=new Promise(resolve=>release=resolve);
  await Promise.all([a.keyboard.insertText('X'),b.keyboard.insertText('Z')]);
  await Promise.any([a,b].map(page=>page.waitForSelector('body[data-collaboration=stopped]',{state:'attached'})));
  assert.equal(bases[0],bases[1]);
  await contains(a,code,'Xlpha.');
  await contains(b,code,'Zlpha.');
  assert.ok((await c.locator(rich).first().textContent()).includes('Private.'));
  const d=await client();
  assert.match(await d.locator(rich).first().textContent(),/^[XZ]lpha\./);
  const peer=await a.getAttribute('body','data-collaboration')==='connected'?a:b;
  await d.click('[data-source-mode=split]');
  await d.locator(code+' .cm-line').filter({hasText:'Beta.'}).click();
  await d.keyboard.press('End');
  let dropped=false;
  await d.route('**/collab',async route=>{
    if(!dropped&&route.request().postDataJSON().change){
      dropped=true;
      const response=await route.fetch();
      assert.ok((await response.json()).accepted);
      await route.abort();
    }else await route.continue();
  });
  await d.keyboard.insertText('Once');
  await contains(peer,code,'Once');
  await d.waitForSelector('body[data-collaboration=offline]',{state:'attached'});
  await d.keyboard.insertText('Twice');
  await contains(peer,code,'OnceTwice');
  await d.waitForSelector('body[data-collaboration=connected]',{state:'attached'});
  assert.equal((await d.locator(code).textContent()).match(/Once/g).length,1);
  await d.locator('.ribbon-tabs [data-group=files]').click();
  await d.getByRole('button',{name:'Version history'}).click();
  await d.locator('#shared-revision option').first().waitFor({state:'attached'});
  await peer.locator(code+' .cm-line').filter({hasText:'Beta.'}).click();
  await peer.keyboard.press('End');
  await peer.keyboard.insertText('Newer');
  await contains(d,code,'Newer');
  await d.locator('#shared-revision').selectOption('0');
  await d.waitForFunction(()=>document.querySelector('dialog[open] textarea')?.value.includes('Alpha.\n\nBeta.'));
  // A newer change since the list opened must not silently become the restore base.
  assert.equal(await d.getByRole('button',{name:'Restore',exact:true}).isDisabled(),true);
  await d.locator('dialog[open]').getByRole('button',{name:'Close',exact:true}).click();
  await d.getByRole('button',{name:'Version history'}).click();
  await d.locator('#shared-revision').selectOption('0');
  await d.waitForFunction(()=>document.querySelector('dialog[open] textarea')?.value.includes('Alpha.\n\nBeta.'));
  const download=d.waitForEvent('download');
  await d.getByRole('button',{name:'Download .tex'}).click();
  assert.equal(await readFile(await (await download).path(),'utf8'),original);
  await d.getByRole('button',{name:'Restore',exact:true}).click();
  await d.getByRole('button',{name:'Restore',exact:true}).click();
  await peer.waitForFunction(selector=>!document.querySelector(selector).textContent.includes('Once'),code);
  assert.ok((await peer.locator(code).textContent()).includes('Alpha.'));
  await d.waitForFunction(selector=>!document.querySelector(selector).textContent.includes('Once'),code);
  await d.locator(code).click();
  await d.keyboard.press('Control+a');
  await d.keyboard.insertText('Unfinished.');
  await contains(peer,code,'Unfinished.');
  const repair=await client();
  await repair.locator(code).waitFor({state:'visible'});
  assert.equal(await repair.locator(code).textContent(),'Unfinished.');
  await repair.locator(code).click();
  await repair.keyboard.press('Control+a');
  await repair.keyboard.insertText(original.replace('Alpha.','Repaired.').replaceAll('\r\n','\n'));
  await contains(peer,code,'Repaired.');
  await checkSaved(repair,original.replace('Alpha.','Repaired.'));
  for(const page of [repair,peer]){
    await page.click('[data-source-mode=body]');
    await page.locator(rich+' p').filter({hasText:'Repaired.'}).first().waitFor({state:'visible'});
    assert.equal(await page.getAttribute('body','data-collaboration'),'connected');
  }
  assert.deepEqual(errors,[]);
  console.log('Collaborative rich/source editing, rebase, undo/redo, save and late join passed.');
}finally{
  await browser?.close();
  server.kill();
  await rm(dir,{recursive:true,force:true});
}
