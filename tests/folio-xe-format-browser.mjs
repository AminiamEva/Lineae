// npm run build && npm run build:folio && node tests/folio-xe-format-browser.mjs
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {spawn} from 'node:child_process';
import {chromium} from 'playwright';
import {createXeHost} from '../scripts/folio-xe-host.mjs';
import {xeProbe} from '../apps/web/folio/xe-source.mjs';

import {parse} from 'yaml';
import {compileKeybindings} from '../apps/web/src/editor/keybindings.mjs';
const settings=parse(readFileSync('apps/web/config.yaml','utf8')).keybindings;
const bindings=compileKeybindings(settings);
const base=String.raw`\documentclass{article}
\usepackage{xcolor,soul,amsmath}
\begin{document}
\textbf{\textcolor{red}{Original}} and Target plus Last $x$.

Math $x+y$ and $\begin{pmatrix}a&b\\c&d\end{pmatrix}$.
\end{document}`;
const styled=base.replace('Target','\\textbf{\\textcolor{red}{Target}}');
const merged=base.replace('Target','\\textbf{Original}');
const pasted=base.replace('Target','\\textbf{\\textcolor{red}{Original}}');
const plain=base.replace('Target','Original');
const indented=base.replace('\\textbf','\\noindent \\textbf');
const bold=base.replace('Target','\\textbf{Target}');
const italic=base.replace('Target','\\textit{Target}');
const boxed=base.replace('x+y','\\boxed{x+y}');
const colored=base.replace('x+y','x+\\textcolor{red}{y}');
const bmat=base.replaceAll('pmatrix','bmatrix');
const selectedMatrix=base.replace('x+y','\\begin{pmatrix}x+y\\end{pmatrix}');
const formulaPaste=base.replace('Target','$x+y$');
const mixedPaste=base.replace('Target','Last $x$');
const displayStyle=base.replace('x+y','\\displaystyle x+y');
const custom=base.replace('\\begin{pmatrix}','\\left[ \\begin{matrix}').replace('\\end{pmatrix}','\\end{matrix} \\right)');
const first=base.indexOf('\\textbf'),last=base.indexOf('\n\\end{document}');
const replaceAll=body=>base.slice(0,first)+body+base.slice(last);
const allowed=new Set([base,replaceAll('Q'),replaceAll('\\strut{}'),displayStyle,custom,formulaPaste,mixedPaste,styled,merged,pasted,plain,indented,bold,italic,boxed,colored,bmat,selectedMatrix].flatMap(t=>[t,xeProbe(t)]));
const host=createXeHost({trust:job=>job.source===base});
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
      assert.ok(allowed.has(args.source),'Unexpected TeX input '+args.source);
      assert.equal(args.mainFile,'main.tex');
      assert.equal(args.files.length,0);
    }
    const answer=await host.invoke(cmd,args);
    return answer instanceof Uint8Array?[...answer]:answer;
  });
  await page.route(url+'fixture',route=>route.fulfill({contentType:'text/html',body:'<body style="margin:0"></body>'}));
  await page.goto(url+'fixture');
  await page.evaluate(([source,scopes])=>{
    window.bindings={scopes:new Map(scopes),chordTimeoutMs:1500};
    const el=document.createElement('iframe');
    el.style='display:block;border:0;width:100%;height:1120px';
    window.saved=source;
    el.folioHost={
      data:{getBindings:()=>window.bindings,source,engine:'xe',embedded:true,view:'paper',language:'en',name:'main.tex',zoom:95,assets:new Map()},
      runtime:{invoke:window.dispatch,windowOwner:'example'},
      ready(c){window.client=c;},state(s){window.latest=s;},
      sync(t){window.saved=t;return true;}
    };
    el.src='/folio/index.html?inspect';
    document.body.append(el);
  },[base,[...bindings.scopes]]);
  await page.waitForFunction(()=>document.querySelector('iframe').contentWindow.folio);
  const f=page.frames().find(f=>f.url().endsWith('index.html?inspect'));
  const wait=async s=>{
    assert.equal(await page.evaluate(()=>saved),s);
    await f.waitForFunction(()=>folio.layout.phase==='converged'&&folio.layout.revision===folio.model.revision||parent.latest?.phase==='error',null,{timeout:45000});
    assert.equal(await f.evaluate(()=>folio.layout.phase),'converged');
    assert.ok(await f.evaluate(()=>folio.layout.lines.length));
  };
  const select=async text=>f.evaluate(text=>{
    const anchor=folio.model.source.indexOf(text); folio.select({anchor,head:anchor+text.length});
  },text);
  const action=async (key,v)=>page.evaluate(([k,v])=>client.command(k,v),[key,v]);
  await wait(base);
  // Simulate only OS clipboard transport. Keep Lineae's full payload, token and command handling.
  await f.evaluate(()=>Object.defineProperty(navigator,'clipboard',{value:{
    write:async records=>{window.records=records;},
    read:async()=>window.records,
    readText:async()=>await (await window.records[0].getType('text/plain')).text()
  }}));
  assert.equal(await f.evaluate(()=>document.querySelector('#input').disabled),false);
  assert.equal(await f.evaluate(()=>folio.model.selection.head),base.indexOf('Original'));
  await select('Target');
  await page.keyboard.press('Control+a');
  assert.equal(await f.evaluate(()=>document.activeElement.id),'input');
  await action('cut');await wait(replaceAll('\\strut{}'));
  await action('paste','keep');await wait(base);
  await action('undo');await wait(replaceAll('\\strut{}'));
  await action('undo');await wait(base);
  await page.keyboard.type('Q');await wait(replaceAll('Q'));
  await action('undo');await wait(base);
  await select('Original');await action('copy');
  for(const [mode,expected] of [['keep',pasted],['merge',merged],['text',plain]]){
    await select('Target');await action('paste',mode);await wait(expected);
    await action('undo');await wait(base);
  }
  for(const [text,expected] of [['$x+y$',formulaPaste],['Last $x$',mixedPaste]]){
    await select(text);await action('copy');
    await select('Target');await action('paste','keep');await wait(expected);
    await action('undo');await wait(base);
    await action('redo');await wait(expected);
    await action('undo');await wait(base);
  }
  const drag=async()=>{
    const [x,y,end]=await f.evaluate(()=>{
      const start=folio.model.source.indexOf('Target');
      const line=folio.layout.lines.find(l=>l.cells.some(c=>c.from===start));
      const first=line.cells.find(c=>c.from===start),last=line.cells.find(c=>c.to===start+6);
      const r=document.getElementById('stack').getBoundingClientRect();
      return [r.x+(first.x+.4)*folio.scale,r.y+line.base*folio.scale,r.x+(last.x+last.width-.4)*folio.scale];
    });
    await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(end,y,{steps:6});
    assert.equal(await page.evaluate(()=>saved),base);
    await page.mouse.up();
  };
  for(const sticky of [false,true]){
    await select('Original');await action('formatPainter',sticky);
    await page.waitForFunction(()=>latest.painting);
    await drag();
    await wait(styled);
    assert.equal(await page.evaluate(()=>latest.painting),sticky);
    if(sticky){await page.keyboard.press('Escape');await page.waitForFunction(()=>!latest.painting);}
    await action('undo');await wait(base);
  }
  const key=key=>page.keyboard.press(key);
  await select('Target');
  await key('Control+i');await wait(indented);
  assert.equal(await f.evaluate(()=>folio.model.source.slice(folio.model.selection.anchor,folio.model.selection.head)),'Target');
  await key('Control+z');await wait(base);
  await key('Control+y');await wait(indented);
  await key('Control+z');await wait(base);
  await select('Target');await key('Control+b');await wait(bold);
  await key('Control+z');await wait(base);
  await page.evaluate(()=>{
    const commands=bindings.scopes.get('editor');
    commands.find(c=>c.command==='toggleBold').first='ctrl+shift+q';
    commands.push({scope:'editor',command:'toggleItalic',first:'ctrl+e',second:'k'});
  });
  await select('Target');
  await key('Control+b');assert.equal(await page.evaluate(()=>saved),base);
  await key('Control+Shift+q');await wait(bold);
  await key('Control+z');await wait(base);
  await select('Target');await key('Control+e');await key('k');await wait(italic);
  await key('Control+z');await wait(base);
  await select('$x$');await key('Control+e');await key('e');
  await page.waitForFunction(()=>latest.math);
  const latex=()=>f.evaluate(()=>document.querySelector('math-field[data-lineae-editing]').value);
  assert.equal(await latex(),'x');
  await page.evaluate(()=>bindings.scopes.get('math').find(c=>c.command==='sqrt').first='ctrl+shift+q');
  await key('Control+Shift+q');
  assert.match(await latex(),/\\sqrt/);
  await key('Control+z');assert.equal(await latex(),'x');
  await key('Control+Shift+j');await wait(base);
  await select('$x+y$');await key('Control+e');await key('e');
  await page.waitForFunction(()=>latest.math);
  await key('End');await key('Shift+Home');await key('Control+m');
  assert.equal(await latex(),'\\begin{pmatrix}x+y\\end{pmatrix}');
  await page.keyboard.type('$');await wait(selectedMatrix);
  await action('undo');await wait(base);
  const bar=f.locator('.folio-math-tools');
  await select('$x+y$');
  await bar.locator('[data-command=boxed]').click();
  await wait(boxed);
  await action('undo');await wait(base);
  await select('$x+y$');await page.keyboard.press('Control+e');await page.keyboard.press('e');
  await page.waitForFunction(()=>latest.math,null);
  await page.keyboard.press('End');await page.keyboard.press('Shift+ArrowLeft');
  await bar.getByRole('button',{name:'red',exact:true}).click();
  await page.keyboard.press('Control+Shift+j');await wait(colored);
  await action('undo');await wait(base);
  const mathMenu=async(prefix,command)=>{
    const rect=await f.evaluate(prefix=>{
      const n=folio.layout.objects.find(c=>folio.model.source.startsWith(prefix,c.from));
      return document.querySelector('math-field[data-from="'+n.from+'"]').getBoundingClientRect().toJSON();
    },prefix);
    await page.mouse.click(rect.x+rect.width/2,rect.y+rect.height/2,{button:'right'});
    await f.locator('#folio-context [data-action="'+command+'"]').click({timeout:5000});
  };
  await mathMenu('$x+y$','display-style');
  await page.keyboard.press('Control+Shift+j');await wait(displayStyle);
  await action('undo');await wait(base);
  await mathMenu('$\\begin{pmatrix}','matrix-custom');
  await page.keyboard.type('[)');
  await page.keyboard.press('Control+Shift+j');await wait(custom);
  await action('undo');await wait(base);
  await mathMenu('$\\begin{pmatrix}','matrix-bmatrix');
  await wait(bmat);
  await action('undo');await wait(base);
  assert.deepEqual(errors,[]);
  await page.evaluate(()=>client.close());
  console.log('Xe typography, clipboard, format painter and keyboard shortcuts passed.');
}finally{await browser?.close();await host.close();server.kill();}
