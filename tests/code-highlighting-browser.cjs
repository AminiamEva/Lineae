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
async function assistanceSetting(page,enabled){
  await page.locator('#settings-open').click();
  const checkbox=page.locator('[data-settings-group=editing] [data-setting="editing.codeBlockAssistance"]');
  assert.equal(await checkbox.getAttribute('aria-label'),'Code block editing assistance');
  assert.equal(await checkbox.isChecked(),!enabled);
  await checkbox.setChecked(enabled);
  await page.locator('#settings-apply').click();
  assert.equal(await checkbox.isChecked(),enabled);
  assert.ok((await page.locator('[data-settings-yaml]').inputValue()).includes('codeBlockAssistance: '+enabled));
  await page.locator('#settings-close').click();
}

async function plainEditing(page,field,dialog=false){
  if(dialog)await field.evaluate(el=>el.setSelectionRange(el.value.length,el.value.length));
  else await field.evaluate(el=>{
    const editor=el.closest('.ProseMirror').editor;
    editor.state.doc.descendants((node,pos)=>{
      if(node.type.name==='codeBlock')editor.commands.setTextSelection(pos+1+node.content.size);
    });
    editor.view.focus();
  });
  const text=()=>dialog?field.inputValue():field.textContent();
  await page.keyboard.press('Enter');
  await page.keyboard.type('pri');
  await page.keyboard.press('Control+Space');
  assert.equal(await page.locator('.code-assist').count(),0);
  await page.keyboard.type('([{"');
  assert.equal(await text(),body+'\npri([{"');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Backspace');
  assert.equal(await text(),body+'\npri([{"\n   ');
  assert.equal(await page.evaluate(()=>CSS.highlights?.has('lineae-code-pair')??false),false);
  assert.ok(await field.evaluate(el=>(el.closest('.code-input')??el).querySelectorAll('.code-token').length));
}
// Exercise the same keys in the document and the native preview's dialog.
async function editingKeys(page,field,dialog=false){
  const text=()=>dialog?field.inputValue():field.textContent();
  const select=(anchor,head=anchor)=>field.evaluate((el,{anchor,head})=>{
    if(el.tagName==='TEXTAREA'){
      el.focus();
      el.setSelectionRange(Math.min(anchor,head),Math.max(anchor,head),anchor>head?'backward':'forward');
      return;
    }
    const editor=el.closest('.ProseMirror').editor;
    let start;
    editor.state.doc.descendants((node,pos)=>{if(node.type.name==='codeBlock')start=pos+1;});
    editor.commands.setTextSelection(start);
    const {state,view}=editor;
    view.dispatch(state.tr.setSelection(state.selection.constructor.create(state.doc,start+anchor,start+head)));
    view.focus();
  },{anchor,head});
  if(dialog){
    await select(0);
    await page.keyboard.press('Shift+Tab');
    assert.ok(await page.locator('.editor-dialog button[type=button]').evaluate(el=>el===document.activeElement));
    assert.equal(await text(),body);
  }
  const lastLine=body.lastIndexOf('\n')+1;
  await select(lastLine,0);
  await page.keyboard.press('Tab');
  const indented='    '+body.replace('\n','\n    ');
  assert.equal(await text(),indented,'Tab indents full lines without replacing the selection or touching the next line');
  assert.equal(await field.evaluate(el=>{
    if(el.tagName==='TEXTAREA')return el.selectionDirection==='backward';
    const {anchor,head}=el.closest('.ProseMirror').editor.state.selection;
    return anchor>head;
  }),true);
  await page.keyboard.press('Shift+Tab');
  assert.equal(await text(),body);
  await page.keyboard.press('ControlOrMeta+/');
  const commented='# '+body.replace('    #','    # #');
  assert.equal(await text(),commented);
  await page.keyboard.press('ControlOrMeta+z');
  assert.equal(await text(),body);
  await page.keyboard.press('ControlOrMeta+Shift+z');
  assert.equal(await text(),commented);
  await select(0,commented.lastIndexOf('\n')+1);
  await page.keyboard.press('ControlOrMeta+/');
  assert.equal(await text(),body);
  await select(body.indexOf('\n'));
  await page.keyboard.press('Enter');
  assert.equal(await text(),body.replace('\n','\n    \n'));
  await page.keyboard.press('Backspace');
  assert.equal(await text(),body.replace('\n','\n\n'));
  await page.keyboard.press('Backspace');
  assert.equal(await text(),body);

  const options=page.locator('.code-options [role=option]');
  const signature=page.locator('.code-signature');
  const active=page.locator('.code-options [aria-selected=true]');
  const press=key=>page.keyboard.press(key);
  const type=value=>page.keyboard.type(value);
  const line=body+'\n    ';
  await select(body.length);
  await press('Enter');
  await type('pri');
  await active.waitFor({timeout:2500});
  assert.match(await active.textContent(),/print\(/);
  await press('Escape');
  assert.equal(await options.count(),0);
  assert.equal(await text(),line+'pri','Escape dismisses suggestions without closing the dialog');
  await press('Control+Space');
  await active.waitFor({timeout:2500});
  await press('Tab');
  assert.equal(await text(),line+'print()');
  assert.match(await signature.textContent(),/print\(\*objects/);
  await press('ControlOrMeta+z');
  assert.equal(await text(),line+'pri','completion undoes in one step');
  await press('ControlOrMeta+Shift+z');
  assert.equal(await text(),line+'print()');
  await select(line.length+6);
  await type('[');
  assert.equal(await text(),line+'print([])');
  await page.waitForFunction(()=>!CSS.highlights||CSS.highlights.get('lineae-code-pair')?.size===2,null,{timeout:2500});
  await press('Backspace');
  assert.equal(await text(),line+'print()');
  await type('["pri');
  assert.equal(await options.count(),0,'no suggestions in strings');
  await type('"])');
  assert.equal(await text(),line+'print(["pri"])');
  await press('Enter');
  await type('gr');
  assert.match(await active.textContent(),/greet\(name\)/);
  await press('Enter');
  assert.ok((await text()).endsWith('greet()'));
  await type(')');
  await press('Enter');
  await type('for');
  await press('Tab');
  assert.ok((await text()).endsWith('for item in items:\n        pass'));
  await type('num');await press('Tab');await type('values');await press('Tab');
  await type('print(num)');
  assert.ok((await text()).endsWith('for num in values:\n        print(num)'));
  await press('Enter');
  await type('data = []');await press('Enter');await type('data.');
  assert.ok(await options.count()>3);
  assert.match(await active.textContent(),/append/);
  await press('ArrowDown');assert.match(await active.textContent(),/extend/);
  await press('ArrowUp');
  await options.first().click();
  assert.ok((await text()).endsWith('data.append()'));
  await select(body.length,(await text()).length);
  await press('Backspace');
  assert.equal(await text(),body);
  console.log('PASS '+(dialog?'dialog':'rich')+' pairing, completions, signatures, local symbols, snippet fields and pointer selection');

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
    await editingKeys(page,code);
    await page.locator('[data-source-mode=source]').click();
    assert.equal((await page.locator('.tex-code .cm-content').evaluate(el=>el.cmView.view.state.doc.toString())).trimEnd(),source.trimEnd());
    await page.locator('[data-source-mode=body]').click();
    await assistanceSetting(page,false);
    assert.equal(await code.textContent(),body);
    await plainEditing(page,code);
    await fixture(page,url);
    await page.locator('[data-source-mode=body]').click();
    await keyword.waitFor();
    await plainEditing(page,code);
    await assistanceSetting(page,true);
    await page.locator('.ProseMirror').evaluate(el=>el.editor.view.focus());
    await page.keyboard.type('(');
    assert.ok((await code.textContent()).includes('()'),'assistance is restored without a reload');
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
    const editButton=page.getByRole('button',{name:'Edit code block',exact:true});
    const input=page.locator('.editor-dialog textarea');
    await assistanceSetting(page,false);
    await editButton.click();
    await page.locator('.code-input .code-token').first().waitFor();
    await plainEditing(page,input,true);
    await page.keyboard.press('Escape');
    await assistanceSetting(page,true);
    await editButton.click();
    const paint=page.locator('.code-input pre');
    await paint.locator('.code-token').filter({hasText:/^def$/}).waitFor();
    assert.equal(await input.inputValue(),body);
    assert.equal(await input.evaluate(el=>getComputedStyle(el).backgroundColor),'rgba(0, 0, 0, 0)','textarea must not obscure the highlighted paint layer');
    assert.equal(await paint.getAttribute('aria-hidden'),'true');
    await editingKeys(page,input,true);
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
