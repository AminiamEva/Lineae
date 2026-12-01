import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Project} from '../apps/web/src/project/project.mjs';
import {RecoveryStore} from '../apps/web/src/project/recovery.mjs';
import {composeProject} from '../apps/web/src/project/include-document.mjs';

const encoder = new TextEncoder();
const BOM = [0xEF, 0xBB, 0xBF];
const bytes = text => encoder.encode(text);
const withBom = text => new Uint8Array([...BOM, ...bytes(text)]);
const read = value => new TextDecoder().decode(value);

function fixture(files) {
  const disk = new Map(Object.entries(files));
  const adapter = {
    async list() { return [...disk.keys()].map(path => ({path, kind: 'file'})); },
    async read(path) { return disk.get(path).slice(); },
    async write(path, value) { disk.set(path, value.slice()); },
  };
  return {disk, adapter};
}

test('BOM files open with a BOM-free draft and keep exact disk bytes', async () => {
  const {disk, adapter} = fixture({'main.tex': withBom('\\documentclass{article}\n\\begin{document}\nText.\n\\end{document}\n')});
  const project = await new Project(adapter).open();
  const file = project.file(project.mainFileId);
  assert.equal(file.hadBom, true);
  assert.ok(!file.draft.includes('\uFEFF'));
  assert.ok(!file.saved.includes('\uFEFF'));
  await project.save(file.id);
  assert.deepEqual([...disk.get('main.tex')], [...withBom(file.draft)]);
});

test('edited BOM files save with the BOM prefix re-emitted', async () => {
  const {disk, adapter} = fixture({'main.tex': withBom('One.\n')});
  const project = await new Project(adapter).open();
  const file = project.file(project.mainFileId);
  project.edit(file.id, file.draft + 'Two.\n');
  await project.save(file.id);
  assert.deepEqual([...disk.get('main.tex')], [...withBom('One.\nTwo.\n')]);
  assert.equal(file.dirty, false);
});

test('plain files never gain a BOM', async () => {
  const {disk, adapter} = fixture({'main.tex': bytes('Plain.\n')});
  const project = await new Project(adapter).open();
  const file = project.file(project.mainFileId);
  assert.equal(file.hadBom, false);
  project.edit(file.id, 'Changed.\n');
  await project.save(file.id);
  assert.equal(read(disk.get('main.tex')), 'Changed.\n');
});

test('external BOM changes reload BOM-free and keep the flag', async () => {
  const {disk, adapter} = fixture({'main.tex': withBom('Old.\n')});
  const project = await new Project(adapter).open();
  const file = project.file(project.mainFileId);
  disk.set('main.tex', withBom('New.\n'));
  await project.reload(file.id);
  assert.equal(file.hadBom, true);
  assert.equal(file.draft, 'New.\n');
  project.edit(file.id, 'Newer.\n');
  await project.save(file.id);
  assert.deepEqual([...disk.get('main.tex')], [...withBom('Newer.\n')]);
});

test('crash recovery restores a BOM file and re-emits the BOM on save', async () => {
  const data = new Map();
  const storage = {getItem: k => data.get(k) ?? null, setItem: (k, v) => data.set(k, v), removeItem: k => data.delete(k)};
  let disk = withBom('Saved.\n');
  const adapter = {list: async () => [{path: 'main.tex', kind: 'file'}], read: async () => disk.slice(), write: async (path, value) => {disk = value;}};
  const first = await new Project(adapter).open();
  first.recovery = new RecoveryStore(storage, 'root');
  first.edit(first.mainFileId, 'Draft.\n');
  const checkpoint = first.recovery.read();
  assert.equal(checkpoint.length, 1);
  assert.equal(checkpoint[0].hadBom, true);
  const restarted = await new Project(adapter).open();
  restarted.recovery = new RecoveryStore(storage, 'root');
  assert.equal(restarted.restoreDrafts(restarted.recovery.read()), 1);
  const file = restarted.file(restarted.mainFileId);
  assert.equal(file.draft, 'Draft.\n');
  assert.ok(!file.draft.includes('\uFEFF'));
  await restarted.save(file.id);
  assert.deepEqual([...disk], [...withBom('Draft.\n')]);
});

test('BOM child files compose with an editable first region', () => {
  const child = '\\section{Child}\nFirst paragraph.\n';
  const files = new Map([
    ['main.tex', {id: '0', path: 'main.tex', draft: '\\input{child}\n', kind: 'tex'}],
    ['child.tex', {id: '1', path: 'child.tex', draft: child, kind: 'tex'}],
  ]);
  const composed = composeProject({files, file: id => [...files.values()].find(f => f.id === id)}, '0');
  assert.deepEqual(composed.issues, []);
  const region = composed.regions.find(r => r.path === 'child.tex');
  assert.ok(region);
  assert.equal(region.doc.content[0].type, 'heading');
  assert.equal(region.doc.content[1].type, 'paragraph');
});

test('BOM survives the EOL matrix across edit, revert and save', async () => {
  for (const eol of ['\n', '\r\n', '\r']) {
    const doc = ['\\documentclass{article}', '\\begin{document}', 'First.', '', 'Second.', '\\end{document}', ''].join(eol);
    const {disk, adapter} = fixture({'main.tex': withBom(doc)});
    const project = await new Project(adapter).open();
    const file = project.file(project.mainFileId);
    assert.equal(file.hadBom, true, 'BOM detected for ' + JSON.stringify(eol));
    assert.equal(file.draft, doc, 'draft is BOM-free and byte-identical for ' + JSON.stringify(eol));
    project.edit(file.id, doc.replace('First.', 'First. plus'));
    await project.save(file.id);
    assert.deepEqual([...disk.get('main.tex')], [...withBom(doc.replace('First.', 'First. plus'))],
      'saved bytes keep BOM, EOLs and the local edit for ' + JSON.stringify(eol));
    // Undo of the edit is a revert to the saved draft; saving re-emits the BOM.
    project.edit(file.id, doc);
    await project.save(file.id);
    assert.deepEqual([...disk.get('main.tex')], [...withBom(doc)],
      'reverting the edit restores the exact original bytes for ' + JSON.stringify(eol));
  }
});
