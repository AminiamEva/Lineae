import {literalEnvironmentClose,sourceStructure} from '../../latex/source-structure.mjs';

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
// Ignore a literal false branch while preserving its matching else branch.
function skipFalseBranch(source, i, conditionals) {
  let depth = 1;
  while (i < source.length) {
    if (source[i] === '%') { while (i < source.length && source[i] !== '\n') i++; continue; }
    if (source[i++] !== '\\') continue;
    const match = /^[a-zA-Z]+/.exec(source.slice(i));
    if (!match) { i++; continue; }
    const command = match[0]; i += command.length;
    if (command === 'else' && depth === 1) return i;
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
      const close = env && literalEnvironmentClose(source,env[2],i);
      if (close) i = close.end;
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

function isDefinitionCommand(command){
  return defFamily.has(command)||newcommandFamily.has(command)||environmentDefinitions.has(command);
}

export function skippedDependencyCommand(source,command,end,conditionals) {
  if(command==='iffalse')return skipFalseBranch(source,end,conditionals);
  if(command==='newif'){
    const definition=/^\s*\\(if[a-zA-Z]+)/.exec(source.slice(end));
    if(definition)conditionals.add(definition[1]);
    return end+(definition?.[0].length??0);
  }
  if(isDefinitionCommand(command))return skipDefinition(source,end,command);
  return null;
}

export function* dependencyCommands(source,{groupMath=false}={}) {
  const conditionals=new Set();
  let skip=0,definitionEnd=0;
  for(const token of sourceStructure(source,{groupMath})){
    if(token.index<skip)continue;
    if(token.kind==='command'){
      const command=token.value.slice(1);
      const end=skippedDependencyCommand(source,command,token.end,conditionals);
      if(end!==null){
        if(isDefinitionCommand(command))definitionEnd=Math.max(definitionEnd,end);
        else skip=end;
        continue;
      }
    }
    yield token.index<definitionEnd ? {...token,fromDefinition:true} : token;
  }
}
