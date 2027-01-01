import {buildProjectZip, safeProjectPath} from '../src/editor/project-zip.mjs';
import {projectPath, portablePathKey as key, validateProjectText} from '../src/project/paths.mjs';
import {graphicsReferenceConfiguration, graphicsOutputDirectory, referenceFilePath, resolveGraphicsReference} from '../src/project/reference-paths.mjs';
import {scanDependencies} from '../src/project/dependencies.mjs';
import {projectResourceReferences} from '../src/project/resource-references.mjs';

const imageTypes = {png:'image/png', jpg:'image/jpeg', jpeg:'image/jpeg', webp:'image/webp',
  gif:'image/gif', avif:'image/avif', svg:'image/svg+xml'};
const mime = path => imageTypes[/\.(png|jpg|jpeg|webp|gif|avif)$/i.exec(path)?.[1].toLowerCase()];
const utf8 = new TextDecoder('utf-8', {fatal:true, ignoreBOM:true});
const maxBytes = 128 * 1024 * 1024;
const maxEntries = 4096;

function checked(path) {
  if (!safeProjectPath(path) || projectPath(path) !== path) throw new Error('Invalid project path: ' + path);
  return path;
}

function crc32(bytes) {
  let value = 0xffffffff;
  for (const byte of bytes) {
    value ^= byte;
    for (let i = 0; i < 8; i++) value = (value >>> 1) ^ ((value & 1) ? 0xedb88320 : 0);
  }
  return ~value >>> 0;
}

// Stop a stream as soon as it exceeds its declared size. The sum of all
// declared sizes is independently bounded before each allocation.
async function inflate(input, size) {
  const reader = input.stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const bytes = new Uint8Array(size);
  let offset = 0;
  try {
    for (;;) {
      const {done, value} = await reader.read();
      if (done) break;
      if (offset + value.length > size) throw new Error('Invalid ZIP entry size');
      bytes.set(value, offset);
      offset += value.length;
    }
    if (offset !== size) throw new Error('Incomplete ZIP entry');
    return bytes;
  } finally {
    await reader.cancel();
  }
}

// Single-volume ZIP32. Use the central directory for sizes, including
// archives whose local records defer CRC and sizes to data descriptors.
async function readZip(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const view = new DataView(bytes.buffer);
  const u16 = i => view.getUint16(i, true);
  const u32 = i => view.getUint32(i, true);
  const nameAt = (i, size) => utf8.decode(bytes.subarray(i, i + size));
  const require = test => { if (!test) throw new Error('Invalid or unsupported ZIP archive'); };
  let end = bytes.length - 22;
  const first = Math.max(0, end - 65535);
  while (end >= first && (u32(end) !== 0x06054b50 || end + 22 + u16(end + 20) !== bytes.length)) end--;
  require(end >= first);
  const count = u16(end + 10);
  let cursor = u32(end + 16);
  const directory = cursor;
  require(!u32(end + 4) && count === u16(end + 8) && count <= maxEntries && cursor + u32(end + 12) === end);
  const entries = [];
  let total = 0;
  for (let i = 0; i < count; i++) {
    require(cursor + 46 <= end && u32(cursor) === 0x02014b50);
    const flags = u16(cursor + 8), method = u16(cursor + 10), crc = u32(cursor + 16);
    const packed = u32(cursor + 20), size = u32(cursor + 24), nameSize = u16(cursor + 28);
    const local = u32(cursor + 42);
    total += size;
    require(total <= maxBytes && (flags & ~0x80e) === 0 && (method === 0 || method === 8));
    require(!u16(cursor + 34) && local + 30 <= directory && u32(local) === 0x04034b50);
    require(u16(local + 6) === flags && u16(local + 8) === method && u16(local + 26) === nameSize);
    const start = local + 30 + nameSize + u16(local + 28);
    require(start + packed <= directory);
    const path = nameAt(cursor + 46, nameSize);
    require(nameAt(local + 30, nameSize) === path);
    cursor += 46 + nameSize + u16(cursor + 30) + u16(cursor + 32);
    require(cursor <= end);
    if (path.endsWith('/')) {
      checked(path.slice(0, -1));
      require(!size);
      continue;
    }
    checked(path);
    const data = method === 8 ? await inflate(file.slice(start, start + packed), size)
      : bytes.subarray(start, start + packed);
    require(data.length === size && crc32(data) === crc);
    entries.push([path, new Blob([data], {type:mime(path)})]);
  }
  require(cursor === end);
  return entries;
}

async function mainFile(files) {
  const tex = [...files.keys()].filter(path => /\.tex$/i.test(path) && !path.startsWith('__MACOSX/'));
  if (!tex.length) throw new Error('Choose a .tex file or a project containing one.');
  const depth = Math.min(...tex.map(path => path.split('/').length));
  const roots = tex.filter(path => path.split('/').length === depth);
  if (tex.length === 1) return roots[0];
  const main = roots.filter(path => /(^|\/)main\.tex$/i.test(path));
  if (main.length === 1) return main[0];
  // A project can have a loose chapter beside a directory containing
  // the manuscript. Prefer an explicit root, then a unique full document.
  for (const group of [roots, tex.filter(path => path.split('/').length > depth)]) {
    const documents = [];
    for (const path of group) {
      if (scanDependencies(await files.get(path).text()).document) documents.push(path);
    }
    if (documents.length === 1) return documents[0];
    if (documents.length) throw new Error('Multiple TeX files. Name the main document main.tex.');
  }
  if (roots.length === 1) return roots[0];
  throw new Error('Multiple TeX files. Name the main document main.tex.');
}

function* parents(path) {
  for (let i = path.indexOf('/'); i >= 0; i = path.indexOf('/', i + 1)) yield path.slice(0, i);
}

export async function openFiles(fileList) {
  const files = Array.from(fileList);
  if (files.length > maxEntries || files.reduce((sum, f) => sum + f.size, 0) > maxBytes)
    throw new Error('Project exceeds 128 MiB or 4096 files.');
  const zip = files.length === 1 && /\.zip$/i.test(files[0].name);
  const entries = zip ? await readZip(files[0]) : files.map(f => [f.webkitRelativePath || f.name, f]);
  const assets = new Map(), seen = new Set();
  for (const [path, file] of entries) {
    checked(path);
    if (seen.has(key(path))) throw new Error('Duplicate project path: ' + path);
    seen.add(key(path));
    const type = mime(path);
    assets.set(path, type && file.type !== type ? file.slice(0, file.size, type) : file);
  }
  for (const path of seen) {
    for (const parent of parents(path)) if (seen.has(parent)) throw new Error('Conflicting project folder: ' + parent);
  }
  const path = await mainFile(assets);
  const text = utf8.decode(await assets.get(path).arrayBuffer());
  const bom = text.startsWith('\uFEFF');
  assets.delete(path);
  return {path, name:path.split('/').at(-1), bom, source:bom ? text.slice(1) : text,
    assets, zipName:zip ? files[0].name : null};
}

const configurations = new WeakMap();
export function imagePath(project, path, source) {
  const preamble = project.entry?.source ?? source;
  const ownerPath = project.entry?.mainFile ?? project.path ?? null;
  const engine = project.engine === 'xe' ? 'xelatex' : 'lualatex';
  let saved = configurations.get(project);
  if (!saved || saved.source !== preamble || saved.config.ownerPath !== ownerPath || saved.config.engine !== engine) {
    saved = {source:preamble, config:graphicsReferenceConfiguration(preamble, {ownerPath, engine})};
    configurations.set(project, saved);
  }
  return resolveGraphicsReference(path, {assets:project.assets, config:saved.config}).path;
}

export function resolveImage(project, path, source = project.source) {
  const found = imagePath(project, path, source);
  return found && mime(found) ? project.assets.get(found) : null;
}

// The host writes project-relative paths, but TeX resolves image arguments
// from the master file, including when the active editor is on a chapter.
export function imageReference(project,path) {
  const owner=project.entry?.mainFile??project.path??'';
  const base=owner.split('/').slice(0,-1),parts=checked(path).split('/');
  let common=0;
  while(common<base.length&&base[common]===parts[common])common++;
  const relative='../'.repeat(base.length-common)+parts.slice(common).join('/');
  if(referenceFilePath(owner,relative)!==path||/[~^]/.test(relative))throw new Error('Invalid graphic path: '+path);
  return relative;
}

export function addImage(project, file, source = project.source, original) {
  const extension = file.name?.match(/\.(png|jpe?g|webp|gif|avif|svg)$/i)?.[0] ??
    Object.keys(imageTypes).find(ext => imageTypes[ext] === file.type)?.replace(/^/, '.');
  if (!extension) throw new Error('Choose a PNG, JPEG, WebP, GIF, AVIF or SVG image.');
  const stem = (file.name || '').replace(/\.[^.]*$/, '').replace(/[^\p{L}\p{M}\p{N}_.-]+/gu, '-')
    .replace(/^[.-]+|[.-]+$/g, '') || 'image';
  const owner = project.entry?.mainFile ?? project.path ?? '';
  const directory = graphicsOutputDirectory(project.entry?.source ?? source,{ownerPath:owner});
  const root = owner.slice(0, owner.lastIndexOf('/') + 1);
  const files = new Set([...project.assets.keys()].map(key));
  const reserved = new Set(files);
  for (const name of files) for (const parent of parents(name)) reserved.add(parent);
  // A component of the preferred folder can already be a file. The
  // manuscript directory is searched first by both graphics drivers.
  const folder = directory + '/';
  const prefix = directory && ![...parents(key(folder))].some(part => files.has(part)) ? folder : root;
  let path = prefix + stem + extension;
  for (let n = 2; reserved.has(key(path)); n++) path = prefix + stem + '-' + n + extension;
  const reference = imageReference(project,path);
  const type = mime(path);
  project.assets.set(path, file.type === type ? file : file.slice(0, file.size, type));
  (project.added ??= new Set()).add(path);
  if(original){
    const input=addImage(project,original,source);
    (project.imageOriginals??=new Map()).set(path,referenceFilePath(owner,input));
  }
  return reference;
}

export async function saveFiles(project, source, zip = false) {
  validateProjectText(source);
  const name = project.name || 'main.tex';
  const blob = new Blob([project.bom ? '\uFEFF' : '', source], {type:'application/x-tex;charset=utf-8'});
  if (!zip) return {name, blob};

  // A desktop standalone file has an internal main.tex name only for rtex.
  // Its attached folder can also contain the on-disk original or unrelated files.
  const main = checked(project.attachedSnapshot ? name : project.path || name);
  const assets = new Map(project.assets);
  if (project.attachedSnapshot) {
    const {files} = await project.attachedSnapshot(source, assets);
    const selected = new Set(files.map(file => file.path));
    for (const path of assets.keys()) if (!selected.has(path)) assets.delete(path);
  } else if (project.added?.size) {
    // Imported files are never garbage-collected. Keep newly inserted images
    // in memory for Redo, but export only those referenced by the saved source.
    const used = new Set();
    for (const {command, path} of projectResourceReferences(source)) {
      if (command === 'includegraphics' || command === 'includesvg') used.add(imagePath(project, path, source));
    }
    for (const path of project.added) if (!used.has(path)) assets.delete(path);
  }
  // Static WebP/GIF/AVIF are accompanied by a portable PNG for graphicx.
  // Preserve the input byte-for-byte whenever its derived PNG is exported.
  for(const [path,original] of project.imageOriginals??[]){
    if(assets.has(path)&&project.assets.has(original))assets.set(original,project.assets.get(original));
  }
  const entries = [[main, blob]];
  for (const [path, file] of assets) {
    if (key(path) === key(main)) throw new Error('Duplicate project path: ' + path);
    entries.push([checked(path), file]);
  }
  return {name:project.zipName || name.replace(/\.tex$/i, '') + '.zip', blob:await buildProjectZip(entries)};
}
