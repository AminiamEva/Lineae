// Reopen the original entry in an isolated browser profile, exercise the DOM
// side of Lua editing, undo, and save to an in-memory copy. No TeX is executed.
const {chromium}=require('playwright');
const {createHash}=require('node:crypto');
const {createGunzip}=require('node:zlib');
const {createReadStream,readFileSync,readdirSync,appendFileSync,existsSync}=require('node:fs');
const path=require('node:path');
const {createInterface}=require('node:readline');
const {spawn}=require('node:child_process');
const {once}=require('node:events');
const {setIndentOnSave,chooseEngine}=require('../../workspace-ui-helpers.cjs');

async function saveCopy(page){
  await page.evaluate(()=>{
    window.auditSaved=null;
    window.showSaveFilePicker=async({suggestedName:name})=>({name,kind:'file',createWritable:async()=>({
      async write(value){window.auditSaved=typeof value==='string'?value:await new Response(value).text();},async close(){}
    })});
    document.querySelector('[data-tool=saveAs]').click();
  });
  await page.waitForFunction(()=>typeof window.auditSaved==='string'&&document.querySelector('.document-status-save')?.hidden!==false);
  return page.evaluate(()=>window.auditSaved);
}

async function openFragment(page,bytes){
  // Standalone Open requires a document environment. Keep the fragment bytes
  // intact and open them through the same file-tree entry a project user uses.
  await page.evaluate(async encoded=>{
    const root=await navigator.storage.getDirectory();
    const dir=await root.getDirectoryHandle('corpus-project',{create:true});
    for(const [name,contents] of [
      ['main.tex','\\documentclass{article}\n\\begin{document}\n\\input{entry}\n\\end{document}\n'],
      ['entry.tex',Uint8Array.from(atob(encoded),c=>c.charCodeAt(0))],
    ]){
      const handle=await dir.getFileHandle(name,{create:true});
      const writer=await handle.createWritable();
      await writer.write(contents);
      await writer.close();
    }
    window.showDirectoryPicker=async()=>dir;
    document.querySelector('#project-open').click();
  },bytes.toString('base64'));
  const entry=page.locator('.project-file[data-path="entry.tex"]');
  await entry.waitFor({state:'attached'});
  await entry.click();
  await page.waitForFunction(()=>document.querySelector('.project-file[data-path="entry.tex"]')?.getAttribute('aria-current')==='true'
    &&document.querySelector('.tex-filename')?.textContent==='entry.tex');
}

async function check(page,row,bytes,origin){
  const result={id:row.id,source_sha256:createHash('sha256').update(bytes).digest('hex')};
  let step='open';
  try{
    try{new TextDecoder('utf-8',{fatal:true}).decode(bytes);}
    catch{return {...result,browser:'non_utf8'};}
    await page.goto(origin,{waitUntil:'domcontentloaded'});
    await page.locator('.document-page .ProseMirror[contenteditable=true]').first().waitFor({state:'attached'});
    const name=row.id+'.tex';
    const start=performance.now();
    await page.locator('#file').setInputFiles({name,mimeType:'text/plain',buffer:bytes},{timeout:90000});
    await page.waitForFunction(name=>document.querySelector('.tex-filename')?.textContent===name||
      /Invalid document|无法识别文档/.test(document.querySelector('#status')?.textContent??''),name,{timeout:90000});
    if(!await page.locator('.tex-filename').evaluate((n,name)=>n.textContent===name,name)){
      step='open_project_fragment';
      await openFragment(page,bytes);
      result.open_mode='project_fragment';
    }
    result.open_ms=Math.round(performance.now()-start);
    step='select_lua';
    if(await page.locator('.document-page').first().getAttribute('data-engine')!=='lualatex')await chooseEngine(page,'lualatex');
    await page.waitForFunction(()=>document.querySelector('.document-page')?.dataset.engine==='lualatex');
    const info=await page.evaluate(()=>{
      const el=document.querySelector('.document-page .ProseMirror'),ed=el.editor,doc=ed.state.doc;
      const candidate={};
      doc.descendants((node,pos,parent)=>{
        if(!node.isTextblock||!['paragraph','heading'].includes(node.type.name))return;
        if(!node.textContent.length||!node.content.content.every(child=>child.isText))return;
        const key=parent===doc?'top':'nested';
        candidate[key]??={pos:pos+1+node.content.size,type:node.type.name};
      });
      const target=candidate.top??candidate.nested;
      window.entryProbe={doc,target};
      if(target){
        ed.commands.setTextSelection(target.pos);
        ed.view.focus();
      }
      return {target:target?.type??'none',textblocks:el.querySelectorAll('p,h1,h2,h3,h4,h5,h6').length};
    });
    Object.assign(result,info);
    if(info.target!=='none'){
      step='input';
      await page.keyboard.insertText('甲');
      const hasInsertion=()=>{
        const {doc,target}=window.entryProbe,ed=document.querySelector('.document-page .ProseMirror').editor;
        return ed.state.doc.content.size===doc.content.size+1&&ed.state.doc.textBetween(target.pos,target.pos+1)==='甲';
      };
      const inserted=await page.evaluate(hasInsertion)||await page.waitForFunction(hasInsertion,null,{polling:40,timeout:3000}).then(()=>true,()=>page.evaluate(hasInsertion));
      if(!inserted&&process.env.LINEAE_CORPUS_DIAG===row.id)console.error('input',await page.evaluate(()=>{
        const {doc,target}=window.entryProbe,ed=document.querySelector('.document-page .ProseMirror').editor;
        return {target,selection:ed.state.selection.toJSON(),sizeChange:ed.state.doc.content.size-doc.content.size,
          diffStart:doc.content.findDiffStart(ed.state.doc.content),targetCode:ed.state.doc.textBetween(target.pos,target.pos+1).codePointAt(0),
          active:document.activeElement.tagName,editable:ed.view.editable,context:ed.state.selection.$from.parent.type.name};
      }));
      if(!inserted){
        const intact=await page.evaluate(()=>document.querySelector('.document-page .ProseMirror').editor.state.doc.eq(window.entryProbe.doc));
        result.edit=intact?'input_rejected':'input_not_at_target';
      }else result.edit='inserted_at_target';
      if(result.edit!=='input_rejected'){
        if(inserted){
          step='save_edit';
          const changed=await saveCopy(page);
          const original=new TextDecoder('utf-8',{ignoreBOM:true}).decode(bytes);
          if(changed.split('甲').length!==original.split('甲').length+1)return {...result,browser:'saved_edit_missing'};
          result.saved_edit=true;
          await page.evaluate(()=>document.querySelector('.document-page .ProseMirror').editor.view.focus());
        }
        step='undo';
        await page.keyboard.press(process.platform==='darwin'?'Meta+z':'Control+z');
        const isRestored=()=>document.querySelector('.document-page .ProseMirror').editor.state.doc.eq(window.entryProbe.doc);
        if(!await page.evaluate(isRestored)&&!await page.waitForFunction(isRestored,null,{polling:40,timeout:3000}).then(()=>true,()=>page.evaluate(isRestored)))
          return {...result,browser:'undo_differs'};
      }
    }
    if(info.target==='none'||result.edit==='input_rejected'){
      // A drawing, macro definition or raw environment can contain no plain
      // editable paragraph. Exercise the normal source editor on that file.
      step='source_input';
      await page.locator('[data-source-mode="source"]').click();
      const code=page.locator('.tex-code .cm-content');
      await code.focus();
      await page.keyboard.press(process.platform==='darwin'?'Meta+Home':'Control+Home');
      const marker='% Lineae corpus 甲';
      await page.keyboard.insertText(marker+'\n');
      step='source_save_edit';
      const changed=await saveCopy(page);
      if(!changed.replace(/^\uFEFF/,'').startsWith(marker))return {...result,browser:'source_saved_edit_missing'};
      result.saved_edit=true;
      if(result.edit==='input_rejected')result.source_fallback=true;
      else result.edit='source_inserted_at_start';
      step='source_undo';
      await code.focus();
      await page.keyboard.press(process.platform==='darwin'?'Meta+z':'Control+z');
    }
    step='save';
    const saved=await saveCopy(page);
    if(createHash('sha256').update(saved).digest('hex')!==result.source_sha256)return {...result,browser:'saved_bytes_differ'};
    const outcome={inserted_at_target:'edit_undo_save_exact',input_rejected:'input_rejected_source_unchanged',
      input_not_at_target:'input_at_wrong_position',source_inserted_at_start:'source_edit_undo_save_exact'};
    return {...result,browser:outcome[result.edit]??'unchanged_exact'};
  }catch(error){
    if(process.env.LINEAE_CORPUS_DIAG===row.id)console.error(step,error.name,
      error.message?.split('\n')[0],await page.evaluate(()=>({file:document.querySelector('.tex-filename')?.textContent,
        status:document.querySelector('#status')?.textContent,editor:Boolean(document.querySelector('.ProseMirror')?.editor)})).catch(()=>null));
    const reason=/page crashed|target crashed/i.test(error.message)?'renderer_crashed':
      /page, context or browser has been closed/i.test(error.message)?'context_closed':error.name;
    return {...result,browser:step+'_'+(error.name==='TimeoutError'?'timeout':'error'),error_kind:reason};
  }
}

(async()=>{
  const [input,output,...selected]=process.argv.slice(2);
  if(!input||!output)throw Error('usage: node check_browser_entries.cjs entries.jsonl.gz report.jsonl [case ...]');
  const webRoot=process.env.LINEAE_CORPUS_WEB_ROOT??'apps/web';
  const bundlePath=process.env.LINEAE_TEST_BUNDLE??path.join(webRoot,'editor.mjs');
  const bundle=readFileSync(bundlePath);
  const workerPath=path.join(path.dirname(bundlePath),'native-tex-projection.mjs');
  const worker=existsSync(workerPath)?readFileSync(workerPath):null;
  const bundleHash=createHash('sha256').update(bundle).digest('hex');
  const fingerprint=createHash('sha256').update(bundleHash).update(createHash('sha256').update(worker??'').digest());
  const styles=readdirSync(webRoot).filter(name=>name.endsWith('.css')).sort();
  const assets=new Map(['index.html',...styles].map(name=>['/'+name,readFileSync(path.join(webRoot,name))]));
  const vendor='vendor/mathlive/mathlive.min.js',matchingVendor=path.join(path.dirname(bundlePath),vendor);
  assets.set('/'+vendor,readFileSync(existsSync(matchingVendor)?matchingVendor:path.join(webRoot,vendor)));
  for(const [name,data] of assets)fingerprint.update(name).update(createHash('sha256').update(data).digest());
  for(const file of [__filename,require.resolve('../../workspace-ui-helpers.cjs')])
    fingerprint.update(path.basename(file)).update(createHash('sha256').update(readFileSync(file)).digest());
  const surfaceHash=fingerprint.digest('hex');
  const previous=existsSync(output)?readFileSync(output,'utf8').trim().split(/\r?\n/).filter(Boolean).map(line=>JSON.parse(line)):[];
  if(previous.some(row=>row.surface_sha256!==surfaceHash))throw Error('Resume requires the same editor, test driver and web assets');
  const done=new Set(previous.map(row=>row.id));
  const port=Number(process.env.LINEAE_CORPUS_PORT??39742),origin='http://127.0.0.1:'+port+'/';
  const server=spawn(process.execPath,['scripts/serve.mjs',webRoot,String(port)],{stdio:['ignore','pipe','inherit']});
  let browser;
  try{
    await Promise.race([once(server.stdout,'data'),once(server,'exit').then(()=>{throw Error('Corpus test server exited');})]);
    browser=await chromium.launch(process.env.LINEAE_EDGE==='1'?{channel:'msedge'}:{});
    const options={locale:'en-US',viewport:{width:1280,height:900},serviceWorkers:'block'};
    const routeLocal=route=>{
      const url=new URL(route.request().url());
      if(url.origin!==new URL(origin).origin)return route.abort();
      if(url.pathname==='/editor.mjs')return route.fulfill({body:bundle,contentType:'text/javascript'});
      if(worker&&url.pathname==='/native-tex-projection.mjs')return route.fulfill({body:worker,contentType:'text/javascript'});
      const pathname=url.pathname==='/'?'/index.html':url.pathname;
      if(assets.has(pathname))return route.fulfill({body:assets.get(pathname),contentType:pathname.endsWith('.css')?'text/css':
        pathname.endsWith('.js')?'text/javascript':'text/html; charset=utf-8'});
      return route.continue();
    };
    const initial=await browser.newContext(options);
    await initial.route('**/*',routeLocal);
    const setup=await initial.newPage();
    await setup.goto(origin);await setIndentOnSave(setup,false);await chooseEngine(setup,'lualatex');
    const storageState=await initial.storageState();
    await initial.close();
    const entries=[];
    for await(const line of createInterface({input:createReadStream(input).pipe(createGunzip())})){
      const row=JSON.parse(line);
      if(done.has(row.id)||selected.length&&!selected.includes(row.id))continue;
      entries.push(row);
    }
    entries.sort((a,b)=>(a.source?.length??0)-(b.source?.length??0));
    async function checkEntry(row){
      let result={id:row.id,browser:'no_entry'};
      if(row.source!=null){
        const context=await browser.newContext({...options,storageState});
        context.setDefaultTimeout(15000);
        await context.route('**/*',routeLocal);
        const page=await context.newPage();
        page.on('dialog',dialog=>dialog.dismiss());
        let profile;
        if(process.env.LINEAE_CORPUS_DIAG===row.id){
          profile=await context.newCDPSession(page);
          await profile.send('Profiler.enable');await profile.send('Profiler.start');
        }
        try{result=await check(page,row,Buffer.from(row.source,'base64'),origin);}
        finally{
          if(profile){
            const {profile:report}=await profile.send('Profiler.stop');
            const counts=new Map(),names=new Map(report.nodes.map(({id,callFrame:f})=>
              [id,(f.functionName||'<anonymous>')+' '+f.url.split('/').at(-1)+':'+(f.lineNumber+1)]));
            for(const [i,id] of report.samples.entries()){
              const name=names.get(id);counts.set(name,(counts.get(name)??0)+report.timeDeltas[i]/1000);
            }
            console.error('profile ms',JSON.stringify([...counts].sort((a,b)=>b[1]-a[1]).slice(0,16)));
            const lines=new Map();
            for(const {callFrame,positionTicks} of report.nodes){
              if(callFrame.functionName!=='measure'||!callFrame.url.endsWith('/editor.mjs'))continue;
              for(const {line,ticks} of positionTicks??[])lines.set(line,(lines.get(line)??0)+ticks);
            }
            console.error('measure statements',JSON.stringify([...lines].sort((a,b)=>b[1]-a[1]).slice(0,12)));
          }
          await context.close();
        }
      }
      appendFileSync(output,JSON.stringify({...result,bundle_sha256:bundleHash,surface_sha256:surfaceHash})+'\n');
    }
    // Keep timing runs sequential by default. Isolated browser contexts can
    // share the read-only server and browser for a full functional sweep.
    const workers=Number(process.env.LINEAE_CORPUS_WORKERS??1);
    if(!Number.isInteger(workers)||workers<1||workers>4)throw Error('Choose between one and four corpus workers');
    // Don't benchmark two long manuscripts against the same CPU and memory
    // at once. The open deadline and functionality checks apply to every row.
    const large=entries.filter(entry=>(entry.source?.length??0)>128*1024);
    const pending=entries.slice(0,entries.length-large.length).values();
    await Promise.all(Array.from({length:workers},async()=>{
      for(const entry of pending)await checkEntry(entry);
    }));
    for(const entry of large)await checkEntry(entry);
  }finally{await browser?.close();server.kill();}
})().catch(error=>{console.error(error);process.exitCode=1;});
