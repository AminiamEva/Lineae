// Run against the packaged Windows program (or the same Tauri binary in CI).
// Use an isolated profile so a user's document and engine choice stay intact.
const assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const fs=require('node:fs/promises');
const http=require('node:http');
const net=require('node:net');
const os=require('node:os');
const path=require('node:path');
const {chromium}=require('playwright');
const measureHybridTyping=require('./native-hybrid-typing-scenario.cjs');
const delay=ms=>new Promise(done=>setTimeout(done,ms));

async function fontCacheEnvironment(profile){
  if(!process.argv.includes('--unwritable-font-cache'))return {};
  const file=path.join(profile,'font-cache-blocker');
  await fs.writeFile(file,'A file cannot contain a cache directory.');
  return {TEXMFCACHE:path.join(file,'cache')};
}

function webViewEndpoint(port){
  return new Promise((resolve,reject)=>{
    const request=http.get({host:'127.0.0.1',port,path:'/json/version',timeout:2000},response=>{
      let body='';
      response.setEncoding('utf8');
      response.on('data',chunk=>{body+=chunk;});
      response.on('end',()=>{
        try{
          const endpoint=JSON.parse(body).webSocketDebuggerUrl;
          if(!endpoint)throw new Error('No WebView debugger endpoint in '+body);
          resolve(endpoint);
        }catch(error){reject(error);}
      });
      response.on('error',reject);
    });
    request.on('timeout',()=>request.destroy(new Error('WebView discovery timed out')));
    request.on('error',reject);
  });
}

async function run(exe){
  const profile=await fs.mkdtemp(path.join(os.tmpdir(),'lineae-hybrid-input-'));
  const listener=net.createServer();
  await new Promise(resolve=>listener.listen(0,'127.0.0.1',resolve));
  const port=listener.address().port;
  await new Promise(resolve=>listener.close(resolve));
  const child=spawn(exe,[],{cwd:path.dirname(exe),windowsHide:true,stdio:['ignore','ignore','pipe'],env:{...process.env,...await fontCacheEnvironment(profile),
    WEBVIEW2_USER_DATA_FOLDER:profile,
    WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:'--remote-debugging-address=127.0.0.1 --remote-debugging-port='+port}});
  let stderr='';
  child.stderr.on('data',chunk=>{stderr=(stderr+chunk).slice(-4000);});
  const closed=new Promise(resolve=>child.once('close',resolve));
  let browser;
  try{
    const deadline=Date.now()+45000;
    let endpoint,lastError;
    while(!endpoint && Date.now()<deadline){
      assert.equal(child.exitCode,null,'Desktop app exited before WebView startup: '+stderr);
      try{endpoint=await webViewEndpoint(port);}
      catch(error){lastError=error;await delay(150);}
    }
    assert.ok(endpoint,'WebView discovery failed: '+lastError?.message+'; '+stderr);
    browser=await chromium.connectOverCDP(endpoint,{timeout:30000});
    const context=browser.contexts()[0];
    const page=context.pages()[0]??await context.waitForEvent('page');
    await page.waitForLoadState('domcontentloaded');
    const comparisonUrl=new URL(page.url());
    comparisonUrl.searchParams.set('lua-surface','hybrid');
    comparisonUrl.searchParams.set('native-workspace','1');
    await page.goto(comparisonUrl.href);
    await page.locator('#start-page[open] [data-start-action=blank]').click();
    const session=await context.newCDPSession(page);
    await page.exposeFunction('lineaeTestInput',(method,params)=>session.send(method,params));
    if(process.argv.includes('--large-layout')){
      await page.waitForFunction(()=>document.querySelector('#native-tex-preview')?.dataset.state==='current');
      await page.locator('#native-tex-preview canvas').first().click();
      await page.evaluate(async()=>{
        const result=window.largeLayoutProbe={bytes:0,pages:0};
        await window.__TAURI__.event.listen('lineae-native-tex',({payload:{event}})=>{
          if(event.lineaePageGroups){
            result.bytes=Math.max(result.bytes,event.lineaePageGroups.reduce((sum,size)=>sum+size,0));
            result.pages=Math.max(result.pages,event.pages_total);
          }
        });
      });
      await page.locator('[data-source-mode=source]').click();
      const code=page.locator('.cm-content');
      await code.click();
      const original=await code.innerText();
      const line='\\hbox{The five boxing wizards jump quickly. Pack my box with five dozen liquor jugs.}\n';
      const body='Editable sentence.\n\n\\begin{samepage}\n\\newcommand{\\SamplePage}{\n'+line.repeat(26)+'}\n'+
        Array(256).fill('\\SamplePage').join('\n\\newpage\n')+'\n\\end{samepage}\n';
      const closing=original.indexOf('\\end{document}');
      assert.ok(closing>=0);
      await page.keyboard.press('Control+a');
      await page.keyboard.insertText(original.slice(0,closing)+body+original.slice(closing));
      await page.locator('[data-source-mode=body]').click();
      const firstText=()=>document.querySelector('.document-page .ProseMirror').editor.state.doc.firstChild.textContent;
      assert.equal(await page.evaluate(firstText),'Editable sentence.');
      await page.waitForFunction(()=>window.largeLayoutProbe.bytes>16*1024*1024,null,{timeout:240000});
      await page.waitForFunction(()=>{
        const panel=document.querySelector('#native-tex-preview');
        return panel.dataset.state==='current' &&
          panel.querySelectorAll('[data-native-page]').length===window.largeLayoutProbe.pages;
      },null,{timeout:240000});
      const last=page.locator('#native-tex-preview [data-native-page]').last();
      await last.evaluate(el=>el.scrollIntoView({block:'center'}));
      await page.waitForFunction(()=>{
        const sheets=document.querySelectorAll('#native-tex-preview [data-native-page]');
        const canvas=sheets[sheets.length-1].querySelector('canvas');
        if(canvas.width<=1)return false;
        const data=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;
        return data.some((byte,index)=>index%4===0&&byte<128);
      });
      await page.locator('#native-tex-preview [data-native-page]').first().evaluate(el=>el.scrollIntoView({block:'start'}));
      await page.waitForFunction(()=>document.querySelector('#native-tex-preview [data-native-page] canvas').width>1);
      const point=await page.locator('#native-tex-preview [data-native-page] canvas').first().evaluate(canvas=>{
        const {width,height}=canvas,box=canvas.getBoundingClientRect();
        const data=canvas.getContext('2d').getImageData(0,0,width,height).data;
        const offset=data.findIndex((value,index)=>index%4===0 && value<96);
        if(offset<0)throw Error('First sheet has no ink');
        const pixel=offset/4;
        return {x:box.left+(pixel%width+.5)*box.width/width,y:box.top+(Math.floor(pixel/width)+.5)*box.height/height};
      });
      await page.mouse.click(point.x,point.y);
      await page.keyboard.press('Control+Home');
      await session.send('Input.imeSetComposition',{text:'jia',selectionStart:3,selectionEnd:3});
      await session.send('Input.insertText',{text:'甲'});
      try{
        await page.waitForFunction(()=>document.querySelector('.document-page .ProseMirror').editor.state.doc.firstChild.textContent==='甲Editable sentence.',null,{timeout:5000});
      }catch(error){
        console.error('Large document editing',await page.evaluate(point=>{
          const el=document.querySelector('.document-page .ProseMirror'),ed=el.editor;
          return {point,hit:document.elementFromPoint(point.x,point.y)?.tagName,focus:document.activeElement?.className,
            selection:ed.state.selection.toJSON(),text:ed.state.doc.firstChild.textContent,classes:document.body.className,
            rendered:window.largeLayoutProbe,status:document.querySelector('#status')?.textContent};
        },point));
        throw error;
      }
      console.log('Packaged large layout',await page.evaluate(()=>window.largeLayoutProbe));
    }else if(process.argv.includes('--stress')){
      await page.waitForFunction(()=>document.querySelector('#native-tex-preview')?.dataset.state==='current');
      await page.locator('#native-tex-preview canvas').first().click();
      const options=process.argv.includes('--soak')?{steps:1000}:{};
      console.log('Packaged WebView seeded editing',JSON.stringify(await require('./native-hybrid-stress.cjs')(page,options)));
    }else console.log('WebView displacement in CSS pixels',JSON.stringify(await page.evaluate(measureHybridTyping)));
  }finally{
    await browser?.close().catch(()=>{});
    if(child.exitCode===null)child.kill();
    await Promise.race([closed,delay(3000)]);
    await fs.rm(profile,{recursive:true,force:true,maxRetries:8,retryDelay:250}).catch(()=>{});
  }
}
async function embedded(exe){
  const profile=await fs.mkdtemp(path.join(os.tmpdir(),'lineae-hybrid-ci-'));
  const child=spawn(exe,['--lineae-hybrid-typing-check'],{env:{...process.env,...await fontCacheEnvironment(profile),WEBVIEW2_USER_DATA_FOLDER:profile},
    stdio:['ignore','ignore','pipe'],windowsHide:true});
  let output='';
  child.stderr.setEncoding('utf8');
  child.stderr.on('data',chunk=>{output=(output+chunk).slice(-12000);process.stderr.write(chunk);});
  const timer=setTimeout(()=>child.kill(),240000);
  try{
    const code=await new Promise((resolve,reject)=>{child.once('error',reject);child.once('close',resolve);});
    assert.equal(code,0,'Desktop nested input check: '+output);
    assert.match(output,/WebView displacement in CSS pixels/);
  }finally{
    clearTimeout(timer);
    await fs.rm(profile,{recursive:true,force:true,maxRetries:8,retryDelay:250}).catch(()=>{});
  }
}
const args=process.argv.slice(2);
const inProcess=args.includes('--embedded');
const executable=path.resolve(args.find(arg=>!arg.startsWith('--'))??'apps/desktop/src-tauri/target/debug/lineae.exe');
(inProcess?embedded:run)(executable).catch(error=>{console.error(error);process.exitCode=1;});
