import {closeSync,fsyncSync,linkSync,mkdirSync,openSync,readFileSync,readdirSync,
  realpathSync,unlinkSync,writeFileSync} from 'node:fs';
import {join,relative,isAbsolute} from 'node:path';
import {randomUUID} from 'node:crypto';

// Only for a single local server. Publish immutable revisions without replacing
// an existing writer's revision, including after an interrupted restart.
export function openStorage(directory, webRoot) {
  mkdirSync(directory,{recursive:true,mode:0o700});
  const path=realpathSync(directory);
  const rel=relative(realpathSync(webRoot),path);
  if (!isAbsolute(rel) && !/^\.\.([\\/]|$)/.test(rel)) throw Error('Keep collaboration state outside the web root');
  const files=readdirSync(path).filter(file=>/^\d{16}\.json$/.test(file)).sort();
  const read=file=>JSON.parse(readFileSync(join(path,file),'utf8'));
  function save(entry) {
    const name=String(entry.version).padStart(16,'0')+'.json';
    const tmp=join(path,'.'+randomUUID()+'.tmp');
    const fd=openSync(tmp,'wx',0o600);
    try {
      try {
        writeFileSync(fd,JSON.stringify(entry));
        fsyncSync(fd);
      } finally {closeSync(fd);}
      linkSync(tmp,join(path,name));
      if (process.platform!=='win32') {
        const dir=openSync(path,'r');
        try {fsyncSync(dir);} finally {closeSync(dir);}
      }
    } finally {unlinkSync(tmp);}
    files.push(name);
  }
  function prune(before) {
    while(files.length && Number.parseInt(files[0],10)<before) {
      try {unlinkSync(join(path,files[0]));}
      catch {console.warn('Unable to prune old collaboration revisions');break;}
      files.shift();
    }
  }
  function *entries(){
    let found=false;
    for (const file of files) {
      const entry=read(file);
      if (entry.version!==Number.parseInt(file,10)) throw Error('Invalid collaboration revision');
      // A crash halfway through pruning may leave old deltas before the first checkpoint.
      if(entry.snapshot)found=true;
      if(!found)continue;
      yield entry;
    }
    if(files.length&&!found)throw Error('Missing collaboration checkpoint');
  }
  return {save,prune,entries};
}
