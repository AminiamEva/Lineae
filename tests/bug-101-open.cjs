const assert=require('assert/strict'),fs=require('fs'),p=require('path');
module.exports=async(context,url)=>{
 const page=await context.newPage(),logs=[];page.on('console',m=>logs.push(m.text()));page.on('dialog',d=>d.accept());
 try{for(const kind of ['encoding','missing','permission','read'])for(let trial=0;trial<10;trial++){
  await page.goto(url);
  await page.evaluate(async()=>{const d=await(await navigator.storage.getDirectory()).getDirectoryHandle(crypto.randomUUID(),{create:true});window.original=await d.getFileHandle('draft.tex',{create:true});const w=await original.createWritable();await w.write('\\documentclass{article}\n\\begin{document}\nDraft.\n\\end{document}\n');await w.close();window.showOpenFilePicker=async()=>[original];document.querySelector('[data-tool=open]').click()});
  await page.waitForFunction(()=>document.querySelector('.tex-filename').textContent==='draft.tex');await page.locator('[data-source-mode=source]').click();await page.locator('.cm-content').focus();await page.keyboard.press('ControlOrMeta+End');await page.keyboard.insertText('% unsaved');
  const before=await page.locator('.cm-content').textContent();
  await page.evaluate(kind=>{window.picks=0;window.fallbacks=0;document.querySelector('#file').onclick=e=>{e.preventDefault();fallbacks++};window.showOpenFilePicker=async()=>{picks++;return [{name:'bad.tex',getFile:async()=>{if(kind==='encoding')return new File([Uint8Array.of(255)],'bad.tex');throw new DOMException('injected '+kind,({missing:'NotFoundError',permission:'NotAllowedError',read:'NotReadableError'})[kind])}}]}},kind);
  await page.evaluate(()=>document.querySelector('[data-tool=open]').click());
  await page.waitForFunction(()=>picks>0&&(fallbacks>0||!document.querySelector('#status').hidden));
  const result=await page.evaluate(()=>({picks,fallbacks,status:document.querySelector('#status').textContent,errorKind:document.querySelector('#status').dataset.fileError,name:document.querySelector('.tex-filename').textContent,visible:!document.querySelector('#status').hidden}));
  fs.appendFileSync(p.join(process.env.QA_RUN,'trials.jsonl'),JSON.stringify({kind,trial,...result})+'\n');
  if(trial===0)await page.screenshot({path:p.join(process.env.QA_RUN,kind+'.png')});
  assert.equal(result.fallbacks,0);assert.equal(result.picks,1);assert.equal(result.name,'draft.tex');assert.equal(result.visible,true);assert.ok(result.status);
  assert.equal(result.errorKind,kind);
  assert.equal(await page.locator('.cm-content').textContent(),before);
  await page.keyboard.press('ControlOrMeta+s');await page.waitForFunction(()=>/^(Saved|已保存)$/.test(document.querySelector('#status').textContent));
  assert.ok((await page.evaluate(async()=>await(await original.getFile()).text())).endsWith('% unsaved'));
  await page.locator('.cm-content').focus();await page.keyboard.press('ControlOrMeta+Home');await page.keyboard.insertText('% REOPEN_SENTINEL\n');
  await page.evaluate(()=>{window.showOpenFilePicker=async()=>[original];document.querySelector('[data-tool=open]').click()});
  await page.locator('.save-changes-dialog[open] [data-save-choice=discard]').click();
  await page.waitForFunction(()=>!document.querySelector('.cm-content').textContent.includes('REOPEN_SENTINEL'));assert.equal(await page.locator('.cm-content').textContent(),before);
 }}finally{fs.writeFileSync(p.join(process.env.QA_RUN,'browser-log.json'),JSON.stringify(logs));await page.close()}
};
