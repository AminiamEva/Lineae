const assert=require('node:assert/strict'),fs=require('fs'),path=require('path'),crypto=require('crypto');
const {chooseEngine,setIndentOnSave}=require('./workspace-ui-helpers.cjs');
const audit=path.resolve('../Lineae-hybrid-final-acceptance/test-results/lua-corpus-audit/user-provided/runs/b0c8fd5fb9f297ea651703ef4a53b710ec4c5c52/bug-audit');
const sha=x=>crypto.createHash('sha256').update(x).digest('hex');
module.exports=async(ctx,url)=>{
 const out=path.resolve(process.env.QA_RUN),candidate=require('child_process').execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
 const inputs={106:fs.readFileSync(path.join(audit,'continuation/structural-1796038802664/initial.tex')),107:fs.readFileSync(path.join(audit,'continuation/undo-1796038876023/initial.tex'))};
 assert.equal(sha(inputs[106]),'f124a2a7dfaf6c171db96f55ac702751f8efae638b038f630452e8d6c5136c2e');
 assert.equal(sha(inputs[107]),'5ac2ff8ce0446c06271ce824046a068c7909d71984473641fccd1afbc4da4ba6');
 const cases=[];
 for(const action of ['backspace','softbreak','delete-join','cross-delete','paste'])for(let i=1;i<=10;i++)cases.push({bug:106,action,i});
 for(const action of ['typing','mode'])for(let control=1;control<=3;control++)for(let i=1;i<=3;i++)cases.push({bug:106,action,control,i});
 for(const action of ['backspace','softbreak','typing'])for(let i=1;i<=10;i++)cases.push({bug:107,action,i});
 for(let i=1;i<=3;i++)cases.push({bug:107,action:'sequence',i});
 const selection=process.env.QA_CASE_GROUP;
 const results=[];
 for(const c of cases.filter(c=>c.bug===106 && c.i<=4 && ['backspace','delete-join','cross-delete'].includes(c.action))){
  const id=[c.bug,c.action,c.control||0,c.i].join('-'),dir=path.join(out,id);fs.mkdirSync(dir,{recursive:true});
  const legacy=c.i===1?'boundary':'boundary-confirm',trial=c.i===1?1:c.i-1;const originalFile=path.resolve('docs/bug-106-107/acceptance',legacy,'106-'+c.action+'-0-'+trial,'original.tex');const entry=JSON.parse(fs.readFileSync(path.resolve('tests/fixtures/unknown-env/original-cases.json'),'utf8')).find(r=>r.action===c.action&&r.i===c.i);const bytes=fs.readFileSync(path.resolve('tests/fixtures/unknown-env/original-opaque.tex'));assert.equal(sha(bytes),entry.sha256);const original=bytes.toString('utf8');fs.writeFileSync(path.join(dir,'original.tex'),original);
  let page=await ctx.newPage();const errors=[],record={...c,id,candidate,originalSha:sha(original),status:'FAIL',checks:[]};
  const configure=p=>{p.on('dialog',d=>d.accept());p.on('pageerror',e=>errors.push(e.stack));};configure(page);
  const sourceMode=()=>page.locator('[data-source-mode=source]').click();
  const bodyMode=()=>page.locator('[data-source-mode=body]').click();
  const model=()=>page.locator('.document-page .ProseMirror').first().evaluate(el=>el.editor.getJSON().content);
  const read=async()=>{await page.evaluate(()=>navigator.clipboard.writeText=async text=>window.acceptanceCopy=text);await page.locator('.tex-actions button').nth(2).click();return page.evaluate(()=>acceptanceCopy);};
  const exact=async(expected,label)=>{const actual=await read();fs.writeFileSync(path.join(dir,label+'.tex'),actual);assert.deepEqual(Buffer.from(actual),Buffer.from(expected),label);record.checks.push(label);};
  const key=async k=>{await page.locator('.tex-code .cm-content').focus();await page.keyboard.press(k);};
  try{
   await page.goto(url);await setIndentOnSave(page,false);
   const directory=await page.evaluate(async source=>{const root=await navigator.storage.getDirectory(),name='acceptance-'+crypto.randomUUID(),dir=await root.getDirectoryHandle(name,{create:true});window.acceptanceHandle=await dir.getFileHandle('sample.tex',{create:true});const w=await acceptanceHandle.createWritable();await w.write(source);await w.close();window.showOpenFilePicker=async()=>[acceptanceHandle];document.querySelector('[data-tool=open]').click();return name;},original);
   await page.waitForFunction(()=>document.querySelector('.tex-filename')?.textContent==='sample.tex');await chooseEngine(page,'xelatex');await bodyMode();const initialModel=await model();
   const second=c.bug===106?'Second beta paragraph.':'Second paragraph.';
   await page.locator('.document-page .ProseMirror p').filter({hasText:second}).first().click();await page.keyboard.press('Home');
   let expected=original;
   if(c.action==='backspace'||c.action==='sequence'){await page.keyboard.press('Backspace');expected=original.replace(c.bug===106?'omega.\n\nSecond':'paragraph.\n\nSecond',c.bug===106?'omega.Second':'paragraph.Second');}
   if(c.action==='softbreak'){await page.keyboard.press('Shift+Enter');expected=original.replace(second,'\\\\\n'+second);}
   if(c.action==='typing'){await page.keyboard.insertText('Q');expected=original.replace(second,'Q'+second);}
   if(c.action==='delete-join'){await page.locator('.document-page .ProseMirror p').filter({hasText:'First alpha'}).first().click();await page.keyboard.press('End');await page.keyboard.press('Delete');expected=original.replace('omega.\n\nSecond','omega.Second');}
   if(c.action==='cross-delete'){await page.locator('.document-page .ProseMirror').first().evaluate(el=>{const p=[];el.editor.state.doc.forEach((n,offset)=>{if(n.type.name==='paragraph')p.push(offset+1);});el.editor.commands.setTextSelection({from:p[0]+6,to:p[1]+6});el.editor.view.focus();});await page.keyboard.press('Delete');expected=original.replace('alpha $x^2$ omega.\n\nSecond','');}
   if(c.action==='paste'){await page.evaluate(()=>navigator.clipboard.writeText('New first line\n\nNew second line'));await page.keyboard.press('Control+v');expected=original.replace(second,'New first line\n\nNew second line'+second);}
   fs.writeFileSync(path.join(dir,'expected.tex'),expected);const editedModel=await model();if(c.action!=='mode')assert.notDeepEqual(editedModel,initialModel,'operation applied');
   fs.writeFileSync(path.join(dir,'expected.tex'),expected);record.expectedSha=sha(expected);
   // Exact expected source determines the only allowed edit interval.
   let from=0,to=original.length,end=expected.length;while(from<to&&from<end&&original[from]===expected[from])from++;while(to>from&&end>from&&original[to-1]===expected[end-1]){to--;end--;}
   record.allowed={from,to,insert:expected.slice(from,end)};record.untouchedPrefixSha=sha(original.slice(0,from));record.untouchedSuffixSha=sha(original.slice(to));
   await sourceMode();await exact(expected,'edited');
   if(c.action!=='mode'){
    await key('Control+z');await exact(original,'source-undo');
    await page.waitForFunction(m=>JSON.stringify(document.querySelector('.document-page .ProseMirror').editor.getJSON().content)===JSON.stringify(m),initialModel);
    await key('Control+y');await exact(expected,'source-redo');
    await page.waitForFunction(m=>JSON.stringify(document.querySelector('.document-page .ProseMirror').editor.getJSON().content)===JSON.stringify(m),editedModel);
   }
   for(let j=0;j<3;j++){await bodyMode();await page.locator('[data-source-mode=split]').click();await sourceMode();}await exact(expected,'mode-roundtrip');
   if(c.action==='sequence'){
    const joined=expected;await bodyMode();await page.locator('.document-page .ProseMirror p').first().click();await page.keyboard.press('Home');await page.keyboard.press('Shift+Enter');const broken=joined.replace('First paragraph.','\\\\\nFirst paragraph.');await sourceMode();await exact(broken,'second-structure');
    await key('Control+Home');await page.keyboard.insertText('% source note\n');const mixed='% source note\n'+broken;await exact(mixed,'source-typing');
    for(const [j,value] of [broken,joined,original].entries()){await key('Control+z');await exact(value,'sequence-undo-'+j);}
    for(const [j,value] of [joined,broken,mixed].entries()){await key('Control+y');await exact(value,'sequence-redo-'+j);}expected=mixed;
   }
   await key('Control+s');await page.waitForFunction(()=>document.querySelector('.tex-dirty')?.hidden);
   const saved=Buffer.from(await page.evaluate(async()=>Array.from(new Uint8Array(await(await acceptanceHandle.getFile()).arrayBuffer()))));fs.writeFileSync(path.join(dir,'saved.tex'),saved);assert.deepEqual(saved,Buffer.from(expected),'saved bytes');record.savedSha=sha(saved);
   if(c.i===1)await page.screenshot({path:path.join(dir,'saved.png')});
   // Destroy the page and open the same physical OPFS file in a fresh page.
   await page.close();page=await ctx.newPage();configure(page);await page.goto(url);
   await page.evaluate(async name=>{const root=await navigator.storage.getDirectory(),dir=await root.getDirectoryHandle(name),handle=await dir.getFileHandle('sample.tex');window.showOpenFilePicker=async()=>[handle];document.querySelector('[data-tool=open]').click();},directory);
   await page.waitForFunction(()=>document.querySelector('.tex-filename')?.textContent==='sample.tex');await sourceMode();await exact(expected,'reopened');await key('Control+z');await exact(expected,'reopen-no-stale-history');assert.deepEqual(errors,[]);record.status='PASS';
   }catch(e){record.error=e.stack;try{record.statusText=await page.locator('#status').textContent();await sourceMode();const actual=await read();fs.writeFileSync(path.join(dir,'rejected-source.tex'),actual);record.rejectedSourcePreserved=actual===original;const bytes=Buffer.from(await page.evaluate(async()=>Array.from(new Uint8Array(await(await acceptanceHandle.getFile()).arrayBuffer()))));fs.writeFileSync(path.join(dir,'rejected-disk.tex'),bytes);record.rejectedDiskPreserved=bytes.equals(Buffer.from(original));}catch{}try{await page.screenshot({path:path.join(dir,'failure.png')});fs.writeFileSync(path.join(dir,'failure-state.json'),JSON.stringify(await model(),null,2));}catch{}}
  record.errors=errors;fs.writeFileSync(path.join(dir,'result.json'),JSON.stringify(record,null,2));fs.appendFileSync(path.join(out,'trials.jsonl'),JSON.stringify(record)+'\n');results.push(record);console.log(id,record.status,record.error?.split('\n')[0]||'');await page.close();
 }
 assert.equal(results.filter(r=>r.status!=='PASS').length,0,'all independent acceptance cases');
};
