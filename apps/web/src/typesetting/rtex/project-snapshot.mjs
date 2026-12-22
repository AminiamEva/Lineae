import {projectPath} from '../../project/paths.mjs';
import {
  attachedPackagePaths, graphicsReferenceConfiguration, literalGraphicsReferences, referenceFilePath, resolveGraphicsReference,
} from '../../project/reference-paths.mjs';
import {projectResourceReferences} from '../../editor/project-zip.mjs';
import {packageConfiguration,readOptionList} from '../../../latex/packages.mjs';
import {codeListing} from '../../../latex/code-listing.mjs';
import {parseDocument} from '../../../latex/document.mjs';
import {groupEnd,sourceStructure} from '../../../latex/source-structure.mjs';
import {DEFAULT_DOCUMENT_SOURCE} from '../../editor/default-document.mjs';

const encoder = new TextEncoder();

// A cropped shipout changes the PDF's origin. The capture pass can move a
// drawing outside its MediaBox even while reporting its correct dimensions.
// Resolve literal preamble declarations before choosing a fallback PDF.
export function cropsOutputPage(source='') {
  if(!source.includes('standalone') && !source.includes('preview'))return false;
  const trivia=/(?:\s+|%[^\r\n]*(?:\r\n|\r|\n|$))*/y;
  function skip(at){trivia.lastIndex=at;trivia.exec(source);return trivia.lastIndex;}
  for(const token of sourceStructure(source)){
    if(token.kind==='begin' && token.value==='\\begin{document}')break;
    if(!token.topLevel || !['\\documentclass','\\usepackage','\\RequirePackage'].includes(token.value))continue;
    let at=skip(token.end),options='';
    if(source[at]==='['){
      const end=groupEnd(source,at);if(end<0)continue;
      options=source.slice(at+1,end-1);
      at=skip(end);
    }
    if(source[at]!=='{')continue;
    const end=groupEnd(source,at);if(end<0)continue;
    const packages=source.slice(at+1,end-1).split(',').map(name=>name.trim());
    if(token.value==='\\documentclass'?packages[0]==='standalone':
      packages.includes('preview')&&!options.split(',').some(value=>value.trim()==='inactive'))return true;
  }
  return false;
}
const limits = {maxFiles:512, maxSourceBytes:2 * 1024 * 1024, maxFileBytes:16 * 1024 * 1024,
  maxTotalBytes:64 * 1024 * 1024};
const outputDirectories = new Set(['build', 'dist', 'out', 'target', 'node_modules', '__pycache__']);
const generatedFile = /\.(?:aux|log|toc|lof|lot|out|fls|fdb_latexmk|synctex(?:\.gz)?|xdv|dvi|nav|snm|vrb|bcf|run\.xml|blg)$/i;
const cachedFiles=new WeakMap();
const cachedAttachments=new WeakMap();
const hex=buffer=>Array.from(new Uint8Array(buffer),byte=>byte.toString(16).padStart(2,'0')).join('');
const digestHex=async buffer=>hex(await crypto.subtle.digest('SHA-256',buffer));
const endDocument='\\end{document}';
const defaultEmptyBody=DEFAULT_DOCUMENT_SOURCE.slice(0,DEFAULT_DOCUMENT_SOURCE.indexOf(endDocument)).trimEnd();
const defaultWritingPaper=DEFAULT_DOCUMENT_SOURCE.replace(endDocument,'\\thispagestyle{empty}\\null\n'+endDocument);

// An empty body can produce no TeX shipout. Supply writing paper only to
// the renderer. Keep the signature, source bindings and saved bytes keyed
// to the authored document, including when a project stages its main file.
export function withEmptyWritingPaper(snapshot) {
  const {source}=snapshot;
  const document=parseDocument(source);
  if(!document?.end)return snapshot;
  const end=source.length-document.end.length;
  if(!document.blocks.every(block=>{
    const listing=codeListing(block.trim());
    return listing ? block.trim().slice(listing.from,listing.to).trim()==='' :
      block.replace(/%[^\r\n]*/g,'').trim()==='';
  }))return snapshot;
  // The native host recognises its built-in writing sheet byte for byte.
  // Custom preambles can ship pages themselves and need the guarded form.
  const isDefault=source.slice(0,end).trimEnd()===defaultEmptyBody&&source.slice(end).trimEnd()===endDocument;
  const paper=isDefault?defaultWritingPaper:source.slice(0,end)+'\\ifnum\\ReadonlyShipoutCounter=0\\relax\\ifdim\\pagetotal=0pt\\relax'+
    '\\ifvmode\\thispagestyle{empty}\\null\\fi\\fi\\fi'+document.eol+source.slice(end);
  const files=snapshot.files?.some(file=>file.path===snapshot.mainFile)
    ?snapshot.files.map(file=>file.path===snapshot.mainFile?{...file,bytes:Array.from(encoder.encode(paper))}:file)
    :snapshot.files;
  return {...snapshot,source:paper,files};
}

// These files are already-selected inputs. Snapshot preparation does not
// run the tools which originally generated them.
function cacheDirectory(value, fallback) {
  if (value === undefined) return fallback;
  if (value === null) return null;
  const literal=value.replace(/^\{([^{}]*)\}$/, '$1').trim();
  return literal==='.'||literal==='./' ? '' : referenceFilePath(null,literal);
}

function frozenMintedAttachments(source, known, mainFile) {
  if (!/\bminted2?\b/.test(source)) return [];
  const {packages,passedOptions}=packageConfiguration(source,{includeLoadInputs:true});
  const paths=new Set();
  for (const pkg of packages) {
    if (pkg.opaque || !['minted','minted2'].includes(pkg.name)) continue;
    const forwarded=passedOptions.filter(load=>load.name===pkg.name && load.scope==='document' &&
      !load.opaque && load.from<pkg.from).flatMap(load=>load.options);
    const options=[...forwarded,...pkg.effectiveOptions];
    const frozen=options.findLast(option=>option.key==='frozencache');
    if (!frozen || (frozen.value!==null && frozen.value!=='true')) continue;
    const configured=options.findLast(option=>option.key==='cachedir');
    const dirs=configured ? [cacheDirectory(configured.value)] : ['_minted','_minted-'+mainFile.slice(0,-4)];
    for (const dir of dirs) {
      if (dir===null || dir===undefined) continue;
      const prefix=dir?dir+'/':'';
      for (const path of known.keys()) {
        if (path.startsWith(prefix) && /^[a-zA-Z0-9_.-]+\.(?:(?:highlight|style|index)\.minted|pygtex|pygstyle)$/.test(path.slice(prefix.length)))
          paths.add(path);
      }
    }
  }
  return paths;
}

function attachedResourcePaths(source, known, mainFile) {
  const paths=[];
  for (const {command,path,options} of projectResourceReferences(source)) {
    paths.push(path);
    if (command!=='includesvg') continue;
    const parsed=readOptionList(options);
    const directory=parsed.findLast(option=>option.key==='inkscapepath');
    const format=parsed.findLast(option=>option.key==='inkscapeformat');
    if (format && format.value!=='pdf' && format.value!=='{pdf}') continue;
    const dir=cacheDirectory(directory?.value,'svg-inkscape');
    if (dir===null || ['svgdir','svgsubdir','jobdir','jobsubdir'].includes(dir)) continue;
    const name=path.split('/').at(-1).replace(/\.svg$/i,'');
    const prefix=(dir?dir+'/':'')+name+'_svg-';
    for (const extension of ['raw.pdf','tex.pdf','tex.pdf_tex']) {
      const cache=prefix+extension;
      if (known.has(cache)) paths.push(cache);
    }
  }
  paths.push(...frozenMintedAttachments(source,known,mainFile));
  return paths;
}

// A standalone document may reference files from the user's attached folder.
// Stage only dependencies already present as immutable, selected File objects.
export async function nativeAttachedSnapshot(source,attachments,{filename='main.tex',engine}={}) {
  const mainFile='main.tex',files=[],manifest=[];
  const used=new Set(),portable=new Set();
  const known=new Map(attachments.filter(([path])=>{
    try{return path!==mainFile&&projectPath(path)===path;}
    catch{return false;}
  }));
  const pending=known.size?attachedResourcePaths(source,known,mainFile):[];
  // An arXiv-style submission may contain the finished bibliography as
  // its only bibliography input. The standalone buffer is called main.tex
  // internally, even when the file the user opened has a different name.
  const bibliographyPath=filename.split(/[\\/]/).pop().replace(/\.tex$/i,'.bbl');
  if(/\.bbl$/i.test(bibliographyPath)&&known.has(bibliographyPath))pending.push(bibliographyPath);
  if(engine==='xelatex')pending.push(...attachedPackagePaths(source,mainFile,known));
  if((engine==='xelatex'||engine==='lualatex')&&known.size){
    // \includegraphics{plot} may name no extension and live under a
    // \graphicspath directory. Stage the file TeX will actually select.
    const graphics=graphicsReferenceConfiguration(source,{engine,ownerPath:mainFile});
    for(const reference of literalGraphicsReferences(source)){
      const resolution=resolveGraphicsReference(reference.path,{ownerPath:mainFile,config:graphics,assets:known});
      if(resolution.status==='resolved')pending.push(resolution.path);
    }
  }
  let total=encoder.encode(source).byteLength;
  if(total>limits.maxSourceBytes)throw new RangeError('Document source exceeds snapshot limit');
  for(let index=0;index<pending.length;index++){
    const wanted=pending[index].replace(/^\.\//,'');
    const candidates=known.has(wanted)?[wanted]:
      [...known.keys()].filter(path=>path.replace(/\.[^./]+$/,'')===wanted);
    if(candidates.length!==1||used.has(candidates[0]))continue;
    const path=candidates[0],file=known.get(path);
    const key=path.toLowerCase();
    if(portable.has(key))throw new TypeError('Duplicate attached snapshot path');
    used.add(path);portable.add(key);
    if(files.length>=limits.maxFiles-1)throw new RangeError('Too many attached snapshot files');
    const tex=/\.(?:tex|(?:pdf|eps|ps)_tex)$/i.test(path);
    if(file.size>(tex?limits.maxSourceBytes:limits.maxFileBytes))
      throw new RangeError('Attached file exceeds snapshot limit: '+path);
    total+=file.size;
    if(total>limits.maxTotalBytes)throw new RangeError('Attached snapshot exceeds total byte limit');
    let resource=cachedAttachments.get(file);
    if(!resource){
      const bytes=new Uint8Array(await file.arrayBuffer());
      if(bytes.byteLength!==file.size)throw new Error('Attached file changed while preparing the snapshot: '+path);
      resource={bytes:Object.freeze(Array.from(bytes)),digest:await digestHex(bytes)};
      cachedAttachments.set(file,resource);
    }
    files.push({path,bytes:resource.bytes});
    manifest.push([path,resource.digest]);
    if(tex){
      const child=new TextDecoder().decode(Uint8Array.from(resource.bytes));
      pending.push(...attachedResourcePaths(child,known,mainFile));
      if(engine==='xelatex')pending.push(...attachedPackagePaths(child,path,known));
    }
  }
  files.sort((left,right)=>left.path.localeCompare(right.path,'en'));
  manifest.sort(([left],[right])=>left.localeCompare(right,'en'));
  const dependencySignature=files.length?await digestHex(encoder.encode(JSON.stringify(manifest))):'';
  const signature=dependencySignature?await digestHex(encoder.encode(source+'\0'+dependencySignature)):source;
  return {mainFile,source,files,signature,dependencySignature,...(used.has(bibliographyPath)&&{bibliographyPath})};
}

/**
 * Read-only snapshot of the current Project model, not a disk export.
 *
 * In main.js, first reject editor.view.composing/sourceView.composing, then:
 *   if (!sourceView.hidden) sourceView.flush();
 *   else editor.view.domObserver.flush();
 *   projectExplorer.changed();
 *   const snapshot = await nativeProjectSnapshot(projectExplorer.model);
 * Recheck model identity/document generation after awaiting, before opening a
 * native session. Pass source, main_file:mainFile, and files to native open.
 * Send changed snapshots to the same trusted project session. A different
 * project requires trust confirmation.
 *
 * changed() uses the explorer's existing sessions.text()/Project.edit() capture;
 * rich composition edits already update individual dependency drafts. Never use
 * prepareSave()/save(): those format or persist source. This function neither
 * flushes the editor nor changes drafts, baselines, checkpoints, or disk.
 *
 * Text drafts (including resource files with a string draft, e.g. .sty) win over
 * disk. Other files are freshly read via the scoped adapter, retaining its link
 * protections. Membership comes from the model; refresh the explorer explicitly
 * to discover files added outside the application. Options may lower limits.
 */
export async function nativeProjectSnapshot(project, options = {}) {
  if (!(project?.files instanceof Map) || typeof project.adapter?.read !== 'function') {
    throw new TypeError('Expected an open project');
  }
  const bounds = {...limits};
  for (const key of Object.keys(limits)) {
    if (options[key] === undefined) continue;
    if (!Number.isSafeInteger(options[key]) || options[key] < 1 || options[key] > limits[key]) {
      throw new RangeError('Invalid snapshot limit: ' + key);
    }
    bounds[key] = options[key];
  }
  // Moves, saves, and refreshes already serialize through this model promise.
  await project.pendingOperation;
  const projectMainId=project.mainFileId;
  const entryId=options.entryFileId??projectMainId, membership=project.files, fileCount=membership.size;
  const records = [];
  const paths = new Set();
  let main;
  for (const file of membership.values()) {
    const path = file.path;
    if (typeof path !== 'string') throw new TypeError('Invalid project snapshot path');
    const parts = path.split('/');
    if (parts.some(part => part.startsWith('.') && part !== '..' && part !== '.')
        || (!options.includeGeneratedInputs && (parts.slice(0, -1).some(part => outputDirectories.has(part.toLowerCase()))
        || generatedFile.test(path)))) continue;
    if (projectPath(path) !== path) throw new TypeError('Invalid project snapshot path');
    const portablePath = path.toLowerCase();
    if (paths.has(portablePath)) throw new TypeError('Duplicate project snapshot path');
    paths.add(portablePath);
    if (records.length >= bounds.maxFiles) throw new RangeError('Project snapshot has too many files');
    const record = {file, path, draft:file.draft, revision:file.revision, bytes:file.bytes};
    records.push(record);
    if (file.id === entryId) main = record;
  }
  if (!main || main.file.kind !== 'tex' || typeof main.draft !== 'string') {
    throw new TypeError('Project snapshot requires a TeX main document');
  }
  const projectMain=records.find(record=>record.file.id===projectMainId);
  const inherited=options.wrapFragment&&main!==projectMain&&typeof projectMain?.draft==='string'
    ?parseDocument(projectMain.draft):null;
  const fragment=inherited&& !parseDocument(main.draft)
    ?{start:inherited.start,source:main.draft,end:inherited.eol+'\\end{document}'+inherited.eol}:null;
  const source=fragment?fragment.start+fragment.source+fragment.end:main.draft;
  records.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  const files = [], manifest = [];
  let total = 0;
  for (const record of records) {
    const {file,path,bytes:knownBytes}=record;
    const draft=record===main?source:record.draft;
    const cached=cachedFiles.get(file);
    if(cached && ((typeof draft==='string'&&cached.draft===draft) ||
        (typeof draft!=='string'&&options.useModelAssets&&cached.asset===knownBytes))){
      total+=cached.length;
      if(total>bounds.maxTotalBytes)throw new RangeError('Project snapshot exceeds total byte limit');
      if(cached.length>bounds.maxFileBytes)throw new RangeError('Project file exceeds snapshot limit: '+path);
      if(typeof draft==='string'&&cached.length>bounds.maxSourceBytes)throw new RangeError('Project source exceeds snapshot limit: '+path);
      manifest.push([path,cached.length,cached.digest]);files.push({path,bytes:cached.bytes});continue;
    }
    let bytes;
    if (typeof draft === 'string') {
      // Reject oversized strings before allocating their UTF-8 representation.
      if (draft.length > bounds.maxSourceBytes) throw new RangeError('Project source exceeds snapshot limit: ' + path);
      bytes = encoder.encode(draft);
      if (bytes.byteLength > bounds.maxSourceBytes) throw new RangeError('Project source exceeds snapshot limit: ' + path);
    } else {
      try { bytes = options.useModelAssets && knownBytes instanceof Uint8Array ? knownBytes : await project.adapter.read(path); }
      catch { throw new Error('Could not read project snapshot file: ' + path); }
      if (!(bytes instanceof Uint8Array)) throw new TypeError('Invalid project snapshot bytes: ' + path);
    }
    if(bytes.byteLength>bounds.maxFileBytes)throw new RangeError('Project file exceeds snapshot limit: '+path);
    total += bytes.byteLength;
    if (total > bounds.maxTotalBytes) throw new RangeError('Project snapshot exceeds total byte limit');
    // Own the bytes before yielding to hashing; adapters may reuse their buffer.
    const copy = bytes.slice();
    const hash=await digestHex(copy);
    const values=Object.freeze(Array.from(copy));
    manifest.push([path, copy.byteLength,hash]);files.push({path,bytes:values});
    cachedFiles.set(file,{draft,asset:typeof draft!=='string'&&options.useModelAssets?knownBytes:null,
      length:copy.byteLength,digest:hash,bytes:values});
  }
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(JSON.stringify([main.path, manifest])));
  const dependencyDigest=await crypto.subtle.digest('SHA-256',
    encoder.encode(JSON.stringify([main.path,manifest.filter(([path])=>path!==main.path)])));
  if (project.files !== membership || project.mainFileId !== projectMainId || membership.size !== fileCount
      || records.some(({file, path, draft, revision,bytes}) =>
        membership.get(path) !== file || file.path !== path || file.draft !== draft || file.revision !== revision ||
        (options.useModelAssets && file.bytes!==bytes))) {
    throw new Error('Project changed while preparing native preview; try again');
  }
  const signature=hex(digest);
  const dependencySignature=hex(dependencyDigest);
  return {mainFile:main.path,source,files,signature,dependencySignature,...(fragment&&{fragment})};
}
export {limits as nativeSnapshotLimits};
