const {openFileRibbon,revealToolbar,setIndentOnSave,createTreeEntry}=require('./workspace-ui-helpers.cjs');
const {chromium} = require('playwright');
const {createServer} = require('node:http');
const {readFile, mkdir, mkdtemp, writeFile, readdir, rename, stat} = require('node:fs/promises');
const {resolve, extname} = require('node:path');
const assert = require('node:assert/strict');
const root = resolve('apps/web');
const server = createServer(async(req,res) => {
  const path = resolve(root, '.' + new URL(req.url,'http://localhost').pathname.replace(/\/$/,'/index.html'));
  if (!path.startsWith(root + require('node:path').sep)) return res.writeHead(403).end();
  try { res.setHeader('Content-Type', {'.html':'text/html','.mjs':'text/javascript','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml'}[extname(path)] || 'application/octet-stream'); res.end(await readFile(path)); }
  catch { res.writeHead(404).end(); }
});
async function showFilePanel(page) {
  await openFileRibbon(page);
  await page.locator('#project-open').waitFor();
}
async function clickOpenProject(page) {
  await showFilePanel(page);
  await page.locator('#project-open').click();
  await page.locator('.project-file[aria-current=true]').waitFor({state:'attached'});
  await page.locator('[data-source-mode=source]').click();
}
(async () => {
  await new Promise(done => server.listen(0,'127.0.0.1',done));
  const browser = await chromium.launch({headless:true,executablePath:process.env.LINEAE_CHROMIUM_EXECUTABLE});
  try {
    const page = await browser.newPage({locale:'en-US',viewport:{width:1440,height:900}});
    const errors = []; page.on('pageerror',error => errors.push(error.message));
    await page.goto('http://127.0.0.1:'+server.address().port);
    await showFilePanel(page);
    // Only the native picker is substituted. All handles and disk operations below
    // are Chromium's real origin-private filesystem, not an in-memory adapter.
    await page.evaluate(async () => {
      const root = await navigator.storage.getDirectory();
      window.newProjectDirectory = await root.getDirectoryHandle('new-'+crypto.randomUUID(),{create:true});
      window.testDirectory = await root.getDirectoryHandle('phase1',{create:true});
      const put = async (dir,name,text) => { const h = await dir.getFileHandle(name,{create:true}); const w = await h.createWritable(); await w.write(text); await w.close(); };
      await put(testDirectory,'main.tex','\\documentclass{article}\r\n\\begin{document}\nMain text.\r\n\\end{document}\r\n');
      const section = await testDirectory.getDirectoryHandle('sections',{create:true});
      await put(section,'intro.tex','Child paragraph.\r\n');
      await put(testDirectory,'refs.bib','@book{key, title={中文}}\r\n');
      window.projectPickerTarget = newProjectDirectory;
      window.showDirectoryPicker = async () => projectPickerTarget;
    });
    assert.equal(await page.locator('#project-new').isVisible(),true,'File panel offers New/Open project when no project is open');
    await page.keyboard.press('Escape');
    await page.locator('#project-toggle').click();
    const emptyLayout=await page.evaluate(()=>{
      const tree=document.querySelector('.project-tree').getBoundingClientRect();
      const button=document.querySelector('#project-new-empty').getBoundingClientRect();
      return {visible:button.width>0,centered:Math.abs(button.left+button.width/2-(tree.left+tree.width/2))<1
        && Math.abs(button.top+button.height/2-(tree.top+tree.height/2))<1};
    });
    assert.deepEqual(emptyLayout,{visible:true,centered:true},'Empty file tree centers a New/Open project button');
    await page.locator('#project-toggle').click();
    await showFilePanel(page);
    await page.locator('#project-new').click();
    await page.waitForFunction(()=>document.querySelector('.tex-filename')?.textContent==='main.tex');
    assert.equal(await page.locator('#project-explorer #project-save, #project-explorer #project-close, #project-explorer .project-actions').count(),0,
      'The project sidebar has no duplicate Save all or Close project buttons');
    assert.equal(await page.locator('.file-ribbon #project-save').isVisible(),true,
      'Save all is in the Files ribbon while a project is open');
    assert.equal(await page.locator('.file-ribbon #project-save svg').count(),1,
      'Save all uses the same save icon as Save');
    assert.equal(await page.locator('.file-ribbon #project-close').isVisible(),true,
      'Close document remains available in the Files ribbon');
    assert.match(await page.evaluate(async()=>(await (await newProjectDirectory.getFileHandle('main.tex')).getFile()).text()),/\\documentclass(?:\[a4paper\])?\{article\}[\s\S]*\\begin\{document\}/);
    await page.locator('[data-source-mode="split"]').click();
    const splitPage=page.locator('.tex-preview .document-page');
    assert.equal(await splitPage.getAttribute('inert'),'','Split uses a read-only rich preview');
    assert.equal(await splitPage.evaluate(node=>getComputedStyle(node).pointerEvents),'none');
    assert.equal(await splitPage.evaluate(node=>getComputedStyle(node,'::before').cursor),'default');
    const blankLine=page.locator('.tex-code .cm-line').filter({hasText:/^$/}).first();await blankLine.click();await page.keyboard.insertText('Split source');
    await page.waitForFunction(()=>document.querySelector('.tex-preview .ProseMirror')?.textContent.includes('Split source'));
    await page.keyboard.press('ControlOrMeta+z');
    if(!await page.locator('#project-explorer').isVisible())await page.locator('#project-toggle').click();
    const treeBox=await page.locator('.project-tree').boundingBox();
    await page.locator('.project-tree').click({button:'right',position:{x:treeBox.width/2,y:treeBox.height-8}});
    const contextMenu=page.locator('#project-context-menu');
    await contextMenu.waitFor();
    assert.equal(await contextMenu.getByRole('menuitem',{name:/^(新建文件|New file)$/}).count(),1);
    assert.equal(await contextMenu.getByRole('menuitem',{name:/^(新建目录|New folder)$/}).count(),1);
    await contextMenu.getByRole('menuitem',{name:/^(新建文件|New file)$/}).click();
    await createTreeEntry(page,"context.tex");
    await page.locator('[data-path="context.tex"]').waitFor();
    await page.locator('[data-path="context.tex"]').click({button:'right'});
    assert.equal(await contextMenu.getByRole('menuitem',{name:/^(设为主文档|Set as main document)$/}).count(),1);
    assert.equal(await contextMenu.getByRole('menuitem',{name:/^(重新加载|Reload)$/}).count(),1);
    assert.equal(await contextMenu.getByRole('menuitem',{name:/^(删除|Delete)$/}).count(),1);
    await page.keyboard.press('Escape');
    await page.locator('.project-tree').click({button:'right',position:{x:treeBox.width/2,y:treeBox.height-8}});
    await contextMenu.getByRole('menuitem',{name:/^(新建目录|New folder)$/}).click();
    await createTreeEntry(page,"trash");
    const trash=page.locator('#project-explorer summary').filter({hasText:/^trash$/});await trash.waitFor();
    await trash.click({button:'right'});
    await contextMenu.getByRole('menuitem',{name:/^(新建文件|New file)$/}).click();
    await createTreeEntry(page,'inside.tex');
    await page.locator('[data-path="trash/inside.tex"]').waitFor();
    await trash.click({button:'right'});page.once('dialog',dialog=>dialog.accept());
    await contextMenu.getByRole('menuitem',{name:/^(删除目录|Delete folder)$/}).click();
    await page.waitForFunction(()=>![...document.querySelectorAll('#project-explorer summary')].some(node=>node.textContent==='trash'));
    assert.equal(await page.evaluate(async()=>{try{await newProjectDirectory.getDirectoryHandle('trash');return true;}catch{return false;}}),false);
    await page.waitForFunction(()=>document.querySelector('#project-explorer').getAttribute('aria-busy')==='false');
    await page.locator('[data-source-mode=source]').click();
    const draft=page.locator('.cm-content');
    await draft.click();await page.keyboard.press('ControlOrMeta+End');await page.keyboard.insertText('% Async close probe');
    const savedMain=()=>page.evaluate(async()=>(await (await newProjectDirectory.getFileHandle('main.tex')).getFile()).text());
    const beforeClose=await savedMain();
    const confirmation=page.locator('.save-changes-dialog[open]');
    await openFileRibbon(page); await page.locator('#project-close').click();
    await confirmation.locator('[data-save-choice=cancel]').click();
    await page.waitForFunction(()=>document.querySelector('#project-explorer').getAttribute('aria-busy')==='false');
    assert.equal(await page.locator('#project-explorer').isVisible(),true,'Cancelling the async close keeps the project open');
    assert.match(await draft.innerText(),/Async close probe/);
    assert.equal(await savedMain(),beforeClose);
    await openFileRibbon(page); await page.locator('#project-close').click();
    await confirmation.locator('[data-save-choice=discard]').click();
    await page.evaluate(()=>window.projectPickerTarget=window.testDirectory);
    await page.locator('#project-toggle').click();
    await page.locator('#project-new-empty').click();
    await page.waitForFunction(() => document.querySelector('.tex-filename')?.textContent.includes('main.tex'));
    assert.equal(await page.locator('[data-source-mode=split]').getAttribute('aria-pressed'),'false','Opening a project never activates Split');
    await page.locator('[data-source-mode=source]').click();
    await setIndentOnSave(page,false);
    assert.equal(await page.locator('#project-explorer').isVisible(), true);
    assert.equal(await page.locator('.document-status > :first-child').getAttribute('id'), 'project-toggle');
    await page.locator('[data-source-mode="body"]').click();
    assert.equal(await page.locator('.tex-workspace').isHidden(),true,'Project TeX files can use Document mode');
    const documentEditor=page.locator('.document-page .ProseMirror');
    await documentEditor.locator('p').last().click();await page.keyboard.press('End');await page.keyboard.insertText(' Body draft');
    if(!await page.locator('#project-explorer').isVisible())await page.locator('#project-toggle').click();
    const treeTop=await page.locator('#project-explorer').evaluate(panel=>panel.getBoundingClientRect().top);
    const ribbonBottom=await page.locator('.floating-toolbar').evaluate(toolbar=>toolbar.getBoundingClientRect().bottom);
    assert.ok(treeTop>ribbonBottom && treeTop-ribbonBottom<=16, 'The file tree sits just below the toolbar');
    const sections=page.locator('#project-explorer summary').filter({hasText:/^sections$/});
    if(!await sections.evaluate(node=>node.parentElement.open))await sections.click();
    await page.locator('[data-path="sections/intro.tex"]').click();
    assert.match(await documentEditor.innerText(),/Child paragraph/);
    assert.equal(await page.locator('.tex-workspace').isHidden(),true,'Document mode persists while switching project files');
    await page.locator('[data-path="main.tex"]').click();
    assert.match(await documentEditor.innerText(),/Body draft/);
    await documentEditor.click();await page.keyboard.press('ControlOrMeta+z');assert.doesNotMatch(await documentEditor.innerText(),/Body draft/);
    await page.keyboard.press('ControlOrMeta+y');assert.match(await documentEditor.innerText(),/Body draft/);
    await page.keyboard.press('ControlOrMeta+z');
    await page.locator('[data-source-mode="source"]').click();
    const code = page.locator('.cm-content');
    await code.click(); await page.keyboard.press('ControlOrMeta+End'); await page.keyboard.insertText('% 草稿');
    await page.locator('[data-path="sections/intro.tex"]').click();
    assert.match(await code.innerText(), /Child paragraph/);
    await page.locator('[data-source-mode="split"]').click();
    await page.locator('.tex-preview .ProseMirror').getByText('Child paragraph.').waitFor();
    const rich = page.locator('.tex-preview .ProseMirror');
    assert.equal(await rich.evaluate(node=>!!node.closest('[inert]')),true,'Split preview is read only');
    await page.locator('[data-source-mode="body"]').click();
    await page.locator('.ProseMirror').click();await page.keyboard.press('ControlOrMeta+End');await page.keyboard.insertText(' Rich edit');
    await page.locator('[data-source-mode="source"]').click();
    await page.waitForFunction(() => document.querySelector('.cm-content').textContent.includes('Rich edit'));
    await page.locator('[data-source-mode=source]').click();
    await page.waitForFunction(()=>!document.querySelector('.tex-workspace').hidden);
    await code.click(); await page.keyboard.press('ControlOrMeta+End'); await page.keyboard.insertText('Child draft');
    await page.locator('[data-path="main.tex"]').click();
    assert.match(await code.innerText(), /草稿/);
    await code.focus();
    await page.keyboard.press('ControlOrMeta+s');
    await page.waitForFunction(() => document.querySelector('#project-explorer > [role=status]').textContent.includes('Saved'));
    const onDisk=await page.evaluate(async()=>{
      const sections=await testDirectory.getDirectoryHandle('sections');
      return Promise.all([testDirectory.getFileHandle('main.tex'),sections.getFileHandle('intro.tex')]
        .map(async handle=>(await (await handle).getFile()).text()));
    });
    assert.match(onDisk[0],/草稿/);
    assert.doesNotMatch(onDisk[1],/Child draft/);
    await openFileRibbon(page);
    const archive=page.waitForEvent('download');
    await page.locator('#download').click();
    const exported=await readFile(await (await archive).path());
    assert.equal(exported.readUInt32LE(0),0x04034b50);
    assert.ok(exported.includes(Buffer.from('sections/intro.tex'))&&exported.includes(Buffer.from('Child draft')));
    assert.equal(await page.evaluate(async()=>{
      const sections=await testDirectory.getDirectoryHandle('sections');
      return (await (await sections.getFileHandle('intro.tex')).getFile()).text();
    }),onDisk[1],'Explicit ZIP export includes the draft without writing it to disk');
    await openFileRibbon(page); await page.locator('#project-save').click();
    await page.waitForFunction(() => document.querySelector('#project-explorer > [role=status]').textContent.includes('Saved'));
    const disk = await page.evaluate(async () => (await (await testDirectory.getFileHandle('main.tex')).getFile()).text());
    assert.equal(disk, '\\documentclass{article}\r\n\\begin{document}\nMain text.\r\n\\end{document}\r\n% 草稿');
    const introDisk = await page.evaluate(async () => {
      const sections=await testDirectory.getDirectoryHandle('sections');
      const handle=await sections.getFileHandle('intro.tex');
      return (await handle.getFile()).text();
    });
    assert.match(introDisk,/Child draft/,'Save all writes the remaining project drafts');
    await setIndentOnSave(page,true);
    await openFileRibbon(page); await page.locator('#project-save').click();
    // Wait for the save transaction to close its writable stream before taking
    // an OPFS File snapshot. Polling disk contents during commit can invalidate
    // that snapshot on Windows Chromium and produce NotReadableError.
    await page.waitForFunction(() => document.querySelector('#project-explorer').getAttribute('aria-busy')==='false'
      && document.querySelector('#project-explorer > [role=status]').textContent.includes('Saved'));
    assert.equal(await page.evaluate(async()=> (await (await testDirectory.getFileHandle('main.tex')).getFile()).text()),disk.replace('Main text.','  Main text.'));
    assert.equal(await page.locator('[data-source-mode=split]').getAttribute('aria-pressed'),'false','Opening a project never activates Split');
    await page.locator('[data-source-mode=source]').click();
    await setIndentOnSave(page,false);
    await page.evaluate(async () => { const w = await (await testDirectory.getFileHandle('main.tex')).createWritable(); await w.write('external'); await w.close(); });
    await code.click(); await page.keyboard.press('ControlOrMeta+End'); await page.keyboard.insertText(' conflict draft');
    await openFileRibbon(page); await page.locator('#project-save').click();
    await page.waitForFunction(() => document.querySelector('#project-explorer > [role=status]').textContent.includes('changed on disk'));
    assert.equal(await page.evaluate(async () => (await (await testDirectory.getFileHandle('main.tex')).getFile()).text()), 'external');
    await page.locator('[data-path="sections/intro.tex"]').click();
    assert.match(await code.innerText(), /Child draft/);
    await openFileRibbon(page); await page.locator('#project-save').click();
    await mkdir('test-results/phase1',{recursive:true});
    await page.screenshot({path:'test-results/phase1/split-desktop.png'});
    for (const width of [900,600,390]) {
      await page.setViewportSize({width,height:800});
      await page.screenshot({path:`test-results/phase1/split-${width}.png`});
      const boxes = await page.evaluate(() => ({tree:document.querySelector('#project-explorer').getBoundingClientRect().right, editor:document.querySelector('.tex-workspace').getBoundingClientRect().left}));
      assert.ok(boxes.editor >= boxes.tree);
    }
    await page.setViewportSize({width:1440,height:900});
    await page.locator('#project-toggle').click();
    assert.equal(await page.locator('#project-explorer').isVisible(), false);
    await page.locator('#project-toggle').click();
    const openTreeBox=await page.locator('.project-tree').boundingBox();
    await page.locator('.project-tree').click({button:'right',position:{x:openTreeBox.width/2,y:openTreeBox.height-8}});
    await contextMenu.getByRole('menuitem',{name:/^(新建文件|New file)$/}).click();
    await createTreeEntry(page,"new.tex");
    await page.locator('[data-path="new.tex"]').waitFor();
    await page.locator('[data-path="new.tex"]').click({button:'right'});
    page.once('dialog',dialog => dialog.dismiss());
    await contextMenu.getByRole('menuitem',{name:/^(删除|Delete)$/}).click();
    assert.equal(await page.locator('[data-path="new.tex"]').count(),1);
    await page.locator('[data-path="new.tex"]').click({button:'right'});
    page.once('dialog',dialog => dialog.accept());
    await contextMenu.getByRole('menuitem',{name:/^(删除|Delete)$/}).click();
    await page.waitForFunction(() => !document.querySelector('[data-path="new.tex"]'));
    assert.equal(await page.evaluate(async () => {try {await testDirectory.getFileHandle('new.tex');return true;}catch{return false;}}),false);
    await page.locator('[data-path="refs.bib"]').click();
    assert.match(await code.innerText(), /@book/);
    await code.click(); await page.keyboard.press('ControlOrMeta+End'); await page.keyboard.insertText('% bib edit');
    await openFileRibbon(page); await page.locator('#project-save').click();
    await page.waitForFunction(() => document.querySelector('#project-explorer > [role=status]').textContent.includes('Saved'));
    assert.match(await page.evaluate(async () => (await (await testDirectory.getFileHandle('refs.bib')).getFile()).text()), /bib edit/);
    assert.match(await page.locator('#project-explorer > [role=status]').textContent(), /drafts were retained.*main\.tex/);
    assert.equal(await page.evaluate(async () => (await (await testDirectory.getFileHandle('main.tex')).getFile()).text()),'external');
    await openFileRibbon(page); await page.locator('#project-close').click();
    await confirmation.locator('[data-save-choice=discard]').click();
    await clickOpenProject(page);
    await page.waitForFunction(() => document.querySelector('.cm-content').textContent.includes('external'));
    assert.equal(await page.locator('#project-explorer').isVisible(), true,'Reopening also reveals the file tree');
    assert.deepEqual(errors, []);
    // Native IPC contract backed by real Windows files; this does not test Rust
    // compilation or the native dialog itself.
    const diskRoot=await mkdtemp(resolve('test-results/phase1/native-中文 '));
    await mkdir(resolve(diskRoot,'sections'));
    await mkdir(resolve(diskRoot,'destination'));
    await writeFile(resolve(diskRoot,'paper.tex'),'\\documentclass{article}\n\\begin{document}\nPaper.\\input{sections/method}\n\\end{document}\n');
    await writeFile(resolve(diskRoot,'sections/method.tex'),'Method.\r\n');
    const checkpointStore=new Map();
    const skipped=new Set();
    let projectMetadata={files:{}};
    const information=resolve(diskRoot,'.lineae');
    const ownerPath=resolve(information,'~$Lineae.lock');
    const currentState=resolve(information,'project.json');
    async function writeCurrentState() {
      await mkdir(information,{recursive:true});
      const drafts=Object.fromEntries([...checkpointStore].map(([id,raw])=>[id,raw.toString()]));
      await writeFile(currentState,JSON.stringify({metadata:projectMetadata,drafts,skipped:[...skipped]}));
    }
    let ownerSession=null;
    await page.exposeFunction('nativeOwnerClosed',()=>ownerSession===null);
    await page.exposeFunction('nativeInvoke',async(command,args={})=>{
      if(command==='open_project')return diskRoot;
      if(command==='set_document_title')return;
      if(command==='project_owner'){
        assert.equal(args.root,diskRoot);
        if(args.open){
          ownerSession=args.session;
          await mkdir(information,{recursive:true});
          await writeFile(ownerPath,'Lineae owner\n');
        }else if(ownerSession===args.session){
          await require('node:fs/promises').unlink(ownerPath);
          ownerSession=null;
        }
        return;
      }
      assert.equal(command,'project_operation');assert.equal(args.root,diskRoot);
      const target=path=>{const result=resolve(diskRoot,path);assert.ok(result.startsWith(diskRoot+require('node:path').sep));return result;};
      if(args.operation==='checkpoint'){
        const state=JSON.parse(Buffer.from(args.bytes));
        const {drafts,...metadata}=state;
        if(drafts.length)checkpointStore.set(args.target,Buffer.from(args.bytes));else checkpointStore.delete(args.target);
        projectMetadata=metadata;
        await writeCurrentState();
        return {};
      }
      if(args.operation==='load_state'){
        const versions=[...checkpointStore].map(([id,raw])=>({id,drafts:JSON.parse(raw).drafts,expected:Array.from(raw),skipped:skipped.has(id)}));
        return {bytes:Array.from(Buffer.from(JSON.stringify({...projectMetadata,drafts:[],recoveryVersions:versions})))};
      }
      if(args.operation==='ack_checkpoint'||args.operation==='skip_checkpoint'){
        assert.deepEqual(Array.from(checkpointStore.get(args.target)),args.expected);
        if(args.operation==='skip_checkpoint')skipped.add(args.target);
        else {checkpointStore.delete(args.target);skipped.delete(args.target);}
        await writeCurrentState();
        return {};
      }
      if(args.operation==='list'){
        const entries=[];
        async function visit(path=''){for(const entry of await readdir(resolve(diskRoot,path),{withFileTypes:true})){if(entry.name==='.lineae'||entry.name.startsWith('.lineae-'))continue;const name=path?path+'/'+entry.name:entry.name;entries.push({path:name,kind:entry.isDirectory()?'directory':'file'});if(entry.isDirectory())await visit(name);}}
        await visit();return {entries,bytes:[]};
      }
      if(args.operation==='read')return {bytes:Array.from(await readFile(target(args.path)))};
      if(args.operation==='write'){await writeFile(target(args.path),Uint8Array.from(args.bytes));return {};}
      if(args.operation==='move'){
        await assert.rejects(stat(target(args.target)),{code:'ENOENT'});
        await rename(target(args.path),target(args.target));return {};
      }
      throw new Error('Unexpected operation '+args.operation);
    });
    await page.evaluate(()=>{window.__TAURI_INTERNALS__={invoke:window.nativeInvoke};});
    await page.addScriptTag({content:await readFile('apps/desktop/src-tauri/src/bridge.js','utf8')});
    await clickOpenProject(page);
    await page.waitForFunction(()=>document.querySelector('.tex-filename')?.textContent.includes('paper.tex'));
    if(!await page.locator('#project-explorer').isVisible())await page.locator('#project-toggle').click();
    await page.locator('#project-explorer summary').filter({hasText:'sections'}).click();
    await page.locator('[data-path="sections/method.tex"]').click();
    await code.click();await page.keyboard.press('ControlOrMeta+End');await page.keyboard.insertText('Unsaved 中文');
    page.once('dialog',dialog=>dialog.accept('sections/renamed.tex'));
    await page.locator('[data-path="sections/method.tex"]').click({button:'right'});
    await contextMenu.getByRole('menuitem',{name:/^(重命名|Rename)$/}).click();
    await page.locator('[data-path="sections/renamed.tex"]').waitFor();
    assert.match(await code.innerText(),/Unsaved 中文/);
    page.once('dialog',dialog=>dialog.accept('destination/moved.tex'));
    await page.locator('[data-path="sections/renamed.tex"]').click({button:'right'});
    await contextMenu.getByRole('menuitem',{name:/^(移动|Move)$/}).click();
    await page.waitForFunction(()=>document.querySelector('.tex-filename')?.textContent.includes('destination/moved.tex'));
    await openFileRibbon(page); await page.locator('#project-save').click();
    await page.waitForFunction(()=>document.querySelector('#project-explorer > [role=status]').textContent.includes('Saved'));
    assert.equal(await readFile(resolve(diskRoot,'destination/moved.tex'),'utf8'),'Method.\r\nUnsaved 中文');
    await page.locator('[data-path="paper.tex"]').click();
    assert.match(await code.innerText(),/\\input\{destination\/moved\}/);
    await openFileRibbon(page); await page.locator('#project-save').click();
    await page.waitForFunction(()=>document.querySelector('#project-explorer > [role=status]').textContent.includes('Saved'));
    assert.match(await readFile(resolve(diskRoot,'paper.tex'),'utf8'),/\\input\{destination\/moved\}/);
    await assert.rejects(readFile(resolve(diskRoot,'sections/method.tex')),{code:'ENOENT'});
    const destination=page.locator('#project-explorer summary').filter({hasText:/^destination$/});
    if(!await destination.evaluate(node=>node.parentElement.open))await destination.click();
    page.once('dialog',dialog=>dialog.accept('destination/final.tex'));
    await page.locator('[data-path="destination/moved.tex"]').click({button:'right'});
    await contextMenu.getByRole('menuitem',{name:/^(移动|Move)$/}).click();
    await page.locator('[data-path="destination/final.tex"]').waitFor();
    assert.match(await code.innerText(),/\\input\{destination\/final\}/,'Active source session receives path rewrites');
    await page.waitForFunction(()=>document.activeElement?.closest('.cm-content'),'Source editor retains keyboard focus after moving a referenced file');
    await page.keyboard.press('ControlOrMeta+z');assert.match(await code.innerText(),/\\input\{destination\/moved\}/);
    await page.keyboard.press('ControlOrMeta+y');await page.waitForFunction(()=>document.querySelector('.cm-content')?.textContent.includes('destination/final'),null,{timeout:4000});assert.match(await code.innerText(),/\\input\{destination\/final\}/);
    await openFileRibbon(page); await page.locator('#project-save').click();
    await page.waitForFunction(()=>document.querySelector('#project-explorer > [role=status]').textContent.includes('Saved'));
    assert.match(await readFile(resolve(diskRoot,'paper.tex'),'utf8'),/\\input\{destination\/final\}/);
    await page.locator('[data-path="destination/final.tex"]').click();
    await code.click();await page.keyboard.press('ControlOrMeta+End');await page.keyboard.insertText(' Recovered draft');
    await page.waitForFunction(async root=>{
      const result=await window.nativeInvoke('project_operation',{root,operation:'load_state'});
      return JSON.stringify(JSON.parse(new TextDecoder().decode(new Uint8Array(result.bytes))).recoveryVersions).includes('Recovered draft');
    },diskRoot);
    assert.equal(await page.evaluate(root=>Object.keys(localStorage).some(key=>key.startsWith('lineae:project-')&&key.includes(root)),diskRoot),false);
    await writeFile(resolve(diskRoot,'destination/final.tex'),'external after interruption');
    page.once('dialog',dialog=>dialog.accept());
    await page.reload();await showFilePanel(page);
    await page.evaluate(()=>{window.__TAURI_INTERNALS__={invoke:window.nativeInvoke};});
    await page.addScriptTag({content:await readFile('apps/desktop/src-tauri/src/bridge.js','utf8')});
    page.once('dialog',dialog=>dialog.accept());
    await clickOpenProject(page);
    await page.waitForFunction(()=>document.querySelector('.tex-filename')?.textContent.includes('paper.tex'));
    if(!await page.locator('#project-explorer').isVisible())await page.locator('#project-toggle').click();
    await page.locator('#project-explorer summary').filter({hasText:'destination'}).click();
    await page.locator('[data-path="destination/final.tex"]').click();
    assert.match(await code.innerText(),/Recovered draft/);
    await openFileRibbon(page); await page.locator('#project-save').click();
    await page.waitForFunction(()=>document.querySelector('#project-explorer > [role=status]').textContent.includes('changed on disk'));
    assert.equal(await readFile(resolve(diskRoot,'destination/final.tex'),'utf8'),'external after interruption');
    assert.deepEqual((await readdir(diskRoot)).filter(name=>name.startsWith('~$')||name.startsWith('.lineae')),['.lineae']);
    assert.deepEqual((await readdir(information)).sort(),['project.json','~$Lineae.lock']);
    await openFileRibbon(page); await page.locator('#project-close').click();
    await confirmation.locator('[data-save-choice=discard]').click();
    await page.waitForFunction(()=>window.nativeOwnerClosed());
    await assert.rejects(stat(ownerPath),{code:'ENOENT'});
    assert.deepEqual(await readdir(information),['project.json']);
    assert.deepEqual(JSON.parse(await readFile(currentState,'utf8')).drafts,{});
    console.log('PASS: only current project information remains after releasing the owner file');
    console.log('PASS: draft checkpoint survives fresh page instance, restore confirmation and external-change conflict protection');
    console.log('PASS: native bridge contract + real Windows disk UI rename/move, no-main.tex detection, unsaved draft retention, save at moved path');
    console.log('PASS: native OPFS project lifecycle, hidden tree, toggle placement, drafts, Split, byte-exact mixed EOL save, conflict protection, reopen, four viewport layouts');
  } finally { await browser.close(); server.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; server.close(); });
