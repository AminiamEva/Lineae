import {scanDependencies,dependencyMatchesPath} from './dependencies.mjs';
import {referenceFilePath,referenceFilePaths} from './reference-paths.mjs';
import {eolAt} from '../../latex/eol.mjs';
import {parseDocument} from '../../latex/document.mjs';

const referenceKinds = new Set(['input','include']);
const directiveEnd = reference => reference.end ?? reference.to + 1;
export const includeEdges = (text,options) => scanDependencies(text,options).dependencies.filter(edge =>
  referenceKinds.has(edge.command) || edge.command==='subfile').map(edge=>{
  let end=edge.to;
  while(end<text.length && /\s/.test(text[end]))end++;
  return {...edge,end:text[end]==='}'?end+1:edge.to+1};
});
export function referenceTarget(project, reference, ownerPath) {
  const file=referenceResource(project,reference,ownerPath);
  return file?.kind==='tex'?file:undefined;
}

export function referenceResource(project, reference, ownerPath) {
  if (!project) return undefined;
  if(reference.command==='subfile'){
    const path=referenceFilePath(ownerPath,reference.path,'subfile');
    const file=path&&(project.files.get(path)??[...project.files.values()].find(item=>item.path===path));
    return file?.kind==='tex'&&!file.missing?file:undefined;
  }
  // Nested files resolve relative to their own directory first, then the root.
  const owners=ownerPath?[ownerPath,null]:[null];
  for (const owner of owners) {
    for (const path of referenceFilePaths(owner,reference.path,reference.command)) {
      const file=project.files.get(path);
      if (file&&!file.missing) return file;
    }
  }
  return Array.from(project.files.values()).find(file => !file.missing && file.kind === 'tex' && dependencyMatchesPath(reference.command, reference.path, file.path));
}
export function wouldCycle(project, owner, target) {
  const pending = [target];
  const visited = new Set();
  while (pending.length) {
    const id = pending.pop();
    if (id === owner) return true;
    if (visited.has(id)) continue;
    visited.add(id);
    for (const reference of includeEdges(project.file(id).draft ?? '')) {
      if (reference.status !== 'literal') continue;
      const file = referenceTarget(project, reference, project.file(id)?.path);
      if (file && !file.missing) pending.push(file.id);
    }
  }
  return false;
}
export function includePath(project,owner,file,command){
  const base=project.file(owner).path;
  const resolves=path=>referenceTarget(project,{command,path},base)?.id===file.id;
  if(resolves(file.path))return file.path;
  const directory=base.split('/').slice(0,-1),target=file.path.split('/');
  while(directory.length&&directory[0]===target[0]){directory.shift();target.shift();}
  const relative='../'.repeat(directory.length)+target.join('/');
  if(resolves(relative))return relative;
  throw new Error('Ambiguous reference');
}

export function addReference(text, path, command = 'input', beforeIndex) {
  if (!path || !referenceKinds.has(command) || /[\\{}%#~\r\n]/.test(path)) throw new Error('Invalid reference');
  const document = parseDocument(text, {fragment:true});
  if (!document) throw new Error('Invalid TeX');
  const before = includeEdges(text)[beforeIndex];
  const offset = before ? before.start : text.length - document.end.length;
  const newline = eolAt(text,offset);
  const base=path.replace(/\.tex$/,'');
  const directive = '\\' + command + '{' + (base&&!base.endsWith('.tex')?base:path) + '}';
  const line=Math.max(text.lastIndexOf('\n',offset-1),text.lastIndexOf('\r',offset-1))+1;
  const indent=text.slice(line,offset);
  if(indent&&/^[ \t]+$/.test(indent)&&offset<text.length)
    return text.slice(0,offset)+directive+newline+indent+text.slice(offset);
  // Do not add a break the text already has on either side: inserting a
  // padded directive next to an existing line ending would leave a blank line.
  const lead = !offset || /[\r\n]/.test(text[offset - 1]) ? '' : newline;
  const trail = offset >= text.length || /[\r\n]/.test(text[offset]) ? '' : newline;
  return text.slice(0, offset) + lead + directive + trail + text.slice(offset);
}
export function removeReference(text, index) {
  const reference = includeEdges(text)[index];
  if (!reference || reference.status !== 'literal') return text;
  let start = reference.start, end = directiveEnd(reference);
  // A directive alone on its line owns that line: remove its ending too so
  // the deletion does not leave the two surrounding breaks as a blank line.
  const lineStart = Math.max(text.lastIndexOf('\n',start-1),text.lastIndexOf('\r',start-1))+1;
  if (!text.slice(lineStart,start).trim()) {
    const ending=/^[ \t]*(?:\r\n?|\n|$)/.exec(text.slice(end));
    if(ending){end+=ending[0].length;start=lineStart;}
  }
  return text.slice(0, start) + text.slice(end);
}
export function setReferenceKind(text, index, command) {
  const reference = includeEdges(text)[index];
  if (!reference || reference.status !== 'literal' || !referenceKinds.has(command)) return text;
  const offset = reference.start + reference.command.length + 1;
  return text.slice(0, reference.start) + '\\' + command + text.slice(offset);
}
export function moveReference(text, from, to) {
  const references = includeEdges(text);
  if (!references[from] || !references[to] || references.some(reference => reference.status !== 'literal')) return text;
  const ordered = references.map(reference => text.slice(reference.start, directiveEnd(reference)));
  ordered.splice(to, 0, ordered.splice(from, 1)[0]);
  return references.reduceRight((result, reference, index) =>
    result.slice(0, reference.start) + ordered[index] + result.slice(directiveEnd(reference)), text);
}
