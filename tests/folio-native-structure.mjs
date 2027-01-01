// Trusted, fixed fixtures only. Isolated browser, no network or user profile.
import assert from 'node:assert/strict';
import {launchFolio} from '../scripts/folio-native.mjs';
import {source} from '../apps/web/folio/sample.mjs';
import {DEFAULT_DOCUMENT_SOURCE} from '../apps/web/src/editor/default-document.mjs';

const mixed=String.raw`\documentclass[fontset=fandol]{ctexart}
\usepackage{graphicx}
\begin{document}
开头编辑器接着编辑器。

\begin{itemize}
\item Alpha
\item Beta
\item
\end{itemize}

\begin{tabular}{ll}
A & B \\
 & C \\
\end{tabular}

\mbox{Unmapped}

Before \mbox{Island} After.

中文$x$\textbf{中文}。

Tail here.
\end{document}
`;
const wrappers=String.raw`\documentclass[fontset=fandol]{ctexart}
\usepackage{amsmath,xcolor,multicol}
\newenvironment{myblock}[1]{\par\noindent\textbf{#1}\par\begingroup\color{blue}}{\par\endgroup}
\newenvironment{nested}{\begin{quote}}{\end{quote}}
\newtheorem{result}{结论}
\begin{document}
\begin{myblock}{编者按}
需要编辑的正文。 Text with $x^2$ near it.

Another paragraph inside.
\begin{nested}
Inside nested block.
\end{nested}
Final prose.
\end{myblock}

\begin{result}[Mean Value]\label{th:mean}
自定义定理的内容。 A second test.
\[
  \sum_{k=1}^n k = \frac{n(n+1)}{2}
\]
定理的结尾。
\end{result}

\begin{minipage}{0.6\linewidth}
A short minipage with $x$ and $y+1$. Some text in this narrow area wraps across several lines.
\end{minipage}

\begin{multicols}{2}
First column text.

Second column text.

Third column text.
\end{multicols}

Last normal text.
\end{document}`;
const sentence='这是一段测试文字，在论文里讨论实现、表示与证明。';
const crossing=String.raw`\documentclass[fontset=fandol]{ctexart}
\usepackage{amsmath}
\begin{document}
`+Array.from({length:3},(_,i)=>'\\section{对照实验 '+(i+1)+'}\n\n'+
  ('本段检验字形 $f(x)=x^2$ 和间距。 '+sentence.repeat(2)+'\n\n').repeat(16)+'编写中'+(i+1)+'。'
).join('\n\n\\newpage\n\n')+'\n\\end{document}';
const fullPage=DEFAULT_DOCUMENT_SOURCE.replace('\\end{document}',
  Array.from({length:22},(_,i)=>sentence+'$x+'+i+'$'+sentence).join('\n\n')+'\n\\end{document}');
const margins=n=>String.raw`\documentclass[a4paper]{article}
\usepackage[top=2cm,left=1cm,right=1cm,bottom=4cm]{geometry}
\begin{document}
`+Array.from({length:n},(_,i)=>'Baseline '+i+'.').join('\n\n')+'\n\\end{document}';
const {page,close}=await launchFolio({inspect:true,headless:true,trust:({source:s})=>
  [source,mixed,wrappers,crossing,fullPage,margins(53),margins(1)].includes(s)});
const errors=[];
page.on('pageerror',e=>errors.push(e.message));
const current=()=>page.evaluate(()=>folio.model.source);
const selection=()=>page.evaluate(()=>folio.model.selection);
const press=k=>page.keyboard.press(k);
async function ready(){
  await page.waitForFunction(()=>window.folio?.layout?.phase==='converged'&&folio.layout.revision===folio.model.revision||
    document.querySelector('#typesetter').textContent.includes('error'),null,{timeout:45000});
  assert.equal(await page.locator('#typesetter').textContent(),'LuaLaTeX',await page.locator('#typesetter').getAttribute('title'));
  assert.deepEqual(errors,[]);
}
async function point(pos,t=.2){
  return page.evaluate(({pos,t})=>{
    const {layout,scale}=folio;
    const cell=layout.lines.flatMap(l=>l.cells).find(c=>c.from===pos)??
      layout.lines.find(l=>l.from===pos&&!l.cells.length);
    if(!cell)throw Error('No target for '+pos);
    const paper=document.getElementById('paper');
    paper.scrollTop=cell.y*scale-paper.clientHeight/2;
    const rect=document.getElementById('stack').getBoundingClientRect();
    return [rect.x+(cell.x+t*cell.width)*scale,rect.y+(cell.y+cell.height*.55)*scale];
  },{pos,t});
}
async function hit(text,offset=0){
  const pos=(await current()).indexOf(text)+offset;
  assert.ok(pos>=offset);
  await page.mouse.click(...await point(pos));
  assert.equal((await selection()).head,pos);
}
async function history(key,expected){
  await press(key);
  assert.equal(await current(),expected);
  await ready();
}
async function replay(before,after){
  await history('Control+z',before);
  await history('Control+y',after);
  await history('Control+z',before);
}
async function paste(text){
  await page.evaluate(value=>{
    const data=new DataTransfer();
    data.setData('text/plain',value);
    document.activeElement.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));
  },text);
}
const action=key=>page.locator('[data-action="'+key+'"]:visible').first().click({timeout:3000});
async function png(key,color){
  const bytes=await page.evaluate(color=>{
    const c=document.createElement('canvas');
    c.width=280;c.height=30;
    const ctx=c.getContext('2d');
    ctx.fillStyle=color;ctx.fillRect(0,0,c.width,c.height);
    return c.toDataURL('image/png').split(',')[1];
  },color);
  const before=await current();
  const [chooser]=await Promise.all([page.waitForEvent('filechooser',{timeout:5000}),action(key)]);
  await chooser.setFiles({name:'modes.png',mimeType:'image/png',buffer:Buffer.from(bytes,'base64')});
  // setFiles dispatches change before async image validation commits.
  // The old revision can still be converged at this point.
  await page.waitForFunction(source=>folio.model.source!==source,before);
  await ready();
}
async function imageColor(path){
  return page.evaluate(path=>{
    const image=folio.layout.objects.find(c=>c.atom.path===path);
    if(!image)throw Error('Image without native position: '+path);
    const [sheet]=document.querySelectorAll('#sheets canvas');
    const view=folio.layout.views[0],k=sheet.width/view.width;
    return Array.from(sheet.native.bitmap.getContext('2d').getImageData((image.x+image.width*.5-view.left)*k,
      (image.y+image.height*.5)*k,1,1).data);
  },path);
}
try{
  await ready();
  await hit('plucked');
  await page.keyboard.type('one two three ');
  await ready();
  const words=source.replace('plucked','one two three plucked');
  assert.equal(await current(),words);
  await replay(source,words);
  await hit('moves',2);
  await page.keyboard.type('xy');await press('Backspace');
  await ready();
  assert.equal(await current(),source.replace('moves','moxves'));
  await history('Control+z',source.replace('moves','moxyves'));
  await history('Control+z',source);
  await hit('plucked');
  await paste('A & B 100% ');
  const pasted=source.replace('plucked','A \\& B 100\\% plucked');
  assert.equal(await current(),pasted);
  await ready();
  await replay(source,pasted);
  console.log('Natural spaces, backspace, escaped paste and exact undo/redo');
  await hit('first mode',3);
  await press('Enter');
  const list=source.replace('first mode','fir\n\\item st mode');
  assert.equal(await current(),list);
  await ready();
  assert.equal(await page.evaluate(()=>new Set(folio.layout.lines.filter(l=>l.block.type==='list').map(l=>l.part)).size),3);
  await press('Backspace');assert.equal(await current(),source);
  await ready();
  await history('Control+z',list);await history('Control+z',source);
  console.log('List split, merge and history');
  await hit('Fundamental',3);
  await press('Tab');
  const selected=await selection();
  assert.equal(source.slice(selected.anchor,selected.head),'$2L$');
  await press('Shift+Tab');await press('ArrowLeft');
  await action('column');await ready();
  const expanded=await current();
  assert.ok(expanded.includes('{lccc}'));
  assert.equal(await page.evaluate(()=>folio.layout.lines.filter(l=>l.block.type==='table').length),16);
  const blank=await page.evaluate(()=>folio.model.doc.blocks.find(b=>b.type==='table').rows[1][1].bodyFrom);
  await page.mouse.click(...await point(blank));
  assert.equal((await selection()).head,blank);
  await page.keyboard.type('Cell');
  assert.equal(await current(),expanded.slice(0,blank)+'Cell'+expanded.slice(blank));
  await ready();
  await history('Control+z',expanded);
  console.log('Added column with native positions for all 16 cells, edited a blank cell');
  await history('Control+z',source);
  await hit('plucked');
  await png('image','#ef1234');
  const inserted=await current();
  assert.ok(inserted.includes('{modes-2.png}'));
  assert.deepEqual(await imageColor('modes-2.png'),[239,18,52,255]);
  const pathStart=inserted.indexOf('\\includegraphics');
  await page.mouse.click(...await point(pathStart));
  await png('replace','#378222');
  const replaced=inserted.replace('modes-2.png','modes-3.png');
  assert.equal(await current(),replaced);
  assert.deepEqual(await imageColor('modes-3.png'),[55,130,34,255]);
  await history('Control+z',inserted);
  assert.deepEqual(await imageColor('modes-2.png'),[239,18,52,255]);
  await history('Control+y',replaced);
  assert.deepEqual(await imageColor('modes-3.png'),[55,130,34,255]);
  await history('Control+z',inserted);
  await history('Control+z',source);
  console.log('PNG add and replace with two resource changes, undo and redo (pixel samples)');
  // Record paints before opening the file. A settled-only screenshot misses
  // an opaque macro rendered as a source label for a single draft frame.
  await page.evaluate(source=>{
    window.rawLabels=[];
    const draw=CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText=function(text,...args){
      if(String(text).includes('\\mbox'))rawLabels.push(text);
      return draw.call(this,text,...args);
    };
    folio.open({name:'structure.tex',source,assets:new Map()});
  },mixed);
  await ready();
  assert.deepEqual(await page.evaluate(()=>rawLabels),[],'paper must not paint source labels while loading');
  assert.ok(await page.evaluate(()=>{
    const {layout,model}=folio;
    const box=layout.objects.find(c=>model.source.slice(c.from,c.to)==='\\mbox{Island}');
    const sheet=document.querySelector('#sheets canvas'),view=layout.views[0],k=sheet.width/view.width;
    const ink=sheet.native.bitmap.getContext('2d').getImageData(
      (box.x-view.left)*k,box.y*k,box.width*k,box.height*k).data;
    return ink.some((value,i)=>i%4===0&&value<128);
  }),'the inline box must still have visible TeX ink');
  for(const word of ['Before','After.']){
    await hit(word,2);
    await page.keyboard.type('X');
    assert.equal(await current(),mixed.replace(word,word.slice(0,2)+'X'+word.slice(2)));
    await ready();
    await history('Control+z',mixed);
  }
  assert.deepEqual(await page.evaluate(()=>rawLabels),[],'editing or undo must not expose the inline command');
  console.log('Native neighbours of opaque inline ink remain editable without flashing source');
  await hit('中文$x$');
  await press('Shift+End');
  const gap=await page.evaluate(()=>{
    const {layout}=folio,sheet=document.querySelector('#sheets canvas'),view=layout.views[0];
    const at=folio.model.source.indexOf('$x$');
    const row=layout.lines.find(l=>l.cells.some(c=>c.from===at));
    const i=row.cells.findIndex(c=>c.from===at),left=row.cells[i],right=row.cells[i+1];
    const x=(left.x+left.width+right.x)/2,y=right.y+right.height/2;
    const k=sheet.width/view.width;
    return {width:right.x-left.x-left.width,
      pixel:[...sheet.getContext('2d').getImageData((x-view.left)*k,y*k,1,1).data]};
  });
  assert.ok(gap.width>1&&gap.pixel[1]>gap.pixel[0],'selection must bridge math and formatted prose '+JSON.stringify(gap));
  const at=mixed.lastIndexOf('编辑器');
  await page.mouse.dblclick(...await point(at+1));
  assert.deepEqual(await selection(),{anchor:at,head:at+3});
  await press('Backspace');
  const shorter=mixed.slice(0,at)+mixed.slice(at+3);
  assert.equal(await current(),shorter);
  await ready();
  await replay(mixed,shorter);
  await hit('Alpha',2);
  await page.keyboard.type('Z');
  assert.equal(await current(),mixed.replace('Alpha','AlZpha'));
  await ready();
  await history('Control+z',mixed);
  console.log('Chinese word boundary, occurrence, list editing');
  const secondBlank=await page.evaluate(()=>folio.model.doc.blocks.find(b=>b.type==='table').rows[1][0].bodyFrom);
  await page.mouse.click(...await point(secondBlank));assert.equal((await selection()).head,secondBlank);
  await page.keyboard.type('ZZ');
  assert.equal(await current(),mixed.slice(0,secondBlank)+'ZZ'+mixed.slice(secondBlank));
  await ready();
  await history('Control+z',mixed);
  await hit('Tail here.');
  await action('table');
  await page.waitForFunction(()=>document.querySelector('#typesetter').textContent==='Draft · empty object',null,{timeout:30000});
  const empty=await current();
  const slots=await page.evaluate(()=>{
    const block=folio.model.doc.blocks.find(b=>b.type==='table'&&b.columns==='lll');
    const parts=new Set(folio.layout.lines.map(l=>l.part));
    return block.rows.flat().map(p=>({pos:p.bodyFrom,mapped:parts.has(p)}));
  });
  assert.ok(await page.locator('#pdf').isDisabled());
  assert.equal(slots.length,9);
  assert.ok(slots.every(s=>s.mapped));
  assert.equal((await selection()).head,slots[0].pos);
  const baselines=()=>page.evaluate(()=>folio.layout.lines.filter(l=>l.block.columns==='lll').map(l=>l.base));
  let partial;
  for(const value of ['A','B','C']){
    if(value==='C'){await press('Tab');await press('Tab');await press('Tab');}
    await page.keyboard.type(value);
    if(value==='A'){
      await ready();
      partial=await baselines();
      assert.equal(partial.length,9);
      const blank=slots[3].pos+1;
      await page.mouse.click(...await point(blank));
      assert.equal((await selection()).head,blank);
    }
  }
  const populated=await current();
  const expected=['A','B','C'].reduceRight((text,v,i)=>{
    const pos=slots[i*3].pos;
    return text.slice(0,pos)+v+text.slice(pos);
  },empty);
  assert.equal(populated,expected);
  await ready();
  (await baselines()).forEach((base,i)=>assert.ok(Math.abs(base-partial[i])<.01,'blank row moved after input'));
  assert.equal(await page.evaluate(()=>folio.layout.lines.filter(l=>l.block.columns==='lll').length),9);
  assert.deepEqual(await page.evaluate(()=>{
    const b=folio.model.doc.blocks.find(b=>b.columns==='lll');
    return b.rows.map(row=>row[0].runs[0]?.text);
  }),['A','B','C']);
  console.log('Empty grid stays editable, one printed row restores native clicks and Tab without baseline drift');
  for(let i=0;i<3;i++)await press('Control+z');
  assert.equal(await current(),empty);
  await history('Control+z',mixed);
  await hit('Tail here.',4);
  const priorTarget=await page.evaluate(()=>{
    const target=()=>folio.layout.targets?.find(t=>folio.model.source.slice(t.from,t.to)==='\\mbox{Unmapped}');
    document.getElementById('input').addEventListener('keydown',()=>{
      window.draftTarget=target();
    },{once:true});
    return target();
  });
  assert.ok(priorTarget);
  await press('Enter');
  assert.deepEqual(await page.evaluate(()=>window.draftTarget),priorTarget,'keep the untouched source target above a split');
  await history('Control+z',mixed);
  await hit('Tail here.');
  const hidden=()=>page.evaluate(()=>{
    const {doc}=folio.model;
    const {layout,scale}=folio;
    const raw=doc.blocks.find(b=>b.type==='raw');
    if(layout.lines.find(l=>l.block===raw))throw Error('Expected an opaque command');
    const view=layout.views[0],dl=view.dl;
    const row=dl.lines.find(l=>l.items.filter(g=>g[0]==='g').map(g=>String.fromCodePoint(g[2])).join('')==='Unmapped');
    const g=row.items.find(i=>i[0]==='g');
    const k=view.width/dl.page_width;
    const x=view.left+g[4]*k,y=(g[5]-row.h/2)*k;
    const paper=document.getElementById('paper');
    paper.scrollTop=y*scale-paper.clientHeight/2;
    const rect=document.getElementById('stack').getBoundingClientRect();
    return [rect.x+x*scale,rect.y+y*scale];
  });
  await page.mouse.click(...await hidden());
  assert.equal(await page.evaluate(()=>document.activeElement.id==='input'||folio.cm.hasFocus),false);
  await page.keyboard.type('x');
  assert.equal(await current(),mixed,'Typing after an unmapped click must not write to the old paragraph');
  await hit('Tail here.');
  await page.evaluate(()=>folio.action('split'));
  await page.evaluate(()=>folio.cm.focus());
  assert.equal(await page.evaluate(()=>folio.cm.hasFocus),true);
  await page.mouse.click(...await hidden());
  await page.keyboard.type('x');
  assert.equal(await current(),mixed,'Single click must not arm an implicit Source replacement');
  await page.mouse.dblclick(...await hidden());
  await page.waitForFunction(()=>folio.cm.hasFocus,null,{timeout:3000});
  assert.equal(await page.evaluate(()=>{
    const {from,to}=folio.cm.state.selection.main;
    return folio.cm.state.sliceDoc(from,to);
  }),'\\mbox{Unmapped}');
  assert.equal(await page.evaluate(()=>document.body.dataset.view),'split');
  await page.evaluate(()=>folio.action('paper'));
  await ready();
  await page.mouse.dblclick(...await point(mixed.indexOf('\\mbox{Island}')));
  const local=page.locator('#stack .source-fragment .cm-content');
  await local.waitFor({timeout:3000});
  assert.equal(await local.evaluate(el=>el.cmView.view.state.doc.toString()),'\\mbox{Island}');
  await press('Escape');
  assert.equal(await local.count(),0);
  await page.mouse.dblclick(...await hidden());
  await local.waitFor({timeout:3000});
  assert.equal(await page.evaluate(()=>document.body.dataset.view),'paper');
  assert.deepEqual(await local.evaluate(el=>[el===document.activeElement,el.cmView.view.state.doc.toString()]),[true,'\\mbox{Unmapped}']);
  await press('End');await press('ArrowLeft');await page.keyboard.type('X');
  assert.equal(await current(),mixed.replace('Unmapped','UnmappedX'));
  await press('Control+z');assert.equal(await current(),mixed);
  await press('Control+y');assert.equal(await current(),mixed.replace('Unmapped','UnmappedX'));
  await press('Control+z');assert.equal(await current(),mixed);
  assert.deepEqual(await page.evaluate(()=>rawLabels),[],'even structural edits must not paint opaque source');
  assert.deepEqual(errors,[]);
  console.log('Unmapped native ink disarms old input and opens only the corresponding source');
  await page.evaluate(source=>folio.open({name:'nested.tex',source,assets:new Map()}),wrappers);
  assert.equal(await local.count(),0);
  await page.evaluate(()=>folio.action('paper'));
  await ready();
  for(const phrase of ['需要编辑','Another','Inside nested','Final prose','自定义定理','A second','定理的结尾',
    'A short','narrow area','First column','Second column','Third column']){
    await hit(phrase,1);
  }
  await hit('需要编辑',2);
  await page.keyboard.insertText('继续');
  const changed=wrappers.replace('需要编辑','需要继续编辑');
  assert.equal(await current(),changed);
  await ready();
  await replay(wrappers,changed);
  await hit('Another paragraph',7);
  await press('Enter');
  await page.keyboard.type('New');
  assert.equal(await current(),wrappers.replace('Another paragraph','Another\n\n Newparagraph'));
  await ready();
  await press('Control+z');
  await history('Control+z',wrappers);
  await hit('Final prose.');
  await press('Shift+End');
  await press('Backspace');
  await page.keyboard.insertText('末段');
  assert.equal(await current(),wrappers.replace('Final prose.','末段'));
  await ready();
  await press('Control+z');
  await history('Control+z',wrappers);
  assert.deepEqual(errors,[]);
  console.log('Nested prose, generated theorem label, compressed CJK glue, minipage math and two columns');
  await hit('Final prose.');
  await press('End');
  await press('Enter');
  await ready();
  await page.keyboard.insertText('新段');
  assert.equal(await current(),wrappers.replace('Final prose.','Final prose.\n\n新段'));
  await ready();
  await press('Control+z');
  await history('Control+z',wrappers);
  await hit('Another paragraph');
  const exposed=await page.evaluate(()=>{
    const from=folio.model.selection.head,insert='\\iffalse Hidden\\fi ';
    folio.cm.dispatch({changes:{from,insert},selection:{anchor:from+insert.length}});
    if(!folio.model.source.includes(insert))throw Error('source change was not applied');
    const pos=folio.model.source.indexOf('Hidden');
    return folio.layout.lines.some(l=>l.stops.some(s=>s.pos===pos));
  });
  assert.equal(exposed,false,'a previous placement cannot authorize text inside a newly introduced conditional');
  await pageContinuation();
  await page.evaluate(source=>folio.open({name:'append.tex',source,assets:new Map()}),fullPage);
  await page.evaluate(()=>folio.action('paper'));
  await ready();
  await press('Control+End');
  await page.evaluate(()=>{
    const views=folio.layout.views;
    window.addEventListener('keyup',()=>{
      const {layout}=folio;
      window.appendFrame=[views===layout.views,layout.pages,layout.lines.at(-1).page];
    },{once:true});
  });
  await press('Enter');
  assert.deepEqual(await page.evaluate(()=>appendFrame),[true,2,2],
    'Enter after the last full line keeps TeX ink and starts a provisional sheet');
  await page.keyboard.insertText('继续输入');
  await ready();
  assert.equal(await page.evaluate(()=>folio.layout.pages),2);
  await hit('继续输入');
  await page.evaluate(source=>folio.open({name:'margins.tex',source,assets:new Map()}),margins(53));
  await page.evaluate(()=>folio.action('paper'));
  await ready();
  await press('Control+End');
  await page.evaluate(()=>{
    const {views}=folio.layout;
    const v=views[0],footer=v.dl.other.find(g=>g[0]==='g');
    const footerY=footer[5]*v.width/v.dl.page_width;
    document.activeElement.addEventListener('paste',()=>queueMicrotask(()=>{
      const {layout}=folio;
      const rows=layout.lines.filter(l=>l.local&&l.page===1);
      window.spill=[layout.views===views,rows.length>0,rows.every(l=>l.y+l.height<footerY),layout.lines.at(-1).page];
    }),{once:true});
  });
  await paste(('\n\n'+'X'.repeat(42)).repeat(15));
  assert.deepEqual(await page.evaluate(()=>spill),[true,true,true,2],'preserve native footer on asymmetric pages');
  await page.evaluate(source=>folio.open({name:'tall.tex',source,assets:new Map()}),margins(1));
  await page.evaluate(()=>folio.action('paper'));
  await ready();
  assert.ok(await page.evaluate(()=>{
    const from=folio.model.source.indexOf('Baseline 0.')+'Baseline 0.'.length;
    folio.cm.dispatch({changes:{from,insert:'\\raisebox{3cm}{Tall}\n\nNext'},selection:{anchor:from}});
    const row=folio.layout.lines[0];
    return folio.model.source.includes('Tall')&&row.y>=0&&(row.page??1)===1;
  }),'a taller first box cannot reuse a baseline above the page');
}finally{await close();}

async function pageContinuation(){
  await page.evaluate(source=>folio.open({name:'crossing.tex',source,assets:new Map()}),crossing);
  await page.evaluate(()=>folio.action('paper'));
  await ready();
  const end=await page.evaluate(()=>folio.layout.lines.findLast(l=>l.page===1&&l.to===l.part.to).to);
  await page.mouse.click(...await point(end-1,.85));
  assert.equal((await selection()).head,end);
  await page.evaluate(()=>{
    const sheets=folio.layout.pages;
    window.crossingFrames=[];
    function sample(){
      const {layout,model}=folio,caret=document.querySelector('#cursor').getBoundingClientRect();
      crossingFrames.push({revision:model.revision,stable:!!layout.views&&layout.pages===sheets,y:caret.y});
      window.crossingId=requestAnimationFrame(sample);
    }
    sample();
  });
  let expected=crossing;
  for(let i=1;i<=3;i++){
    const at=(await selection()).head,chunk=sentence+i+'。';
    for(const c of chunk)await page.keyboard.insertText(c);
    expected=expected.slice(0,at)+chunk+expected.slice(at);
    await ready();
    assert.equal(await current(),expected);
  }
  await press('Enter');await ready();
  const frames=await page.evaluate(async()=>{
    await new Promise(requestAnimationFrame);
    cancelAnimationFrame(crossingId);
    return crossingFrames;
  });
  assert.ok(frames.length>1&&frames.every(f=>f.stable),'a page-spanning paragraph must retain native sheets');
  for(const [i,f] of frames.entries())if(i&&frames[i-1].revision===f.revision)
    assert.ok(Math.abs(f.y-frames[i-1].y)<3,'a confirmed page break must keep the caret on screen');
  await history('Control+z',expected);
  console.log('Native continuation, screen caret, Enter and undo across a page break');
}
