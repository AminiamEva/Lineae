import {literalEnvironmentClose} from '../latex/source-structure.mjs';
import {codeListing} from '../latex/code-listing.mjs';
import {labelCommandAt} from '../latex/caption-model.mjs';
import {externalDocuments,externalAuxLabels} from '../latex/reference-commands.mjs';
import {dependencyCommands} from '../src/project/dependency-commands.mjs';
import {scanDependencies,literalBinding} from '../src/project/dependencies.mjs';
import {referenceFilePath} from '../src/project/reference-paths.mjs';
import {validKeys} from './parse.mjs';

function collect(items,record){
  if(!validKeys(record.key,false))return;
  const existing=items.get(record.key);
  if(existing)existing.duplicate=true;
  else items.set(record.key,record);
}
function* labelEntries(source,from,to){
  const environments=[];
  for(const token of dependencyCommands(source)){
    if(token.fromDefinition||token.index<from||token.index>=to)continue;
    if(token.value==='\\begin{lstlisting}'){
      // Literal environments are a single token. Their body cannot
      // declare labels, but the listing header can own one.
      const end=literalEnvironmentClose(source,'lstlisting',token.end);
      if(end&&!end.unbounded){
        const listing=codeListing(source.slice(token.index,end.end));
        if(listing?.structured&&listing.label)yield {key:listing.label,equation:false,index:token.index};
      }
      continue;
    }
    if(token.kind==='begin')environments.push(token.value.slice(7,-1));
    if(token.kind==='end')environments.pop();
    if(token.value!=='\\label')continue;
    const key=labelCommandAt(source,token.index)?.value;
    if(!key||key.trim()!==key)continue;
    const equation=environments.some(env=>/^(?:equation|align|flalign|alignat|gather|multline|eqnarray)$/.test(env));
    yield {key,equation,index:token.index};
  }
}

export function labelTaken(m,key,except){
  for(const entry of labelEntries(m.source,m.doc.from,m.doc.to))
    if(entry.index!==except&&entry.key===key)return true;
  return false;
}

export function localReferences(source,from=0,to=source.length){
  const labels=new Map();
  for(const {key,equation} of labelEntries(source,from,to))collect(labels,{key,equation});
  return [...labels.values()];
}

export async function referenceChoices(m,project={},labels){
  const items=new Map(),files=new Map();
  const active=project.path??'main.tex';
  const root=project.entry?.mainFile??active;
  for(const [path,file] of project.assets??[])files.set(path,{path,file});
  files.set(active,{path:active,source:m.source});
  if(root!==active)files.set(root,{path:root,source:project.entry.source});
  const pending=new Set([root,active]);
  // Read only reachable chapters and explicitly named aux files. The live
  // manuscript always wins over a saved copy in the project snapshot.
  for(const path of pending){
    const target=files.get(path);
    let source=target.source;
    if(source==null){
      try{source=await target.file.text();}catch{continue;}
    }
    const records=path===active?(labels??localReferences(source,m.doc.from,m.doc.to)):localReferences(source);
    for(const record of records)collect(items,{...record,path});
    if(!project.assets?.size)continue;
    const scan=scanDependencies(source,{bareInputs:true,subfiles:true});
    for(const dep of scan.dependencies){
      if(dep.status!=='literal'||!['input','include','subfile'].includes(dep.command))continue;
      const file=literalBinding(files,path,dep).target;
      if(file)pending.add(file.path);
    }
    if(path!==root||!source.includes('externaldocument'))continue;
    for(const declaration of externalDocuments(source)){
      const aux=referenceFilePath(path,declaration.file,declaration.command);
      const file=files.get(aux)?.file;
      if(!file)continue;
      let text;
      try{text=await file.text();}catch{continue;}
      for(const label of externalAuxLabels(text,declaration.prefix))
        collect(items,{path:aux,key:label.key,equation:label.type==='equation'});
    }
  }
  return [...items.values()].filter(item=>!item.duplicate);
}

export async function attachReferenceChoices({m,project,name,first,dialog,labels}){
  const {revision,selection}=m;
  const records=await referenceChoices(m,project,labels);
  if(!dialog.open||m.revision!==revision||m.selection!==selection)return;
  if(first.tagName==='SELECT'){
    const previous=first.value;
    // A second chapter can invalidate every initially known key. Keep
    // manual entry available instead of leaving an empty required select.
    if(!records.length){
      const input=document.createElement('input');
      input.name=first.name;input.required=true;input.autocomplete='off';input.spellcheck=false;
      const focus=document.activeElement===first;
      first.replaceWith(input);if(focus)input.focus();
      return;
    }
    first.replaceChildren(...records.map(({key})=>new Option(key,key)));
    if(records.some(item=>item.key===previous))first.value=previous;
    return;
  }
  const list=document.createElement('datalist');
  list.id='folio-reference-keys';
  for(const item of records){
    if(name==='eqref'&&!item.equation)continue;
    const option=new Option(item.key,item.key);
    if(item.path!==project?.path&&project?.path)option.label=item.path;
    list.append(option);
  }
  if(list.options.length){dialog.append(list);first.setAttribute('list',list.id);}
}
