// One editor room per loopback server. Only a fully published revision
// may be acknowledged or used as the basis of the next change.
import {randomBytes} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {basename,resolve} from 'node:path';
import {ChangeSet, Text} from '@codemirror/state';
import {openStorage} from './collab-storage.mjs';

const limit = 2 * 1024 * 1024;
const key = () => randomBytes(32).toString('hex');

async function seed(path) {
  const source = path ? new TextDecoder('utf-8', {fatal:true, ignoreBOM:true}).decode(await readFile(path))
    : '\\documentclass{article}\n\\begin{document}\nHello Lineae.\n\\end{document}\n';
  const endings = new Set(source.match(/\r\n?|\n/g));
  if (endings.size > 1 || endings.has('\r') || source.length > limit || source.includes('\0'))
    throw Error('Use a UTF-8 .tex document with uniform LF or CRLF endings, at most 2 Mi characters.');
  return {version:0,time:Date.now(),snapshot:{token:key(),input:path?resolve(path):null,
    name:path?basename(path):'shared.tex',eol:endings.has('\r\n')?'\r\n':'\n',source}};
}

export async function createRoom(path, directory, root='apps/web', accounts, projectFile) {
  const storage = projectFile ?? (directory && openStorage(directory,root));
  const log = [], readers = new Set();
  const cursors=new Map();
  let sequence=0;
  function notify(){
    sequence++;
    for(const wake of readers)wake();
  }
  let doc, version, meta, first, checkpoint, bytes=0;
  function publish(entry,next){
    const {version:number,time,id,change,snapshot}=entry;
    if(snapshot){
      if (checkpoint) {
        log.splice(0,checkpoint.version-first.version);
        first=checkpoint;
      }
      checkpoint={version:number,doc:next,time};
      first??=checkpoint;
      bytes=0;
    }else bytes+=Buffer.byteLength(JSON.stringify(change));
    if(number>first.version)log.push({id,change,time,version:number});
    doc=next;
    version=number;
  }
  function advance(json) {
    if (!Array.isArray(json) || json.some(part => {
      const n=Array.isArray(part)?part[0]:part;
      return !Number.isSafeInteger(n)||n<0||n>doc.length||
        (Array.isArray(part)&&part.slice(1).some(s=>typeof s!=='string'||/[\r\n\0]/.test(s)));
    })) throw Error('Invalid change');
    const change=ChangeSet.fromJSON(json);
    if (change.empty || change.length!==doc.length || change.newLength>limit) throw Error('Invalid size');
    return change.apply(doc);
  }
  function start(entry) {
    const {source,...info}=entry.snapshot;
    if (info.input!==(path?resolve(path):null))throw Error('This room belongs to another input file');
    meta=info;
    publish(entry,Text.of(source.split(meta.eol)));
  }
  if(storage)for(const entry of storage.entries()){
    if(!doc)start(entry);
    else{
      if(entry.version!==version+1)throw Error('Missing collaboration revision');
      publish(entry,advance(entry.change));
    }
  }
  if(!doc){
    const entry=await seed(path);
    storage?.save(entry);
    start(entry);
  }
  const {token,name,eol}=meta;
  function sourceAt(number){
    if(number===version)return doc.sliceString(0,doc.length,eol);
    let text=first.doc;
    for(let v=first.version;v<number;v++)text=ChangeSet.fromJSON(log[v-first.version].change).apply(text);
    return text.sliceString(0,text.length,eol);
  }
  function reply(res, base, client, role) {
    if (base < version - log.length) return res.writeHead(409).end();
    const presence=client ? {sequence,role,tick:role==='owner'?projectFile.clock():undefined,assets:projectFile.assets(),peers:[...cursors.values()]
      .filter(peer=>peer.client!==client && peer.version===version && peer.time>Date.now()-35000)} : {};
    res.end(JSON.stringify({version,...presence,updates:log.slice(base + log.length - version).map(entry=>entry.change)}));
  }
  async function handle(req,res) {
    const host = accounts?.host ?? '127.0.0.1:' + req.socket.localPort;
    if (req.method !== 'POST' || req.headers.host !== host ||
        req.headers.origin !== (accounts?.origin ?? 'http://' + host) ||
        (!accounts && req.headers.authorization !== 'Bearer ' + token)) return res.writeHead(403).end();
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Content-Type','application/json');
    let data;
    try {
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        if ((size += chunk.length) > limit * 4) return res.writeHead(413).end();
        chunks.push(chunk);
      }
      const user=accounts && await accounts.check(req,res);
      if(accounts && !user)return;
      if(res.destroyed)return;
      data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      if(user?.role==='viewer' && (data?.change!==undefined || data?.restore!==undefined))
        return res.writeHead(403).end();
      if (data?.join === true) return res.end(JSON.stringify({
        version, source:sourceAt(version), name, eol, durable:Boolean(storage),role:user?.role,
        tick:user?.role==='owner'?projectFile.clock():undefined,
      }));
      if (data?.history === true) return res.end(JSON.stringify({
        version, entries:projectFile?.history() ?? [first,...log].map(({version,time})=>({version,time})).reverse(),
      }));
      if (Number.isSafeInteger(data?.revision)){
        if(projectFile){
          const source=projectFile.revision(data.revision);
          if(source==null)return res.writeHead(409).end();
          return res.end(JSON.stringify({version,source}));
        }
        if(data.revision<first.version||data.revision>version)return res.writeHead(409).end();
        return res.end(JSON.stringify({version,source:sourceAt(data.revision)}));
      }
      const base = data.version;
      if (!Number.isSafeInteger(base) || base < 0 || base > version) throw Error();
      if (data.restore !== undefined) {
        if (!Number.isSafeInteger(data.restore) || (!projectFile && data.restore<first.version) ||
            data.restore>=version || base!==version || data.change) return res.writeHead(409).end();
        const source=projectFile ? projectFile.revision(data.restore) : sourceAt(data.restore);
        if(source==null)return res.writeHead(409).end();
        const previous=Text.of(source.split(eol));
        data.change=ChangeSet.of({from:0,to:doc.length,insert:previous},doc.length).toJSON();
        size=Buffer.byteLength(JSON.stringify(data.change));
      }
      if (base < version) {
        // Retry after a lost acknowledgement, even across a restart. A write
        // at base N can only have been accepted as revision N+1.
        const committed=log[base-first.version] ?? projectFile?.last(base+1);
        if (data.change && data.id && committed?.id===data.id) {
          if(JSON.stringify(committed.change)!==JSON.stringify(data.change))return res.writeHead(409).end();
          return res.end(JSON.stringify({version:base+1,accepted:true}));
        }
        return reply(res,base);
      }
      if (data.change !== undefined) {
        if(typeof data.id!=='string'||!/^[a-f0-9-]{36}$/.test(data.id))throw Error('Missing operation id');
        const next=advance(data.change);
        const entry={version:version+1,time:Date.now(),id:data.id,change:data.change};
        if (entry.version-checkpoint.version>=128 || bytes+size>=limit)
          entry.snapshot={...meta,source:next.sliceString(0,next.length,eol)};
        try {storage?.save(entry,next.sliceString(0,next.length,eol));}
        catch {return res.writeHead(507).end();}
        publish(entry,next);
        res.end(JSON.stringify({version,accepted:true,tick:user?.role==='owner'?projectFile?.clock():undefined}));
        notify();
        if(entry.snapshot) storage?.prune?.(first.version);
        return;
      }
      if (readers.size >= 32) return res.writeHead(429).end();
      const client=projectFile && data.client;
      if(client){
        const {anchor,head,mode}=data.cursor??{};
        if(!/^[a-f0-9-]{36}$/.test(client) || typeof client!=='string' ||
          !['source','document','hidden'].includes(mode) ||
          ![anchor,head].every(n=>Number.isSafeInteger(n)&&n>=0&&n<=(mode==='source'?doc.length:limit*2)))
          throw Error('Invalid cursor');
        const time=Date.now();
        for(const [id,c] of cursors)if(c.time<=time-35000)cursors.delete(id);
        const old=cursors.get(client);
        if(!old && cursors.size>=64)return res.writeHead(429).end();
        cursors.set(client,{client,version,username:user.username,mode,anchor,head,time});
        if(!old || old.version!==version || old.mode!==mode || old.anchor!==anchor ||
            old.head!==head || old.username!==user.username)notify();
        if(data.sequence!==sequence)return reply(res,base,client,user.role);
      }
      // A read wakes on the next commit. End idle requests before proxy timeouts.
      const wake = async () => {
        cleanup();
        // Sign-out or account suspension can happen during a long poll.
        const member=accounts && await accounts.check(req,res);
        if(accounts && !member)return;
        if(!res.destroyed)reply(res,base,client,member?.role);
      };
      const timer = setTimeout(wake,25000);
      function cleanup(){clearTimeout(timer);readers.delete(wake);}
      readers.add(wake);
      res.once('close',cleanup);
    } catch {
      res.writeHead(400).end();
    }
  }
  return {fragment:accounts ? '' : '#collab='+token, handle,notify,
    snapshot:()=>({version,source:sourceAt(version),name,eol})};
}
