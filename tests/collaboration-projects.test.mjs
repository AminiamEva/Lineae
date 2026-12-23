import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {randomUUID} from 'node:crypto';
import {hostProjects} from '../scripts/collab-projects.mjs';
import {hostWriter} from '../apps/web/src/editor/host-directory.mjs';
import {ChangeSet} from '@codemirror/state';

test('private project, assets, cursors, bounded history, restart and expiry',async t=>{
  const folder=await mkdtemp(join(tmpdir(),'lineae-project-'));
  let room,time=Date.now();
  const server=createServer((req,res)=>room.handle(req,res,req.url)).listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(async()=>{
    server.close();server.closeAllConnections();room?.close();
    await rm(folder,{recursive:true,force:true});
  });
  const host='127.0.0.1:'+server.address().port,origin='http://'+host;
  const user=name=>({id:name,username:name});
  const start=()=>hostProjects(folder,'apps/web',{origin,host,
    check:req=>user(req.headers.authorization),resolve:(_,name)=>user(name)},()=>time);
  room=await start();
  let project,file;
  async function send(authorization,data,status=200,edit=false){
    const headers={origin,authorization};
    if(edit)Object.assign(headers,{'X-Lineae-Project':project,'X-Lineae-File':file});
    const res=await fetch(origin+(edit?'/collab':'/projects'),{method:'POST',headers,body:JSON.stringify({project,...data})});
    assert.equal(res.status,status);
    if(res.ok)return res.json();
  }
  const main='文稿.tex',path='fig/图片.png',base64='AAEC/w==';
  const info=await send('a',{op:'create',main,files:[{path:main,source:'A'},{path,base64},
    {path:'two.tex',source:'X\r\nY',bom:true}],username:'b',role:'viewer'});
  project=info.id;
  file=info.files.find(f=>f.path===main).id;
  assert.equal((await send('x',{op:'list'})).projects.length,1);
  await send('x',{join:true},403,true);
  await send('x',{op:'asset',path},403);
  assert.equal((await send('b',{op:'asset',path})).base64,base64);
  await send('b',{op:'upload',path:'bad',base64},403);
  await send('b',{op:'invite',username:'c',role:'editor'},403);
  const change=i=>({id:randomUUID(),version:i,change:ChangeSet.of({from:0,insert:'a'},i+1).toJSON()});
  await send('b',change(0),403,true);
  const read={version:0,client:randomUUID(),cursor:{mode:'source',anchor:1,head:0}};
  await send('a',read,200,true);
  const peer=await send('b',{...read,client:randomUUID()},200,true);
  assert.deepEqual(peer.assets,[path]);
  assert.equal(peer.peers[0].username,'a');
  await send('a',{op:'invite',username:'b',role:'editor'});
  await send('b',{op:'upload',path:'extra.png',base64});
  await send('b',{op:'upload',path:'../file',base64},400);
  for(let i=0;i<150;i++)await send('b',change(i),200,true);
  const history=async()=>(await send('a',{history:true},200,true)).entries;
  assert.deepEqual((await history()).map(x=>x.version),[150,0]);
  for(let i=150;i<164;i++){
    time+=600001;
    await send('a',change(i),200,true);
  }
  assert.equal((await history()).length,13);
  room.close();
  room=await start();
  assert.equal((await send('a',{join:true},200,true)).source,'a'.repeat(164)+'A');
  const initial=await send('a',{op:'snapshot'});
  assert.equal(initial.assets.length,2);
  await send('b',{op:'snapshot'},403);
  const mainId=file;
  const owner=await send('a',{...read,version:164},200,true);
  const waiting=send('a',{...read,version:164,sequence:owner.sequence},200,true);
  file=info.files.find(f=>f.path==='two.tex').id;
  await send('b',{version:0,id:randomUUID(),change:ChangeSet.of({from:1,insert:'!'},3).toJSON()},200,true);
  assert.equal((await waiting).tick,initial.tick+1);
  await send('a',{op:'end',saved:initial.tick},409);
  const delta=await send('a',{op:'snapshot',versions:{[mainId]:164},assets:initial.assets.map(a=>a.path)});
  assert.deepEqual(delta.assets,[]);
  assert.equal(delta.files.find(f=>f.id===mainId).source,undefined);
  assert.equal(delta.files.find(f=>f.id===file).source,'X!\r\nY');
  file=mainId;
  await send('a',{op:'revoke',username:'b'});
  await send('b',{revision:164},403,true);
  time+=86400001;
  await send('a',{op:'snapshot'},403);
  await send('a',{join:true},403,true);
});

test('host serializes edits during a write, preserves original bytes and refuses external changes',async()=>{
  const bytes=s=>new TextEncoder().encode(s);
  const original=bytes('original');
  let current=original,writes=0;
  const adapter={
    async read(){return current;},
    async write(path,data,expected){
      assert.deepEqual(current,expected);
      if(++writes===1)writer.update(2);
      current=data;
    },
  };
  const directory={adapter,baseline:new Map([['main.tex',original]])};
  const writer=hostWriter(directory,'test',async()=>{
    const tick=writes+1;
    return {tick,assets:[],files:[{id:'main',path:'main.tex',source:tick+'\r\n',bom:true,version:tick}]};
  },assert.fail);
  writer.update(1);
  assert.equal(await writer.flush(),2);
  assert.deepEqual(current,bytes('\uFEFF2\r\n'));
  assert.equal(writer.dirty,false);
  current=bytes('external edit');
  writer.update(3);
  await assert.rejects(writer.flush(),/changed on disk/);
  assert.equal(writer.dirty,true);
  assert.deepEqual(current,bytes('external edit'));
  writer.close();
});
