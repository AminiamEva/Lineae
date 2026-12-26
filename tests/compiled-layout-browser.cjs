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

function reference(tex=source,png){
  const dir=mkdtempSync(join(tmpdir(),'lineae-layout-'));
  try{
    writeFileSync(join(dir,'main.tex'),tex);
    if(png)writeFileSync(join(dir,'plot.png'),png);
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

async function checkFormulaViews(browser,url){
  const tex=['\\documentclass{article}','\\newtheorem{claim}{Claim}','\\begin{document}',
    '\\begin{claim}',first,'The first expression is $x$ and the second expression is $y$.',
    '\\end{claim}','\\end{document}',''].join('\n');
  const page=await browser.newPage({locale:'en-US'});
  try{
    await page.addInitScript(bridge,{source:tex,bytes:reference(tex)});
    await openXeReference(page,url);
    await page.locator('#file').setInputFiles({name:'main.tex',mimeType:'text/plain',buffer:Buffer.from(tex)});
    const fields=page.locator('.ProseMirror section[data-theorem] math-field');
    await fields.nth(1).waitFor();
    await fields.evaluateAll(nodes=>{
      window.originalFields=new Set(nodes);
      layoutHost.allow=true;
      document.querySelector('#native-typeset').click();
    });
    await page.locator('[data-compiled-layout=xelatex] .compiled-run').first().waitFor();
    assert.ok(await fields.evaluateAll(nodes=>nodes.every(node=>originalFields.has(node))),
      'compiled fragments do not mount new hidden formula editors');
    await page.evaluate(()=>document.querySelector('#native-typeset').click());
    await fields.nth(1).waitFor();
    assert.deepEqual(await fields.evaluateAll(nodes=>nodes.map(node=>node.value)),['x','y']);
    const heading=page.locator('.ProseMirror section[data-theorem]').first();
    assert.match(await heading.getAttribute('data-theorem-heading'),/Claim 1/);
    await fields.first().click();
    assert.ok(await fields.first().evaluate(field=>field.matches(':focus-within')));
  }finally{await page.close();}
}

async function checkVectorEdges(browser,url){
  const tex=['\\documentclass{article}','\\usepackage{tikz}','\\pagestyle{empty}',
    '\\AtBeginDocument{\\noindent\\begin{tikzpicture}',
    '\\draw[line width=1.3pt,teal] (0,0) .. controls (1,4) and (3,-2) .. (5,1);',
    '\\begin{scope}[transparency group,opacity=0.7]',
    '\\fill[blue!45!red] (2,1) circle (0.62);\\end{scope}\\end{tikzpicture}\\par}',
    '\\begin{document}',first,'\\end{document}',''].join('\n');
  const bytes=reference(tex);
  for(const deviceScaleFactor of [1,2]){
    const page=await browser.newPage({locale:'en-US',deviceScaleFactor});
    try{
      await page.addInitScript(bridge,{source:tex,bytes});
      await openXeReference(page,url);
      await page.locator('#file').setInputFiles({name:'main.tex',mimeType:'text/plain',buffer:Buffer.from(tex)});
      await page.waitForFunction(text=>document.querySelector('.ProseMirror').editor.state.doc.textContent.includes(text),first);
      await page.evaluate(()=>{layoutHost.allow=true;document.querySelector('#native-typeset').click();});
      await page.locator('[data-compiled-layout=xelatex] .document-sheet canvas').first().waitFor();
      const result=await page.evaluate(async bytes=>{
        const pdf=await import('/vendor/pdfjs/legacy/build/pdf.mjs');
        pdf.GlobalWorkerOptions.workerSrc='/vendor/pdfjs/legacy/build/pdf.worker.mjs';
        const task=pdf.getDocument({data:Uint8Array.from(atob(bytes),c=>c.charCodeAt(0)),isEvalSupported:false});
        try{
          const p=await (await task.promise).getPage(1);
          const viewport=p.getViewport({scale:devicePixelRatio*96/72});
          const width=Math.ceil(viewport.width),height=Math.ceil(viewport.height);
          const sheet=document.querySelector('.document-sheet'),origin=sheet.getBoundingClientRect();
          const actual=new Uint8ClampedArray(width*height*4);
          for(const strip of sheet.querySelectorAll('canvas')){
            const rect=strip.getBoundingClientRect();
            const x=Math.round((rect.x-origin.x)*devicePixelRatio),y=Math.round((rect.y-origin.y)*devicePixelRatio);
            const row=strip.width*4;
            const {data}=strip.getContext('2d').getImageData(0,0,strip.width,strip.height);
            for(let i=0;i<strip.height;i++)actual.set(data.subarray(i*row,(i+1)*row),4*((y+i)*width+x));
          }
          const ctx=new OffscreenCanvas(width,height).getContext('2d',{willReadFrequently:true});
          ctx.fillText=()=>{}; // Editable glyphs live in the DOM.
          await p.render({canvasContext:ctx,viewport,background:'rgba(0,0,0,0)',intent:'print',annotationMode:0}).promise;
          const {data}=ctx.getImageData(0,0,width,height);
          return {edges:data.some((v,i)=>i%4===3&&v>0&&v<255),equal:data.every((v,i)=>v===actual[i])};
        }finally{await task.destroy();}
      },bytes);
      assert.deepEqual(result,{edges:true,equal:true});
    }finally{await page.close();}
  }
}

async function checkWrappedImage(browser,url){
  const page=await browser.newPage({locale:'en-US',deviceScaleFactor:1});
  try{
    // The PDF renderer downsamples twice before painting this 96 bp image.
    const png=Buffer.from(await page.evaluate(()=>{
      const canvas=document.createElement('canvas');
      canvas.width=768;canvas.height=384;
      const ctx=canvas.getContext('2d');
      ctx.fillStyle='#007070';ctx.fillRect(0,0,768,384);
      ctx.fillStyle='#ffd050';ctx.fillRect(41,31,117,68);
      return canvas.toDataURL().split(',')[1];
    }),'base64');
    const tex=['\\documentclass{article}','\\usepackage{wrapfig,graphicx}','\\pagestyle{empty}',
      '\\begin{document}','\\begin{wrapfigure}{r}{96bp}',
      '\\includegraphics[width=96bp]{plot.png}','\\end{wrapfigure}',
      first+' '+Array(14).fill(second).join(' '),'\\end{document}',''].join('\n');
    await page.addInitScript(bridge,{source:tex,bytes:reference(tex,png)});
    await openXeReference(page,url);
    await page.evaluate(async({tex,png})=>{
      const root=await navigator.storage.getDirectory();
      const folder=await root.getDirectoryHandle('wrapped',{create:true});
      for(const [path,bytes] of [['main.tex',tex],['plot.png',Uint8Array.from(atob(png),c=>c.charCodeAt(0))]]){
        const handle=await folder.getFileHandle(path,{create:true});
        const file=await handle.createWritable();
        await file.write(bytes);
        await file.close();
      }
      window.showDirectoryPicker=async()=>folder;
      document.querySelector('#project-open').click();
    },{tex,png:png.toString('base64')});
    const figure=page.locator('.ProseMirror [data-wrap=true]');
    await page.waitForFunction(()=>document.querySelector('[data-wrap=true] img')?.naturalWidth===768);
    const compile=async()=>{
      await page.evaluate(()=>{layoutHost.allow=true;document.querySelector('#native-typeset').click();});
      await page.waitForFunction(()=>!document.querySelector('#native-typeset').disabled);
      assert.equal(await page.locator('[data-compiled-layout=xelatex]').count(),1);
    };
    await compile();
    const image=figure.locator('img');
    assert.equal(await page.locator('.compiled-image img').count(),1);
    const original=await image.getAttribute('src');
    assert.deepEqual(await image.evaluate(async img=>{
      await img.decode();
      return [img.currentSrc!==img.src,img.naturalWidth,img.naturalHeight];
    }),[true,128,64]);
    const box=await image.boundingBox();
    assert.ok(Math.abs(box.width-128)<.03&&Math.abs(box.height-64)<.03);
    assert.equal(await page.locator('.document-sheet canvas').count(),0);
    // Identical dimensions alone must not give a different bitmap this position.
    await page.evaluate(()=>document.querySelector('#native-typeset').click());
    assert.deepEqual(await image.evaluate(async img=>{
      await img.decode();
      return [img.currentSrc,img.hasAttribute('srcset'),img.naturalWidth];
    }),[original,false,768]);
    await image.evaluate(async img=>{
      const other=document.createElement('canvas');
      other.width=768;other.height=384;
      img.src=other.toDataURL();
      await img.decode();
    });
    await compile();
    assert.equal(await page.locator('.compiled-image img').count(),0);
    assert.equal(await page.locator('.document-sheet canvas').count(),1);
  }finally{await page.close();}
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
    await checkFormulaViews(browser,'http://127.0.0.1:'+server.address().port);
    await checkVectorEdges(browser,'http://127.0.0.1:'+server.address().port);
    await checkWrappedImage(browser,'http://127.0.0.1:'+server.address().port);
    console.log('Verified XeLaTeX sheet placement, trust cancellation, selection, typing, history and stale replies.');
  }finally{await browser.close();server.close();}
})().catch(e=>{console.error(e.name,e.stack?.split('\n').filter(line=>line.includes('.cjs:')));process.exitCode=1;});
