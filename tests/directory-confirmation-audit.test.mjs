import test from 'node:test';
import assert from 'node:assert/strict';
import {removeDirectoryWithNotice} from '../apps/web/src/project/mutation-presentation.js';

for(const approved of [false,true]){
  test('directory deletion waits for the desktop decision '+approved,async()=>{
    const files=new Map([['child/draft.tex',{id:1,path:'child/draft.tex',dirty:true,revision:1}]]);
    const expanded=new Set(['child','child/folder','other']);
    const calls=[];
    const project={files,directories:['child','child/folder'],mainFileId:2,activeFileId:2,
      async removeDirectory(path){calls.push(path);return {retained:[]}}};
    let decide;
    const decision=new Promise(resolve=>{decide=resolve});
    const result=removeDirectoryWithNotice({project,path:'child',expanded,sessions:{ensureIdle(){}},
      confirm:()=>decision});
    await Promise.resolve();
    const before=[...calls];
    decide(approved);
    await result;
    assert.deepEqual(before,[],'no removal while the native dialog is open');
    assert.deepEqual(calls,approved?['child']:[]);
    assert.deepEqual([...expanded],approved?['other']:['child','child/folder','other']);
  });
}
test('a draft changed during confirmation cannot be deleted by the old decision',async()=>{
  const file={id:1,path:'child/draft.tex',revision:1};
  const files=new Map([[file.path,file]]);
  const project={files,directories:['child'],mainFileId:2,activeFileId:2,
    async removeDirectory(){assert.fail('stale deletion');}};
  const expanded=new Set(['child']);
  const result=removeDirectoryWithNotice({project,path:'child',expanded,sessions:{ensureIdle(){}},
    confirm:async()=>{file.revision++;return true;}});
  await assert.rejects(result,/changed|更改/);
  assert.equal(expanded.has('child'),true);
});
