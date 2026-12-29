// npm run build && npm run build:folio && node tests/folio-xe-browser.mjs
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {spawn} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright';
import {createXeHost} from '../scripts/folio-xe-host.mjs';
import {xeProbe} from '../apps/web/folio/xe-source.mjs';

const source=String.raw`\documentclass[fontset=fandol]{ctexart}
\usepackage{amsmath,graphicx}
\begin{document}
\section{Introduction}
Hello office $\frac{x+1}{a}$ end. 中文段落。

\begin{enumerate}
\item First item
\item Second item
\end{enumerate}

\begin{tabular}{|l|c|}\hline A & \\ \hline B & C\\\hline\end{tabular}

\[
\int_0^1 x^2\,dx
\]

\includegraphics[width=18pt]{stamp.png}

\begin{align*}
  \gamma'(t) &= (-r\sin t,r\cos t)\\
  \intertext{Between equations.}
  g &= \frac{a}{b}
\end{align*}

\begin{tabular}{lc}
\multicolumn{2}{c}{Spanning title}\\
Apples & Pears\\
\end{tabular}

Last paragraph.

Hello office $\frac{x+1}{a}$ end. 中文段落。半径为 $r$ 的圆，若 \(r>0\)，则直径为正。
\end{document}`;
const png=await readFile('apps/web/assets/brand/lineae-logo.png');
const edited=source.replace('Hello','xyHello');
const composed=edited.replace('中文','汉中文');
const table=composed.replace('B & C','QB & C');
const formula=table.replace('{a}$','{a}z$');
const aligned=formula.replace('g &=','gz &=');
const spanning=aligned.replace('Spanning','XSpanning');
const broken=aligned.replace('Last paragraph.','Last paragraph.\\\\');
const twice=broken.replace('Last paragraph.','Last paragraph.\\\\');
const filled=broken.replace('Last paragraph.','Last paragraph.\\\\行');
const stack=aligned.replace('QB & C','\\shortstack{\\strut{}QB\\\\\\strut{}} & C');
const stackedText=stack.replace('\\strut{}} & C','\\strut{}Z} & C');
// Limit every update, including the private annotation pass, to the fixed corpus.
const allowed=new Set([source,source.replace('Hello','xHello'),edited,composed,table,formula,aligned,spanning,broken,twice,filled,stack,stackedText]
  .flatMap(text=>[text,xeProbe(text)]));
const host=createXeHost({trust:job=>job.source===source});
const server=spawn(process.execPath,['scripts/serve.mjs','apps/web','0'],{windowsHide:true,stdio:['ignore','pipe','inherit']});
let browser;
try{
  const url=(await once(server.stdout,'data'))[0].toString().match(/http:\/\/127\.0\.0\.1:\d+\//)[0];
  browser=await chromium.launch();
  const page=await browser.newPage({viewport:{width:1280,height:1150}});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.exposeFunction('dispatch',async(cmd,args)=>{
    if(cmd==='native_tex_open'||cmd==='native_tex_update'){
      assert.ok(allowed.has(args.source),'Unexpected TeX input');
      assert.equal(args.mainFile,'main.tex');
      assert.equal(args.files.length,1);
      assert.equal(args.files[0].path,'stamp.png');
      assert.ok(png.equals(Buffer.from(args.files[0].bytes)));
    }
    const answer=await host.invoke(cmd,args);
    return answer instanceof Uint8Array?[...answer]:answer;
  });
  await page.route(url+'fixture',route=>route.fulfill({contentType:'text/html',body:'<body style="margin:0"></body>'}));
  await page.goto(url+'fixture');
  await page.evaluate(({source,png})=>{
    const el=document.createElement('iframe');
    el.style='display:block;border:0;width:100%;height:1120px';
    window.saved=source;
    el.folioHost={
      data:{source,engine:'xe',embedded:true,view:'paper',language:'en',name:'main.tex',zoom:95,
        assets:new Map([['stamp.png',new Blob([new Uint8Array(png)],{type:'image/png'})]])},
      runtime:{invoke:window.dispatch,windowOwner:'example'},
      ready(c){window.client=c;},state(s){window.latest=s;},
      sync(t){window.saved=t;return true;}
    };
    el.src='/folio/index.html?inspect';
    document.body.append(el);
  },{source,png:[...png]});
  await page.waitForFunction(()=>document.querySelector('iframe').contentWindow.folio);
  const frame=page.frames().find(f=>f.url().endsWith('index.html?inspect'));
  const saved=()=>page.evaluate(()=>saved);
  async function ready(expected){
    assert.equal(await saved(),expected);
    await frame.waitForFunction(()=>folio.layout.phase==='converged'&&folio.layout.revision===folio.model.revision||
      parent.latest?.phase==='error',null,{timeout:60000});
    const state=await frame.evaluate(()=>{
      const l=folio.layout;
      return {phase:l.phase,xe:l.xe,pdf:l.pdfBacked,lines:l.lines.length,objects:l.objects.map(c=>c.atom.type),
        current:l.source===parent.saved,reason:document.getElementById('typesetter').title};
    });
    assert.ok(state.xe&&state.pdf&&state.current&&state.phase==='converged'&&state.lines>0,JSON.stringify(state));
    assert.equal(state.objects.filter(t=>t==='math').length,9,JSON.stringify(state));
    assert.ok(state.objects.includes('image'),JSON.stringify(state));
    assert.deepEqual(errors,[]);
  }
  async function click(text){
    const offset=(await saved()).indexOf(text);
    const point=await frame.evaluate(pos=>{
      const cell=folio.layout.lines.flatMap(l=>l.cells).find(c=>c.from===pos);
      if(!cell)throw Error('Missing editable cell at '+pos);
      const rect=document.getElementById('stack').getBoundingClientRect();
      return [rect.x+(cell.x+.2*cell.width)*folio.scale,rect.y+(cell.y+.5*cell.height)*folio.scale];
    },offset);
    await page.mouse.click(...point);
  }
  await ready(source);
  await frame.evaluate(()=>{
    window.previousView=folio.layout.views[0];
    // A lower paragraph stays in place across these single-line edits. Its
    // first printed glyph must survive every frame, including pending ones.
    const pos=folio.model.source.indexOf('Last paragraph');
    const cell=folio.layout.lines.flatMap(l=>l.cells).find(c=>c.from===pos);
    const canvas=document.querySelector('#sheets canvas'),ctx=canvas.getContext('2d');
    const scale=canvas.native.ratio;
    function hasInk(){
      const {data}=ctx.getImageData((cell.x-previousView.left)*scale,cell.y*scale,cell.width*scale,cell.height*scale);
      return data.some((v,i)=>i%4===0&&v<150&&data[i+3]>0);
    }
    window.framesSeen=new Set();
    function observe(){
      if(!window.framesSeen)return;
      const l=folio.layout,c=document.querySelector('#sheets canvas');
      framesSeen.add(JSON.stringify([l.phase,!!l.views?.length,!!c?.native,c===canvas&&c.width>0&&hasInk()]));
      requestAnimationFrame(observe);
    }
    observe();
  });
  await click('First item');
  await page.keyboard.press('ArrowRight');
  assert.equal(await frame.evaluate(()=>folio.model.selection.head),source.indexOf('First item')+1);
  await click('Hello');
  await page.keyboard.type('xy');
  assert.ok(await frame.evaluate(()=>folio.layout.phase==='pending'&&folio.layout.views[0]===previousView));
  await ready(edited);
  await page.keyboard.press('Control+z');
  await ready(source);
  await page.keyboard.press('Control+y');
  await ready(edited);
  const cdp=await page.context().newCDPSession(page);
  await click('中文');
  await cdp.send('Input.imeSetComposition',{text:'han',selectionStart:3,selectionEnd:3});
  assert.equal(await saved(),edited);
  await cdp.send('Input.insertText',{text:'汉'});
  await ready(composed);
  await click('B & C');
  await page.keyboard.type('Q');
  await ready(table);
  await click('\\includegraphics');
  const selected=await frame.evaluate(()=>{
    const {source,selection:{anchor,head}}=folio.model;
    return source.slice(anchor,head);
  });
  assert.equal(selected,'\\includegraphics[width=18pt]{stamp.png}');
  await click('$\\frac');
  await frame.locator('math-field[data-lineae-editing]').waitFor({timeout:5000});
  await page.keyboard.press('End');
  await page.keyboard.type('z');
  await page.keyboard.press('Enter');
  await ready(formula);
  await click('g &=');
  await frame.locator('math-field[data-lineae-editing]').waitFor({timeout:5000});
  await page.keyboard.press('End');
  await page.keyboard.type('z');
  await page.keyboard.press('Enter');
  await ready(aligned);
  await click('Spanning');
  await page.keyboard.type('X');
  await ready(spanning);
  await page.keyboard.press('Control+z');
  await ready(aligned);
  const states=await frame.evaluate(()=>[...framesSeen].map(s=>JSON.parse(s)));
  assert.ok(states.every(([phase,views,native,ink])=>['converged','pending'].includes(phase)&&views&&native&&ink),JSON.stringify(states));
  await frame.evaluate(()=>{window.framesSeen=null;});
  const press=key=>page.keyboard.press(key);
  const cursor=()=>frame.evaluate(()=>folio.model.selection.head);
  async function clickBlank(pos){
    const point=await frame.evaluate(pos=>{
      const row=folio.layout.lines.find(l=>l.stops.length===1&&l.stops[0].pos===pos);
      if(!row)throw Error('No empty row at '+pos);
      const r=document.querySelector('#stack').getBoundingClientRect();
      return [r.left+row.x*folio.scale,r.top+(row.y+row.height/2)*folio.scale];
    },pos);
    await page.mouse.click(...point);
    assert.equal(await cursor(),pos);
  }
  await click('Last paragraph.');
  await press('End');const end=await cursor();
  await press('Shift+Enter');await ready(broken);
  await clickBlank(end+2);
  await press('Shift+Enter');await ready(twice);
  await clickBlank(end+4);
  await clickBlank(end+2);
  await press('ArrowLeft');assert.equal(await cursor(),end);
  await press('ArrowRight');assert.equal(await cursor(),end+2);
  await cdp.send('Input.insertText',{text:'行'});await ready(filled);
  await press('Control+z');await ready(twice);
  assert.equal(await cursor(),end+2);
  await press('Backspace');await ready(broken);
  assert.equal(await cursor(),end);
  await press('ArrowRight');assert.equal(await cursor(),end+2);
  await press('Backspace');await ready(aligned);
  await click('QB & C');
  await press('End');await press('Enter');await ready(stack);
  await clickBlank(stack.indexOf('} & C'));
  await page.keyboard.type('Z');await ready(stackedText);
  await press('Control+z');await ready(stack);
  await press('Backspace');await ready(aligned);
  assert.deepEqual(errors,[]);
  await page.evaluate(()=>client.close());
  console.log('Xe Folio browser editing passed',states);
}finally{
  await browser?.close();
  await host.close();
  server.kill();
}
