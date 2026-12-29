import {groupEnd,maskOpaqueSource,sourceStructure,staticCommands} from '../../latex/source-structure.mjs';
import {declaredPackages,graphicsConfiguration} from '../../latex/packages.mjs';
import {dependencyCommands} from './dependency-commands.mjs';

const relative = value => value.startsWith('./') ? value.slice(2) : value;
const hasSuffix = value => /\.[^/]+$/.test(value);
const isTexInput = command => command === 'input' || command === 'include';
export function primaryReferenceName(value,command) {
  if (isTexInput(command) && !value.endsWith('.tex')) return value+'.tex';
  if (command==='bibliography' && !value.endsWith('.bib')) return value+'.bib';
  return value;
}
// Normalized project-relative path for a literal reference. With ownerPath the
// reference resolves against the owning file's directory; without it, the
// project root. Returns null for absolute paths and .. escapes above the root.
export function referenceFilePath(ownerPath, value, command) {
  let path = relative(value);
  if (!path || /[\\:\u0000-\u001f{}#%<>]/.test(path) || path.startsWith('/')) return null;
  if (command === 'externaldocument' || command === 'zexternaldocument') path += '.aux';
  else if ((command === 'subfile' || command === 'subfiles') && !hasSuffix(path)) path += '.tex';
  else path=primaryReferenceName(path,command);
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
// LaTeX tries the .tex form first, even when the basename contains a dot.
// A literal \input can fall back to the exact resource; \include adds .tex.
export function referenceFilePaths(ownerPath,value,command) {
  const primary=referenceFilePath(ownerPath,value,command);
  if(!primary)return [];
  const literal=command==='input' ? referenceFilePath(ownerPath,value) : primary;
  return literal&&literal!==primary ? [primary,literal] : [primary];
}

export function dependencyMatchesPath(command,value,path) {
  if (isTexInput(command) || command==='subfile' || command==='bibliography') return referenceFilePaths(null,value,command).includes(path);
  const candidate = relative(value);
  if (command === 'includegraphics' && !hasSuffix(candidate)) return path.replace(/\.[^/.]+$/,'') === candidate;
  return candidate === path;
}
export function dependencySpelling(command,value,path) {
  let spelling = path;
  if ((isTexInput(command)||command==='subfile') && !value.endsWith('.tex') && path.endsWith('.tex')) spelling = path.slice(0,-4);
  else if (command==='bibliography' && !value.endsWith('.bib') && path.endsWith('.bib')) spelling=path.slice(0,-4);
  else if (command==='includegraphics' && !hasSuffix(relative(value))) spelling=path.replace(/\.[^/.]+$/,'');
  return (value.startsWith('./') ? './' : '') + spelling;
}
// A macro or grouping token following the prefix makes the filename dynamic.
export function bareInputPath(source,at) {
  return /^[^\s\\{}%#~"]+(?=\s|%|$)/.exec(source.slice(at))?.[0];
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

export function* packageReferences(tex,onlyStatic=false,includeClasses=false) {
  if (!/\\(?:usepackage|RequirePackage|documentclass|LoadClass|LoadClassWithOptions)\b/.test(tex)) return;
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
    if (token.kind!=='command') continue;
    if (token.value==='\\endinput' && token.topLevel) break;
    const isClass=includeClasses && /^\\(?:documentclass|LoadClass|LoadClassWithOptions)$/.test(token.value);
    if (!isClass && !/^\\(?:usepackage|RequirePackage)$/.test(token.value)) continue;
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
      yield {path,from,to:from+path.length,...(isClass&&{isClass})};
    }
  }
}

export function attachedPackagePaths(tex,ownerPath,assets) {
  const paths=new Set();
  for (const {path,isClass} of packageReferences(tex,true,true)) {
    if (packageReferenceIssue(path)) continue;
    // The kernel appends the package extension even when the name has a dot.
    const file=path.replace(/\s+/g,'')+(isClass?'.cls':'.sty');
    const local=referenceFilePath(ownerPath,file);
    if (!local) continue;
    const root=referenceFilePath(null,file);
    if (assets.has(local)) paths.add(local);
    else if (root && assets.has(root)) paths.add(root);
  }
  return paths;
}

// XeTeX's default graphics driver (xetex.def) owns both the extension order and
// the extension-to-type rules. Keep them here so resolution cannot silently
// substitute pdftex's rules when the document runs under xelatex.
const XETEX_DEFAULT_EXTENSIONS = Object.freeze([
  '.pdf','.PDF','.ai','.AI',
  '.png','.PNG','.jpg','.JPG','.jpeg','.JPEG','.jp2','.JP2','.jpf','.JPF','.bmp','.BMP',
  '.ps','.PS','.eps','.EPS','.mps','.MPS',
]);
const XETEX_DRIVER_TYPES = new Set(['pdf','bmp','eps','mps']);
// luatex.def checks these names in order for an extensionless graphics argument.
const LUATEX_DEFAULT_EXTENSIONS = Object.freeze([
  '.pdf','.png','.jpg','.mps','.jpeg','.jbig2','.jb2',
  '.PDF','.PNG','.JPG','.JPEG','.JBIG2','.JB2',
]);
const LUATEX_DRIVER_TYPES = new Set(['pdf','png','jpg','mps','jbig2']);
const XETEX_RASTER_EXTENSIONS = new Set(['.png','.jpg','.jpeg','.bmp','.jp2','.jpf']);
const XETEX_RASTER_MIME = new Set(['image/png','image/jpeg','image/jpg','image/pjpeg','image/bmp','image/x-ms-bmp']);
export const BROWSER_IMAGE_EXTENSIONS = Object.freeze(['.png','.jpg','.jpeg','.webp','.gif','.avif']);
// Metadata has no active driver. Keep ambiguous bases unresolved instead of
// choosing by directory enumeration order or silently picking an engine.
export const graphicSuffixes = new Set([...XETEX_DEFAULT_EXTENSIONS,...LUATEX_DEFAULT_EXTENSIONS,...BROWSER_IMAGE_EXTENSIONS,'.svg']);
const BROWSER_IMAGE_MIME = new Set(['image/png','image/jpeg','image/jpg','image/pjpeg',
  'image/webp','image/gif','image/avif']);

function graphicsRule(type,readFile,driverDefault=true) {
  return {type,readFile,command:'',driverDefault};
}

function xetexDefaultRules() {
  const rules=new Map();
  for(const ext of XETEX_DEFAULT_EXTENSIONS){
    const lower=ext.toLowerCase();
    const type=lower==='.pdf'||lower==='.ai'?'pdf':
      lower==='.ps'||lower==='.eps'?'eps':lower==='.mps'?'mps':'bmp';
    rules.set(ext,graphicsRule(type,ext));
  }
  rules.set('*',graphicsRule('eps','*'));
  return rules;
}

function luatexDefaultRules() {
  return new Map(LUATEX_DEFAULT_EXTENSIONS.map(extension=>{
    const name=extension.slice(1).toLowerCase();
    const type=name==='jpeg'?'jpg':name==='jb2'?'jbig2':name;
    return [extension,graphicsRule(type,extension)];
  }));
}

function skipTrivia(source,index) {
  const trivia=/(?:\s+|%[^\r\n]*(?:\r\n|\r|\n|$))*/y;
  trivia.lastIndex=index;
  trivia.exec(source);
  return trivia.lastIndex;
}

function stripComments(source) {
  return String(source??'').replace(/\\[\\%]|%[^\r\n]*/g,token=>token.startsWith('%')?'':token);
}

function graphicsDeclarationGroups(preamble) {
  const text=String(preamble??'');
  const visible=text.replace(/\\[\\%]|%[^\r\n]*/g,token=>token.startsWith('%')?' '.repeat(token.length):token);
  const masked=maskOpaqueSource(visible),found=[];
  for(const token of sourceStructure(masked)){
    if(token.kind==='invalid')break;
    if(token.kind==='begin'&&token.topLevel&&token.value==='\\begin{document}')break;
    if(token.kind!=='command'||!token.topLevel)continue;
    const name=/^\\(graphicspath|DeclareGraphicsExtensions|DeclareGraphicsRule)$/.exec(token.value)?.[1];
    if(!name)continue;
    let cursor=skipTrivia(masked,token.end);
    if(masked[cursor]!=='{')continue;
    const firstEnd=groupEnd(masked,cursor);
    if(firstEnd<0)continue;
    const groups=[text.slice(cursor+1,firstEnd-1)];
    cursor=firstEnd;
    if(name==='DeclareGraphicsRule'){
      let complete=true;
      for(let index=0;index<3;index++){
        cursor=skipTrivia(masked,cursor);
        if(masked[cursor]!=='{'){complete=false;break;}
        const end=groupEnd(masked,cursor);
        if(end<0){complete=false;break;}
        groups.push(text.slice(cursor+1,end-1));
        cursor=end;
      }
      if(!complete)continue;
    }
    found.push({name,groups});
  }
  return found;
}

export function parseGraphicsPathArgument(raw) {
  const source=stripComments(raw),entries=[];
  let cursor=0;
  while(cursor<source.length){
    cursor=skipTrivia(source,cursor);
    if(cursor>=source.length)break;
    if(source[cursor]!=='{')return {entries:null,dynamic:true};
    const end=groupEnd(source,cursor);
    if(end<0)return {entries:null,dynamic:true};
    const value=source.slice(cursor+1,end-1);
    if(/[\\#{}~]/.test(value))return {entries:null,dynamic:true};
    if(value)entries.push(value);
    cursor=end;
  }
  return {entries,dynamic:false};
}

function parseGraphicsExtensionsArgument(raw) {
  const source=stripComments(raw).replace(/\s+/g,'');
  if(/[\\#{}~]/.test(source))return {extensions:null,dynamic:true};
  return {extensions:source.split(',').filter(Boolean),dynamic:false};
}

function literalRulePart(value) {
  return !/[\\#{}~]/.test(value);
}

export function projectGraphicsDirectory(entry,ownerPath) {
  if(!entry||/^[\\/]|^[A-Za-z]:/.test(entry))return null;
  const dir=ownerPath?.includes('/')?ownerPath.slice(0,ownerPath.lastIndexOf('/')+1):'';
  const parts=[];
  for(const part of (dir+entry).split('/')){
    if(!part||part==='.')continue;
    if(part==='..'){if(!parts.length)return null;parts.pop();continue;}
    if(/[\u0000-\u001f]/.test(part))return null;
    parts.push(part);
  }
  return parts.join('/');
}

// Source-backed graphics configuration for one owner file. `graphicspath`
// entries are ordered and resolved relative to the referencing file, matching
// TeX's current-directory-first search. A non-literal declaration is reported
// instead of being replaced by a guess.
export function graphicsReferenceConfiguration(preamble='',{engine='xelatex',ownerPath=null,fragment=''}={}) {
  const text=String(preamble??'');
  const packages=declaredPackages(text);
  const graphics=graphicsConfiguration(text,{engine});
  const epsfig=packages.has('epsfig');
  const grffile=packages.has('grffile');
  const defaultDriver=engine==='lualatex'?'luatex':'xetex';
  const synthesised=!graphics&&(epsfig||grffile)
    ? {interface:'graphicx',driver:defaultDriver,supported:true,explicitDriver:null}
    : graphics;
  const driver=synthesised?.driver??defaultDriver;
  const lua=driver==='luatex';
  const supported=synthesised?.supported!==false&&driver===defaultDriver;
  let graphicspath=[],graphicspathDynamic=false;
  let extensions=[...(lua?LUATEX_DEFAULT_EXTENSIONS:XETEX_DEFAULT_EXTENSIONS)],extensionsDynamic=false;
  const rules=lua?luatexDefaultRules():xetexDefaultRules();
  let rulesDynamic=false;
  const declarations=graphicsDeclarationGroups(text);
  if(fragment)declarations.push(...graphicsDeclarationGroups(fragment));
  for(const declaration of declarations){
    if(declaration.name==='graphicspath'){
      const parsed=parseGraphicsPathArgument(declaration.groups[0]);
      graphicspathDynamic=parsed.dynamic;
      graphicspath=parsed.dynamic?null:parsed.entries;
    }else if(declaration.name==='DeclareGraphicsExtensions'){
      const parsed=parseGraphicsExtensionsArgument(declaration.groups[0]);
      extensionsDynamic=parsed.dynamic;
      extensions=parsed.dynamic?null:parsed.extensions;
    }else{
      const [ext,type,readFile,command]=declaration.groups;
      if(!literalRulePart(ext)){rulesDynamic=true;continue;}
      const rule={type,readFile,command,driverDefault:false};
      if(!literalRulePart(type))rule.typeDynamic=true;
      if(!literalRulePart(readFile)&&readFile!=='*')rule.readFileDynamic=true;
      rules.set(ext.trim(),rule);
    }
  }
  const searchDirectories=[ownerDirectory(ownerPath)];
  if(graphicspath)for(const entry of graphicspath){
    const directory=projectGraphicsDirectory(entry,ownerPath);
    if(directory===null||searchDirectories.includes(directory))continue;
    searchDirectories.push(directory);
  }
  return {
    engine,driver,supported,interface:synthesised?.interface??null,
    loaded:Boolean(synthesised)||epsfig||grffile,epsfig,grffile,
    ownerPath:ownerPath??null,searchDirectories,
    graphicspath,graphicspathDynamic,extensions,extensionsDynamic,
    rules,rulesDynamic,
    driverTypes:lua?LUATEX_DRIVER_TYPES:driver==='xetex'?XETEX_DRIVER_TYPES:new Set(),
  };
}

// Directory a newly inserted figure belongs to. The first literal
// \graphicspath entry (relative to the owning file) wins, mirroring the order
// TeX searches; without a usable entry the project root is used. A dynamic
// declaration is not guessed: its figures stay at the root.
export function graphicsOutputDirectory(preamble='',{ownerPath=null}={}) {
  const config=graphicsReferenceConfiguration(preamble,{ownerPath});
  if(!config.graphicspath?.length)return '';
  for(const entry of config.graphicspath){
    const directory=projectGraphicsDirectory(entry,ownerPath);
    if(directory!==null)return directory;
  }
  return '';
}

function assetExists(assets,path) {
  if(typeof assets==='function')return Boolean(assets(path));
  if(assets instanceof Map||assets instanceof Set)return assets.has(path);
  return Boolean(assets?.has?.(path));
}

function assetKeys(assets) {
  if(assets instanceof Map)return [...assets.keys()];
  if(assets instanceof Set)return [...assets];
  return [];
}

function ownerDirectory(ownerPath) {
  return ownerPath?.includes('/')?ownerPath.slice(0,ownerPath.lastIndexOf('/')):'';
}

function joinProjectPath(directory,relative) {
  let path=relative.startsWith('./')?relative.slice(2):relative;
  if(directory)path=(directory.endsWith('/')?directory:directory+'/')+path;
  const parts=[];
  for(const part of path.split('/')){
    if(!part||part==='.')continue;
    if(part==='..'){if(!parts.length)return null;parts.pop();continue;}
    if(/[\u0000-\u001f]/.test(part))return null;
    parts.push(part);
  }
  return parts.join('/')||null;
}

function joinOwnerPath(ownerPath,relative) {
  return joinProjectPath(ownerDirectory(ownerPath),relative);
}

function extensionOf(path) {
  const base=path.slice(path.lastIndexOf('/')+1);
  const dot=base.lastIndexOf('.');
  return dot>0?base.slice(dot):null;
}

function referenceProblem(reference) {
  if(typeof reference!=='string'||!reference.trim())return 'empty';
  if(/[\u0000-\u001f]/.test(reference))return 'invalid';
  if(reference.includes('\\')||/[#%~]/.test(reference))return 'dynamic';
  if(/^[\\/]|^[A-Za-z]:/.test(reference))return 'absolute';
  return null;
}

function ruleFor(config,extension) {
  if(!extension)return null;
  return config.rules.get(extension)??null;
}

function defaultRuleFor(config,extension) {
  if(!extension)return null;
  return config.rules.get(extension)??config.rules.get('*')??null;
}

function probe(assets,directories,relative) {
  for(const directory of directories){
    const path=joinProjectPath(directory,relative);
    if(path&&assetExists(assets,path))return path;
  }
  return null;
}

function unresolved(config,reference,candidates=[]) {
  return config.graphicspathDynamic
    ? {status:'pending',reason:'dynamic-graphicspath',reference,candidates}
    : {status:'missing',reason:'no-candidate',reference,candidates};
}

function resolved(config,path,reference,extra={}) {
  const base={path,reference,extension:extensionOf(path),candidates:[path],...extra};
  if(!config)return {status:'resolved',...base};
  const format=graphicsAssetFormat(path,{config});
  return format.driverLoadable
    ? {status:'resolved',...base}
    : {status:'unsupported',reason:config.driver==='luatex'?'luatex-format':'xetex-format',...base};
}

function extensionCandidates(assets,directories,value) {
  const candidates=[];
  for(const directory of directories){
    const base=joinProjectPath(directory,value);
    if(!base)continue;
    for(const path of assetKeys(assets)){
      if(!path.startsWith(base+'.')||path.slice(base.length).includes('/'))continue;
      if(!candidates.includes(path))candidates.push(path);
    }
  }
  return candidates;
}

// Ordered resolution following graphics.sty: current directory then
// \graphicspath, \DeclareGraphicsExtensions order, and \DeclareGraphicsRule
// fallback for names whose last dot is not a declared extension.
export function resolveGraphicsReference(reference,{ownerPath=null,config=null,assets=()=>false}={}) {
  const problem=referenceProblem(reference);
  if(problem==='dynamic')return {status:'pending',reason:'dynamic-reference',reference:reference??''};
  if(problem)return {status:'missing',reason:problem,reference:reference??''};
  const value=reference.trim();
  if(!config){
    const exact=joinOwnerPath(ownerPath,value);
    if(extensionOf(value)&&exact&&assetExists(assets,exact))
      return {status:'resolved',path:exact,reference:value,extension:extensionOf(exact),rule:null,candidates:[exact]};
    if(extensionOf(value))return {status:'missing',reason:'no-candidate',reference:value,candidates:[]};
    const candidates=extensionCandidates(assets,[ownerDirectory(ownerPath)],value);
    if(candidates.length===1)
      return {status:'resolved',path:candidates[0],reference:value,extension:extensionOf(candidates[0]),rule:null,candidates};
    return candidates.length>1
      ? {status:'ambiguous',reason:'multiple-candidates',reference:value,candidates}
      : {status:'missing',reason:'no-candidate',reference:value,candidates};
  }
  if(!config.supported)return {status:'unsupported',reason:'graphics-driver',reference:value};
  const directories=config.searchDirectories??[];
  const explicit=extensionOf(value);
  if(explicit){
    const direct=probe(assets,directories,value);
    if(direct){
      const rule=ruleFor(config,explicit);
      if(rule)return resolved(config,direct,value,{rule});
      // An undeclared extension is retried as part of the base name, exactly as
      // graphics.sty does for names whose dots are not file extensions.
    }
    const extensions=config.extensions;
    if(extensions){
      for(const extension of extensions){
        const path=probe(assets,directories,value+extension);
        if(path)return resolved(config,path,value,{rule:defaultRuleFor(config,extensionOf(path))});
      }
    }else if(config.extensionsDynamic){
      const found=extensionCandidates(assets,directories,value);
      if(found.length===1)return resolved(config,found[0],value,{rule:null});
      if(found.length>1)return {status:'ambiguous',reason:'multiple-candidates',reference:value,candidates:found};
    }
    if(direct){
      const fallback=config.rules.get('*');
      if(fallback)return resolved(config,direct,value,{rule:fallback});
      return {status:'unsupported',reason:'unknown-extension',path:direct,reference:value,
        extension:explicit,rule:null,candidates:[direct]};
    }
    return unresolved(config,value);
  }
  const extensions=config.extensions;
  if(extensions){
    for(const extension of extensions){
      const path=probe(assets,directories,value+extension);
      if(path)return resolved(config,path,value,{rule:defaultRuleFor(config,extensionOf(path))});
    }
    return unresolved(config,value);
  }
  // The extension list itself is not literal. A unique candidate is still safe;
  // more than one would require guessing the order and must stay unresolved.
  const candidates=extensionCandidates(assets,directories,value);
  if(candidates.length===1)return resolved(config,candidates[0],value,{rule:null});
  return candidates.length>1
    ? {status:'ambiguous',reason:'multiple-candidates',reference:value,candidates}
    : unresolved(config,value,candidates);
}

// Literal \includegraphics and \epsfig file arguments, in source order. Macro
// arguments are omitted: they stay source-backed and cannot be staged as a
// concrete file.
export function* literalGraphicsReferences(tex) {
  const text=String(tex??'');
  const visible=text.replace(/\\[\\%]|%[^\r\n]*/g,token=>token.startsWith('%')?' '.repeat(token.length):token);
  const source=maskOpaqueSource(visible);
  for(const token of dependencyCommands(source,{groupMath:true})){
    if(token.kind==='invalid')break;
    if(token.kind!=='command'||(token.value!=='\\includegraphics'&&token.value!=='\\epsfig'))continue;
    let cursor=skipTrivia(source,token.end);
    if(token.value==='\\includegraphics'&&source[cursor]==='*')cursor=skipTrivia(source,++cursor);
    while(token.value==='\\includegraphics'&&source[cursor]==='['){
      const end=groupEnd(source,cursor);
      if(end<0)break;
      cursor=skipTrivia(source,end);
    }
    if(source[cursor]!=='{')continue;
    const end=groupEnd(source,cursor);
    if(end<0)continue;
    const value=text.slice(cursor+1,end-1);
    if(token.value==='\\includegraphics'){
      if(!value.trim()||/[\\{}#%~\r\n]/.test(value))continue;
      yield {command:'includegraphics',path:value.trim(),...(token.fromDefinition&&{fromDefinition:true})};
      continue;
    }
    const keyval=stripComments(value);
    let file=null;
    for(const match of keyval.matchAll(/(?:^|,)\s*(?:file|figure)\s*=\s*(?:\{([^{}]*)\}|([^,]*))/g))
      file=(match[1]??match[2]??'').trim();
    if(file&&!/[\\{}#%~\r\n]/.test(file))yield {command:'epsfig',path:file,...(token.fromDefinition&&{fromDefinition:true})};
  }
}

// Browser decoding and XeTeX loading are different questions: a PDF previews
// only after compilation, and webp/gif/avif are browser-supported but have no
// xetex.def type. Report both instead of treating "previewable" as "loadable".
export function graphicsAssetFormat(path,{mime=null,config=null}={}) {
  const rawExtension=extensionOf(path??'')??'';
  const extension=rawExtension.toLowerCase();
  const specificRule=config?config.rules.get(rawExtension)??null:null;
  const rule=config?defaultRuleFor(config,rawExtension):null;
  const type=rule?.type??null;
  const declaredByUser=Boolean(rule&&!rule.driverDefault);
  const browserDecodable=BROWSER_IMAGE_EXTENSIONS.includes(extension)||
    (mime?BROWSER_IMAGE_MIME.has(String(mime).toLowerCase()):false);
  let xetexLoadable=false;
  if(type==='pdf')xetexLoadable=Boolean(rule);
  else if(type==='eps'||type==='mps')xetexLoadable=declaredByUser||
    (Boolean(specificRule)&&['.eps','.ps','.mps'].includes(extension));
  else if(type==='bmp')xetexLoadable=declaredByUser||XETEX_RASTER_EXTENSIONS.has(extension)||
    (mime?XETEX_RASTER_MIME.has(String(mime).toLowerCase()):false);
  const driverLoadable=config?.driver==='luatex'?config.driverTypes.has(type):xetexLoadable;
  return {extension:rawExtension||null,type,browserDecodable,xetexLoadable,driverLoadable};
}
