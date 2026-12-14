// Opt-in check of the packaged WebView and embedded resources on both platforms.
const smokeErrors=[];
window.addEventListener('error',event=>{
  const message=event.message??event.target?.getAttribute?.('src');
  if(message)smokeErrors.push(message);
},true);
window.addEventListener('unhandledrejection',event=>{
  smokeErrors.push(String(event.reason?.message??event.reason));
});

async function verifyMacWindowMotion(desktopWindow) {
  async function snapshot() {
    const [{x,y},{width,height}]=await Promise.all([desktopWindow.outerPosition(),desktopWindow.outerSize()]);
    return {x,y,width,height,viewportWidth:innerWidth,viewportHeight:innerHeight};
  }
  async function transition(name,start,run,reached,onFrame) {
    const frames=[start];
    async function collect() {
      const deadline=performance.now()+5000;
      while(performance.now()<deadline){
        const frame=await snapshot();
        const previous=frames.at(-1);
        if(Object.keys(frame).some(key=>frame[key]!==previous[key])){
          frames.push(frame);
          onFrame?.(frame);
        }
        if(frames.length>1&&reached(frame)&&!await window.__TAURI__.core.invoke('macos_window_motion_pending')){
          // The last IPC sample may precede AppKit's completion handler.
          const final=await snapshot();
          if(reached(final)){frames.push(final);return;}
        }
        await new Promise(resolve=>setTimeout(resolve,12));
      }
      throw new Error('macOS '+name+' missed its destination: '+JSON.stringify({start,last:frames.at(-1),screen:[screen.availWidth,screen.availHeight,devicePixelRatio]}));
    }
    await Promise.all([collect(),Promise.resolve().then(run)]);
    return frames;
  }
  function between(value,from,to) {
    return value>Math.min(from,to)+1&&value<Math.max(from,to)-1;
  }
  function intermediateSize(frame,from,to) {
    return between(frame.width,from.width,to.width)||between(frame.height,from.height,to.height);
  }
  function requireMotion(frames,name) {
    const [from]=frames,to=frames.at(-1);
    if(!frames.some(frame=>intermediateSize(frame,from,to))||!frames.some(frame=>
      between(frame.viewportWidth,from.viewportWidth,to.viewportWidth)||between(frame.viewportHeight,from.viewportHeight,to.viewportHeight))){
      const sizes=frames.map(frame=>`${frame.width}x${frame.height}/${frame.viewportWidth}x${frame.viewportHeight}`);
      throw new Error(`macOS ${name} did not animate the window and WebView together (${sizes.join(', ')}, reduced motion: ${matchMedia('(prefers-reduced-motion: reduce)').matches})`);
    }
  }
  const fill=()=>window.lineaeDesktop.windowAction('fill');
  const center=()=>{
    const event=new KeyboardEvent('keydown',{code:'KeyC',ctrlKey:true,bubbles:true,cancelable:true});
    if(window.dispatchEvent(event))throw new Error('the macOS Center shortcut was not handled');
  };
  const initial=await snapshot();
  // A pause in IPC samples can occur mid-animation. Finish at the requested
  // geometry, including the WebView, even when the interrupted trip ends at its start.
  const scale=devicePixelRatio;
  const fits=(value,target)=>Math.abs(value-target)<=1;
  const viewportMatches=frame=>fits(frame.viewportWidth-initial.viewportWidth,(frame.width-initial.width)/scale)&&
    fits(frame.viewportHeight-initial.viewportHeight,(frame.height-initial.height)/scale);
  const fillFrames=await transition('Fill',initial,fill,frame=>
    frame.width>initial.width&&frame.height>initial.height&&viewportMatches(frame));
  requireMotion(fillFrames,'Fill');
  const filled=fillFrames.at(-1);
  const expected={width:initial.width,height:initial.height,
    x:filled.x+(filled.width-initial.width)/2,y:filled.y+(filled.height-initial.height)/2};
  const isCentered=frame=>Object.keys(expected).every(key=>Math.abs(frame[key]-expected[key])<=3)&&viewportMatches(frame);
  const centerFrames=await transition('Center',filled,center,isCentered);
  requireMotion(centerFrames,'Center');
  const centered=centerFrames.at(-1);
  let retargeted=false;
  await transition('interrupted Fill',centered,fill,frame=>retargeted&&isCentered(frame),frame=>{
    if(!retargeted&&intermediateSize(frame,centered,filled)){
      retargeted=true;
      center();
    }
  });
}

async function verifyMacCaption(invoke, caption, ...controls) {
  const centers = [caption, ...controls].map(element => {
    const {top, height} = element.getBoundingClientRect();
    return top + height / 2;
  });
  const height = await invoke('macos_titlebar_height');
  const center = height / 2;
  if (height <= 0 || centers.some(value => Math.abs(value - center) > .5)) {
    throw new Error(`macOS caption centers differ: close button ${center}px, UI ${centers.join(', ')}px`);
  }
}

window.addEventListener('load', async () => {
  try {
    if(location.protocol!=='tauri:'&&location.hostname!=='tauri.localhost'){
      throw new Error('unexpected desktop origin '+location.origin);
    }
    const started=performance.now();
    while(!document.querySelector('.ProseMirror')?.editor&&!smokeErrors.length&&performance.now()-started<8000){
      await new Promise(resolve=>setTimeout(resolve,50));
    }
    if(!document.querySelector('.ProseMirror')?.editor){
      throw new Error('the packaged editor did not initialize'+(smokeErrors[0]?' ('+smokeErrors[0]+')':''));
    }
    const back = document.querySelector('#start-page[open] [data-start-action=back]');
    if (!back) throw new Error('the packaged start page did not open');
    const startPage = back.closest('#start-page');
    const startCaption = startPage.querySelector('.start-identity');
    const initialHeight = startCaption.getBoundingClientRect().height;
    const {isMac,windowControls:desktopWindow}=window.lineaeDesktop;
    const invoke = window.__TAURI__.core.invoke;
    if(!isMac&&!document.querySelector('#start-page[open] [data-window-action=close]')){
      throw new Error('the start page has no window controls');
    }
    if (isMac) {
      await verifyMacCaption(invoke, startCaption, startCaption.querySelector('.start-caption-title'));
      if (getComputedStyle(startCaption).backgroundColor !== getComputedStyle(startPage.querySelector('.start-rail')).backgroundColor) {
        throw new Error('the Start Page caption and sidebar use different backgrounds');
      }
    }
    const catalog = await fetch('templates/projects/catalog.json');
    if (!catalog.ok || !(await catalog.json()).templates.length) throw new Error('Missing external template catalog');
    const template = await fetch('templates/bare-report-xetex.tex');
    if (!template.ok || !(await template.text()).includes('\\documentclass')) throw new Error('Missing external TeX template');
    const create = startPage.querySelector('footer [data-start-action=blank]');
    if (!create) throw new Error('the start page has no blank document action');
    const closed = new Promise(resolve => startPage.addEventListener('close', resolve, {once:true}));
    create.click();
    await closed;
    const caption=document.querySelector('.desktop-titlebar');
    const title=caption?.querySelector('.desktop-file-title:has(+ .ribbon-tab-row) .desktop-document-title');
    if(!title||!caption.querySelector('.ribbon-tabs')||await desktopWindow.isDecorated()!==isMac){
      throw new Error('the ribbon is not integrated with the desktop title bar');
    }
    for (let frame = 0; frame < 4; frame++) {
      const height = caption.getBoundingClientRect().height;
      if (initialHeight <= 0 || Math.abs(height - initialHeight) > .5) {
        throw new Error(`new document caption changed from ${initialHeight}px to ${height}px before resize`);
      }
      if (isMac) await verifyMacCaption(invoke, caption, title, caption.querySelector('.ribbon-tab-row'));
      await new Promise(resolve => requestAnimationFrame(resolve));
    }
    // Linux smoke runs under Xvfb without a window manager.
    if(/^Win/.test(navigator.platform)){
      const maximize=caption.querySelector('[data-window-action=maximize]');
      const initial=await desktopWindow.isMaximized();
      for(const expected of [!initial,initial]){
        maximize.click();
        const deadline=performance.now()+3000;
        while(await desktopWindow.isMaximized()!==expected&&performance.now()<deadline){
          await new Promise(resolve=>setTimeout(resolve,50));
        }
        if(await desktopWindow.isMaximized()!==expected)throw new Error('the title bar could not maximize or restore');
      }
    }
    const nativeWorkspace = new URLSearchParams(location.search).has('native-only-acceptance');
    if (nativeWorkspace) {
      if (customElements.get('math-field') || document.querySelector('.document-sheets')) {
        throw new Error('the legacy page or MathLive loaded in the engine-off workspace');
      }
      if (!document.querySelector('#native-tex-toggle')) throw new Error('the native document controls did not initialize');
      const rejection = await window.__TAURI__.core.invoke('native_tex_poll', {
        sessionId: 'tex-00000000-00000000000000000000000000000000-0000000000000000',
      }).then(() => '', error => error?.code);
      if (rejection !== 'stale_session') throw new Error('the native session bridge did not reject an unknown session');
    } else if (!customElements.get('math-field')) {
      throw new Error('MathLive did not load');
    }
    if (isMac && !nativeWorkspace) {
      const editor = document.querySelector('.ProseMirror').editor;
      const paste = document.querySelector('.rb-large[data-en-title="Paste"]');
      const read = window.lineaeDesktop.readClipboard;
      let reads = 0;
      // Exercise the native IPC without inserting the user's clipboard into the test document.
      window.lineaeDesktop.readClipboard = async () => {
        const data = await read();
        if (typeof data.text !== 'string' || typeof data.html !== 'string') throw new Error('Invalid clipboard response');
        reads++;
        return {text:'Lineae paste check', html:'<strong>Lineae paste check</strong>'};
      };
      try {
        editor.commands.focus('end');
        const previous = editor.getText();
        paste.click();
        const deadline = performance.now() + 3000;
        while (!editor.getText().endsWith('Lineae paste check') && performance.now() < deadline) {
          await new Promise(resolve => setTimeout(resolve, 20));
        }
        if (reads !== 1 || !editor.getHTML().includes('<strong>Lineae paste check</strong>')) {
          throw new Error('One ribbon click did not paste formatted content through the Mac clipboard');
        }
        if (!editor.commands.undo() || editor.getText() !== previous) throw new Error('Cannot undo ribbon paste');
      } finally {
        window.lineaeDesktop.readClipboard = read;
      }
    }
    const fonts = await document.fonts.load('10pt "Latin Modern Roman"', 'Lineae');
    if (!fonts.length) throw new Error('the packaged Latin Modern font did not load');
    const symbols = await fetch('assets/tikz-symbols.svg');
    if (!symbols.ok || !(await symbols.text()).includes('<svg')) {
      throw new Error('the packaged symbol library did not load');
    }
    const rejection = await invoke('write_tex', {
      path: window.__LINEAE_SMOKE_UNAUTHORIZED_PATH__,
      contents: '',
    }).then(() => '', String);
    if (rejection !== 'The file was not selected through a native dialog') {
      throw new Error('the native file bridge did not reject an unauthorized path');
    }
    const base=new URL('vendor/pdfjs/',document.baseURI);
    const pdfjs=await import(new URL('legacy/build/pdf.mjs',base).href);
    pdfjs.GlobalWorkerOptions.workerSrc=new URL('legacy/build/pdf.worker.mjs',base).href;
    const text='BT /F1 18 Tf 72 720 Td (Offline LuaLaTeX PDF preview) Tj ET\n';
    const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
      `<< /Length ${text.length} >>\nstream\n${text}endstream`,
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
    let data='%PDF-1.4\n';const offsets=[0];
    for(let i=0;i<objects.length;i++){offsets.push(data.length);data+=`${i+1} 0 obj\n${objects[i]}\nendobj\n`;}
    const start=data.length;data+='xref\n0 6\n0000000000 65535 f \n';
    for(const offset of offsets.slice(1))data+=String(offset).padStart(10,'0')+' 00000 n \n';
    data+=`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`;
    const task=pdfjs.getDocument({data:new TextEncoder().encode(data),isEvalSupported:false,
      useSystemFonts:false,cMapUrl:new URL('cmaps/',base).href,cMapPacked:true,
      standardFontDataUrl:new URL('standard_fonts/',base).href});
    const doc=await task.promise,page=await doc.getPage(1),viewport=page.getViewport({scale:1});
    const canvas=document.createElement('canvas');
    canvas.width=viewport.width;canvas.height=viewport.height;document.body.append(canvas);
    await page.render({canvasContext:canvas.getContext('2d'),viewport}).promise;
    const words=(await page.getTextContent()).items.map(item=>item.str??'').join(' ');
    if(!words.includes('Offline LuaLaTeX PDF preview'))throw new Error('packaged PDF worker/font preview failed');
    await task.destroy();canvas.remove();
    await window.lineaeDesktop.setTitle('smoke.tex', true);
    if (await desktopWindow.title() !== 'Lineae - smoke.tex*') throw new Error('dirty window title not applied');
    await window.lineaeDesktop.setTitle('smoke.tex', false);
    if (await desktopWindow.title() !== 'Lineae - smoke.tex') throw new Error('saved window title not applied');
    if (isMac) {
      await verifyMacWindowMotion(desktopWindow);
      await verifyMacCaption(invoke, caption, title, caption.querySelector('.ribbon-tab-row'));
      const ribbon = caption.closest('.ribbon');
      const panel = ribbon.querySelector(':scope > .tools:not([hidden])');
      const gap = panel?.getBoundingClientRect().top - caption.getBoundingClientRect().bottom;
      if (!(gap >= 0 && gap <= 5)) throw new Error(`macOS title bar to command panel gap is ${gap}px`);
    }
    document.title = 'Lineae smoke: ok';
  } catch (error) {
    document.title = 'Lineae smoke: ' + error.message;
  }
}, { once: true });
