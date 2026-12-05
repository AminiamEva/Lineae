// Real Chromium/MathLive regression. File pickers return real OPFS handles;
// no document transaction, formula value, serializer or save code is mocked.
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const {createServer}=require('node:http');
const {chromium}=require('playwright');
const {revealToolbar,setIndentOnSave}=require('./workspace-ui-helpers.cjs');
const root=path.resolve(__dirname,'..');
const out=path.resolve(process.env.BUG116_OUT||path.join(root,'test-results/bug-116/baseline'));
fs.mkdirSync(out,{recursive:true});
const original=fs.readFileSync(path.join(__dirname,'fixtures/bug-116-original.tex'),'utf8');
const sha=s=>crypto.createHash('sha256').update(s).digest('hex');
const state=page=>page.evaluate(()=>{
  const editor=document.querySelector('.ProseMirror').editor;
  const nodes=[];editor.state.doc.descendants(n=>{if(n.type.name==='mathBlock'||n.type.name==='math')nodes.push(n.attrs);});
  return {nodes,fields:[...document.querySelectorAll('.ProseMirror math-field')].map(f=>({value:f.value,position:f.position})),active:document.activeElement.localName};
});
async function open(page,source,name){
  await page.locator('input#file').setInputFiles({name,mimeType:'text/plain',buffer:Buffer.from(source)});
  await page.waitForFunction(name=>document.querySelector('.tex-filename')?.textContent===name,name);
}
async function focus(page){
  await page.locator('.ProseMirror math-field').first().click();
  await page.waitForFunction(()=>document.activeElement?.localName==='math-field'&&!document.activeElement._mathfield?.focusBlurInProgress);
  await page.keyboard.press('End');
}
async function save(page,visible=true){
  await page.evaluate(async()=>{window.calls=0;window.savedHandle=await (await navigator.storage.getDirectory()).getFileHandle(`snapshot-${crypto.randomUUID()}.tex`,{create:true});});
  if(visible){await revealToolbar(page);await page.locator('[data-group=files]').click();await page.locator('[data-tool=saveAs]').click();}
  else await page.locator('[data-tool=saveAs]').evaluate(e=>e.click());
  for(let attempt=0;attempt<1500;attempt++){
    const saved=await page.evaluate(async()=>({calls:window.calls,status:document.querySelector('#status').textContent,
      pending:!document.querySelector('.document-status-save').hidden,
      text:new TextDecoder('utf-8',{ignoreBOM:true}).decode(await (await window.savedHandle.getFile()).arrayBuffer())}));
    if(saved.calls===1&&/^Saved/.test(saved.status)&&!saved.pending&&saved.text)return saved.text;
    await new Promise(r=>setTimeout(r,20));
  }
  throw Error('Save As did not commit nonempty bytes');
}
function check(source,base,edited=false){
  assert.match(source,/\\begin\{align\}/,'numbered align environment');
  assert.doesNotMatch(source,/\\begin\{aligned\}/,'no unnumbered replacement');
  const formula=source.match(/\\begin\{align\}([\s\S]*?)\\end\{align\}/)[1];
  const rows=formula.split('\\\\');
  assert.match(rows[0],/\\label\{eq:a\}/,'first-row label');
  if(/\\(?:notag|nonumber)/.test(base))assert.match(formula,/\\(?:notag|nonumber)/,'row suppression');
  assert.equal((source.match(/\\label\{eq:a\}/g)||[]).length,1,'unique label');
  assert.equal(source.slice(0,source.indexOf('\\begin{align}')),base.slice(0,base.indexOf('\\begin{align}')),'untouched prefix');
  assert.equal(source.slice(source.indexOf('\\end{align}')+11),base.slice(base.indexOf('\\end{align}')+11),'untouched suffix');
  assert.equal(source,edited?base.replace('x6','x6g'):base,edited?'only the typed glyph changes':'no-net-edit restores exact manuscript bytes');
}
async function run(){
  const web=path.join(root,'apps/web');
  const server=createServer((req,res)=>{
    const pathname=new URL(req.url,'http://localhost').pathname;
    const file=path.resolve(web,'.'+pathname.replace(/\/$/,'/index.html'));
    if(!file.startsWith(web+path.sep))return res.writeHead(403).end();
    const mime={'.mjs':'text/javascript','.js':'text/javascript','.html':'text/html','.css':'text/css','.wasm':'application/wasm','.woff2':'font/woff2'};
    const stream=fs.createReadStream(file);stream.on('error',()=>res.writeHead(404).end());stream.on('open',()=>{res.setHeader('Content-Type',mime[path.extname(file)]||'application/octet-stream');stream.pipe(res);});
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const browser=await chromium.launch({headless:true});
  const results=[];
  try{
    for(const scenario of (process.env.BUG116_SCENARIOS||'roundtrip,mid-save,history,reopen').split(','))for(let trial=1;trial<=Number(process.env.BUG116_REPEATS||1);trial++){
      const dir=path.join(out,`${scenario}-${trial}`);fs.mkdirSync(dir,{recursive:true});
      const context=await browser.newContext({locale:'en-US',viewport:{width:1536,height:1000}});
      const page=await context.newPage();
      // Serve the exact local build over Playwright's in-process transport.
      // This also runs in offline sandboxes without a loopback network grant.
      await page.route(`http://127.0.0.1:${server.address().port}/**`,async route=>{
        const file=path.resolve(web,'.'+new URL(route.request().url()).pathname.replace(/\/$/,'/index.html'));
        if(!file.startsWith(web+path.sep))return route.fulfill({status:403,body:''});
        const types={'.mjs':'text/javascript','.js':'text/javascript','.html':'text/html','.css':'text/css','.wasm':'application/wasm','.woff2':'font/woff2'};
        try{await route.fulfill({status:200,contentType:types[path.extname(file)]||'application/octet-stream',body:fs.readFileSync(file)});}
        catch{await route.fulfill({status:404,body:''});}
      });
      const record={scenario,trial,browser:browser.version(),originalSha256:sha(original),steps:[],errors:[]};
      page.on('pageerror',e=>record.errors.push(String(e)));
      page.on('dialog',d=>d.accept());
      await page.addInitScript(()=>{window.showSaveFilePicker=async()=>{window.calls++;return window.savedHandle;};window.showOpenFilePicker=async()=>[window.reopenHandle];});
      try{
        await page.goto(`http://127.0.0.1:${server.address().port}`);
        await setIndentOnSave(page,false);
        let source=original;
        const variant=process.env.BUG116_VARIANT||'original';record.variant=variant;
        if(variant==='refs')source=source.replace('Tail.','Tail. Reference: \\ref{eq:a}; equation \\eqref{eq:a}.');
        if(variant==='nonumber')source=source.replace('\\notag','\\nonumber');
        if(variant==='tag')source=source.replace('\\label{eq:a}','\\tag{A}\\label{eq:a}');
        if(variant==='two-numbered')source=source.replace('\\notag','\\label{eq:b}');
        if(variant==='crlf')source=source.replaceAll('\n','\r\n');
        fs.writeFileSync(path.join(dir,'before.tex'),source);
        await open(page,source,'original.tex');
        record.steps.push({action:'open',state:await state(page)});
        await focus(page);await page.keyboard.press('g');
        if(scenario!=='roundtrip-fast')record.steps.push({action:'End g',state:await state(page)});
        if(scenario==='mid-save'||scenario==='mid-visible'){
          const first=await save(page,scenario==='mid-visible');fs.writeFileSync(path.join(dir,'first-save.tex'),first);
          record.steps.push({action:'checkpoint Save As',source:first,state:await state(page)});
          if(scenario==='mid-visible')await focus(page);
        }
        if(scenario==='history'){
          await page.keyboard.press('ControlOrMeta+z');
          record.steps.push({action:'undo input',state:await state(page)});
          await page.keyboard.press('ControlOrMeta+y');
          record.steps.push({action:'redo input',state:await state(page)});
        }
        // The original checkpoint path keeps MathLive focus during Save As.
        await page.keyboard.press('Backspace');
        if(scenario==='history'){
          await page.keyboard.press('ControlOrMeta+z');
          record.steps.push({action:'undo deletion',state:await state(page)});
          await page.keyboard.press('ControlOrMeta+y');
          record.steps.push({action:'redo deletion',state:await state(page)});
        }
        record.steps.push({action:'Backspace',state:await state(page)});
        const final=await save(page,scenario!=='mid-save');
        fs.writeFileSync(path.join(dir,'saved.tex'),final);
        record.steps.push({action:'save',source:final,state:await state(page)});
        await page.evaluate(()=>{window.reopenHandle=window.savedHandle;});
        await open(page,'\\documentclass{article}\n\\begin{document}Other document.\\end{document}\n','other.tex');
        await revealToolbar(page);await page.locator('[data-group=files]').click();await page.locator('[data-tool=open]').click();
        await page.waitForFunction(()=>document.querySelector('.ProseMirror math-field'));
        const reopened=await save(page);
        fs.writeFileSync(path.join(dir,'reopened.tex'),reopened);
        record.steps.push({action:'reopen/save',source:reopened,state:await state(page)});
        await page.screenshot({path:path.join(dir,'reopened.png')});
        check(final,source);assert.equal(reopened,final,'reopen byte identity');
        if(scenario==='mid-save'||scenario==='mid-visible')check(fs.readFileSync(path.join(dir,'first-save.tex'),'utf8'),source,true);
        if(scenario==='history'){
          const before=source.match(/\\begin\{align\}[\s\S]*?\\end\{align\}/)[0],edited=before.replace('x6','x6g');
          for(const [action,wanted] of [['undo input',before],['redo input',edited],['undo deletion',edited],['redo deletion',before]]){
            assert.equal(record.steps.find(s=>s.action===action).state.nodes[0].latex,wanted,action);
          }
        }
        record.pass=true;
      }catch(e){record.pass=false;record.failure=e.stack;await page.screenshot({path:path.join(dir,'failure.png')}).catch(()=>{});}
      fs.writeFileSync(path.join(dir,'result.json'),JSON.stringify(record,null,2));
      results.push(record);console.log(scenario,trial,record.pass?'PASS':'FAIL',record.failure?.split('\n')[0]||'');
      await context.close();
    }
  }finally{await browser.close();await new Promise(r=>server.close(r));}
  fs.writeFileSync(path.join(out,'results.json'),JSON.stringify(results,null,2));
  if(results.some(r=>!r.pass||r.errors.length))process.exitCode=1;
}
run().catch(e=>{console.error(e);process.exitCode=1;});
