import {projectPath} from './paths.mjs';
import {literalBinding,scanDependencies} from './dependencies.mjs';
import {dependencySpelling} from './reference-paths.mjs';

const contained = (path,directory) => path === directory || path.startsWith(directory + '/');
const sameBytes = (left,right) => left.length === right.length && left.every((value,index) => value === right[index]);

// Compare the confirmed contents, including drafts, both after queueing
// and immediately before handing the request to the disk adapter.
export function directorySnapshot(project,path){
  return JSON.stringify([
    project.directories.filter(item=>contained(item,path)).sort(),
    [...project.files.values()].filter(file=>contained(file.path,path))
      .map(file=>[file.path,file.id,file.revision??0]).sort(([a],[b])=>a.localeCompare(b)),
  ]);
}

export async function removeProjectDirectory(project,value,snapshot) {
  const path = projectPath(value);
  if (!project.directories.includes(path)) throw new Error('Directory does not exist');
  const members = Array.from(project.files.values()).filter(file => file.path.startsWith(path + '/'));
  if (members.some(file => file.id === project.mainFileId)) throw new Error('Cannot delete a directory containing the main document');
  const revisions = new Map(members.map(file => [file.id,file.revision ?? 0]));
  const manifest = [
    ...project.directories.filter(directory => contained(directory,path)).map(path => ({path,kind:'directory'})),
    ...members.map(file => ({path:file.path,kind:'file',bytes:Array.from(file.bytes)})),
  ].sort((left,right) => left.path.localeCompare(right.path,'en'));
  const membership = entries => entries.map(entry => entry.path + '\0' + entry.kind).sort();
  const actual = (await project.adapter.list()).filter(entry => contained(entry.path,path));
  if (JSON.stringify(membership(manifest)) !== JSON.stringify(membership(actual))) throw new Error('Directory changed on disk; refresh before deleting');
  for (const file of members) {
    if (!sameBytes(await project.adapter.read(file.path),file.bytes)) throw new Error('File changed on disk: ' + file.path);
  }
  if(snapshot!==directorySnapshot(project,path))throw new Error('Directory or draft changed while deleting');
  await project.excludingMain(members,()=>project.adapter.remove(path,undefined,manifest));
  const retained = [], removed = [];
  for (const file of members) {
    if ((file.revision ?? 0) !== revisions.get(file.id)) {
      file.missing = true;
      retained.push(file.id);
    } else {
      project.files.delete(file.path);
      project.scans.delete(file.id);
      removed.push(file.id);
    }
  }
  project.directories = project.directories.filter(directory => !contained(directory,path));
  if (!Array.from(project.files.values()).some(file => file.id === project.activeFileId)) project.activeFileId = project.mainFileId;
  project.mainCandidates = Array.from(project.files.values()).filter(file => project.scans.get(file.id)?.document);
  project.resolveDependencies();
  project.checkpoint();
  return {retained,removed};
}

// Resolve each literal in the tree in which it was written. Comparing names
// alone can redirect a nested input to a different file with the same basename.
function movedReference(project,previous,owner,oldOwner,reference,scan) {
  const {target:before,resolution}=literalBinding(previous.files,oldOwner,reference,scan);
  const target=before&&previous.current.get(before.id);
  if(!target||target.missing||literalBinding(project.files,owner,reference,scan).target?.id===target.id)return;
  if(/[\\{}#%~]/.test(target.path)||target.path.trim()!==target.path)return;
  if(reference.command==='bibliography'&&target.path.includes(','))return;
  const directory=owner.split('/').slice(0,-1),parts=target.path.split('/');
  let common=0;
  while(common<directory.length&&directory[common]===parts[common])common++;
  const relative='../'.repeat(directory.length-common)+parts.slice(common).join('/');
  const local=resolution==='file-relative-literal';
  const candidates=local?[relative,target.path]:[target.path,relative];
  if(reference.command==='includegraphics'&&scan.graphicspath&&!reference.path.includes('/'))candidates.unshift(parts.at(-1));
  for(const candidate of candidates){
    const spelling=dependencySpelling(reference.command,reference.path,candidate);
    // Check the live binding before choosing a spelling for the renamed file.
    for(const path of [spelling,candidate]){
      if(path.trim()===path && literalBinding(project.files,owner,{...reference,path},scan).target?.id===target.id)return path;
    }
  }
}

export function rewriteProjectReferences(project, change = project.pathChanges.at(-1)) {
  if (!change?.changes?.length) return {status:'unchanged',count:0,files:[]};
  const paths=new Map(change.changes.map(item=>[item.fileId,item.from]));
  const previous={current:new Map(),files:new Map()};
  for(const file of project.files.values()){
    if(!paths.has(file.id))paths.set(file.id,file.path);
    const path=paths.get(file.id);
    previous.files.set(path,path===file.path?file:{...file,path});
    previous.current.set(file.id,file);
  }
  const affected = [],drafts=new Map();
  let count = 0;
  const root=project.scans.get(project.mainFileId);
  for (const file of project.files.values()) {
    if (file.kind!=='tex'||typeof file.draft !== 'string') continue;
    const scan=scanDependencies(file.draft,{parent:root});
    const changes = scan.dependencies.flatMap(reference => {
      if (reference.status !== 'literal') return [];
      const insert=movedReference(project,previous,file.path,paths.get(file.id),reference,scan);
      return insert?[{from:reference.from,to:reference.to,insert}]:[];
    });
    if (!changes.length) continue;
    const updated = changes.sort((a,b) => b.from - a.from).reduce((source,patch) => source.slice(0,patch.from) + patch.insert + source.slice(patch.to),file.draft);
    if (updated === file.draft) continue;
    drafts.set(file.id,updated);
    if (file.id !== project.activeFileId) file.session = null;
    count += changes.length;
    affected.push({fileId:file.id,path:file.path,count:changes.length,changes:changes.sort((a,b) => a.from - b.from)});
  }
  if (count) project.editDrafts(drafts);
  change.references = {status:count ? 'rewritten' : 'unchanged',count,files:affected};
  return change.references;
}
