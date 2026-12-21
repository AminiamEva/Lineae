import assert from 'node:assert/strict';
import test from 'node:test';
import {rememberDocument,recentDocuments,resolveRecentDocument} from '../apps/web/src/ui/recent-documents.mjs';

test('recent files retain identity, read fresh contents and require access',async()=>{
  const storage=new Map();
  globalThis.localStorage={getItem:key=>storage.get(key),setItem:(key,value)=>storage.set(key,value)};
  let contents='first',permission='granted';
  const handle={
    name:'main.tex',nativePath:'/papers/main.tex',
    requestPermission:async()=>permission,getFile:async()=>new File([contents],'main.tex'),
  };
  rememberDocument(handle.name,handle);
  rememberDocument(handle.name,{...handle,nativePath:'/notes/main.tex'});
  rememberDocument(handle.name,handle);
  const rows=recentDocuments();
  assert.deepEqual(rows.map(row=>row.path),['/papers/main.tex','/notes/main.tex']);
  contents='updated on disk';
  assert.equal(await (await resolveRecentDocument(rows[0])).file.text(),contents);
  rememberDocument('changed.tex',null,'hash:first');
  rememberDocument('changed.tex',null,'hash:updated','hash:first');
  assert.equal(recentDocuments().filter(row=>row.name==='changed.tex').length,1);
  permission='denied';
  await assert.rejects(resolveRecentDocument(rows[0]));
  const fresh=await import('../apps/web/src/ui/recent-documents.mjs?restart');
  const opened=[];
  let pickers=0;
  globalThis.window={showOpenFilePicker:async()=>{pickers++;},lineaeDesktop:{
    async openRecentDocument(path){
      opened.push(path);
      if(path!==handle.nativePath)throw new Error('File moved');
      return {handle,file:await handle.getFile()};
    },
  }};
  assert.equal(await (await fresh.resolveRecentDocument(rows[0])).file.text(),contents);
  await assert.rejects(fresh.resolveRecentDocument(rows[1]),/File moved/);
  assert.deepEqual(opened,['/papers/main.tex','/notes/main.tex']);
  assert.equal(pickers,0,'Recent never substitutes a file picked by the user');
  delete window.lineaeDesktop;
  await assert.rejects(fresh.resolveRecentDocument(rows[0]));
  assert.equal(pickers,0);
});
