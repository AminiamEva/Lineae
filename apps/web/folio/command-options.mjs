import {scanDependencies} from '../src/project/dependencies.mjs';
import {referenceFilePaths} from '../src/project/reference-paths.mjs';
import {documentBibliographies} from '../latex/inline-bibliography.mjs';
import {parseDocument} from '../latex/document.mjs';
import {referenceIndex} from '../latex/module-reference-model.mjs';
import {parseBib,getEntryValue} from '../bib/index.mjs';
import {inside} from './model.mjs';
import {insertObject} from './operations.mjs';

const tex=path=>/\.tex$/i.test(path);
export const includeCommand=name=>name==='include'||name==='input';

function includePosition(m){
  const {part,block}=inside(m.doc,m.selection.head);
  return m.selection.head===m.selection.anchor&&block?.type==='paragraph'&&part===block&&
    !block.argument&&!block.wrapper&&!block.container;
}

export function canInclude(m,project){
  const {path,assets,attachedSnapshot}=project??{};
  if(!assets||attachedSnapshot||!includePosition(m))return false;
  for(const p of assets.keys())if(tex(p)&&p!==path&&p!==project.entry?.mainFile)return true;
  return false;
}

function collectLabels(choices,text){
  for(const [key,{labels}] of referenceIndex(text)){
    if(labels.length&&/^[\p{L}\p{N}._:+/-]+$/u.test(key))choices.set(key,'');
  }
}

function addBib(choices,text){
  try{
    const doc=parseBib(text);
    for(const entry of doc.entries)if(entry.key)choices.set(entry.key,getEntryValue(entry,'title',doc)||'');
  }catch{
    // A broken external database must not disable manual key entry.
  }
}

// Resolve only the current document and its literal dependencies. Project
// snapshots can contain unrelated files with identically named targets.
export async function commandOptions(m,project,kind){
  const choices=new Map(),assets=project?.assets??new Map();
  const active=project?.path??'main.tex',main=project?.entry?.mainFile??active;
  const sources=new Map([[active,m.source]]);
  if(main!==active)sources.set(main,project.entry.source);
  const includes=includeCommand(kind),citations=kind==='cite';
  const unsafe=new Set([main,active]),parents=new Map();
  const read=async path=>{
    if(sources.has(path))return sources.get(path);
    const file=assets.get(path);
    if(!file||file.size>16*1024*1024)return;
    try{return await file.text();}catch{return;}
  };
  const pending=new Set([main,active]);
  if(includes)for(const path of assets.keys())if(tex(path))pending.add(path);
  for(const path of pending){
    const text=await read(path);
    if(text==null)continue;
    if(!tex(path)){
      if(citations&&path.endsWith('.bib'))addBib(choices,text);
      continue;
    }
    const scan=scanDependencies(text,{bareInputs:true});
    if(includes){
      if(scan.document)unsafe.add(path);
      else sources.set(path,text);
    }else if(citations){
      // The active manuscript already knows its body boundaries.
      const parsed=path===active?{start:text.slice(0,m.doc.from),end:text.slice(m.doc.to)}:parseDocument(text);
      for(const file of documentBibliographies(text,parsed)){
        if(file.sourceText!=null)addBib(choices,file.sourceText);
        else for(const {key,title} of file.entries)choices.set(key,title);
      }
    }else{
      const doc=path===active?m.doc:null,parts=doc?null:parseDocument(text);
      collectLabels(choices,doc?text.slice(doc.from,doc.to):text.slice(parts?.start.length??0,text.length-(parts?.end.length??0)));
    }
    for(const dep of scan.dependencies){
      if(!includeCommand(dep.command)&&dep.command!=='subfile'&&
        !(citations&&['addbibresource','bibliography'].includes(dep.command)))continue;
      if(dep.status!=='literal'){
        if(includes)unsafe.add(path);
        continue;
      }
      // A chapter may resolve from either the project entry or its own
      // folder. Reject possible cycles even under the alternative resolution.
      const owners=includes?[main,path,null]:[main,path];
      for(const owner of new Set(owners)){
        const candidate=referenceFilePaths(owner,dep.path,dep.command).find(p=>assets.has(p)||sources.has(p));
        if(!candidate)continue;
        if(!includes){pending.add(candidate);break;}
        if(!parents.has(candidate))parents.set(candidate,new Set());
        parents.get(candidate).add(path);
      }
    }
  }
  if(includes){
    // A cyclic subgraph is unsafe even if it does not already include the
    // current file. Prune leaves, then exclude all ancestors of a cycle.
    const degree=new Map();
    for(const owners of parents.values())for(const owner of owners)degree.set(owner,(degree.get(owner)??0)+1);
    const leaves=new Set([...parents.keys()].filter(p=>!degree.has(p)));
    for(const target of leaves)for(const owner of parents.get(target)??[]){
      degree.set(owner,degree.get(owner)-1);
      if(!degree.get(owner))leaves.add(owner);
    }
    for(const [path,count] of degree)if(count)unsafe.add(path);
    for(const target of unsafe)for(const parent of parents.get(target)??[])unsafe.add(parent);
    const root=main.slice(0,main.lastIndexOf('/')+1);
    for(const path of sources.keys()){
      if(unsafe.has(path)||!path.startsWith(root))continue;
      const relative=path.slice(root.length);
      if(!/^[\p{L}\p{M}\p{N} ._/-]+\.tex$/u.test(relative)||relative!==relative.trim()||relative.split('/').some(s=>s==='.'||s==='..'||!s))continue;
      const commandPath=kind==='include'?relative.slice(0,-4):relative;
      if(kind==='include'&&(/\s/.test(commandPath)||project.entry))continue;
      if(referenceFilePaths(main,commandPath,kind)[0]!==path)continue;
      const local=referenceFilePaths(active,commandPath,kind)[0];
      if(local!==path&&(assets.has(local)||sources.has(local)))continue;
      choices.set(commandPath,path);
    }
  }
  return choices;
}

export function includeEdit(m,kind,path,choices){
  if(!includeCommand(kind)||!choices?.has(path)||!includePosition(m))return;
  const body='\\'+kind+'{'+path+'}'+m.eol.repeat(2);
  return insertObject(m,body+'\\strut{}',false,body.length);
}
