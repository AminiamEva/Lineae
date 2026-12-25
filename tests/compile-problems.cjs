const assert=require('node:assert/strict');
const installMockNativeTex=require('./native-math/mock-bridge.cjs');
const {revealToolbar}=require('./workspace-ui-helpers.cjs');

module.exports=async function(context,url){
  const page=await context.newPage();
  page.setDefaultTimeout(8000);
  await page.addInitScript(installMockNativeTex);
  const problems=page.locator('.tex-problems');
  const rows=problems.locator('.tex-problem[data-source=compiler]');
  const summary=page.locator('.document-status-problems');
  const selected=()=>page.evaluate(()=>getSelection().toString());
  async function start(){
    await page.locator('#native-tex-toggle').click();
    await page.waitForFunction(()=>document.querySelector('#native-tex-preview')?.dataset.state==='current');
  }
  async function send(items,state){
    await page.evaluate(({items,state})=>{
      const p=nativeProbe;
      const layout=p.layout();
      layout.compile={state};
      for(const event of [{event:'Diagnostics',source:'background',items},layout]){
        for(const listener of p.listeners)listener({payload:{sessionId:String(p.session),event}});
      }
    },{items,state});
  }
  const warning={severity:'warning',message:"Reference \x60unknown' on page 1 undefined on input line 3."};
  const error={severity:'error',file:'./main.tex',line:5,message:'Undefined control sequence.',context:'l.5 Before \\zzInvalid'};
  const items=[warning,{severity:'info',line:4,message:'Overfull \\hbox (243.16pt too wide) in paragraph at lines 4--5'},
    error,error,{severity:'warning',message:'There were undefined references.'}];
  try{
    await page.goto(url,{waitUntil:'networkidle'});
    const source=['\\documentclass{article}','\\begin{document}','Hello \\ref{unknown}','Wide paragraph','Before \\zzInvalid after','\\end{document}'].join('\r\n');
    await page.locator('input#file').setInputFiles({name:'article.tex',mimeType:'text/plain',buffer:Buffer.from(source)});
    await page.waitForFunction(()=>document.querySelector('.ProseMirror')?.textContent.includes('Hello'));
    await start();
    await send([warning,{severity:'info',message:'Rerun requested.'}],'Ok');
    await summary.waitFor({state:'hidden'});
    await page.locator('[data-source-mode=source]').click();
    await summary.locator('[data-severity=warning]').waitFor();
    await summary.locator('[data-severity=info]').waitFor();
    assert.ok(await problems.isHidden());
    await send(items,'CompiledWithErrors');
    await problems.waitFor();
    assert.equal(await rows.count(),3);
    assert.equal(await rows.first().getAttribute('data-severity'),'error');
    assert.ok(await problems.evaluate(node=>!node.contains(document.activeElement)));
    await problems.locator('.tex-problems-log-title').click();
    assert.match(await problems.locator('pre').innerText(),/l\.5 Before \\zzInvalid/);
    await problems.locator('.tex-problems-log-title').click();
    const filter=problems.locator('select');
    await filter.selectOption('badbox');
    assert.equal(await rows.count(),1);
    assert.match(await rows.innerText(),/4–5/);
    await filter.selectOption('');
    await rows.first().locator('.tex-problem-jump').click();
    await page.locator('.tex-code .tex-problem-range[data-severity=error]').first().waitFor();
    assert.equal(await selected(),'\\zzInvalid');
    await problems.locator('.tex-problem-next').click();
    assert.equal(await selected(),'Hello \\ref{unknown}');
    await problems.locator('.tex-problem-previous').click();
    assert.equal(await selected(),'\\zzInvalid');
    await page.keyboard.insertText('Fixed');
    await rows.first().waitFor({state:'detached'});
    await page.waitForFunction(()=>nativeProbe.source.includes('Before Fixed after'));
    assert.equal(await page.locator('.cm-tex-problems .tex-problem-dot[data-severity=error]').count(),0);
    assert.ok(await problems.locator('details').isHidden());

    await page.goto(url,{waitUntil:'networkidle'});
    await page.evaluate(async()=>{
      const root=await navigator.storage.getDirectory();
      const folder=await root.getDirectoryHandle('problem-test',{create:true});
      for(const [path,text] of [['main.tex','\\documentclass{article}\n\\begin{document}\n\\input{chapter}\n\\end{document}'],
        ['chapter.tex','Chapter\n\\zzInvalid\n']]){
        const writer=await (await folder.getFileHandle(path,{create:true})).createWritable();
        await writer.write(text);
        await writer.close();
      }
      window.showDirectoryPicker=async()=>folder;
    });
    await revealToolbar(page);
    await page.locator('[data-group=files]').click();
    await page.locator('#project-open').click();
    await page.locator('.project-file[data-path="main.tex"][aria-current=true]').waitFor();
    await start();
    await send([warning,{...error,file:'./chapter.tex',line:2,context:'l.2 \\zzInvalid'}],'CompiledWithErrors');
    await page.locator('[data-source-mode=source]').click();
    await problems.waitFor();
    await rows.last().locator('.tex-problem-jump').click();
    await rows.last().locator('.tex-problem-detail').waitFor();
    await page.locator('.project-file[data-path="main.tex"][aria-current=true]').waitFor();
    await rows.first().locator('.tex-problem-jump').click();
    await page.locator('.project-file[data-path="chapter.tex"][aria-current=true]').waitFor();
    await page.waitForFunction(()=>getSelection().toString()==='\\zzInvalid');
    await page.locator('.tex-code .tex-problem-range[data-severity=error]').first().waitFor();
    await page.evaluate(()=>{
      const event={event:'SessionFailure',failure:{code:'timeout',message:'rtex command timed out.',diagnosticTail:'process details'}};
      for(const listener of nativeProbe.listeners)listener({payload:{sessionId:String(nativeProbe.session),event}});
    });
    const failure=problems.locator('.tex-problem[data-severity=build]');
    await failure.locator('.tex-problem-jump').click();
    assert.match(await failure.locator('.tex-problem-detail').innerText(),/process details/);
    assert.doesNotMatch(await failure.locator('.tex-problem-location').innerText(),/Ln|chapter.tex/);
    await page.locator('#native-tex-close').click();
    await rows.first().waitFor({state:'detached'});
  }finally{await page.close();}
};
