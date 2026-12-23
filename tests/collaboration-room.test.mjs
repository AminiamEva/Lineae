import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {mkdtemp,rm,readdir,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {ChangeSet} from '@codemirror/state';
import {createRoom} from '../scripts/collab-room.mjs';
import {roomAccounts} from '../scripts/collab-accounts.mjs';

test('the public editor cannot host account rooms',()=>{
  assert.throws(()=>roomAccounts('https://lineae.aminiam.com'),/private test server/);
});

test('account rooms check writes, history and delayed reads after logout',async t=>{
  const request=globalThis.fetch;
  const server=createServer((req,res)=>room.handle(req,res)).listen(0,'127.0.0.1');
  t.after(()=>{server.close();server.closeAllConnections();});
  await once(server,'listening');
  const origin='http://127.0.0.1:'+server.address().port;
  const room=await createRoom(null,null,'apps/web',roomAccounts(origin));
  assert.equal(room.fragment,'');
  const a='Bearer '+'a'.repeat(32),b='Bearer '+'b'.repeat(32);
  const users=new Set([a,b]);
  let seen;
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    assert.ok(url.endsWith('/account/me'));
    const allowed=users.has(options.headers.Authorization);
    seen?.();
    return Response.json(allowed?{user:{id:'1'}}:{},{status:allowed?200:401});
  });
  const send=(authorization,data)=>request(origin,{method:'POST',headers:{origin,authorization},body:JSON.stringify(data)});
  assert.equal((await send('Bearer '+'c'.repeat(64),{join:true})).status,401);
  const {source}=await (await send(a,{join:true})).json();
  const checked=new Promise(resolve=>seen=resolve);
  const waiting=send(a,{version:0});
  await checked;
  users.delete(a);
  const edit={version:0,id:randomUUID(),change:ChangeSet.of({from:0,insert:'%'},source.length).toJSON()};
  for(const action of [edit,{history:true},{revision:0},{restore:0,version:1}])
    assert.equal((await send(a,action)).status,401);
  assert.ok((await (await send(b,edit)).json()).accepted);
  assert.equal((await waiting).status,401);
});

test('durable edits survive lost acknowledgements, compaction and a storage failure',async t=>{
  const folder=await mkdtemp(join(tmpdir(),'lineae-restart-'));
  let room=await createRoom(null,folder);
  const server=createServer((req,res)=>room.handle(req,res)).listen(0,'127.0.0.1');
  t.after(async()=>{
    server.close();
    await rm(folder,{recursive:true,force:true});
  });
  await once(server,'listening');
  const origin='http://127.0.0.1:'+server.address().port;
  const authorization='Bearer '+room.fragment.split('=')[1];
  const send=async(data,status=200)=>{
    const response=await fetch(origin,{method:'POST',headers:{origin,authorization},body:JSON.stringify(data)});
    assert.equal(response.status,status);
    if(status===200)return response.json();
  };
  const initial=await send({join:true});
  assert.equal(initial.durable,true);
  let text=initial.source;
  const next=version=>({version,id:randomUUID(),change:ChangeSet.of({from:text.indexOf('Hello'),insert:'X'},text.length).toJSON()});
  const first=next(0);
  await send(first);
  text=text.replace('Hello','XHello');
  room=await createRoom(null,folder);
  assert.deepEqual(await send(first),{accepted:true,version:1});
  await send({...first,change:[1]},409);
  assert.equal((await send({join:true})).source,text);
  await send({version:0,restore:0,id:randomUUID()},409);
  await send({version:1,restore:0,id:randomUUID()});
  text=initial.source;
  for(let i=2;i<265;i++){
    assert.equal((await send(next(i))).version,i+1);
    text=text.replace('Hello','XHello');
  }
  assert.ok((await readdir(folder)).length<256);
  room=await createRoom(null,folder);
  const after=await send({join:true});
  assert.equal(after.source,text);
  assert.equal(after.version,265);
  await send({version:0},409);
  assert.equal((await send({revision:263})).source,text.replace('XX',''));
  // A different process already owns this path. Never overwrite or acknowledge.
  await writeFile(join(folder,'0000000000000266.json'),'occupied',{flag:'wx'});
  await send(next(265),507);
  assert.deepEqual(await send({join:true}),after);
});
