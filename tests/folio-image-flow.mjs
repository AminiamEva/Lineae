// LINEAE_RTEX_PATH=... node tests/folio-image-flow.mjs
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {launchFolio} from '../scripts/folio-native.mjs';
import {source as initial} from '../apps/web/folio/sample.mjs';
import {openFiles} from '../apps/web/folio/files.mjs';

const image='\\includegraphics[width=1cm]{plot.png}';
const source=['\\documentclass{article}','\\usepackage{graphicx,wrapfig}','\\begin{document}',
  'Before $x^2$ '+image+' near '+image+' after.','',
  '\\begin{wrapfigure}{l}{2cm}\\centering'+image+'\\caption{Simple}\\end{wrapfigure}',
  'An ordinary sentence following an image. '+'Word '.repeat(25),'','Tail text.','\\end{document}'].join('\r\n');
const plot=await readFile('apps/web/assets/brand/lineae-logo.png');
const {page,close}=await launchFolio({headless:true,inspect:true,trust:doc=>[initial,source].includes(doc.source)});
const errors=[];
page.on('pageerror',e=>errors.push(e.message));
const read=()=>page.evaluate(()=>folio.model.source);
const selection=()=>page.evaluate(()=>folio.model.selection);
const expectText=async expected=>{
  await page.waitForFunction(expected=>folio.model.source===expected,expected,{timeout:3500})
    .catch(async e=>{assert.equal(await read(),expected);throw e;});
};
const ready=async()=>{
  await page.waitForFunction(()=>window.folio?.layout?.phase==='converged'&&folio.layout.revision===folio.model.revision,
    null,{timeout:60000});
  assert.deepEqual(errors,[]);
};
const point=at=>page.evaluate(at=>{
  const cell=folio.layout.lines.flatMap(l=>l.cells).find(c=>c.from===at);
  if(!cell)throw Error('Unmapped source at '+at);
  const paper=document.querySelector('#paper');
  paper.scrollTop=cell.y*folio.scale-paper.clientHeight/2;
  const bounds=document.querySelector('#stack').getBoundingClientRect();
  return [bounds.left+(cell.x+(cell.atom?.type==='image'?.5:.15)*cell.width)*folio.scale,
    bounds.top+(cell.y+.5*cell.height)*folio.scale];
},at);
const click=async at=>page.mouse.click(...await point(at));
const undo=async(expected)=>{
  await page.keyboard.press('Control+z');
  await expectText(expected);
  await ready();
};
try{
  await page.context().grantPermissions(['clipboard-read','clipboard-write']);
  await ready();
  await page.evaluate(({source,bytes})=>{
    const file=new File([new Uint8Array(bytes)],'plot.png',{type:'image/png'});
    folio.open({name:'figure-test.tex',source,assets:new Map([['plot.png',file]])});
    folio.action('paper');
  },{source,bytes:[...plot]});
  await ready();
  const second=source.indexOf(image,source.indexOf(image)+image.length);
  await click(second);
  assert.deepEqual(await selection(),{anchor:second,head:second+image.length});
  await page.keyboard.press('Control+c');
  assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),image);
  await page.keyboard.press('Control+v');
  const doubled=source.slice(0,second)+image+source.slice(second);
  await expectText(doubled);
  await ready();
  assert.deepEqual(await selection(),{anchor:second+image.length,head:second+2*image.length});
  await page.keyboard.press('Delete');
  await expectText(source);
  await ready();
  await page.keyboard.type('Q');
  await expectText(source.replace(' after.','Q after.'));
  await undo(source);
  await undo(doubled);
  await undo(source);

  const wrap=source.indexOf('\\begin{wrapfigure}');
  await click(wrap);
  assert.equal((await selection()).anchor,wrap);
  await page.mouse.click(...await point(wrap),{button:'right'});
  await page.getByRole('menuitem',{name:'Delete image'}).click();
  assert.ok(!(await read()).includes('\\begin{wrapfigure}'));
  await page.keyboard.type('Keep');
  assert.match(await read(),/Keep\s+An ordinary/);
  await page.keyboard.press('Control+z');
  await undo(source);
  await click(source.indexOf('Tail'));
  assert.equal((await selection()).anchor,source.indexOf('Tail'));
  // Use a real clipboard PNG. The ribbon invokes the asynchronous reader.
  await page.evaluate(async bytes=>{
    const blob=new Blob([new Uint8Array(bytes)],{type:'image/png'});
    await navigator.clipboard.write([new ClipboardItem({'image/png':blob})]);
    await folio.action('paste');
  },[...plot]);
  assert.match(await read(),/\\includegraphics\[width=0\.6\\linewidth\]\{image\.png\}/);
  await ready();
  await undo(source);
  const [x,y]=await point(source.indexOf('Tail'));
  await page.evaluate(({x,y,bytes})=>{
    const dt=new DataTransfer();
    for(let i=0;i<2;i++)dt.items.add(new File([new Uint8Array(bytes)],'dropped.png',{type:'image/png'}));
    document.elementFromPoint(x,y).dispatchEvent(new DragEvent('drop',{dataTransfer:dt,clientX:x,clientY:y,
      bubbles:true,cancelable:true}));
  },{x,y,bytes:[...plot]});
  await page.waitForFunction(()=>folio.model.source.includes('dropped-2.png'));
  assert.match(await read(),/\\includegraphics\[width=0\.6\\linewidth\]\{dropped\.png\}\s+\\includegraphics\[width=0\.6\\linewidth\]\{dropped-2\.png\}\s+Tail/);
  await ready();
  await undo(source);
  await click(source.indexOf('Tail'));
  const graphic=await page.evaluate(async()=>{
    const canvas=document.createElement('canvas');
    canvas.width=12;canvas.height=9;
    canvas.getContext('2d').fillRect(2,1,5,4);
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/webp'));
    const dt=new DataTransfer();
    dt.items.add(new File([blob],'sample.webp',{type:blob.type}));
    document.getElementById('input').dispatchEvent(new ClipboardEvent('paste',{clipboardData:dt,bubbles:true,cancelable:true}));
    return [...new Uint8Array(await blob.arrayBuffer())];
  });
  await page.waitForFunction(()=>folio.model.source.includes('sample.png')||!document.querySelector('#message').hidden);
  assert.match(await read(),/\\includegraphics\[width=0\.6\\linewidth\]\{sample\.png\}/,await page.locator('#message').innerText());
  await ready();
  const [download]=await Promise.all([page.waitForEvent('download'),page.keyboard.press('Control+s')]);
  const archive=await openFiles([new File([await readFile(await download.path())],'out.zip')]);
  assert.equal(archive.source,await read());
  assert.deepEqual([...new Uint8Array(await archive.assets.get('sample.webp').arrayBuffer())],graphic);
  assert.equal(archive.assets.get('sample.png').type,'image/png');
  assert.ok(!archive.assets.has('dropped.png'));
  await undo(source);
  // A two-frame GIF in a mixed batch must not be reduced to its first
  // frame or leave the preceding item in the document.
  const frame='21f904000a0000002c0000000001000100000202440100';
  const animated=Buffer.from('47494638396101000100800000000000ffffff'+frame+frame+'3b','hex');
  await page.evaluate(({bytes,animated})=>{
    const dt=new DataTransfer();
    dt.items.add(new File([new Uint8Array(bytes)],'unused.png',{type:'image/png'}));
    dt.items.add(new File([new Uint8Array(animated)],'motion.gif',{type:'image/gif'}));
    document.getElementById('input').dispatchEvent(new ClipboardEvent('paste',{clipboardData:dt,bubbles:true,cancelable:true}));
  },{bytes:[...plot],animated:[...animated]});
  await page.locator('#message').filter({hasText:/animation|动画/}).waitFor({timeout:5000});
  assert.equal(await read(),source);
  // A delayed file chooser cannot act on another selection, even if the
  // new selection points at a visually identical graphic.
  await click(second);
  const [picker]=await Promise.all([page.waitForEvent('filechooser'),page.evaluate(()=>folio.action('replace'))]);
  await click(source.indexOf(image));
  await picker.setFiles({name:'stale.png',mimeType:'image/png',buffer:plot});
  assert.equal(await read(),source);
  await click(second);
  const [replace]=await Promise.all([page.waitForEvent('filechooser'),page.evaluate(()=>folio.action('replace'))]);
  await replace.setFiles({name:'plot.png',mimeType:'image/png',buffer:plot});
  await expectText(source.slice(0,second)+source.slice(second).replace('plot.png','plot-2.png'));
  await ready();
  await undo(source);
  assert.deepEqual(errors,[]);
  console.log('Native Lua inline picture, wrap, clipboard, drag/drop, deletion, history and stale picker passed');
}finally{await close();}
