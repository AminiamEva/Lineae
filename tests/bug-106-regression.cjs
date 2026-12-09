const assert=require('node:assert/strict');
const fs=require('fs'),path=require('path'),crypto=require('crypto');
const {setIndentOnSave,chooseEngine}=require(path.resolve('tests/workspace-ui-helpers.cjs'));
const hash=x=>crypto.createHash('sha256').update(x).digest('hex');
const source='\\documentclass{article}\n% untouched header\n\\begin{document}\nFirst alpha $x^2$ omega.\n\nSecond beta paragraph.\n\nThird \\mbox{protected} tail.\n% untouched tail\n\\end{document}\n';
module.exports=async(ctx,url)=>{
 const out=process.env.QA_RUN;fs.writeFileSync(path.join(out,'initial.tex'),source);
 for(const action of ['join','softbreak','join-delete','cross-paragraph-delete','paste-multiline','typing-control','mode-control'])for(let repeat=1;repeat<=Number(process.env.QA_REPEATS||10);repeat++){
  const page=await ctx.newPage(),logs=[],r={action,repeat,source_sha256:hash(source)};let phase='open';
  page.on('dialog',d=>d.accept());page.on('pageerror',e=>logs.push({type:'pageerror',stack:e.stack}));page.on('console',m=>logs.push({type:m.type(),text:m.text()}));
  try{
   await page.goto(url);await setIndentOnSave(page,false);
   await page.evaluate(async(source)=>{const root=await navigator.storage.getDirectory(),d=await root.getDirectoryHandle('structural-'+crypto.randomUUID(),{create:true}),h=await d.getFileHandle('structural.tex',{create:true}),w=await h.createWritable();await w.write(source);await w.close();window.qaHandle=h;window.showOpenFilePicker=async()=>[h];document.querySelector('[data-tool=open]').click();},source);
   await page.waitForFunction(()=>document.querySelector('.tex-filename').textContent==='structural.tex');await chooseEngine(page,'xelatex');await page.locator('[data-source-mode=body]').click();
   const initialModel=await page.locator('.document-page .ProseMirror').first().evaluate(el=>el.editor.getJSON());phase='edit';const para=page.locator('.document-page .ProseMirror p').filter({hasText:'Second beta paragraph.'}).first();
   if(action!=='mode-control'){await para.click();await page.keyboard.press('Home');r.preselection=await page.locator('.document-page .ProseMirror').first().evaluate(el=>({from:el.editor.state.selection.from,to:el.editor.state.selection.to,text:el.editor.state.selection.$from.parent.textContent,offset:el.editor.state.selection.$from.parentOffset}));
    if(action==='join')await page.keyboard.press('Backspace');
    else if(action==='softbreak')await page.keyboard.press('Shift+Enter');
    else if(action==='join-delete'){await page.locator('.document-page .ProseMirror p').filter({hasText:'First alpha'}).first().click();await page.keyboard.press('End');await page.keyboard.press('Delete');}
    else if(action==='cross-paragraph-delete'){await page.locator('.document-page .ProseMirror').first().evaluate(el=>{const ed=el.editor,ps=[];ed.state.doc.forEach((n,p)=>{if(n.type.name==='paragraph')ps.push(p+1)});ed.commands.setTextSelection({from:ps[0]+6,to:ps[1]+6});ed.view.focus()});await page.keyboard.press('Delete');}
    else if(action==='paste-multiline'){await page.evaluate(()=>navigator.clipboard.writeText('New first line\n\nNew second line'));await page.keyboard.press('Control+v');}
    else await page.keyboard.insertText('Q');
   }
   if(action!=='mode-control'){const editedModel=await page.locator('.document-page .ProseMirror').first().evaluate(el=>el.editor.getJSON());assert.notDeepEqual(editedModel,initialModel);await page.keyboard.press('Control+z');assert.deepEqual(await page.locator('.document-page .ProseMirror').first().evaluate(el=>el.editor.getJSON()),initialModel);await page.keyboard.press('Control+y');assert.deepEqual(await page.locator('.document-page .ProseMirror').first().evaluate(el=>el.editor.getJSON()),editedModel);}phase='save';await page.locator('[data-source-mode=source]').click();await page.keyboard.press('Control+s');await page.waitForFunction(()=>document.querySelector('.tex-dirty')?.hidden);
   const disk=await page.evaluate(async()=>await(await qaHandle.getFile()).text());const expected=action==='join'||action==='join-delete'?source.replace('omega.\n\nSecond','omega.Second'):action==='softbreak'?source.replace('Second beta','\\\\\nSecond beta'):action==='cross-paragraph-delete'?source.replace('alpha $x^2$ omega.\n\nSecond',''):action==='paste-multiline'?source.replace('Second beta','New first line\n\nNew second lineSecond beta'):action==='typing-control'?source.replace('Second beta','QSecond beta'):source; assert.equal(disk,expected,'all source bytes, including untouched regions');r.disk_sha256=hash(disk);r.kept_macro=disk.includes('\\mbox{protected}');r.kept_comment=disk.includes('% untouched tail');r.status=r.kept_macro&&r.kept_comment?'PRESERVED':'UNTOUCHED_SOURCE_REWRITTEN';
   fs.writeFileSync(path.join(out,action+'-'+repeat+'-saved.tex'),disk);
   await page.screenshot({path:path.join(out,action+'-'+repeat+'-saved.png')});
   phase='reopen';await page.evaluate(()=>document.querySelector('[data-tool=open]').click());await page.waitForFunction(()=>document.querySelector('.tex-filename').textContent==='structural.tex');
   await page.locator('[data-source-mode=source]').click();await page.evaluate(()=>navigator.clipboard.writeText=async x=>window.qaCopy=x);await page.locator('.tex-actions button').nth(2).click();r.reopen_source=await page.evaluate(()=>qaCopy);r.reopen_exact=r.reopen_source===disk;
  }catch(e){r.status='BLOCKED';r.phase=phase;r.error=e.stack;}
  r.logs=logs;fs.appendFileSync(path.join(out,'trials.jsonl'),JSON.stringify(r)+'\n');console.log(action,repeat,r.status);await page.close();assert.equal(r.status,'PRESERVED');assert.equal(r.reopen_exact,true);
 }
};
