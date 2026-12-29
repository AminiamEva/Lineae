// Simulate the documented native file handle interface without modifying user files.
const {chromium}=require('playwright');
const {test,before,after}=require('node:test');
const assert=require('node:assert/strict');
const {openFileRibbon}=require('./workspace-ui-helpers.cjs');
let browser;
before(async()=>{browser=await chromium.launch();});
after(async()=>{await browser?.close()});
async function setup(t,paths,{desktop=false}={}) {
  const page=await browser.newPage({viewport:{width:1440,height:980},locale:'en-US'});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  t.after(async()=>{await page.close();assert.deepEqual(errors,[])});
  page.setDefaultTimeout(6000);
  await page.addInitScript(([original,chosen])=>{
    window.disk='\\documentclass{article}\n\\begin{document}\nOriginal.\n\\end{document}\n';
    window.writes=0;
    window.picked=0;
    function handle(nativePath){
      return {
        nativePath,name:nativePath.split(/[\\/]/).pop(),
        readVersion:async()=>disk,
        getFile:async()=>new File([disk],'main.tex'),
        async createWritable({expectedContents}){
          let data;
          return {
            async write(value){data=value},
            async close(){
              if(expectedContents!==disk)throw Error('File changed on disk');
              window.writes++;
              window.disk=await new Blob([data]).text();
            },async abort(){}
          };
        }
      };
    }
    window.showOpenFilePicker=async()=>[handle(original)];
    window.showSaveFilePicker=async()=>{window.picked++;return handle(chosen)};
  },paths);
  if(desktop)await page.addInitScript(()=>{
    window.lineaeDesktop={isMac:true,prepareTitlebar:async()=>{},setTitle:async()=>{},onMenuAction:async()=>{},onCloseRequested:async()=>{},
      onFinderOpen:async()=>{},takeFinderDocument:async()=>null};
  });
  await page.goto(process.argv[2]||'http://127.0.0.1:8000/',{waitUntil:'networkidle'});
  if(desktop)await page.locator('#start-page [data-start-action=blank-tile]').dblclick();
  await (await openFileRibbon(page)).locator('[data-tool=open]').click();
  await page.locator('.ProseMirror').getByText('Original.').waitFor();
  await page.locator('[data-source-mode=source]').click();
  await page.locator('.tex-code .cm-content').waitFor();
  return page;
}
for(const [original,chosen] of [
  ['C:\\paper\\main.tex','C:\\paper\\main.tex'],
  ['C:\\paper\\main.tex','c:\\PAPER\\MAIN.TEX'],
  ['C:\\paper\\main.tex','C:/paper/main.tex'],
  ['\\\\?\\C:\\paper\\main.tex','C:/paper/main.tex'],
  ['\\\\?\\UNC\\server\\paper\\main.tex','\\\\SERVER\\paper\\main.tex'],
]){
  test('I01 Save As from '+original+' to '+chosen+' guards an external edit',async t=>{
    const page=await setup(t,[original,chosen]);
    await page.evaluate(()=>{window.disk='External.';});
    await (await openFileRibbon(page)).locator('[data-tool=saveAs]').click();
    await page.waitForFunction(()=>window.picked&&document.querySelector('.document-status-save').hidden);
    assert.equal(await page.evaluate(()=>disk),'External.');
    await page.locator('[data-file-conflict=copy]').click();
    await page.waitForFunction(()=>window.picked===2&&document.querySelector('.document-status-save').hidden);
    assert.equal(await page.evaluate(()=>window.writes),0);
    assert.match(await page.locator('#status').textContent(),/different name or location/);
  });
}
test('I02 saving source containing an unpaired high surrogate cannot overwrite the original',async t=>{
  const page=await setup(t,['C:\\paper\\main.tex','C:\\paper\\main.tex']);
  const original=await page.evaluate(()=>disk);
  const code=page.locator('.tex-code .cm-content');
  const written=await code.evaluate(el=>{
    const view=el.cmView.view;
    const at=view.state.doc.toString().indexOf('Original.');
    view.dispatch({changes:{from:at,insert:'\ud83d'}});
    return view.state.doc.toString().charCodeAt(at);
  });
  assert.equal(written,0xd83d);
  await code.press('Control+s');
  await page.waitForFunction(()=>document.querySelector('.document-status-save').hidden &&
    (window.writes>0 || /Unicode|UTF-8/.test(document.querySelector('#status').textContent)));
  assert.equal(await page.evaluate(()=>disk),original);
  assert.equal(await page.evaluate(()=>window.writes),0);
  assert.ok(await page.locator('.tex-dirty').isVisible());
});
async function appendDraft(page,insert){
  await page.locator('.tex-code .cm-content').evaluate((el,insert)=>{
    const view=el.cmView.view;
    const at=view.state.doc.toString().indexOf('Original.');
    view.dispatch({changes:{from:at,insert}});
  },insert);
}
test('I02 valid emoji can be saved, and distinct POSIX casing stays distinct',async t=>{
  const page=await setup(t,['/Users/Lab/main.tex','/Users/Lab/MAIN.tex']);
  const before=await page.evaluate(()=>disk);
  await appendDraft(page,'😀');
  await page.evaluate(()=>{window.disk='Different target';});
  await (await openFileRibbon(page)).locator('[data-tool=saveAs]').click();
  await page.waitForFunction(()=>window.picked&&document.querySelector('.document-status-save').hidden);
  assert.equal(await page.evaluate(()=>disk),before.replace('Original.','😀Original.'));
});
test('I03 reopening the same file and choosing Save shows the revision just written',async t=>{
  const page=await setup(t,['/Users/Lab/main.tex','/Users/Lab/main.tex']);
  await appendDraft(page,'Revised ');
  await (await openFileRibbon(page)).locator('[data-tool=open]').click();
  await page.locator('.save-changes-dialog[open] [data-save-choice=save]').click();
  await page.waitForFunction(()=>window.writes===1&&!document.querySelector('.file-load-progress'));
  const disk=await page.evaluate(()=>window.disk);
  assert.ok(disk.includes('Revised Original.'));
  await page.locator('[data-source-mode=source]').click();
  assert.equal(await page.locator('.tex-code .cm-content').evaluate(el=>el.cmView.view.state.doc.toString()),disk);
});
test('autosave stops on external modification and retains the unsaved source',async t=>{
  const page=await setup(t,['/Users/Lab/main.tex','/Users/Lab/copy.tex'],{desktop:true});
  const toggle=page.locator('.desktop-autosave input');
  await toggle.check();
  await page.evaluate(()=>{window.disk='External.';});
  await appendDraft(page,'Unsaved ');
  await page.locator('[data-file-conflict=reload]').waitFor();
  assert.equal(await toggle.isChecked(),false);
  assert.equal(await page.evaluate(()=>window.disk),'External.');
  assert.ok((await page.locator('.tex-code .cm-content').innerText()).includes('Unsaved Original.'));
});
test('I01 project Save As rejects a copy to the same Windows file',async t=>{
  const page=await setup(t,['C:\\other\\main.tex','c:/PAPER/MAIN.TEX']);
  await page.evaluate(()=>{
    window.lineaeProject={open:async()=>({
      name:'paper',root:'C:\\paper',
      list:async()=>[{path:'main.tex',kind:'file'}],
      read:async()=>new TextEncoder().encode(window.disk),
    })};
  });
  await (await openFileRibbon(page)).locator('#project-open').click();
  await page.locator('.project-file[data-path="main.tex"]').waitFor();
  await page.evaluate(()=>{window.disk='External.';});
  await (await openFileRibbon(page)).locator('[data-tool=saveAs]').click();
  await page.waitForFunction(()=>window.picked&&document.querySelector('.document-status-save').hidden);
  assert.equal(await page.evaluate(()=>window.disk),'External.');
  assert.equal(await page.evaluate(()=>window.writes),0);
});
test('I02 real browser file stream cannot silently replace a lone low surrogate',async t=>{
  const page=await setup(t,['/Users/Lab/main.tex','/Users/Lab/copy.tex']);
  await page.evaluate(async()=>{
    const dir=await navigator.storage.getDirectory();
    const file=await dir.getFileHandle('browser.tex',{create:true});
    const writer=await file.createWritable();
    await writer.write(window.disk);
    await writer.close();
    window.showOpenFilePicker=async()=>[file];
    window.readBrowserDisk=async()=>(await file.getFile()).text();
  });
  await (await openFileRibbon(page)).locator('[data-tool=open]').click();
  await page.waitForFunction(()=>document.querySelector('.tex-filename')?.textContent==='browser.tex');
  await page.locator('[data-source-mode=source]').click();
  const code=page.locator('.tex-code .cm-content');
  await code.evaluate(el=>{
    const view=el.cmView.view;
    const at=view.state.doc.toString().indexOf('Original.');
    view.dispatch({changes:{from:at,insert:'😀'}});
    view.dispatch({changes:{from:at,to:at+1}});
  });
  assert.equal(await code.evaluate(el=>{
    const text=el.cmView.view.state.doc.toString();
    return text.charCodeAt(text.indexOf('Original.')-1);
  }),0xde00);
  await code.press('Control+s');
  await page.waitForFunction(()=>document.querySelector('.document-status-save').hidden&&
    /Saved|Unicode|UTF-8/.test(document.querySelector('#status').textContent));
  assert.equal(await page.evaluate(()=>readBrowserDisk()),await page.evaluate(()=>window.disk));
  assert.ok(await page.locator('.tex-dirty').isVisible());
});
test('I03 cancelling and discarding a same-file open preserve their original semantics',async t=>{
  const page=await setup(t,['/Users/Lab/main.tex','/Users/Lab/main.tex']);
  const disk=await page.evaluate(()=>window.disk);
  await appendDraft(page,'Revised ');
  for(const choice of ['cancel','discard']){
    await (await openFileRibbon(page)).locator('[data-tool=open]').click();
    await page.locator('.save-changes-dialog[open] [data-save-choice='+choice+']').click();
    await page.locator('.file-load-progress').waitFor({state:'detached'});
    await page.locator('[data-source-mode=source]').click();
    const draft=await page.locator('.tex-code .cm-content').evaluate(el=>el.cmView.view.state.doc.toString());
    assert.equal(draft,choice==='cancel'?disk.replace('Original.','Revised Original.'):disk);
    assert.equal(await page.evaluate(()=>window.writes),0);
  }
});
test('I03 real browser Save on reopen reads fresh bytes for the same handle and leaves a different target alone',async t=>{
  const page=await setup(t,['/Users/Lab/main.tex','/Users/Lab/copy.tex']);
  await page.evaluate(async()=>{
    const dir=await navigator.storage.getDirectory();
    for(const name of ['one.tex','two.tex']){
      const handle=await dir.getFileHandle(name,{create:true});
      const writer=await handle.createWritable();
      await writer.write(window.disk.replace('Original.',name==='one.tex'?'Original.':'Other.'));
      await writer.close();
    }
    window.target='one.tex';
    window.showOpenFilePicker=async()=>[await dir.getFileHandle(window.target)];
    window.readOne=async()=>(await (await dir.getFileHandle('one.tex')).getFile()).text();
  });
  await (await openFileRibbon(page)).locator('[data-tool=open]').click();
  await page.waitForFunction(()=>document.querySelector('.tex-filename')?.textContent==='one.tex');
  await page.locator('[data-source-mode=source]').click();
  for(const name of ['one.tex','two.tex']){
    await appendDraft(page,'New ');
    await page.evaluate(name=>{window.target=name;},name);
    await (await openFileRibbon(page)).locator('[data-tool=open]').click();
    await page.locator('.save-changes-dialog[open] [data-save-choice=save]').click();
    await page.locator('.file-load-progress').waitFor({state:'detached'});
    await page.locator('[data-source-mode=source]').click();
    const draft=await page.locator('.tex-code .cm-content').evaluate(el=>el.cmView.view.state.doc.toString());
    const disk=await page.evaluate(()=>readOne());
    if(name==='one.tex'){
      assert.match(disk,/New Original\./);
      assert.equal(draft,disk);
    }else{
      assert.match(disk,/New New Original\./);
      assert.match(draft,/Other\./);
    }
  }
});
