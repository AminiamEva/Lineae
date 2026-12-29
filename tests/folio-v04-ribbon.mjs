// Run inside the real Lineae shell with tests/folio-desktop-browser.mjs --ribbon.
import assert from 'node:assert/strict';

export async function verifyRibbon({page,surface,button,input,native}){
  const key=page.keyboard;
  const frame=page.frame({url:/\/folio\/index\.html/});
  const read=()=>surface.locator('#source .cm-content').evaluate(el=>el.cmView.view.state.doc.toString());
  const ready=async()=>{
    if(native)await frame.waitForFunction(()=>document.querySelector('#typesetter').textContent==='LuaLaTeX',null,{timeout:100000});
  };
  const tab=name=>page.locator('[data-group="'+name+'"]').click();
  const command=name=>page.locator('header [data-source-action="'+name+'"]:visible').click();
  const undo=async expected=>{
    await tab('home');await command('↶');
    assert.equal(await read(),expected);
  };
  await key.type('Visible text');
  await ready();
  const base=await read();
  await key.press('Control+Shift+ArrowLeft');
  // Keep the platform clipboard untouched. A delayed paste belongs to
  // the selection at invocation, even if only the caret subsequently moves.
  await frame.evaluate(()=>{
    Object.defineProperty(navigator,'clipboard',{configurable:true,value:{
      writeText:async text=>{window.copied=text;},
      readText:()=>new Promise(resolve=>{window.completePaste=()=>resolve('obsolete');})
    }});
  });
  const home=name=>page.locator('header [data-en-title="'+name+'"]:visible').first().click();
  await home('Copy');
  assert.equal(await frame.evaluate(()=>window.copied),'text');
  await home('Paste');
  await frame.waitForFunction(()=>!!window.completePaste);
  await key.press('ArrowLeft');
  await frame.evaluate(()=>window.completePaste());
  assert.equal(await read(),base);
  await key.press('End');await key.press('Control+Shift+ArrowLeft');
  const size=page.locator('select[data-format-attribute=fontSize]:visible');
  await size.selectOption('14pt');
  assert.match(await read(),/\\fontsize\{14pt\}.*text\}/);
  await undo(base);
  await input.focus();await key.press('End');
  await tab('reference');
  await command('ref');
  await surface.locator('dialog input[name=key]').fill('fig:demo');
  await key.press('Enter');
  assert.ok((await read()).includes('\\ref{fig:demo}'));
  await undo(base);
  console.log('Host size picker, reference dialog and exact undo');
  await ready();await input.focus();await key.press('End');
  await tab('insert');
  const [chooser]=await Promise.all([page.waitForEvent('filechooser'),command('figure')]);
  const png=await page.evaluate(()=>{
    const c=document.createElement('canvas');c.width=140;c.height=44;
    c.getContext('2d').fillRect(0,0,c.width,c.height);
    return c.toDataURL().split(',')[1];
  });
  await chooser.setFiles({name:'ribbon.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')});
  await frame.waitForFunction(()=>document.querySelector('#source .cm-content').cmView.view.state.doc.toString().includes('ribbon.png'));
  await ready();
  const inserted=await read();
  const panel=page.locator('[data-group=image]');
  await panel.waitFor();
  const width=page.locator('input[aria-label=Width]:visible');
  assert.equal(await width.inputValue(),'0.48');
  await width.fill('0.42');
  const resized=inserted.replace('0.48\\textwidth','0.42\\textwidth');
  assert.notEqual(resized,inserted);
  assert.equal(await read(),resized);
  assert.equal(await button.getAttribute('aria-checked'),'true');
  await ready();
  await undo(inserted);
  await command('↷');
  assert.equal(await read(),resized);
  await input.focus();await key.press('Control+s');
  await page.waitForFunction(s=>window.saved===s,resized);
  await button.click();
  await page.locator('#folio-workspace').waitFor({state:'detached'});
  const rich=page.locator('#editor .ProseMirror').first();
  await rich.getByText('Visible text',{exact:false}).first().click();
  await panel.waitFor({state:'hidden'});
  assert.equal(await button.getAttribute('aria-checked'),'false');
  console.log('Image panel edits one source command; undo, redo, save and release passed');
}
