import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import path from 'node:path';
import {readFile} from 'node:fs/promises';

const base=process.argv[2]??pathToFileURL(path.resolve('apps/web/folio/index.html')).href;
const browser=await chromium.launch();
const page=await browser.newPage({viewport:{width:1376,height:964}});
const errors=[];
page.on('pageerror',error=>errors.push(error.message));
page.setDefaultTimeout(5000);
const type=value=>page.keyboard.type(value);
const key=value=>page.keyboard.press(value);
const source=()=>page.evaluate(()=>folio.model.source);
const assertSource=async text=>assert.equal(await source(),text);
const open=(source,pos)=>page.evaluate(([source,pos])=>{
  folio.open({source,name:'Editing.tex',assets:new Map()});
  folio.select({anchor:pos,head:pos});
},[source,pos]);
const frame=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
const editor=page.locator('math-field:focus-within');
const menu=page.locator('.folio-math-menu:visible');
const checkPaper=async()=>assert.equal(await page.evaluate(()=>document.activeElement.id),'input');
const testSource='前文。\n\n'+Array.from({length:46},(_,i)=>'第 '+i+' 段相同的公式 $x+1$，以及中文。').join('\n\n');
const head='\\documentclass[11pt]{article}\r\n\\usepackage{amsmath,amssymb}\r\n\\begin{document}\r\n';
const tail='\r\n\\end{document}\r\n';

try{
  await page.goto(base+'?inspect');
  await page.waitForFunction(()=>window.folio?.layout.objects.length);
  await page.evaluate(()=>document.fonts.ready);
  await open('\\strut{}',0);
  await type('## Title');await key('Enter');await type('next');
  await assertSource('\\subsection{Title}\n\nnext');
  await key('Home');await key('Backspace');await key('Backspace');
  await assertSource('\\subsection{Titlnext}');
  await type('#');await assertSource('\\subsection{Titl\\#next}');
  await open('Body\n\n\\section{Heading}',4);
  await key('Delete');await key('Delete');
  await assertSource('Bodyeading');
  await key('Control+z');await assertSource('Body\n\n\\section{Heading}');
  const spanning='\\section[Short]{Heading}\\label{here}\n\nNext';
  await open(spanning,spanning.indexOf('Heading')+2);
  await page.evaluate(()=>folio.select({anchor:folio.model.source.indexOf('Next')+2,head:folio.model.selection.head}));
  await page.keyboard.insertText('中文');
  await assertSource('\\section[Short]{He中文xt}\\label{here}');
  await checkPaper();
  await key('Control+z');await assertSource(spanning);
  await key('Control+y');await assertSource('\\section[Short]{He中文xt}\\label{here}');
  await open(testSource,1);
  await frame();
  await page.evaluate(()=>{
    const fields=[...document.querySelectorAll('math-field')];
    const rects=fields.map(f=>f.getBoundingClientRect());
    const original=CanvasRenderingContext2D.prototype.clearRect;
    const probe=window.sampling={fields,created:0,removed:0,clears:[],badFrames:[],frames:0,stationary:true};
    const observer=new MutationObserver(changes=>{
      for(const c of changes){probe.created+=c.addedNodes.length;probe.removed+=c.removedNodes.length;}
    });
    observer.observe(document.querySelector('#math'),{childList:true});
    CanvasRenderingContext2D.prototype.clearRect=function(...args){
      if(this.canvas.dataset.page!=null)probe.clears.push(args);
      return original.apply(this,args);
    };
    // The first line ends near 105 logical px. Record the actual downstream ink.
    const canvas=document.querySelector('canvas[data-page="0"]');
    function below(){
      const cut=Math.round(canvas.height*118/1100);
      return canvas.getContext('2d').getImageData(0,cut,canvas.width,canvas.height-cut).data;
    }
    const pixels=below();
    probe.samePixels=()=>{const latest=below();return pixels.every((v,i)=>v===latest[i]);};
    probe.finish=()=>{probe.done=true;observer.disconnect();CanvasRenderingContext2D.prototype.clearRect=original;};
    function record(){
      if(probe.done)return;
      probe.frames++;
      const items=folio.layout.objects;
      const stack=document.getElementById('stack').getBoundingClientRect();
      const r=folio.scale;
      fields.forEach((field,i)=>{
        const box=field.getBoundingClientRect(),before=rects[i];
        if(!field.isConnected||box.width<5||box.height<5||
          probe.stationary&&(box.x!==before.x||box.y!==before.y)||
          Math.abs(box.y-stack.y-items[i].y*r)>1)
          probe.badFrames.push([probe.frames,i,box.y,items[i]?.y]);
      });
      requestAnimationFrame(record);
    }
    record();
  });
  await type('typing');
  await frame();
  const first=await page.evaluate(()=>{
    const {fields,frames,created,removed,clears,badFrames,samePixels}=sampling;
    return {count:fields.length,frames,created,removed,clears,badFrames,bottom:samePixels(),reused:folio.layout.reused};
  });
  assert.ok(first.frames>1&&first.count===46);
  assert.equal(first.reused,46);
  assert.equal(first.created+first.removed,0);
  assert.deepEqual(first.badFrames,[]);
  assert.ok(first.bottom);
  assert.ok(first.clears.length&&first.clears.every(([,y,,h])=>h<100&&y+h<118));
  console.log('unchanged ink and fields across frames',first.count,first.frames,'max band height',Math.max(...first.clears.map(c=>c[3])));
  await key('Control+z');await assertSource(testSource);
  const cdp=await page.context().newCDPSession(page);
  const compose=text=>cdp.send('Input.imeSetComposition',{text,selectionStart:text.length,selectionEnd:text.length});
  const caretX=()=>page.locator('#input').evaluate(el=>el.getBoundingClientRect().x);
  const start=await caretX();
  await compose('shufa');await frame();
  assert.ok(await caretX()>start);
  await compose('书法');await frame();
  await assertSource(testSource);
  await cdp.send('Input.insertText',{text:'书法'});
  await assertSource('前书法'+testSource.slice(1));
  await key('Control+z');await assertSource(testSource);
  await compose('#');await compose('');await frame();
  await assertSource(testSource);
  assert.equal(await caretX(),start);
  await cdp.detach();
  await page.evaluate(()=>{sampling.stationary=false;});
  await page.keyboard.insertText('反复排版，'.repeat(28));
  await frame();await key('Control+z');await frame();await assertSource(testSource);
  await page.evaluate(()=>{
    const cm=folio.cm;cm.focus();cm.dispatch({selection:{anchor:1}});
  });
  await type('Code');await frame();await key('Control+z');await frame();
  await assertSource(testSource);
  const after=await page.evaluate(()=>{
    sampling.finish();
    const {created,removed,badFrames,samePixels,frames}=sampling;
    return {created,removed,badFrames,restored:samePixels(),frames};
  });
  assert.deepEqual(after.badFrames,[]);
  assert.equal(after.created+after.removed,0);
  assert.ok(after.restored);
  console.log('IME, cancellation, cross-page movement, Source edits, stable fields',after.frames,'frames');
  const fonts=new Set();
  for(const name of ['song','kai','xing','hei']){
    await page.selectOption('#chinese',name);await frame();
    fonts.add(await page.evaluate(()=>folio.layout.lines[0].cells[0].font));
    await assertSource(testSource);
  }
  assert.equal(fonts.size,4);
  console.log('Chinese paper faces without source mutation');

  await open('A B',1);await type('$$');
  assert.equal(await editor.count(),1);
  await key('Escape');await key('Control+z');await assertSource('A B');
  await key('Control+Shift+z');await assertSource('A\n\n\\[\\]\n\n B');
  await open('A B',1);await type('\\');
  await menu.waitFor();await key('Escape');await assertSource('A B');
  await type('\\\\');await assertSource('A\\textbackslash{} B');
  await open('A B',1);await type('\\sqrt');await key('Enter');await type('t');await key('Enter');
  await assertSource('A$\\sqrt{t}$ B');
  await key('ArrowLeft');assert.equal(await editor.count(),1);
  await key('ArrowRight');await checkPaper();
  await key('Backspace');await assertSource('A$\\sqrt{t}$ B');
  await key('Backspace');await assertSource('A B');
  await key('Control+z');await assertSource('A$\\sqrt{t}$ B');
  console.log('single-step display promotion, literal slash, cancel and formula navigation');

  await open('A B',1);
  await key('Shift+Digit3');await key('Shift+Digit3');
  await assertSource('A\\#\\# B');
  await open('A B',1);
  await key('Shift+Digit4');await key('Shift+Digit4');
  await type('x');await key('Enter');await type('ab');
  await assertSource('A\n\n\\[x\\]\n\nab\n\n B');
  await open('A B',1);await type('$$z');await key('Enter');
  await assertSource('A\n\n\\[z\\]\n\n B');
  await open('A B',1);await key('Control+Alt+f');await type('x');await key('Enter');
  await assertSource('A\n\n\\begin{equation}x\\end{equation}\n\n B');
  await open('A B',1);await type('$x');await key('Enter');
  await key('Control+e');await key('e');await type('y');await key('Enter');await type('z');
  await assertSource('A$xy$z B');
  console.log('shifted hash keys, dollars, numbered equations, re-entry and continued prose');

  await open(head+'Alpha. Beta.'+tail,head.length+6);
  await type('$\\fra');await menu.waitFor();
  await page.locator('[role=option][data-command=frac]').click();
  await type('a');await key('Tab');await type('b');
  await key('Enter');await checkPaper();
  await assertSource(head+'Alpha.$\\frac{a}{b}$ Beta.'+tail);
  await type('$$\\pma');await key('Enter');
  for(const letter of 'abcd'){
    if(letter!=='a')await key('Tab');
    await type(letter);
  }
  await key('Control+Shift+j');await checkPaper();
  const actual=await source();
  assert.ok(actual.includes('$\\frac{a}{b}$')&&actual.includes('\\[\\begin{pmatrix}a & b\\\\ c & d\\end{pmatrix}\\]'));
  assert.ok(!actual.includes('placeholder'));
  const [download]=await Promise.all([page.waitForEvent('download'),page.click('[data-action=tex]')]);
  assert.equal(await readFile(await download.path(),'utf8'),actual);
  await download.saveAs('test-results/folio-keyboard.tex');
  console.log('typed fraction and matrix, complete source export');
  assert.deepEqual(errors,[]);
}finally{await browser.close();}
