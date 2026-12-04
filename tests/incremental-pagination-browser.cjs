const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {openXeReference}=require('./xe-reference-page.cjs');

function compareLayout(actual,expected){
  assert.equal(actual.pageCount,expected.pageCount);
  for(const key of ['boundaries','headings','sheets'])assert.deepEqual(actual[key],expected[key],key);
  const coordinates=(a,b)=>{
    assert.equal(a.length,b.length);
    for(const [i,value] of a.entries())assert.ok(Math.abs(value-b[i])<=1/64,`${i}: ${value} != ${b[i]}`);
  };
  coordinates(actual.blocks.flatMap(({top,height})=>[top,height]),expected.blocks.flatMap(({top,height})=>[top,height]));
  coordinates(actual.translations,expected.translations);
  assert.deepEqual(actual.breaks.map(({index,page})=>[index,page]),expected.breaks.map(({index,page})=>[index,page]));
  coordinates(actual.breaks.map(({space})=>space),expected.breaks.map(({space})=>space));
}

async function verifyPagination(url='http://127.0.0.1:8000/'){
  const browser=await chromium.launch();
  try{
    const page=await browser.newPage({viewport:{width:1440,height:1050}});
    await openXeReference(page,url);
    await page.evaluate(()=>{
      const paper=document.querySelector('.document-page');
      paper.dataset.paginationProbe='';
      window.plans=[];
      paper.addEventListener('lineae-pagination-probe',event=>window.plans.push(event.detail));
    });
    const preamble=String.raw`\documentclass[openright]{book}
\usepackage{amsmath,fancyhdr}
\pagestyle{fancy}
\fancyhead[L]{\leftmark}
\fancyfoot[C]{\thepage}
\begin{document}
\chapter{First}

`;
    const tail=String.raw`

\[x^2=1\]

\newpage

\section{Middle}

\begin{tabular}{cc}
One & Two \\
Three & Four
\end{tabular}

\chapter{Last}

Last paragraph.
\end{document}`;
    const initial='Ordinary paragraph.';
    const settled=()=>page.evaluate(async()=>{
      await document.fonts.ready;
      for(let count=0,last=-1;count<5;){
        await new Promise(requestAnimationFrame);
        const current=window.plans.length;
        count=current===last?count+1:0;
        last=current;
      }
      return window.plans.at(-1);
    });
    const load=async text=>{
      const before=await page.evaluate(()=>window.plans.length);
      await page.locator('input[type=file]').first().setInputFiles({name:'pagination.tex',mimeType:'text/plain',buffer:Buffer.from(preamble+text+tail)});
      await page.waitForFunction(count=>window.plans.slice(count).filter(plan=>plan.pageCount>=3).length>=2,before);
      return settled();
    };
    const baseline=await load(initial);
    assert.ok(baseline.boundaries.some(([,kind])=>kind===true));
    assert.ok(baseline.boundaries.some(([,kind])=>kind==='odd'));
    assert.equal(baseline.work.full,1);
    assert.ok(baseline.work.planned.at(-1)>=baseline.blocks.length);
    assert.equal(baseline.work.measured,baseline.blocks.length);
    compareLayout(await load(initial),baseline);
    compareLayout(await load('Ordinary sentence.'),baseline);
    const grown=await load(initial+' Several words on the same theme.'.repeat(18));
    assert.ok(grown.blocks[1].height>baseline.blocks[1].height);
    compareLayout(await load(initial),baseline);

    const prose=String.raw`\documentclass{article}
\begin{document}
Early paragraph.

\newpage

Ordinary paragraph.

\newpage

Later paragraph.
\end{document}`;
    const begin=async full=>{
      await page.locator('.document-page').evaluate((element,full)=>{
        element.toggleAttribute('data-pagination-full',full);
        window.plans=[];
      },full);
      await page.locator('input[type=file]').first().setInputFiles({name:'prose.tex',mimeType:'text/plain',buffer:Buffer.from(prose)});
      await page.waitForFunction(()=>window.plans.filter(plan=>plan.pageCount===3).length>=2);
      await settled();
    };
    const edit=async (word,invalidateFonts=false)=>{
      await page.locator('.ProseMirror').evaluate((root,{word,invalidateFonts})=>{
        window.plans=[];
        if(invalidateFonts)document.fonts.dispatchEvent(new Event('loadingdone'));
        const view=root.editor.view;
        const paragraph=root.querySelectorAll(':scope > p')[1];
        const start=view.posAtDOM(paragraph,0);
        view.dispatch(view.state.tr.insertText(word.trimEnd()+' paragraph.',start,start+paragraph.textContent.length));
      },{word,invalidateFonts});
      await page.waitForFunction(()=>window.plans.length>0);
      return settled();
    };
    await begin(false);
    const local=await edit('Custom');
    assert.equal(local.work.full,0);
    assert.deepEqual(local.work.planned,[]);
    assert.equal(local.work.measured,1);
    await begin(true);
    const full=await edit('Custom');
    assert.equal(full.work.full,1);
    compareLayout(local,full);
    const longer='A moderately long revised passage with additional words. '.repeat(12);
    await begin(false);
    const resized=await edit(longer);
    assert.equal(resized.work.full,0);
    assert.equal(resized.work.measured,1);
    assert.equal(resized.pageCount,3);
    assert.equal(resized.work.planned.length,1);
    await begin(true);
    compareLayout(resized,await edit(longer));
    await begin(false);
    const overflow=await edit(longer.repeat(8));
    assert.ok(overflow.pageCount>3);
    assert.equal(overflow.work.full,0);
    assert.equal(overflow.work.measured,1);
    const rewritten=await edit(longer.repeat(8).replace('additional','particular'));
    assert.ok(rewritten.work.planned.length,'replacing text around a page-break widget replans its segment');
    const reduced=await edit('Custom');
    assert.equal(reduced.work.full,0);
    assert.equal(reduced.work.measured,1);
    compareLayout(reduced,full);
    await begin(true);
    compareLayout(overflow,await edit(longer.repeat(8)));

    await begin(false);
    await page.evaluate(()=>{
      window.plans=[];
      const view=document.querySelector('.ProseMirror').editor.view;
      view.dispatch(view.state.tr.setSelection(view.state.selection.constructor.near(view.state.doc.resolve(2))));
    });
    await settled();
    assert.equal(await page.evaluate(()=>window.plans.length),0,'selection decorations do not trigger layout');
    const fresh=await edit('Current',true);
    assert.equal(fresh.work.full,1,'a font epoch invalidates the previous measurements');

    const caption=String.raw`对照电路的电阻 $R_1$ 和电容 $C_2$，记录不同频率下的振幅和相位。`.repeat(5);
    const mixedSource=String.raw`\documentclass{article}
\usepackage[UTF8,fontset=fandol]{ctex}
\usepackage{amsmath,graphicx}
\title{Mixed report}
\author{Lineae}
\begin{document}
\maketitle
\section{Mixed report}

调整段落长度，比较分页前后的几何坐标。
\[x^2=1\]

`+Array.from({length:10},(_,index)=>String.raw`第 ${index+1} 组实验的读数与拟合结果。`.repeat(20)+String.raw`

\begin{figure}[htbp]
\centering
\includegraphics[width=.4\linewidth,height=1cm]{example.png}
\caption{${caption}}
\end{figure}

\[R_1 C_2=1\]

`).join('')+String.raw`\begin{table}[htbp]
\centering
\caption{${caption}}
\begin{tabular}{cc}
电阻 & 电容 \\
$R_1$ & $C_2$
\end{tabular}
\end{table}
\end{document}`;
    const editMixedReport=async forceFull=>{
      await page.locator('.document-page').evaluate((paper,force)=>{
        paper.toggleAttribute('data-pagination-full',force);
        window.plans=[];
      },forceFull);
      await page.locator('input[type=file]').first().setInputFiles({name:'caption-report.tex',mimeType:'text/plain',buffer:Buffer.from(mixedSource)});
      await page.waitForFunction(()=>document.querySelectorAll('.document-image').length===10&&
        window.plans.filter(plan=>plan.work.full&&plan.blocks.length>20).length>=2);
      await settled();
      await page.locator('.ProseMirror').evaluate(root=>{
        window.plans=[];
        const view=root.editor.view;
        const paragraph=[...root.querySelectorAll(':scope > p')].find(node=>node.textContent.startsWith('调整段落'));
        const start=view.posAtDOM(paragraph,0);
        view.dispatch(view.state.tr.insertText('更长的中文段落会改变断行和下面公式的间距。'.repeat(9),start,start+2)
          .setMeta('addToHistory',false));
      });
      await page.waitForFunction(()=>window.plans.some(plan=>plan.work.full));
      return settled();
    };
    const cachedReport=await editMixedReport(false);
    assert.equal(cachedReport.work.measured,1);
    assert.deepEqual(cachedReport.work.tex,{paragraphs:1,captions:0});
    for(const kind of ['documentImage','table']){
      const changed=await page.locator('.ProseMirror').evaluate((root,kind)=>{
        window.plans=[];
        const {editor}=root,view=editor.view;
        let target;
        view.state.doc.forEach((node,position)=>{
          if(!target&&node.type.name===kind)target={node,position};
        });
        const {node,position}=target,caption=node.attrs.caption+'补充说明。';
        if(kind==='table')editor.chain().setTextSelection(position+4).updateAttributes('table',{caption}).run();
        else view.dispatch(view.state.tr.setNodeMarkup(position,null,{...node.attrs,caption}));
        return view.state.doc.nodeAt(position)?.attrs.caption===caption;
      },kind);
      assert.ok(changed,`the ${kind} caption edit is accepted`);
      const captionText=kind==='table'?'.table-caption-text':'.document-caption-text';
      assert.match(await page.locator(captionText).first().textContent(),/补充说明。/);
      await page.waitForFunction(()=>window.plans.some(plan=>plan.work.full));
      await settled();
      const captionWork=await page.evaluate(()=>window.plans.map(plan=>plan.work.tex?.captions??0));
      assert.equal(Math.max(...captionWork),1,`editing a ${kind} caption only reshapes that caption (${captionWork})`);
    }
    const fullReport=await editMixedReport(true);
    assert.ok(fullReport.work.measured>20);
    assert.equal(fullReport.work.tex.captions,11);
    compareLayout(cachedReport,fullReport);
    await page.locator('.document-page').evaluate(paper=>paper.removeAttribute('data-pagination-full'));

    const {readPageFurniture,writePageFurniture,LEFTMARK_FIELD}=await import('../apps/web/latex/page-furniture.mjs');
    const original=String.raw`\documentclass{article}
\usepackage{fancyhdr}
\begin{document}
`;
    const state=readPageFurniture(original);
    state.headerEnabled=true;
    state.header.left={odd:'Initial',even:'Initial'};
    state.header.right={odd:LEFTMARK_FIELD,even:LEFTMARK_FIELD};
    const headerSource=writePageFurniture(original,state)+String.raw`\section{Before}

First.

\newpage

\section{Middle}

Second.
\end{document}`;
    await page.locator('input[type=file]').first().setInputFiles({name:'header.tex',mimeType:'text/plain',buffer:Buffer.from(headerSource)});
    await page.locator('.document-page-header-left').first().waitFor();
    await settled();
    await page.evaluate(()=>{
      window.plans=[];
      const root=document.querySelector('.ProseMirror'),view=root.editor.view;
      const heading=root.querySelectorAll('h1,h2,h3')[1],start=view.posAtDOM(heading,0);
      view.dispatch(view.state.tr.insertText('Center',start,start+heading.textContent.length));
    });
    await page.waitForFunction(()=>window.plans.length>0);
    const marked=await settled();
    assert.equal(marked.work.full,0);
    assert.equal(marked.work.measured,1);
    assert.match(await page.locator('.document-sheet[data-physical-page="2"] .document-page-header-right').textContent(),/Center/);
    await page.evaluate(()=>{
      window.sheets=[...document.querySelectorAll('.document-sheet')];
      document.querySelector('[data-group="headerFooter"]').click();
      window.plans=[];
      const input=document.querySelector('.hf-cell input[data-region="header"][data-slot="left"][data-parity="odd"]');
      input.value='Updated';
      input.dispatchEvent(new Event('input',{bubbles:true}));
    });
    await page.waitForFunction(()=>document.querySelector('.document-page-header-left')?.textContent==='Updated');
    const furniture=await settled();
    assert.equal(furniture.work.full,0);
    assert.equal(furniture.work.measured,0);
    assert.equal(await page.evaluate(()=>window.sheets.every((sheet,index)=>sheet===document.querySelectorAll('.document-sheet')[index])),true);

    await begin(false);
    await page.evaluate(()=>{
      window.jobs=[];
      window.requestIdleCallback=callback=>window.jobs.push(callback);
      window.cancelIdleCallback=()=>{};
      const root=document.querySelector('.ProseMirror');
      const view=root.editor.view;
      view.dispatch(view.state.tr.setSelection(view.state.selection.constructor.near(view.state.doc.resolve(1))));
      root.closest('main').scrollTop=0;
      window.plans=[];
      window.changeRemote=text=>{
        const paragraph=[...root.querySelectorAll('p')].at(-1);
        const position=view.posAtDOM(paragraph,0);
        view.dispatch(view.state.tr.insertText(text,position,position+paragraph.textContent.indexOf(' ')));
      };
      window.changeRemote('Distant');
    });
    await page.waitForFunction(()=>window.jobs.length>=1);
    await page.evaluate(()=>window.changeRemote('Remote'));
    await page.waitForFunction(()=>window.jobs.length>=2);
    await page.evaluate(()=>window.jobs[0]());
    assert.equal(await page.evaluate(()=>window.plans.length),0,'a stale idle task never commits');
    assert.equal(await page.locator('.document-sheet').count(),3);
    await page.evaluate(()=>{
      const main=document.querySelector('.ProseMirror').closest('main');
      main.scrollTop=main.scrollHeight;
      main.dispatchEvent(new Event('scroll'));
    });
    await page.waitForFunction(()=>window.plans.length>0);
    assert.equal((await settled()).work.full,0);

    await begin(false);
    await page.evaluate(()=>{
      const root=document.querySelector('.ProseMirror'),view=root.editor.view;
      view.dispatch(view.state.tr.setSelection(view.state.selection.constructor.near(view.state.doc.resolve(1))));
      root.closest('main').scrollTop=0;
      window.jobs=[];
      window.plans=[];
      const paragraph=root.querySelectorAll(':scope > p')[2],position=view.posAtDOM(paragraph,0);
      view.dispatch(view.state.tr.insertText('Far',position,position+5));
    });
    await page.waitForFunction(()=>window.jobs.length>0);
    await page.evaluate(()=>{
      const view=document.querySelector('.ProseMirror').editor.view;
      view.dispatch(view.state.tr.insertText('Near',1,6));
    });
    await page.waitForFunction(()=>window.plans.length===1&&window.jobs.length>=2);
    const immediate=await page.evaluate(()=>window.plans[0].work);
    assert.equal(immediate.full,0);
    assert.equal(immediate.measured,1);
    await page.evaluate(()=>window.jobs.at(-1)());
    await page.waitForFunction(()=>window.plans.length===2);
    assert.equal((await settled()).work.full,0);

    const pages=Array.from({length:14},(_,i)=>`Page text ${i+1}.`).join('\n\n\\newpage\n\n');
    await page.locator('input[type=file]').first().setInputFiles({name:'many-pages.tex',mimeType:'text/plain',
      buffer:Buffer.from(writePageFurniture(original,state)+pages+'\n\\end{document}')});
    await page.locator('.document-page[data-page-count="14"]').waitFor();
    await settled();
    const beforeScroll=await page.evaluate(()=>{
      const root=document.querySelector('.ProseMirror');
      const main=root.closest('main');
      const view=root.editor.view;
      view.dispatch(view.state.tr.setSelection(view.state.selection.constructor.near(view.state.doc.resolve(1))));
      window.originalProse=[...root.children];
      return main.scrollHeight;
    });
    await page.evaluate(()=>document.querySelector('[data-physical-page="12"]').scrollIntoView({block:'start'}));
    await page.waitForFunction(()=>document.querySelector('.document-status-page')?.dataset.short==='12/14');
    const windowed=await page.evaluate(()=>{
      const root=document.querySelector('.ProseMirror'),last=document.querySelector('.document-sheet[data-physical-page="12"]');
      return {unchanged:window.originalProse.every((element,index)=>element===root.children[index]),
        height:root.closest('main').scrollHeight,count:document.querySelectorAll('.document-sheet').length,
        parity:last?.dataset.parity,header:last?.querySelector('.document-page-header-left')?.textContent,
        caretPinned:Boolean(document.querySelector('.document-sheet[data-physical-page="1"]'))};
    });
    assert.ok(windowed.count<=5,'the visible window uses one page of overscan on each side');
    assert.ok(windowed.unchanged,'scrolling leaves continuous prose in place');
    assert.ok(windowed.caretPinned,'the page containing the selection stays mounted');
    assert.equal(windowed.height,beforeScroll);
    assert.equal(windowed.parity,'even');
    assert.equal(windowed.header,'Initial');

    const report=writePageFurniture(original,state)+pages+'\n\n\\[x^2=1\\]\n\\end{document}';
    await page.locator('input[type=file]').first().setInputFiles({name:'mixed-report.tex',mimeType:'text/plain',buffer:Buffer.from(report)});
    await page.locator('.math-display').waitFor();
    await settled();
    const editFirst=async (value,compose=false)=>page.locator('.ProseMirror').evaluate((root,{text,compose})=>{
      const view=root.editor.view,paragraph=root.querySelector('p'),start=view.posAtDOM(paragraph,0);
      window.plans=[];
      view.dispatch(view.state.tr.setSelection(view.state.selection.constructor.near(view.state.doc.resolve(start))));
      root.closest('main').scrollTop=0;
      if(compose)root.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}));
      view.dispatch(view.state.tr.insertText(text,start,start+paragraph.textContent.indexOf(' ')));
      if(compose)root.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true,data:text}));
    },{text:value,compose});
    await editFirst('Note');
    await page.waitForFunction(()=>window.plans.length>0);
    const mixedEdit=await settled();
    assert.equal(mixedEdit.work.full,0);
    assert.equal(mixedEdit.work.measured,1);
    assert.deepEqual(mixedEdit.work.planned,[]);
    await editFirst('Page',true);
    await page.waitForFunction(()=>window.plans.length>0);
    assert.equal((await settled()).work.full,0,'finishing composition keeps the long-document prose cache');

    await page.evaluate(()=>{window.jobs=[];});
    await editFirst('A longer passage that changes the paragraph height. '.repeat(14));
    await page.waitForFunction(()=>Boolean(document.querySelector('.document-page-rendering')));
    assert.equal(await page.locator('.document-sheet[data-physical-page="1"] [role="status"]').count(),0);
    await page.evaluate(()=>document.querySelector('[data-physical-page="12"]').scrollIntoView({block:'start'}));
    const rendering=page.locator('.document-sheet[data-physical-page="12"] .document-page-rendering');
    await rendering.waitFor();
    assert.ok(await rendering.evaluate(element=>{
      const rect=element.getBoundingClientRect();
      return document.elementFromPoint(rect.left+rect.width/2,rect.top+80)===element;
    }),'the pending sheet intercepts pointer editing');
    assert.equal(await page.evaluate(()=>window.plans.length),0,'scrolling into a stale page does not promote full layout to the foreground');
    const prevented=await page.locator('.ProseMirror').evaluate(root=>{
      const view=root.editor.view,paragraph=[...root.querySelectorAll('p')].find(element=>element.textContent==='Page text 12.');
      const pos=view.posAtDOM(paragraph,0);
      view.dispatch(view.state.tr.setSelection(view.state.selection.constructor.near(view.state.doc.resolve(pos))));
      return !root.dispatchEvent(new InputEvent('beforeinput',{inputType:'insertText',data:'X',bubbles:true,cancelable:true}));
    });
    assert.ok(prevented,'editing is blocked in a page waiting for layout');
    await page.waitForTimeout(180);
    await page.waitForFunction(()=>window.jobs.length>0);
    await page.evaluate(()=>window.jobs.at(-1)({timeRemaining:()=>50}));
    await page.waitForFunction(()=>window.plans.some(plan=>plan.work.full===1));
    const longPlan=await page.evaluate(()=>window.plans.find(plan=>plan.work.full===1));
    assert.ok(longPlan.work.measured<longPlan.blocks.length,'unchanged blocks reuse their measurements');
    await rendering.waitFor({state:'detached'});
    await page.emulateMedia({media:'print'});
    await page.waitForFunction(()=>document.querySelectorAll('.document-sheet').length===14);
  }finally{await browser.close();}
}

if(require.main===module)verifyPagination().catch(error=>{console.error(error);process.exitCode=1;});
module.exports={verifyPagination,compareLayout};
