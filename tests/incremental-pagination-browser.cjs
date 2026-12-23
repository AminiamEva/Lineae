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
    const newPage=()=>browser.newPage({viewport:{width:1440,height:1050}});
    let page=await newPage();
    const observe=()=>page.evaluate(()=>{
      const paper=document.querySelector('.document-page');
      paper.dataset.paginationProbe='';
      window.plans=[];
      paper.addEventListener('lineae-pagination-probe',event=>window.plans.push(event.detail));
    });
    await openXeReference(page,url);
    await observe();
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
    const compact=String.raw`\documentclass[a4paper]{article}
\begin{document}
Short.
\end{document}`;
    const replacement=String.raw`\documentclass[letterpaper]{article}
\begin{document}
\mbox{}
\newpage
\mbox{}
\newpage
\mbox{}
\newpage
\mbox{}
\newpage
\mbox{}
\newpage
A new document.
\end{document}`;
    const importFile=async(name,source)=>page.locator('#file').setInputFiles({name,mimeType:'text/plain',buffer:Buffer.from(source)});
    await importFile('short.tex',compact);
    await page.locator('.ProseMirror > p').getByText('Short.',{exact:true}).waitFor();
    await page.waitForFunction(()=>window.plans.length>0);
    await settled();
    await importFile('replacement.tex',replacement);
    await page.locator('.ProseMirror > p').getByText('A new document.',{exact:true}).waitFor();
    assert.equal(await page.locator('select[aria-label="Paper"]').inputValue(),'letter',
      'a replaced document publishes its own paper after a later textblock enters the layout');

    await page.close();
    page=await newPage();
    await openXeReference(page,url);
    await observe();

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
    const begin=async (full,source=prose)=>{
      await page.locator('.document-page').evaluate((element,full)=>{
        element.toggleAttribute('data-pagination-full',full);
        window.plans=[];
      },full);
      await page.locator('input[type=file]').first().setInputFiles({name:'prose.tex',mimeType:'text/plain',buffer:Buffer.from(source)});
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

    const liveText='测量记录包含中文、数字和多组对照数据。'.repeat(7);
    await page.locator('input[type=file]').first().setInputFiles({name:'live-wrap.tex',mimeType:'text/plain',
      buffer:Buffer.from(`\\documentclass{article}\n\\usepackage[UTF8,fontset=fandol]{ctex}\n\\begin{document}\n${liveText}\n\n${liveText}\n\\end{document}`)});
    await page.waitForFunction(()=>document.querySelectorAll('.ProseMirror p[data-tex-paragraph]').length===2);
    await settled();
    for(const compose of [true,false]){
      const during=await page.locator('.ProseMirror').evaluate((root,compose)=>{
        const view=root.editor.view,paragraph=root.querySelector('p'),start=view.posAtDOM(paragraph,0)+3;
        const token='kjhjkhkjh'.repeat(28);
        view.focus();
        view.dispatch(view.state.tr.setSelection(view.state.selection.constructor.near(view.state.doc.resolve(start))));
        if(compose)root.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}));
        view.dispatch(view.state.tr.insertText(token,start));
        const [edited,untouched]=root.querySelectorAll('p');
        const snapshot={overflow:edited.scrollWidth-edited.clientWidth,edited:getComputedStyle(edited).whiteSpace,
          untouched:getComputedStyle(untouched).whiteSpace,retained:edited===paragraph};
        view.dispatch(view.state.tr.delete(start,start+token.length));
        if(compose)root.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true,data:''}));
        return snapshot;
      },compose);
      assert.ok(during.overflow<=1,`overflow during ${compose?'composition':'ordinary input'}: ${during.overflow}`);
      assert.match(during.edited,/^(normal|pre-wrap|break-spaces)$/);
      assert.equal(during.untouched,'nowrap');
      if(compose)assert.ok(during.retained,'composition keeps the paragraph DOM');
      await page.waitForFunction(()=>getComputedStyle(document.querySelector('.ProseMirror p')).whiteSpace==='nowrap');
    }
    const ime=await page.context().newCDPSession(page);
    const preedit='kjhjkhkjh'.repeat(28);
    await ime.send('Input.imeSetComposition',{text:preedit,selectionStart:preedit.length,selectionEnd:preedit.length});
    await page.waitForFunction(text=>document.querySelector('.ProseMirror p').textContent.includes(text),preedit);
    assert.ok(await page.locator('.ProseMirror p').first().evaluate(paragraph=>
      paragraph.scrollWidth<=paragraph.clientWidth+1&&paragraph.closest('.ProseMirror').editor.view.composing));
    await ime.send('Input.insertText',{text:'中'});
    await page.waitForFunction(expected=>{
      const paragraph=document.querySelector('.ProseMirror p');
      return paragraph.textContent===expected&&getComputedStyle(paragraph).whiteSpace==='nowrap';
    },liveText.slice(0,3)+'中'+liveText.slice(3));
    await ime.detach();

    const liveParagraph=page.locator('.ProseMirror > p').first();
    await liveParagraph.click();
    await page.keyboard.type('abc',{delay:100});
    await page.waitForTimeout(250);
    assert.equal(await liveParagraph.getAttribute('data-tex-paragraph'),null,
      'continuous typing keeps browser wrapping between keystrokes');
    await page.waitForFunction(()=>document.querySelector('.ProseMirror > p').hasAttribute('data-tex-paragraph'),null,{timeout:1550});
    await page.keyboard.type('d');
    await page.locator('.ProseMirror > p').nth(1).click();
    await page.waitForFunction(()=>document.querySelector('.ProseMirror > p').hasAttribute('data-tex-paragraph'),null,{timeout:1500});

    const displaySource=String.raw`\documentclass{article}
\usepackage{amsmath}
\begin{document}
Short text.
\[x^2=1\]

\begin{equation}a=b\end{equation}
`+Array.from({length:8},(_,index)=>`\\newpage\n\nPage ${index+2}.\n\n`).join('')+'\\end{document}';
    const editDisplayLead=async (text,full)=>{
      await page.locator('.document-page').evaluate((paper,full)=>{
        paper.toggleAttribute('data-pagination-full',full);
        window.plans=[];
      },full);
      await page.locator('input[type=file]').first().setInputFiles({name:'display-lead.tex',mimeType:'text/plain',buffer:Buffer.from(displaySource)});
      await page.waitForFunction(()=>window.plans.filter(plan=>plan.pageCount===9).length>=2);
      await settled();
      assert.equal(await page.locator('.math-display').first().getAttribute('data-display-skip'),'short');
      await page.locator('.ProseMirror').evaluate((root,text)=>{
        window.plans=[];
        const view=root.editor.view,paragraph=root.querySelector('p'),start=view.posAtDOM(paragraph,0);
        window.numberNode=root.querySelector('[data-equation-value="1"]');
        view.dispatch(view.state.tr.insertText(text,start,start+paragraph.textContent.length));
      },text);
      await page.waitForFunction(()=>window.plans.length>0);
      return settled();
    };
    const sameSkip=await editDisplayLead('New text.',false);
    assert.equal(sameSkip.work.full,0);
    assert.equal(sameSkip.work.measured,1);
    assert.deepEqual(sameSkip.work.planned,[]);
    assert.ok(await page.evaluate(()=>window.numberNode&&window.numberNode===document.querySelector('[data-equation-value="1"]')));
    await page.locator('.ProseMirror').evaluate(root=>{
      const view=root.editor.view;
      view.state.doc.forEach((node,position)=>{
        if(node.type.name==='mathBlock'&&!node.attrs.latex.includes('x^2'))view.dispatch(view.state.tr.insert(position,node));
      });
    });
    await page.locator('[data-equation-value="2"]').waitFor({state:'attached'});
    const wider='Wide words and wide letters fill more of the line.';
    const changedSkip=await editDisplayLead(wider,false);
    assert.equal(changedSkip.work.full,1);
    assert.equal(await page.locator('.math-display').first().getAttribute('data-display-skip'),'long');
    compareLayout(changedSkip,await editDisplayLead(wider,true));
    await page.locator('.document-page').evaluate(paper=>paper.removeAttribute('data-pagination-full'));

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
      assert.equal(await page.locator('.document-image > figcaption[data-caption-name="图"] > .document-caption-label[data-caption-name="图"]').count(),10);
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
        window.unchangedCaptionFields=[...root.querySelectorAll('.document-image:not(:first-of-type) .document-caption-text math-field')];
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
      assert.ok(await page.evaluate(()=>window.unchangedCaptionFields.length>0&&
        window.unchangedCaptionFields.every(field=>field.isConnected)),'unchanged image captions retain their preview fields');
      const captionWork=await page.evaluate(()=>window.plans.map(plan=>plan.work.tex?.captions??0));
      assert.equal(Math.max(...captionWork),1,`editing a ${kind} caption only reshapes that caption (${captionWork})`);
    }
    const fullReport=await editMixedReport(true);
    assert.ok(fullReport.work.measured>20);
    assert.equal(fullReport.work.tex.captions,11);
    compareLayout(cachedReport,fullReport);
    await page.locator('.document-page').evaluate(paper=>paper.removeAttribute('data-pagination-full'));

    const wrapText='测量两个电阻并比较不同频率下的读数。';
    const wrapFigure=side=>String.raw`\begin{wrapfigure}[9]{${side}}{.2\linewidth}
\includegraphics[width=\linewidth]{plot.png}
\end{wrapfigure}
`;
    const editWrap=async (index,full,replacement,second=-1,shortFirst=false)=>{
      const wrapSource=String.raw`\documentclass{article}
\usepackage[UTF8,fontset=fandol]{ctex}
\usepackage{graphicx,wrapfig}
\begin{document}
`+wrapFigure('r')+Array.from({length:12},(_,i)=>
        (i===second?wrapFigure('l'):'')+`${i} ${i===0&&shortFirst?'短段。':wrapText.repeat(14)}`).join('\n\n')+'\n\\end{document}';
      await page.locator('.document-page').evaluate((paper,full)=>{
        paper.toggleAttribute('data-pagination-full',full);
        window.plans=[];
      },full);
      await page.locator('input[type=file]').first().setInputFiles({name:'wrap-report.tex',mimeType:'text/plain',buffer:Buffer.from(wrapSource)});
      await page.waitForFunction(count=>document.querySelectorAll('figure[data-wrap="true"]').length===count&&
        window.plans.filter(plan=>plan.work.full).length>=2,second<0?1:2);
      await settled();
      await page.locator('.ProseMirror').evaluate((root,{index,replacement})=>{
        window.plans=[];
        const view=root.editor.view,paragraph=root.querySelectorAll(':scope > p')[index],start=view.posAtDOM(paragraph,0);
        view.dispatch(view.state.tr.insertText(replacement,start,start+paragraph.textContent.length));
      },{index,replacement});
      await page.waitForFunction(()=>window.plans.length>0);
      return settled();
    };
    for(const index of [0,10]){
      const longer=wrapText.repeat(19);
      const cached=await editWrap(index,false,longer);
      assert.equal(cached.work.tex.paragraphs,1);
      assert.equal(cached.work.measured,1);
      compareLayout(cached,await editWrap(index,true,longer));
    }
    const spill=await editWrap(0,false,'短段。');
    assert.ok(spill.work.tex.paragraphs>1,'changed wrap carry-over requires reflow');
    compareLayout(spill,await editWrap(0,true,'短段。'));
    for(const index of [0,3,6,10]){
      const longer=wrapText.repeat(19);
      const cached=await editWrap(index,false,longer,6);
      assert.equal(cached.work.tex.paragraphs,1,`independent wraps reuse paragraph layout at ${index}`);
      assert.equal(cached.work.measured,1);
      compareLayout(cached,await editWrap(index,true,longer,6));
    }
    const reachesNext=await editWrap(0,false,'短段。',1);
    assert.ok(reachesNext.work.tex.paragraphs>1,'editing a wrap into the next figure requires reflow');
    compareLayout(reachesNext,await editWrap(0,true,'短段。',1));
    const overlapping=await editWrap(10,false,wrapText.repeat(19),1,true);
    assert.ok(overlapping.work.tex.paragraphs>1,'existing overlapping wraps use full layout');
    compareLayout(overlapping,await editWrap(10,true,wrapText.repeat(19),1,true));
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
    const staged=await page.evaluate(()=>{
      window.jobs.at(-1)({timeRemaining:()=>50});
      const root=document.querySelector('.ProseMirror'),view=root.editor.view;
      const stateFor=number=>{
        const paragraph=[...root.querySelectorAll('p')].find(element=>element.textContent===`Page text ${number}.`);
        const pos=view.posAtDOM(paragraph,0);
        view.dispatch(view.state.tr.setSelection(view.state.selection.constructor.near(view.state.doc.resolve(pos))));
        return {visible:getComputedStyle(paragraph).visibility==='visible',
          editable:root.dispatchEvent(new InputEvent('beforeinput',{inputType:'insertText',data:'X',bubbles:true,cancelable:true}))};
      };
      return {early:stateFor(2),late:stateFor(12),finished:window.plans.length};
    });
    assert.deepEqual(staged,{early:{visible:true,editable:true},late:{visible:false,editable:false},finished:0});
    await page.waitForFunction(()=>window.plans.some(plan=>plan.work.full===1));
    const longPlan=await page.evaluate(()=>window.plans.find(plan=>plan.work.full===1));
    assert.ok(longPlan.work.measured<longPlan.blocks.length,'unchanged blocks reuse their measurements');
    await rendering.waitFor({state:'detached'});
    await page.emulateMedia({media:'print'});
    await page.waitForFunction(()=>document.querySelectorAll('.document-sheet').length===14);
    await page.emulateMedia({media:'screen'});
    await page.locator('.document-page').evaluate(paper=>paper.setAttribute('data-pagination-full',''));
    await page.locator('input[type=file]').first().setInputFiles({name:'mixed-report.tex',mimeType:'text/plain',buffer:Buffer.from(report)});
    await page.waitForFunction(()=>document.querySelector('.ProseMirror p')?.textContent==='Page text 1.');
    await settled();
    await editFirst('A longer passage that changes the paragraph height. '.repeat(14));
    await page.waitForFunction(()=>window.plans.some(plan=>plan.work.full===1));
    const reference=await settled();
    compareLayout({...longPlan,sheets:[]},{...reference,sheets:[]});
    await page.close();

    page=await newPage();
    await page.goto(url);
    await page.waitForSelector('.ProseMirror[data-paragraph-profile]',{state:'attached'});
    await observe();
    const lua='% !TEX program = lualatex\n'+prose.replace('{article}','{ctexart}').replace('Early paragraph.', '首段 $x^2$ text.');
    await begin(false,lua);
    assert.equal(await page.locator('.ProseMirror').first().getAttribute('data-paragraph-profile'),'lualatex');
    const sameHeight=await edit('中文 Custom');
    assert.equal(sameHeight.work.full,0);
    assert.equal(sameHeight.work.measured,1);
    const rewrapped=await edit(longer);
    assert.equal(rewrapped.work.full,1,'new line boxes require a fresh page plan');
    assert.equal(rewrapped.work.measured,1,'reflow must reuse the independent paragraphs on other pages');
    await begin(true,lua);
    compareLayout(sameHeight,await edit('中文 Custom'));
    compareLayout(rewrapped,await edit(longer));
    for(const engine of ['lualatex','xelatex']){
      await verifyParagraphPaste(page,engine,settled);
    }
    await page.close();
    await verifySpacing(browser,url);
  }finally{await browser.close();}
}

async function verifyParagraphPaste(page,engine,settled){
  const source='% !TEX program = '+engine+'\n\\documentclass{ctexart}\n\\begin{document}\nBefore.\n\n正文\n\nAfter.\n\\end{document}';
  const root=page.locator('#editor .ProseMirror');
  const piece='这是一个快速粘贴一个ge',count=14;
  async function paste(full){
    await page.locator('.document-page').evaluate((paper,full)=>paper.toggleAttribute('data-pagination-full',full),full);
    await page.locator('#file').setInputFiles({name:'paste.tex',mimeType:'text/plain',buffer:Buffer.from(source)});
    await page.waitForFunction(engine=>{
      const root=document.querySelector('#editor .ProseMirror');
      return root.dataset.paragraphProfile===engine && root.children[1]?.textContent==='正文';
    },engine);
    await settled();
    const positions=await root.evaluate((root,{piece,count})=>{
      const {view}=root.editor,block=root.children[1],start=view.posAtDOM(block,0);
      root.editor.commands.setTextSelection(start);
      view.focus();
      // The screen caret moves first. Paste arrives before selectionchange.
      getSelection().collapse(block,block.childNodes.length);
      const positions=[];
      for(let i=0;i<count;i++){
        const clipboardData=new DataTransfer();
        clipboardData.setData('text/plain',piece);
        root.dispatchEvent(new ClipboardEvent('paste',{clipboardData,bubbles:true,cancelable:true}));
        positions.push(view.state.selection.head-start);
      }
      return positions;
    },{piece,count});
    assert.deepEqual(positions,Array.from({length:count},(_,i)=>2+(i+1)*piece.length));
    const plan=await settled();
    assert.equal(await root.locator(':scope > p').nth(1).textContent(),'正文'+piece.repeat(count));
    return plan;
  }
  compareLayout(await paste(false),await paste(true));
  const middle=root.locator(':scope > p').nth(1);
  await page.keyboard.press('ControlOrMeta+z');
  assert.equal(await middle.textContent(),'正文'+piece.repeat(count-1));
  await page.keyboard.press('ControlOrMeta+Shift+z');
  assert.equal(await middle.textContent(),'正文'+piece.repeat(count));
  const selectBackwards=()=>root.evaluate(root=>{
    const {view}=root.editor,from=view.state.doc.child(0).nodeSize+1;
    const to=from+view.state.doc.child(1).content.size;
    view.dispatch(view.state.tr.setSelection(view.state.selection.constructor.create(view.state.doc,to,from)));
  });
  await selectBackwards();
  await page.keyboard.press('ArrowDown');
  assert.equal(await root.evaluate(root=>root.editor.state.selection.$head.parent.textContent),'After.');
  await selectBackwards();
  await page.keyboard.press('Enter');
  assert.deepEqual(await root.locator(':scope > p').allTextContents(),['Before.','','After.']);
  assert.equal(await middle.getAttribute('data-blank-line'),'true');
  await page.keyboard.press('ControlOrMeta+z');
  assert.equal(await middle.textContent(),'正文'+piece.repeat(count));
  await page.locator('[data-source-mode=source]').click();
  assert.ok((await page.locator('.tex-code .cm-content').textContent()).includes('正文'+piece.repeat(count)));
  await page.locator('[data-source-mode=body]').click();
}

async function verifySpacing(browser,url){
  const page=await browser.newPage({viewport:{width:1440,height:1050}});
  try{
    await openXeReference(page,url);
    await page.locator('input[type=file]').first().setInputFiles({name:'spacing.tex',mimeType:'text/plain',
      buffer:Buffer.from('\\documentclass{article}\n\\begin{document}\nFirst\n\n\n\n      Second    alpha\n\\end{document}\n')});
    const paragraphs=page.locator('.ProseMirror > p');
    await page.waitForFunction(()=>document.querySelector('.ProseMirror > p')?.textContent==='First');
    assert.equal(await paragraphs.count(),2,'source-only blank lines do not create visible paragraphs');
    assert.ok(await paragraphs.nth(1).evaluate(p=>{
      const range=document.createRange(),text=p.firstChild;
      range.setStart(text,6);
      range.setEnd(text,10);
      const gap=range.getBoundingClientRect().width;
      const style=getComputedStyle(p);
      const canvas=document.createElement('canvas').getContext('2d');
      canvas.font=style.fontSize+' '+style.fontFamily;
      return Math.abs(gap-canvas.measureText(' ').width)<1;
    }),'ordinary spaces have one interword advance');
    await paragraphs.first().click();
    await page.keyboard.press('End');
    for(let i=0;i<3;i++)await page.keyboard.press('Enter');
    await page.keyboard.type('Inserted');
    assert.equal(await page.locator('.ProseMirror > p[data-blank-line="true"]').count(),2);
    await page.locator('[data-source-mode=split]').evaluate(button=>button.click());
    const code=page.locator('.cm-content');
    await code.waitFor();
    assert.equal((await code.textContent()).split('\\strut{}').length-1,2);
    assert.doesNotMatch(await code.textContent(),/\\vspace/);
    await code.click();
    await page.keyboard.press('ControlOrMeta+Home');
    await page.keyboard.press('ArrowDown');await page.keyboard.press('ArrowDown');
    await page.keyboard.insertText('\\vspace{2\\baselineskip}\n');
    const suggestion=page.locator('.tex-problem[data-severity=suggestion]');
    await page.locator('.document-status-problems').click();
    await suggestion.waitFor();
    await page.locator('#settings-open').evaluate(button=>button.click());
    await page.locator('[data-setting="interface.suggestions"]').uncheck();
    await page.locator('#settings-apply').click();
    await suggestion.waitFor({state:'detached'});
    assert.equal((await code.textContent()).split('\\strut{}').length-1,2);
  }finally{await page.close();}
}

if(require.main===module)verifyPagination().catch(error=>{console.error(error);process.exitCode=1;});
module.exports={verifyPagination,compareLayout};
