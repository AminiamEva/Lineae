const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const {mkdtempSync,writeFileSync,readFileSync,rmSync}=require('node:fs');
const {join}=require('node:path');
const {tmpdir}=require('node:os');
const {chromium}=require('playwright');
const {createXeReferenceServer,openXeReference}=require('./xe-reference-page.cjs');

const first='Alpha office proof tracking.';
const second='Second sheet with a different baseline.';
const source=['\\documentclass{article}','\\pagestyle{empty}','\\AtBeginDocument{\\hrule height 0.4pt}','\\begin{document}',
  first,'','\\newpage',second,'\\end{document}',''].join('\n');

function reference(){
  const dir=mkdtempSync(join(tmpdir(),'lineae-layout-'));
  try{
    writeFileSync(join(dir,'main.tex'),source);
    execFileSync('xelatex',['-no-shell-escape','-halt-on-error','-interaction=batchmode','main.tex'],
      {cwd:dir,windowsHide:true,timeout:60000});
    return readFileSync(join(dir,'main.pdf')).toString('base64');
  }finally{rmSync(dir,{recursive:true,force:true});}
}

function bridge({bytes,source}){
  window.__LINEAE_DESKTOP_ENGINE_TOGGLE__=true;
  const host=window.layoutHost={calls:0,revision:0,allow:false};
  window.__TAURI__={core:{async invoke(command,args){
    if(command==='native_tex_open'||command==='native_tex_update'){
      host.calls++;
      if(command==='native_tex_open'&&!args.xeLayout)throw Error('Wrong engine');
      if(!host.allow)return null;
      if(args.source!==source||!Array.isArray(args.files))throw Error('Invalid snapshot');
      return {sessionId:'xe',sourceRevision:++host.revision};
    }
    if(command==='native_tex_render_pdf'){
      if(args.sourceRevision!==host.revision||args.sessionId!=='xe')throw Error('Wrong revision');
      if(host.hold)await new Promise(done=>{host.release=done;});
      return Uint8Array.from(atob(bytes),c=>c.charCodeAt(0));
    }
  }}};
}

(async()=>{
  const bytes=reference();
  const server=createXeReferenceServer();
  const browser=await chromium.launch(process.env.LINEAE_EDGE?{channel:'msedge'}:{});
  try{
    await new Promise(done=>server.listen(0,'127.0.0.1',done));
    const page=await browser.newPage({locale:'en-US'});
    const errors=[];
    page.on('pageerror',error=>errors.push(error.name));
    await page.addInitScript(bridge,{source,bytes});
    await openXeReference(page,'http://127.0.0.1:'+server.address().port);
    const body=page.locator('.ProseMirror').first();
    await page.locator('#file').setInputFiles({name:'main.tex',mimeType:'text/plain',buffer:Buffer.from(source)});
    await page.waitForFunction(text=>document.querySelector('.ProseMirror').editor.state.doc.textContent.includes(text),second);
    const layout=page.locator('.document-page[data-compiled-layout=xelatex]');
    const compile=()=>page.evaluate(()=>document.querySelector('#native-typeset').click());
    assert.equal(await page.evaluate(()=>layoutHost.calls),0);
    await compile();
    await page.waitForFunction(()=>layoutHost.calls===1&&!document.querySelector('#native-typeset').disabled);
    assert.equal(await layout.count(),0);
    await body.evaluate(el=>{
      window.layoutHost.allow=true;
      const editor=el.editor;
      editor.commands.setTextSelection(3);
      editor.view.focus();
      window.layoutHost.before=editor.state;
    });
    await compile();
    await layout.waitFor();
    assert.deepEqual(await body.evaluate(el=>{
      const {doc,selection}=layoutHost.before;
      const sheets=[...document.querySelectorAll('.document-sheets > *')];
      const line=el.querySelector('.compiled-run');
      return [doc===el.editor.state.doc,selection.eq(el.editor.state.selection),el.editor.view.hasFocus(),
        sheets.length,line.textContent.trim(),el.querySelectorAll('.compiled-fragment').length,
        el.querySelectorAll('canvas').length];
    }),[true,true,true,2,'Alpha',0,0]);
    const rule=layout.locator('.document-sheet canvas');
    assert.equal(await rule.count(),1);
    assert.ok(await rule.evaluate(canvas=>{
      const {width,height}=canvas;
      const pixels=canvas.getContext('2d').getImageData(0,0,width,height).data;
      return width>400&&height<=2&&pixels.some((v,i)=>i%4===3&&v>0&&v<255);
    }));
    await page.keyboard.press('Escape');
    assert.equal(await layout.count(),0);
    await compile();
    await layout.waitFor();
    const box=await body.locator('.compiled-run').filter({hasText:'Second'}).first().boundingBox();
    const sheet=await layout.locator('.document-sheet').nth(1).boundingBox();
    assert.ok(box.y>sheet.y&&box.y<sheet.y+sheet.height);
    const start=await body.locator('.compiled-run').filter({hasText:'Alpha'}).first().boundingBox();
    await page.mouse.click(start.x+.55*start.width,start.y+start.height/2);
    const selected=await body.evaluate(el=>el.editor.state.selection.head);
    assert.ok(selected>1&&selected<=6);
    await body.evaluate(el=>{el.editor.commands.setTextSelection(3);el.editor.view.focus()});
    await page.keyboard.type('Z');
    assert.equal(await layout.count(),0);
    const value=()=>body.evaluate(el=>el.editor.state.doc.textContent);
    const original=await page.evaluate(()=>layoutHost.before.doc.textContent);
    assert.equal(await value(),original.slice(0,2)+'Z'+original.slice(2));
    const mod=process.platform==='darwin'?'Meta':'Control';
    await page.keyboard.press(mod+'+z');
    assert.equal(await value(),original);
    await page.keyboard.press(mod+'+Shift+z');
    assert.equal(await value(),original.slice(0,2)+'Z'+original.slice(2));
    await page.keyboard.press(mod+'+z');
    await page.evaluate(()=>{layoutHost.hold=true;});
    await compile();
    await page.waitForFunction(()=>!!layoutHost.release);
    await page.keyboard.press('Enter');
    await page.evaluate(()=>layoutHost.release());
    await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
    assert.equal(await layout.count(),0);
    await page.keyboard.press(mod+'+z');
    assert.equal(await value(),original);
    await page.locator('[data-source-mode=source]').click();
    const reopened=await page.locator('.tex-code .cm-content').evaluate(el=>el.cmView.view.state.doc.toString());
    assert.equal(reopened,source);
    await page.locator('[data-source-mode=body]').click();
    assert.equal(await value(),original);
    assert.deepEqual(errors,[]);
    console.log('Verified XeLaTeX sheet placement, trust cancellation, selection, typing, history and stale replies.');
  }finally{await browser.close();server.close();}
})().catch(e=>{console.error(e.name,e.stack?.split('\n').filter(line=>line.includes('.cjs:')));process.exitCode=1;});
