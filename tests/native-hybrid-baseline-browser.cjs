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

const renderFirst=process.argv.includes('--render-first');
const noBindings=renderFirst&&process.argv.includes('--without-bindings');
const paragraph='Office first, multiple words and \\textbf{bold words}, followed by enough ordinary text to occupy several lines. ';
const raw=['\\section{Caption}','rj','rj','2','','','','2',paragraph.repeat(13),'\\newpage','rj'];
const source=['\\documentclass{article}','% UTF-8 source offsets: 中文𠮷','\\usepackage{fontspec}','\\directlua{luaotfload.add_fallback("lineaehybrid",{"file:FandolSong-Regular.otf:mode=node;"})}',
  '\\setmainfont[RawFeature={fallback=lineaehybrid}]{Latin Modern Roman}','\\usepackage[paperwidth=5in,paperheight=4in,margin=.65in]{geometry}',
  '\\begin{document}',raw.join('\r\n\r\n'),'\\end{document}',''].join('\r\n');

async function capture(inputSource=source,files=[]) {
  const root=await fs.mkdtemp(join(tmpdir(),'lineae-hybrid-coordinates-'));
  await fs.writeFile(join(root,'main.tex'),inputSource);
  const plot=files.find(asset=>asset.path==='plot.png');
  if(plot)await fs.writeFile(join(root,'plot.png'),Buffer.from(plot.bytes));
  const child=spawn(process.env.RTEX_EXECUTABLE??'rtex',['serve','--no-picture-cache','--project',root,'--main','main.tex','--build',join(root,'build'),'--eligibility','allowlist'],
    {stdio:['pipe','pipe','pipe'],windowsHide:true,
      env:renderFirst?{...process.env,LINEAE_RTEX_PAGE_PDF:'1'}:process.env});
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
              if(renderFirst){
                assert.ok(event.pdf_fallback,'Use the Lineae patched rtex that registers every layout PDF');
                result.pdfPath=event.pdf_fallback;
              }
            }
          }
          if(result.versions&&result.spans){clearTimeout(timer);accept(result);}
        }catch(e){clearTimeout(timer);reject(e);}
      });
      child.stdin.write(JSON.stringify({cmd:'spans',path:'main.tex'})+'\n');
    });
    if(renderFirst){
      measured.pdf=await fs.readFile(measured.pdfPath);
      delete measured.pdfPath;
    }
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
    const {setFormulaProfile,installMathFieldStyle}=await import('/src/editor/math-field-style.js');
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
      root.dataset.classSize='10';
      setFormulaProfile(root,'lualatex');
      installMathFieldStyle(field);
      const italic=()=>getComputedStyle(field.shadowRoot.querySelector('.ML__mathit')).fontFamily;
      const luaFont=italic();
      setFormulaProfile(root,'xelatex');
      const xeFont=italic();
      setFormulaProfile(root,'xelatex',12);
      const largeFont=italic();
      setFormulaProfile(root,'lualatex',10);
      const restoredFont=italic();
      await document.fonts.ready;
      const glyphs=shadow=>[...shadow.querySelectorAll('.ML__mathit,.ML__cmr')].filter(n=>!n.childElementCount).map(n=>{
        const rect=n.getBoundingClientRect();return {text:n.textContent,x:rect.left,y:rect.top,width:rect.width,fontSize:getComputedStyle(n).fontSize};
      });
      const before=glyphs(field.shadowRoot);
      const [held]=snapshotDraft(block,[{element:sheet,box:sheet.getBoundingClientRect()}],nativeEditMetrics(document));
      field.remove();
      const after=glyphs(held.querySelector('.native-pending-formula').shadowRoot);
      return {before,after,luaFont,xeFont,largeFont,restoredFont,fields:held.querySelectorAll('math-field').length};
    }finally{root.remove();}
  });
  assert.equal(result.fields,0);
  // Both engines use cmmi10 for standard 10pt article math.
  assert.match(result.xeFont,/^"Lineae Math Italic 10"/);
  assert.equal(result.luaFont,result.xeFont);
  assert.match(result.largeFont,/^"Lineae Math Italic 12"/);
  assert.equal(result.restoredFont,result.luaFont);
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
async function checkSourceProof(page,origin){
  const tex=String.raw`\documentclass{article}
\begin{document}
\section{A \raisebox{3pt}{test} heading}

Office \raisebox{2pt}{here} file.

Test \raisebox{3pt}{Hello} $a+b$ some text.

Boxes \framebox{Hello}\framebox{Bye} end.

One \framebox[3cm]{middle} two.

A \rule{1cm}{2pt} line.

One \raisebox{4pt}{raised} two and \raisebox{-1pt}{low} three.

\begin{center}
\framebox[3cm]{Hello}
\end{center}

\begin{itemize}
\item \raisebox{3pt}{Hi} line.
\item Second.
\end{itemize}

\begin{tabular}{ll}
a & \raisebox{3pt}{high} \\
b & c \\
\end{tabular}
\end{document}
`;
  await page.goto(origin+'/',{waitUntil:'networkidle'});
  const paper=page.locator('.ProseMirror').first();
  await page.locator('#file').setInputFiles({name:'proof.tex',mimeType:'text/plain',buffer:Buffer.from(tex)});
  const atoms=paper.locator('[data-raw-inline],[data-raw]');
  await expect(atoms).toHaveCount(12);
  await page.locator('#native-tex-toggle').click();
  const ink=atoms.locator(':scope > .lua-atom-proof canvas');
  await expect(ink).toHaveCount(12,{timeout:30000});
  assert.ok(await ink.evaluateAll(nodes=>nodes.every(canvas=>{
    const box=canvas.getBoundingClientRect();
    const pixels=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;
    return box.width>0 && box.height>0 && pixels.some((v,i)=>i%4===3&&v>0);
  })));
  const inline=paper.locator('p').filter({hasText:'Office'}).locator('canvas');
  assert.ok((await inline.boundingBox()).width<100,'no neighbouring paragraph ink');
  const frames=paper.locator('p').filter({hasText:'Boxes'}).locator('canvas');
  const widths=await frames.evaluateAll(nodes=>nodes.map(canvas=>canvas.getBoundingClientRect().width));
  assert.ok(widths[0]>widths[1] && widths[0]<50,'adjacent frames keep their own rules');
  assert.ok((await paper.locator('li canvas').first().boundingBox()).width<19,'list marker stays outside the proof');
  await inline.dblclick();
  const pane=paper.locator('.inline-block-source .cm-content');
  await expect(pane).toHaveText('\\raisebox{2pt}{here}');
  await page.keyboard.press('Escape');
  await page.locator('[data-source-mode=source]').click();
  const saved=await page.locator('.tex-code .cm-content').evaluate(el=>el.cmView.view.state.doc.toString());
  assert.equal(saved,tex);
}

async function testDesktopDocument(browser, origin, initial,proofOnly=false) {
  const hiDpi=renderFirst && process.argv.includes('--hidpi');
  const page=await browser.newPage({viewport:{width:1280,height:900},deviceScaleFactor:hiDpi?2:1});
  const errors=[], events=[], fonts=new Map();
  let revision=0, liveSource='', published=null,holdUpdate=null;
  const seen=[],sources=new Map();
  let fontMap;
  const locate=name=>execFileSync(join(process.env.RTEX_TEXLIVE_BIN,process.platform==='win32'?'kpsewhich.exe':'kpsewhich'),
    [name],{encoding:'utf8',windowsHide:true}).trim();
  async function paintedSourceAfter(previous){
    const number=await page.evaluate(()=>{
      const panel=document.querySelector('#native-tex-preview');
      return panel?.dataset.state==='current' ? Number(panel.querySelector('[data-native-page]')?.dataset.paintRevision) : 0;
    });
    return number>previous && sources.get(number)===liveSource ? liveSource : '';
  }
  page.on('pageerror',e=>errors.push(e.message));
  try{
    let stagedFiles=[];
    await page.exposeFunction('nativeTestCommand',async(command,args={})=>{
      if(renderFirst&&command==='native_tex_pdf'){
        assert.equal(args.sourceRevision,revision);
        assert.equal(args.layoutVersion,revision);
        return [...published.pdf];
      }
      if(renderFirst&&command==='native_tex_open')assert.equal(args.pagePdf,true);
      if(command==='native_tex_open'||command==='native_tex_update'){
        if(holdUpdate)await holdUpdate;
        const next=++revision;
        liveSource=args.source;
        sources.set(next,args.source);
        const replay={command,next,paths:args.spanPaths,hasSource:args.source.includes('Caption'),
          bodyEnd:args.source.split('\\begin{document}').at(-1).slice(-105),compiled:false};
        seen.push(replay);
        if(args.files)stagedFiles=args.files;
        const measured=liveSource===source?initial:await capture(liveSource,stagedFiles).catch(error=>{
          replay.failure=String(error.message).slice(-1000);
          throw error;
        });
        replay.compiled=true;
        for(const p of Object.values(measured.pages))for(const f of Object.values(p.dl.fonts)){
          if(f.filename)fonts.set('file:'+f.filename+'#'+(f.subfont??0),f.filename);
        }
        events.push({event:'LayoutUpdate',versions:{...measured.versions,source_revision:next,layout_version:next},
          compile:{state:'Ok'},convergence:{state:'Converged'},placements:noBindings?[]:measured.placements,
          pdf_fallback_registered:renderFirst,
          pages_total:Object.keys(measured.pages).length,pages_changed:Object.values(measured.pages)});
        published=measured;
        return {sessionId:'paper',sourceRevision:next,editId:next,routed:'background',sourceSpans:{'main.tex':noBindings?[]:measured.spans}};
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
    if(proofOnly){
      await checkSourceProof(page,origin);
      assert.deepEqual(errors,[]);
      return;
    }
    let releaseEditor;
    const startup=new Promise(resolve=>{releaseEditor=resolve;});
    await page.route('**/editor.mjs',async route=>{await startup;await route.continue();},{times:1});
    await page.goto(origin+'/?lua-surface='+(renderFirst?'render-first':'hybrid'),{waitUntil:'commit'});
    try{
      await page.locator('header [data-tool=open]').waitFor({state:'attached'});
      assert.equal(await page.locator('header [data-tool=open]').isVisible(),false,'The initial paint must not expose the unassembled File controls');
    }finally{releaseEditor();}
    await page.locator('header #toolbar-collapse').waitFor();
    const doc=page.locator('.document-page .ProseMirror');
    await page.locator('input#file').setInputFiles({name:'coordinates.tex',mimeType:'text/plain',buffer:Buffer.from(source)});
    await doc.getByText('Caption',{exact:true}).first().waitFor({state:'attached'});
    await page.locator('#native-tex-toggle').click();
    const sheet=page.locator('#native-tex-preview [data-native-page]').first();
    await sheet.locator('canvas').waitFor();
    if(renderFirst){
      await expect(page.locator('#native-tex-preview')).toHaveAttribute('data-lua-surface','render-first');
      await expect(sheet).toHaveAttribute('data-pdf-page','1');
      assert.equal(liveSource,source);
      const {compare}=require('./native-render-first.cjs');
      await compare(page,source);
      if(hiDpi){
        for(const zoom of [125,75,100]){
          await page.locator('.document-status input[type=range]').evaluate((control,value)=>{
            control.value=value;
            control.dispatchEvent(new Event('input',{bubbles:true}));
          },String(zoom));
          // Wait for raster publication, not just a resized container.
          await expect.poll(()=>sheet.locator('canvas').first().evaluate(c=>c.width)).toBe(960*zoom/100);
          await compare(page,source);
        }
        assert.deepEqual(errors,[]);
        console.log('PASS: DPR 2 independent pixel comparison through zoom changes');
        return;
      }
      if(noBindings){
        const before=revision;
        const example=String.raw`\documentclass{article}
\usepackage[paperwidth=5in,paperheight=4in,margin=.65in]{geometry}
\newcommand{\twice}[1]{#1#1}
\newcommand{\swap}[2]{#2#1}
\begin{document}
Before \twice{X} middle \swap{one}{two} after.

\begin{tabular}{|c|c|}\hline
 & $\frac{a}{}$ \\ \hline
Left & Right \\ \hline
\end{tabular}
\end{document}
`;
        await page.locator('input#file').setInputFiles({name:'missing-owners.tex',mimeType:'text/plain',buffer:Buffer.from(example)});
        await expect.poll(()=>paintedSourceAfter(before),{timeout:60000}).toBe(example);
        assert.equal(await page.locator('#native-tex-preview .lua-atom-proof').count(),0);
        await compare(page,example);
        // Take coordinates from the PDF itself. Without bindings even
        // a real glyph cannot authorize a hidden rich-text selection.
        await page.locator('#document-zoom').focus();
        const paper=page.locator('#native-tex-preview [data-pdf-page] canvas').first();
        const ink=await paper.evaluate(c=>{
          const data=c.getContext('2d').getImageData(0,0,c.width,c.height).data;
          for(let i=0;i<data.length;i+=4){
            if(data[i]>80 || data[i+3]!==255)continue;
            return {x:(i/4%c.width+.5)*c.clientWidth/c.width,
              y:(Math.floor(i/4/c.width)+.5)*c.clientHeight/c.height};
          }
          throw Error('No ink on unbound page');
        });
        await paper.click({position:ink});
        await expect(doc).not.toBeFocused();
        await paper.click({position:ink,button:'right'});
        await expect(page.locator('.editor-context-menu')).toBeHidden();
        assert.equal(liveSource,example);
        assert.deepEqual(errors,[]);
        console.log('PASS: whole PDF with no source spans or placements, repeated and reordered macro arguments');
        return;
      }
    }
    assert.deepEqual(seen.find(f=>f.hasSource)?.paths,['main.tex'],'The production snapshot supplies source ownership');
    function paperGlyph(spelling, occurrence=0, glyphIndex=-1) {
      const bytes=Buffer.from(liveSource);
      const owner=published.spans.filter(span=>bytes.subarray(span.range.start,span.range.end).toString().trim()===spelling)[occurrence];
      assert.ok(owner,'No native source span for '+spelling);
      const frag=published.placements.find(p=>p.par_id===owner.id).fragments[0];
      const dl=published.pages[frag.page].dl;
      const row=dl.lines.find(l=>Math.abs(l.x-frag.xs[0])<=64&&Math.abs(l.y-frag.baselines[0])<=64);
      const glyph=row.items.filter(it=>it[0]==='g').at(glyphIndex);
      return {
        canvas:page.locator('#native-tex-preview [data-native-page="'+frag.page+'"] canvas'),
        x:(glyph[4]+.8*glyph[6])/dl.page_width,
        y:(glyph[5]-row.h/2)/dl.page_height,
      };
    }
    async function paperPoint(spelling, occurrence=0, glyphIndex=-1) {
      const {canvas,x,y}=paperGlyph(spelling,occurrence,glyphIndex);
      return canvas.evaluate((element,{x,y})=>{
        const box=element.getBoundingClientRect();
        return {x:box.left+x*box.width,y:box.top+y*box.height};
      },{x,y});
    }
    if(renderFirst && process.argv.includes('--mixed')){
      const line='Before \\raisebox{2pt}{XX} after.';
      const example=['\\documentclass{article}','\\begin{document}',line,'\\end{document}',''].join('\n');
      const before=revision;
      await page.locator('input#file').setInputFiles({name:'mixed.tex',mimeType:'text/plain',buffer:Buffer.from(example)});
      await expect.poll(()=>paintedSourceAfter(before),{timeout:60000}).toBe(example);
      await expect(doc.locator('[data-raw-inline]')).toHaveCount(1);
      const click=async i=>{
        const pt=await paperPoint(line,0,i);
        await page.mouse.click(pt.x,pt.y);
      };
      await click(6); // first generated X cannot create a text caret
      assert.equal(await doc.evaluate(el=>el===document.activeElement),false);
      for(const [i,expected] of [[0,'B!efore'],[-1,'after.!']]){
        await click(i);
        await expect(doc).toBeFocused();
        const prev=revision;
        await page.keyboard.type('!');
        await expect.poll(()=>paintedSourceAfter(prev),{timeout:60000})
          .toBe(example.replace(i===0?'Before':'after.',expected));
        const rev=revision;
        await page.keyboard.press('ControlOrMeta+z');
        await expect.poll(()=>paintedSourceAfter(rev),{timeout:60000}).toBe(example);
      }
      assert.deepEqual(errors,[]);
      console.log('PASS: clicks around a read-only inline call, exact source edits and undo');
      return;
    }
    if(renderFirst && process.argv.includes('--image')){
      const toggle=page.locator('#native-tex-toggle');
      await toggle.click();
      const line='\\includegraphics[width=0.5\\textwidth]{plot.png}';
      const example=['\\documentclass{article}','\\usepackage{graphicx}','\\usepackage{adjustbox}','\\begin{document}',line,'\\end{document}',''].join('\n');
      const data=await page.evaluate(()=>{
        const c=document.createElement('canvas');
        c.width=240;c.height=120;
        const ctx=c.getContext('2d');
        ctx.fillStyle='#fe1010';ctx.fillRect(0,0,240,120);
        return c.toDataURL().split(',')[1];
      });
      await page.locator('input#file').setInputFiles({name:'image.tex',mimeType:'text/plain',buffer:Buffer.from(example)});
      const figure=doc.locator('figure.document-image');
      const chooser=page.waitForEvent('filechooser');
      await figure.getByRole('button',{name:/plot\.png/}).click();
      await (await chooser).setFiles({name:'plot.png',mimeType:'image/png',buffer:Buffer.from(data,'base64')});
      await figure.locator('img').waitFor({state:'visible'});
      const before=revision;
      await toggle.click();
      await expect.poll(()=>paintedSourceAfter(before),{timeout:60000}).toBe(example);
      const canvas=page.locator('#native-tex-preview [data-native-page] canvas').first();
      await canvas.scrollIntoViewIfNeeded();
      await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
      const point=await canvas.evaluate(c=>{
        const rect=c.getBoundingClientRect(),pixels=c.getContext('2d').getImageData(0,0,c.width,c.height).data;
        let l=c.width,r=0,t=c.height,b=0;
        for(let i=0;i<pixels.length;i+=4){
          if(pixels[i]<240||pixels[i+1]>30||pixels[i+2]>30)continue;
          const x=i/4%c.width,y=Math.floor(i/4/c.width);
          l=Math.min(l,x);r=Math.max(r,x);t=Math.min(t,y);b=Math.max(b,y);
        }
        if(r<=l)throw Error('Missing red plot in PDF');
        return {x:rect.left+(l+r)*rect.width/(2*c.width),y:rect.top+(t+b)*rect.height/(2*c.height),width:(r-l+1)*rect.width/c.width};
      });
      await page.mouse.click(point.x,point.y,{button:'right'});
      const imageMenu=page.locator('.editor-context-menu');
      await expect(imageMenu.locator('[data-command=image-tools]')).toBeVisible();
      await imageMenu.locator('[data-command=image-crop]').click();
      const crop=page.locator('.native-image-handles .image-crop-layer');
      await expect(crop).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(crop).toHaveCount(0);
      await page.mouse.click(point.x,point.y,{button:'right'});
      await imageMenu.locator('[data-command=image-crop]').click();
      const east=crop.locator('[data-crop-dir=e]');
      await east.hover();
      const edge=await east.boundingBox(),preCrop=revision;
      await page.mouse.down();
      await page.mouse.move(edge.x+edge.width/2-38,edge.y+edge.height/2);
      await page.mouse.up();
      const cut=await east.boundingBox();
      assert.ok(Math.abs(edge.x-cut.x-38)<1,JSON.stringify({edge,cut}));
      await crop.locator('.image-crop-apply').click();
      const trim=await doc.evaluate(el=>el.editor.state.doc.firstChild.attrs.cropRight);
      assert.ok(trim && Math.abs(parseFloat(trim)-1)<.03,'Missing trim transaction '+trim);
      await expect.poll(()=>paintedSourceAfter(preCrop),{timeout:60000}).toMatch(/\\adjustbox\{trim=.*1\.0\dcm/);
      const firstCrop=liveSource;
      await page.mouse.click(point.x,point.y,{button:'right'});
      await imageMenu.locator('[data-command=image-crop]').click();
      await expect(crop).toBeVisible();
      await expect(page.locator('.native-image-handles img')).toBeVisible();
      const restored=await east.boundingBox();
      assert.ok(Math.abs(restored.x-cut.x)<1,JSON.stringify({restored,cut}));
      const beforeSecond=revision;
      await east.hover();
      await page.mouse.down();
      await page.mouse.move(restored.x+restored.width/2+19,restored.y+restored.height/2);
      await page.mouse.up();
      const moved=(await east.boundingBox()).x-restored.x;
      assert.ok(Math.abs(moved-19)<1);
      const remaining=(parseFloat(trim)-moved*2.54/96).toFixed(2)+'cm';
      await page.keyboard.press('Enter');
      await expect.poll(()=>paintedSourceAfter(beforeSecond),{timeout:60000})
        .toBe(firstCrop.replace(trim,remaining));
      const second=revision;
      await page.keyboard.press('ControlOrMeta+z');
      await expect.poll(()=>paintedSourceAfter(second),{timeout:60000}).toBe(firstCrop);
      const cropped=revision;
      await page.keyboard.press('ControlOrMeta+z');
      await expect.poll(()=>paintedSourceAfter(cropped),{timeout:60000}).toBe(example);
      await expect(imageMenu).toBeHidden();
      await page.mouse.click(point.x,point.y);
      const handles=page.locator('.native-image-handles');
      await expect(handles.locator('.image-resize-handle')).toHaveCount(8);
      const bounds=await handles.boundingBox();
      assert.ok(Math.abs(bounds.width-point.width)<2 && Math.abs(bounds.x+bounds.width/2-point.x)<2);
      for(const cancel of [true,false]){
        const handle=handles.locator('[data-resize-dir=e]');
        await handle.hover();
        const box=await handle.boundingBox(),prev=revision;
        await page.mouse.down();
        await page.mouse.move(box.x+box.width/2+40,box.y+box.height/2);
        if(cancel)await page.keyboard.press('Escape');
        await page.mouse.up();
        if(cancel){
          assert.equal(liveSource,example);
          await expect(figure).toHaveClass(/ProseMirror-selectednode/);
          continue;
        }
        await expect.poll(()=>paintedSourceAfter(prev),{timeout:60000}).toMatch(/width=0\.\d{3}\\textwidth/);
        const width=liveSource.match(/width=(0\.\d{3})\\textwidth/)[1];
        assert.ok(Math.abs(Number(width)-.5*(1+40/bounds.width))<.003);
        assert.equal(liveSource,example.replace('0.5',width));
        await expect(doc).toBeFocused();
        const rev=revision;
        await page.keyboard.press('ControlOrMeta+z');
        await expect.poll(()=>paintedSourceAfter(rev),{timeout:60000}).toBe(example);
      }
      await toggle.click();
      const previous=revision;
      await page.locator('input#file').setInputFiles({name:'repeat.tex',mimeType:'text/plain',
        buffer:Buffer.from(example.replace(line,line+'\n\n'+line))});
      await expect(doc.locator('figure.document-image')).toHaveCount(2);
      const locate=doc.locator('figure.document-image').first().getByRole('button',{name:/plot\.png/});
      if(await locate.isVisible()){
        const pick=page.waitForEvent('filechooser');
        await locate.click();
        await (await pick).setFiles({name:'plot.png',mimeType:'image/png',buffer:Buffer.from(data,'base64')});
      }
      await figure.first().locator('img').waitFor({state:'visible'});
      await toggle.click();
      await expect.poll(()=>paintedSourceAfter(previous),{timeout:60000}).toBe(example.replace(line,line+'\n\n'+line));
      await page.mouse.click(point.x,point.y);
      await expect(handles).toHaveCount(0);
      assert.deepEqual(errors,[]);
      console.log('PASS: resize a registered PNG via the PDF, cancel, commit and undo');
      return;
    }
    if(renderFirst && process.argv.includes('--menu')){
      const point=await paperPoint('rj',1);
      await page.mouse.click(point.x,point.y,{button:'right'});
      const menu=page.locator('.editor-context-menu');
      await expect(menu).toBeVisible();
      const pos=await doc.evaluate(el=>{
        const {doc,selection}=el.editor.state,positions=[];
        doc.descendants((n,p)=>{if(n.type.name==='paragraph'&&n.textContent==='rj')positions.push(p+1);});
        return [selection.$from.start(),positions[1]];
      });
      assert.equal(pos[0],pos[1],'The second identical text run must own the menu');
      await expect(menu.locator('[data-command=bold]')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(menu).toBeHidden();
      await expect(doc).toBeFocused();
      assert.equal(liveSource,source);
      assert.deepEqual(errors,[]);
      console.log('PASS: context menu resolves repeated prose and Escape restores focus');
      return;
    }
    if(process.argv.includes('--title-block')){
      await freshPage();
      const hit=key=>sheet.locator('.native-title-hit[data-field="'+key+'"]').first();
      const field=page.locator('.native-title-input');
      const dateField=page.locator('.editor-dialog input');
      const checkDateDefault=async()=>{
        await expect(dateField).toBeFocused();
        await expect(dateField).toHaveValue('\\today');
        assert.deepEqual(await dateField.evaluate(el=>[el.selectionStart,el.selectionEnd]),[0,6]);
      };
      const inField=async key=>{
        await expect(field).toBeFocused();
        await expect(field).toHaveAttribute('aria-label',await hit(key).getAttribute('aria-label'));
      };
      await expect(hit('title')).toBeVisible();await expect(hit('author')).toBeVisible();
      await hit('title').click();await inField('title');
      await field.dispatchEvent('compositionstart',{data:''});
      await field.fill('候选');
      await field.dispatchEvent('keydown',{key:'Enter',isComposing:true,keyCode:229});
      await field.dispatchEvent('compositionend',{data:'候选'});
      await field.dispatchEvent('keydown',{key:'Enter'});
      await inField('title');
      await field.dispatchEvent('keyup',{key:'Enter'});
      await field.press('Escape');
      await expect(field).toBeHidden();
      await hit('author').click();await field.fill('First author');await field.press('Enter');
      await expect.poll(()=>liveSource).toContain('\\author{First author}');
      await expect(hit('date')).toHaveCount(0);
      assert.match(liveSource,/\\title\{\}/);
      assert.equal(liveSource.match(/\\maketitle\b/g).length,1);
      await hit('title').click();await field.fill('标题 Title');
      let release;
      holdUpdate=new Promise(done=>{release=done;});
      try{
        await field.press('Enter');await expect(field).toBeFocused();await expect(field).toHaveValue('First author');
        await field.fill('草稿 Author');
      }finally{holdUpdate=null;release();}
      await expect.poll(()=>liveSource,{timeout:30000}).toContain('\\title{标题 Title}');
      await expect(field).toBeFocused();await expect(field).toHaveValue('草稿 Author');
      await field.press('Escape');
      await hit('author').click();await expect(field).toHaveValue('First author');
      await field.fill('');await field.press('Enter');
      await expect.poll(()=>liveSource,{timeout:30000}).toContain('\\author{}');
      await expect(hit('author')).toHaveText(/作者|Author/,{timeout:30000});
      await page.locator('.ribbon-tabs [data-group=reference]').click();
      await page.locator('[data-source-action=date]').click();await checkDateDefault();
      await dateField.press('Enter');
      await expect.poll(()=>liveSource,{timeout:30000}).toContain('\\date{\\today}');
      await expect(hit('date')).toBeVisible({timeout:30000});
      await hit('date').click();await checkDateDefault();
      await dateField.fill('Discard date');await dateField.press('Escape');
      await hit('date').click();await checkDateDefault();
      await dateField.fill('2026 QA');await dateField.press('Enter');
      await expect.poll(()=>liveSource,{timeout:30000}).toContain('\\date{2026 QA}');
      await expect(hit('date')).toBeVisible({timeout:30000});
      await hit('title').click();await expect(field).toHaveValue('标题 Title');
      await field.press('Enter');await expect(field).toBeFocused();await expect(field).toHaveValue('');
      await field.press('Enter');await expect(field).toBeHidden();
      const bounds=await sheet.boundingBox(),dateBox=await hit('date').boundingBox();
      await page.mouse.click(bounds.x+bounds.width*.34,dateBox.y+dateBox.height*4);
      await expect(doc).toBeFocused();
      await page.keyboard.insertText('Body QA');
      await expect.poll(()=>liveSource,{timeout:30000}).toContain('Body QA');
      await page.keyboard.type('\\');
      const menu=page.locator('.command-menu input');await expect(menu).toBeFocused();
      await menu.fill('title');await menu.press('Enter');await inField('title');
      await field.fill('Command title');await field.press('Enter');await expect(field).toBeFocused();
      await field.fill('Author QA');await field.press('Enter');
      await expect.poll(()=>liveSource,{timeout:30000}).toContain('\\author{Author QA}');
      await expect(hit('date')).toBeVisible({timeout:30000});
      const saved=liveSource;
      await doc.press('ControlOrMeta+z');
      await expect.poll(()=>liveSource,{timeout:30000}).toBe(saved.replace('\\author{Author QA}','\\author{}'));
      await doc.press('ControlOrMeta+Shift+z');
      await expect.poll(()=>liveSource,{timeout:30000}).toBe(saved);
      await expect(hit('title')).toBeVisible({timeout:30000});
      await hit('title').click();await field.fill('');await field.press('Enter');await field.press('Escape');
      await expect(hit('title')).toHaveText(/标题|Title/,{timeout:30000});
      await doc.press('ControlOrMeta+z');
      await expect.poll(()=>liveSource,{timeout:30000}).toBe(saved);
      for(const name of ['title','author','date','maketitle'])assert.equal(saved.match(new RegExp('\\\\'+name+'\\b','g')).length,1);
      assert.match(saved,/\\title\{Command title\}/);assert.match(saved,/Body QA/);
      await hit('title').click();await field.fill('Unsaved');
      await page.locator('[data-source-mode=split]').click();await expect(field).toBeHidden();await expect(hit('title')).toHaveCount(0);
      await page.locator('[data-source-mode=source]').click();
      assert.match(await page.locator('.cm-content').innerText(),/\\title\{Command title\}/);
      await page.locator('[data-source-mode=body]').click();
      await expect(hit('title')).toBeVisible({timeout:30000});
      // Use a real browser file handle in the isolated test origin. Only the
      // OS picker is substituted; the application writes and closes the file.
      await page.evaluate(()=>{
        window.showSaveFilePicker=async()=>(await navigator.storage.getDirectory()).getFileHandle('saved.tex',{create:true});
      });
      await page.locator('.ribbon-tabs [data-group=files]').click();
      await page.locator('[data-tool=saveAs]').click();
      const bytes=async()=>page.evaluate(async()=>{
        const dir=await navigator.storage.getDirectory();
        for await(const [name,handle] of dir)if(name==='saved.tex')return (await handle.getFile()).text();
        return '';
      });
      await expect.poll(bytes).toBe(saved);
      await page.locator('input#file').setInputFiles({name:'saved.tex',mimeType:'text/plain',buffer:Buffer.from(await bytes())});
      await expect(hit('date')).toBeVisible({timeout:30000});
      await hit('author').click();await expect(field).toHaveValue('Author QA');await field.press('Escape');
      const loadFixture=async text=>{
        const old=revision;
        await page.locator('input#file').setInputFiles({name:'date.tex',mimeType:'text/plain',buffer:Buffer.from(text)});
        await expect.poll(()=>paintedSourceAfter(old),{timeout:30000}).toBe(text);
      };
      const dynamic=saved.replace('\\date{2026 QA}','\\date{ \\today }');
      await loadFixture(dynamic);
      await page.locator('.ribbon-tabs [data-group=home]').click();
      const marks=page.locator('.rb-marks');
      if(await marks.getAttribute('aria-pressed')!=='true')await marks.click();
      assert.match(await hit('date').evaluate(el=>getComputedStyle(el,'::after').content),/today ¶/);
      await hit('date').click();await checkDateDefault();await dateField.press('Enter');
      await page.locator('[data-source-mode=source]').click();
      assert.match(await page.locator('.cm-content').innerText(),/\\date\{ \\today \}/);
      await page.locator('[data-source-mode=body]').click();
      const hidden=dynamic.replace('\\today','');
      await loadFixture(hidden);await expect(hit('date')).toHaveCount(0);
      const zoom=page.locator('.document-status input[type=range]');
      await zoom.fill('100');await hit('title').click();await expect(field).toHaveValue('Command title');
      await field.press('Escape');
      // Import an ink-only title block with no trailing paragraph in the
      // rich model. A click alone must preserve its exact source.
      const bare='\\documentclass{article}\n\\title{Reopened}\n\\begin{document}\n\\maketitle\n\\end{document}\n';
      await loadFixture(bare);await expect(hit('date')).toBeVisible({timeout:30000});
      const reopenedSheet=await sheet.boundingBox(),reopenedDate=await hit('date').boundingBox();
      await page.mouse.click(reopenedSheet.x+reopenedSheet.width/2,reopenedDate.y+5*reopenedDate.height);
      await expect(doc).toBeFocused();assert.equal(liveSource,bare);
      await page.keyboard.insertText('Reopened body');
      await expect.poll(()=>liveSource,{timeout:30000}).toMatch(/\\maketitle\s+Reopened body\s+\\end\{document\}/);
      assert.deepEqual(errors,[]);
      console.log('PASS Lua paper: placeholders, author first, title handoff during reflow, cancel, clearing, date, body click, command, modes and reimport');
      return;
    }
    if(process.argv.includes('--lines-and-cells')){
      await require('./native-hybrid-lines-and-cells.cjs')({page,doc,sheet,paperPoint,paintedSourceAfter,
        frame:()=>published,revision:()=>revision,
        hold(){let release;holdUpdate=new Promise(done=>{release=done;});return ()=>{holdUpdate=null;release();};}});
      assert.deepEqual(errors,[]);
      return;
    }
    if(process.argv.includes('--stress-only')){
      await freshPage();
      console.log('Hybrid editing stress',JSON.stringify(await require('./native-hybrid-stress.cjs')(page)));
      assert.deepEqual(errors,[]);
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
    assert.deepEqual(await doc.evaluate(el=>{
      const {$head}=el.editor.state.selection;
      return Array.from({length:3},(_,i)=>$head.doc.child($head.index(0)-i).attrs.blankLine);
    }),[false,true,true],'Repeated Enter retains both completed empty lines and a new typing position');
    await page.keyboard.type('rj');
    await page.waitForFunction(()=>document.querySelector('main.native-ink-confirmed') &&
      document.querySelector('.ProseMirror').editor.state.selection.$from.parent.textContent==='rj',null,{timeout:60000});
    const match=/rj!\\par\s+\\strut\{\}\\par\s+\\strut\{\}\\par\s+(?<edited>rj)(?=\s+2)/d.exec(liveSource);
    assert.ok(match,'The new rj and the following paragraph both survive source writeback');
    const blankAt=match.index+match[0].indexOf('\\strut{}');
    const firstBlankByte=Buffer.byteLength(liveSource.slice(0,blankAt));
    const blankOwners=published.spans.filter(span=>{
      const body=Buffer.from(liveSource).subarray(span.range.start,span.range.end).toString().trim();
      return span.range.end>firstBlankByte && span.range.start<Buffer.byteLength(liveSource.slice(0,match.indices.groups.edited[0])) &&
        body==='\\strut{}\\par';
    });
    assert.equal(blankOwners.length,2);
    const blankRows=blankOwners.map(span=>published.placements.find(p=>p.par_id===span.id)?.fragments[0]);
    assert.ok(blankRows.every(row=>row && !row.approximate));
    assert.ok(blankRows[0].page<blankRows[1].page ||
      blankRows[0].page===blankRows[1].page && blankRows[0].baselines[0]<blankRows[1].baselines[0]);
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
    assert.equal(liveSource.split('\\begin{document}')[0],source.split('\\begin{document}')[0],
      'Typing Chinese keeps the authored fallback font and the source offsets used to select its glyphs');
    assert.equal((liveSource.match(/rj中x/g)||[]).length,1,
      'BUG-02 commits the Chinese input exactly once to the compiler source');
    if(process.env.LINEAE_BUG_EVIDENCE_DIR){
      await page.screenshot({path:join(process.env.LINEAE_BUG_EVIDENCE_DIR,'bug02-confirmed.png')});
    }
    await page.keyboard.press('Backspace');await page.keyboard.press('Backspace');
    assert.equal(await doc.evaluate(el=>el.editor.state.selection.$from.parent.textContent),'rj');
    const initialCount=await doc.evaluate(el=>[...el.querySelectorAll('p')].filter(p=>p.textContent==='rj').length);
    await page.keyboard.press('Enter');await page.keyboard.type('#');
    assert.equal(await doc.evaluate(el=>el.editor.state.selection.$from.parent.type.name),'heading');
    await page.keyboard.press('Enter');await page.keyboard.type('rj');
    await page.waitForFunction(()=>document.querySelector('main.native-ink-confirmed') &&
      document.querySelector('.ProseMirror').editor.state.selection.$from.parent.textContent==='rj',null,{timeout:60000});
    assert.equal(await doc.evaluate(el=>[...el.querySelectorAll('p')].filter(p=>p.textContent==='rj').length),initialCount+1);
    assert.match(liveSource,/\\section\{\}\\par\s+rj\s+2/);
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
    const restored=await paperPoint('rj!\\par');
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
    const again=paperGlyph('rj!\\par');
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
        return [head.parent.textBetween(0,head.parentOffset),head.parent.textBetween(head.parentOffset,head.parent.content.size),
          head.parent.textContent,el.editor.state.doc.child(head.index(0)-1).textContent];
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
    assert.match(liveSource,/rj! alpha\\par\s+X中Y beta/);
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
        file.replace('alpha beta','alpha\\par\r\n\r\n beta'));
    await page.keyboard.type('X');
    await cdp.send('Input.imeSetComposition',{text:'zhong',selectionStart:5,selectionEnd:5});
    await cdp.send('Input.insertText',{text:'中'});await page.keyboard.type('Y');
    await page.waitForFunction(()=>document.querySelector('main.native-ink-confirmed') &&
      document.querySelector('.ProseMirror').editor.state.selection.$head.parent.textContent==='X中Y beta gamma two words end',null,{timeout:60000});
    assert.equal(liveSource,file.replace('alpha beta','alpha\\par\r\n\r\nX中Y beta'),'Physical source lines and original emphasis survive a typed split');
    await page.keyboard.press('End');
    await page.keyboard.press('Shift+Home');
    assert.deepEqual(await doc.evaluate(el=>{
      const { $anchor,$head }=el.editor.state.selection;
      return [$anchor.parentOffset,$head.parentOffset,$head.parent.textContent];
    }),['X中Y beta gamma two words end'.length,0,'X中Y beta gamma two words end']);
    const headingSource=file.replace('\\begin{document}', '\\usepackage[margin=2.2cm]{geometry}\r\n\\usepackage{indentfirst}\r\n\\begin{document}')
      .replace(wrapped+'\r\n\r\nneighbor','\\section{这是标题}');
    // Pixel comparisons hide nonprinting marks. The following interaction
    // checks explicitly measure them, including the first-line indent.
    const marks=page.locator('.rb-marks');
    if(renderFirst && await marks.getAttribute('aria-pressed')!=='true')await marks.click();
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
    const scrollStartsBelowToolbar=await page.evaluate(()=>{
      const panel=document.querySelector('#native-tex-preview');
      const ribbon=document.querySelector('header .ribbon');
      const bar=ribbon.getBoundingClientRect(),sheet=panel.querySelector('[data-native-page]');
      const top=panel.scrollTop, initialTop=sheet.getBoundingClientRect().top;
      panel.scrollTop+=sheet.getBoundingClientRect().top-bar.bottom+32;
      const box=sheet.getBoundingClientRect();
      const layers=document.elementsFromPoint((box.left+box.right)/2,bar.bottom-4);
      const ribbonIndex=layers.indexOf(ribbon),paperIndex=layers.findIndex(el=>sheet.contains(el));
      panel.scrollTop=top;
      return ribbonIndex>=0 && paperIndex<0 && box.top<initialTop &&
        panel.getBoundingClientRect().top>=bar.bottom-1;
    });
    assert.ok(scrollStartsBelowToolbar,'The native scroll viewport starts below the toolbar and clips the scrolling sheet');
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
      await expect.poll(()=>paintedSourceAfter(previousFile),{timeout:60000}).toContain('\\thispagestyle{empty}\\null');
      await page.locator('.document-status input[type=range]').evaluate(zoom=>{
        zoom.value='144';zoom.dispatchEvent(new Event('input',{bubbles:true}));
      });
      await sheet.locator('canvas').click();
    }
    async function firstChineseHeading(confirmEmpty){
      await freshPage();
      const beforeTitle=revision;
      if(confirmEmpty){
        await page.keyboard.type('#');
        await expect.poll(()=>paintedSourceAfter(beforeTitle),{timeout:60000}).toContain('\\section{}');
      }
      let resumeHeading,draftTitle;
      holdUpdate=new Promise(resolve=>{resumeHeading=resolve;});
      try{
        if(!confirmEmpty)await page.keyboard.type('#');
        await cdp.send('Input.imeSetComposition',{text:'biaoti',selectionStart:6,selectionEnd:6});
        await cdp.send('Input.insertText',{text:'这是标题'});
        await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
        assert.equal(await doc.locator('h1').innerText(),'这是标题');
        draftTitle=await doc.locator('h1').evaluate(async heading=>{
          const {textBoundary}=await import('/src/ui/native-edit-metrics.mjs');
          const view=heading.closest('.ProseMirror').editor.view;
          const sheet=document.querySelector('[data-native-page] canvas').getBoundingClientRect();
          // Independent physical baseline. The probe exists for one synchronous
          // read and never enters the editable model or the captured document.
          const probe=document.createElement('i');
          probe.style.cssText='display:inline-block;width:0;height:0;margin:0;padding:0;border:0;vertical-align:baseline';
          view.domObserver.stop();
          try{
            heading.append(probe);
            const y=probe.getBoundingClientRect().bottom-sheet.top;
            return Array.from(heading.textContent,(_,i)=>({x:textBoundary(heading,i).x-sheet.left,y}));
          }finally{probe.remove();view.domObserver.start();}
        });
      }finally{holdUpdate=null;resumeHeading();}
      await expect.poll(()=>paintedSourceAfter(beforeTitle),{timeout:60000}).toContain('\\section{这是标题}');
      const headingDL=published.pages[0]?.dl??Object.values(published.pages)[0].dl;
      const titleGlyphs=headingDL.lines.flatMap(l=>l.items).filter(g=>g[0]==='g' && '这是标题'.includes(String.fromCodePoint(g[2])));
      assert.equal(titleGlyphs.map(g=>String.fromCodePoint(g[2])).join(''),'这是标题');
      const titleBox=await sheet.locator('canvas').boundingBox();
      const titleDrift={x:Math.max(...titleGlyphs.map((g,i)=>Math.abs(draftTitle[i].x-titleBox.width*g[4]/headingDL.page_width))),
        y:Math.max(...titleGlyphs.map((g,i)=>Math.abs(draftTitle[i].y-titleBox.height*g[5]/headingDL.page_height)))};
      console.log('First typed Chinese heading at 144%',{confirmEmpty,...titleDrift,
        draftBaseline:draftTitle[0].y,texBaseline:titleBox.height*titleGlyphs[0][5]/headingDL.page_height});
      assert.ok(titleDrift.x<=2 && titleDrift.y<=2,JSON.stringify(titleDrift));
    }
    async function headingAfterProse(){
      await freshPage();
      await page.keyboard.insertText('正文');
      await expect.poll(()=>liveSource,{timeout:60000}).toContain('正文');
      await page.waitForFunction(()=>document.querySelector('main.native-ink-confirmed'));
      const before=revision;
      let resume,draft,bodyDraft,bodyMark;
      holdUpdate=new Promise(resolve=>{resume=resolve;});
      try{
        await page.keyboard.press('Enter');
        await page.keyboard.type('#');
        await page.keyboard.insertText('题目');
        await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
        draft=(await glyphPositions()).glyphs[0];
        await page.keyboard.press('Enter');
        await page.keyboard.insertText('后续');
        await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
        const body=await glyphPositions();
        bodyDraft=body.glyphs[0];bodyMark=body.indent;
      }finally{holdUpdate=null;resume();}
      await expect.poll(()=>paintedSourceAfter(before),{timeout:60000}).toContain('后续');
      const dl=published.pages[1].dl,box=await sheet.locator('canvas').boundingBox();
      const glyph=c=>dl.lines.flatMap(l=>l.items).find(i=>i[0]==='g' && i[2]===c.codePointAt(0));
      assert.ok(bodyMark && Math.abs(bodyMark.y-(box.height*glyph('后')[5]/dl.page_height-0.25*14*1.44))<=2,
        'The paragraph indent stays aligned after the heading is typeset');
      for(const [c,point] of [['题',draft],['后',bodyDraft]]){
        const g=glyph(c);assert.ok(g);
        const dx=point.x-box.width*g[4]/dl.page_width,dy=point.y-box.height*g[5]/dl.page_height;
        console.log('Heading following prose',c,{dx,dy,bodyMark,baseline:box.height*g[5]/dl.page_height,first:box.height*glyph('正')[5]/dl.page_height});
        assert.ok(Math.abs(dx)<=2 && Math.abs(dy)<=2,JSON.stringify({c,dx,dy}));
      }
    }
    await headingAfterProse();
    await firstChineseHeading(false);
    await firstChineseHeading(true);
    await freshPage();
    const beforeEmptyLine=revision;
    await page.keyboard.insertText('中文');
    await page.keyboard.press('Enter');
    await expect.poll(()=>paintedSourceAfter(beforeEmptyLine),{timeout:60000}).toContain('中文');
    const emptyLine=doc.locator(':scope > p').nth(1);
    await page.locator('#document-zoom').focus();
    const emptyCaret=await emptyLine.evaluate(p=>{
      const view=p.closest('.ProseMirror').editor.view;
      const caret=view.coordsAtPos(view.posAtDOM(p,0));
      return {x:caret.left+1,y:(caret.top+caret.bottom)/2,height:caret.bottom-caret.top};
    });
    await page.mouse.click(emptyCaret.x+3*emptyCaret.height,emptyCaret.y);
    await expect(doc).not.toBeFocused();
    await page.mouse.click(emptyCaret.x,emptyCaret.y);
    await expect(doc).toBeFocused();
    assert.ok(await emptyLine.evaluate(p=>{
      const {view}=p.closest('.ProseMirror').editor;
      return view.state.selection.empty&&view.state.selection.from===view.posAtDOM(p,0);
    }),'Clicking the existing empty line restores its insertion point before composition starts');
    await cdp.send('Input.imeSetComposition',{text:'zhongwen',selectionStart:8,selectionEnd:8});
    await cdp.send('Input.insertText',{text:'中文'});
    assert.deepEqual(await doc.locator(':scope > p').allTextContents(),['中文','中文']);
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
      const focusedField=await page.evaluateHandle(()=>document.activeElement);
      const firstInk=await page.evaluateHandle(sampleMath,{selector:'.math-display math-field',firstPaint:true});
      await page.keyboard.type('x+1');
      assert.ok(await focusedField.evaluate(f=>f.isConnected && f===document.activeElement),
        'Presenting the active block must preserve the focused MathLive instance across keystrokes');
      await focusedField.dispose();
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
    assert.match(liveSource,/Tail\\\\\r?\nnext/);
    assert.ok(liveSource.includes('\\newpage') && liveSource.includes('\\frac{q}{d}'),liveSource);
    await freshPage();
    const beforeInline=revision;
    await page.keyboard.type('Pause $\\');
    const inlinePrefix='Pause\\space{}';
    const completion=page.locator('.command-menu').getByRole('combobox');
    await expect(completion).toBeFocused();
    await expect.poll(()=>paintedSourceAfter(beforeInline),{timeout:60000}).toContain(inlinePrefix+'$ $');
    await expect(completion).toBeFocused();
    await page.keyboard.press('Escape');
    const beforeGlyph=revision;
    await page.keyboard.type('x');
    await expect.poll(()=>paintedSourceAfter(beforeGlyph),{timeout:60000}).toContain(inlinePrefix+'$\\displaystyle x$');
    const beforeErase=revision;
    await page.keyboard.press('Backspace');
    await expect.poll(()=>paintedSourceAfter(beforeErase),{timeout:60000}).toContain(inlinePrefix+'$ $');
    assert.deepEqual(await doc.locator('.math-inline math-field').evaluate(field=>[field.value,field.lastOffset]),['',0]);
    await page.keyboard.type('\\sqrt');
    await page.keyboard.press('Enter');
    await page.keyboard.type('z');
    assert.equal(await doc.locator('.math-inline math-field').evaluate(field=>field.value),'\\displaystyle\\sqrt{z}');
    await expect.poll(()=>paintedSourceAfter(beforeErase),{timeout:60000}).toContain(inlinePrefix+'$\\displaystyle\\sqrt{z}$');
    await freshPage();
    await page.keyboard.type('rj');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Delete');
    assert.deepEqual(await doc.evaluate(el=>[el.editor.state.doc.childCount,el.editor.state.selection.$head.index(0)]),[2,1],
      'Forward Delete at the end of the document leaves the empty input line under the caret');
    await freshPage();
    const beforeLeadingLines=revision;
    await page.keyboard.type('suffix');
    await page.keyboard.press('ControlOrMeta+Home');
    assert.equal(await doc.evaluate(el=>el.editor.state.selection.$head.parentOffset),0);
    for(let i=0;i<3;i++)await page.keyboard.press('Enter');
    assert.deepEqual(await doc.evaluate(el=>el.editor.state.doc.content.content.map(p=>
      [p.textContent,p.attrs.blankLine])),[['',true],['',true],['',true],['suffix',false]]);
    await expect.poll(()=>paintedSourceAfter(beforeLeadingLines),{timeout:60000}).toMatch(
      /(?:\\strut\{\}\\par\s+){3}suffix/);
    const marksToggle=page.locator('.rb-marks');
    const ends=sheet.locator('.native-blank-marks .native-rich-endmark:visible');
    if(await marksToggle.getAttribute('aria-pressed')!=='true')await marksToggle.click();
    await expect(ends).toHaveCount(3);
    await expect(sheet.locator('.native-blank-marks .native-pending-indent:visible')).toHaveCount(3);
    const scrollSamples=await sheet.evaluate(async sheet=>{
      const panel=sheet.closest('#native-tex-preview'),initial=panel.scrollTop;
      const positions=()=>{
        const canvas=sheet.querySelector('canvas').getBoundingClientRect();
        return [...sheet.querySelectorAll('.native-blank-marks:not([hidden]) .native-rich-endmark')].map(el=>el.getBoundingClientRect().top-canvas.top);
      };
      const before=positions(),samples=[];
      for(const delta of [45,92,26,0]){
        panel.scrollTop=initial+delta;
        await new Promise(requestAnimationFrame);
        samples.push({scroll:panel.scrollTop-initial,ys:positions()});
      }
      return {before,samples};
    });
    assert.ok(scrollSamples.samples.some(s=>s.scroll!==0),'The native viewport must actually scroll');
    assert.ok(scrollSamples.samples.every(s=>s.ys.length===3 && s.ys.every((y,i)=>Math.abs(y-scrollSamples.before[i])<1)),
      'Each blank paragraph mark must travel with its line: '+JSON.stringify(scrollSamples));
    const tops=await ends.evaluateAll(nodes=>nodes.map(node=>node.getBoundingClientRect().top));
    assert.ok(tops[1]>tops[0] && tops[2]>tops[1],'Each authored blank line has a separate visible mark');
    await marksToggle.click();
    await expect(ends).toHaveCount(0);
    await marksToggle.click();
    await expect(ends).toHaveCount(3);
    const beforeList=revision;
    const listSource=['\\documentclass{article}','\\begin{document}','Before.','','\\begin{enumerate}',
      '\\item Alpha','\\item Beta','\\begin{itemize}','\\item Sub','\\end{itemize}','\\end{enumerate}',
      '','After.','','\\begin{description}','\\item[Short] Brief','\\item[Long description label] Longer',
      '\\end{description}','','End.','\\end{document}',''].join('\n');
    await page.locator('input#file').setInputFiles({name:'list.tex',mimeType:'text/plain',buffer:Buffer.from(listSource)});
    await expect.poll(()=>paintedSourceAfter(beforeList),{timeout:60000}).toContain('\\item Sub');
    const printedEnds=sheet.locator('.native-paragraph-marks .native-rich-endmark:visible');
    await expect(printedEnds).toHaveCount(8);
    await marksToggle.click();
    await expect(printedEnds).toHaveCount(0);
    await marksToggle.click();
    await expect(printedEnds).toHaveCount(8);
    const listDL=published.pages[1].dl;
    const rawRows=await doc.evaluate(el=>[...el.querySelectorAll('p')].filter(p=>p.textContent).map(p=>{
      const body=[...p.childNodes].find(n=>n.nodeType===Node.TEXT_NODE);
      const range=document.createRange();range.selectNodeContents(body);
      const {left,top}=range.getClientRects()[0];return {text:body.data,left,top};
    }));
    const listSurface=await sheet.locator('canvas').boundingBox();
    const glyphRows=listDL.lines.map(l=>l.items.filter(item=>item[0]==='g'));
    const offsets=rawRows.map(({text,left,top})=>{
      for(const glyphs of glyphRows){
        const index=glyphs.map(g=>String.fromCodePoint(g[2])).join('').indexOf(text);
        if(index>=0)return {text,x:left-glyphs[index][4]*listSurface.width/listDL.page_width,
          y:top-glyphs[index][5]*listSurface.height/listDL.page_height};
      }
      assert.fail('Missing native list fixture text '+text);
    });
    for(const row of offsets)assert.ok(Math.abs(row.x-offsets[0].x)<=1 && Math.abs(row.y-offsets[0].y)<=1,
      'Independent JS layout differs from Lua at '+row.text+': '+JSON.stringify(offsets));
    const sub=listDL.lines.find(l=>l.items.some(g=>g[0]==='g' && g[2]===83));
    const listBox=await sheet.locator('canvas').boundingBox();
    await page.mouse.click(listBox.x+listBox.width*.8,listBox.y+listBox.height*(sub.y-sub.h/2)/listDL.page_height);
    await expect.poll(()=>doc.evaluate(e=>{
      const head=e.editor.state.selection.$head;
      return [head.parent.textContent,head.parentOffset];
    })).toEqual(['Sub',3]);
    // Observe the actual presentation, including the time between typing
    // and the following complete native frame. Keep a confirmed line above
    // the list visible and keep the focused list paragraph on one plane.
    const firstLine=listDL.lines.find(l=>l.items.some(g=>g[0]==='g' && g[2]===66));
    const firstGlyph=firstLine.items.find(g=>g[0]==='g' && g[2]===66);
    await sheet.locator('canvas').evaluate((canvas,rect)=>{
      const ctx=canvas.getContext('2d'),x=Math.floor(rect[0]*canvas.width),y=Math.floor(rect[1]*canvas.height);
      const w=Math.ceil(rect[2]*canvas.width),h=Math.ceil(rect[3]*canvas.height);
      const main=document.querySelector('main');
      const state={samples:0,hidden:0,lostInk:0,frame:0};
      const sample=()=>{
        const pixels=ctx.getImageData(x,y,w,h).data;
        if(!canvas.isConnected || !pixels.some((v,i)=>i%4===0 && v<150))state.lostInk++;
        if(getComputedStyle(main).opacity==='0')state.hidden++;
        state.samples++;state.frame=requestAnimationFrame(sample);
      };
      window.listEditingProbe=state;sample();
    },[firstGlyph[4]/listDL.page_width,(firstLine.y-firstLine.h)/listDL.page_height,
      firstGlyph[6]/listDL.page_width,(firstLine.h+firstLine.d)/listDL.page_height]);
    await page.keyboard.type('!');
    await expect.poll(()=>liveSource,{timeout:60000}).toContain('\\item Sub!');
    await expect.poll(()=>paintedSourceAfter(beforeList),{timeout:60000}).toContain('Sub!');
    const beforeNewItem=revision;
    let itemDraft,finishItem;
    holdUpdate=new Promise(done=>{finishItem=done;});
    try{
      await page.keyboard.press('Enter');
      await page.keyboard.type('Inside');
      await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
      itemDraft=(await glyphPositions()).glyphs[0];
      await page.keyboard.press('Home');
      const itemY=await doc.locator('li p').filter({hasText:'Inside'}).evaluate(p=>{
        const range=document.createRange();range.selectNodeContents(p);
        const rect=range.getBoundingClientRect();return (rect.top+rect.bottom)/2;
      });
      await page.mouse.click(listBox.x+listBox.width*.96,itemY);
      await page.keyboard.type('?');
      assert.equal(await doc.evaluate(e=>e.editor.state.selection.$head.parent.textContent),'Inside?',
        'Clicking the right paper margin edits the end of the live list row before TeX responds');
    }finally{holdUpdate=null;finishItem();}
    await expect.poll(()=>paintedSourceAfter(beforeNewItem),{timeout:60000}).toContain('\\item Inside');
    const updated=published.pages[1].dl,firstLetter=updated.lines.flatMap(l=>l.items).find(g=>g[0]==='g' && g[2]===73);
    const dx=itemDraft.x-listBox.width*firstLetter[4]/updated.page_width,dy=itemDraft.y-listBox.height*firstLetter[5]/updated.page_height;
    console.log('New nested list item displacement at 144%',{dx,dy});
    assert.ok(Math.abs(dx)<=2 && Math.abs(dy)<=2,'New nested item displacement '+JSON.stringify({dx,dy}));
    const trace=await page.evaluate(()=>{
      const {frame,...counts}=window.listEditingProbe;
      cancelAnimationFrame(frame);delete window.listEditingProbe;return counts;
    });
    console.log('List editing frame samples',trace);
    assert.ok(trace.samples>2);
    assert.equal(trace.hidden,0,'Focused list text stays visible across native handoffs');
    assert.equal(trace.lostInk,0,'Unedited text stays on the mounted page');
    // Leave a newly typed item while TeX is still compiling. Its marker
    // and text must both survive on the paper until the next full frame.
    const beforeRapidItems=revision;
    holdUpdate=new Promise(done=>{finishItem=done;});
    try{
      await page.keyboard.press('Enter');
      await page.keyboard.insertText('坏');
      await page.keyboard.press('Enter');
      await page.keyboard.insertText('好');
      const retained=sheet.locator('.native-pending-prose').filter({hasText:'坏'});
      await expect(retained).toHaveCount(1);
      await expect(retained.locator('.native-pending-list-marker')).toHaveCount(1);
      assert.equal(await doc.evaluate(e=>e.editor.state.selection.$head.parent.textContent),'好');
      const box=await retained.locator('span').filter({hasText:/^坏$/}).first().boundingBox();
      await page.mouse.click(listBox.x+listBox.width*.96,box.y+box.height/2);
      await page.keyboard.type('!');
      assert.equal(await doc.evaluate(e=>e.editor.state.selection.$head.parent.textContent),'坏!',
        'Clicking past retained Chinese text returns to that row and appends there');
    }finally{holdUpdate=null;finishItem();}
    await expect.poll(()=>paintedSourceAfter(beforeRapidItems),{timeout:60000}).toContain('好');
    await expect(sheet.locator('.native-pending-prose').filter({hasText:'坏'})).toHaveCount(0);
    async function checkWrappedLineClicks(){
      const beforeWrap=revision, value='甲乙丙丁'.repeat(60);
      const source=['\\documentclass{article}','\\usepackage[fontset=fandol]{ctex}','\\begin{document}',value,'','After.','\\end{document}',''].join('\n');
      await page.locator('input#file').setInputFiles({name:'wrap.tex',mimeType:'text/plain',buffer:Buffer.from(source)});
      await expect.poll(()=>paintedSourceAfter(beforeWrap),{timeout:60000}).toContain(value);
      const dl=published.pages[1].dl;
      const letters=l=>l.items.filter(g=>g[0]==='g' && value.includes(String.fromCodePoint(g[2])));
      const lines=dl.lines.filter(l=>letters(l).length);assert.ok(lines.length>=2);
      const count=letters(lines[0]).length;
      const cbox=await sheet.locator('canvas').boundingBox();
      await page.mouse.click(cbox.x+cbox.width*.95,cbox.y+cbox.height*(lines[0].y-lines[0].h/2)/dl.page_height);
      await page.keyboard.type('!');
      assert.equal(await doc.evaluate(e=>e.editor.state.selection.$head.parent.textContent),value.slice(0,count)+'!'+value.slice(count));
      console.log('Lua confirmed soft-wrap insertion',count);
      await page.locator('#native-tex-toggle').click();
      const para=doc.locator('p').filter({hasText:'甲乙'}).first();
      const point=await para.evaluate(p=>{
        const walker=document.createTreeWalker(p,NodeFilter.SHOW_TEXT);const rects=[];const range=document.createRange();
        for(let n;(n=walker.nextNode());){for(let i=0;i<n.length;i++){
          range.setStart(n,i);range.setEnd(n,i+1);rects.push(range.getBoundingClientRect());
        }}
        const r=rects[0],end=rects.findIndex(a=>a.top>r.top+4);
        const paper=p.closest('.document-page').getBoundingClientRect();
        return {end,x:Math.min(window.innerWidth-12,paper.right-10),y:(r.top+r.bottom)/2};
      });
      assert.ok(point.end>0);
      const prior=await para.textContent();
      await page.mouse.click(point.x,point.y);await page.keyboard.type('?');
      assert.equal(await para.textContent(),prior.slice(0,point.end)+'?'+prior.slice(point.end));
      console.log('Xe soft-wrap insertion',point.end);
    }
    await checkWrappedLineClicks();
    await freshPage();
    console.log('Hybrid editing stress',JSON.stringify(await require('./native-hybrid-stress.cjs')(page)));
    await freshPage();
    const beforeSequence=revision, draftStarts=[];
    holdUpdate=new Promise(resolve=>{proceed=resolve;});
    try{
      await page.keyboard.type('Lead');
      draftStarts.push((await glyphPositions()).glyphs[0]);
      await page.keyboard.press('Enter');
      for(const formula of ['x','y']){
        await page.keyboard.type('$$');
        await expect(doc.locator('math-field').last()).toBeFocused();
        await page.keyboard.type(formula);
        await page.keyboard.press('Control+Shift+j');
      }
      await page.keyboard.type('After');
      draftStarts.push((await glyphPositions()).glyphs[0]);
    }finally{holdUpdate=null;proceed();}
    await expect.poll(()=>paintedSourceAfter(beforeSequence),{timeout:60000}).toContain('After');
    const sequence=published.pages[1].dl, size=await sheet.locator('canvas').boundingBox();
    for(const [index,letter] of ['L','A'].entries()){
      const glyph=sequence.lines.flatMap(line=>line.items).find(item=>item[0]==='g' && item[2]===letter.codePointAt(0));
      assert.ok(glyph,'Missing typeset glyph '+letter);
      const dx=draftStarts[index].x-size.width*glyph[4]/sequence.page_width;
      const dy=draftStarts[index].y-size.height*glyph[5]/sequence.page_height;
      assert.ok(Math.abs(dx)<=2 && Math.abs(dy)<=2,JSON.stringify({letter,dx,dy}));
    }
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

(async()=>{
  const captured=await capture();
  assert.ok(Object.keys(captured.pages).length>=3,'Real paragraph must wrap across pages');
  const web=resolve('apps/web');
  const server=createServer(async(req,res)=>{
    const pathname=new URL(req.url,'http://localhost').pathname;
    if(pathname==='/harness'){
      return res.setHeader('Content-Type','text/html').end('<style>body{margin:0}main,aside{position:fixed;inset:0;overflow:auto}.document-page{width:700px;translate:var(--native-edit-shift,0 0)}p,h1{font:18px/26px serif;margin:0}.sheet{width:560px;position:relative;margin:0 auto}canvas{width:100%;height:100%;display:block}.native-rich-caret{position:absolute}main.native-ink-confirmed{opacity:0}</style><aside></aside><main><div class="document-page"><article contenteditable></article></div></main>');
    }
    const path=resolve(web,'.'+(pathname==='/'?'/index.html':pathname));
    if(!path.startsWith(web+sep))return res.writeHead(404).end();
    try{
      res.setHeader('Content-Type',({'.html':'text/html','.css':'text/css','.js':'text/javascript','.mjs':'text/javascript','.json':'application/json','.wasm':'application/wasm','.otf':'font/otf','.woff2':'font/woff2'})[extname(path)]??'application/octet-stream');
      const bundle=process.env.LINEAE_TEST_BUNDLE;
      const asset=bundle&&({'/editor.mjs':bundle,'/native-tex-projection.mjs':resolve(bundle,'../native-tex-projection.mjs')})[pathname];
      res.end(await fs.readFile(asset||path));
    }
    catch{res.writeHead(404).end();}
  });
  await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
  let browser;
  try {
    browser=await chromium.launch(process.env.LINEAE_EDGE==='1'?{channel:'msedge'}:{});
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
            // Read the terminal line's actual baseline. An unzoomed canvas
            // reports different ascent rounding than a zoomed DOM text run.
            const marker=document.createElement('i');
            marker.style.cssText='display:inline-block;width:0;height:0;margin:0;padding:0;border:0;vertical-align:baseline';
            e.element.append(marker);
            try{
              return Math.max(Math.abs(rect.left-box.left-box.width*stop.x),
                Math.abs(marker.getBoundingClientRect().bottom-box.top-box.height*stop.y));
            }finally{marker.remove();}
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
    if(process.argv.includes('--app')){
      const origin='http://127.0.0.1:'+server.address().port;
      await testDesktopDocument(browser,origin,captured);
      if(!renderFirst&&!process.argv.includes('--lines-and-cells'))await testDesktopDocument(browser,origin,captured,true);
    }
    console.log('PASS: actual LuaLaTeX spans, repeated lines and empty paragraphs, marks, wraps and page crossings, native caret X, IME, stale frames');
  }finally{await browser?.close();server.closeAllConnections();await new Promise(done=>server.close(done));}
})().catch(error=>{console.error(error);process.exitCode=1;});
