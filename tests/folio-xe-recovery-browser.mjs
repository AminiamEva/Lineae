// Run after build and build:folio with a local XeLaTeX installation.
// Only two exact fixtures and their annotations reach the real compiler.
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {spawn} from 'node:child_process';
import {chromium} from 'playwright';
import {createXeHost} from '../scripts/folio-xe-host.mjs';
import {xeProbe} from '../apps/web/folio/xe-source.mjs';

const first=String.raw`\documentclass{article}
\usepackage{amsmath}
\usepackage[paperheight=11cm,paperwidth=13cm,margin=2cm]{geometry}
\pagestyle{headings}
\begin{document}
Hello $y$ today.

\newpage

Second page $x$. ${'These are words that flow from one page to another. '.repeat(20)}End.
\end{document}`;
const after=first.replace('Hello','JHello');

// Hold a real page while editing ahead of its first glyph. No candidate or
// temporary source reaches XeLaTeX, and the next test sees the same page.
async function blockedIme(page,frame,click,ready){
  const cdp=await page.context().newCDPSession(page);
  const compose=(text,pos=text.length)=>cdp.send('Input.imeSetComposition',{text,selectionStart:pos,selectionEnd:pos});
  const insert=text=>cdp.send('Input.insertText',{text});
  const read=()=>frame.evaluate(()=>{
    const {model,layout}=folio;
    const input=document.getElementById('input'),cursor=document.getElementById('cursor');
    const context=document.querySelector('.folio-input-context');
    const a=input.getBoundingClientRect(),b=cursor.getBoundingClientRect();
    return {source:model.source,saved:parent.saved,selection:model.selection,undo:model.undo.length,
      pending:!!layout.inputOnly,focused:document.activeElement===input,scroll:input.scrollTop,
      text:context.hidden?'':context.textContent,x:b.x,y:b.y,inputX:a.x,inputY:a.y,
      visible:!cursor.hidden&&b.width>0&&b.height>0};
  });
  await click();
  const initial=await read();
  const at=after.indexOf('JHello');
  await page.evaluate(()=>{window.pause=true;delete window.release;});
  try{
    await page.keyboard.type('R');
    await page.waitForFunction(()=>typeof window.release==='function');
    const samples=[];
    const check=async(prefix,preedit,steps)=>{
      const state=await read(),head=at+prefix.length;
      assert.equal(state.source,after.replace('JHello',prefix+'JHello'));
      assert.equal(state.saved,state.source);
      assert.deepEqual(state.selection,{anchor:head,head});
      assert.equal(state.undo,initial.undo+steps);
      assert.ok(state.pending,'The render must still be blocked');
      assert.ok(state.focused,'The paper input lost focus');
      samples.push({state,expected:prefix+preedit+'JHello'});
      return state.x;
    };
    const anchor=await check('R','',1);
    await compose('z');
    const z=await check('R','z',1);
    await compose('zhong');
    const zhong=await check('R','zhong',1);
    await compose('zhongwen');
    const end=await check('R','zhongwen',1);
    await compose('zhongwen',3);
    const middle=await check('R','zhongwen',1);
    await compose('');
    assert.equal(await check('R','',1),anchor);
    await compose('zhongwen');
    await insert('中文');
    const han=await check('R中文','',2);
    await page.keyboard.type('q');
    const next=await check('R中文q','',3);
    await page.keyboard.press('Backspace');
    assert.equal(await check('R中文','',4),han);
    await page.keyboard.press('Control+z');
    assert.equal(await check('R中文q','',3),next);
    await page.keyboard.press('Control+z');
    assert.equal(await check('R中文','',2),han);
    // A composition is its own undo boundary. Type the long run here so
    // normal typing coalescence cannot join it to the initial R.
    const long='abc'+'i'.repeat(28)+'j';
    await insert(long);
    const extended=await check('R中文'+long,'',3);
    // Reposition inside the live input while the last page is still stale.
    const context=await frame.locator('.folio-input-context').boundingBox();
    await page.mouse.click(context.x+.5,context.y+context.height/2);
    assert.equal((await read()).selection.head,at);
    await page.keyboard.press('ArrowRight');
    assert.equal((await read()).selection.head,at+1);
    await page.keyboard.press('Control+z');
    assert.equal(await check('R中文','',2),han);
    await page.keyboard.press('Control+z');
    assert.equal(await check('R','',1),anchor);
    await page.keyboard.press('Control+z');
    for(const {state,expected} of samples){
      assert.ok(state.visible,'Missing paper caret for '+expected);
      assert.equal(state.scroll,0);
      assert.equal(state.inputX,state.x);
      assert.equal(state.inputY,state.y);
      assert.equal(state.y,initial.y);
      assert.ok(state.text.includes(expected),JSON.stringify({expected,actual:state.text}));
    }
    assert.ok(initial.x<anchor&&anchor<z&&z<middle&&middle<zhong&&zhong<end);
    assert.ok(anchor<han&&han<next&&next<extended);
  }finally{
    await page.evaluate(()=>{window.pause=false;window.release?.();delete window.release;});
  }
  await ready();
  const restored=await read();
  assert.equal(restored.saved,after);
  assert.equal(restored.undo,initial.undo);
  assert.deepEqual(restored.selection,initial.selection);
  assert.ok(restored.focused&&!restored.pending);

  // The last row starts far beyond the length of the new paragraph. Its
  // old offset must never trim the new input or cover the old paragraph.
  const end=after.indexOf('End.')+4;
  await frame.evaluate(head=>folio.select({anchor:head,head}),end);
  const prior=await read();
  await page.keyboard.press('Enter');
  await compose('di');
  assert.equal((await read()).text,'di');
  await insert('第二段');
  const paragraph=await read();
  assert.equal(paragraph.text,'第二段');
  assert.equal(paragraph.saved,after.replace('End.','End.\n\n第二段'));
  assert.ok(paragraph.visible&&paragraph.x>prior.x);
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await ready();
  assert.equal((await read()).saved,after);
  await cdp.detach();
}

const host=createXeHost({trust:({source})=>source===first});
const fixtures=new Map();
const server=spawn(process.execPath,['scripts/serve.mjs','apps/web','0'],{windowsHide:true,stdio:['ignore','pipe','inherit']});
let browser;
try{
  const url=(await once(server.stdout,'data'))[0].toString().match(/http:\/\/127\.0\.0\.1:\d+\//)[0];
  let sessionId;
  for(const text of [first,after]){
    const probe=xeProbe(text);
    for(const source of [text,probe]){
      const result=await host.invoke(sessionId?'native_tex_update':'native_tex_open',
        {xeLayout:true,source,sessionId,files:[],mainFile:'main.tex'});
      sessionId??=result.sessionId;
      const bytes=await host.invoke('native_tex_render_pdf',{sessionId,sourceRevision:result.sourceRevision});
      fixtures.set(source,[...bytes]);
    }
  }
  await host.close();
  browser=await chromium.launch();
  const page=await browser.newPage({viewport:{width:1040,height:900}});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route(url+'fixture',route=>route.fulfill({contentType:'text/html',body:'<body style="margin:0"></body>'}));
  await page.goto(url+'fixture');
  await page.evaluate(({source,fixtures})=>{
    const el=document.createElement('iframe');
    el.style='display:block;border:0;width:100%;height:880px';
    const snapshots=new Map(fixtures);
    let stamp=0,text;
    window.saved=source;
    window.decline=true;
    el.folioHost={
      data:{source,engine:'xe',embedded:true,view:'paper',language:'en',name:'main.tex',zoom:95,assets:new Map()},
      runtime:{windowOwner:'fixture',async invoke(key,args){
        if(key==='native_tex_close')return;
        if(key==='native_tex_open'&&window.decline)return null;
        if(key==='native_tex_render_pdf'){
          if(window.pause)await new Promise(done=>window.release=done);
          const result=snapshots.get(text);
          if(!result)throw Object.assign(Error('Fixture failed'),{code:'xe_compile'});
          return Uint8Array.from(result);
        }
        text=args.source;
        return {sessionId:'fixture',sourceRevision:++stamp};
      }},
      ready(c){window.client=c;},state(s){window.latest=s;},
      sync(t){window.saved=t;return true;}
    };
    el.src='/folio/index.html?inspect';
    document.body.append(el);
  },{source:first,fixtures:[...fixtures]});
  await page.waitForFunction(()=>window.latest&&!latest.native);
  const frame=page.frames().find(f=>f.url().endsWith('index.html?inspect'));
  const ready=()=>frame.waitForFunction(()=>folio.layout.phase==='converged'&&folio.model.revision===folio.layout.revision);
  const click=async()=>{
    const [x,y]=await frame.evaluate(()=>{
      const c=folio.layout.lines[0].cells[0],r=document.getElementById('stack').getBoundingClientRect();
      return [r.x+(c.x+.2*c.width)*folio.scale,r.y+(c.y+.5*c.height)*folio.scale];
    });
    await page.mouse.click(x,y);
  };
  assert.equal(await frame.locator('#sheets canvas').count(),0);
  await page.evaluate(()=>{window.decline=false;client.command('typesetter');});
  await ready();
  assert.ok(await frame.evaluate(()=>document.activeElement===document.getElementById('input')),
    'Opening the first editable Xe sheet must restore the pending paper focus');
  const flow=await frame.evaluate(()=>{
    window.old=folio.layout.views;
    window.field=document.querySelector('math-field[data-native]');
    const {lines}=folio.layout;
    return {pages:[...new Set(lines.map(l=>l.page))],to:lines.at(-1).to,
      crossed:lines.at(-1).part===lines.find(l=>l.page===2)?.part};
  });
  assert.ok(flow.pages.length>=3&&flow.crossed);
  assert.equal(flow.to,first.indexOf('End.')+4);
  await click();
  await page.keyboard.type('J');
  await ready();
  assert.equal(await page.evaluate(()=>saved),after);
  assert.deepEqual(await frame.evaluate(()=>folio.layout.views.map((v,i)=>v===old[i])),flow.pages.map(p=>p!==1));
  assert.ok(await frame.evaluate(()=>field&&field===document.querySelector('math-field[data-native]')));
  await click();
  await page.evaluate(()=>window.pause=true);
  await page.keyboard.type('w');
  await page.waitForFunction(()=>window.release!==undefined);
  await page.keyboard.type('rong');
  await page.evaluate(()=>{window.pause=false;window.release();});
  await page.waitForFunction(()=>latest.phase==='error');
  assert.equal(await page.evaluate(()=>saved),after.replace('JHello','wrongJHello'));
  assert.equal(await page.evaluate(()=>latest.canExport),false);
  assert.ok(await frame.evaluate(()=>folio.layout.inputOnly&&folio.layout.views[1]===old[1]));
  await page.keyboard.press('Control+z');
  await ready();
  assert.equal(await page.evaluate(()=>saved),after);
  await blockedIme(page,frame,click,ready);
  await click();
  await page.evaluate(()=>{window.pause=true;delete window.release;});
  await frame.evaluate(()=>{
    const at=folio.model.source.indexOf('$y$');
    folio.select({anchor:at,head:at+3});
  });
  await page.keyboard.press('Enter');
  await frame.locator('math-field[data-lineae-editing]').waitFor({timeout:4000});
  await page.keyboard.press('End');
  await page.keyboard.type('z');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Q');
  assert.equal(await page.evaluate(()=>saved),after.replace('$y$','$yz$Q'));
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await page.evaluate(()=>{window.pause=false;window.release?.();});
  await ready();
  await click();
  await page.evaluate(()=>{window.pause=true;delete window.release;});
  await page.keyboard.type('$$');
  await frame.locator('math-field[data-lineae-editing]').waitFor({timeout:4000});
  await page.keyboard.type('a');
  await page.keyboard.press('Enter');
  assert.ok((await page.evaluate(()=>saved)).includes('\\[a\\]'));
  await page.evaluate(()=>{window.pause=false;window.release?.();});
  await page.evaluate(()=>client.close());
  assert.deepEqual(errors,[]);
  console.log('Xe Precision decline, retry, page reuse, delayed failure, blocked IME, undo and new display math passed.');
}finally{
  await browser?.close();
  await host.close();
  server.kill();
}
