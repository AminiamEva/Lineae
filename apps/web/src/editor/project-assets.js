import {graphicsAssetFormat, graphicsReferenceConfiguration, resolveGraphicsReference} from '../project/reference-paths.mjs';

import {eolAt} from '../../latex/eol.mjs';
import {sourceStructure} from '../../latex/source-structure.mjs';

const files = new Map();
const listeners = new Set();
const BIB_METADATA_PREFIX = '% lineae-bib-state:';

export function rememberAsset(path,file) {
  if (typeof path !== 'string' || !path || !file) return false;
  files.set(path,file);
  for(const listener of listeners)listener();
  return true;
}
export function projectAssets() { return [...files.entries()]; }
export function clearProjectAssets() { files.clear();for(const listener of listeners)listener(); }
export function onAssetsChanged(listener) { listeners.add(listener);return ()=>listeners.delete(listener); }
// Resolve a literal graphics reference against the remembered project assets.
// Without options this keeps the historic exact/extensionless behaviour used by
// pickers. Pass a preamble (or a prepared graphics configuration) to apply the
// document's \graphicspath, extension order and driver rules.
export function resolveGraphicsAsset(reference, options = {}) {
  const ownerPath = options.ownerPath ?? null;
  const config = options.config !== undefined ? options.config
    : options.preamble !== undefined
      ? graphicsReferenceConfiguration(options.preamble, {engine: options.engine, ownerPath})
      : null;
  const resolution = resolveGraphicsReference(reference, {ownerPath, config, assets: files});
  const file = resolution.path ? files.get(resolution.path) ?? null : null;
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
