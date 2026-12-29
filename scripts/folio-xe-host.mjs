// Isolated CLI harness for trusted, fixed Xe Precision fixtures only. No
// listener or path-based document API. The product uses Tauri's Xe host.
import {spawn,spawnSync} from 'node:child_process';
import {statSync} from 'node:fs';
import {lstat,mkdir,mkdtemp,readFile,readdir,rm,writeFile} from 'node:fs/promises';
import {delimiter,dirname,isAbsolute,join,parse} from 'node:path';
import {tmpdir} from 'node:os';
import {projectPath} from '../apps/web/src/project/paths.mjs';

const mb=1024*1024,win=process.platform==='win32';
const error=(code,text)=>Object.assign(Error(text),{code});
const stale=()=>error('revision_mismatch','XeLaTeX snapshot changed.');

function checkedPath(name){
  try{
    if(projectPath(name)===name&&Buffer.byteLength(name)<=1024&&name.split('/').length<=32&&
        !/^(?:lineae-|export\.pdf(?:\/|$))/i.test(name)&&
        !name.split('/').some(p=>p.startsWith('.')||/^(clock\$|conin\$|conout\$|com0|lpt0) *(?:\.|$)/i.test(p)))return name;
  }catch{}
  throw error('project_path','Invalid project file path.');
}

function snapshot({source,mainFile='main.tex',files=[]}){
  if(!/\.tex$/i.test(checkedPath(mainFile)))throw error('project_main','Expected a .tex main file.');
  if(typeof source!=='string'||!source.isWellFormed()||source.includes('\0')||Buffer.byteLength(source)>2*mb)
    throw error('invalid_source','Expected UTF-8 TeX up to 2 MiB.');
  if(!Array.isArray(files)||files.length>512)throw error('project_limit','Too many files.');
  const names=new Set(),assets=[];
  let total=Buffer.byteLength(source);
  for(const {path,bytes} of files){
    const key=checkedPath(path).toLowerCase();
    if(names.has(key)||key===mainFile.toLowerCase()&&path!==mainFile)
      throw error('project_path','Duplicate project file.');
    names.add(key);
    if(path===mainFile)continue;
    if(!(bytes instanceof Uint8Array||Array.isArray(bytes))||bytes.length>16*mb||(total+=bytes.length)>64*mb)
      throw error('project_limit','Invalid project bytes.');
    assets.push({path,bytes:Buffer.from(bytes)});
  }
  names.add(mainFile.toLowerCase());
  if(names.size>512)throw error('project_limit','Too many files.');
  for(const path of names)for(const match of path.matchAll(/\//g))
    if(names.has(path.slice(0,match.index)))throw error('project_path','File and directory collision.');
  return {source,mainFile,files:assets};
}

function runtime(){
  const dirs=(process.env.PATH??'').split(delimiter).filter(p=>isAbsolute(p));
  const bin=dirs.find(p=>statSync(join(p,win?'xelatex.exe':'xelatex'),{throwIfNoEntry:false})?.isFile());
  if(!bin)throw error('tool_missing','Install XeLaTeX to run Xe Precision fixtures.');
  const tool=name=>join(bin,name+(win?'.exe':''));
  const version=spawnSync(tool('xelatex'),['--version'],{windowsHide:true,timeout:10000,encoding:'utf8'});
  if(version.status!==0)throw error('tool_missing','Cannot run XeLaTeX.');
  const flags=['-interaction=batchmode','-halt-on-error','-no-shell-escape','-no-parse-first-line','-output-directory=lineae-build'];
  if(version.stdout.includes('MiKTeX'))flags.push('-disable-installer');
  const env={...process.env,PATH:[bin,...dirs].join(delimiter),shell_escape:'f',openout_any:'p',openin_any:'r'};
  return {tool,flags,env};
}

async function file(path,max){
  const info=await lstat(path);
  if(!info.isFile()||info.size>max)throw error('xe_output','Invalid XeLaTeX output.');
  const bytes=await readFile(path);
  if(bytes.length>max)throw error('xe_output','Excessive XeLaTeX output.');
  return bytes;
}

// Keep this gate paired with tex_session/xe_layout.rs. A document can
// print \PreviousTotalPages with just the ordinary two-line kernel aux.
const pageHook=String.raw`\ifdefined\AddToHook\AddToHook{cmd/@outputpage/before}{\setbox\csname @outputbox\endcsname=\vbox{\special{pdf:content /LnxStart BMC EMC}\box\csname @outputbox\endcsname\special{pdf:content /LnxStop BMC EMC}}}\fi`;
const cjk=String.raw`\ifdefined\directlua\PassOptionsToPackage{fontset=fandol}{ctex}\fi`;
const mark=/(?:\\unskip)?\\special\{pdf:content \/Lnx\d+[AB]H\\number\\ht\\strutbox D\\number\\dp\\strutbox F\\number\\dimexpr1em\\relax W\\number\\linewidth\\space BMC EMC\}/g;
const standard=new Set(('space leavevmode thispagestyle null '+
  'section subsection subsubsection paragraph item textbf textit textsc texttt emph underline footnote '+
  'par noindent centering pagebreak newpage clearpage hline toprule midrule bottomrule includegraphics '+
  'linewidth textwidth vspace hspace medskip strut frac sum int lim sin cos left right sqrt cdot pi omega '+
  'lambda alpha beta theta infty').split(' '));

function simpleSource(source){
  if(source.includes('^^'))return false;
  source=source.replaceAll(pageHook,' ').replaceAll(cjk,' ').replaceAll('\\hbox{}',' ').replace(mark,' ');
  let found=false;
  for(const [,name,rest] of source.matchAll(/\\([a-zA-Z]*)([^\\]*)/g)){
    if(!name||standard.has(name))continue;
    const group=rest.match(/^\s*(?:\[[^\]]*\]\s*)?\{([^}]*)\}/)?.[1];
    if(!found&&name==='documentclass'&&/^(article|ctexart)$/.test(group)){found=true;continue;}
    if(name==='usepackage'&&group?.split(',').every(p=>
      /^(amsmath|amssymb|amsfonts|graphicx|booktabs|ctex|geometry|xcolor|fontspec|xeCJK|indentfirst)$/.test(p.trim())))continue;
    if((name==='begin'||name==='end')&&
      /^(document|itemize|enumerate|description|center|tabular|equation\*?|align\*?|aligned|matrix|pmatrix|bmatrix|cases)$/.test(group))continue;
    return false;
  }
  return found;
}

async function onePass({source,files},paths,aux,out,name){
  if(paths.length!==3||!paths.includes(name+'.pdf')||!paths.includes(name+'.log')||
      aux.size!==1||!/^\\relax ?\r?\n\\gdef \\@abspage@last\{[1-9]\d*\}(?:\r?\n)?$/.test(aux.get(name+'.aux')?.toString())||
      files.some(f=>!/\.(png|jpg|jpeg|pdf)$/.test(f.path))||!simpleSource(source))return false;
  try{
    const log=new TextDecoder('utf-8',{fatal:true}).decode(await file(join(out,name+'.log'),512*1024));
    return !!log&&!/[Rr]erun|undefined|run LaTeX again/.test(log);
  }catch{return false;}
}

async function compile(job,{tool,flags,env},signal,editing){
  const {mainFile,source,files}=job;
  const root=await mkdtemp(join(tmpdir(),'lineae-xe-')),out=join(root,'lineae-build');
  const name=parse(mainFile).name;
  async function stage(path,bytes){
    const dest=join(root,path);
    await mkdir(dirname(dest),{recursive:true});
    await writeFile(dest,bytes,{flag:'wx'});
  }
  function run(exe,args,extra){
    signal.throwIfAborted();
    return new Promise((resolve,reject)=>{
      const child=spawn(tool(exe),args,{cwd:root,env:{...env,...extra},windowsHide:true,stdio:'ignore'});
      const stop=()=>{if(child.exitCode===null)child.kill();};
      signal.addEventListener('abort',stop,{once:true});
      child.once('error',reject);
      child.once('close',status=>{
        signal.removeEventListener('abort',stop);
        if(signal.aborted)reject(signal.reason);
        else if(status===0)resolve();
        else reject(error('xe_compile','XeLaTeX or BibTeX could not compile this snapshot.'));
      });
    });
  }
  try{
    await mkdir(out);
    await stage(mainFile,source);
    for(const {path,bytes} of files)await stage(path,bytes);
    // Match the desktop host's convergence rule. Neither auxiliary files
    // nor format dumps are safe to carry over from a different revision.
    let previous;
    for(let pass=1;pass<=5;pass++){
      await run('xelatex',[...flags,'./'+mainFile]);
      const aux=new Map();
      let remaining=16*mb;
      const paths=await readdir(out);
      for(const path of paths){
        if(!/\.(aux|out|toc|lof|lot|nav|snm)$/.test(path))continue;
        if(aux.size>=512)throw error('xe_aux','Too many auxiliary files.');
        const bytes=await file(join(out,path),remaining);
        remaining-=bytes.length;aux.set(path,bytes);
      }
      if(pass===1&&!files.some(f=>f.path===name+'.bbl')&&/^\\bibdata\{/m.test(aux.get(name+'.aux')?.toString())){
        const search='lineae-build'+delimiter;
        await run('bibtex',['lineae-build/'+name+'.aux'],{BIBINPUTS:search,BSTINPUTS:search});
      }
      const fast=editing&&pass===1&&await onePass(job,paths,aux,out,name);
      if(fast||pass>=3&&aux.size===previous.size&&[...aux].every(([p,b])=>previous.get(p)?.equals(b))){
        const bytes=await file(join(out,name+'.pdf'),64*mb);
        if(bytes.toString('ascii',0,5)!=='%PDF-')throw error('pdf_format','Invalid XeLaTeX PDF.');
        return new Uint8Array(bytes);
      }
      previous=aux;
    }
    throw error('xe_unstable','XeLaTeX cross-references did not converge.');
  }finally{
    await rm(root,{recursive:true,force:true,maxRetries:6,retryDelay:120});
  }
}

export function createXeHost({trust=()=>false}={}){
  let session,generation=0,tools;
  async function close(){
    generation++;
    const old=session;
    session=null;
    old?.pending?.cancel.abort(stale());
    await old?.pending?.done.catch(()=>{});
  }
  async function invoke(cmd,args={}){
    if(cmd==='native_tex_open'){
      if(args.xeLayout!==true)throw error('engine_mismatch','Expected the native XeLaTeX profile.');
      const job=snapshot(args);
      const task=close(),id=generation;
      await task;
      if(!await trust(job))return null;
      if(id!==generation)throw stale();
      const sessionId='xe-'+id;
      session={job,sessionId,revision:1};
      return {sessionId,sourceRevision:1,sourceSpans:{}};
    }
    const own=session;
    if(!own||args.sessionId!==own.sessionId)throw error('stale_session','Unknown XeLaTeX session.');
    if(cmd==='native_tex_close')return close();
    if(cmd==='native_tex_update'){
      const mainFile=args.mainFile??own.job.mainFile;
      if(!Array.isArray(args.files)||mainFile!==own.job.mainFile&&!args.files.some(f=>f.path===mainFile))
        throw error('project_main','XeLaTeX requires a complete snapshot.');
      own.job=snapshot({...args,mainFile});
      own.pending?.cancel.abort(stale());
      const sourceRevision=++own.revision;
      return {sourceRevision,editId:sourceRevision,routed:'snapshot',sourceSpans:{}};
    }
    if(cmd==='native_tex_xe_cancel'){
      const pending=own.pending;
      if(pending?.editing&&pending.revision===args.sourceRevision)pending.cancel.abort(stale());
      return;
    }
    if(cmd!=='native_tex_render_pdf')throw error('protocol','Unsupported XeLaTeX command.');
    if(args.sourceRevision!==own.revision)throw stale();
    const editing=args.xeEditing===true;
    if(!own.pending||own.pending.revision!==own.revision||!editing&&own.pending.editing){
      const cancel=new AbortController(),job=own.job,previous=own.pending;
      const done=(async()=>{
        await previous?.done.catch(()=>{});
        cancel.signal.throwIfAborted();
        tools??=runtime();
        return compile(job,tools,AbortSignal.any([cancel.signal,AbortSignal.timeout(90000)]),editing);
      })();
      own.pending={cancel,done,editing,revision:own.revision};
    }
    const pending=own.pending;
    try{
      const bytes=await pending.done;
      if(session!==own||args.sourceRevision!==own.revision)throw stale();
      return bytes.slice();
    }catch(reason){
      if(own.pending===pending)own.pending=null;
      throw reason;
    }
  }
  return {invoke,close};
}
