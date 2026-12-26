import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
const source=await readFile(new URL('../apps/desktop/src-tauri/src/bridge.js',import.meta.url),'utf8');
function bridge(invoke,api='lineaeProject'){const window={__TAURI_INTERNALS__:{invoke}};const Anchor=function(){};Anchor.prototype.click=()=>{};vm.runInNewContext(source,{window,HTMLAnchorElement:Anchor,DOMException,File,Uint8Array,TextEncoder,TextDecoder,console,crypto:globalThis.crypto});return api===null?window:window[api];}
test('native picker cancellation and failure propagate without fabricating a project',async()=>{
 await assert.rejects(bridge(async()=>null).open(),{name:'AbortError'});
 await assert.rejects(bridge(async()=>{throw new Error('dialog failed');}).open(),/dialog failed/);
});
test('native string rejections become visible Error messages for explorer feedback',async()=>{
 const api=bridge(async command=>{if(command==='open_project')return 'C:\\project';throw 'Access denied (os error 5)';});
 const adapter=await api.open();await assert.rejects(adapter.write('main.tex',new Uint8Array()),/Access denied/);
});
test('native bridge retains Chinese/space root and routes binary moves through scoped IPC',async()=>{
 const calls=[];
 const api=bridge(async(command,args)=>{calls.push({command,args});return command==='open_project'?'C:\\中文 项目':{entries:[],bytes:[0,255,13,10]};});
 const adapter=await api.open();assert.equal(adapter.root,'C:\\中文 项目');
  assert.deepEqual(Array.from(await adapter.read('image.png')),[0,255,13,10]);
  await adapter.create('main.tex',new Uint8Array([7,8]));
  assert.equal(calls.at(-1).args.operation,'create');assert.deepEqual(Array.from(calls.at(-1).args.bytes),[7,8]);
  await adapter.mkdir('sections');assert.equal(calls.at(-1).args.operation,'mkdir');
  await adapter.write('main.tex',new Uint8Array([1,2]),new Uint8Array([3,4]));
 assert.deepEqual(Array.from(calls.at(-1).args.expected),[3,4]);
 await adapter.move('章节/a.tex','章节/b.tex',new Uint8Array([5,6]));
 assert.equal(calls.at(-1).args.root,adapter.root);assert.equal(calls.at(-1).args.target,'章节/b.tex');
 assert.deepEqual(Array.from(calls.at(-1).args.expected),[5,6]);
  await adapter.remove('章节/b.tex',new Uint8Array([5,6]));
  assert.deepEqual(Array.from(calls.at(-1).args.expected),[5,6]);
  const removal=[{path:'章节',kind:'directory'},{path:'章节/a.tex',kind:'file',bytes:[1,2]}];
  await adapter.remove('章节',undefined,removal);
  assert.deepEqual(JSON.parse(new TextDecoder().decode(new Uint8Array(calls.at(-1).args.bytes))),removal);
});
test('native project owner starts and closes with the same workspace session',async()=>{
 const calls=[];
 const adapter=await bridge(async(command,args)=>{
  calls.push([command,args]);
  if(command==='open_project')return 'C:\\project';
 }).open();
 assert.equal(calls.length,1,'choosing a folder does not claim it before the editor accepts');
 await adapter.claimOwner();
 await adapter.releaseOwner();
 assert.deepEqual(calls.slice(1).map(([command,{root,session,open}])=>[command,root,session,open]),
  [['project_owner',adapter.root,adapter.session,true],['project_owner',adapter.root,adapter.session,false]]);
});

test('native bridge sends directory baseline manifests and preserves committed reconciliation warnings',async()=>{
 let request;
 const response={entries:[],bytes:[],reconciliationRequired:true,warning:'Directory changed during move'};
 const adapter=await bridge(async(command,args)=>{if(command==='open_project')return 'C:\\中文 项目';request=args;return response;}).open();
 const manifest=[{path:'章节',kind:'directory'},{path:'章节/a.tex',kind:'file',bytes:[65,13,10]},{path:'章节/empty',kind:'directory'}];
 const result=await adapter.move('章节','new 章节',undefined,manifest);
 assert.equal(request.operation,'move');assert.equal(request.path,'章节');assert.equal(request.target,'new 章节');
 assert.deepEqual(JSON.parse(new TextDecoder().decode(new Uint8Array(request.bytes))),manifest);
 assert.equal(request.expected,undefined);assert.equal(result.reconciliationRequired,true);assert.equal(result.warning,response.warning);
});

test('native file handles read current disk bytes and forward exact write preconditions',async()=>{
 const path='C:\\中文 项目\\稿件.tex',name='稿件.tex';
 const original='\ufeff正文\r\n',copy='C:\\中文 项目\\副本.tex';
 let current=original;
 const calls=[];
 const api=bridge(async(command,args)=>{
  calls.push({command,args});
  if(command==='open_tex')return {path,name,contents:original};
  if(command==='pick_save_tex')return copy;
  if(command==='read_tex'&&args.path===path)return {path,name,contents:current};
  if(command==='read_tex'&&args.path===copy)return null;
  if(command==='write_tex'&&args.path===path&&args.expected!==current)throw Error('File changed on disk');
  if(command==='write_tex'&&args.path===copy&&args.expectMissing)return;
  throw Error('Unexpected file command');
 },null);
 const [handle]=await api.showOpenFilePicker();
 assert.equal(handle.nativePath,path);
 assert.deepEqual(Buffer.from(await (await handle.getFile()).arrayBuffer()),Buffer.from(original));
 current='外部修改\r\n';
 assert.deepEqual(Buffer.from(await (await handle.getFile()).arrayBuffer()),Buffer.from(current));
 const draft=await handle.createWritable({expectedContents:original});
 await draft.write('我的草稿\r\n');
 await assert.rejects(draft.close(),/File changed on disk/);
 assert.equal(calls.at(-1).args.expected,original);
 const target=await api.showSaveFilePicker({suggestedName:'副本.tex'});
 assert.equal(await target.readVersion(),null);
 const writer=await target.createWritable({expectMissing:true});
 await writer.write(original);await writer.close();
 assert.equal(calls.at(-1).args.contents,original);
});

test('native Recent reopens the exact registered path and returns a writable file handle',async()=>{
  const path='C:\\文档\\新稿.tex',name='新稿.tex';
  const calls=[];
  const api=bridge(async(command,args)=>{
    calls.push({command,args});
    if(command==='open_recent_tex')return {path,name,contents:'latest'};
    if(command==='read_tex')return {path,name,contents:'after reopening'};
    throw Error(command);
  },null);
  const opened=await api.lineaeDesktop.openRecentDocument(path,true);
  assert.equal(opened.handle.nativePath,path);
  assert.equal(await opened.file.text(),'latest');
  assert.equal(await (await opened.handle.getFile()).text(),'after reopening');
  assert.deepEqual(calls.map(({command,args})=>[command,args.path,args.english]),[
    ['open_recent_tex',path,true],['read_tex',path,undefined],
  ]);
});

test('macOS measures the initial caption before editing and ignores older resize measurements',async()=>{
  const sizes=[],writes=[],listeners={};
  const window={__TAURI_INTERNALS__:{invoke(command){
    if(command==='macos_titlebar_height')return new Promise(resolve=>sizes.push(resolve));
    return Promise.resolve();
  }},addEventListener(name,fn){listeners[name]=fn;}};
  const document={documentElement:{style:{setProperty:(name,value)=>writes.push([name,value])}}};
  vm.runInNewContext(source,{window,document,navigator:{platform:'MacIntel'},HTMLAnchorElement:class{},console});
  const ready=window.lineaeDesktop.prepareTitlebar();
  assert.deepEqual(writes,[]);
  sizes.shift()(48);
  await ready;
  assert.deepEqual(writes,[['--desktop-titlebar-height','48px']]);
  await window.lineaeDesktop.setTitle('draft.tex',false);
  assert.equal(sizes.length,0,'Renaming leaves the initial caption in place');
  const fullscreen=listeners.resize();
  sizes.shift()(0);await fullscreen;
  assert.deepEqual(writes,[['--desktop-titlebar-height','48px']],
    'Full screen keeps the last caption height while AppKit owns the window buttons');
  const earlier=listeners.resize();
  const resized=listeners.resize();
  assert.equal(sizes.length,2);
  sizes[1](32);await resized;
  sizes[0](28);await earlier;
  assert.deepEqual(writes,[['--desktop-titlebar-height','48px'],['--desktop-titlebar-height','32px']]);
});

test('standalone images retain the selected document scope and binary contents',async()=>{
 const path='C:/paper/main.tex',names=['plot.JPG'];
 const api=bridge(async(command,args)=>{
  if(command==='open_tex')return {path,name:'main.tex',contents:''};
  assert.equal(command,'attach_sibling_images');
  assert.equal(args.path,path);
  assert.deepEqual(args.names,names);
  return args.english?[[names[0],[0,128,255]]]:[];
 },null);
 const [handle]=await api.showOpenFilePicker();
 const [[name,file]]=await handle.siblingImages(names,true);
 assert.equal(name,names[0]);
 assert.equal(file.type,'image/jpeg');
 assert.deepEqual([...new Uint8Array(await file.arrayBuffer())],[0,128,255]);
 assert.equal((await handle.siblingImages(names,false)).length,0);
});
