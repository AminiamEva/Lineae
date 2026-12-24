import {graphicsAssetFormat, graphicsReferenceConfiguration, resolveGraphicsReference} from '../project/reference-paths.mjs';

import {eolAt} from '../../latex/eol.mjs';
import {sourceStructure} from '../../latex/source-structure.mjs';

const files = new Map();
let projectFiles = null;
let projectSynced = new Set();
let projectAssetPersister = null;
const projectFileCache = new WeakMap();
const listeners = new Set();
const BIB_METADATA_PREFIX = '% lineae-bib-state:';
const IMAGE_TYPES = {png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',gif:'image/gif',webp:'image/webp',svg:'image/svg+xml'};

function activeFiles() { return projectFiles ?? files; }
function notify() { for (const listener of listeners) listener(); }
function sameAssets(left, right) {
  return left && left.size === right.size && [...right].every(([path, file]) => left.get(path) === file);
}
export function rememberAsset(path,file) {
  if (typeof path !== 'string' || !path || !file) return false;
  activeFiles().set(path,file);
  notify();
  return true;
}
export function projectAssets() { return [...activeFiles().entries()]; }
export function clearProjectAssets() {
  files.clear();projectFiles = null;projectSynced.clear();
  notify();
}
// The active project owns document images: its files replace standalone
// attachments while open, and the standalone map returns when the project closes.
export function setProjectAssets(project) {
  if (!project) {
    if (!projectFiles) return;
    projectFiles = null;projectSynced.clear();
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
  const next = new Map(projectFiles ?? []);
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
  return projectAssetPersister(file, previousPath);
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

export function writeBibliographyMetadata(source, state) {
  const marker = `${BIB_METADATA_PREFIX} ${encode(JSON.stringify(state))}`;
  const line = new RegExp(`^${BIB_METADATA_PREFIX.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}.*(?:\\r?\\n|$)`, 'm');
  const existing=line.exec(source);
  if(existing)return source.replace(line,marker+eolAt(source,existing.index));
  for(const token of sourceStructure(source)){
    if(token.kind!=='begin'||!token.topLevel||token.value!=='\\begin{document}')continue;
    const from=Math.max(source.lastIndexOf('\n',token.index-1),source.lastIndexOf('\r',token.index-1))+1;
    const prefix=source.slice(from,token.index);
    const eol=eolAt(source,token.index);
    const offset=prefix.trim()?token.index:from;
    const separator=offset===from?'':eol;
    return source.slice(0,offset)+separator+marker+eol+source.slice(offset);
  }
  return source;
}

export function readBibliographyMetadata(source) {
  const match = source.match(new RegExp(`^${BIB_METADATA_PREFIX.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s+([^\\r\\n]+)`, 'm'));
  if (!match) return null;
  try {
    const state = JSON.parse(decode(match[1]));
    return state && Array.isArray(state.sources) ? state : null;
  } catch {
    return null;
  }
}
