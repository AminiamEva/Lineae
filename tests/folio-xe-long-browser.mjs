// npm run build && npm run build:folio && node tests/folio-xe-long-browser.mjs [--typing]
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {spawn} from 'node:child_process';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {chromium} from 'playwright';
import {createXeHost} from '../scripts/folio-xe-host.mjs';
import {xeProbe} from '../apps/web/folio/xe-source.mjs';

const long=Array.from({length:100},(_,i)=>'第'+(i+1)+'段。'+'沿圆周逆时针方向运动，角度增大时弧长也会增加。'.repeat(5)+' Observe $r_i$ carefully.').join('\n\n');
const source=String.raw`\documentclass[fontset=fandol]{ctexart}
\usepackage{amsmath,graphicx}
\begin{document}
开头段落。Hello world. 计算半径 $r$ 和周长。

\begin{enumerate}
\item Outer item
\begin{itemize}
\item Nested term $n+1$ test.
\end{itemize}
\item Second item
\item Final item
\end{enumerate}

\[x^2+y^2\]

\begin{tabular}{ll}
A & B\\
C & D\\
\end{tabular}

\includegraphics[width=18pt]{stamp.png}

After image.

${long}

Last paragraph.
\end{document}`;
const png=await readFile('apps/web/assets/brand/lineae-logo.png');

const nested=source.replace('Nested','ZNested');
const inline=nested.replace('$n+1$','$n+1z$');
const indented=inline.replace('\\item Final item','\\begin{enumerate}\n\\item Final item\n\\end{enumerate}');
const display=inline.replace('x^2+y^2','x^2+y^2z');
const table=display.replace('A & B','A & R');
const image=table.replace('18pt','0.120\\linewidth');
const cropped=image.replace('\\linewidth]{stamp.png}','\\linewidth,clip,trim=48.1866pt 0pt 0pt 0pt]{stamp.png}');
const raster=cropped.slice(cropped.indexOf('\\includegraphics'),cropped.indexOf('\n\nAfter image'));
const duplicate=cropped.replace('After image',raster+'\n\nAfter image');
const post=image.replace('After image','QAfter image');
const typed=post.replace('Last paragraph','JLast paragraph');
const split=post.replace('Last paragraph.','Last paragraph.\n\nF');
const allowed=new Set([source,nested,inline,indented,display,table,image,cropped,duplicate,post,typed,split,
  post.replace('Last paragraph.','Last paragraph.\n\n\\strut{}')].flatMap(t=>[t,xeProbe(t)]));
const typing=process.argv.includes('--typing');
const paragraph=('中文编辑和标点，沿着圆周运动。MixedText').repeat(5).slice(0,100);
const addition=Array(100).fill(paragraph).join('\n\n');
const final=typing?split.replace('\n\nF\n','\n\nF'+addition+'\n'):split;
allowed.add(final);allowed.add(xeProbe(final));
const host=createXeHost({trust:job=>job.source===source||job.source===final});
let held;
const directory=await mkdtemp(join(tmpdir(),'lineae-xe-long-'));
const path=join(directory,'main.tex');
const server=spawn(process.execPath,['scripts/serve.mjs','apps/web','0'],{windowsHide:true,stdio:['ignore','pipe','inherit']});
let browser;
try{
  const url=(await once(server.stdout,'data'))[0].toString().match(/http:\/\/127\.0\.0\.1:\d+\//)[0];
  browser=await chromium.launch();
  const page=await browser.newPage({viewport:{width:1280,height:1150}});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.exposeFunction('saveFixture',text=>{
    assert.equal(text,final);
    return writeFile(path,text,{flag:'wx'});
  });
  await page.exposeFunction('dispatch',async(cmd,args)=>{
    if(cmd==='native_tex_open'||cmd==='native_tex_update'){
      if(held)await held.promise;
      if(!allowed.has(args.source)){
        // During the deliberate delay a prefix can already be in flight.
        // Never allow an intermediate value through to the real compiler.
        assert.ok(typing&&args.source.startsWith(split.slice(0,split.lastIndexOf('F\n'))));
        throw Object.assign(Error('Superseded test edit'),{code:'revision_mismatch'});
      }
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
  const mount=async text=>{
    await page.evaluate(({source,png})=>{
      const el=document.createElement('iframe');
      el.style='display:block;border:0;width:100%;height:1120px';
      window.saved=source;
      el.folioHost={
        data:{source,engine:'xe',embedded:true,view:'paper',language:'en',name:'main.tex',zoom:95,
          assets:new Map([['stamp.png',new Blob([new Uint8Array(png)],{type:'image/png'})]])},
        runtime:{invoke:window.dispatch,windowOwner:'example'},
        ready(c){window.client=c;},state(s){window.latest=s;},
        sync(t){window.saved=t;return true;},
        async save(){await saveFixture(saved);window.written=true;return {name:'main.tex'};}
      };
      el.src='/folio/index.html?inspect';
      document.body.append(el);
    },{source:text,png:[...png]});
    await page.waitForFunction(()=>document.querySelector('iframe').contentWindow.folio);
    return page.frames().find(f=>f.url().endsWith('index.html?inspect'));
  };
  let frame=await mount(source);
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
    assert.equal(state.objects.filter(t=>t==='math').length,103,JSON.stringify(state));
    assert.ok(state.objects.includes('image'),JSON.stringify(state));
    assert.deepEqual(errors,[]);
  }
  async function click(text){
    const offset=(await saved()).indexOf(text);
    const point=await frame.evaluate(pos=>{
      const cell=folio.layout.lines.flatMap(l=>l.cells).find(c=>c.from===pos);
      if(!cell)throw Error('Missing editable cell at '+pos);
      document.querySelector('#paper').scrollTop=cell.y*folio.scale-220;
      const rect=document.getElementById('stack').getBoundingClientRect();
      return [rect.x+(cell.x+.2*cell.width)*folio.scale,rect.y+(cell.y+.5*cell.height)*folio.scale];
    },offset);
    await page.mouse.click(...point);
  }

  const key=k=>page.keyboard.press(k),type=v=>page.keyboard.type(v);
  const check=async(label,after)=>{
    await ready(after);
    console.log('passed',label,await frame.evaluate(()=>[folio.layout.pages,folio.layout.lines.length,folio.model.selection.head]));
  };
  await check('open',source);
  const geometry=()=>frame.evaluate(()=>{
    const {layout,model}=folio;
    const line=layout.lines.find(l=>l.from===model.source.indexOf('第1段'));
    return [layout.pages,line.page,line.x,line.base,line.width];
  });
  const initial=await geometry();
  assert.ok(initial[0]>1);
  await click('Nested term');
  await type('Z');await check('nested item',nested);
  await key('Control+z');await check('nested undo',source);
  await key('Control+y');await check('nested redo',nested);
  const math=async token=>{
    await click(token);
    await frame.locator('math-field[data-lineae-editing]').waitFor({timeout:5000});
    await key('End');await type('z');await key('Enter');
  };
  await math('$n+1');await check('nested inline math',inline);
  await click('Final item');await key('Control+]');await check('indent',indented);
  await key('Control+[');await check('outdent',inline);
  await math('\\[x^2');await check('display math',display);
  await click('A & B');await key('Tab');await type('R');await check('table',table);
  await click('\\includegraphics');
  assert.equal(await frame.locator('.xe-picture [data-resize]:visible').count(),8);
  const drag=async(dir,distance,before,cancel=false)=>{
    const b=await frame.locator('.xe-picture [data-resize='+dir+']').boundingBox();
    const [width,measure]=await frame.evaluate(()=>{
      const c=folio.layout.objects.find(c=>c.atom.type==='image');
      return [c.width*folio.scale,c.measure*folio.scale];
    });
    const x=b.x+b.width/2,y=b.y+b.height/2;
    await page.mouse.move(x,y);await page.mouse.down();
    await page.mouse.move(x+distance(width,measure),y,{steps:6});
    assert.equal(await saved(),before,'no mutation during drag');
    if(cancel)await key('Escape');
    await page.mouse.up();
  };
  await drag('e',()=>30,table,true);
  assert.equal(await saved(),table);
  await drag('se',(w,m)=>m*.12-w,table);
  await check('resize',image);
  const crop=async()=>{
    const rect=await frame.locator('.xe-picture').boundingBox();
    await page.mouse.click(rect.x+rect.width/2,rect.y+rect.height/2,{button:'right'});
    await frame.locator('[data-action=cropImage]').click({timeout:5000});
    await drag('w',w=>w*.25,image);
  };
  await crop();await key('Escape');assert.equal(await saved(),image);
  await crop();
  await frame.locator('.xe-crop-buttons button').first().click();
  await check('crop',cropped);
  await key('Control+z');await check('undo crop',image);
  await key('Control+y');await check('redo crop',cropped);
  await click('\\includegraphics');
  const clipboard=type=>frame.evaluate(type=>{
    if(type==='copy')window.record=new DataTransfer();
    document.getElementById('input').dispatchEvent(new ClipboardEvent(type,{clipboardData:record,cancelable:true}));
    return record.getData('text/plain');
  },type);
  assert.equal(await clipboard('copy'),raster);
  await click('After image');await clipboard('paste');await check('paste cropped picture',duplicate);
  await key('Control+z');await check('undo paste',cropped);
  await key('Control+z');await check('return to image',image);
  await click('After image');await type('Q');await check('leave image',post);
  await click('Last paragraph');await type('J');await check('last page',typed);
  await key('Backspace');await check('backspace',post);
  await key('End');await key('Enter');await type('F');await check('return followed by typing',split);
  if(typing){
    held=Promise.withResolvers();
    try{
      await frame.evaluate(()=>{
        const input=document.querySelector('#input');
        const start=()=>{window.t0=performance.now();};
        window.times=[];
        input.addEventListener('input',start,true);
        input.addEventListener('input',()=>times.push(performance.now()-window.t0));
      });
      const cdp=await page.context().newCDPSession(page);
      for(let i=0;i<100;i++){
        if(i)await key('Enter');
        for(const text of paragraph)await cdp.send('Input.insertText',{text});
        if((i+1)%10===0){
          const count=await frame.evaluate(()=>times.length);
          assert.equal(count,(i+1)*paragraph.length);
          console.log('typed',count);
        }
      }
      const ms=await frame.evaluate(()=>times.sort((a,b)=>a-b));
      console.log('Input handler ms',ms[5000],ms[9500],ms.at(-1));
    }finally{held.resolve();held=null;}
    await check('10000 typed characters',final);
  }
  const settled=await geometry();
  assert.ok(settled[0]>=initial[0]);
  await key('Control+s');
  await page.waitForFunction(()=>window.written);
  const disk=await readFile(path,'utf8');
  assert.equal(disk,final);
  await page.evaluate(async()=>{await client.close();document.querySelector('iframe').remove();});
  frame=await mount(disk);
  await check('reopened',disk);
  assert.deepEqual(await geometry(),settled);
  await page.evaluate(()=>client.close());
  console.log('PASS Xe native mixed editing');
}finally{
  await browser?.close();
  await host.close();
  server.kill();
  await rm(directory,{recursive:true,force:true});
}
