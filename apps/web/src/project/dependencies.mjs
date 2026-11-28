import {dependencyRanges,referenceFilePath} from './reference-paths.mjs';
export {dependencyMatchesPath,dependencySpelling} from './reference-paths.mjs';
const defFamily = new Set(['def','gdef','edef','xdef']);
// Name (braced or control word), optional parameters, then one brace group body.
const newcommandFamily = new Set(['newcommand','renewcommand','providecommand','DeclareRobustCommand',
  'NewDocumentCommand','RenewDocumentCommand','ProvideDocumentCommand','DeclareDocumentCommand',
  'DeclareMathOperator','csdef','csedef','csgdef','csxdef']);
const environmentDefinitions = new Set(['newenvironment','renewenvironment']);
// Only TeX-primitive conditionals consume a \fi; package macros like \ifblank do not.
const primitiveIf = new Set(['if','ifx','ifnum','ifdim','ifodd','ifcase','iftrue','iffalse',
  'ifcat','ifeof','ifhbox','ifvbox','ifvmode','ifhmode','ifmmode','ifinner','ifvoid',
  'ifdefined','ifcsname','ifprimitive','ifincsname','iffontchar','ifpdf','ifpdfprimitive',
  'ifluatex','ifxetex']);
const verbatimEnvironments = new Set(['verbatim','verbatim*','lstlisting','minted','comment',
  'filecontents','filecontents*']);
function scanGroup(source, open) {
  const close = source[open] === '{' ? '}' : source[open] === '[' ? ']' : null;
  if (!close) return null;
  let i = open + 1, depth = 1;
  while (i < source.length && depth) {
    if (source[i] === '\\') { i += 2; continue; }
    if (source[i] === source[open]) depth++;
    if (source[i] === close) depth--;
    if (depth) i++;
  }
  return depth ? null : i + 1;
}
// \iffalse bodies are statically dead text; skip to the matching \fi so literal
// includes inside them never surface as dependencies.
function skipFalseBranch(source, i, conditionals) {
  let depth = 1;
  while (i < source.length) {
    if (source[i] === '%') { while (i < source.length && source[i] !== '\n') i++; continue; }
    if (source[i++] !== '\\') continue;
    const match = /^[a-zA-Z]+/.exec(source.slice(i));
    if (!match) { i++; continue; }
    const command = match[0]; i += command.length;
    if (command === 'fi') { if (--depth === 0) return i; continue; }
    if (primitiveIf.has(command) || conditionals.has(command)) { depth++; continue; }
    if (command === 'csname') {
      while (i < source.length && !source.startsWith('\\endcsname', i)) i++;
      i = Math.min(source.length, i + 10);
      continue;
    }
    if (command === 'verb') { if (source[i] === '*') i++; const delimiter = source[i++]; while (i < source.length && source[i] !== delimiter) i++; i++; continue; }
    if (command === 'begin') {
      const rest = source.slice(i);
      const env = /^(\[[^\]]*\])?\s*\{([^{}]+)\}/.exec(rest);
      if (env && verbatimEnvironments.has(env[2])) {
        const end = source.indexOf('\\end{' + env[2] + '}', i);
        i = end < 0 ? source.length : end + env[2].length + 6;
      }
      continue;
    }
  }
  return source.length;
}
// Literal includes inside macro bodies are definitions, not includes of this
// file. Returns the index after the body, or null when the shape is unexpected
// (the generic scan then resumes).
function skipDefinition(source, i, command) {
  if (source[i] === '*') i++;
  while (i < source.length && /\s/.test(source[i])) i++;
  if (defFamily.has(command)) {
    const open = source.indexOf('{', i);
    return open < 0 ? source.length : scanGroup(source, open);
  }
  if (source[i] === '{') { i = scanGroup(source, i); if (i === null) return null; }
  else {
    const name = /^\\[a-zA-Z@]+/.exec(source.slice(i));
    if (!name) return null;
    i += name[0].length;
  }
  let bodyEnd = null, groups = 0;
  while (i < source.length) {
    while (i < source.length && /\s/.test(source[i])) i++;
    if (source[i] !== '[' && source[i] !== '{') break;
    const end = scanGroup(source, i);
    if (end === null) return null;
    if (source[i] === '{') { bodyEnd = end; groups++; }
    i = end;
  }
  if (!groups || (environmentDefinitions.has(command) && groups < 2)) return null;
  return bodyEnd;
}
// Literal-command metadata only. Macro-generated paths and TeX execution remain unresolved.
export function scanDependencies(source) {
  const dependencies = []; let document = false;
  const conditionals = new Set();
  for (let i=0;i<source.length;) {
    if (source[i] === '%') { while(i<source.length && source[i] !== '\n') i++; continue; }
    if (source[i++] !== '\\') continue;
    const start=i-1, match=/^[a-zA-Z]+/.exec(source.slice(i));
    if (!match) { i++; continue; }
    const command=match[0]; i+=command.length;
    if (command==='verb') { if(source[i]==='*')i++;const delimiter=source[i++];while(i<source.length && source[i]!==delimiter)i++;i++;continue; }
    if (command==='iffalse') { i=skipFalseBranch(source,i,conditionals); continue; }
    if (command==='newif') {
      while (i<source.length && /\s/.test(source[i])) i++;
      const defined=/^\\if[a-zA-Z]+/.exec(source.slice(i));
      if (defined) { conditionals.add(defined[0].slice(1)); i+=defined[0].length; }
      continue;
    }
    if (defFamily.has(command) || newcommandFamily.has(command) || environmentDefinitions.has(command)) {
      const end=skipDefinition(source,i,command);
      if (end !== null) { i=end; continue; }
    }
    while (/\s/.test(source[i] ?? '') && i<source.length) i++;
    if(source[i]==='[') { let depth=1;i++;while(i<source.length && depth){if(source[i]==='[')depth++;if(source[i]===']')depth--;i++;} }
    while(i<source.length && /\s/.test(source[i]))i++;
    if(source[i]!=='{')continue;
    const argumentFrom=++i;let depth=1;
    while(i<source.length && depth){if(source[i]==='\\'){i+=2;continue;}if(source[i]==='{')depth++;if(source[i]==='}')depth--;if(depth)i++;}
    const value=source.slice(argumentFrom,i);i++;
    if(command==='begin' && verbatimEnvironments.has(value)){const end=source.indexOf('\\end{'+value+'}',i);i=end<0?source.length:end+value.length+6;continue;}
    if(command==='documentclass')document=true;
    if(!['input','include','includegraphics','bibliography','addbibresource'].includes(command))continue;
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
        const path=referenceFilePath(root,raw.path,raw.command);
        if(!path) continue;
        const candidate=files.get(path) ?? (raw.command==='includegraphics'?[...files.values()].find(file=>file.path?.replace(/\.[^/.]+$/,'')===path):null);
        if(candidate && !candidate.missing){target=candidate;resolution=label;break;}
      }
      dependency.targetId=target?target.id:null;dependency.status=target?'resolved':'missing';
      dependency.resolution=resolution;
    }
    dependencies.push(dependency);
  }
  return dependencies;
}
