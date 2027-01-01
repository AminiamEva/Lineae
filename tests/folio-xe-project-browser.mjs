// npm run build:folio && node tests/folio-xe-project-browser.mjs
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {spawn} from 'node:child_process';
import {chromium} from 'playwright';
import {createXeHost} from '../scripts/folio-xe-host.mjs';
import {parse,projectProfile} from '../apps/web/folio/parse.mjs';
import {xeEntryProbe,xeProbe} from '../apps/web/folio/xe-source.mjs';

const root=String.raw`\documentclass{article}
\usepackage[numbers]{natbib}
\usepackage{cleveref}
\newcommand{\chapterstyle}[1]{\textbf{#1}}
\begin{document}
\section{First}\label{one}
\input{a/same}
\section{Second}\label{two}
\input{b/same}
\begin{thebibliography}{9}
\bibitem{alpha} First book.
\bibitem{beta} Second book.
\bibitem{delta} Third book.
\end{thebibliography}
\end{document}`;
const source=String.raw`\chapterstyle{Live text} and \ref{one}.

Books \citep[see][p.~3]{alpha, beta} [note].

\crefrange{one}{two}

\begin{tabular}{ll}A & B\\ C & D\\\end{tabular}`;
const typed=source.replace('Live','XLive'),linked=typed.replace('{one}','{two}');
const cited=linked.replace('alpha, beta','alpha, delta');
const ranged=cited.replace('{one}{two}','{two}{one}');
const pasted=ranged.replace('A & B'+String.raw`\\`+' C & D',String.raw`e & f\\ \lbrack{}g] & h`);
const rowCopy=ranged.replace('C & D','A & B');
const profile={xe:true,inherited:projectProfile(root,true)};
const allowed=new Map([source,typed,linked,cited,ranged,pasted,rowCopy].map(s=>[s,xeProbe(s,parse(s,profile),true)]));
const host=createXeHost({trust:job=>job.source===root});
const server=spawn(process.execPath,['scripts/serve.mjs','apps/web','0'],{windowsHide:true,stdio:['ignore','pipe','inherit']});
let browser;
try{
  const url=(await once(server.stdout,'data'))[0].toString().match(/http:\/\/127\.0\.0\.1:\d+\//)[0];
  browser=await chromium.launch();
  const page=await browser.newPage({viewport:{width:1280,height:1150}});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  let lastClean;
  await page.exposeFunction('dispatch',async(cmd,args)=>{
    if(cmd==='native_tex_open'||cmd==='native_tex_update'){
      assert.equal(args.mainFile,'main.tex');
      const files=new Map(args.files.map(f=>[f.path,Buffer.from(f.bytes).toString()]));
      assert.equal(files.size,2);
      assert.equal(files.get('a/same.tex'),source);
      const text=files.get('b/same.tex');
      if(args.source===root){
        assert.ok(allowed.has(text),'Unexpected input '+text);
        lastClean=text;
      }else{
        assert.equal(args.source,xeEntryProbe(root));
        assert.equal(text,allowed.get(lastClean));
      }
    }
    const answer=await host.invoke(cmd,args);
    return answer instanceof Uint8Array?[...answer]:answer;
  });
  await page.route(url+'fixture',route=>route.fulfill({contentType:'text/html',body:'<body style="margin:0"></body>'}));
  await page.goto(url+'fixture');
  await page.evaluate(({source,root})=>{
    const el=document.createElement('iframe'),path='b/same.tex';
    el.style='display:block;border:0;width:100%;height:1120px';
    window.saved=source;
    el.folioHost={
      data:{source,path,engine:'xe',embedded:true,view:'paper',language:'en',name:'same.tex',zoom:95,project:true,
        entry:{source:root,mainFile:'main.tex',path},
        assets:new Map([['main.tex',new Blob([root])],['a/same.tex',new Blob([source])]])},
      runtime:{invoke:window.dispatch,windowOwner:'fixture'},
      ready(c){window.client=c;},state(s){window.latest=s;},
      sync(t){window.saved=t;return true;}
    };
    el.src='/folio/index.html?inspect';
    document.body.append(el);
  },{source,root});
  await page.waitForFunction(()=>window.client);
  const frame=page.frames().find(f=>f.url().endsWith('index.html?inspect'));
  async function ready(expected){
    assert.equal(await page.evaluate(()=>saved),expected);
    await frame.waitForFunction(()=>folio.layout.phase==='converged'&&folio.layout.revision===folio.model.revision||
      parent.latest?.phase==='error',null,{timeout:60000});
    const state=await frame.evaluate(()=>({current:folio.layout.source===parent.saved,
      pdf:folio.layout.pdfBacked,xe:folio.layout.xe,phase:folio.layout.phase,
      reason:document.querySelector('#typesetter').title}));
    assert.ok(state.xe&&state.pdf&&state.current&&state.phase==='converged',JSON.stringify(state));
    assert.equal(lastClean,expected);
    assert.deepEqual(errors,[]);
  }
  async function point(text){
    return frame.evaluate(text=>{
      const {layout,scale,model}=folio,offset=model.source.indexOf(text);
      const cells=layout.lines.flatMap(l=>l.cells).filter(c=>c.from===offset);
      if(cells.length!==1)throw Error('Expected one editable occurrence of '+text+' in '+JSON.stringify(layout.lines.map(l=>l.cells.map(c=>c.from))));
      const c=cells[0],r=document.querySelector('#stack').getBoundingClientRect();
      return [r.x+(c.x+.2*c.width)*scale,r.y+(c.y+.5*c.height)*scale];
    },text);
  }
  await ready(source);
  await page.mouse.click(...await point('Live'));
  await page.keyboard.type('X');
  await ready(typed);
  await page.mouse.dblclick(...await point('\\ref'));
  const key=frame.locator('dialog[open] input[name=key]');
  assert.equal(await key.inputValue(),'one');
  await key.fill('two');await key.press('Enter');
  await ready(linked);
  await page.mouse.dblclick(...await point('\\citep'));
  assert.equal(await key.inputValue(),'alpha, beta');
  await key.fill('alpha, delta');await key.press('Enter');
  await ready(cited);
  await page.mouse.click(...await point('\\crefrange'));
  await page.keyboard.press('Enter');
  const endKey=frame.locator('dialog[open] input[name=key2]');
  assert.equal(await key.inputValue(),'one');
  assert.equal(await endKey.inputValue(),'two');
  await key.fill('two');await endKey.fill('one');await endKey.press('Enter');
  await ready(ranged);
  await point('[note]');
  const selectRow=async text=>{
    await page.mouse.click(...await point(text),{button:'right'});
    await frame.locator('#folio-context [data-action=selectRow]').click();
  };
  const transfer=type=>frame.evaluate(type=>{
    if(type==='copy')window.clip=new DataTransfer();
    document.querySelector('#input').dispatchEvent(new ClipboardEvent(type,{bubbles:true,cancelable:true,clipboardData:clip}));
    return clip.getData('text/plain');
  },type);
  await selectRow('A & B');
  assert.equal(await transfer('copy'),'A\tB');
  await selectRow('C & D');
  await transfer('paste');await ready(rowCopy);
  await page.keyboard.press('Control+z');await ready(ranged);
  await page.mouse.click(...await point('A & B'));
  await frame.evaluate(()=>{
    const clipboardData=new DataTransfer();
    clipboardData.setData('text/plain','e\tf\r\n[g]\th\r\n');
    document.querySelector('#input').dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData}));
  });
  await ready(pasted);
  await point('\\lbrack{}');
  await page.keyboard.press('Control+z');await ready(ranged);
  await page.keyboard.press('Control+z');await ready(cited);
  await page.keyboard.press('Control+z');await ready(linked);
  await page.keyboard.press('Control+Shift+z');await ready(cited);
  await page.keyboard.press('Control+Shift+z');await ready(ranged);
  await page.keyboard.press('Control+Shift+z');await ready(pasted);
  await page.evaluate(()=>client.close());
  console.log('Xe chapter, inherited macro, reference, table paste and history passed');
}finally{
  await browser?.close();
  await host.close();
  server.kill();
}
