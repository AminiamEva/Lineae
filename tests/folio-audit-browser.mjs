import {chromium} from 'playwright';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
import {test,before,after} from 'node:test';

let browser,page;
const errors=[];
const open=async source=>page.evaluate(source=>{
  folio.open({source,name:'sample.tex',assets:new Map()});
},source);
const read=()=>page.evaluate(()=>folio.model.source);
const select=(anchor,head=anchor)=>page.evaluate(sel=>folio.select(sel),{anchor,head});
before(async()=>{
  browser=await chromium.launch();
  page=await browser.newPage({viewport:{width:1300,height:880}});
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(3500);
  await page.goto(pathToFileURL('apps/web/folio/index.html').href+'?inspect');
  await page.waitForFunction(()=>window.folio?.layout);
  await page.evaluate(()=>document.fonts.ready);
});
after(async()=>{
  await browser?.close();
  assert.deepEqual(errors,[]);
});
test('B27 cancelling a resize restores the original bytes and history',async()=>{
  const source='\\includegraphics[width=0.4\\linewidth]{pic.png}';
  await open(source);
  await select(0,source.length);
  const handle=page.locator('#handle');
  const {x,y}=await handle.boundingBox();
  const preview=page.locator('#stack > div:not(#sheets) > canvas');
  const drag=async()=>{
    await page.mouse.move(x+4,y+4);
    await page.mouse.down();
    await page.mouse.move(x+53,y+4,{steps:3});
    // Only the transient image scales. Source, neighbours and undo remain
    // on the committed revision until pointerup.
    assert.ok(await preview.evaluate(el=>el.getBoundingClientRect().width>el.parentNode.getBoundingClientRect().width));
    assert.equal(await page.evaluate(()=>folio.cm.state.doc.toString()),source);
    assert.equal(await read(),source);
    assert.equal(await page.evaluate(()=>folio.model.undo.length),0);
  };
  await drag();
  await handle.dispatchEvent('pointercancel',{pointerId:1});
  await page.mouse.up();
  await page.evaluate(()=>new Promise(requestAnimationFrame));
  assert.equal(await preview.count(),0);
  assert.equal(await read(),source);
  assert.equal(await page.evaluate(()=>folio.cm.state.doc.toString()),source);
  assert.equal(await page.evaluate(()=>folio.model.undo.length),0);
  await drag();
  await page.mouse.up();
  assert.equal(await preview.count(),0);
  assert.notEqual(await read(),source);
  assert.equal(await page.evaluate(()=>folio.cm.state.doc.toString()),await read());
  assert.equal(await page.evaluate(()=>folio.model.undo.length),1);
  await page.keyboard.press('Control+z');
  assert.equal(await read(),source);
});
test('B28 after scrolling, table handles still hide when the pointer leaves',async()=>{
  await open('\\begin{tabular}{cc}A&B\\\\C&D\\end{tabular}');
  const tools=page.locator('#table-tools [data-action=row]');
  const over=()=>page.evaluate(()=>{
    const stack=document.getElementById('stack'),r=stack.getBoundingClientRect();
    const a=folio.layout.areas[0];
    stack.dispatchEvent(new PointerEvent('pointermove',{clientX:r.x+(a.x+2)*folio.scale,clientY:r.y+(a.y+2)*folio.scale}));
  });
  const leave=()=>page.locator('#stack').dispatchEvent('pointerleave');
  await over();await tools.waitFor();
  await leave();
  await page.locator('#paper').dispatchEvent('scroll');
  await tools.waitFor({state:'hidden'});
  await over();await tools.waitFor();
  await leave();await tools.waitFor({state:'hidden',timeout:800});
});
test('B09 inserting an image loads graphicx even if a comment names it first',async()=>{
  const src='\\documentclass{article}\n% \\usepackage{graphicx}\n\\begin{document}Hello\\end{document}';
  await open(src);await select(src.indexOf('Hello'));
  await page.locator('#upload').setInputFiles({name:'x.svg',mimeType:'image/svg+xml',
    buffer:Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="20"/>')});
  // Raw SVG cannot be passed to graphicx. A rejected import must not load
  // a package or create an undo entry.
  await page.locator('#message').filter({hasText:'PNG'}).waitFor();
  assert.equal(await read(),src);
  assert.equal(await page.evaluate(()=>folio.model.undo.length),0);
  const png=await page.evaluate(()=>document.createElement('canvas').toDataURL().split(',')[1]);
  await page.locator('#upload').setInputFiles({name:'x.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')});
  await page.waitForFunction(()=>folio.model.source.includes('{x.png}'));
  assert.ok((await read()).includes('\n\\usepackage{graphicx}\n\\begin{document}'));
  assert.ok((await read()).includes('% \\usepackage{graphicx}\n'));
  await page.keyboard.press('Control+z');
  assert.equal(await read(),src);
});
test('B29 deleting an inline picture does not turn prose into a control word',async()=>{
  const src='\\TeX\\includegraphics{x.png}abc';
  await open(src);await select(src.indexOf('\\includegraphics'),src.indexOf('abc'));
  await page.evaluate(()=>folio.action('remove'));
  assert.equal(await read(),'\\TeX{}abc');
  await page.keyboard.press('Control+z');assert.equal(await read(),src);
});
test('B30 settings preview survives returning slider to its initial value',async()=>{
  const src='\\documentclass{article}\n\\begin{document}Hello\\end{document}';
  await open(src);await select(src.indexOf('Hello'),src.indexOf('Hello')+5);
  await page.evaluate(()=>folio.action('settings'));
  await page.locator('#settings input[name=size]').evaluate(input=>{
    const v=input.value;input.value='11';input.dispatchEvent(new Event('input'));
    input.value=v;input.dispatchEvent(new Event('input'));
  });
  await page.locator('#settings button[value=apply]').click();
  await page.locator('#settings').waitFor({state:'detached'});
  assert.equal(await read(),src);
  assert.deepEqual(await page.evaluate(()=>folio.model.selection),{anchor:src.indexOf('Hello'),head:src.indexOf('Hello')+5});
});
test('B32 repeated Mod+J exits successive enclosing text groups',async()=>{
  const src=String.raw`a\textbf{\textit{word}}b`;
  await open(src);await select(src.indexOf('word')+1);
  await page.keyboard.press('Control+j');
  assert.equal(await page.evaluate(()=>folio.model.selection.head),src.indexOf('}}')+1);
  await page.keyboard.press('Control+j');
  assert.equal(await page.evaluate(()=>folio.model.selection.head),src.lastIndexOf('b'));
  await page.keyboard.insertText('X');
  assert.equal(await read(),src.slice(0,-1)+'Xb');
});
test('B33 Mod+Shift+J leaves all inline wrappers outside a container',async()=>{
  const src=String.raw`a\textbf{\textit{word}}b`;
  await open(src);await select(src.indexOf('word')+1);
  await page.keyboard.press('Control+Shift+j');
  assert.equal(await page.evaluate(()=>folio.model.selection.head),src.lastIndexOf('b'));
});
test('B34 hard break cannot corrupt a selected source insertion point in a protected command',async()=>{
  const src=String.raw`before\unknown{raw}after`;
  await open(src);
  await page.evaluate(()=>{
    folio.action('source');
    folio.cm.dispatch({selection:{anchor:folio.model.source.indexOf('unknown')+3}});
    folio.action('paper');
  });
  await page.keyboard.press('Shift+Enter');
  assert.equal(await read(),src);
});
test('B35 full paragraph down moves to a writable first table cell',async()=>{
  const src='First\n\n\\begin{tabular}{lr}\n  A&B\\\\\n\\end{tabular}';
  await open(src);await select(0,5);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.insertText('X');
  assert.equal(await read(),src.replace('A&B','XA&B'));
});
test('B36 removing a whole selected formula preserves the following inline math',async()=>{
  const src=String.raw`a$x$\(y\)b`;
  await open(src);await select(1,4);
  await page.keyboard.press('Delete');
  assert.equal(await read(),'a\\(y\\)b');
});
