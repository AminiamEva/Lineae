import {cpSync,lstatSync,readdirSync,readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {join,relative,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const digest=path=>createHash('sha256').update(readFileSync(path)).digest('hex');
function walk(root){
  return readdirSync(root).sort().flatMap(name=>{
    const path=join(root,name),stat=lstatSync(path);
    if(stat.isSymbolicLink())throw Error('Unexpected frontend symlink: '+path);
    return stat.isDirectory()?walk(path):[path];
  });
}
const identity=()=>({sha:process.env.GITHUB_SHA,run:process.env.GITHUB_RUN_ID,attempt:process.env.GITHUB_RUN_ATTEMPT,
  platform:process.platform,arch:process.arch,node:process.versions.node.split('.')[0],lock:digest('package-lock.json')});
export function checkArtifact(directory,expectedIdentity){
  const root=resolve(directory);
  const manifest=JSON.parse(readFileSync(join(root,'ci-web-manifest.json'),'utf8'));
  for(const [key,value] of Object.entries(expectedIdentity))if(!value||manifest[key]!==value)throw Error('Frontend identity mismatch: '+key);
  const actual=walk(join(root,'apps/web')).map(p=>relative(root,p).replaceAll('\\','/')).sort();
  const expected=Object.keys(manifest.files).sort();
  if(JSON.stringify(actual)!==JSON.stringify(expected))throw Error('Frontend artifact file set mismatch');
  for(const path of expected){
    if(!path.startsWith('apps/web/')||path.includes('..')||digest(join(root,path))!==manifest.files[path])throw Error('Frontend resource checksum mismatch: '+path);
  }
  return manifest;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
if(process.argv[2]==='record'){
  if(!/^[a-f0-9]{40}$/.test(process.env.GITHUB_SHA??''))throw Error('Missing build SHA');
  writeFileSync('ci-web-manifest.json',JSON.stringify({...identity(),files:Object.fromEntries(walk('apps/web').map(p=>[p.replaceAll('\\','/'),digest(p)]))},null,2)+'\n');
}else if(process.argv[2]==='restore'){
  const root=resolve('.validated-web');
  checkArtifact(root,identity());
  cpSync(join(root,'apps/web'),'apps/web',{recursive:true});
  console.log('Restored validated frontend from this SHA, run and attempt.');
}else throw Error('Expected record or restore');
}
