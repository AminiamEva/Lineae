const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {createServer}=require('node:http');
const {readFile}=require('node:fs/promises');
const {resolve,extname,sep}=require('node:path');
const {chooseEngine}=require('./workspace-ui-helpers.cjs');
const body='def greet(name):\n    # 中文 😀\n    return "hello", 42';
const source=['\\documentclass{article}','\\usepackage{listings}','\\begin{document}',
  '\\begin{lstlisting}[language=Python]',body,'\\end{lstlisting}','\\end{document}',''].join('\n');
async function fixture(page,url){
  await page.goto(url);
  await page.locator('input#file').setInputFiles({name:'highlight.tex',mimeType:'text/plain',buffer:Buffer.from(source)});
  await page.locator('.ProseMirror pre code').waitFor({state:'attached'});
}
async function rich(context,url){
  const page=await context.newPage();
  try {
    await fixture(page,url);await chooseEngine(page,'xelatex');
    await page.locator('[data-source-mode=body]').click();
    const code=page.locator('.ProseMirror pre code');
    const keyword=code.locator('.code-token').filter({hasText:/^def$/});
    await keyword.waitFor();
    assert.equal(await code.textContent(),body);
    for(const [theme,color] of [['light','rgb(0, 0, 255)'],['dark','rgb(86, 156, 214)']]){
      await page.evaluate(theme=>{document.documentElement.dataset.theme=theme;document.documentElement.style.colorScheme=theme;},theme);
      assert.equal(await keyword.evaluate(el=>getComputedStyle(el).color),color);
    }
    await code.screenshot({path:'test-results/code-highlighting-rich.png'});
    // Selection transactions and decorations must never enter exported source/history.
    await code.click();
    await page.locator('.ProseMirror').evaluate(el=>{
      const editor=el.editor;let from;
      editor.state.doc.descendants((node,pos)=>{if(node.type.name==='codeBlock')from=pos+1;});
      editor.commands.setTextSelection(from+editor.state.doc.nodeAt(from-1).textContent.length);
    });
    await page.keyboard.type(' + 7');
    await code.locator('.code-token').filter({hasText:/^7$/}).waitFor();
    await page.keyboard.press('ControlOrMeta+z');
    assert.equal(await code.textContent(),body);
    await page.keyboard.press('ControlOrMeta+Shift+z');
    assert.equal(await code.textContent(),body+' + 7');
    await page.keyboard.press('ControlOrMeta+z');
    await page.locator('[data-source-mode=source]').click();
    assert.equal((await page.locator('.tex-code .cm-content').evaluate(el=>el.cmView.view.state.doc.toString())).trimEnd(),source.trimEnd());
    await page.locator('[data-source-mode=body]').click();
    // Reclassify without changing the code, then undo the language change.
    await page.locator('.ProseMirror').evaluate(el=>{
      const editor=el.editor;let pos;
      editor.state.doc.descendants((node,p)=>{if(node.type.name==='codeBlock')pos=p;});
      editor.view.dispatch(editor.state.tr.setNodeMarkup(pos,undefined,{...editor.state.doc.nodeAt(pos).attrs,language:'unknown'}));
    });
    assert.equal(await code.locator('.code-token').count(),0);
    await page.keyboard.press('ControlOrMeta+z');await keyword.waitFor();
    console.log('PASS rich code highlighting, light/dark, editing, history, language changes and source preservation');
  }finally{await page.close();}
}
async function native(browser,url){
  const page=await browser.newPage({locale:'en-US',viewport:{width:1600,height:1100}});
  try {
    await page.addInitScript(require('./native-math/mock-bridge.cjs'));
    await fixture(page,url+'/?native-workspace=1');
    await page.evaluate(()=>{nativeProbe.collection=true;});
    await page.locator('#native-tex-toggle').click();
    await page.getByRole('button',{name:'Edit code block',exact:true}).click();
    const input=page.locator('.editor-dialog textarea');
    const paint=page.locator('.code-input pre');
    await paint.locator('.code-token').filter({hasText:/^def$/}).waitFor();
    assert.equal(await input.inputValue(),body);
    assert.equal(await input.evaluate(el=>getComputedStyle(el).backgroundColor),'rgba(0, 0, 0, 0)','textarea must not obscure the highlighted paint layer');
    assert.equal(await paint.getAttribute('aria-hidden'),'true');
    const replacement='def 中文():\n    return "<img src=x onerror=alert(1)>"\n'+Array.from({length:30},(_,i)=>`# line ${i} `+'x'.repeat(150)).join('\n');
    await input.fill(replacement);
    assert.equal(await paint.textContent(),replacement+'\n');
    assert.equal(await paint.locator('img').count(),0);
    await input.evaluate(el=>{el.scrollTop=150;el.scrollLeft=100;el.dispatchEvent(new Event('scroll'));});
    assert.deepEqual(await input.evaluate(el=>[el.scrollTop,el.scrollLeft]),await paint.evaluate(el=>[el.scrollTop,el.scrollLeft]));
    await input.fill(body);
    await page.evaluate(()=>{document.documentElement.dataset.theme='dark';document.documentElement.style.colorScheme='dark';});
    assert.equal(await paint.locator('.code-token').filter({hasText:/^def$/}).evaluate(el=>getComputedStyle(el).color),'rgb(86, 156, 214)');
    await input.evaluate(el=>{el.scrollTop=0;el.scrollLeft=0;el.dispatchEvent(new Event('scroll'));});
    await page.locator('.editor-dialog').screenshot({path:'test-results/code-highlighting-dialog.png'});
    await page.locator('.editor-dialog button[type=submit]').click();
    // Existing native tests exercise brace typing, undo, redo and exact .tex writeback.
    console.log('PASS native dialog highlighting, escaped content and scroll alignment');
  }finally{await page.close();}
}
exports.rich=rich;exports.native=native;
if(require.main===module)(async()=>{
  const root=resolve('apps/web');
  const server=createServer(async(req,res)=>{
    const path=resolve(root,'.'+new URL(req.url,'http://localhost').pathname.replace(/\/$/,'/index.html'));
    if(!path.startsWith(root+sep)){res.writeHead(403).end();return;}
    try{res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml'})[extname(path)]??'application/octet-stream');res.end(await readFile(path));}catch{res.writeHead(404).end();}
  });
  await new Promise(done=>server.listen(0,'127.0.0.1',done));
  const browser=await chromium.launch({headless:true});
  try{
    const context=await browser.newContext({locale:'en-US',viewport:{width:1280,height:1400}});
    const url='http://127.0.0.1:'+server.address().port;
    await rich(context,url);await native(browser,url);
    await require('./code-listing-browser.cjs').rich(context,url);
    await require('./code-listing-browser.cjs').native(browser,url);
    console.log('PASS existing listing and brace regression checks');
  }finally{await browser.close();server.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
