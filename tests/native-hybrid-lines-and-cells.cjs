const assert=require('node:assert/strict');
const {expect}=require('playwright/test');

module.exports=async function({page,doc,sheet,paperPoint,paintedSourceAfter,frame,revision,hold}){
  page.on('dialog',async dialog=>{
    assert.equal(dialog.type(),'confirm');
    assert.match(dialog.message(),/discard|放弃/i);
    await dialog.accept();
  });
  const table=['\\begin{tabular}{|l|l|}','\\hline','first & second \\\\','\\hline',
    ...['A','B','C','D'].flatMap(label=>['row'+label+' & x \\\\','\\hline']),
    'third & \\\\','\\hline','\\end{tabular}'].join('\n');
  const source=['\\documentclass{article}','\\usepackage[margin=2.2cm]{geometry}',
    '\\usepackage[fontset=fandol]{ctex}','\\begin{document}','\\section{这是 LuaLaTeX}','','This is Lua','','AfterQ','',table,'','\\end{document}',''].join('\n');
  const before=revision();
  await page.locator('input#file').setInputFiles({name:'lines-and-cells.tex',mimeType:'text/plain',buffer:Buffer.from(source)});
  await expect.poll(()=>paintedSourceAfter(before),{timeout:90000}).toBe(source);
  const zoomError=await page.locator('.document-status input[type=range]').evaluate(el=>{
    el.value='144';el.dispatchEvent(new Event('input',{bubbles:true}));
    const canvas=document.querySelector('[data-native-page] canvas');
    return Math.abs(canvas.getBoundingClientRect().height-canvas.parentElement.getBoundingClientRect().height);
  });
  assert.ok(zoomError<=1,'Published page and visible ink must zoom together');
  const nextPaint=()=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
  const click=async text=>{const point=await paperPoint(text);await page.mouse.click(point.x,point.y);};
  const firstPage=()=>Object.values(frame().pages)[0].dl;
  // Compare the JS layout itself: subtract a prose origin on each surface so
  // moving the editing overlay to the selected cell cannot make this pass.
  const tableOffset=await doc.evaluate(el=>{
    const prose=[...el.querySelectorAll('p')].find(p=>p.textContent==='AfterQ');
    const range=document.createRange();range.selectNodeContents(prose);
    return el.querySelector('table').getBoundingClientRect().left-range.getClientRects()[0].left;
  });
  const dlAtOpen=firstPage(),canvasAtOpen=await sheet.locator('canvas').boundingBox();
  const runs=dlAtOpen.lines.map(line=>({items:line.items,text:line.items.filter(i=>i[0]==='g').map(i=>String.fromCodePoint(i[2])).join('')}));
  const grid=runs.find(run=>run.text.includes('second')),prose=runs.find(run=>run.text.includes('AfterQ'));
  const ruleLeft=Math.min(...grid.items.filter(i=>i[0]==='r').map(i=>i[1]));
  const nativeOffset=(ruleLeft-prose.items.find(i=>i[0]==='g')[4])*canvasAtOpen.width/dlAtOpen.page_width;
  const origins=await doc.evaluate(async el=>{
    const {nativeEditMetrics,textBoundary}=await import('/src/ui/native-edit-metrics.mjs');
    const metrics=nativeEditMetrics(document);
    return [...el.querySelectorAll('p')].filter(p=>['AfterQ','first','second','third'].includes(p.textContent)).map(p=>{
      const point=textBoundary(p,0);
      return {word:p.textContent,x:point.x,y:point.top+metrics(point.element,point.char).aboveRange*p.currentCSSZoom};
    });
  });
  const origin=origins.find(p=>p.word==='AfterQ'),ref=prose.items.find(i=>i[0]==='g');
  for(const p of origins.filter(p=>p!==origin)){
    const glyphs=grid.items.filter(i=>i[0]==='g');
    const start=grid.text.normalize('NFKC').indexOf(p.word);
    assert.ok(start>=0,p.word);
    let offset=0;
    const glyph=glyphs.find(g=>{
      const at=offset;
      offset+=String.fromCodePoint(g[2]).normalize('NFKC').length;
      return at===start;
    });
    const dx=p.x-origin.x-(glyph[4]-ref[4])*canvasAtOpen.width/dlAtOpen.page_width;
    const dy=p.y-origin.y-(glyph[5]-ref[5])*canvasAtOpen.height/dlAtOpen.page_height;
    console.log('Unadjusted table baseline',p.word,{dx,dy});
    assert.ok(Math.abs(dx)<1 && Math.abs(dy)<1,p.word+' table position '+JSON.stringify({dx,dy}));
  }
  assert.ok(Math.abs(tableOffset-nativeOffset)<=1.5,`Unadjusted JS table offset ${tableOffset}, TeX ${nativeOffset}`);
  async function deletedInk(){
    await click('AfterQ');await page.keyboard.press('End');await nextPaint();
    const dl=firstPage(),box=await sheet.locator('canvas').boundingBox();
    const row=dl.lines.find(line=>line.items.filter(g=>g[0]==='g').map(g=>String.fromCodePoint(g[2])).join('').includes('AfterQ'));
    const last=row.items.findLast(g=>g[0]==='g'&&g[2]===81);
    const clip={x:Math.ceil(box.x+last[4]*box.width/dl.page_width)+1,
      y:Math.floor(box.y+(last[5]-row.h)*box.height/dl.page_height),
      width:Math.floor(last[6]*box.width/dl.page_width)-2,height:Math.ceil((row.h+row.d)*box.height/dl.page_height)};
    assert.ok(await countInk(clip)>3,'The deleted glyph was physically present in the confirmed frame');
    const stamp=revision(),release=hold();
    try{
      await page.keyboard.press('Backspace');await page.keyboard.press('Enter');await nextPaint();
      assert.equal(await doc.evaluate(el=>el.editor.state.selection.$head.parent.textContent),'');
      assert.equal(await countInk(clip),0,'A confirmed, subsequently deleted Q must not flash through the previous row');
    }finally{release();}
    await expect.poll(()=>paintedSourceAfter(stamp),{timeout:90000}).toMatch(/After\\par\s+\\begin\{tabular\}/);
  }
  async function countInk(clip){
    const png=await page.screenshot({clip,scale:'css',caret:'hide'});
    return page.evaluate(async encoded=>{
      const bitmap=await createImageBitmap(await (await fetch('data:image/png;base64,'+encoded)).blob());
      const probe=document.createElement('canvas');probe.width=bitmap.width;probe.height=bitmap.height;
      const ctx=probe.getContext('2d');ctx.drawImage(bitmap,0,0);bitmap.close();
      const {data}=ctx.getImageData(0,0,probe.width,probe.height);
      let dark=0;for(let i=0;i<data.length;i+=4)if(data[i]<100&&data[i+1]<100&&data[i+2]<100)dark++;
      return dark;
    },png.toString('base64'));
  }
  async function editLastCell(value,ruled=true){
    const dl=firstPage(),row=dl.lines.find(line=>line.items.filter(g=>g[0]==='g').map(g=>String.fromCodePoint(g[2])).join('').includes('third'));
    assert.ok(row,'Missing table capture');
    const rules=row.items.filter(g=>g[0]==='r');
    const xs=[...new Set(rules.filter(g=>g[4]>g[3]).map(g=>g[1]))].sort((a,b)=>a-b);
    const ys=[...new Set(rules.filter(g=>g[3]>g[4]).map(g=>g[2]))].sort((a,b)=>a-b);
    let x,y;
    if(ruled){
      assert.equal(xs.length,3);assert.ok(ys.length>=3);
      x=(xs[1]+xs[2])/2;y=(ys.at(-1)+ys.at(-2))/2;
    }else{
      const glyphs=row.items.filter(g=>g[0]==='g');
      const text=glyphs.map(g=>String.fromCodePoint(g[2])).join('');
      const nextColumn=glyphs[text.indexOf('second')],nextRow=glyphs[text.indexOf('third')];
      assert.ok(nextColumn&&nextRow);
      x=nextColumn[4]+nextColumn[6]/2;y=nextRow[5]-nextRow[6]/2;
    }
    const box=await sheet.locator('canvas').boundingBox();
    await page.mouse.click(box.x+x*box.width/dl.page_width,box.y+y*box.height/dl.page_height);
    const stamp=revision(),release=hold();
    let points;
    try{
      await page.keyboard.type(value);await nextPaint();
      assert.deepEqual(await doc.locator('table tr').last().locator('td,th').allTextContents(),['third',value]);
      points=await measure(value);
    }finally{release();}
    await expect.poll(()=>paintedSourceAfter(stamp),{timeout:90000}).toContain(value);
    await compare(points,value,'third');
  }
  async function otherTables(){
    const plain=table.replace('{|l|l|}','{ll}').replaceAll('\\hline\n','');
    const multicolumn=table.replace('first & second','\\multicolumn{2}{|l|}{Group} \\\\\n\\hline\nfirst & second');
    for(const [name,replacement,ruled] of [['borderless',plain,false],['spanned',multicolumn,true]]){
      const input=source.replace(table,replacement),stamp=revision();
      await page.locator('input#file').setInputFiles({name:name+'.tex',mimeType:'text/plain',buffer:Buffer.from(input)});
      await expect.poll(()=>paintedSourceAfter(stamp),{timeout:90000}).toBe(input);
      await editLastCell(name,ruled);
    }
  }
  async function leaveEditedTable(){
    const input=source.replace(table,table+'\n\nTail');
    const opened=revision();
    await page.locator('input#file').setInputFiles({name:'leave-table.tex',mimeType:'text/plain',buffer:Buffer.from(input)});
    await expect.poll(()=>paintedSourceAfter(opened),{timeout:90000}).toBe(input);
    const tail=await paperPoint('Tail');
    const dl=firstPage(),box=await sheet.locator('canvas').boundingBox();
    const row=dl.lines.find(l=>l.items.filter(i=>i[0]==='g').map(i=>String.fromCodePoint(i[2])).join('').includes('third'));
    const g=row.items.filter(i=>i[0]==='g').at(-1);
    await page.mouse.click(box.x+(g[4]+g[6]/2)*box.width/dl.page_width,box.y+(g[5]-g[6]/2)*box.height/dl.page_height);
    const stamp=revision(),release=hold();
    try{
      await page.keyboard.press('End');
      await page.keyboard.type('XYZ');
      await nextPaint();
      assert.equal(await doc.evaluate(el=>el.editor.state.selection.$head.parent.textContent),'thirdXYZ');
      const before=await doc.locator('td p').filter({hasText:'thirdXYZ'}).evaluate(el=>{
        const n=el.firstChild,r=document.createRange(),i=n.data.indexOf('X');
        r.setStart(n,i);r.setEnd(n,i+1);
        const canvas=document.querySelector('[data-native-page] canvas').getBoundingClientRect(),rect=r.getBoundingClientRect();
        return {x:rect.left-canvas.left,y:rect.top-canvas.top};
      });
      await page.mouse.click(tail.x,tail.y);
      await nextPaint();
      assert.equal(await doc.evaluate(el=>el.editor.state.selection.$head.parent.textContent),'Tail');
      const draft=sheet.locator('.native-pending-prose').filter({hasText:'XYZ'});
      await expect(draft).toHaveCount(1);
      const draftPoint=()=>draft.evaluate(el=>{
        const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);
        for(let n=walker.nextNode();n;n=walker.nextNode()){
          const at=n.data.indexOf('X');if(at<0)continue;
          const r=document.createRange();r.setStart(n,at);r.setEnd(n,at+1);
          const rect=r.getBoundingClientRect(),canvas=el.parentElement.querySelector('canvas').getBoundingClientRect();
          return {x:rect.left-canvas.left,y:rect.top-canvas.top};
        }
      });
      const compare=async()=>{
        const after=await draftPoint();
        assert.ok(after && Math.abs(before.x-after.x)<1 && Math.abs(before.y-after.y)<1,
          'Buffered table text moved: '+JSON.stringify({before,after}));
      };
      await compare();
      await page.locator('#native-tex-preview').evaluate(el=>el.scrollBy(0,57));
      await nextPaint();
      await compare();
    }finally{release();}
    await expect.poll(()=>paintedSourceAfter(stamp),{timeout:90000}).toContain('thirdXYZ');
    await expect(sheet.locator('.native-pending-prose').filter({hasText:'XYZ'})).toHaveCount(0);
  }
  async function typingGapUndo(){
    // Three corpus projects open with this zero-source paragraph before
    // \clearpage. Their whitespace and line endings must survive a real undo.
    const input='\\documentclass{article}\r\n\\begin{document}\r\n\\clearpage\r\n\\section*{Heading}\r\n\r\nBody.\r\n\\end{document}\r\n';
    let stamp=revision();
    await page.locator('input#file').setInputFiles({name:'leading-clearpage.tex',mimeType:'text/plain',buffer:Buffer.from(input)});
    await expect.poll(()=>paintedSourceAfter(stamp),{timeout:90000}).toBe(input);
    await click('Body.');await page.keyboard.press('ControlOrMeta+Home');
    assert.equal(await doc.evaluate(el=>el.editor.state.selection.$head.parent.textContent),'');
    stamp=revision();
    await page.keyboard.insertText('Lineae');
    await expect.poll(()=>paintedSourceAfter(stamp),{timeout:90000}).toContain('Lineae');
    stamp=revision();
    await page.keyboard.press('ControlOrMeta+z');
    await expect.poll(()=>paintedSourceAfter(stamp),{timeout:90000}).toBe(input);
  }
  async function mixedLetterWrap(){
    const input=['\\documentclass{article}','\\usepackage[margin=2.2cm]{geometry}','\\begin{document}',
      'Start','\\end{document}',''].join('\n');
    let stamp=revision();
    await page.locator('input#file').setInputFiles({name:'kerned-word.tex',mimeType:'text/plain',buffer:Buffer.from(input)});
    await expect.poll(()=>paintedSourceAfter(stamp),{timeout:90000}).toBe(input);
    await click('Start');await page.keyboard.press('End');await page.keyboard.press('Enter');
    const word='TAVofficeC10056.01'.repeat(28),release=hold();
    let points;
    stamp=revision();
    // A busy WebView may paint the editor several times before giving the
    // background paginator an idle turn. Exercise the visible lines then.
    const holdIdle=()=>page.evaluate(()=>{
      const request=window.requestIdleCallback;
      if(!request)return;
      let resume;
      const busy=new Promise(resolve=>{resume=resolve;});
      window.requestIdleCallback=(callback,options)=>request.call(window,
        deadline=>{busy.then(()=>callback(deadline));},options);
      window.releaseWrapIdle=()=>{window.requestIdleCallback=request;resume();delete window.releaseWrapIdle;};
    });
    await holdIdle();
    try{
      await page.keyboard.insertText(word);await nextPaint();points=await measure(word);
      const live=await doc.evaluate(el=>{
        const view=el.editor.view,block=view.nodeDOM(view.state.selection.$head.before());
        return {breaks:block.querySelectorAll('.tex-paragraph-break').length,
          font:getComputedStyle(block).fontFamily,width:block.getBoundingClientRect().width};
      });
      console.log('Long-word draft before the idle paginator',live);
      assert.ok(live.breaks>0,'The first visible draft already contains measured TeX line breaks');
    }finally{await page.evaluate(()=>window.releaseWrapIdle?.());release();}
    await expect.poll(()=>paintedSourceAfter(stamp),{timeout:90000}).toContain(word);
    const dl=firstPage(),box=await sheet.locator('canvas').boundingBox();
    const glyphs=dl.lines.flatMap(line=>line.items.filter(g=>g[0]==='g')).slice(5);
    assert.equal(glyphs.slice(0,word.length).map(g=>String.fromCodePoint(g[2])).join(''),word);
    const dx=Math.max(...points.map((p,i)=>Math.abs(p.x-glyphs[i][4]*box.width/dl.page_width)));
    const dy=Math.max(...points.map((p,i)=>Math.abs(p.y-glyphs[i][5]*box.height/dl.page_height)));
    const visualRows=points.flatMap((p,i)=>!i||Math.abs(p.y-points[i-1].y)>1?[i]:[]);
    const nativeRows=glyphs.slice(0,word.length).flatMap((g,i)=>!i||g[5]!==glyphs[i-1][5]?[i]:[]);
    console.log('Overwide token with kerning pairs and ligatures',{dx,dy,visualRows,nativeRows});
    assert.ok(dx<=1&&dy<=1,'Break opportunities must agree with shaped browser advances '+JSON.stringify({dx,dy}));
    stamp=revision();
    await page.keyboard.press(process.platform==='darwin'?'Alt+Shift+ArrowLeft':'Control+Shift+ArrowLeft');
    assert.equal(await doc.evaluate(el=>el.editor.state.selection.to-el.editor.state.selection.from),word.length);
    await page.keyboard.insertText('Safe');
    await expect.poll(()=>paintedSourceAfter(stamp),{timeout:90000}).toMatch(/\nSafe\s+\\end\{document\}/);
    assert.ok(await doc.evaluate(el=>!el.editor.state.selection.$head.parent.firstChild.marks.length));
    await holdIdle();
    const finishProbe=await page.evaluateHandle(()=>{
      let measurements=0;
      const measured=event=>{if(event.detail?.scope==='paragraph')measurements++;};
      window.addEventListener('lineae-layout',measured);
      return ()=>{window.removeEventListener('lineae-layout',measured);return measurements;};
    });
    try{
      await page.keyboard.type('r');await nextPaint();
      assert.equal(await doc.evaluate(el=>el.editor.state.selection.$head.parent.textContent),'Safer');
      assert.equal(await finishProbe.evaluate(f=>f()),0,'Ordinary typing paints before the idle sheet measurement');
      await page.keyboard.press('Backspace');
    }finally{await finishProbe.dispose();await page.evaluate(()=>window.releaseWrapIdle?.());}
    // A single-sheet draft can reflow in place until its last line reaches
    // the actual paper margin. A multiline paste and undo cross that limit.
    stamp=revision();
    await doc.evaluate(el=>{
      const clipboardData=new DataTransfer();
      clipboardData.setData('text/plain',Array.from({length:85},(_,i)=>'Row '+(i+1)).join('\n\n'));
      el.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData}));
    });
    await expect.poll(()=>paintedSourceAfter(stamp),{timeout:90000}).toContain('Row 85');
    await expect.poll(()=>doc.evaluate(el=>Number(el.closest('.document-page').dataset.pageCount)),{timeout:15000}).toBeGreaterThan(1);
    assert.ok(Object.keys(frame().pages).length>1);
    stamp=revision();await page.keyboard.press('ControlOrMeta+z');
    await expect.poll(()=>paintedSourceAfter(stamp),{timeout:90000}).toMatch(/\nSafe\s+\\end\{document\}/);
    await expect.poll(()=>doc.evaluate(el=>Number(el.closest('.document-page').dataset.pageCount))).toBe(1);
  }
  async function measure(text){
    return doc.evaluate(async(el,part)=>{
      const {nativeEditMetrics,textBoundary}=await import('/src/ui/native-edit-metrics.mjs');
      const head=el.editor.state.selection.$head,block=el.editor.view.nodeDOM(head.before());
      const bounds=document.querySelector('[data-native-page] canvas').getBoundingClientRect();
      const found=block.textContent.indexOf(part);if(found<0)throw Error('Missing authored text in selection: '+block.textContent);
      const font=nativeEditMetrics(document);
      return Array.from(part,(_,i)=>{
        const point=textBoundary(block,found+i);
        return {x:point.x-bounds.left,y:point.top+font(point.element,point.char).aboveRange*block.currentCSSZoom-bounds.top};
      });
    },text);
  }
  async function compare(points,word,linePrefix){
    const dl=firstPage(),box=await sheet.locator('canvas').boundingBox();
    const line=dl.lines.map(l=>l.items.filter(g=>g[0]==='g'))
      .find(items=>items.map(g=>String.fromCodePoint(g[2])).join('').includes(linePrefix));
    assert.ok(line,linePrefix);
    const start=line.map(g=>String.fromCodePoint(g[2])).join('').indexOf(word);
    assert.ok(start>=0,word);
    const glyphs=line.slice(start,start+points.length);
    const dx=Math.max(...glyphs.map((g,i)=>Math.abs(g[4]*box.width/dl.page_width-points[i].x)));
    const dy=Math.max(...glyphs.map((g,i)=>Math.abs(g[5]*box.height/dl.page_height-points[i].y)));
    console.log('Live to Lua glyph positions',word,{dx,dy,firstLive:points[0],
      firstNative:{x:glyphs[0][4]*box.width/dl.page_width,y:glyphs[0][5]*box.height/dl.page_height}});
    assert.ok(dx<=1&&dy<=1,word+' moved '+JSON.stringify({dx,dy}));
  }
  await nextPaint();
  if(process.argv.includes('--table-only')){await editLastCell('last');await otherTables();await leaveEditedTable();return;}
  if(process.argv.includes('--wrap-only')){await mixedLetterWrap();return;}
  await click('\\section{这是 LuaLaTeX}');await page.keyboard.press('End');
  let stamp=revision(),release=hold(),title;
  try{await page.keyboard.type('X');await nextPaint();title=await measure('LuaLaTeXX');}finally{release();}
  await expect.poll(()=>paintedSourceAfter(stamp),{timeout:90000}).toContain('LuaLaTeXX');
  await compare(title,'LuaLaTeXX','这是');
  await click('This is Lua');await page.keyboard.press('End');
  await nextPaint();
  await compare(await measure('Lua'),'Lua','Thisis');
  stamp=revision();release=hold();
  let letters;
  try{
    await page.keyboard.type('LaTeX');await nextPaint();letters=await measure('LuaLaTeX');
    assert.equal(await doc.evaluate(el=>el.editor.state.selection.$head.parent.textContent),'This is LuaLaTeX');
    const suffix=await doc.evaluate(el=>{
      const block=el.editor.view.nodeDOM(el.editor.state.selection.$head.before()),range=document.createRange();
      const walker=document.createTreeWalker(block,NodeFilter.SHOW_TEXT);
      let node,last;while((node=walker.nextNode()))if(node.data.includes('X'))last=node;
      range.setStart(last,last.data.lastIndexOf('X'));range.setEnd(last,last.data.lastIndexOf('X')+1);
      const box=range.getBoundingClientRect(),at=document.elementFromPoint((box.left+box.right)/2,(box.top+box.bottom)/2);
      return {visible:block.contains(at)&&getComputedStyle(el.closest('main')).opacity==='1',
        clip:{x:Math.ceil(box.x)+1,y:Math.ceil(box.y),width:Math.floor(box.width)-2,height:Math.floor(box.height)}};
    });
    assert.ok(suffix.visible,'The suffix must be visible inside the live editing clip before TeX replies');
    assert.ok(await countInk(suffix.clip)>3,'The screenshot must already contain the last letter before TeX replies');
    await page.keyboard.type('Q');await page.keyboard.press('Backspace');await page.keyboard.press('Enter');await nextPaint();
    assert.equal(await doc.evaluate(el=>el.editor.state.selection.$head.parent.textContent),'');
    assert.equal(await page.locator('.native-pending-prose').filter({hasText:'Q'}).count(),0);
    assert.ok((await page.locator('.native-pending-prose').allTextContents()).join('').includes('LaTeX'));
    assert.ok(await countInk(suffix.clip)>3,'Pressing Enter must keep the last letter painted while TeX is held');
  }finally{release();}
  await expect.poll(()=>paintedSourceAfter(stamp),{timeout:90000}).toContain('This is LuaLaTeX');
  await compare(letters,'LuaLaTeX','Thisis');
  const word='h'+'j'.repeat(780);
  let editableLines,wordStep;
  stamp=revision();release=hold();
  try{
    await page.keyboard.insertText(word);await nextPaint();
    assert.equal(await doc.evaluate(el=>el.editor.state.selection.$head.parent.textContent),word);
    const marked=await doc.evaluate(el=>{
      const {state,view}=el.editor,head=state.selection.$head;
      const block=view.nodeDOM(head.before()),style=getComputedStyle(block),ctx=document.createElement('canvas').getContext('2d');
      ctx.font=[style.fontStyle,style.fontWeight,style.fontSize,style.fontFamily].join(' ');
      return {marks:head.parent.firstChild.marks.map(m=>m.type.name),width:block.clientWidth,textWidth:ctx.measureText(head.parent.textContent).width,classes:document.body.className};
    });
    assert.ok(marked.marks.includes('breakableWord'),JSON.stringify(marked));
    const live=await measure(word);wordStep=live[2].x-live[1].x;
    editableLines=live.flatMap((point,i)=>i===0||Math.abs(point.y-live[i-1].y)>1?[{i,...point}]:[]);
    await page.keyboard.press('Enter');await nextPaint();
    assert.ok((await page.locator('.native-pending-prose').allTextContents()).join('').includes('jjjj'));
  }finally{release();}
  await expect.poll(()=>paintedSourceAfter(stamp),{timeout:90000}).toContain(word);
  const dl=firstPage(),lines=dl.lines.map(line=>line.items.filter(g=>g[0]==='g'&&g[2]===106)).filter(line=>line.length);
  assert.ok(lines.length>1,'Lua must wrap the authored token in the saved source');assert.equal(lines.flat().length,780);
  assert.ok(lines.flat().every(g=>g[4]+g[6]<=dl.page_width),'Lua glyphs must remain on paper');
  assert.ok(await page.locator('#native-tex-preview').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  const box=await sheet.locator('canvas').boundingBox();
  const rows=dl.lines.map(line=>line.items.filter(g=>g[0]==='g')).filter(line=>line.some(g=>g[2]===106));
  let ordinal=0;
  const nativeLines=rows.map(g=>{const i=ordinal;ordinal+=g.length;return {i,x:g[0][4]*box.width/dl.page_width,y:g[0][5]*box.height/dl.page_height};});
  console.log('Wrap positions',JSON.stringify({editableLines,nativeLines,wordStep,nativeStep:(rows[0][2][4]-rows[0][1][4])*box.width/dl.page_width,extent:box.width}));
  assert.deepEqual(editableLines.map(l=>l.i),nativeLines.map(l=>l.i),'Soft wraps must keep the same character on each row');
  assert.ok(nativeLines.every((l,i)=>Math.abs(l.y-editableLines[i].y)<=1 && Math.abs(l.x-editableLines[i].x)<=1),'Wrapped line origins move at confirmation');
  await editLastCell('last');
  await deletedInk();
  await otherTables();
  await leaveEditedTable();
  await typingGapUndo();
  await mixedLetterWrap();
  console.log('Wrapped native rows',lines.length,'complete suffix',letters.length,'verified editable table cell 2,2');
};
