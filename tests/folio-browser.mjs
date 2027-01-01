import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import path from 'node:path';
const browser=await chromium.launch();
const page=await browser.newPage({viewport:{width:1440,height:960},acceptDownloads:true});
const errors=[];
page.on('pageerror',e=>errors.push(e.message));
page.setDefaultTimeout(5000);
const press=k=>page.keyboard.press(k);
const read=()=>page.evaluate(()=>folio.model.source);
const toolbar=key=>page.locator('[data-action="'+key+'"]:visible').click();
const state=()=>page.evaluate(()=>[folio.model.selection,document.activeElement.tagName,document.activeElement.id,document.querySelector('#message').textContent]);
const open=async source=>{
  await page.evaluate(source=>folio.open({source,name:'test.tex',assets:new Map()}),source);
  await page.evaluate(()=>document.fonts.ready);
};
const click=async(offset,right=false)=>{
  const [x,y]=await page.evaluate(([offset,right])=>{
    const line=folio.layout.lines.find(l=>l.cells.some(c=>c.from===offset));
    const cell=line?.cells.find(c=>c.from===offset);
    if(!cell)throw Error('no glyph at '+offset+' '+folio.model.source.slice(offset,offset+14));
    const sheet=document.querySelector('#stack');
    document.querySelector('#paper').scrollTop=Math.max(0,line.y*folio.scale-210);
    const rect=sheet.getBoundingClientRect();
    return [rect.left+(cell.x+cell.width*(right?.85:.12))*folio.scale,rect.top+(cell.y+cell.height/2)*folio.scale];
  },[offset,right]);
  await page.mouse.click(x,y);
};
const type=s=>page.keyboard.insertText(s);
const check=async expected=>assert.equal(await read(),expected);
const history=async(old,changed)=>{
  await check(changed);await press('Control+z');await check(old);await press('Control+Shift+z');await check(changed);
};
const native=String.raw`\documentclass{article}
\usepackage{amsmath,graphicx}
% header
\begin{document}
\section*{Sample}

Same text 中文，$x+1$ end.

Same text 中文，$x+1$ end.

\begin{itemize}
\item Same text
\item Same text
\end{itemize}

\begin{tabular}{lc}
\hline
Same & Same \\
Same & Same \\
\hline
\end{tabular}

\[x+1\]

\mystery{keep} % tail
\end{document}
`.replaceAll('\n','\r\n');
try{
  const base=process.argv[2]||pathToFileURL(path.resolve('apps/web/folio/index.html')).href;
  const external=new Set();
  page.on('request',request=>{
    const url=new URL(request.url());
    if(['http:','https:'].includes(url.protocol)&&url.origin!==new URL(base).origin)external.add(url.origin);
  });
  await page.goto(base+'?inspect');
  await page.waitForFunction(()=>window.folio?.layout.objects.length);
  await page.evaluate(()=>document.fonts.ready);
  if(base.startsWith('file:')&&!base.endsWith('/folio/index.html')){
    const embedded=await page.evaluate(async()=> (await document.fonts.load('18px KaTeX_Main')).length);
    assert.ok(embedded>0,'portable formula font did not load');
  }
  const sample=await read();
  const probe=page.locator('#range');
  await probe.click();
  const [px,py,expected]=await page.evaluate(()=>{
    const first=folio.layout.lines[0],c=first.cells[0];
    const r=document.getElementById('stack').getBoundingClientRect();
    return [r.x+(c.x+c.width/2)*folio.scale,r.y+(c.y+c.height/2)*folio.scale,c.from];
  });
  await page.mouse.move(px,py);
  const tooltip=page.locator('#details');
  await tooltip.waitFor();
  assert.ok((await tooltip.textContent()).includes('['+expected+', '+(expected+1)+')  "T"'));
  assert.match(await tooltip.textContent(),/GID \d+/);
  await probe.click();
  await check(sample);
  console.log('glyph inspector');
  const img=sample.indexOf('\\includegraphics');
  await click(img);
  const handle=page.locator('#handle');await handle.waitFor();
  const rect=await handle.boundingBox();
  await page.mouse.move(rect.x+5,rect.y+5);await page.mouse.down();
  await page.mouse.move(rect.x-80,rect.y+5,{steps:4});await page.mouse.up();
  const small=await read();
  assert.match(small,/width=0\.\d+\\linewidth/);
  await history(sample,small);
  console.log('image resize');
  const [project]=await Promise.all([page.waitForEvent('download'),toolbar('zip')]);
  const zip=await fs.readFile(await project.path());
  await fs.mkdir('test-results',{recursive:true});
  await fs.writeFile('test-results/folio-sample.zip',zip);
  await open('Another file');
  await page.locator('#open').setInputFiles({name:'roundtrip.zip',mimeType:'application/zip',buffer:zip});
  await page.waitForFunction(text=>folio.model.source===text,small);
  await page.waitForFunction(()=>folio.layout.objects.find(c=>c.atom.path==='modes.png')?.height<108);
  console.log('project download and reopen');
  await toolbar('settings');
  const size=page.locator('#settings [name=size]');
  await size.press('End');
  await page.waitForFunction(()=>folio.cm.state.doc.toString().includes('[12pt]'));
  await check(small);
  await page.locator('#settings button[value=cancel]').click();
  await page.waitForFunction(text=>folio.cm.state.doc.toString()===text,small);
  await toolbar('settings');await size.press('End');
  await page.locator('#settings button[value=apply]').click();
  await page.waitForFunction(()=>folio.model.source.includes('[12pt]'));
  await history(small,small.replace('[11pt]','[12pt]'));
  console.log('layout preview and history');
  await open(native);
  const second=native.indexOf('Same text 中文',native.indexOf('Same text 中文')+1);
  await click(second+2);
  await type('好');
  await history(native,native.slice(0,second+2)+'好'+native.slice(second+2));
  console.log('repeated text and history');
  await open(native);
  const last=native.lastIndexOf('Same');
  await click(last+1);await type('Q');
  await history(native,native.slice(0,last+1)+'Q'+native.slice(last+1));
  await press('Tab');
  assert.equal(await page.evaluate(()=>folio.model.doc.blocks.find(b=>b.type==='table').rows.length),3);
  await type('cell');
  assert.match(await read(),/cell\s*&/);
  await toolbar('column');
  assert.equal(await page.evaluate(()=>folio.model.doc.blocks.find(b=>b.type==='table').rows[0].length),3);
  await toolbar('removeColumn');
  assert.equal(await page.evaluate(()=>folio.model.doc.blocks.find(b=>b.type==='table').rows[0].length),2);
  console.log('table editing');
  await open(native);
  const list=native.lastIndexOf('Same text');
  await click(list+8,true);await press('Enter');await type('third');
  await check(native.slice(0,list+9)+'\r\n\\item third'+native.slice(list+9));
  console.log('list editing');
  await open(native);
  const pos=native.lastIndexOf('$x+1$');
  const field=page.locator('math-field[data-from="'+pos+'"]');
  await field.click();await press('End');await page.keyboard.type('+z');await press('Enter');
  await history(native,native.slice(0,pos)+'$x+1+z$'+native.slice(pos+5));
  const before=await read();
  await page.locator('math-field[data-display]').click();await press('End');await page.keyboard.type('+n');await press('Enter');
  await history(before,before.replace('\\[x+1\\]','\\[x+1+n\\]'));
  console.log('formula editing');
  const fraction=native.replaceAll('x+1','\\frac{x}{x}');
  await open(fraction);
  const from=fraction.lastIndexOf('$\\frac');
  const frac=page.locator('math-field[data-from="'+from+'"]');
  await frac.click();
  await frac.evaluate(el=>{el.selection={ranges:[[3,4]]};});
  const selected=()=>page.evaluate(()=>{const {anchor,head}=folio.model.selection;return [anchor,head,folio.model.source.slice(anchor,head)];});
  await page.waitForFunction(start=>folio.model.selection.anchor===start,from+10);
  assert.deepEqual(await selected(),[from+10,from+11,'x']);
  await page.keyboard.type('q');
  await page.waitForFunction(()=>folio.cm.state.doc.toString().includes('\\frac{x}{q}'));
  await check(fraction);
  await press('Escape');await check(fraction);
  assert.equal(await page.evaluate(()=>folio.cm.state.doc.toString()),fraction.replaceAll('\r\n','\n'));
  await page.evaluate(()=>{
    const cm=folio.cm,anchor=cm.state.doc.toString().lastIndexOf('$\\frac')+10;
    cm.focus();cm.dispatch({selection:{anchor,head:anchor+1}});
  });
  await toolbar('locate');
  assert.deepEqual(await frac.evaluate(el=>el.selection.ranges),[[3,4]]);
  await page.keyboard.type('q');await press('Enter');
  await history(fraction,fraction.slice(0,from+10)+'q'+fraction.slice(from+11));
  console.log('formula subexpression ownership, preview and cancel');
  await open(native);
  await page.evaluate(()=>{
    const cm=folio.cm;
    const pos=cm.state.doc.toString().lastIndexOf('Same');
    cm.focus();cm.dispatch({selection:{anchor:pos,head:pos+4}});
  });
  await type('Cell');
  await history(native,native.slice(0,last)+'Cell'+native.slice(last+4));
  const [dl]=await Promise.all([page.waitForEvent('download'),toolbar('tex')]);
  assert.equal(await fs.readFile(await dl.path(),'utf8'),await read());
  console.log('source and download');
  await toolbar('new');
  const dialog=page.locator('dialog[open]');
  if(await dialog.count())await dialog.locator('button').last().click();
  await page.locator('#input').focus();await type('alpha');await press('Enter');await type('测试');await press('Backspace');
  assert.match(await read(),/alpha\n\n测/);
  console.log('new document');
  await open('First\n\nSecond\n\nThird');
  await click(2);
  const grip=await page.locator('#grip').boundingBox();
  await page.mouse.move(grip.x+7,grip.y+6);await page.mouse.down();
  await page.mouse.move(grip.x+48,grip.y+160,{steps:6});await page.mouse.up();
  await history('First\n\nSecond\n\nThird','Second\n\nThird\n\nFirst');
  console.log('block drag and undo');
  await open('前$x+1$后');
  await click(0);await press('Shift+End');
  const highlight=await page.evaluate(()=>{
    const row=folio.layout.lines[0],math=row.cells.find(c=>c.atom),next=row.cells.at(-1);
    const canvas=document.querySelector('#sheets canvas'),ratio=canvas.width/parseFloat(canvas.style.width);
    const pixel=x=>[...canvas.getContext('2d').getImageData(Math.floor(x*ratio),Math.floor((row.y+1)*ratio),1,1).data];
    return {start:pixel(row.x+2),space:pixel((math.x+math.width+next.x)/2),
      field:getComputedStyle(document.querySelector('#math math-field')).backgroundColor};
  });
  assert.equal(highlight.start[3],255);
  assert.deepEqual(highlight.space,highlight.start,'selection must include inter-script glue');
  assert.equal(highlight.field,'rgba(0, 0, 0, 0)','the formula must not tint the paper selection twice');
  await open('abc');
  await click(1);
  const cdp=await page.context().newCDPSession(page);
  await cdp.send('Input.imeSetComposition',{text:'中',selectionStart:1,selectionEnd:1});
  await check('abc');
  await cdp.send('Input.insertText',{text:'中文'});
  await history('abc','a中文bc');
  await cdp.detach();
  console.log('IME composition');
  await open('abc');
  await click(1);await toolbar('inline');
  await page.keyboard.type('x+1');await press('Enter');
  await check('a$x+1$bc');
  console.log('formula insertion');
  await open('AB');
  await click(1);await toolbar('table');
  await type('Top');await press('Tab');await type('Middle');await press('Tab');await type('Last');
  assert.match(await read(),/Top\s*&\s*Middle\s*&\s*Last/);
  console.log('table insertion');
  const macro='\\documentclass{article}\n\\newcommand{\\strong}[1]{\\textbf{#1}}\n\\begin{document}\n\\strong{Same} \\strong{Same}\n\\end{document}\n';
  await open(macro);
  const argument=macro.lastIndexOf('Same')+2;
  await click(argument);await type('x');
  await history(macro,macro.slice(0,argument)+'x'+macro.slice(argument));
  console.log('authored style macro');
  await open('alpha\n\nbeta');
  await click(2);await press('Enter');await check('al\n\npha\n\nbeta');
  await press('Backspace');await check('alpha\n\nbeta');
  await click(0);await press('Shift+End');await toolbar('bold');
  await history('alpha\n\nbeta','\\textbf{alpha}\n\nbeta');
  console.log('paragraph split, join and format');
  const custom='\\documentclass{article}\n\\usepackage{amsmath,amssymb,bm}\n'+
    '\\newcommand{\\norm}[1]{\\left\\lVert #1 \\right\\rVert}\n'+
    '\\begin{document}\n$\\norm{x}+\\norm{x}+\\bm{x}$\n\\end{document}\n';
  await open(custom);
  const arg=custom.lastIndexOf('\\norm{x}')+6;
  await page.evaluate(anchor=>{
    folio.cm.focus();
    folio.cm.dispatch({selection:{anchor,head:anchor+1}});
  },arg);
  await toolbar('locate');
  assert.deepEqual((await selected()).slice(0,2),[arg,arg+1]);
  await page.keyboard.type('q');await press('Enter');
  const editedMacro=custom.slice(0,arg)+'q'+custom.slice(arg+1);
  await history(custom,editedMacro);
  const [file]=await Promise.all([page.waitForEvent('download'),toolbar('tex')]);
  await file.saveAs('test-results/folio-macros.tex');
  assert.equal(await fs.readFile('test-results/folio-macros.tex','utf8'),editedMacro);
  console.log('second identical macro argument → edit → history → save');
  await open('body');
  await click(3,true);
  const png=Buffer.from(await page.evaluate(()=>document.querySelector('canvas[data-page]').toDataURL().split(',')[1]),'base64');
  await page.locator('#upload').setInputFiles({name:'figure.png',mimeType:'image/png',buffer:png});
  await page.locator('#handle').waitFor();
  const photo=await read();
  assert.match(photo,/\\includegraphics\[width=0\.6\\linewidth\]\{figure\.png\}/);
  const [choose]=await Promise.all([page.waitForEvent('filechooser'),toolbar('replace')]);
  await choose.setFiles({name:'other.png',mimeType:'image/png',buffer:png});
  await page.waitForFunction(()=>folio.model.source.includes('other.png'));
  await history(photo,photo.replace('figure.png','other.png'));
  console.log('image insert and replacement');
  for(const kind of ['paste','drop']){
    await open('body');await click(3,true);
    await page.evaluate(kind=>{
      const data=new DataTransfer();
      const bytes=atob(document.querySelector('canvas[data-page]').toDataURL().split(',')[1]);
      data.items.add(new File([Uint8Array.from(bytes,c=>c.charCodeAt(0))],kind+'.png',{type:'image/png'}));
      if(kind==='paste')document.querySelector('#input').dispatchEvent(new ClipboardEvent(kind,{clipboardData:data}));
      else{
        const sheet=document.querySelector('#stack'),rect=sheet.getBoundingClientRect();
        const cell=folio.layout.lines[0].cells.at(-1);
        sheet.dispatchEvent(new DragEvent(kind,{dataTransfer:data,bubbles:true,
          clientX:rect.left+(cell.x+cell.width*.85)*folio.scale,clientY:rect.top+(cell.y+cell.height/2)*folio.scale}));
      }
    },kind);
    // The paper validates image bytes asynchronously before writing the transaction.
    await page.waitForFunction(name=>folio.model.source.includes('{'+name+'}'),kind+'.png');
    const inserted=await read();
    assert.ok(inserted.includes('{'+kind+'.png}'));
    await history('body',inserted);
  }
  assert.deepEqual([...external],[]);
  assert.deepEqual(errors,[]);
}catch(e){console.error(errors,await state());throw e;}
finally{await browser.close();}
