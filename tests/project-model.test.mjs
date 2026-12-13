import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Project} from '../apps/web/src/project/project.mjs';

function fixture() {
  const encoder = new TextEncoder();
  const disk = new Map([['main.tex', encoder.encode('a\r\nb\nc\r\n')], ['part.tex', encoder.encode('child')]]);
  const adapter = {
    async list() { return [...disk.keys()].map(path => ({path, kind:'file'})); },
    async read(path) { return disk.get(path).slice(); },
    async write(path, bytes) { disk.set(path, bytes.slice()); },
  };
  return {disk, adapter};
}
test('file switches preserve unsaved drafts and exact mixed line endings', async () => {
  const {adapter,disk} = fixture();
  const project = await new Project(adapter).open();
  assert.equal(project.treeVisible, false);
  const main = project.file(project.mainFileId), child = project.files.get('part.tex');
  project.edit(main.id, main.draft + 'new');
  project.activate(child.id);
  project.edit(child.id, 'changed child');
  project.activate(main.id);
  assert.equal(main.draft, 'a\r\nb\nc\r\nnew');
  await project.save(main.id);
  assert.equal(new TextDecoder().decode(disk.get('main.tex')), main.draft);
  assert.equal(main.dirty, false);
  assert.equal(child.dirty, true);
});
test('external changes and write failures preserve drafts', async () => {
  const {adapter,disk} = fixture();
  const project = await new Project(adapter).open();
  const file = project.file(project.mainFileId);
  project.edit(file.id, 'draft');
  disk.set('main.tex', new TextEncoder().encode('external'));
  await assert.rejects(project.save(file.id), /changed on disk/);
  assert.equal(file.dirty, true);
  assert.equal(new TextDecoder().decode(disk.get('main.tex')), 'external');
  disk.set('main.tex', file.bytes);
  adapter.write = async () => { throw new Error('Permission denied'); };
  await assert.rejects(project.save(file.id), /Permission denied/);
  assert.equal(file.draft, 'draft');
  assert.equal(file.dirty, true);
});

test('project writes a prepared snapshot even for a clean file and preserves concurrent edits', async () => {
  const {adapter,disk} = fixture();
  const project = await new Project(adapter).open();
  const file = project.file(project.mainFileId);
  const original = file.draft, formatted = '  ' + original;
  adapter.write = async () => {throw new Error('permission denied');};
  await assert.rejects(project.save(file.id, formatted), /permission denied/);
  assert.equal(file.draft, original);
  assert.equal(file.saved, original);
  assert.equal(file.dirty, false);
  adapter.write = async (path,bytes) => {
    project.edit(file.id, original + 'later');
    disk.set(path,bytes);
  };
  await project.save(file.id, formatted);
  assert.equal(new TextDecoder().decode(disk.get(file.path)), formatted);
  assert.equal(file.saved, formatted);
  assert.equal(file.draft, original + 'later');
  assert.equal(file.dirty, true);
});

test('recovered linked drafts preflight together, and late typing cannot enter a pending save',async()=>{
  const {adapter,disk}=fixture(),encoder=new TextEncoder();
  adapter.root='snapshot';
  let state;adapter.checkpoint=async snapshot=>{state=snapshot;};
  const first=await new Project(adapter).open();
  const main=first.file(first.mainFileId),child=first.files.get('part.tex');
  first.editDrafts(new Map([[main.id,'One'],[child.id,'Two']]));
  await first.pendingCheckpoint;
  const drafts=state.drafts;
  disk.set(child.path,encoder.encode('external'));
  const project=await new Project(adapter).open();
  project.restoreDrafts(drafts);
  const save=()=>project.saveDrafts(new Map([...project.files.values()].map(file=>[file.id,file.draft])));
  const conflict=await save();
  assert.equal(conflict.failures[0].file.path,child.path);
  assert.equal(conflict.saved.size,0);
  assert.deepEqual(disk.get(main.path),main.bytes);
  disk.set(child.path,child.bytes);
  const part=project.files.get(child.path);
  adapter.write=async(path,bytes)=>{
    if(path===main.path)project.edit(part.id,'Three');
    disk.set(path,bytes);
  };
  assert.equal((await save()).saved.size,2);
  assert.deepEqual(disk.get(child.path),encoder.encode('Two'));
  assert.equal(part.draft,'Three');
  assert.equal(part.dirty,true);
});
