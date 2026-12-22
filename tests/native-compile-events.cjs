const assert=require('node:assert/strict');
const {build}=require('esbuild');
const {chromium}=require('playwright');

// Exercise the real preview consumer with the protocol sequence emitted by
// rtex. Hold the update reply so that its layout beats the IPC acknowledgement.
(async()=>{
  const bundle=await build({entryPoints:['apps/web/src/ui/native-tex-preview.mjs'],
    bundle:true,format:'esm',write:false,loader:{'.yaml':'text','.html':'text'}});
  const browser=await chromium.launch({headless:true});
  try {
    const page=await browser.newPage();
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.route('http://localhost/**',route=>route.fulfill(route.request().url().endsWith('preview.mjs')
      ? {contentType:'text/javascript',body:bundle.outputFiles[0].text}
      : {contentType:'text/html',body:'<main></main>'}));
    await page.goto('http://localhost/');
    await page.evaluate(async()=>{
      const {installNativeTexPreview}=await import('/preview.mjs');
      window.reports=[];
      let source='original',listener;
      window.__TAURI__={
        event:{async listen(name,fn){listener=fn;return ()=>{};}},
        core:{async invoke(name){
          if(name==='native_tex_open')return {sessionId:'doc',sourceRevision:1};
          if(name==='native_tex_poll'){window.polled=true;return [];}
          if(name==='native_tex_update')return new Promise(resolve=>{window.reply=resolve;});
          if(name==='native_tex_render_pdf')return new Promise((_,reject)=>{window.failPDF=reject;});
          if(name!=='native_tex_close')throw Error(name);
        }},
      };
      const preview=installNativeTexPreview({host:document.querySelector('main'),before:null,
        getSnapshot:()=>({source,mainFile:'book.tex'}),isComposing:()=>false,isDocumentMode:()=>false,
        onCompileDiagnostics:({items,snapshot,build})=>reports.push({items,source:snapshot?.source,build})});
      window.change=value=>{source=value;return preview.refresh();};
      window.emit=event=>listener({payload:{sessionId:'doc',event}});
      window.diagnostics=(severity,message)=>emit({event:'Diagnostics',source:'background',items:[{severity,message}]});
      window.layout=(revision,state)=>emit({event:'LayoutUpdate',compile:{state},pages_changed:[],pages_total:0,
        versions:{source_revision:revision,layout_version:revision},convergence:{state:'Converged'}});
      document.querySelector('#native-tex-toggle').click();
    });
    await page.waitForFunction(()=>window.polled);
    const warnings=await page.evaluate(()=>{
      diagnostics('warning','Undefined reference');
      layout(1,'Ok');
      return reports;
    });
    assert.deepEqual(warnings,[{source:'original',items:[{severity:'warning',message:'Undefined reference'}],build:false}]);
    const awaiting=await page.evaluate(async()=>{
      await change('edited');
      diagnostics('error','stale');
      layout(1,'Failed');
      diagnostics('error','Undefined control sequence.');
      layout(2,'CompiledWithErrors');
      return reports.at(-1);
    });
    assert.deepEqual(awaiting.items,[]);
    await page.evaluate(()=>reply({sourceRevision:2}));
    const result=await page.evaluate(async()=>{
      diagnostics('error','stale again');
      layout(1,'Failed');
      const latest=reports.at(-1);
      emit({event:'ParagraphUpdate',versions:{source_revision:2},status:'error',
        diagnostics:[{severity:'error',message:'paragraph error',line:3,context:'l.3'}]});
      const paragraph=reports.at(-1);
      layout(2,'Ok');
      const clean=reports.at(-1);
      diagnostics('error','background pass: lualatex was killed (signal: 9 (SIGKILL))');
      layout(2,'Failed');
      const recovering=reports.at(-1);
      failPDF({code:'tooling',message:'Could not recover'});
      await new Promise(resolve=>setTimeout(resolve,0));
      const unrecovered=reports.at(-1);
      emit({event:'SessionFailure',failure:{code:'timeout',message:'Timed out',diagnosticTail:'log tail'}});
      const failed=reports.at(-1);
      document.querySelector('#native-tex-close').click();
      return {latest,paragraph,clean,recovering,unrecovered,failed,closed:reports.at(-1),reports};
    });
    assert.equal(result.latest.source,'edited');
    assert.equal(result.latest.items[0].message,'Undefined control sequence.');
    assert.ok(!JSON.stringify(result.reports).includes('stale'));
    assert.equal(result.paragraph.items[0].context,'l.3');
    assert.deepEqual(result.clean.items,[]);
    assert.deepEqual(result.recovering.items,[]);
    assert.match(result.unrecovered.items[0].message,/SIGKILL/);
    assert.equal(result.failed.build,true);
    assert.equal(result.failed.items[0].diagnosticTail,'log tail');
    assert.deepEqual(result.closed.items,[]);
    assert.deepEqual(errors,[]);
    console.log('Native compile diagnostics passed');
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
