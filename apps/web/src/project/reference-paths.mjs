import {groupEnd,maskOpaqueSource,sourceStructure,staticCommands} from '../../latex/source-structure.mjs';

const relative = value => value.startsWith('./') ? value.slice(2) : value;
const hasSuffix = value => /\.[^/]+$/.test(value);
// Normalized project-relative path for a literal reference. With ownerPath the
// reference resolves against the owning file's directory; without it, the
// project root. Returns null for absolute paths and .. escapes above the root.
export function referenceFilePath(ownerPath, value, command) {
  let path = relative(value);
  if (!path || /[\\:\u0000-\u001f{}#%<>]/.test(path) || path.startsWith('/')) return null;
  if (command === 'externaldocument' || command === 'zexternaldocument') path += '.aux';
  else if (!hasSuffix(path)) {
    if (command === 'input' || command === 'include' || command === 'subfile' || command === 'subfiles') path += '.tex';
    if (command === 'bibliography') path += '.bib';
  }
  if (ownerPath) {
    const dir = ownerPath.includes('/') ? ownerPath.slice(0, ownerPath.lastIndexOf('/') + 1) : '';
    path = dir + path;
  }
  const parts = [];
  for (const part of path.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') { if (!parts.length) return null; parts.pop(); }
    else parts.push(part);
  }
  path = parts.join('/');
  return path || null;
}
export function dependencyMatchesPath(command,value,path) {
  const candidate = relative(value);
  if (!hasSuffix(candidate)) {
    if (command === 'input' || command === 'include') return candidate + '.tex' === path;
    if (command === 'bibliography') return candidate + '.bib' === path;
    if (command === 'includegraphics') return path.replace(/\.[^/.]+$/,'') === candidate;
  }
  return candidate === path;
}
export function dependencySpelling(command,value,path) {
  let spelling = path;
  if (!hasSuffix(relative(value))) {
    if ((command === 'input' || command === 'include') && path.endsWith('.tex')) spelling = path.slice(0,-4);
    if (command === 'bibliography' && path.endsWith('.bib')) spelling = path.slice(0,-4);
    if (command === 'includegraphics') spelling = path.replace(/\.[^/.]+$/,'');
  }
  return (value.startsWith('./') ? './' : '') + spelling;
}
export function dependencyRanges(command,value,offset,start) {
  const pieces = command === 'bibliography' ? Array.from(value.matchAll(/[^,]+/g)) : [{0:value,index:0}];
  return pieces.flatMap(piece => {
    const path = piece[0].trim();
    if (!path) return [];
    const from = offset + piece.index + piece[0].search(/\S/);
    return [{command,path,from,to:from + path.length,start,status:/[\\{}#%]/.test(path) ? 'pending' : 'literal'}];
  });
}

export function packageReferenceIssue(path) {
  if (/^(?:[a-z]:|\/|\\\\)/i.test(path)) return 'external-absolute';
  if (path === '...') return 'placeholder-resource';
  if (path.includes('<<') && path.includes('>>')) return 'template-resource';
  if (/[\\{}#%]/.test(path)) return 'dynamic-resource';
  return null;
}

export function* packageReferences(tex,onlyStatic=false) {
  if (!/\\(?:usepackage|RequirePackage)\b/.test(tex)) return;
  const source=maskOpaqueSource(tex);
  const commands=onlyStatic?staticCommands(source):sourceStructure(source);
  const trivia=/(?:\s+|%[^\r\n]*)*/y;
  function argumentAfter(offset) {
    trivia.lastIndex=offset;
    trivia.exec(source);
    return trivia.lastIndex;
  }
  for (const token of commands) {
    if (!onlyStatic && token.value==='\\begin{document}') break;
    if (token.kind!=='command'||!/^\\(?:usepackage|RequirePackage)$/.test(token.value)) continue;
    let start=argumentAfter(token.end);
    if (source[start]==='[') {
      const end=groupEnd(source,start);
      if (end<0) continue;
      start=argumentAfter(end);
    }
    if (source[start]!=='{') continue;
    const end=groupEnd(source,start);
    if (end<0) continue;
    for (const match of source.slice(start+1,end-1).matchAll(/[^,]+/g)) {
      const path=match[0].trim();
      if (!path) continue;
      const from=start+1+match.index+match[0].search(/\S/);
      yield {path,from,to:from+path.length};
    }
  }
}

export function attachedPackagePaths(tex,ownerPath,assets) {
  const paths=new Set();
  for (const {path} of packageReferences(tex,true)) {
    if (packageReferenceIssue(path)) continue;
    // The kernel appends the package extension even when the name has a dot.
    const file=path.replace(/\s+/g,'')+'.sty';
    const local=referenceFilePath(ownerPath,file);
    if (!local) continue;
    const root=referenceFilePath(null,file);
    if (assets.has(local)) paths.add(local);
    else if (root && assets.has(root)) paths.add(root);
  }
  return paths;
}
