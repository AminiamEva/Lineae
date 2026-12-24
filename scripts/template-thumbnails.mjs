// Maintenance command for bundled, reviewed templates. Never imported by the app.
import {createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {basename, dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {listTexTemplates} from '../apps/web/src/ui/tex-templates.mjs';
import {templateEdition,templateLanguages} from '../apps/web/src/ui/template-editions.mjs';

const web=fileURLToPath(new URL('../apps/web/',import.meta.url));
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
const pdfRecipe='latexmk-all-pages-webp920-utc-20261224-v1';
const stats={compiled:0,encoded:0,reused:0};
const work=mkdtempSync(join(tmpdir(),'lineae-thumbnails-'));
const run=promisify(execFile);
const python=process.env.PYTHON??'python3';

function publish(target,bytes) {
  mkdirSync(dirname(target),{recursive:true});
  const temp=target+'.'+process.pid+'.tmp';
  try {writeFileSync(temp,bytes);renameSync(temp,target);}
  finally {rmSync(temp,{force:true});}
}

async function compile(template,entry,sources,dir) {
  for(const [name,bytes] of sources){
    const dest=join(dir,name);
    mkdirSync(dirname(dest),{recursive:true});
    writeFileSync(dest,bytes);
  }
  const options={cwd:dir,encoding:'utf8',timeout:180000,maxBuffer:64*1024*1024,env:{...process.env,
    SOURCE_DATE_EPOCH:'1797033600',FORCE_SOURCE_DATE:'1',TZ:'UTC'}};
  await run('latexmk',['-norc','-'+template.engine,'-no-shell-escape','-interaction=nonstopmode',
    '-halt-on-error','./'+entry],options);
  const job=basename(entry,'.tex');
  const log=readFileSync(join(dir,job+'.log'),'utf8');
  const warning=log.match(/^Missing character:.*|^LaTeX Warning: .*undefined.*$/m);
  if(warning)throw Error(warning[0]);
  await run('pdftoppm',['-png','-scale-to-x','920','-scale-to-y','-1',job+'.pdf','preview'],options);
  const pages=[];
  for(let page=1;existsSync(join(dir,`preview-${page}.png`));page++)pages.push(join(dir,`preview-${page}.png`));
  if(!pages.length)throw Error('No rendered PDF pages');
  return pages;
}

async function encode(pages,dir) {
  const args=['-c',`
from PIL import Image
import sys
args = sys.argv[1:]
for index in range(0, len(args), 3):
    source, target, mode = args[index:index + 3]
    with Image.open(source) as image:
        if mode == "tile":
            image.thumbnail((512, 512), Image.Resampling.LANCZOS)
        image.convert("RGB").save(target, "WEBP", quality=86, method=6)
`];
  for(const [index,page] of pages.entries()){
    const number=index+1;
    args.push(page,join(dir,`tile-${number}.webp`),'tile');
    if(number>1)args.push(page,join(dir,`page-${number}.webp`),'page');
  }
  await run(python,args,{cwd:dir,encoding:'utf8',timeout:120000,maxBuffer:8*1024*1024});
}

function previewPath(cover,page) {
  return page===1?cover:cover.replace(/\.png$/i,'')+`-p${page}.webp`;
}

async function generate(template,language) {
  const {cover,directory}=templateEdition(template,language);
  const entry=template.entry??template.sourceFile;
  const files=template.files??[entry];
  const sources=files.map(name=>[name,readFileSync(join(web,directory,name))]);
  const hashes=Object.fromEntries(sources.map(([name,bytes])=>[name,sha(bytes.toString('utf8').replaceAll('\r\n','\n'))]).sort(([a],[b])=>a<b?-1:a>b?1:0));
  const source=sha(JSON.stringify([pdfRecipe,template.engine,entry,hashes]));
  const old=previous[cover];
  const samePages=Array.isArray(old?.pages)&&old.pages.length>0&&old.pages[0].preview===cover&&
    old.pages.every(page=>page.preview&&page.hash&&page.thumbnail&&
      digest(join(web,page.preview))===page.hash&&digest(fileFor(page.thumbnail))===page.thumbnail);
  if(old?.source===source&&old.recipe===tileRecipe&&samePages){
    next[cover]=old;stats.reused++;return;
  }
  if(check)throw Error('Stale or missing preview: '+cover);
  const dir=mkdtempSync(join(work,'render-'));
  try {
    const rendered=await compile(template,entry,sources,dir);
    stats.compiled++;
    await encode(rendered,dir);
    const pages=[];
    for(const [index,sourcePng] of rendered.entries()){
      const number=index+1,target=previewPath(cover,number);
      const tileBytes=readFileSync(join(dir,`tile-${number}.webp`)),thumbnail=sha(tileBytes);
      publish(fileFor(thumbnail),tileBytes);
      const previewBytes=number===1?readFileSync(sourcePng):readFileSync(join(dir,`page-${number}.webp`));
      publish(join(web,target),previewBytes);
      pages.push({preview:target,hash:sha(previewBytes),thumbnail});
    }
    next[cover]={source,preview:pages[0].hash,recipe:tileRecipe,thumbnail:pages[0].thumbnail,pages};
    stats.encoded++;
  } finally {rmSync(dir,{recursive:true,force:true});}
}

try {
  const tasks=[];
  for(const template of [...projects,...listTexTemplates()]){
    for(const language of originals?[template.language]:templateLanguages(template)){
      tasks.push({template,language});
    }
  }
  let cursor=0;
  const jobs=Math.max(1,Math.min(Number(process.env.LINEAE_TEMPLATE_JOBS)||4,tasks.length));
  await Promise.all(Array.from({length:jobs},async()=>{
    while(cursor<tasks.length){
      const {template,language}=tasks[cursor++];
      try {await generate(template,language);}
      catch(error){
        const {cover}=templateEdition(template,language);
        if(previous[cover])next[cover]=previous[cover];
        failures.push(template.id+' ('+language+'): '+error.message);
      }
    }
  }));
  const json=JSON.stringify(Object.fromEntries(Object.entries(next).sort(([a],[b])=>a<b?-1:a>b?1:0)),null,2)+'\n';
  if(!existsSync(indexPath)||readFileSync(indexPath,'utf8')!==json){
    if(check)throw Error('Thumbnail index is out of date');
    publish(indexPath,json);
    const activeThumbs=new Set(Object.values(next).flatMap(item=>(item.pages??[]).map(page=>page.thumbnail)));
    const activePreviews=new Set(Object.values(next).flatMap(item=>(item.pages??[]).map(page=>page.preview)));
    for(const item of Object.values(previous)){
      for(const page of item.pages??[{thumbnail:item.thumbnail}]){
        if(page.thumbnail&&!activeThumbs.has(page.thumbnail))rmSync(fileFor(page.thumbnail),{force:true});
      }
      for(const page of (item.pages??[]).slice(1)){
        if(!activePreviews.has(page.preview))rmSync(join(web,page.preview),{force:true});
      }
    }
  }
  console.log('Template previews:',stats);
  if(failures.length){
    console.error(failures.join('\n'));
    process.exitCode=1;
  }
} finally {rmSync(work,{recursive:true,force:true});}
