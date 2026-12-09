const fs=require('fs'),p=require('path'),assert=require('assert/strict'),crypto=require('crypto');
const {setIndentOnSave,chooseEngine}=require('./workspace-ui-helpers.cjs');
module.exports=async(context,url,bug)=>{
 const dir=process.env.QA_RUN,log=[],hash=s=>crypto.createHash('sha256').update(s).digest('hex');
 const originalFixtures=process.env.LINEAE_FIDELITY_ORIGINAL_FIXTURES;
 const historicalIds={
  102:['ctan-fontenc'],
  103:['latex-examples-documents--checkliste-holidays','latex-examples-documents--checkliste-klettersteig','latex-examples-documents--journey-plan-west-highland-way'],
  104:['texse-34971'],
 };
 const ids=bug===102?['heading-command']:bug===104?['adjacent-minipage']:['leading-blank-lines','leading-blank-lines-after-heading','leading-blank-lines-with-comment'];
 let cases=(originalFixtures?historicalIds[bug]:ids).map(id=>({id,source:fs.readFileSync(p.join(originalFixtures||p.join(__dirname,'fixtures/source-fidelity'),id+'.tex'),'utf8')}));
 if(bug!==103)for(const eol of ['\n','\r\n'])cases.push({id:'equivalent-'+(eol.length===1?'lf':'crlf'),source:['\\documentclass{article}','\\begin{document}',bug===102?'\\section{A \\LaTeX}':'\\noindent\\begin{minipage}{\\linewidth}Text\\end{minipage}','\\end{document}'].join(eol)});
 if(process.env.FIX_CASE)cases=cases.filter(item=>item.id===process.env.FIX_CASE);
 assert.ok(cases.length,'requested fixture exists');
 const page=await context.newPage();page.on('console',m=>log.push(m.text()));page.on('dialog',d=>d.accept());
 try{for(const item of cases)for(let trial=0;trial<Number(process.env.FIX_TRIALS||10);trial++){
  await page.goto(url);await setIndentOnSave(page,false);
  await page.evaluate(async item=>{const folder=await(await navigator.storage.getDirectory()).getDirectoryHandle(crypto.randomUUID(),{create:true});window.testFile=await folder.getFileHandle(item.id+'.tex',{create:true});const stream=await testFile.createWritable();await stream.write(item.source);await stream.close();window.showOpenFilePicker=async()=>[testFile];document.querySelector('[data-tool=open]').click()},item);
  await page.waitForFunction(name=>document.querySelector('.tex-filename').textContent===name,item.id+'.tex');
  await chooseEngine(page,'xelatex');await page.locator('[data-source-mode=body]').click();
  await page.locator('.ProseMirror').first().evaluate(el=>{window.sourceTransactions=[];el.editor.on('transaction',({transaction})=>{if(transaction.docChanged)sourceTransactions.push({before:transaction.before.toJSON(),after:transaction.doc.toJSON()})});});
  const target=await page.locator('.ProseMirror').first().evaluate((el,kind)=>{let pos;el.editor.state.doc.forEach((node,start)=>{if(pos===undefined&&node.type.name===kind)pos=start+1+node.content.size});if(pos!==undefined){el.editor.commands.setTextSelection(pos);el.editor.view.focus()}return pos},bug===102?'heading':'paragraph');assert.notEqual(target,undefined);
  await page.keyboard.insertText('QAchar');
  assert.ok(await page.locator('.ProseMirror').first().evaluate(el=>el.editor.state.doc.textContent.includes('QAchar')),'input reached the document');
  if(bug===103 && process.env.FIX_HISTORY==='1'){
   const inserted=await page.locator('.ProseMirror').first().evaluate(el=>el.editor.state.doc.toJSON());
   await page.keyboard.press('Control+z');
   assert.deepEqual(await page.locator('.ProseMirror').first().evaluate(el=>el.editor.state.doc.toJSON()),await page.evaluate(()=>sourceTransactions[0].before),'undo restores paragraph structure');
   await page.keyboard.press('Control+Shift+z');
   assert.deepEqual(await page.locator('.ProseMirror').first().evaluate(el=>el.editor.state.doc.toJSON()),inserted,'redo restores the inserted draft');
  }
  for(let n=0;n<6;n++)await page.keyboard.press('Backspace');
  await page.keyboard.press('Control+s');await page.waitForFunction(()=>/^(Saved|已保存)$/.test(document.querySelector('#status').textContent));
  const actual=await page.evaluate(async()=>await(await testFile.getFile()).text());
  if(trial===0)fs.writeFileSync(p.join(dir,item.id+'-transactions.json'),JSON.stringify(await page.evaluate(()=>sourceTransactions)));
  fs.appendFileSync(p.join(dir,'trials.jsonl'),JSON.stringify({bug,id:item.id,trial,source_sha256:hash(item.source),saved_sha256:hash(actual),exact:actual===item.source})+'\n');
  if(trial===0){await page.screenshot({path:p.join(dir,item.id+'.png')});fs.writeFileSync(p.join(dir,item.id+'-before.tex'),item.source);fs.writeFileSync(p.join(dir,item.id+'-after.tex'),actual);}
  assert.equal(actual,item.source);
  await page.locator('[data-source-mode=source]').click();
  await page.locator('.cm-content').focus();await page.keyboard.press('Control+Home');await page.keyboard.insertText('% REOPEN_SENTINEL\n');
  await page.evaluate(()=>document.querySelector('[data-tool=open]').click());
  await page.locator('.save-changes-dialog[open] [data-save-choice=discard]').click();
  await page.waitForFunction(()=>!document.querySelector('.cm-content').textContent.includes('REOPEN_SENTINEL'));
  await page.evaluate(()=>{window.reopenedSource=null;const write=navigator.clipboard.writeText.bind(navigator.clipboard);navigator.clipboard.writeText=async text=>{await write(text);window.reopenedSource=text;};});
  await page.locator('.tex-workspace').getByRole('button',{name:/复制源码|Copy source/}).click();
  await page.waitForFunction(()=>window.reopenedSource!==null);
  assert.equal((await page.evaluate(()=>reopenedSource)).replace(/\r\n/g,'\n'),item.source.replace(/\r\n/g,'\n'));
  assert.equal(await page.evaluate(async()=>await(await testFile.getFile()).text()),item.source);
  console.log('PASS',bug,item.id,trial);
 }}finally{fs.writeFileSync(p.join(dir,'browser-log.json'),JSON.stringify(log));await page.close();}
};
