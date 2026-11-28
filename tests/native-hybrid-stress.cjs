const assert=require('node:assert/strict');
const {performance}=require('node:perf_hooks');

// Drives public editing entry points in an empty document. Its oracle is a
// plain string and two character offsets, independent of TeX and ProseMirror.
module.exports=async function stressHybrid(page,{seed=0x5e1ec7,steps=160}={}){
  const editor=page.locator('.document-page .ProseMirror');
  const panel=page.locator('#native-tex-preview');
  let state=seed,documentText='',anchor=0,head=0;
  const random=n=>{state=(Math.imul(1664525,state)+1013904223)>>>0;return Math.floor(state/2**32*n);};
  const earlier=()=>Math.min(anchor,head),later=()=>Math.max(anchor,head);
  const insert=s=>{const a=earlier();documentText=documentText.slice(0,a)+s+documentText.slice(later());anchor=head=a+s.length;};
  const model=()=>editor.evaluate(el=>{
    const {doc,selection}=el.editor.state;
    const offset=p=>{let n=p.parentOffset;for(let i=0;i<p.index(0);i++)n+=doc.child(i).textContent.length+1;return n;};
    return [doc.content.content.map(p=>p.textContent).join('\n'),offset(selection.$anchor),offset(selection.$head)];
  });
  assert.deepEqual(await model(),['',0,0]);
  const cdp=await page.context().newCDPSession(page);
  await cdp.send('Performance.enable');
  const counters=async()=>Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(m=>[m.name,m.value]));
  const retainedHeap=async()=>{
    await cdp.send('HeapProfiler.collectGarbage');
    return (await cdp.send('Runtime.getHeapUsage')).usedSize;
  };
  const heapAtStart=await retainedHeap();
  const before=await counters(),trace=[];
  const probe=await page.evaluateHandle(async()=>{
    const editor=document.querySelector('.document-page .ProseMirror');
    const panel=document.querySelector('#native-tex-preview');
    const frames=[],inputs=[],carets=[],catches=[],tasks=[],reflows=[],nativeToPaint=[];
    const revisions=new Set();
    const received=new Map(),events={warm:0,full:0};
    let layoutStart,paragraphLayouts=0,fullLayouts=0;
    const startLayout=()=>{layoutStart=performance.now();};
    const endLayout=event=>{
      if(layoutStart!==undefined){
        reflows.push(performance.now()-layoutStart);
        if(event.detail?.scope==='paragraph')paragraphLayouts++;else fullLayouts++;
      }
      layoutStart=undefined;
    };
    window.addEventListener('lineae-before-layout',startLayout);
    window.addEventListener('lineae-layout',endLayout);
    const unlisten=await window.__TAURI__?.event?.listen('lineae-native-tex',({payload})=>{
      const data=payload?.event;
      if(data?.event==='ParagraphUpdate')events.warm++;
      if(data?.event==='LayoutUpdate')events.full++;
      if(data?.versions)received.set(String(data.versions.source_revision),performance.now());
    });
    let time,frame,lastInput=0;
    const paint=now=>{if(time!==undefined)frames.push(now-time);time=now;frame=requestAnimationFrame(paint);};
    frame=requestAnimationFrame(paint);
    const observer=new MutationObserver(()=>{
      const sheet=panel.querySelector('[data-paint-revision]');
      if(sheet && !revisions.has(sheet.dataset.paintRevision)){
        revisions.add(sheet.dataset.paintRevision);
        if(lastInput)catches.push(performance.now()-lastInput);
        const arrived=received.get(sheet.dataset.paintRevision);
        if(arrived!==undefined)nativeToPaint.push(performance.now()-arrived);
      }
    });
    observer.observe(panel,{subtree:true,attributes:true,attributeFilter:['data-paint-revision']});
    const long=new PerformanceObserver(list=>tasks.push(...list.getEntries().map(e=>e.duration)));
    if(PerformanceObserver.supportedEntryTypes.includes('longtask'))long.observe({type:'longtask'});
    function onInput(event){
      const start=performance.now();lastInput=start;
      if(event.inputType!=='insertText'||!event.data)return;
      const sel=editor.editor.state.selection,pos=sel.from,want=event.data;
      requestAnimationFrame(()=>{
        const {view,state}=editor.editor;
        if(pos+want.length>state.doc.content.size || state.doc.textBetween(pos,pos+want.length)!==want)return;
        const range=document.createRange(),a=view.domAtPos(pos),b=view.domAtPos(pos+want.length);
        range.setStart(a.node,a.offset);range.setEnd(b.node,b.offset);
        if(range.getBoundingClientRect().width>0)inputs.push(performance.now()-start);
        const live=document.getSelection();
        if(live?.rangeCount && live.isCollapsed && editor.contains(live.focusNode) &&
          live.getRangeAt(0).getBoundingClientRect().height>0)carets.push(performance.now()-start);
      });
    }
    editor.addEventListener('beforeinput',onInput,true);
    return {finish(){
      cancelAnimationFrame(frame);observer.disconnect();long.disconnect();editor.removeEventListener('beforeinput',onInput,true);
      window.removeEventListener('lineae-before-layout',startLayout);window.removeEventListener('lineae-layout',endLayout);
      unlisten?.();
      function summarize(values){
        if(!values.length)return {samples:0};
        const sorted=[...values].sort((a,b)=>a-b);
        const at=q=>Number(sorted[Math.ceil(q*sorted.length)-1].toFixed(2));
        return {samples:sorted.length,p50:at(.5),p95:at(.95),max:at(1)};
      }
      return {keyToVisibleFrame:summarize(inputs),keyToCaretFrame:summarize(carets),lastInputToSheetPaint:summarize(catches),
        frameInterval:summarize(frames),overTwoFrames:frames.filter(f=>f>1000/30+1).length,
        longTasks:summarize(tasks),paintedRevisions:revisions.size,reflowMs:summarize(reflows),
        nativeEventToPaint:summarize(nativeToPaint),layoutEvents:events,paragraphLayouts,fullLayouts};
    }};
  });
  const started=performance.now();
  try{
    // Includes replacement of multi-paragraph ranges while their native
    // revision is in flight. Verify after each action, including no-ops.
    for(let i=0;i<steps;i++){
      const choice=random(12);
      let key;
      if(choice<=4){
        const text=['rj','a','Q','文','xy'][choice];
        trace.push(['text',text]);insert(text);await page.keyboard.insertText(text);
      }else{
        if(choice===5||choice===6){key='Enter';insert('\n');}
        else if(choice===7 || choice===8){
          key=choice===7?'Backspace':'Delete';
          if(head===anchor){
            if(choice===7)anchor=Math.max(0,head-1);
            else head=Math.min(documentText.length,head+1);
          }
          insert('');
        }else{
          const forward=random(2)===1,extend=choice===11;
          key=(extend?'Shift+':'')+(forward?'ArrowRight':'ArrowLeft');
          if(!extend && anchor!==head)head=forward?later():earlier();
          else head=Math.max(0,Math.min(documentText.length,head+(forward?1:-1)));
          if(!extend)anchor=head;
        }
        trace.push(key);await page.keyboard.press(key);
      }
      assert.deepEqual(await model(),[documentText,anchor,head]);
    }
    await page.keyboard.press('End');
    await page.keyboard.type('Z');
    const committed=await model();
    await page.keyboard.press('ControlOrMeta+z');
    assert.notDeepEqual((await model())[0],committed[0]);
    await page.keyboard.press('ControlOrMeta+Shift+z');
    assert.equal((await model())[0],committed[0]);
    await page.waitForFunction(()=>document.querySelector('#native-tex-preview')?.dataset.state==='current',null,{timeout:90000});
    const after=await counters();
    const measurements=await probe.evaluate(p=>p.finish());
    const heapAtEnd=await retainedHeap();
    return {seed,steps,elapsedMs:Math.round(performance.now()-started),layoutPasses:after.LayoutCount-before.LayoutCount,
      layoutMs:Math.round(1000*(after.LayoutDuration-before.LayoutDuration)),mainThreadMs:Math.round(1000*(after.TaskDuration-before.TaskDuration)),
      heapChangeBytes:after.JSHeapUsedSize-before.JSHeapUsedSize,
      retainedHeapChangeBytes:heapAtEnd-heapAtStart,...measurements,renderer:await panel.getAttribute('data-renderer')};
  }catch(error){
    console.error('Hybrid stress reproduction',JSON.stringify({seed,step:trace.length,operations:trace.slice(-15),
      selection:await editor.evaluate(el=>({model:el.editor.state.selection.toJSON(),
        focus:document.activeElement?.tagName,dom:document.getSelection()?.focusNode?.parentElement?.outerHTML.slice(0,240)}))}));
    throw error;
  }
  finally{await probe.dispose();await cdp.detach();}
};
