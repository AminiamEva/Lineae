// Materialise the desktop compiler input in a new private directory for a
// corpus comparison. The independently compiled control uses the original.
import {mkdir, readFile, readdir, stat, writeFile} from 'node:fs/promises';
import {webcrypto} from 'node:crypto';
import path from 'node:path';
import {nativeProjectSnapshot, nativeSnapshotLimits} from '../../../apps/web/src/typesetting/rtex/project-snapshot.mjs';
import {suppliedBibliography} from '../../../apps/web/src/typesetting/rtex/supplied-bibliography.mjs';

const [project, mainFile, destination] = process.argv.slice(2);
globalThis.crypto ??= webcrypto;
if (!destination || path.isAbsolute(mainFile) || mainFile.split(/[\\/]/).includes('..')) {
  throw Error('Expected a project directory, a relative main file, and a fresh staging directory');
}

async function projectFiles(directory, relative, entries, budget) {
  for (const entry of await readdir(directory, {withFileTypes: true})) {
    if (entry.name.startsWith('.')) continue;
    const name = relative + entry.name;
    const absolute = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      if (!await projectFiles(absolute, name + '/', entries, budget)) return false;
      continue;
    }
    if (!entry.isFile()) throw Error('Unexpected non-regular corpus file: ' + name);
    const {size} = await stat(absolute);
    budget.bytes += size;
    if (size > nativeSnapshotLimits.maxFileBytes || entries.length >= nativeSnapshotLimits.maxFiles ||
        budget.bytes > nativeSnapshotLimits.maxTotalBytes) return false;
    entries.push({path: name, absolute});
  }
  return true;
}

async function stage() {
  const entries = [];
  if (!await projectFiles(project, '', entries, {bytes: 0})) return 'snapshot_limit';
  const files = new Map(entries.map(entry => [entry.path, {
    id: entry.path, path: entry.path, kind: /\.tex$/i.test(entry.path) ? 'tex' : 'resource',
  }]));
  const main = files.get(mainFile);
  if (!main) throw Error('Missing snapshot main');
  const decoder = new TextDecoder('utf-8', {fatal: true, ignoreBOM: true});
  main.draft = decoder.decode(await readFile(path.join(project, mainFile)));
  const adapter = {read: name => readFile(path.join(project, name))};
  let snapshot;
  try {
    snapshot = await nativeProjectSnapshot({files, mainFileId: mainFile, adapter}, {includeGeneratedInputs: true});
  } catch (error) {
    if (error instanceof RangeError) return 'snapshot_limit';
    throw error;
  }
  const compiler = suppliedBibliography(snapshot);
  if (!compiler) return 'original_input';
  await mkdir(destination);
  for (const file of compiler.files) {
    const output = path.join(destination, file.path);
    await mkdir(path.dirname(output), {recursive: true});
    await writeFile(output, Uint8Array.from(file.bytes), {flag: 'wx'});
  }
  return 'application_input';
}

console.log(await stage());
