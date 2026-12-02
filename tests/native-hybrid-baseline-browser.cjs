const assert=require('node:assert/strict');
const {spawn,execFileSync}=require('node:child_process');
const {once}=require('node:events');
const fs=require('node:fs/promises');
const {createServer}=require('node:http');
const {tmpdir}=require('node:os');
const {join,resolve,sep,extname,isAbsolute,basename}=require('node:path');
const {createInterface}=require('node:readline');
const {chromium}=require('playwright');
const {expect}=require('playwright/test');

const paragraph='Office first, multiple words and \\textbf{bold words}, followed by enough ordinary text to occupy several lines. ';
const raw=['\\section{Caption}','rj','rj','2','','','','2',paragraph.repeat(13),'\\newpage','rj'];
const source=['\\documentclass{article}','% UTF-8 source offsets: 中文𠮷','\\usepackage{fontspec}','\\directlua{luaotfload.add_fallback("lineaehybrid",{"file:FandolSong-Regular.otf:mode=node;"})}',
  '\\setmainfont[RawFeature={fallback=lineaehybrid}]{Latin Modern Roman}','\\usepackage[paperwidth=5in,paperheight=4in,margin=.65in]{geometry}',
  '\\begin{document}',raw.join('\r\n\r\n'),'\\end{document}',''].join('\r\n');

async function capture(inputSource=source) {
  const root=await fs.mkdtemp(join(tmpdir(),'lineae-hybrid-coordinates-'));
  await fs.writeFile(join(root,'main.tex'),inputSource);
  const child=spawn(process.env.RTEX_EXECUTABLE??'rtex',['serve','--project',root,'--main','main.tex','--build',join(root,'build'),'--eligibility','allowlist'],
    {stdio:['pipe','pipe','pipe'],windowsHide:true});
  let errors='';
  child.stderr.on('data',d=>{errors=(errors+d).slice(-4000);});
  const done=once(child,'close');
  try {
    const measured=await new Promise((accept,reject)=>{
      const result={pages:{},versions:null};
      const timer=setTimeout(()=>reject(Error('Timed out waiting for rtex '+errors)),90000);
      done.then(()=>{clearTimeout(timer);reject(Error('rtex exited '+errors));},reject);
      createInterface({input:child.stdout}).on('line',line=>{
        try {
          const event=JSON.parse(line);
          if(event.reply==='spans')result.spans=event.spans;
          if(event.event==='LayoutUpdate'){
            if(event.compile?.state!=='Ok')throw Error(JSON.stringify(event.compile)+' '+errors);
            for(const p of event.pages_changed)result.pages[p.page]=p;
            if(event.convergence.state==='Converged'){
              result.versions=event.versions;result.placements=event.placements;
            }
          }
          if(result.versions&&result.spans){clearTimeout(timer);accept(result);}
        }catch(e){clearTimeout(timer);reject(e);}
      });
      child.stdin.write(JSON.stringify({cmd:'spans',path:'main.tex'})+'\n');
    });
    return measured;
  }finally{
    child.stdin.end();
    await done;
    await fs.rm(root,{recursive:true,force:true,maxRetries:6,retryDelay:100});
  }
}

async function testDraftPixels(page){
  const result=await page.evaluate(async()=>{
    const {snapshotDraft}=await import('/src/ui/native-draft-ink.mjs');
    const {nativeEditMetrics}=await import('/src/ui/native-edit-metrics.mjs');
    const style=document.createElement('style');
    style.textContent='.native-pending-prose{position:absolute;inset:0}';
    document.head.append(style);
    const section=document.createElement('section');
    section.style.cssText='position:fixed;top:0;left:0;z-index:5;width:600px;';
    const block=document.createElement('p');
    Object.assign(block.style,{position:'absolute',left:'29px',top:'37px',width:'186px',font:'16px/24px serif',
      textAlign:'justify',whiteSpace:'pre-wrap',margin:'0'});
    block.append('A quick brown fox jumps over the lazy dog. ');
    const strong=document.createElement('strong');strong.textContent='First 中文';
    const em=document.createElement('em');em.textContent=' next words stay here.';
    block.append(strong,em,document.createElement('br'),'最后一行的字完整保留。');
    section.append(block);
    const sheets=[0,78].map(top=>{
      const element=document.createElement('div');
      element.style.cssText='position:absolute;left:0;width:600px;top:'+top+'px;height:'+(top?400:78)+'px;';
      section.append(element);return element;
    });
    document.body.append(section);
    function characters(roots){
      const out=[],range=document.createRange();
      for(const root of roots){
        const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
        let node;
        while((node=walker.nextNode()))for(let i=0;i<node.length;i++){
          const char=node.data[i];if(/\s/.test(char))continue;
          range.setStart(node,i);range.setEnd(node,i+1);
          const r=range.getBoundingClientRect();
          out.push({char,x:r.left,y:r.top});
        }
      }
      return out;
    }
    const before=characters([block]);
    const ink=snapshotDraft(block,sheets.map(element=>({element,box:element.getBoundingClientRect()})),nativeEditMetrics(document));
    const after=characters(ink);
    for(const group of ink)group.remove();
    block.textContent=('两端对齐的长段落，“中文和 Office” 都要保持字距。 ').repeat(45);
    block.style.width='510px';
    block.style.textIndent='2em';
    const plain=characters([block]);
    const plainInk=snapshotDraft(block,sheets.map(element=>({element,box:element.getBoundingClientRect()})),nativeEditMetrics(document));
    const plainAfter=characters(plainInk);
    const fragments=plainInk.reduce((count,group)=>count+group.childElementCount,0);
    const lines=new Set(plain.map(c=>c.y)).size;
    for(const group of plainInk)group.remove();
    const longMark=document.createElement('strong');
    longMark.textContent=block.textContent;block.replaceChildren('Paragraph before ',longMark,' and after.');
    const marked=characters([block]);
    const markedInk=snapshotDraft(block,sheets.map(element=>({element,box:element.getBoundingClientRect()})),nativeEditMetrics(document));
    const markedAfter=characters(markedInk);
    section.remove();style.remove();
    return {count:ink.length,text:after.map(c=>c.char).join(''),expected:before.map(c=>c.char).join(''),
      plainText:plainAfter.map(c=>c.char).join(''),plainExpected:plain.map(c=>c.char).join(''),fragments,lines,
      markedText:markedAfter.map(c=>c.char).join(''),markedExpected:marked.map(c=>c.char).join(''),
      dx:Math.max(...before.map((c,i)=>Math.abs(c.x-after[i]?.x)),...plain.map((c,i)=>Math.abs(c.x-plainAfter[i]?.x)),
        ...marked.map((c,i)=>Math.abs(c.x-markedAfter[i]?.x))),
      dy:Math.max(...before.map((c,i)=>Math.abs(c.y-after[i]?.y)),...plain.map((c,i)=>Math.abs(c.y-plainAfter[i]?.y)),
        ...marked.map((c,i)=>Math.abs(c.y-markedAfter[i]?.y)))};
  });
  assert.equal(result.count,2);
  assert.equal(result.text,result.expected);
  assert.equal(result.plainText,result.plainExpected);
  assert.equal(result.markedText,result.markedExpected);
  assert.ok(result.fragments<=result.lines,'Long justified text should paint once per visual line: '+
    JSON.stringify({fragments:result.fragments,lines:result.lines,dx:result.dx,dy:result.dy}));
  assert.ok(result.dx<1 && result.dy<1,'Intermediate ink moved while waiting for native layout '+JSON.stringify(result));
  console.log('Intermediate glyph origin displacement in CSS pixels',JSON.stringify({x:result.dx,y:result.dy}));
}

async function testFormulaDraft(page){
  await page.addScriptTag({url:'/vendor/mathlive/mathlive.min.js'});
  const result=await page.evaluate(async()=>{
    const {snapshotDraft}=await import('/src/ui/native-draft-ink.mjs');
    const {nativeEditMetrics}=await import('/src/ui/native-edit-metrics.mjs');
    const root=document.createElement('section'),block=document.createElement('div'),sheet=document.createElement('div');
    root.style.cssText='position:fixed;inset:0;z-index:9;';
    block.style.cssText='position:absolute;left:23px;top:55px;zoom:1.44;font:13.2835px serif;font-feature-settings:"kern" 1;';
    sheet.style.cssText='position:absolute;inset:0;';
    const field=document.createElement('math-field');
    field.value='\\frac{x+1}{2}';block.append(field);root.append(block,sheet);document.body.append(root);
    try{
      await customElements.whenDefined('math-field');
      for(let i=0;i<150 && !field.shadowRoot?.querySelector('.ML__mathit');i++)
        await new Promise(resolve=>requestAnimationFrame(resolve));
      await document.fonts.ready;
      const glyphs=shadow=>[...shadow.querySelectorAll('.ML__mathit,.ML__cmr')].filter(n=>!n.childElementCount).map(n=>{
        const rect=n.getBoundingClientRect();return {text:n.textContent,x:rect.left,y:rect.top,width:rect.width,fontSize:getComputedStyle(n).fontSize};
      });
      const before=glyphs(field.shadowRoot);
      const [held]=snapshotDraft(block,[{element:sheet,box:sheet.getBoundingClientRect()}],nativeEditMetrics(document));
      field.remove();
      const after=glyphs(held.querySelector('.native-pending-formula').shadowRoot);
      return {before,after,fields:held.querySelectorAll('math-field').length};
    }finally{root.remove();}
  });
  assert.equal(result.fields,0);
  assert.ok(result.before.length>=3);
  assert.deepEqual(result.before.map(g=>g.text),result.after.map(g=>g.text));
  for(const [i,glyph] of result.before.entries()){
    assert.equal(result.after[i].fontSize,glyph.fontSize);
    assert.ok(Math.abs(result.after[i].width-glyph.width)<.1,JSON.stringify(result));
    assert.ok(Math.max(Math.abs(result.after[i].x-glyph.x),Math.abs(result.after[i].y-glyph.y))<=1,JSON.stringify(result));
  }
}

// Exercise the shipped editor entry point. The bridge transports real rtex
// display lists and recorded font resources. Editing, transactions, source
// snapshots and the DOM handoff all run through the production application.
async function testDesktopDocument(browser, origin, initial, inputSource=source, proseGeometry=false) {
  const page=await browser.newPage({viewport:{width:1280,height:900}});
  const prose=inputSource!==source;
  const errors=[], events=[], fonts=new Map();
  let revision=0, liveSource='', published=null,holdUpdate=null,waitForUpdate=null;
  const seen=[],sources=new Map();
  let fontMap;
  const locate=name=>execFileSync(join(process.env.RTEX_TEXLIVE_BIN,process.platform==='win32'?'kpsewhich.exe':'kpsewhich'),
    [name],{encoding:'utf8',windowsHide:true}).trim();
  async function paintedSourceAfter(previous){
    const number=await page.evaluate(()=>{
      const panel=document.querySelector('#native-tex-preview');
      return panel?.dataset.state==='current' ? Number(panel.querySelector('[data-native-page][data-paint-revision]')?.dataset.paintRevision) : 0;
    });
    return number>previous && sources.get(number)===liveSource ? liveSource : '';
  }
  page.on('pageerror',e=>errors.push(e.message));
  try{
    await page.exposeFunction('nativeTestCommand',async(command,args={})=>{
      if(command==='native_tex_open'||command==='native_tex_update'){
        if(holdUpdate)await holdUpdate;
        if(command==='native_tex_update')await waitForUpdate?.(args.source);
        const next=++revision;
        liveSource=args.source;
        sources.set(next,args.source);
        const replay={command,next,paths:args.spanPaths,opening:args.source===inputSource,
          bodyEnd:args.source.split('\\begin{document}').at(-1).slice(-105),compiled:false};
        seen.push(replay);
        const measured=liveSource===inputSource?initial:await capture(liveSource);
        replay.compiled=true;
        for(const p of Object.values(measured.pages))for(const f of Object.values(p.dl.fonts)){
          if(f.filename)fonts.set('file:'+f.filename+'#'+(f.subfont??0),f.filename);
        }
        events.push({event:'LayoutUpdate',versions:{...measured.versions,source_revision:next,layout_version:next},
          compile:{state:'Ok'},convergence:{state:'Converged'},placements:measured.placements,
          pages_total:Object.keys(measured.pages).length,pages_changed:Object.values(measured.pages)});
        published=measured;
        return {sessionId:'paper',sourceRevision:next,editId:next,routed:'background',sourceSpans:{'main.tex':measured.spans}};
      }
      if(command==='native_tex_poll')return events.splice(0);
      if(command==='native_tex_type_one_font'){
        fontMap??=(await fs.readFile(locate('pdftex.map'),'utf8')).split(/\r?\n/);
        const name=args.key.replace(/^tfm:/,'');
        const mapEntry=fontMap.find(line=>line.trim().split(/\s+/,1)[0]===name);
        assert.ok(mapEntry,'Type 1 font mapping for '+name);
        const outline=mapEntry.match(/<+([^<\s]+\.pf[ab])\b/i)?.[1];
        const encoding=mapEntry.match(/<+\[?([^<\s]+\.enc)\b/i)?.[1];
        assert.ok(outline,mapEntry);
        return {bytes:[...await fs.readFile(locate(outline))],mapEntry,encoding:encoding?await fs.readFile(locate(encoding),'utf8'):null};
      }
      if(command==='native_tex_close')return;
      return null;
    });
    // The desktop's native_tex_font returns an IPC binary Response. Sending
    // a full CJK font as millions of Playwright arguments can stall the paper
    // long after TeX has returned the correct display list.
    await page.route('**/__rtex_font?*',async route=>{
      const key=new URL(route.request().url()).searchParams.get('key');
      const file=fonts.get(key);
      if(!file){
        errors.push('Unregistered native font '+key);
        return route.fulfill({status:404});
      }
      return route.fulfill({path:isAbsolute(file)?file:locate(basename(file)),contentType:'application/octet-stream'});
    });
    await page.addInitScript(()=>{
      localStorage.setItem('lineae.native-document-workspace','0');
      window.__LINEAE_DESKTOP_ENGINE_TOGGLE__=true;
      window.__TAURI__={core:{invoke:async(name,args)=>{
        if(name!=='native_tex_font')return window.nativeTestCommand(name,args);
        const response=await fetch('/__rtex_font?key='+encodeURIComponent(args.key));
        if(!response.ok)throw Error('Missing native font '+args.key);
        return response.arrayBuffer();
      }}};
    });
    let releaseEditor;
    const startup=new Promise(resolve=>{releaseEditor=resolve;});
    await page.route('**/editor.mjs',async route=>{await startup;await route.continue();},{times:1});
    await page.goto(origin+(proseGeometry?'/?rtex-prose-geometry=1':''),{waitUntil:'commit'});
    try{
      await page.locator('header .open').waitFor({state:'attached'});
      assert.equal(await page.locator('header .open').isVisible(),false,'The initial paint must not expose the unassembled File controls');
    }finally{releaseEditor();}
    await page.locator('header #toolbar-collapse').waitFor();
    const doc=page.locator('.document-page .ProseMirror');
    await page.locator('input#file').setInputFiles({name:'coordinates.tex',mimeType:'text/plain',buffer:Buffer.from(inputSource)});
    await doc.getByText(prose?'Mirror line.':'Caption',{exact:true}).first().waitFor({state:'attached'});
    await page.locator('#native-tex-toggle').click();
    const sheet=page.locator('#native-tex-preview [data-native-page]').first();
    await sheet.locator('canvas').waitFor();
    assert.deepEqual(seen.find(f=>f.opening)?.paths,['main.tex'],'The production snapshot supplies source ownership');
    function paperGlyph(spelling, occurrence=0, glyphIndex=-1, advance=.8, line=0) {
      const bytes=Buffer.from(liveSource);
      const owner=published.spans.filter(span=>bytes.subarray(span.range.start,span.range.end).toString().trim()===spelling)[occurrence];
      assert.ok(owner,'No native source span for '+spelling);
      const frag=published.placements.find(p=>p.par_id===owner.id).fragments[0];
      const dl=published.pages[frag.page].dl;
      const row=dl.lines.find(l=>Math.abs(l.x-frag.xs[line])<=64&&Math.abs(l.y-frag.baselines[line])<=64);
      const glyph=row.items.filter(it=>it[0]==='g').at(glyphIndex);
      return {
        canvas:page.locator('#native-tex-preview [data-native-page="'+frag.page+'"] canvas'),
        x:(glyph[4]+advance*glyph[6])/dl.page_width,
        y:(glyph[5]-row.h/2)/dl.page_height,
        bottom:(row.y+row.d)/dl.page_height,
      };
    }
    async function paperPoint(spelling, occurrence=0, glyphIndex=-1,advance=.8,line=0) {
      const {canvas,x,y}=paperGlyph(spelling,occurrence,glyphIndex,advance,line);
      return canvas.evaluate((element,{x,y})=>{
        const box=element.getBoundingClientRect();
        return {x:box.left+x*box.width,y:box.top+y*box.height};
      },{x,y});
    }
    if(proseGeometry){
      await expect.poll(()=>paintedSourceAfter(0)).toBe(inputSource);
      const canvas=sheet.locator('canvas'),zoom=page.locator('.document-status input[type=range]');
      const finalWidth=(await canvas.boundingBox()).width*122/Number(await zoom.inputValue());
      await zoom.evaluate(input=>{
        input.value='122';input.dispatchEvent(new Event('input',{bubbles:true}));
      });
      await expect.poll(async()=>Math.abs((await canvas.boundingBox()).width-finalWidth)).toBeLessThan(2);
      const cjk=geometryProse,first=await paperPoint(cjk,0,2),second=await paperPoint(cjk,0,6);
      const selection=()=>doc.evaluate(el=>{
        const {anchor,head,$head}=el.editor.state.selection;
        return {focused:el===document.activeElement,block:$head.index(0),offset:$head.parentOffset,size:Math.abs(anchor-head)};
      });
      const ink=()=>canvas.evaluate(c=>c.toDataURL());
      const overlays=page.locator('.native-draft-mask,.native-pending-prose');
      const caret=sheet.locator('.native-rich-caret');
      const title=await paperPoint('\\section{标题}');
      await page.mouse.click(title.x,title.y);
      assert.deepEqual(await selection(),{focused:true,block:1,offset:2,size:0});
      await expect(caret).toHaveCount(1);
      await page.keyboard.press('Shift+Home');
      assert.deepEqual(await selection(),{focused:true,block:1,offset:0,size:2});
      const number=await paperPoint('\\section{标题}',0,0,.5);
      const highlight=sheet.locator('.native-rich-range');
      await expect.poll(async()=>(await highlight.boundingBox())?.x??0).toBeGreaterThan(number.x);
      const short=await paperPoint('Mirror line.',0,0,.2);
      const paperBox=await canvas.boundingBox();
      await page.mouse.move(short.x,short.y);
      await page.mouse.down();
      await page.mouse.move(paperBox.x+paperBox.width-8,short.y);
      await page.mouse.up();
      assert.deepEqual(await selection(),{focused:true,block:0,offset:12,size:12},
        'The endpoint snaps to the line end even past the last glyph');
      await page.mouse.move(first.x,first.y);
      await page.mouse.down();
      await page.mouse.move(second.x,second.y);
      await page.mouse.up();
      assert.deepEqual(await selection(),{focused:true,block:2,offset:7,size:4});
      await expect(sheet.locator('.native-rich-range')).toHaveCount(1);
      await page.mouse.click(first.x,first.y);
      await expect(caret).toHaveCount(1);
      const down=await paperPoint(cjk,0,2,.8,1);
      await page.keyboard.press('ArrowDown');
      await expect.poll(async()=>Math.abs((await caret.boundingBox()).y+
        (await caret.boundingBox()).height/2-down.y)).toBeLessThan(8);
      await page.keyboard.press('ArrowUp');
      assert.deepEqual(await selection(),{focused:true,block:2,offset:3,size:0});
      await page.keyboard.press('End');
      assert.ok((await selection()).offset>3,'End uses the last stop on the rtex line');
      await page.mouse.click(first.x,first.y);
      const original=await ink(),before=revision;
      let release;
      holdUpdate=new Promise(resolve=>{release=resolve;});
      try{
        await page.keyboard.press('Enter');
        await page.keyboard.insertText('新增的文字');
        await expect(doc.locator('p').nth(2)).toHaveText(/^新增的文字/);
        await expect(page.locator('main.native-rtex-prose')).toHaveCSS('opacity','0');
        await expect(overlays).toHaveCount(0);
        await expect(caret).toHaveCount(0);
        assert.equal(await ink(),original,'A pending split leaves the exact paper pixels intact');
      }finally{holdUpdate=null;release();}
      await expect.poll(()=>paintedSourceAfter(before),{timeout:45000}).toContain('新增的文字');
      await expect(caret).toHaveCount(1);
      await expect(overlays).toHaveCount(0);
      assert.notEqual(await ink(),original,'The replacement ink must come from a real rtex frame');
      const afterSplit=revision;
      await page.keyboard.press('Backspace');
      await expect(doc.locator('p').nth(2)).toHaveText(/^新增的文中/);
      await expect.poll(()=>paintedSourceAfter(afterSplit),{timeout:45000}).toContain('新增的文中');
      const afterDelete=revision;
      await page.keyboard.press('ControlOrMeta+z');
      await expect(doc.locator('p').nth(2)).toHaveText(/^新增的文字/);
      await expect.poll(()=>paintedSourceAfter(afterDelete),{timeout:45000}).toContain('新增的文字');
      const beforeIme=revision,previousInk=await ink();
      const cdp=await page.context().newCDPSession(page);
      await cdp.send('Input.imeSetComposition',{text:'han',selectionStart:3,selectionEnd:3});
      await expect(doc.locator('p').nth(2)).toHaveText(/^新增的文字han/);
      assert.equal(await ink(),previousInk,'IME preedit must stay off the TeX paper');
      assert.equal(revision,beforeIme,'Preedit must stay out of source revisions');
      await page.waitForTimeout(400); // Let the compilation badge debounce expire.
      await expect(page.locator('.document-status-compile')).toBeHidden();
      await cdp.send('Input.insertText',{text:'汉'});
      await page.keyboard.type('xyz');
      await expect(doc.locator('p').nth(2)).toHaveText(/^新增的文字汉xyz中/);
      await expect.poll(()=>paintedSourceAfter(beforeIme),{timeout:45000}).toContain('新增的文字汉xyz中');
      await expect(page.locator('.document-status-compile')).toBeHidden();
      const beforeBlank=revision;
      const end=await paperPoint('Mirror line.');
      await page.mouse.click(end.x,end.y);
      for(let i=0;i<3;i++)await page.keyboard.press('Enter');
      assert.deepEqual(await selection(),{focused:true,block:3,offset:0,size:0});
      await expect.poll(async()=>(await paintedSourceAfter(beforeBlank)).match(/\\strut\b/g)?.length??0,
        {timeout:45000}).toBe(3);
      await expect(caret).toHaveCount(1);
      const third=(await caret.boundingBox()).y;
      await page.keyboard.press('ArrowUp');
      assert.equal((await selection()).block,2);
      await expect.poll(async()=>(await caret.boundingBox()).y).toBeLessThan(third-5);
      const beforeFill=revision;
      await page.keyboard.insertText('填入空行');
      await expect.poll(async()=>(await paintedSourceAfter(beforeFill)).replaceAll('\r\n','\n'),{timeout:45000})
        .toContain('\\strut\n\n填入空行\n\n\\strut\n\n\\section{标题}');
      const heading='\\section{标题}',headingBottom=paperGlyph(heading).bottom;
      const prefixInk=()=>canvas.evaluate((element,bottom)=>{
        const crop=document.createElement('canvas');
        crop.width=element.width;
        crop.height=Math.ceil(element.height*bottom)+2;
        crop.getContext('2d').drawImage(element,0,0);
        return crop.toDataURL();
      },headingBottom);
      const beforeHeading=revision,priorInk=await prefixInk();
      const at=await paperPoint(heading);
      await page.mouse.click(at.x,at.y);
      holdUpdate=new Promise(resolve=>{release=resolve;});
      try{
        await page.keyboard.press('Enter');
        await expect(doc.locator('h1 + p')).toHaveAttribute('data-blank-line','true');
        await page.keyboard.press('Enter');await page.keyboard.press('Enter');
        assert.equal(await prefixInk(),priorInk,'The previous paragraphs and title stay intact during repeated Enter');
      }finally{holdUpdate=null;release();}
      await expect.poll(async()=>(await paintedSourceAfter(beforeHeading)).replaceAll('\r\n','\n'),{timeout:45000})
        .toContain(heading+'\n\n\\strut\n\n\\strut\n\n\\strut\n\n');
      assert.equal(await prefixInk(),priorInk,'New blank rows below the title do not repaint earlier ink elsewhere');
      await expect(overlays).toHaveCount(0);

      const tail='其余也是';
      await page.locator('#native-tex-preview').evaluate((panel,y)=>{
        const view=panel.getBoundingClientRect();
        panel.scrollTop+=y-view.top-view.height/2;
      },(await paperPoint(tail)).y);
      const last=await paperPoint(tail);
      await page.mouse.click(last.x,last.y);
      const {block:lastBlock,focused,offset}=await selection();
      assert.ok(focused && offset===tail.length,'The last text row is in the viewport and selected');
      const beforeEnd=revision;
      const previousPaper=await ink();
      for(let i=0;i<3;i++)await page.keyboard.press('Enter');
      await expect.poll(async()=>(await paintedSourceAfter(beforeEnd)).replaceAll('\r\n','\n'),{timeout:45000})
        .toContain('其余也是\n\n\\strut\n\n\\strut\n\n\\strut\n\n\\end{document}');
      await expect(caret).toHaveCount(1);
      assert.equal((await selection()).block,lastBlock+3);
      let caretY=(await caret.boundingBox()).y;
      for(let block=lastBlock+2;block>lastBlock;block--){
        await page.keyboard.press('ArrowUp');
        assert.equal((await selection()).block,block);
        await expect.poll(async()=>(await caret.boundingBox()).y).toBeLessThan(caretY-5);
        caretY=(await caret.boundingBox()).y;
      }
      assert.equal(await ink(),previousPaper,'Terminal blank rows add caret positions without moving existing glyphs');

      const firstBlank=await caret.boundingBox();
      const tailStart=await paperPoint(tail,0,0,.2),tailEnd=await paperPoint(tail);
      const unpaintedEdit=revision;
      holdUpdate=new Promise(resolve=>{release=resolve;});
      try{
        await page.mouse.click(tailStart.x,tailStart.y);
        await page.keyboard.insertText('前');
        await page.mouse.click(firstBlank.x,firstBlank.y+firstBlank.height/2);
        assert.deepEqual(await selection(),{focused:true,block:lastBlock+1,offset:0,size:0});
        await expect(caret).toHaveCount(1);
        await page.mouse.click(tailEnd.x,tailEnd.y);
        assert.deepEqual(await selection(),{focused:true,block:lastBlock,offset:tail.length+1,size:0});
        await page.keyboard.insertText('后');
        await expect(doc.locator('p').filter({hasText:'前其余也是后'})).toHaveCount(1);
        assert.equal(await ink(),previousPaper,'Clicks use the old rtex pixels while transactions update the current text');
      }finally{holdUpdate=null;release();}
      await expect.poll(()=>paintedSourceAfter(unpaintedEdit),{timeout:45000}).toContain('前其余也是后');
      assert.deepEqual(errors,[]);
      return;
    }
    if(prose){
      await expect.poll(()=>paintedSourceAfter(0)).toBe(inputSource);
      await page.locator('.document-status input[type=range]').evaluate(zoom=>{
        zoom.value='144';zoom.dispatchEvent(new Event('input',{bubbles:true}));
      });
      await expect.poll(()=>sheet.locator('canvas').evaluate(canvas=>canvas.getBoundingClientRect().width)).toBeGreaterThan(800);
      const original='Mirror line.',next='The neighbor stays.';
      const edited=original+' considerably longer text';
      const offset=edited.indexOf('longer');
      const selection=()=>doc.evaluate(el=>{
        const head=el.editor.state.selection.$head;
        return [el===document.activeElement,head.index(0),head.parentOffset];
      });
      const point=(text,offset)=>text.evaluate((el,index)=>{
        const nodes=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);
        let node;
        while((node=nodes.nextNode()) && index>=node.length)index-=node.length;
        if(!node)throw Error('The text boundary is missing');
        const range=document.createRange();
        range.setStart(node,index);range.collapse(true);
        const box=range.getBoundingClientRect();
        return {x:box.left,y:(box.top+box.bottom)/2};
      },offset);
      const movement=(a,b)=>Math.max(Math.abs(a.x-b.x),Math.abs(a.y-b.y));
      const second=await paperPoint(original,1);
      const neighbor=await paperPoint(next);
      await page.mouse.click(second.x,second.y);
      await expect(page.locator('main.native-ink-confirmed')).toHaveCount(1);
      assert.deepEqual(await selection(),[true,1,original.length]);
      const before=revision;
      const body=doc.locator('p').nth(1);
      let release;
      holdUpdate=new Promise(resolve=>{release=resolve;});
      const idle=await page.evaluateHandle(()=>{
        const request=window.requestIdleCallback;
        let resume;
        const busy=new Promise(resolve=>{resume=resolve;});
        window.requestIdleCallback=(callback,options)=>request.call(window,deadline=>busy.then(()=>callback(deadline)),options);
        return ()=>{window.requestIdleCallback=request;resume();};
      });
      let live,displacement;
      try{
        const firstFrame=await page.evaluateHandle(()=>{
          let result;
          const editor=document.querySelector('.document-page .ProseMirror');
          editor.addEventListener('input',()=>requestAnimationFrame(()=>{
            result=[editor.querySelectorAll(':scope > p')[1].textContent,
              getComputedStyle(editor.closest('main')).opacity];
          }),{once:true});
          return ()=>result;
        });
        await page.keyboard.insertText(edited.slice(original.length));
        await page.waitForFunction(read=>read(),firstFrame);
        assert.deepEqual(await firstFrame.evaluate(read=>read()),[edited,'1'],'The first input frame must show the edit without TeX');
        await firstFrame.dispose();
        await expect(body.locator('.tex-word-glue').filter({hasText:/^ *$/})).toHaveCount(1);
        live=await point(body,offset);
        await page.mouse.click(neighbor.x,neighbor.y);
        assert.deepEqual(await selection(),[true,2,next.length]);
        const copy=sheet.locator('.native-pending-prose').filter({hasText:edited});
        const retained=await point(copy,offset);
        await page.mouse.click(retained.x,retained.y);
        assert.deepEqual(await selection(),[true,1,offset],'Clicking retained ink must restore the exact live caret while TeX is still blocked');
        await expect(copy).toHaveCount(0);
        displacement=movement(live,retained);
        assert.ok(displacement<=2 && movement(retained,await point(body,offset))<=2,'Visible text moved during focus handoff');
        await expect(sheet).toHaveAttribute('data-paint-revision',String(before));
      }finally{
        await idle.evaluate(resume=>resume());
        await idle.dispose();
        holdUpdate=null;release();
      }
      const expected=inputSource.replace('\r\n'+original+'\r\n\r\n'+next,'\r\n'+edited+'\r\n\r\n'+next);
      await expect.poll(()=>paintedSourceAfter(before),{timeout:60000}).toBe(expected);
      await expect(sheet.locator('.native-pending-prose,.native-draft-mask')).toHaveCount(0);
      await expect(page.locator('main.native-ink-confirmed')).toHaveCount(1);
      const confirmed=await point(body,offset);
      const native=await paperPoint(edited,0,edited.slice(0,offset).replaceAll(' ','').length,0);
      const caret=await sheet.locator('.native-rich-caret').boundingBox();
      assert.ok(Math.abs(caret.x-native.x)<=1,'The confirmed caret belongs to the same glyph in rtex');
      const confirmation={x:confirmed.x-live.x,y:confirmed.y-live.y};
      assert.ok(Math.max(Math.abs(confirmation.x),Math.abs(confirmation.y))<=2,
        'The sentence spacing or baseline moved when TeX took over the line '+JSON.stringify(confirmation));
      assert.deepEqual(await selection(),[true,1,offset]);
      const editedRevision=revision;
      await page.keyboard.press('ControlOrMeta+z');
      await expect.poll(()=>paintedSourceAfter(editedRevision),{timeout:60000}).toBe(inputSource);
      const undoRevision=revision;
      await page.keyboard.press('ControlOrMeta+Shift+z');
      await expect.poll(()=>paintedSourceAfter(undoRevision),{timeout:60000}).toBe(expected);
      await page.evaluate(async()=>{
        const root=await navigator.storage.getDirectory();
        const file=await root.getFileHandle('prose-saved.tex',{create:true});
        window.showSaveFilePicker=async()=>file;
      });
      await page.keyboard.press('ControlOrMeta+s');
      await expect(page.locator('#status')).toHaveText(/^(Saved|已保存)$/);
      const saved=Buffer.from(await page.evaluate(async()=>{
        const root=await navigator.storage.getDirectory();
        const file=await (await root.getFileHandle('prose-saved.tex')).getFile();
        return Array.from(new Uint8Array(await file.arrayBuffer()));
      }));
      assert.deepEqual(saved,Buffer.from(expected),'Save retains the exact CRLF source, including the first occurrence and UTF-8 comment');
      const savedRevision=revision;
      await page.locator('input#file').setInputFiles({name:'prose-saved.tex',mimeType:'text/plain',buffer:saved});
      await expect.poll(()=>paintedSourceAfter(savedRevision),{timeout:60000}).toBe(expected);
      assert.deepEqual(await doc.locator('p').allTextContents(),[original,edited,next]);
      {
        const prior=revision, target=await paperPoint(edited), other=await paperPoint(next);
        let releaseObsolete,releaseLatest,requested='',latestRequested=false;
        const obsolete=new Promise(resolve=>{releaseObsolete=resolve;});
        const latest=new Promise(resolve=>{releaseLatest=resolve;});
        waitForUpdate=text=>{
          if(!requested){requested=text;return obsolete;}
          latestRequested=true;return latest;
        };
        try{
          await page.mouse.click(target.x,target.y);
          await page.keyboard.press('End');
          await page.keyboard.insertText('Q');
          await expect.poll(()=>requested).toContain(edited+'Q');
          await page.keyboard.press('Backspace');
          await page.mouse.click(other.x,other.y);
          await expect(body).toHaveText(edited);
          releaseObsolete();
          await expect.poll(()=>latestRequested,{timeout:60000}).toBe(true);
          await expect.poll(()=>events.length).toBe(0);
          await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
          const dl=Object.values(published.pages)[0].dl;
          const row=dl.lines.find(line=>line.items.some(glyph=>glyph[0]==='g'&&glyph[2]===81));
          assert.ok(row,'The obsolete result contains the erased glyph');
          const glyph=row.items.find(item=>item[0]==='g'&&item[2]===81);
          const box=await sheet.locator('canvas').boundingBox();
          const png=await page.screenshot({scale:'css',caret:'hide',clip:{
            x:Math.ceil(box.x+glyph[4]*box.width/dl.page_width)+1,
            y:Math.floor(box.y+(glyph[5]-row.h)*box.height/dl.page_height),
            width:Math.floor(glyph[6]*box.width/dl.page_width)-2,
            height:Math.ceil((row.h+row.d)*box.height/dl.page_height),
          }});
          const ink=await page.evaluate(async data=>{
            const image=await createImageBitmap(await(await fetch('data:image/png;base64,'+data)).blob());
            const canvas=document.createElement('canvas');canvas.width=image.width;canvas.height=image.height;
            const ctx=canvas.getContext('2d');ctx.drawImage(image,0,0);image.close();
            const pixels=ctx.getImageData(0,0,canvas.width,canvas.height).data;
            let dark=0;
            for(let i=0;i<pixels.length;i+=4)if(pixels[i]<100&&pixels[i+1]<100&&pixels[i+2]<100)dark++;
            return dark;
          },png.toString('base64'));
          const painted=Number(await sheet.getAttribute('data-paint-revision'));
          assert.deepEqual({ink,painted},{ink:0,painted:prior},'A late compile must not flash an erased glyph onto the page');
        }finally{waitForUpdate=null;releaseObsolete();releaseLatest();}
        await expect.poll(()=>paintedSourceAfter(prior),{timeout:60000}).toBe(expected);
      }
      {
        const prior=revision,target=await paperPoint(edited);
        let releaseUpdate,waitingFor='',typed='a';
        waitForUpdate=text=>{
          waitingFor=text;
          return new Promise(resolve=>{releaseUpdate=resolve;});
        };
        try{
          await page.mouse.click(target.x,target.y);
          await page.keyboard.press('End');
          await page.keyboard.insertText(typed);
          await expect.poll(()=>waitingFor).toContain(edited+typed);
          for(const letter of 'bcdefgh'){
            await page.keyboard.insertText(letter);
            typed+=letter;
            releaseUpdate();
            await expect.poll(()=>waitingFor,{timeout:60000}).toContain(edited+typed);
            await expect.poll(()=>events.length).toBe(0);
            await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
            await expect(sheet).toHaveAttribute('data-paint-revision',String(prior));
            assert.ok(await sheet.locator('.native-draft-mask').count()>0,'The displayed revision still needs its mask');
          }
        }finally{waitForUpdate=null;releaseUpdate?.();}
        await expect.poll(()=>paintedSourceAfter(prior),{timeout:60000}).toBe(expected.replace(edited,edited+typed));
        await expect(sheet.locator('.native-draft-mask')).toHaveCount(0);
      }
      {
        const prior=revision,beforeSize=liveSource,target=await paperPoint(original,0,0,.15);
        const font=page.locator('[data-format-attribute="fontSize"]'),main=doc.locator('xpath=ancestor::main');
        await page.mouse.click(target.x,target.y);
        await expect(font).toHaveValue('10pt');
        await doc.evaluate(el=>el.editor.commands.setTextSelection({from:1,to:7}));
        let release;
        holdUpdate=new Promise(resolve=>{release=resolve;});
        try{
          await font.selectOption('36pt');
          await expect(doc.locator('p').first().locator('[data-text-style]')).toHaveText('Mirror');
          await expect(main).toHaveCSS('opacity','0');
          await expect(sheet).toHaveAttribute('data-paint-revision',String(prior));
          await expect(sheet.locator('.native-draft-mask,.native-pending-prose')).toHaveCount(0);
        }finally{holdUpdate=null;release();}
        await expect.poll(()=>paintedSourceAfter(prior),{timeout:60000}).toContain('\\fontsize{36}{44}\\selectfont Mirror');
        await expect(main).toHaveCSS('opacity','0');
        const dl=published.pages[1].dl;
        const sized=dl.lines.flatMap(line=>line.items).filter(item=>item[0]==='g'&&Math.abs(dl.fonts[item[1]]?.size/65536-36)<.01);
        assert.equal(sized.map(item=>String.fromCodePoint(item[2])).join(''),'Mirror');
        const range=await sheet.locator('.native-rich-range').evaluate(element=>{
          const box=element.getBoundingClientRect(),paper=element.parentElement.querySelector('canvas').getBoundingClientRect();
          return {left:box.left-paper.left,right:box.right-paper.left,scale:paper.width};
        });
        const first=sized[0],last=sized.at(-1);
        assert.ok(Math.abs(range.left-first[4]*range.scale/dl.page_width)<1);
        assert.ok(Math.abs(range.right-(last[4]+last[6])*range.scale/dl.page_width)<1);
        const resizedRevision=revision,resizedSource=liveSource;
        await page.keyboard.press('ControlOrMeta+z');
        await expect.poll(()=>paintedSourceAfter(resizedRevision),{timeout:60000}).toBe(beforeSize);
        const undoRevision=revision;
        await page.keyboard.press('ControlOrMeta+Shift+z');
        await expect.poll(()=>paintedSourceAfter(undoRevision),{timeout:60000}).toBe(resizedSource);
        await doc.evaluate(el=>el.editor.commands.setTextSelection(1));
        await font.selectOption('24pt');
        const beforeTyping=revision;
        holdUpdate=new Promise(resolve=>{release=resolve;});
        try{
          await page.keyboard.insertText('New');
          await expect(doc.locator('p').first()).toHaveText('New'+original);
          await expect(main).toHaveCSS('opacity','0');
          await expect(sheet).toHaveAttribute('data-paint-revision',String(beforeTyping));
          await expect(sheet.locator('.native-draft-mask,.native-pending-prose')).toHaveCount(0);
        }finally{holdUpdate=null;release();}
        await expect.poll(()=>paintedSourceAfter(beforeTyping),{timeout:60000}).toContain('\\fontsize{24}{29}\\selectfont New');
        console.log('PASS: 36pt TeX glyphs and selection share the same geometry, with exact paint through resize and history.');
      }
      {
        const prior=revision;
        await page.locator('input#file').setInputFiles({name:'prose-paste.tex',mimeType:'text/plain',buffer:Buffer.from(inputSource)});
        await expect.poll(()=>paintedSourceAfter(prior),{timeout:60000}).toBe(inputSource);
        await page.context().grantPermissions(['clipboard-read','clipboard-write']);
        const words='ordinary draft reading continues with several different words for an exact break. ';
        const paragraphs=Array.from({length:26},(_,i)=>'Pasted line '+(i+1)+'. '+words.repeat(4).trim());
        const long=[words.repeat(130).trim()+' '];
        const preview=page.locator('#native-tex-preview'),main=doc.locator('xpath=ancestor::main');
        await page.evaluate(()=>{
          window.hiddenPasteLayouts=0;
          window.addEventListener('lineae-before-layout',()=>{
            if(document.querySelector('main[data-native-layout-waiting]'))window.hiddenPasteLayouts++;
          });
        });
        let pastedSource;
        for(const [lines,toolbar] of [[paragraphs,false],[paragraphs,true],[long,false]]){
          await preview.evaluate(el=>{el.scrollTop=0;});
          const target=await paperPoint(original,0,0,.1);
          await page.mouse.click(target.x,target.y);
          assert.deepEqual(await selection(),[true,0,0]);
          const insert=lines.join('\r\n');
          const undoTo=liveSource,earlier=revision;
          let requested='',release;
          const held=new Promise(resolve=>{release=resolve;});
          waitForUpdate=text=>{requested=text;return held;};
          try{
            if(toolbar){
              await page.evaluate(text=>navigator.clipboard.writeText(text),insert);
              await page.getByRole('button',{name:/^(Paste|粘贴)$/}).click();
            }else{
              await doc.evaluate((el,text)=>{
                const clipboardData=new DataTransfer();clipboardData.setData('text/plain',text);
                el.dispatchEvent(new ClipboardEvent('paste',{clipboardData,bubbles:true,cancelable:true}));
              },insert);
            }
            await expect.poll(()=>requested).toContain(lines.at(-1));
            await expect(main).toHaveCSS('opacity','0');
            await expect(preview.locator('[data-native-page]')).toHaveCount(1);
            await expect(preview.locator('.native-draft-mask,.native-pending-prose')).toHaveCount(0);
            assert.equal(await page.evaluate(()=>window.hiddenPasteLayouts),0);
            assert.deepEqual(await doc.locator('p').allTextContents(),[
              ...lines.slice(0,-1),lines.at(-1)+original,original,next,
            ]);
          }finally{waitForUpdate=null;release();}
          await expect.poll(()=>paintedSourceAfter(earlier),{timeout:60000}).toBe(requested);
          assert.ok(Object.keys(published.pages).length>1);
          await expect(main).not.toHaveAttribute('data-native-layout-waiting','');
          const caret=preview.locator('.native-rich-caret');
          await expect(caret).toBeInViewport();
          assert.ok(Number(await caret.evaluate(el=>el.parentElement.dataset.nativePage))>1);
          if(lines===paragraphs){
            if(toolbar)assert.equal(liveSource,pastedSource,'Keyboard and ribbon paste produce the same TeX paragraph breaks');
            else pastedSource=liveSource;
          }
          const pasted=revision;
          await page.keyboard.press('ControlOrMeta+z');
          await expect.poll(()=>paintedSourceAfter(pasted),{timeout:60000}).toBe(undoTo);
        }
        console.log('PASS: large plain pastes paint real TeX line breaks, share paragraph boundaries across paste routes and undo in one step.');
      }
      assert.deepEqual(errors,[]);
      console.log('PASS: plain prose on real rtex pages at 144%, first input frame, undo/redo, exact save and reopen.');
      console.log('Movement in CSS px',JSON.stringify({retained:displacement,confirmed:confirmation}));
      return;
    }
    let coords=await paperPoint('rj',1);
    await page.mouse.click(coords.x,coords.y);
    await page.locator('main.native-ink-confirmed').waitFor({state:'attached',timeout:15000});
    assert.equal(await doc.evaluate(el=>el===document.activeElement&&el.editor.state.selection.$from.parent.textContent),'rj');
    // The native painter only retains nearby sheets. Keep the same logical
    // selection while a second sheet is scrolled into view and painted.
    const originalTree=await doc.evaluate(el=>el.editor.state.doc.toJSON());
    await page.keyboard.press('ControlOrMeta+a');
    const selected=await doc.evaluate(el=>el.editor.state.selection.toJSON());
    await expect.poll(()=>page.locator('[data-native-page="1"] .native-rich-range').count()).toBeGreaterThan(0);
    const secondSheet=page.locator('[data-native-page="2"]');
    await secondSheet.scrollIntoViewIfNeeded();
    await expect.poll(()=>secondSheet.locator('.native-rich-range').count()).toBeGreaterThan(0);
    assert.deepEqual(await doc.evaluate(el=>el.editor.state.selection.toJSON()),selected);
    await page.context().grantPermissions(['clipboard-read','clipboard-write']);
    await page.keyboard.press('ControlOrMeta+x');
    await expect.poll(()=>doc.evaluate(el=>el.editor.state.doc.textContent)).toBe('');
    const copied=await page.evaluate(()=>navigator.clipboard.readText());
    assert.ok(copied.includes('Caption') && copied.includes('Office first') && copied.trimEnd().endsWith('rj'));
    await page.keyboard.press('ControlOrMeta+v');
    await expect.poll(()=>doc.evaluate(el=>el.editor.state.doc.textContent)).toContain('Office first');
    await page.keyboard.press('ControlOrMeta+z');
    await expect.poll(()=>doc.evaluate(el=>el.editor.state.doc.textContent)).toBe('');
    await page.keyboard.press('ControlOrMeta+z');
    await expect.poll(()=>doc.evaluate(el=>el.editor.state.doc.toJSON())).toEqual(originalTree);
    await sheet.scrollIntoViewIfNeeded();
    await expect.poll(()=>paintedSourceAfter(0),{timeout:60000}).toContain('Caption');
    coords=await paperPoint('rj',1);
    await page.mouse.click(coords.x,coords.y);
    await expect.poll(()=>doc.evaluate(el=>el.editor.state.selection.$head.parent.textContent)).toBe('rj');
    // ProseMirror can redraw a view without changing the document or sending
    // new TeX. Keep the caret at this occurrence of the repeated paragraph.
    const location=await doc.evaluate(el=>{
      const view=el.editor.view, before=view.state.doc, pos=view.state.selection.$head.before();
      const old=view.nodeDOM(pos), render=view.nodeViews.paragraph;
      view.setProps({nodeViews:{...view.props.nodeViews,paragraph:(...args)=>render?.(...args)}});
      view.focus();
      window.dispatchEvent(new Event('lineae-layout'));
      if(old.isConnected || before!==view.state.doc)throw Error('Expected a view-only paragraph redraw');
      return pos;
    });
    await page.waitForFunction(()=>document.querySelector('main.native-ink-confirmed') && !document.querySelector('.native-draft-mask'));
    const firstOccurrence=await paperPoint('rj',0);
    await page.mouse.click(firstOccurrence.x,firstOccurrence.y);
    assert.notEqual(await doc.evaluate(el=>el.editor.state.selection.$head.before()),location);
    await page.mouse.click(coords.x,coords.y);
    assert.equal(await doc.evaluate(el=>el.editor.state.selection.$head.before()),location);
    await page.keyboard.press('End');
    await page.keyboard.type('!');
    assert.equal(await doc.evaluate(el=>el.editor.state.selection.$from.parent.textContent),'rj!');
    await page.keyboard.press('Enter');await page.keyboard.press('Enter');await page.keyboard.press('Enter');
    await page.keyboard.type('rj');
    await page.waitForFunction(()=>document.querySelector('main.native-ink-confirmed') &&
      document.querySelector('.ProseMirror').editor.state.selection.$from.parent.textContent==='rj',null,{timeout:60000});
    const match=/rj!(?:\s)+(?<edited>rj)(?=\s+2)/d.exec(liveSource);
    assert.ok(match,'The new rj and the following paragraph both survive source writeback');
    const start=Buffer.byteLength(liveSource.slice(0,match.indices.groups.edited[0]));
    const owner=published.spans.find(s=>s.range.start<=start&&s.range.end>=start+2);
    const fragment=published.placements.find(p=>p.par_id===owner.id).fragments.at(-1);
    const lastPage=published.pages[fragment.page].dl;
    const line=lastPage.lines.find(l=>Math.abs(l.x-fragment.xs.at(-1))<=64&&Math.abs(l.y-fragment.baselines.at(-1))<=64);
    const glyph=line.items.filter(it=>it[0]==='g').at(-1);
    const dom=await doc.evaluate((el,{number,x,y})=>{
      const view=el.editor.view,head=view.state.selection.$head,p=view.nodeDOM(head.before());
      const r=window.getSelection().getRangeAt(0).getBoundingClientRect(),style=getComputedStyle(p);
      const canvas=document.querySelector('[data-native-page="'+number+'"] canvas').getBoundingClientRect();
      const caret=document.querySelector('.native-rich-caret').getBoundingClientRect();
      const ctx=document.createElement('canvas').getContext('2d');
      ctx.font=style.fontStyle+' '+style.fontWeight+' '+style.fontSize+' '+style.fontFamily;
      return {x:r.left-(canvas.left+x*canvas.width),nativeX:caret.left-(canvas.left+x*canvas.width),
        y:r.top+ctx.measureText('Mg').fontBoundingBoxAscent*(p.currentCSSZoom||1)-(canvas.top+y*canvas.height),
        nativeY:caret.top-(canvas.top+y*canvas.height),nativeHeight:caret.height,
        selection:[window.getSelection().focusNode.nodeName,window.getSelection().focusOffset,r.toJSON()],
        font:[ctx.font,ctx.measureText('Mg').fontBoundingBoxAscent,p.currentCSSZoom,style.lineHeight],
        page:el.closest('.document-page').getBoundingClientRect().toJSON(),
        caret:caret.toJSON(),expectedY:canvas.top+y*canvas.height,
        rows:[...el.querySelectorAll('p')].filter(n=>n.textContent==='rj!').length};
    },{number:fragment.page,x:(glyph[4]+glyph[6])/lastPage.page_width,y:glyph[5]/lastPage.page_height});
    assert.equal(dom.rows,1);
    assert.ok(Math.abs(dom.x)<2&&Math.abs(dom.nativeX)<2&&Math.abs(dom.y)<2,JSON.stringify(dom));
    const cdp=await page.context().newCDPSession(page);
    await cdp.send('Input.imeSetComposition',{text:'zhong',selectionStart:5,selectionEnd:5});
    assert.ok(await doc.evaluate(el=>el.textContent.includes('rjzhong')&&!document.querySelector('main.native-ink-confirmed')&&el===document.activeElement));
    await cdp.send('Input.insertText',{text:'中'});
    await page.keyboard.type('x');
    assert.equal(await doc.evaluate(el=>el.editor.state.selection.$from.parent.textContent),'rj中x');
    await page.waitForFunction(()=>document.querySelector('main.native-ink-confirmed') &&
      document.querySelector('.ProseMirror').editor.state.selection.$from.parent.textContent==='rj中x',null,{timeout:60000});
    assert.ok(Object.values(published.pages).some(p=>p.dl.lines.some(l=>l.items.some(it=>it[0]==='g'&&it[2]===0x4e2d))),
      'The committed Han character reaches real LuaLaTeX ink before the next edit');
    await page.keyboard.press('Backspace');await page.keyboard.press('Backspace');
    assert.equal(await doc.evaluate(el=>el.editor.state.selection.$from.parent.textContent),'rj');
    const initialCount=await doc.evaluate(el=>[...el.querySelectorAll('p')].filter(p=>p.textContent==='rj').length);
    await page.keyboard.press('Enter');await page.keyboard.type('#');
    assert.equal(await doc.evaluate(el=>el.editor.state.selection.$from.parent.type.name),'heading');
    await page.keyboard.press('Enter');await page.keyboard.type('rj');
    await page.waitForFunction(()=>document.querySelector('main.native-ink-confirmed') &&
      document.querySelector('.ProseMirror').editor.state.selection.$from.parent.textContent==='rj',null,{timeout:60000});
    assert.equal(await doc.evaluate(el=>[...el.querySelectorAll('p')].filter(p=>p.textContent==='rj').length),initialCount+1);
    assert.match(liveSource,/\\section\{\}\s+rj\s+2/);
    assert.equal(await page.locator('.native-rich-caret').count(),1);
    assert.equal(await page.locator('.native-pending-prose,.native-draft-mask').count(),0);
    const saved=liveSource;
    const currentDocument=await doc.evaluateHandle(el=>el.editor.state.doc);
    const beforeReload=revision;
    await page.locator('input#file').setInputFiles({name:'coordinates.tex',mimeType:'text/plain',buffer:Buffer.from(liveSource)});
    await page.waitForFunction(old=>document.querySelector('.document-page .ProseMirror').editor.state.doc!==old,currentDocument);
    await currentDocument.dispose();
    await page.waitForFunction(rev=>{const panel=document.querySelector('#native-tex-preview');
      return panel.dataset.state==='current'&&Number(panel.querySelector('[data-native-page]')?.dataset.paintRevision)>rev;
    },beforeReload,{timeout:60000});
    assert.equal(seen.at(-1).command,'native_tex_open','Opening a file creates an isolated host session');
    assert.equal(liveSource,saved,'Reopened source matches the saved bytes');
    const restored=await paperPoint('rj!');
    await page.mouse.click(restored.x,restored.y);
    await page.waitForFunction(()=>document.querySelector('main.native-ink-confirmed') &&
      document.querySelector('.ProseMirror').editor.state.selection.$from.parent.textContent==='rj!',null,{timeout:15000});
    const beforeModeSwitch=revision;
    await page.locator('[data-source-mode=split]').click();
    await page.locator('.tex-preview[data-native=true]').waitFor({state:'attached'});
    await page.locator('[data-source-mode=body]').click();
    await expect.poll(()=>page.locator('#native-tex-preview').getAttribute('data-split')).toBeNull();
    // Returning from Split can move the canvas and reset the scroll position.
    // Use a canvas-relative click so Playwright waits for a stable target.
    const again=paperGlyph('rj!');
    await again.canvas.scrollIntoViewIfNeeded();
    const canvasBox=await again.canvas.boundingBox();
    assert.ok(canvasBox,'The target native canvas must be visible');
    await again.canvas.click({position:{x:again.x*canvasBox.width,y:again.y*canvasBox.height}});
    await page.waitForFunction(()=>document.querySelector('main.native-ink-confirmed') &&
      document.querySelector('.ProseMirror').editor.state.selection.$from.parent.textContent==='rj!',null,{timeout:15000});
    assert.equal(revision,beforeModeSwitch,'View changes reuse the native frame for unchanged source');
    await page.keyboard.press('End');
    await page.keyboard.type(' alpha beta');
    await page.waitForFunction(()=>document.querySelector('main.native-ink-confirmed') &&
      document.querySelector('.ProseMirror').editor.state.selection.$from.parent.textContent==='rj! alpha beta',null,{timeout:60000});
    await expect.poll(()=>paintedSourceAfter(beforeModeSwitch),{timeout:60000}).toContain('rj! alpha beta');
    const beforeSplitSource=await paintedSourceAfter(beforeModeSwitch);
    const beforeSplitDoc=await doc.evaluate(el=>JSON.stringify(el.editor.state.doc.toJSON()));
    for(let i=0;i<5;i++)await page.keyboard.press('ArrowLeft');
    let release;
    holdUpdate=new Promise(resolve=>{release=resolve;});
    try{
      await page.keyboard.press('Enter');
      await page.keyboard.type('X');
      await cdp.send('Input.imeSetComposition',{text:'zhong',selectionStart:5,selectionEnd:5});
      assert.ok(await doc.evaluate(el=>el.textContent.includes('Xzhong beta')&&el===document.activeElement));
      await cdp.send('Input.insertText',{text:'中'});
      await page.keyboard.type('Y');
      const at=await doc.evaluate(el=>{
        const head=el.editor.state.selection.$head;
        return [head.nodeBefore?.textContent,head.nodeAfter?.textContent,head.parent.textContent,
          el.editor.state.doc.child(head.index(0)-1).textContent];
      });
      assert.deepEqual(at,['X中Y',' beta','X中Y beta','rj! alpha']);
      const held=page.locator('.native-pending-prose').filter({hasText:'rj! alpha'});
      await held.waitFor();
      const row=await held.locator('span').filter({hasText:'rj!'}).first().boundingBox();
      assert.ok(row?.width>0 && row.height>0,'The split prefix has ink while native layout is held');
    }finally{holdUpdate=null;release();}
    await page.waitForFunction(()=>document.querySelector('main.native-ink-confirmed') &&
      !document.querySelector('.native-pending-prose') &&
      document.querySelector('.ProseMirror').editor.state.selection.$head.parent.textContent==='X中Y beta',null,{timeout:60000});
    assert.match(liveSource,/rj! alpha\s+X中Y beta/);
    const beforeUndo=liveSource;
    const typedRevision=revision;
    let undos=0;
    while(undos<8 && await doc.evaluate(el=>JSON.stringify(el.editor.state.doc.toJSON()))!==beforeSplitDoc){
      await page.keyboard.press('ControlOrMeta+z');
      undos++;
    }
    assert.ok(undos>0);
    assert.equal(await doc.evaluate(el=>JSON.stringify(el.editor.state.doc.toJSON())),beforeSplitDoc);
    await expect.poll(()=>paintedSourceAfter(typedRevision),{timeout:60000,
      message:'Undo restores the original source bytes, including paragraph separators'}).toBe(beforeSplitSource);
    const undoneRevision=revision;
    for(let i=0;i<undos;i++)await page.keyboard.press('ControlOrMeta+Shift+z');
    await expect.poll(()=>paintedSourceAfter(undoneRevision),{timeout:60000,
      message:'Redo restores the same split paragraph and exact source bytes'}).toBe(beforeUndo);
    assert.ok(await doc.evaluate(el=>el.editor.state.doc.textContent.includes('X中Y beta')));
    assert.equal(liveSource,beforeUndo,'Redo must recover the same split paragraph and exact TeX bytes');
    const wrapped='alpha beta\r\n  gamma \\emph{two words} end';
    const file=['\\documentclass{article}','\\usepackage[fontset=fandol]{ctex}','\\begin{document}',
      wrapped,'','neighbor','\\end{document}',''].join('\r\n');
    const oldRevision=revision;
    await page.locator('input#file').setInputFiles({name:'wrapped.tex',mimeType:'text/plain',buffer:Buffer.from(file)});
    await page.waitForFunction(old=>document.querySelector('#native-tex-preview')?.dataset.state==='current' &&
      Number(document.querySelector('[data-native-page]')?.dataset.paintRevision)>old,oldRevision,{timeout:60000});
    const word=await paperPoint(wrapped,0,4);
    await page.mouse.click(word.x,word.y);
    assert.equal(await doc.evaluate(el=>el.hasAttribute('data-native-ctex')),true,
      'An imported explicit Fandol article uses the native paragraph baseline and indent during editing');
    assert.deepEqual(await doc.evaluate(el=>{
      const head=el.editor.state.selection.$head;
      return [head.parent.textContent,head.parentOffset];
    }),
      ['alpha beta gamma two words end',5]);
    const beforeWrappedBreak=revision;
    await page.keyboard.press('Enter');
    await expect.poll(()=>paintedSourceAfter(beforeWrappedBreak),{timeout:60000,
      message:'Enter alone preserves the original physical lines and inserts a paragraph separator'}).toBe(
        file.replace('alpha beta','alpha\r\n\r\n beta'));
    await page.keyboard.type('X');
    await cdp.send('Input.imeSetComposition',{text:'zhong',selectionStart:5,selectionEnd:5});
    await cdp.send('Input.insertText',{text:'中'});await page.keyboard.type('Y');
    await page.waitForFunction(()=>document.querySelector('main.native-ink-confirmed') &&
      document.querySelector('.ProseMirror').editor.state.selection.$head.parent.textContent==='X中Y beta gamma two words end',null,{timeout:60000});
    assert.equal(liveSource,file.replace('alpha beta','alpha\r\n\r\nX中Y beta'),'Physical source lines and original emphasis survive a typed split');
    await page.keyboard.press('End');
    await page.keyboard.press('Shift+Home');
    assert.deepEqual(await doc.evaluate(el=>{
      const { $anchor,$head }=el.editor.state.selection;
      return [$anchor.parentOffset,$head.parentOffset,$head.parent.textContent];
    }),['X中Y beta gamma two words end'.length,0,'X中Y beta gamma two words end']);
    const headingSource=file.replace('\\begin{document}', '\\usepackage[margin=2.2cm]{geometry}\r\n\\usepackage{indentfirst}\r\n\\begin{document}')
      .replace(wrapped+'\r\n\r\nneighbor','\\section{这是标题}');
    const beforeHeading=revision;
    await page.locator('input#file').setInputFiles({name:'heading.tex',mimeType:'text/plain',buffer:Buffer.from(headingSource)});
    await expect.poll(()=>paintedSourceAfter(beforeHeading),{timeout:60000}).toBe(headingSource);
    await page.locator('.document-status input[type=range]').evaluate(zoom=>{
      zoom.value='144';zoom.dispatchEvent(new Event('input',{bubbles:true}));
    });
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    const title=await paperPoint('\\section{这是标题}');
    await page.mouse.click(title.x,title.y);
    await page.keyboard.press('End');
    async function glyphPositions(){
      return doc.evaluate(async editor=>{
        const {nativeEditMetrics,textBoundary}=await import('/src/ui/native-edit-metrics.mjs');
        const measure=nativeEditMetrics(document);
        const block=editor.editor.view.nodeDOM(editor.editor.state.selection.$head.before());
        const sheet=document.querySelector('[data-native-page] canvas').getBoundingClientRect();
        const glyphs=Array.from(block.textContent,(_,i)=>{
          const p=textBoundary(block,i);
          return {x:p.x-sheet.left,y:p.top+measure(p.element,p.char).aboveRange*block.currentCSSZoom-sheet.top};
        });
        const mark=editor.closest('.document-page').querySelector('.space-overlay line');
        const at=mark && new DOMPoint(mark.x1.baseVal.value,mark.y1.baseVal.value).matrixTransform(mark.getScreenCTM());
        return {glyphs,indent:at && {x:at.x-sheet.left,y:at.y-sheet.top}};
      });
    }
    const displacement=[];
    for(const phrase of ['这是段落','但是呢','你仍然存在字符跳跃']){
      const before=revision;
      let resume;
      holdUpdate=new Promise(resolve=>{resume=resolve;});
      let draft,paperTop;
      try{
        await page.keyboard.press('Enter');
        await cdp.send('Input.imeSetComposition',{text:'wen',selectionStart:3,selectionEnd:3});
        await cdp.send('Input.insertText',{text:phrase});
        await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
        assert.equal(await doc.evaluate(e=>e.editor.state.selection.$head.parent.textContent),phrase);
        assert.equal(await page.locator('main.native-ink-confirmed').count(),0,'Input must be visible while TeX is held');
        draft=await glyphPositions();
        paperTop=(await sheet.locator('canvas').boundingBox()).y;
      }finally{holdUpdate=null;resume();}
      await expect.poll(()=>paintedSourceAfter(before),{timeout:60000}).toContain(phrase);
      const owner=published.spans.find(s=>Buffer.from(liveSource).subarray(s.range.start,s.range.end).toString().trim()===phrase);
      const fragment=published.placements.find(p=>p.par_id===owner.id).fragments[0];
      const dl=published.pages[fragment.page].dl;
      const row=dl.lines.find(l=>Math.abs(l.x-fragment.xs[0])<=64 && Math.abs(l.y-fragment.baselines[0])<=64);
      const native=row.items.filter(i=>i[0]==='g');
      assert.equal(native.map(i=>String.fromCodePoint(i[2])).join(''),phrase);
      const box=await sheet.locator('canvas').boundingBox();
      const nativeMark=await sheet.locator('.native-indent-marks path').evaluate(path=>{
        const rect=path.closest('[data-native-page]').querySelector('canvas').getBoundingClientRect();
        const strokes=[...path.getAttribute('d').matchAll(/M([\d.e+-]+) ([\d.e+-]+)H/g)];
        const [,x,y]=strokes.at(-1);
        const at=new DOMPoint(Number(x),Number(y)).matrixTransform(path.getScreenCTM());
        return {x:at.x-rect.left,y:at.y-rect.top};
      });
      assert.ok(draft.indent,'Live first-line indent mark');
      displacement.push({phrase,x:Math.max(...native.map((g,i)=>Math.abs(draft.glyphs[i].x-box.width*g[4]/dl.page_width))),
        y:Math.max(...native.map((g,i)=>Math.abs(draft.glyphs[i].y-box.height*g[5]/dl.page_height))),
        indent:Math.max(Math.abs(draft.indent.x-nativeMark.x),Math.abs(draft.indent.y-nativeMark.y))});
      assert.ok(Math.abs(box.y-paperTop)<=1,'Completing TeX must not scroll the paper');
    }
    console.log('Heading and CJK paragraphs: draft to real glyph origin at 144%',JSON.stringify(displacement));
    assert.ok(displacement.every(v=>v.x<=2 && v.y<=2 && v.indent<=2),JSON.stringify(displacement));
    const paperBehindToolbar=await page.evaluate(()=>{
      const panel=document.querySelector('#native-tex-preview');
      const ribbon=document.querySelector('header .ribbon');
      const bar=ribbon.getBoundingClientRect(),sheet=panel.querySelector('[data-native-page]');
      const top=panel.scrollTop;
      panel.scrollTop+=sheet.getBoundingClientRect().top-bar.bottom+32;
      const box=sheet.getBoundingClientRect();
      const layers=document.elementsFromPoint((box.left+box.right)/2,bar.bottom-4);
      const ribbonIndex=layers.indexOf(ribbon),paperIndex=layers.findIndex(el=>sheet.contains(el));
      panel.scrollTop=top;
      return ribbonIndex>=0 && paperIndex>ribbonIndex;
    });
    assert.ok(paperBehindToolbar,'The scrolling Lua sheet passes behind the floating ribbon');
    await doc.press('ControlOrMeta+a');
    await expect.poll(()=>doc.evaluate(el=>el.editor.state.selection.$from.index(0)!==el.editor.state.selection.$to.index(0))).toBe(true);
    await expect.poll(()=>page.locator('[data-native-page="1"] .native-rich-range').count()).toBeGreaterThan(0);
    await doc.press('ArrowLeft');
    await expect(page.locator('.native-rich-range')).toHaveCount(0);
    // A fresh unsaved document lets the exporter introduce ctex on the first
    // Chinese input. An imported TeX file deliberately owns its preamble.
    async function freshPage(){
      const previousFile=revision;
      await page.evaluate(()=>localStorage.clear());
      await page.reload();
      await page.locator('header #toolbar-collapse').waitFor();
      await expect.poll(()=>doc.evaluate(el=>el.editor.state.doc.textContent)).toBe('');
      const toggle=page.locator('#native-tex-toggle');
      if(await toggle.getAttribute('data-engine')!=='lua')await toggle.click();
      await expect.poll(()=>paintedSourceAfter(previousFile),{timeout:60000}).toContain('\\thispagestyle{empty}\n\n\\strut');
      await page.locator('.document-status input[type=range]').evaluate(zoom=>{
        zoom.value='144';zoom.dispatchEvent(new Event('input',{bubbles:true}));
      });
      await sheet.locator('canvas').click();
    }
    await freshPage();
    const beforeTitle=revision;
    let resumeHeading,draftTitle;
    holdUpdate=new Promise(resolve=>{resumeHeading=resolve;});
    try{
      await page.keyboard.type('#');
      await cdp.send('Input.imeSetComposition',{text:'biaoti',selectionStart:6,selectionEnd:6});
      await cdp.send('Input.insertText',{text:'这是标题'});
      await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
      assert.equal(await doc.locator('h1').innerText(),'这是标题');
      draftTitle=(await glyphPositions()).glyphs;
    }finally{holdUpdate=null;resumeHeading();}
    await expect.poll(()=>paintedSourceAfter(beforeTitle),{timeout:60000}).toContain('\\section{这是标题}');
    const headingDL=published.pages[0]?.dl??Object.values(published.pages)[0].dl;
    const titleGlyphs=headingDL.lines.flatMap(l=>l.items).filter(g=>g[0]==='g' && '这是标题'.includes(String.fromCodePoint(g[2])));
    assert.equal(titleGlyphs.map(g=>String.fromCodePoint(g[2])).join(''),'这是标题');
    const titleBox=await sheet.locator('canvas').boundingBox();
    const titleDrift={x:Math.max(...titleGlyphs.map((g,i)=>Math.abs(draftTitle[i].x-titleBox.width*g[4]/headingDL.page_width))),
      y:Math.max(...titleGlyphs.map((g,i)=>Math.abs(draftTitle[i].y-titleBox.height*g[5]/headingDL.page_height)))};
    console.log('First typed Chinese heading at 144%',titleDrift);
    assert.ok(titleDrift.x<=2 && titleDrift.y<=2,JSON.stringify(titleDrift));
    await freshPage();
    const beforeMath=revision;
    let proceed,activeMath,retainedMath,firstMath;
    holdUpdate=new Promise(resolve=>{proceed=resolve;});
    const sampleMath=({selector,firstPaint})=>{
      const root=document.querySelector(selector)?.shadowRoot;
      const read=()=>{
        const strut=root?.querySelector('.ML__latex > .ML__strut'),ink=root?.querySelector('.ML__mathit');
        if(!strut||!ink||firstPaint&&!root.querySelector('.ML__latex').textContent.includes('1'))return null;
        const rect=document.querySelector('[data-native-page] canvas').getBoundingClientRect();
        return {x:ink.getBoundingClientRect().left-rect.left,y:strut.getBoundingClientRect().bottom-rect.top};
      };
      if(!firstPaint)return read();
      // Observe the actual shaped ink independently of Lineae's notification.
      // Arm the observer before dispatching the first key. Read after the DOM
      // observers, while still in the same rendering opportunity.
      const result={};
      const observer=new MutationObserver(()=>queueMicrotask(()=>{
        const point=read();
        if(!point)return;
        observer.disconnect();Object.assign(result,point);
      }));
      observer.observe(root,{childList:true,subtree:true});
      return result;
    };
    const mathPoint=selector=>page.evaluate(sampleMath,{selector});
    try{
      await page.keyboard.type('$$');
      await page.waitForFunction(()=>document.activeElement.matches('math-field'));
      const firstInk=await page.evaluateHandle(sampleMath,{selector:'.math-display math-field',firstPaint:true});
      await page.keyboard.type('x+1');
      await page.waitForFunction(()=>document.querySelector('.math-display math-field')?.shadowRoot?.querySelector('.ML__latex')?.textContent.includes('1'));
      firstMath=await firstInk.jsonValue();await firstInk.dispose();
      assert.ok(Number.isFinite(firstMath.y),'The observer recorded the first shaped equation');
      activeMath=await mathPoint('.math-display math-field');
      await page.keyboard.press('Control+Shift+j');
      assert.equal(await doc.evaluate(el=>el.editor.state.doc.firstChild.attrs.latex),'x+1',
        'The equation is committed before the first key in the following paragraph');
      await expect.poll(()=>mathPoint('.native-pending-formula')).not.toBeNull();
      retainedMath=await mathPoint('.native-pending-formula');
      assert.equal(await page.locator('.native-pending-prose math-field').count(),0);
      assert.doesNotMatch(await page.locator('.native-pending-prose').first().textContent(),/⠿/);
    }finally{holdUpdate=null;proceed();}
    await expect.poll(()=>paintedSourceAfter(beforeMath),{timeout:60000}).toContain('x+1');
    const mathDL=Object.values(published.pages)[0].dl;
    const mathLine=mathDL.lines.find(l=>l.items.filter(i=>i[0]==='g').length>=3);
    const first=mathLine.items.find(i=>i[0]==='g'),paper=await sheet.locator('canvas').boundingBox();
    const equation={x:paper.width*first[4]/mathDL.page_width,y:paper.height*mathLine.y/mathDL.page_height};
    console.log('Display equation at first paint, during editing, retained, and in Lua',JSON.stringify({firstMath,activeMath,retainedMath,equation}));
    for(const point of [firstMath,activeMath,retainedMath])assert.ok(Math.abs(point.x-equation.x)<=2 && Math.abs(point.y-equation.y)<=2);
    await freshPage();
    const beforeCommands=revision;
    holdUpdate=new Promise(resolve=>{proceed=resolve;});
    let checked,retained;
    try{
      checked=await require('./native-hybrid-commands.cjs')(page);
      retained=await checked.points(page.locator('.native-pending-formula').last());
    }finally{holdUpdate=null;proceed();}
    await expect.poll(()=>paintedSourceAfter(beforeCommands),{timeout:60000}).toContain('After');
    assert.ok(liveSource.includes('\\section{标题}') && liveSource.includes('\\textbf{Bold}') &&
      liveSource.includes('\\sqrt{x}') && liveSource.includes('\\frac{a}{b}'),liveSource);
    const fractionDL=published.pages[1].dl, bounds=await sheet.locator('canvas').boundingBox();
    const fractionRow=fractionDL.lines.find(line=>line.items.some(i=>i[0]==='r') &&
      ['a','b'].every(c=>line.items.some(i=>i[0]==='g' && i[2]===c.codePointAt(0))));
    assert.ok(fractionRow,'The real display list contains both arguments and the fraction bar');
    for(const [needle,points] of [['L',checked.before],['A',checked.after]]){
      const row=fractionDL.lines.find(line=>line.items.some(i=>i[0]==='g' && i[2]===needle.codePointAt(0)));
      const ink=row?.items.filter(i=>i[0]==='g');
      const displacement=points.map(point=>{
        const glyph=ink?.find(i=>i[2]===point.text.codePointAt(0));
        assert.ok(glyph,'Missing typeset glyph '+point.text);
        return {text:point.text,x:point.x-bounds.width*glyph[4]/fractionDL.page_width,
          y:point.y-bounds.height*glyph[5]/fractionDL.page_height};
      });
      console.log('Command paragraph displacement at 144%',JSON.stringify(displacement));
      assert.ok(displacement.every(e=>Math.abs(e.x)<=2 && Math.abs(e.y)<=2),JSON.stringify(displacement));
    }
    for(const positions of [checked.live,retained]){
      const errors=positions.map(p=>{
        const glyph=fractionRow.items.find(i=>i[0]==='g' && i[2]===p.text.codePointAt(0));
        return {text:p.text,x:p.x-bounds.width*glyph[4]/fractionDL.page_width,y:p.y-bounds.height*glyph[5]/fractionDL.page_height};
      });
      console.log('Command fraction displacement at 144%',JSON.stringify(errors));
      assert.ok(errors.every(e=>Math.abs(e.x)<=2 && Math.abs(e.y)<=2),JSON.stringify(errors));
    }
    await freshPage();
    const beforeBoundaries=revision;
    holdUpdate=new Promise(resolve=>{proceed=resolve;});
    try{await require('./native-hybrid-commands.cjs').checkBoundaries(page);}
    finally{holdUpdate=null;proceed();}
    await expect.poll(()=>paintedSourceAfter(beforeBoundaries),{timeout:60000}).toContain('End');
    assert.ok(liveSource.includes('\\newpage') && liveSource.includes('\\textbackslash') && liveSource.includes('\\frac{q}{d}'),liveSource);
    await freshPage();
    const beforeInline=revision;
    await page.keyboard.type('Pause $\\');
    const completion=page.locator('.command-menu').getByRole('combobox');
    await expect(completion).toBeFocused();
    await expect.poll(()=>paintedSourceAfter(beforeInline),{timeout:60000}).toContain('Pause $ $');
    await expect(completion).toBeFocused();
    await page.keyboard.press('Escape');
    const beforeGlyph=revision;
    await page.keyboard.type('x');
    await expect.poll(()=>paintedSourceAfter(beforeGlyph),{timeout:60000}).toContain('Pause $\\displaystyle x$');
    const beforeErase=revision;
    await page.keyboard.press('Backspace');
    await expect.poll(()=>paintedSourceAfter(beforeErase),{timeout:60000}).toContain('Pause $ $');
    assert.deepEqual(await doc.locator('.math-inline math-field').evaluate(field=>[field.value,field.lastOffset]),['',0]);
    await page.keyboard.type('\\sqrt');
    await page.keyboard.press('Enter');
    await page.keyboard.type('z');
    assert.equal(await doc.locator('.math-inline math-field').evaluate(field=>field.value),'\\sqrt{z}');
    await expect.poll(()=>paintedSourceAfter(beforeErase),{timeout:60000}).toContain('Pause $\\sqrt{z}$');
    await freshPage();
    await page.keyboard.type('rj');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Delete');
    assert.deepEqual(await doc.evaluate(el=>[el.editor.state.doc.childCount,el.editor.state.selection.$head.index(0)]),[2,1],
      'Forward Delete at the end of the document leaves the empty input line under the caret');
    await freshPage();
    console.log('Hybrid editing stress',JSON.stringify(await require('./native-hybrid-stress.cjs')(page)));
    assert.deepEqual(errors,[]);
    console.log('PASS: shipped Lua document, repeated Enter, caret X/Y, CJK preedit/commit, and split-prefix ink through a delayed native frame');
  }catch(error){
    console.error('Hybrid replay',JSON.stringify({seen:seen.slice(-6),
      spans:published?.spans?.map(s=>[s.id,s.range.start,s.range.end]),
      editor:await page.evaluate(()=>{
        const el=document.querySelector('.document-page .ProseMirror'),preview=document.querySelector('#native-tex-preview');
        return {selection:el?.editor?.state.selection.toJSON(),confirmed:Boolean(document.querySelector('main.native-ink-confirmed')),
          pending:[...document.querySelectorAll('.native-pending-prose')].map(row=>row.textContent.slice(0,24)),paragraphs:[...el?.querySelectorAll('h1,p')??[]].slice(0,16).map(p=>p.textContent.slice(0,22)),
          focus:document.activeElement?.tagName,composing:el?.editor?.view.composing,ctex:el?.hasAttribute('data-native-ctex'),
          fields:[...el?.querySelectorAll('math-field')??[]].map(f=>({value:f.value,ink:f.shadowRoot?.querySelector('.ML__latex')?.textContent,
            focus:f.shadowRoot?.activeElement?.getAttribute('part')})),
          state:preview?.dataset.state,fallback:preview?.dataset.fallbackReason,message:preview?.querySelector('[role=status]')?.textContent,
          paints:[...preview?.querySelectorAll('[data-native-page]')??[]].map(p=>p.dataset.paintRevision)};
      }).catch(()=>null),errors}));
    throw error;
  }finally{await page.close();}
}

const geometryProse='中'.repeat(215)+String.raw`{\fontsize{36}{44}\selectfont `+'中'.repeat(7)+'}'+'中'.repeat(150);
const geometrySource=[
  String.raw`\documentclass[a4paper,10pt]{article}`,
  String.raw`\usepackage[UTF8,scheme=plain,fontset=fandol]{ctex}`,
  String.raw`\begin{document}`,
  'Mirror line.',
  String.raw`\section{标题}`,
  geometryProse,
  '其余也是',
  String.raw`\end{document}`,
].join('\r\n\r\n');

(async()=>{
  const onlyProse=process.argv.includes('--prose'),app=process.argv.includes('--app'),onlyGeometry=process.argv.includes('--rtex-prose');
  const web=resolve('apps/web');
  const server=createServer(async(req,res)=>{
    const pathname=new URL(req.url,'http://localhost').pathname;
    if(pathname==='/harness'){
      return res.setHeader('Content-Type','text/html').end('<style>body{margin:0}main,aside{position:fixed;inset:0;overflow:auto}.document-page{width:700px;translate:var(--native-edit-shift,0 0)}p,h1{font:18px/26px serif;margin:0}.sheet{width:560px;position:relative;margin:0 auto}canvas{width:100%;height:100%;display:block}.native-rich-caret{position:absolute}main.native-ink-confirmed{opacity:0}</style><aside></aside><main><div class="document-page"><article contenteditable></article></div></main>');
    }
    const path=resolve(web,'.'+(pathname==='/'?'/index.html':pathname));
    if(!path.startsWith(web+sep))return res.writeHead(404).end();
    try{res.setHeader('Content-Type',({'.html':'text/html','.css':'text/css','.js':'text/javascript','.mjs':'text/javascript','.wasm':'application/wasm','.otf':'font/otf','.woff2':'font/woff2'})[extname(path)]??'application/octet-stream');res.end(await fs.readFile(pathname==='/editor.mjs'&&process.env.LINEAE_TEST_BUNDLE?process.env.LINEAE_TEST_BUNDLE:path));}
    catch{res.writeHead(404).end();}
  });
  await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
  let browser;
  try {
    browser=await chromium.launch(process.env.LINEAE_EDGE==='1'?{channel:'msedge'}:{});
    const origin='http://127.0.0.1:'+server.address().port;
    if(app || onlyGeometry)await testDesktopDocument(browser,origin,await capture(geometrySource),geometrySource,true);
    if(onlyGeometry)return;
    if(onlyProse||app){
      const {DEFAULT_DOCUMENT_SOURCE}=await import('../apps/web/src/editor/default-document.mjs');
      const defaultBody=await capture(DEFAULT_DOCUMENT_SOURCE.replace('\\end{document}','Default size.\n\\end{document}'));
      const defaultPage=defaultBody.pages[1].dl;
      const firstGlyph=defaultPage.lines[0].items.find(item=>item[0]==='g');
      assert.equal(defaultPage.fonts[firstGlyph[1]].size,10*65536,'The default ctex document typesets at 10 TeX points');
      const input=(await fs.readFile('tests/fixtures/native-prose.tex','utf8')).replace(/\r?\n/g,'\r\n');
      const first=await capture(input);
      assert.equal(Object.keys(first.pages).length,1);
      await testDesktopDocument(browser,origin,first,input);
    }
    if(onlyProse)return;
    const captured=await capture();
    assert.ok(Object.keys(captured.pages).length>=3,'Real paragraph must wrap across pages');
    const page=await browser.newPage({viewport:{width:900,height:850}});
    await page.goto('http://127.0.0.1:'+server.address().port+'/harness');
    const result=await page.evaluate(async({captured,source,raw})=>{
      const {bindRichSpans}=await import('/src/typesetting/rtex/rich-source-map.mjs');
      const {paragraphFrame,paragraphHit}=await import('/src/typesetting/rtex/paragraph-geometry.mjs');
      const {nativeParagraphOverlay}=await import('/src/ui/native-paragraph-overlay.mjs');
      const pages=new Map(Object.entries(captured.pages).map(([n,p])=>[+n,p]));
      const panel=document.querySelector('aside'),editor=document.querySelector('article');
      for(const [n,page] of pages){
        const parent=document.createElement('div');parent.className='sheet';
        parent.dataset.nativePage=n;parent.dataset.paintRevision=captured.versions.source_revision;
        parent.style.height=560*page.dl.page_height/page.dl.page_width+'px';
        parent.append(document.createElement('canvas'));panel.append(parent);
      }
      let offset=source.indexOf(raw[0]);
      const entries=[];
      for(const value of raw){
        const index=source.indexOf(value,offset),start=new TextEncoder().encode(source.slice(0,index)).length;
        offset=index+value.length+4;
        if(value==='\\newpage')continue;
        const el=document.createElement(value.startsWith('\\section')?'h1':'p');
        el.textContent=value.replace(/\\(?:section|textbf)\{([^}]*)\}/g,'$1').trimEnd();
        if(el.tagName==='H1')el.dataset.sectionNumber='1';
        if(!el.textContent)el.append(document.createElement('br'));
        editor.append(el);
        if(value)entries.push({element:el,text:el.textContent,heading:el.tagName==='H1',start,end:start+new TextEncoder().encode(value.trimEnd()).length});
      }
      const owners=bindRichSpans(new Map([['main.tex',entries]]),{'main.tex':captured.spans});
      const frame=paragraphFrame(captured,pages,owners);
      const overlay=nativeParagraphOverlay(editor,panel,panel,()=>false);
      overlay.present(frame,captured.versions.source_revision);
      const baselineProbe=document.createElement('span');
      baselineProbe.style.cssText='display:inline-block;width:0;height:0;vertical-align:baseline';
      const results=[];
      for(const zoom of [1,1.22,1.34]){
        document.querySelector('.document-page').style.zoom=zoom;
        for(const sheet of panel.children){
          const dl=pages.get(+sheet.dataset.nativePage).dl;
          sheet.style.width=560*zoom+'px';sheet.style.height=560*zoom*dl.page_height/dl.page_width+'px';
        }
        for(const e of entries){
          const p=frame.byElement.get(e.element);
          if(!p?.stops?.has(e.text.length))throw Error('No terminal stop for '+e.text.slice(0,50)+' '+JSON.stringify([p?.rows.length,p?.rows.flatMap(r=>r.glyphs).slice(0,12)]));
          const stop=p.stops.get(e.text.length);
          const sheet=panel.querySelector('[data-native-page="'+stop.row.page+'"]');
          panel.scrollTop=sheet.offsetTop;
          editor.focus({preventScroll:true});
          document.getSelection().collapse(e.element.firstChild,e.text.length);
          overlay.begin(stop.row.page);overlay.reveal(e.element);
          const caret=sheet.querySelector('.native-rich-caret');
          if(!caret)throw Error('No confirmed caret '+e.text.slice(0,24));
          const pos=()=>{const b=sheet.querySelector('canvas').getBoundingClientRect(),c=caret.getBoundingClientRect();
            return Math.abs(c.left-(b.left+b.width*stop.x));};
          function editingPoint(){
            const range=document.getSelection().getRangeAt(0);
            const rect=range.getBoundingClientRect(),box=sheet.querySelector('canvas').getBoundingClientRect();
            e.element.append(baselineProbe);
            const baseline=baselineProbe.getBoundingClientRect().bottom;
            baselineProbe.remove();
            return Math.max(Math.abs(rect.left-box.left-box.width*stop.x),
              Math.abs(baseline-box.top-box.height*stop.y));
          }
          const error=Math.max(pos(),editingPoint());
          for(let i=0;i<8;i++)overlay.present(frame,captured.versions.source_revision);
          const hit=paragraphHit(frame,stop.row.page,stop.x,stop.y);
          results.push({text:e.text.slice(0,12),pages:new Set(p.rows.map(r=>r.page)).size,page:stop.row.page,
            baseline:stop.y,error:Math.max(error,pos(),editingPoint()),hit:hit?.element===e.element&&hit.offset===e.text.length});
        }
      }
      const last=entries.at(-1),lastFrame=frame.byElement.get(last.element);
      // The first Han commit can enable ctex while an adjacent paragraph is
      // still waiting for its first native box. Its column must survive that
      // change independently of the former 15pt indentation.
      const pending=document.createElement('p');
      pending.textContent='NEW';pending.style.textIndent='15px';
      last.element.after(pending);
      document.getSelection().collapse(pending.firstChild,3);
      overlay.painted();
      const startX=()=>{
        const range=document.createRange();range.setStart(pending.firstChild,0);range.collapse(true);
        return range.getBoundingClientRect().left;
      };
      const scale=document.querySelector('.document-page').currentCSSZoom;
      const firstX=startX();
      pending.style.textIndent='23px';
      overlay.painted();
      const indentError=Math.abs(startX()-firstX-8*scale);
      pending.remove();
      document.getSelection().collapse(last.element.firstChild,last.text.length);
      overlay.reveal(last.element);
      last.element.dispatchEvent(new InputEvent('beforeinput',{bubbles:true,inputType:'insertCompositionText'}));
      last.element.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}));
      last.element.firstChild.appendData('zhong');
      document.getSelection().collapse(last.element.firstChild,last.element.firstChild.length);
      overlay.present(frame,captured.versions.source_revision);
      const composing=!document.querySelector('.native-rich-caret')&&document.activeElement===editor&&
        panel.querySelectorAll('.native-draft-mask').length===lastFrame.rows.length;
      last.element.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true}));
      // A frame for which the page has no pixels must not draw a confirmed caret.
      overlay.present(frame,captured.versions.source_revision+1);
      return {results,composing,indentError,staleCaret:Boolean(document.querySelector('.native-rich-caret'))};
    },{captured,source,raw});
    assert.ok(result.results.every(r=>r.hit&&r.error<1),JSON.stringify(result));
    assert.ok(result.results.some(r=>r.pages>1));
    assert.equal(new Set(result.results.filter(r=>r.text==='rj').map(r=>r.page+'/'+r.baseline)).size,3);
    assert.equal(new Set(result.results.filter(r=>r.text==='2').map(r=>r.baseline)).size,2);
    assert.ok(result.composing);assert.equal(result.staleCaret,false);
    assert.ok(result.indentError<.1,'Pending first line used its previous indent: '+result.indentError);
    await testDraftPixels(page);
    await testFormulaDraft(page);
    if(app)await testDesktopDocument(browser,origin,captured);
    console.log('PASS: actual LuaLaTeX spans, repeated lines and empty paragraphs, marks, wraps and page crossings, native caret X, IME, stale frames');
  }finally{await browser?.close();server.closeAllConnections();await new Promise(done=>server.close(done));}
})().catch(error=>{console.error(error);process.exitCode=1;});
