import {groupEnd,skipTrivia,sourceStructure} from '../../latex/source-structure.mjs';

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
// Literal includes inside macro bodies are definitions, not includes of this
// file. Returns the index after the body, or null when the shape is unexpected
// (the generic scan then resumes).
function skipDefinition(source, i, command) {
  if (source[i] === '*') i++;
  i=skipTrivia(source,i);
  if (defFamily.has(command)) {
    const open = source.indexOf('{', i);
    return open < 0 ? source.length : groupEnd(source, open);
  }
  if (source[i] === '{') { i = groupEnd(source, i); if (i < 0) return null; }
  else {
    const name = /^\\[a-zA-Z@]+/.exec(source.slice(i));
    if (!name) return null;
    i += name[0].length;
  }
  let bodyEnd = null, groups = 0;
  while (i < source.length) {
    i=skipTrivia(source,i);
    if (source[i] !== '[' && source[i] !== '{') break;
    const end = groupEnd(source, i);
    if (end < 0) return null;
    if (source[i] === '{') { bodyEnd = end; groups++; }
    i = end;
  }
  if (!groups || (environmentDefinitions.has(command) && groups < 2)) return null;
  return bodyEnd;
}

function isDefinitionCommand(command){
  return defFamily.has(command)||newcommandFamily.has(command)||environmentDefinitions.has(command);
}

export function* dependencyCommands(source,{groupMath=false,literalEnvironments}={}) {
  const conditionals=new Set(), branches=[];
  let skip=0,definitionEnd=0,stop=source.length;
  for(const token of sourceStructure(source,{groupMath,literalEnvironments})){
    if(token.index>=stop)break;
    if(token.index<skip)continue;
    if(token.index<definitionEnd){
      yield {...token,fromDefinition:true};
      continue;
    }
    const command=token.value.slice(1);
    if(token.kind==='command'){
      if(command==='newif'){
        const start=skipTrivia(source,token.end);
        const definition=/^\\(if[a-zA-Z]+)/.exec(source.slice(start));
        if(definition){
          conditionals.add(definition[1]);
          skip=start+definition[0].length;
        }
        continue;
      }
      if(primitiveIf.has(command)||conditionals.has(command)){
        // Unknown conditions keep both arms. Track nesting so an inner else
        // can never switch the known literal branch surrounding it.
        const parent=branches.at(-1)?.inactive??false;
        branches.push({inactive:parent||command==='iffalse',otherwise:parent||command==='iftrue'});
        if(!parent && ['ifdefined','ifx','ifcat','if'].includes(command)){
          skip=token.end;
          for(let i=0;i<(command==='ifdefined'?1:2);i++){
            skip=skipTrivia(source,skip);
            skip+=/^(?:\\[A-Za-z]+|\\[\s\S]|[\s\S])/.exec(source.slice(skip))?.[0].length??0;
          }
        }
        continue;
      }
      if(command==='else' && branches.length){
        const branch=branches.at(-1);
        branch.inactive=branch.otherwise;
        continue;
      }
      if(command==='fi'){branches.pop();continue;}
    }
    if(branches.at(-1)?.inactive)continue;
    if(token.kind==='end' && token.value==='\\end{document}')break;
    if(token.kind==='command'){
      if(command==='string'||command==='noexpand'){
        // The lexer emits a control sequence as one token. Skip only the
        // token starting here, even if the next character is plain text.
        skip=skipTrivia(source,token.end)+1;
        continue;
      }
      if(command==='end' && source.startsWith('{document}',skipTrivia(source,token.end)))break;
      if(command==='endinput'){
        // TeX finishes the current physical line before returning to its caller.
        const lineEnd=source.slice(token.end).search(/[\r\n]/);
        if(lineEnd>=0)stop=token.end+lineEnd;
        continue;
      }
      if(isDefinitionCommand(command)){
        const end=skipDefinition(source,token.end,command);
        if(end>token.end){definitionEnd=end;continue;}
      }
    }
    yield token;
  }
}
