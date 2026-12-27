import {graphicsAssetFormat, graphicsReferenceConfiguration, resolveGraphicsReference} from '../project/reference-paths.mjs';

import {eolAt} from '../../latex/eol.mjs';
import {safeProjectPath} from './project-path.mjs';
import {staticCommands,maskOpaqueSource,skipTrivia} from '../../latex/source-structure.mjs';

const files = new Map();
let projectFiles = null, owner=null;
let projectSynced = new Set();
let projectAssetPersister = null;
const projectFileCache = new WeakMap();
const listeners = new Set();
const BIB_METADATA_PREFIX = '% lineae-bib-state:';
const IMAGE_TYPES = {avif:'image/avif',png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',gif:'image/gif',webp:'image/webp',svg:'image/svg+xml'};

function activeFiles() { return projectFiles ?? files; }
function notify() { for (const listener of listeners) listener(); }
function sameAssets(left, right) {
  return left && left.size === right.size && [...right].every(([path, file]) => left.get(path) === file);
}
export function rememberAsset(path,file) {
  if (!safeProjectPath(path) || !file) return false;
  activeFiles().set(path,file);
  notify();
  return true;
}
export function projectAssets() { return [...activeFiles().entries()]; }
export function clearProjectAssets() {
  files.clear();owner=null;projectFiles = null;projectSynced.clear();
  notify();
}
// The active project owns document images: its files replace standalone
// attachments while open, and the standalone map returns when the project closes.
export function setProjectAssets(project) {
  if (!project) {
    if (!projectFiles) return;
    owner=null;projectFiles = null;projectSynced.clear();
    notify();
    return;
  }
  const synced = new Map();
  for (const file of project.files.values()) {
    if (file.kind !== 'image' || file.missing || !(file.bytes instanceof Uint8Array)) continue;
    let cached = projectFileCache.get(file);
    if (!cached || cached.path !== file.path || cached.bytes !== file.bytes) {
      const name = file.path.split('/').at(-1);
      const extension = name.includes('.') ? name.slice(name.lastIndexOf('.') + 1).toLowerCase() : '';
      cached = {path:file.path, bytes:file.bytes,
        file:new File([file.bytes], name, {type:IMAGE_TYPES[extension] ?? ''})};
      projectFileCache.set(file, cached);
    }
    synced.set(file.path, cached.file);
  }
  const next = new Map(owner===project?projectFiles:[]);
  owner=project;
  for (const path of projectSynced) if (!synced.has(path)) next.delete(path);
  for (const [path, file] of synced) next.set(path, file);
  const wasActive = Boolean(projectFiles);
  projectSynced = new Set(synced.keys());
  if (wasActive && sameAssets(projectFiles, next)) return;
  projectFiles = next;
  notify();
}
export function onAssetsChanged(listener) { listeners.add(listener);return ()=>listeners.delete(listener); }
// The project owns image files on disk. While a project is active, inserted
// figures must be written into its directory tree instead of living only in the
// in-memory attachment map, so the saved .tex reference resolves after reload.
export function setProjectAssetPersister(persister) { projectAssetPersister = persister; }
export async function persistProjectAsset(file, previousPath) {
  if (!projectFiles || !projectAssetPersister) return null;
  const project=owner;
  const path=await projectAssetPersister(file, previousPath);
  return owner===project&&path?path:false;
}
// Resolve a literal graphics reference against the remembered project assets.
// Without options this keeps the historic exact/extensionless behaviour used by
// pickers. Pass a preamble (or a prepared graphics configuration) to apply the
// document's \graphicspath, extension order and driver rules.
export function resolveGraphicsAsset(reference, options = {}) {
  const assets = activeFiles();
  const ownerPath = options.ownerPath ?? null;
  const config = options.config !== undefined ? options.config
    : options.preamble !== undefined
      ? graphicsReferenceConfiguration(options.preamble, {engine: options.engine, ownerPath})
      : null;
  const candidates = options.hasProjectAsset ? path => assets.has(path) || options.hasProjectAsset(path) : assets;
  const resolution = resolveGraphicsReference(reference, {ownerPath, config, assets:candidates});
  const file = resolution.path ? assets.get(resolution.path) ?? null : null;
  const format = resolution.path ? graphicsAssetFormat(resolution.path, {mime: file?.type ?? null, config}) : null;
  let status = resolution.status;
  if (config && format) {
    if (status === 'resolved' && !format.driverLoadable) status = 'unsupported';
    else if (status === 'unsupported' && ['xetex-format','luatex-format'].includes(resolution.reason) && format.driverLoadable) status = 'resolved';
  }
  return {...resolution, status, file, format};
}

export function resolveImageAsset(path, options) {
  const result = resolveGraphicsAsset(path, options);
  return result.status === 'resolved' || result.status === 'unsupported' ? result.file : null;
}

function encode(value) {
  const bytes = new TextEncoder().encode(value);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  if (typeof btoa === 'function') return btoa(binary);
  return Buffer.from(bytes).toString('base64');
}

function decode(value) {
  if (typeof atob === 'function') {
    const binary = atob(value);
    return new TextDecoder().decode(Uint8Array.from(binary, char => char.charCodeAt(0)));
  }
  return Buffer.from(value, 'base64').toString('utf8');
}

// Only a valid marker in the preamble belongs to the library. Body
// examples, opaque files, and unrelated comments stay byte-for-byte intact.
function metadata(source) {
  let opening=-1;
  for(const token of staticCommands(source,{environments:true})){
    if(token.value==='\\begin{document}'||
       token.value==='\\begin'&&source.startsWith('{document}',skipTrivia(source,token.end))){
      opening=token.index;
      break;
    }
    if(token.value==='\\endinput')break;
  }
  const preamble=maskOpaqueSource(opening<0?source:source.slice(0,opening));
  for(const match of preamble.matchAll(/^[\uFEFF \t]*(% lineae-bib-state:[ \t]+(\S+))[ \t]*$/gm)){
    try{
      const state=JSON.parse(decode(match[2]));
      if(Array.isArray(state?.sources)){
        const from=match.index+match[0].indexOf('%');
        return {state,from,to:from+match[1].length};
      }
    }catch{ /* A malformed comment is not ours to replace. */ }
  }
  return {opening};
}

export function writeBibliographyMetadata(source, state) {
  const marker = BIB_METADATA_PREFIX+' '+encode(JSON.stringify(state));
  const {from,to,opening}=metadata(source);
  if(from!==undefined)return source.slice(0,from)+marker+source.slice(to);
  if(opening<0)return source;
  const line=Math.max(source.startsWith('\uFEFF')?1:0,source.lastIndexOf('\n',opening-1)+1,source.lastIndexOf('\r',opening-1)+1);
  const offset=source.slice(line,opening).trim()?opening:line;
  const eol=eolAt(source,opening);
  return source.slice(0,offset)+(offset===line?'':eol)+marker+eol+source.slice(offset);
}

export function readBibliographyMetadata(source) {
  return metadata(source).state??null;
}
