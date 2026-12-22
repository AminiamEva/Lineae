// Single-process internal deployment. The live OT log stays in memory.
// Keep one durable head per file and a small, independently sampled undo history.
import {DatabaseSync} from 'node:sqlite';
import {randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {createRoom} from './collab-room.mjs';
import {openStorage} from './collab-storage.mjs';
import {safeProjectPath} from '../apps/web/src/editor/project-path.mjs';

const day=86400000, interval=600000, maxBytes=5*1024*1024;
function reject(status=400){throw Object.assign(Error('Invalid project request'),{status});}

export async function hostProjects(directory,root,accounts,now=Date.now){
  if(!directory)throw Error('Set LINEAE_COLLAB_STATE outside the web root');
  // Also validates the state directory and replays any pre-project room.
  const old=openStorage(directory,root);
  const db=new DatabaseSync(join(directory,'projects.sqlite'));
  db.exec('PRAGMA foreign_keys=ON; PRAGMA secure_delete=ON; PRAGMA synchronous=FULL;'+
    'CREATE TABLE IF NOT EXISTS projects(id TEXT PRIMARY KEY,owner TEXT,main TEXT,expires INTEGER);'+
    'CREATE TABLE IF NOT EXISTS members(project TEXT REFERENCES projects ON DELETE CASCADE,user TEXT,name TEXT,role TEXT,PRIMARY KEY(project,user));'+
    'CREATE TABLE IF NOT EXISTS files(id TEXT PRIMARY KEY,project TEXT REFERENCES projects ON DELETE CASCADE,path TEXT COLLATE NOCASE,size INTEGER,source TEXT,bom INTEGER,eol TEXT,version INTEGER,time INTEGER,last TEXT,UNIQUE(project,path));'+
    'CREATE TABLE IF NOT EXISTS assets(project TEXT REFERENCES projects ON DELETE CASCADE,path TEXT COLLATE NOCASE,bytes BLOB,PRIMARY KEY(project,path));'+
    'CREATE TABLE IF NOT EXISTS history(file TEXT REFERENCES files ON DELETE CASCADE,version INTEGER,time INTEGER,source TEXT,PRIMARY KEY(file,version))');
  const query=sql=>db.prepare(sql);
  function atomic(run){
    db.exec('BEGIN IMMEDIATE');
    try{const result=run();db.exec('COMMIT');return result;}
    catch(error){db.exec('ROLLBACK');throw error;}
  }
  const active=new Map();
  function notify(project,remove=false,except){
    for(const [id,file] of active)if(file.project===project && id!==except){
      file.room.then(room=>room.notify());
      if(remove)active.delete(id);
    }
  }
  // Files have monotonically increasing versions. Assets are immutable and
  // append-only. Include any future deletion/rename operation in this clock.
  function clock(project){
    return query('SELECT sum(version)+(SELECT count(*) FROM assets WHERE project=?) tick FROM files WHERE project=?').get(project,project).tick;
  }
  function clean(){
    // Idle rooms can be reconstructed from the head. Keep them beyond the
    // long-poll timeout so an outstanding read never loses its publisher.
    for(const [id,file] of active)if(file.seen<now()-120000)active.delete(id);
    for(const {id} of query('DELETE FROM projects WHERE expires<=? RETURNING id').all(now()))notify(id,true);
    query('DELETE FROM history WHERE time<=?').run(now()-day);
  }
  clean();
  const timer=setInterval(clean,60000).unref();
  function role(id,user){
    if(id==='demo')return 'editor';
    return query('SELECT role FROM members JOIN projects ON projects.id=members.project WHERE project=? AND user=? AND expires>?').get(id,user.id,now())?.role;
  }
  function addFile(id,project,path,source,bom=false,version=0){
    if(typeof source!=='string' || source.length>2097152 || source.includes('\0') ||
        /\r(?!\n)/.test(source) || (source.includes('\r\n') && /(^|[^\r])\n/.test(source)))reject();
    query('INSERT INTO files VALUES(?,?,?,?,?,?,?,?,?,NULL)').run(id,project,path,Buffer.byteLength(source),source,+!!bom,
      source.includes('\r\n')?'\r\n':'\n',version,now());
  }
  function checkSize(project){
    if(query('SELECT sum(size) bytes FROM files WHERE project=?').get(project).bytes>8*1024*1024)reject(413);
  }
  if(!query("SELECT id FROM projects WHERE id='demo'").get()){
    const legacy=await createRoom(null,old.entries().next().done?null:directory,root);
    const {version,source,name}=legacy.snapshot();
    atomic(()=>{
      query("INSERT INTO projects VALUES('demo',NULL,?,NULL)").run(name);
      addFile('demo','demo',name,source,false,version);
    });
  }
  function store(project,id){
    return {
      clock:()=>clock(project),
      entries(){
        const {version,time,path:name,source,eol}=query('SELECT * FROM files WHERE id=?').get(id);
        return [{version,time,snapshot:{name,source,eol,input:null}}];
      },
      assets:()=>query('SELECT path FROM assets WHERE project=? ORDER BY path').all(project).map(a=>a.path),
      history:()=>query('SELECT version,time FROM files WHERE id=? UNION ALL SELECT version,time FROM history WHERE file=? AND time>? ORDER BY version DESC').all(id,id,now()-day),
      revision:v=>query('SELECT source FROM files WHERE id=? AND version=? UNION ALL SELECT source FROM history WHERE file=? AND version=? AND time>?').get(id,v,id,v,now()-day)?.source,
      last:v=>JSON.parse(query('SELECT last FROM files WHERE id=? AND version=?').get(id,v)?.last??'null'),
      save(entry,source){
        atomic(()=>{
          const time=now();
          // Preserve the pre-edit head once per interval, never each keypress.
          query('INSERT INTO history SELECT id,version,?,source FROM files WHERE id=? AND NOT EXISTS(SELECT 1 FROM history WHERE file=? AND time>?)').run(time,id,id,time-interval);
          query('DELETE FROM history WHERE file=? AND version NOT IN (SELECT version FROM history WHERE file=? ORDER BY version DESC LIMIT 12)').run(id,id);
          const last=JSON.stringify({id:entry.id,change:entry.change});
          if(!query('UPDATE files SET size=?,source=?,version=?,time=?,last=? WHERE id=? AND version=?').run(Buffer.byteLength(source),source,entry.version,time,last,id,entry.version-1).changes)reject(409);
          checkSize(project);
          query('UPDATE projects SET expires=? WHERE id=? AND owner IS NOT NULL').run(time+day,project);
        });
        notify(project,false,id);
      },
    };
  }
  function addAsset(project,path,base64){
    if(!safeProjectPath(path)||path.length>255||typeof base64!=='string')reject();
    const bytes=Buffer.from(base64,'base64');
    if(bytes.toString('base64')!==base64)reject();
    const previous=query('SELECT bytes FROM assets WHERE project=? AND path=?').get(project,path);
    if(previous && bytes.equals(previous.bytes))return;
    if(previous || query('SELECT id FROM files WHERE project=? AND path=?').get(project,path))reject(409);
    const {size,count}=query('SELECT sum(length(bytes)) size,count(*) count FROM assets WHERE project=?').get(project);
    if(size+bytes.length>maxBytes || count>=128)reject(413);
    query('INSERT INTO assets VALUES(?,?,?)').run(project,path,bytes);
    query('UPDATE projects SET expires=? WHERE id=? AND owner IS NOT NULL').run(now()+day,project);
  }
  function describe(id,user){
    const access=role(id,user);
    if(!access)reject(403);
    const info=query('SELECT id,main,expires FROM projects WHERE id=?').get(id);
    return {...info,role:access,files:query('SELECT id,path FROM files WHERE project=?').all(id),
      members:access==='owner'?query("SELECT name,role FROM members WHERE project=? AND role!='owner'").all(id):[]};
  }
  async function action(req,user,data){
    const {op,project,username}=data;
    if(op==='list'){
      const ids=query('SELECT project FROM members JOIN projects ON id=project WHERE user=? AND expires>? ORDER BY expires DESC').all(user.id,now());
      return {projects:[...ids.map(row=>describe(row.project,user)),describe('demo',user)]};
    }
    const access=typeof project==='string' && role(project,user);
    if(op==='create'||op==='invite'){
      if(op==='invite'&&access!=='owner')reject(403);
      if(!['editor','viewer'].includes(data.role)||typeof username!=='string'||!username||username.length>150)reject();
      const member=await accounts.resolve(req,username);
      if(!member || member.id===user.id)reject(404);
      return atomic(()=>{
        const id=op==='create'?randomUUID():project;
        if(op==='create'){
          if(query('SELECT count(*) n FROM projects WHERE owner=?').get(user.id).n>=5)reject(429);
          if(!Array.isArray(data.files)||data.files.length>64||!data.files.some(f=>f.path===data.main&&typeof f.source==='string'))reject();
          query('INSERT INTO projects VALUES(?,?,?,?)').run(id,user.id,data.main,now()+day);
          query("INSERT INTO members VALUES(?,?,?,'owner')").run(id,user.id,user.username);
          const paths=new Set();
          for(const file of data.files){
            if(!safeProjectPath(file.path)||file.path.length>255||paths.has(file.path.toLowerCase()))reject();
            paths.add(file.path.toLowerCase());
            if(typeof file.source==='string')addFile(randomUUID(),id,file.path,file.source,file.bom);
            else addAsset(id,file.path,file.base64);
          }
          checkSize(id);
        }else if(role(id,user)!=='owner')reject(403);
        query('INSERT INTO members VALUES(?,?,?,?) ON CONFLICT(project,user) DO UPDATE SET role=excluded.role,name=excluded.name').run(id,member.id,member.username,data.role);
        return describe(id,user);
      });
    }
    if(!access)reject(403);
    if(op==='asset'){
      const asset=query('SELECT bytes FROM assets WHERE project=? AND path=?').get(project,data.path);
      if(!asset)reject(404);
      return {base64:Buffer.from(asset.bytes).toString('base64')};
    }
    if(op==='upload'&&access!=='viewer'){
      atomic(()=>addAsset(project,data.path,data.base64));
      notify(project);
      return {};
    }
    if(access!=='owner')reject(403);
    if(op==='snapshot'){
      const files=query('SELECT path,bom,version,id FROM files WHERE project=?').all(project);
      for(const f of files)if(data.versions?.[f.id]!==f.version)
        f.source=query('SELECT source FROM files WHERE id=?').get(f.id).source;
      const known=new Set(data.assets??[]);
      const assets=query('SELECT path FROM assets WHERE project=?').all(project).filter(a=>!known.has(a.path));
      for(const a of assets)a.base64=Buffer.from(query('SELECT bytes FROM assets WHERE project=? AND path=?').get(project,a.path).bytes).toString('base64');
      return {files,assets,tick:clock(project)};
    }
    if(op==='revoke'){
      query("DELETE FROM members WHERE project=? AND name=? AND role!='owner'").run(project,username);
      notify(project);
      return describe(project,user);
    }
    if(op==='end'){
      if(data.saved!==clock(project))reject(409);
      query('DELETE FROM projects WHERE id=?').run(project);
      notify(project,true);
      return {};
    }
    reject();
  }
  async function handle(req,res,path){
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Content-Type','application/json');
    if(req.method!=='POST'||req.headers.origin!==accounts.origin||req.headers.host!==accounts.host)
      return res.writeHead(403).end();
    if(path==='/collab'){
      const project=req.headers['x-lineae-project']??'demo', id=req.headers['x-lineae-file']??'demo';
      const authorized={...accounts,async check(request,response){
        const user=await accounts.check(request,response);
        if(!user)return;
        const access=role(project,user);
        if(!access||!query('SELECT id FROM files WHERE project=? AND id=?').get(project,id)){
          response.writeHead(403).end();
          return;
        }
        return {...user,role:access};
      }};
      // Authenticate before populating the room cache. Recheck at delivery too.
      if(!active.has(id)){
        if(!await authorized.check(req,res))return;
        if(!active.has(id))active.set(id,{project,room:createRoom(null,null,root,authorized,store(project,id))});
      }
      const file=active.get(id);
      if(file.project!==project)return res.writeHead(403).end();
      file.seen=now();
      return (await file.room).handle(req,res);
    }
    try{
      const user=await accounts.check(req,res);
      if(!user)return;
      const chunks=[];
      let size=0;
      for await(const chunk of req){
        if((size+=chunk.length)>8*1024*1024)reject(413);
        chunks.push(chunk);
      }
      const data=JSON.parse(Buffer.concat(chunks).toString('utf8'));
      const result=await action(req,user,data);
      if(data.op==='invite')notify(data.project);
      res.end(JSON.stringify(result));
    }catch(error){res.writeHead(error.status??400).end('{}');}
  }
  return {handle,close(){clearInterval(timer);db.close();}};
}
