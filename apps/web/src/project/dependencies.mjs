import {bareInputPath,dependencyRanges,graphicSuffixes,graphicsReferenceConfiguration,packageReferences,projectGraphicsDirectory,referenceFilePaths} from './reference-paths.mjs';
import {dependencyCommands} from './dependency-commands.mjs';
import {groupEnd,maskOpaqueSource,skipTrivia} from '../../latex/source-structure.mjs';
export {dependencyMatchesPath,dependencySpelling} from './reference-paths.mjs';
// Literal-command metadata only. Macro-generated paths and TeX execution remain unresolved.
export function scanDependencies(source,{subfiles,literalEnvironments,parent,bareInputs=false}={}) {
  subfiles??=source.includes('subfiles') && [...packageReferences(source,true)].some(ref=>ref.path==='subfiles');
  const graphicspath=source.includes('\\graphicspath') ? graphicsReferenceConfiguration(source).graphicspath : null;
  source = maskOpaqueSource(source);
  const dependencies = []; let document = false;
  let skip=0;
  for(const token of dependencyCommands(source,{literalEnvironments})){
    if(token.index<skip || token.kind!=='command' || token.fromDefinition || token.listing)continue;
    const command=token.value.slice(1);
    let i=skipTrivia(source,token.end);
    if(command==='includegraphics' && source[i]==='*')i=skipTrivia(source,i+1);
    if(source[i]==='['){
      const end=groupEnd(source,i);
      if(end<0)break;
      i=skipTrivia(source,end);
      skip=end;
    }
    if(source[i]!=='{'){
      const bare=bareInputs && command==='input' && bareInputPath(source,i);
      if(bare)dependencies.push(...dependencyRanges(command,bare,i,token.index));
      continue;
    }
    // A nested argument isn't a standalone directive in the include panel.
    const end=groupEnd(source,i);
    if(end<0)break;
    skip=end;
    if(command==='documentclass')document=true;
    if(!['input','include','includegraphics','bibliography','addbibresource'].includes(command) &&
       !((subfiles||(!document&&parent?.subfiles))&&command==='subfile'))continue;
    dependencies.push(...dependencyRanges(command,source.slice(i+1,end-1),i+1,token.index));
  }
  const paths=graphicspath??(!document&&parent?.graphicspath);
  return {document,dependencies,...(paths?.length&&{graphicspath:paths}),...(subfiles&&{subfiles})};
}

export function literalBinding(files,ownerPath,{path,command},{graphicspath}={}) {
  const owners=[ownerPath];
  if(command==='includegraphics'&&graphicspath){
    for(const entry of graphicspath){
      const directory=projectGraphicsDirectory(entry,ownerPath);
      if(directory!==null)owners.push(directory?directory+'/':null);
    }
  }
  owners.push(null);
  for(const owner of owners){
    const resolution=owner?'file-relative-literal':'project-root-literal';
    const paths=referenceFilePaths(owner,path,command);
    const exact=paths.map(name=>files.get(name)).find(file=>file&&!file.missing);
    if(exact)return {target:exact,resolution};
    if(command!=='includegraphics'||!paths.length)continue;
    let target;
    for(const suffix of graphicSuffixes){
      const file=files.get(paths[0]+suffix);
      if(!file||file.missing)continue;
      if(target)return {ambiguous:true,resolution};
      target=file;
    }
    if(target)return {target,resolution};
  }
  return {resolution:'project-root-literal'};
}

export function resolveMetadata(files, scans) {
  const dependencies=[];
  for(const [fileId,scan] of scans){
    if(!scan.dependencies.length)continue;
    const owner=files.get(fileId) ?? [...files.values()].find(file=>file.id===fileId);
    const ownerPath=owner?.path??String(fileId);
    for(const raw of scan.dependencies){
      const dependency={...raw,fileId};
      if(raw.status==='literal'){
        const {target,ambiguous,resolution}=literalBinding(files,ownerPath,raw,scan);
        dependency.targetId=target?.id??null;
        dependency.status=target?'resolved':ambiguous?'pending':'missing';
        dependency.resolution=resolution;
      }
      dependencies.push(dependency);
    }
  }
  return dependencies;
}
