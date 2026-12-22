import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {randomUUID} from 'node:crypto';
import {hostProjects} from '../scripts/collab-projects.mjs';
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
  assert.equal((await send('a',{op:'snapshot'})).assets.length,2);
  await send('a',{op:'revoke',username:'b'});
  await send('b',{revision:164},403,true);
  time+=86400001;
  await send('a',{op:'snapshot'},403);
  await send('a',{join:true},403,true);
});
