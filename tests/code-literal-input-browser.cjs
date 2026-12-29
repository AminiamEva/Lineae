const assert=require('node:assert/strict');
const {chromium,webkit}=require('playwright');
const {createXeReferenceServer}=require('./xe-reference-page.cjs');
const server=createXeReferenceServer();

async function check(browserType,url){
  const browser=await browserType.launch();
  try{
    const page=await browser.newPage({locale:'en-US',viewport:{width:1600,height:1100}});
    page.setDefaultTimeout(6000);
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.addInitScript(require('./native-math/mock-bridge.cjs'));
    await page.goto(url+'/?native-workspace=1');
    const text='ab\ncd\nef';
    const source=['\\documentclass{article}','\\usepackage{listings}','\\begin{document}','Before','',
      '\\begin{lstlisting}[language=Python,caption={A, B}]',...text.split('\n'),'\\end{lstlisting}','','After','\\end{document}',''].join('\r\n');
    await page.locator('#file').setInputFiles({name:'example.tex',mimeType:'text/plain',buffer:Buffer.from(source)});
    await page.locator('.ProseMirror pre code').first().waitFor({state:'attached'});
    await page.evaluate(()=>{nativeProbe.collection=true;});
    await page.locator('#native-tex-toggle').click();
    const input=page.locator('.editor-dialog textarea');
    const press=key=>page.keyboard.press(key);
    const open=()=>page.getByRole('button',{name:'Edit code block',exact:true}).click();
    const snap=()=>input.evaluate(el=>[el.value,el.selectionStart,el.selectionEnd,el.selectionDirection]);
    await open();
    await input.evaluate(el=>el.setSelectionRange(1,6,'backward'));
    await press('ControlOrMeta+/');
    const changed='# ab\n# cd\nef';
    for(let i=0;i<2;i++){
      assert.deepEqual(await snap(),[changed,3,10,'backward']);
      await press('ControlOrMeta+z');
      assert.deepEqual(await snap(),[text,1,6,'backward']);
      await press('ControlOrMeta+Shift+z');
    }
    await press('ControlOrMeta+Enter');
    const expected=source.replace('ab\r\ncd\r\nef',changed.replaceAll('\n','\r\n'));
    const saved=value=>page.waitForFunction(value=>nativeProbe.source===value,value);
    await saved(expected);
    await press('ControlOrMeta+z');await saved(source);
    await press('ControlOrMeta+Shift+z');await saved(expected);
    for(const [body,start,end,key,after] of [
      ['# hello ()',9,9,'Backspace','# hello )'],
      ['# a "hello"',4,4,'"','# a ""hello"'],
      ['s = """\nif x:\n"""',13,13,'Enter','s = """\nif x:\n\n"""'],
      ['    if ready: # test',13,20,'Enter','    if ready:\n        '],
    ]){
      await open();await input.fill(body);
      await input.evaluate((el,[start,end])=>el.setSelectionRange(start,end,'backward'),[start,end]);
      await press(key);
      assert.equal(await input.inputValue(),after);
      await press('Escape');
      if(await input.isVisible())await press('Escape');
      await saved(expected);
    }
    assert.deepEqual(errors,[]);
    console.log('PASS '+browserType.name()+' code assistance, backward selection and CRLF undo/redo');
  }finally{await browser.close()}
}
(async()=>{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  for(const engine of [chromium,webkit])await check(engine,'http://127.0.0.1:'+server.address().port);
})().catch(error=>{console.error(error);process.exitCode=1}).finally(()=>server.close());
