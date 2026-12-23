import {dependencyRanges,referenceFilePaths} from './reference-paths.mjs';
import {skippedDependencyCommand} from './dependency-commands.mjs';
import {literalEnvironmentClose,maskOpaqueSource} from '../../latex/source-structure.mjs';
export {dependencyMatchesPath,dependencySpelling} from './reference-paths.mjs';
// Literal-command metadata only. Macro-generated paths and TeX execution remain unresolved.
export function scanDependencies(source,{subfiles=false,literalEnvironments}={}) {
  source = maskOpaqueSource(source);
  const dependencies = []; let document = false;
  const conditionals = new Set();
  for (let i=0;i<source.length;) {
    if (source[i] === '%') { while(i<source.length && source[i] !== '\n') i++; continue; }
    if (source[i++] !== '\\') continue;
    const start=i-1, match=/^[a-zA-Z]+/.exec(source.slice(i));
    if (!match) { i++; continue; }
    const command=match[0]; i+=command.length;
    if (command==='verb') { if(source[i]==='*')i++;const delimiter=source[i++];while(i<source.length && source[i]!==delimiter)i++;i++;continue; }
    const skipped=skippedDependencyCommand(source,command,i,conditionals);
    if(skipped!==null){i=skipped;continue;}
    while (/\s/.test(source[i] ?? '') && i<source.length) i++;
    if(source[i]==='[') { let depth=1;i++;while(i<source.length && depth){if(source[i]==='[')depth++;if(source[i]===']')depth--;i++;} }
    while(i<source.length && /\s/.test(source[i]))i++;
    if(source[i]!=='{')continue;
    const argumentFrom=++i;let depth=1;
    while(i<source.length && depth){if(source[i]==='\\'){i+=2;continue;}if(source[i]==='{')depth++;if(source[i]==='}')depth--;if(depth)i++;}
    const value=source.slice(argumentFrom,i);i++;
    if(command==='begin'){
      const close=literalEnvironmentClose(source,value,i,false,literalEnvironments);
      if(close){i=close.end;continue;}
    }
    if(command==='documentclass')document=true;
    if(!['input','include','includegraphics','bibliography','addbibresource'].includes(command) &&
       !(subfiles&&command==='subfile'))continue;
    dependencies.push(...dependencyRanges(command,value,argumentFrom,start));
  }
  return {document,dependencies};
}

export function resolveMetadata(files, scans) {
  const dependencies=[];
  for(const [fileId,scan] of scans)for(const raw of scan.dependencies){
    const dependency={...raw,fileId};
    if(raw.status==='literal'){
      // Scan keys are file IDs, but some callers key files by path (id===path).
      const owner=files.get(fileId) ?? [...files.values()].find(file=>file.id===fileId);
      const ownerPath=typeof owner?.path==='string'?owner.path:String(fileId);
      let target=null, resolution='project-root-literal';
      for(const [root,label] of [[ownerPath,'file-relative-literal'],[null,'project-root-literal']]){
        const paths=referenceFilePaths(root,raw.path,raw.command);
        const candidate=paths.map(path=>files.get(path)).find(file=>file&&!file.missing) ??
          (raw.command==='includegraphics'&&paths.length
            ? [...files.values()].find(file=>file.path?.replace(/\.[^/.]+$/,'')===paths[0]) : null);
        if(candidate && !candidate.missing){target=candidate;resolution=label;break;}
      }
      dependency.targetId=target?target.id:null;dependency.status=target?'resolved':'missing';
      dependency.resolution=resolution;
    }
    dependencies.push(dependency);
  }
  return dependencies;
}
