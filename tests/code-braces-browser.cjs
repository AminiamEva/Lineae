const assert=require('node:assert/strict');

exports.rich=async page=>{
  const block=page.locator('.ProseMirror pre code').first();
  const select=async(from,to=from)=>page.locator('.ProseMirror').evaluate((dom,{from,to})=>{
    const editor=dom.editor;
    let start;
    editor.state.doc.descendants((node,pos)=>{
      if(start===undefined&&node.type.name==='codeBlock')start=pos+1;
    });
    editor.commands.setTextSelection({from:start+from,to:start+to});
    editor.view.focus();
  },{from,to});
  const original=await block.textContent();
  await select(0);
  assert.equal(await page.locator('.ProseMirror').evaluate(el=>{
    const view=el.editor.view,{from,to}=view.state.selection;
    return !!view.someProp('handleTextInput',handler=>handler(view,from,to,'{',
      ()=>view.state.tr.insertText('{',from,to).setMeta('composition',1)));
  }),false,'composition commit bypasses pairing');
  await select(0,original.length);
  await page.keyboard.type('{');
  assert.equal(await block.textContent(),'{'+original+'}');
  await page.keyboard.press('ControlOrMeta+z');
  assert.equal(await block.textContent(),original);
  await page.keyboard.press('ControlOrMeta+Shift+z');
  assert.equal(await block.textContent(),'{'+original+'}');
  await select(1,original.length+1);
  await page.keyboard.type('{');
  assert.equal(await block.textContent(),'{{'+original+'}}');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.type('}}');
  assert.equal(await block.textContent(),'{{'+original+'}}');
  await select(0,original.length+4);
  await page.keyboard.press('Backspace');
  await page.keyboard.type('{');
  assert.equal(await block.textContent(),'{}');
  await page.keyboard.press('Backspace');
  assert.equal(await block.textContent(),'');
  await page.locator('.ProseMirror').evaluate(el=>{
    const data=new DataTransfer();
    data.setData('text/plain','{');
    el.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));
  });
  assert.equal(await block.textContent(),'{','paste remains literal');
  await select(0,1);
  await page.keyboard.insertText(original);
  await select(0,original.length);
  await page.keyboard.press('Backspace');
  await page.keyboard.type('{');
  await page.keyboard.press('Enter');
  await page.keyboard.type('x');
  await page.keyboard.press('Enter');
  await page.keyboard.type('y');
  assert.equal(await block.textContent(),'{\n    x\n    y\n}');
  await select(0,(await block.textContent()).length);
  await page.keyboard.insertText(original);

};

exports.native=async page=>{
  await page.getByRole('button',{name:'Edit code block',exact:true}).click();
  const input=page.locator('.editor-dialog textarea');
  await input.fill('');
  assert.equal(await input.evaluate(el=>{
    const event=new KeyboardEvent('keydown',{key:'{',isComposing:true,bubbles:true,cancelable:true});
    el.dispatchEvent(event);
    return event.defaultPrevented;
  }),false,'IME keystrokes remain native');
  await page.keyboard.type('{');
  assert.equal(await input.inputValue(),'{}');
  assert.equal(await input.evaluate(el=>el.selectionStart),1);
  await page.keyboard.press('ControlOrMeta+z');
  assert.equal(await input.inputValue(),'');
  await page.keyboard.press('ControlOrMeta+Shift+z');
  assert.equal(await input.inputValue(),'{}');
  await input.evaluate(el=>el.setSelectionRange(1,1));
  await page.keyboard.press('Backspace');
  assert.equal(await input.inputValue(),'');
  await page.keyboard.type('{');
  await page.keyboard.press('Enter');
  await page.keyboard.type('x');
  await page.keyboard.press('Enter');
  await page.keyboard.type('y');
  assert.equal(await input.inputValue(),'{\n    x\n    y\n}');
  await page.keyboard.press('Enter');
  await page.keyboard.type('}');
  assert.equal(await input.inputValue(),'{\n    x\n    y\n    \n}');
  assert.equal(await input.evaluate(el=>el.selectionStart),(await input.inputValue()).length);
  await page.keyboard.press('Escape');
};
