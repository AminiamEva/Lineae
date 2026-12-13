// Maintenance command for bundled, reviewed templates. Never imported by the app.
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {basename, dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {listTexTemplates} from '../apps/web/src/ui/tex-templates.mjs';
import {templateEdition,templateLanguages} from '../apps/web/src/ui/template-editions.mjs';

const web=fileURLToPath(new URL('../apps/web/',import.meta.url));
const review=JSON.parse(readFileSync(new URL('../docs/project-templates/review.json',import.meta.url))).records;
const projects=JSON.parse(readFileSync(join(web,'templates/projects/catalog.json'))).templates;
const output=join(web,'assets/templates/thumbnails');
const indexPath=join(output,'index.json');
const previous=existsSync(indexPath)?JSON.parse(readFileSync(indexPath)):{};
const check=process.argv.includes('--check');
const originals=process.argv.includes('--originals');
const failures=[];
for(const flag of process.argv.slice(2)){
  if(!['--check','--originals'].includes(flag))throw Error('Unknown option: '+flag);
}
const next=originals?{...previous}:{};
const sha=data=>createHash('sha256').update(data).digest('hex');
const digest=path=>existsSync(path)?sha(readFileSync(path)):null;
const fileFor=hash=>join(output,hash+'.webp');
const tileRecipe='webp-lossy-86-method6-long-edge512-lanczos-v1';
const pdfRecipe='latexmk-png-width920-utc-20261212-v1';
const stats={compiled:0,encoded:0,reused:0};
const work=mkdtempSync(join(tmpdir(),'lineae-thumbnails-'));

function publish(target,bytes) {
  mkdirSync(dirname(target),{recursive:true});
  const temp=target+'.'+process.pid+'.tmp';
  try {writeFileSync(temp,bytes);renameSync(temp,target);}
  finally {rmSync(temp,{force:true});}
}

function compile(template,entry,sources,page,dir) {
  for(const [name,bytes] of sources){
    const dest=join(dir,name);
    mkdirSync(dirname(dest),{recursive:true});
    writeFileSync(dest,bytes);
  }
  const options={cwd:dir,encoding:'utf8',timeout:180000,env:{...process.env,
    SOURCE_DATE_EPOCH:'1797033600',FORCE_SOURCE_DATE:'1',TZ:'UTC'}};
  execFileSync('latexmk',['-norc','-'+template.engine,'-no-shell-escape','-interaction=nonstopmode',
    '-halt-on-error','./'+entry],options);
  const job=basename(entry,'.tex');
  const log=readFileSync(join(dir,job+'.log'),'utf8');
  const warning=log.match(/^Missing character:.*|^LaTeX Warning: .*undefined.*$/m);
  if(warning)throw Error(warning[0]);
  execFileSync('pdftoppm',['-f',String(page),'-l',String(page),'-singlefile','-png',
    '-scale-to-x','920','-scale-to-y','-1',job+'.pdf','preview'],options);
  return readFileSync(join(dir,'preview.png'));
}

function generate(template,language) {
  const {cover,directory}=templateEdition(template,language);
  const entry=template.entry??template.sourceFile;
  const files=template.files??[entry];
  const sources=files.map(name=>[name,readFileSync(join(web,directory,name))]);
  const record=review.find(item=>item.id===template.id);
  const page=template.previewPage??(language===template.language?record?.previewPage:undefined)??1;
  const hashes=Object.fromEntries(sources.map(([name,bytes])=>[name,sha(bytes.toString('utf8').replaceAll('\r\n','\n'))]).sort(([a],[b])=>a<b?-1:a>b?1:0));
  const source=sha(JSON.stringify([pdfRecipe,template.engine,entry,page,hashes]));
  const full=join(web,cover), fullHash=digest(full), old=previous[cover];
  const valid=fullHash && old?.source===source && old.preview===fullHash;
  if(valid && old.recipe===tileRecipe && digest(fileFor(old.thumbnail))===old.thumbnail){
    next[cover]=old;stats.reused++;return;
  }
  if(check)throw Error('Stale or missing preview: '+cover);
  const dir=mkdtempSync(join(work,'render-'));
  // The original project release already records the hashes of its compiled PNG and every source.
  const reviewed=!old && template.entry && language===template.language && record && record.previewPage===page &&
    template.engine==='lualatex' && entry==='main.tex' && record.previewSHA256===fullHash &&
    Object.keys(record.sources).length===files.length && files.every(name=>record.sources[name]===hashes[name]);
  let png;
  if(!valid && !reviewed){
    png=compile(template,entry,sources,page,dir);
    stats.compiled++;
  }
  const thumb=join(dir,'tile.webp');
  execFileSync(process.env.PYTHON??'python3',['-c',`
from PIL import Image
import sys
with Image.open(sys.argv[1]) as image:
    image.thumbnail((512, 512), Image.Resampling.LANCZOS)
    image.convert("RGB").save(sys.argv[2], "WEBP", quality=86, method=6)
`,png?join(dir,'preview.png'):full,thumb]);
  const bytes=readFileSync(thumb),thumbnail=sha(bytes);
  if(png)publish(full,png);
  publish(fileFor(thumbnail),bytes);
  next[cover]={source,preview:png?sha(png):fullHash,recipe:tileRecipe,thumbnail};
  stats.encoded++;
}

try {
  for(const template of [...projects,...listTexTemplates()]){
    for(const language of originals?[template.language]:templateLanguages(template)){
      try {generate(template,language);}
      catch(error){
        const {cover}=templateEdition(template,language);
        if(previous[cover])next[cover]=previous[cover];
        failures.push(template.id+' ('+language+'): '+error.message);
      }
    }
  }
  const json=JSON.stringify(Object.fromEntries(Object.entries(next).sort(([a],[b])=>a<b?-1:a>b?1:0)),null,2)+'\n';
  if(!existsSync(indexPath)||readFileSync(indexPath,'utf8')!==json){
    if(check)throw Error('Thumbnail index is out of date');
    publish(indexPath,json);
    const active=new Set(Object.values(next).map(item=>item.thumbnail));
    for(const {thumbnail} of Object.values(previous)){
      if(!active.has(thumbnail))rmSync(fileFor(thumbnail),{force:true});
    }
  }
  console.log('Template previews:',stats);
  if(failures.length){
    console.error(failures.join('\n'));
    process.exitCode=1;
  }
} finally {rmSync(work,{recursive:true,force:true});}
