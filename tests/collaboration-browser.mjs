import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {readFile,writeFile,mkdtemp,rm,rmdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {chromium} from 'playwright';

const dir=await mkdtemp(join(tmpdir(),'lineae-collab-'));
const file=join(dir,'sample.tex');
const original=['\\documentclass{article}','\\begin{document}','Alpha.','','Beta.','','% untouched','\\end{document}',''].join('\r\n');
await writeFile(file,original);
const server=spawn(process.execPath,['scripts/serve.mjs','apps/web','0','--collab',file],
  {stdio:['ignore','pipe','inherit'],windowsHide:true});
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
  for(const page of [a,b]){
    await page.evaluate(()=>{
      window.showSaveFilePicker=async()=>({name:'sample.tex',createWritable:async()=>({
        async write(text){window.savedText=text;},async close(){},
      })});
    });
    await page.keyboard.press('Control+s');
    await page.waitForFunction(()=>window.savedText!==undefined);
    assert.equal(await page.evaluate(()=>window.savedText),expected);
  }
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
  assert.deepEqual(errors,[]);
  console.log('Collaborative rich/source editing, rebase, undo/redo, save and late join passed.');
}finally{
  await browser?.close();
  server.kill();
  await rm(file,{force:true});
  await rmdir(dir);
}
