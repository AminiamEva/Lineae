// npm run build && npm run build:folio && node tests/folio-xe-prose-browser.mjs
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {spawn} from 'node:child_process';
import {chromium} from 'playwright';
import {createXeHost} from '../scripts/folio-xe-host.mjs';
import {xeProbe} from '../apps/web/folio/xe-source.mjs';

const packageFile=String.raw`\ProvidesPackage{lineaeprose}
\newenvironment{lineaenote}{\begin{quote}}{\end{quote}}
\NewDocumentEnvironment{lineaerepeat}{+b}{#1\par#1}{}
\NewDocumentEnvironment{lineaeomit}{+b}{}{}
\endinput`;
const source=String.raw`\documentclass[fontset=fandol]{ctexart}
\usepackage{lineaeprose,amsmath,amsthm,booktabs,tcolorbox,multicol,xcolor,tikz}
\newtheorem{claim}{Claim}
\newenvironment{aside}{\begin{quote}}{\end{quote}}
\newcommand{\unknown}[1]{\fbox{#1}}
\begin{document}
\section{Opening}
Simple \textbf{Bold} \textit{Italic} \emph{Emphasis} \textcolor{red}{Red}.
中文段落。 Math $\frac{a+b}{c}$ afterwards.

\begin{itemize}
\item Listed item.
\item Second item.
\end{itemize}

\begin{tabular}{ll}\toprule Table & Cells\\\midrule Named & Detail\\\bottomrule\end{tabular}

\begin{claim}[Optional]
Theorem body.
\end{claim}

\begin{aside}
Custom body.
\end{aside}

\begin{tcolorbox}[title=Title]
Boxed body.
\end{tcolorbox}

\begin{multicols}{2}
Columns start.\columnbreak

Columns end.
\end{multicols}

Preceding text \unknown{Protected} Following text.

Notes here\footnote{Footnote text.} are useful.

\begin{tikzpicture}
\draw (0,0) rectangle (3,0.5);
\node at (1.5,0.25) {Diagram};
\end{tikzpicture}

\begin{lineaenote}
External package body.
\end{lineaenote}

\begin{lineaerepeat}
Twice.
\end{lineaerepeat}

\begin{lineaeomit}
Omitted.
\end{lineaeomit}

Final paragraph.

Left {\fontsize{14pt}{16pt}\selectfont \bfseries Delta} \textcolor[RGB]{0,0,255}{Azure}.
\textbf{Outer \textmd{Medium}} \\*[4pt]Below \raisebox{1pt}[2ex][1ex]{Raised}.
\makebox[5em][l]{Aligned} \fcolorbox[rgb]{1,0,0}[gray]{.5}{Border} end.
\end{document}`;
// Each target is a distinct source occurrence. The same word ("body") is
// printed by unrelated environments, and neither column starts a page.
const targets=['Opening','Bold','Italic','Emphasis','Red','中文段落','afterwards',
  'Listed item','Detail','Theorem body','Custom body','Boxed body','Columns start',
  'Columns end','Preceding text','Protected','Following text','Notes here','Footnote text.',
  'are useful','External package body','Final paragraph','Delta','Azure','Medium','Below','Raised','Aligned','Border'];
const edits=['External package body','Protected','Footnote text.','Theorem body',
  'Custom body','Boxed body','Columns end','Following text','Medium','Below','Azure'];
const insert=(text,at)=>text.slice(0,at)+'X'+text.slice(at);
const patches=edits.map(key=>[key,source.indexOf(key)+2]);
const allowed=new Set([source,...patches.map(([,at])=>insert(source,at))].flatMap(text=>[text,xeProbe(text)]));
let cleanPdf;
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
      assert.equal(args.files[0].path,'lineaeprose.sty');
      assert.equal(Buffer.from(args.files[0].bytes).toString(),packageFile);
    }
    const answer=await host.invoke(cmd,args);
    if(cmd==='native_tex_render_pdf'&&!cleanPdf)cleanPdf=answer.slice();
    return answer instanceof Uint8Array?[...answer]:answer;
  });
  await page.route(url+'fixture',route=>route.fulfill({contentType:'text/html',body:'<body style="margin:0"></body>'}));
  await page.goto(url+'fixture');
  await page.evaluate(({source,packageFile})=>{
    const el=document.createElement('iframe');
    el.style='display:block;border:0;width:100%;height:1120px';
    window.saved=source;
    el.folioHost={
      data:{source,engine:'xe',embedded:true,view:'paper',language:'en',name:'main.tex',zoom:95,
        assets:new Map([['lineaeprose.sty',new Blob([packageFile])]])},
      runtime:{invoke:window.dispatch,windowOwner:'example'},
      ready(c){window.client=c;},state(s){window.latest=s;},
      sync(t){window.saved=t;return true;}
    };
    el.src='/folio/index.html?inspect';
    document.body.append(el);
  },{source,packageFile});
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
    assert.ok(state.xe&&state.pdf&&state.current&&state.phase==='converged',JSON.stringify(state));
    assert.ok(state.objects.includes('math'),'The inline formula lost its native hit');
    assert.deepEqual(errors,[]);
  }

  async function point(offset){
    return frame.evaluate(pos=>{
      const {layout,scale}=folio,stack=document.getElementById('stack');
      const cells=layout.lines.flatMap(line=>line.cells).filter(c=>c.from===pos&&c.text);
      if(cells.length!==1)return;
      const cell=cells[0];
      const rect=stack.getBoundingClientRect();
      return [rect.x+(cell.x+cell.width*.2)*scale,rect.y+(cell.y+cell.height*.5)*scale];
    },offset);
  }
  async function click(offset){
    const xy=await point(offset);
    assert.ok(xy,'Missing cell at '+offset);
    await page.mouse.click(...xy);
    assert.deepEqual(await frame.evaluate(()=>folio.model.selection),{anchor:offset,head:offset});
  }

  await ready(source);
  // Unmapped diagram commands and rich text targets must reach the clean
  // PDF. Read actual shipout, independently of the model or its hit map.
  const printed=await frame.evaluate(async bytes=>{
    const pdfjs=await import('../vendor/pdfjs/legacy/build/pdf.mjs?v=4.10.38');
    const cMapUrl=new URL('../vendor/pdfjs/cmaps/',document.baseURI).href;
    const task=pdfjs.getDocument({data:new Uint8Array(bytes),cMapUrl,cMapPacked:true,isEvalSupported:false});
    try{
      const pdf=await task.promise,parts=[];
      for(let i=1;i<=pdf.numPages;i++){
        const p=await pdf.getPage(i);
        const {items}=await p.getTextContent();
        parts.push(...items.map(item=>item.str));
      }
      return parts.join('').replace(/\s/g,'');
    }finally{await task.destroy();}
  },[...cleanPdf]);
  for(const key of ['Diagram',...targets])
    assert.ok(printed.includes(key.replaceAll(' ','')),'Missing native ink for '+key+' in '+printed);
  assert.equal(await point(source.indexOf('\\draw')),undefined);
  assert.equal(printed.split('Twice.').length,3);
  assert.ok(!printed.includes('Omitted.'));
  // Mapping is unsafe both when the argument disappears and when it prints twice.
  for(const text of ['Twice.','Omitted.']){
    const start=source.indexOf(text);
    const count=await frame.evaluate(([from,to])=>folio.layout.lines.flatMap(l=>l.cells)
      .filter(c=>c.from<to&&c.to>from&&c.text).length,[start,start+text.length]);
    assert.equal(count,0,'Ambiguous source bound to native ink for '+text);
  }
  const missing=[];
  for(const key of targets){
    if(!await point(source.indexOf(key)))missing.push(key);
  }
  assert.deepEqual(missing,[],'Missing paper targets: '+missing.join(', '));
  for(const [key,offset] of patches){
    console.log('Xe native round trip',key);
    await click(offset);
    await page.keyboard.type('X');
    await ready(insert(source,offset));
    assert.equal(await frame.evaluate(()=>folio.model.selection.head),offset+1,key);
    assert.ok(await point(offset),'Edited glyph vanished in '+key);
    await page.keyboard.press('Control+z');
    await ready(source);
    assert.ok(await point(offset),'Lost the original target on undo in '+key);
  }
  await page.evaluate(()=>client.close());
  console.log('Xe native mixed prose checks passed',targets.length,'mapped targets,',patches.length,'edits and undos');
}finally{
  await browser?.close();
  await host.close();
  server.kill();
}
