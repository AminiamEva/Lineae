import test from 'node:test';
import assert from 'node:assert/strict';
import {scanDependencies, resolveMetadata} from '../apps/web/src/project/dependencies.mjs';
import {removeReference} from '../apps/web/src/project/include-operations.mjs';
import {projectDependencies, projectResourceReferences} from '../apps/web/src/project/resource-references.mjs';
import {Project,DirectoryHandleAdapter} from '../apps/web/src/project/project.mjs';
import {buildProjectZip} from '../apps/web/src/editor/project-zip.mjs';

const paths = text => scanDependencies(text).dependencies.map(d => d.path);
const raw = String.raw;
test('A01 incomplete input cannot be removed as a complete directive',()=>{
  const text='before\n\\input{chapter';
  assert.equal(removeReference(text,0),text);
});
test('A02 inline listings never expose editable input directives',()=>{
  const text=raw`\lstinline|\input{example}| \mintinline{tex}+\input{fake}+ \input{real}`;
  assert.equal(removeReference(text,0),text.slice(0,text.lastIndexOf('\\input')));
});
test('A03 a CR-only comment ends at the physical line boundary',()=>{
  assert.deepEqual(paths('% note\r\\input{next}'),['next']);
});
test('A04 trailing scratch text is excluded from project operations and export',()=>{
  assert.deepEqual(paths('\\endinput\\input{same}\r\\input{later}'),['same']);
  for(const stop of ['\\end{document}','\\endinput']){
    const text='\\input{live}\n'+stop+'\n\\input{scratch}';
    assert.deepEqual(paths(text),['live']);
    assert.deepEqual(projectDependencies(text),['live.tex']);
  }
});
test('A05 trivia between the command and the argument belongs to the directive',()=>{
  const text='\\input% note\r\n { chapter } % keep';
  assert.equal(removeReference(text,0),' % keep');
});
test('A06 a braced closing bracket does not end a graphics option',()=>{
  assert.deepEqual(paths(raw`\includegraphics[alt={x]y},width=2cm]{plot.png}`),['plot.png']);
});
test('A07 starred clipped graphics appear in rename metadata',()=>{
  assert.deepEqual(paths(raw`\includegraphics*[width=2cm]{plot.png}`),['plot.png']);
});
test('A08 unused definitions with comments cannot be edited as active includes',()=>{
  const text='\\newcommand{\\demo}% keep\n{\\input{hidden}}\n\\input{live}';
  assert.deepEqual(paths(text),['live']);
});
test('A09 literal true branch excludes its inactive else, including nested conditions',()=>{
  const text=raw`\iftrue\input{live}\else\iftrue\input{hidden}\fi\fi\input{after}`;
  assert.deepEqual(paths(text),['live','after']);
  assert.deepEqual(projectDependencies(text),['live.tex','after.tex']);
});
test('A10 commented closing braces do not leave project dependencies out of sync',()=>{
  const text='\\detokenize{Title % }\n\\input{example}}\n\\input{real}';
  assert.deepEqual(paths(text),['real']);
});
test('A11 dotted bibliography names resolve to the same database as export',()=>{
  const source=raw`\bibliography{archive.v2}`;
  const [path]=projectDependencies(source);
  const [dep]=resolveMetadata(new Map([[path,{id:'bib',path}]]),new Map([['main.tex',scanDependencies(source)]]));
  assert.equal(dep.targetId,'bib');
});
test('A12 unrelated same-stem text is never the implicit image',()=>{
  const files=new Map(['logo.tex','logo.pdf','logo.png'].map(path=>[path,{id:path,path}]));
  files.get('logo.pdf').missing=true;
  const [dep]=resolveMetadata(files,new Map([['main.tex',scanDependencies(raw`\includegraphics{logo}`)]]));
  assert.equal(dep.targetId,'logo.png');
});
test('A13 primary dotted input spelling during export agrees with include resolution',()=>{
  const names=[...projectResourceReferences(raw`\include{intro.v2}\input{part.v3}`)].map(x=>x.path);
  assert.deepEqual(names,['intro.v2.tex','part.v3.tex']);
});

async function projectWith(entries){
  const encode=text=>new TextEncoder().encode(text);
  const disk=new Map(Object.entries(entries).map(([path,text])=>[path,encode(text)]));
  const adapter={
    list:async()=>[...disk.keys()].map(path=>({path,kind:'file'})),
    read:async path=>disk.get(path).slice(),
    write:async(path,bytes)=>disk.set(path,bytes.slice()),
    move:async(from,to)=>{disk.set(to,disk.get(from));disk.delete(from);},
    remove:async path=>disk.delete(path),
  };
  const project=await new Project(adapter).open();
  return {project,disk,main:project.file(project.mainFileId)};
}
test('A14 rename follows actual owner-relative graphics and bibliography identities',async()=>{
  const source=raw`\includegraphics{p.png}\bibliography{refs}`;
  const {project,main}=await projectWith({'dir/main.tex':source,'p.png':'','dir/p.png':'','dir/refs.bib':''});
  await project.move('p.png','q.png');
  project.rewriteMovedReferences();
  assert.equal(main.draft,source);
  project.directories.push('dir');
  await project.move('dir/refs.bib','dir/local.bib');
  project.rewriteMovedReferences();
  assert.equal(main.draft,source.replace('refs','local'));
});
test('A15 rename never injects a TeX comment into an image argument',async()=>{
  const source=raw`\includegraphics{plot.png}`;
  const {project,main}=await projectWith({'main.tex':source,'plot.png':''});
  await project.move('plot.png','50%.png');
  project.rewriteMovedReferences();
  assert.equal(main.draft,source);
});
test('A16 ambiguous extensionless graphics are not blindly rewritten',async()=>{
  const source=raw`\includegraphics{plot}`;
  const {project,main}=await projectWith({'main.tex':source,'plot.pdf':'','plot.png':''});
  await project.move('plot.png','other.png');
  project.rewriteMovedReferences();
  assert.equal(main.draft,source);
});
test('A17 asset rename keeps the extension when dropping it would point to another file',async()=>{
  const {project,main}=await projectWith({'main.tex':raw`\includegraphics{plot}`,'plot.png':'','new.pdf':''});
  await project.move('plot.png','new.png');
  project.rewriteMovedReferences();
  assert.equal(main.draft,raw`\includegraphics{new.png}`);
});
test('A18 browser creation checks canonical aliases before opening existing files',async()=>{
  const adapter=new DirectoryHandleAdapter({async *entries(){yield ['e\u0301.tex',{}];},
    async getFileHandle(){throw Error('existing file opened');}});
  await assert.rejects(adapter.create('é.tex',new Uint8Array()),/already exists/);
});
test('A19 archive export rejects canonically equivalent files before writing',async()=>{
  await assert.rejects(buildProjectZip([['é.tex','one'],['e\u0301.tex','two']]),/Conflicting/);
});
test('A20 a recovered missing child has conflict protection after it reappears',async()=>{
  const {project,disk}=await projectWith({'main.tex':'ok'});
  project.restoreDrafts([{path:'child.tex',saved:'before',draft:'draft'}]);
  const child=project.files.get('child.tex');
  disk.set('child.tex',new TextEncoder().encode('external'));
  assert.equal(child.missing,true);
  await assert.rejects(project.save(child.id),/missing/);
  await project.refresh();
  await assert.rejects(project.save(child.id),/changed on disk/);
});
test('A21 a queued save cannot overwrite an intervening reload',async()=>{
  const {project,disk,main}=await projectWith({'main.tex':'old'});
  project.edit(main.id,'draft');
  disk.set('main.tex',new TextEncoder().encode('external'));
  const reload=project.reload(main.id);
  const saving=project.saveDrafts(new Map([[main.id,main.draft]]));
  await reload;
  const result=await saving;
  assert.equal(new TextDecoder().decode(disk.get('main.tex')),'external');
  assert.equal(result.failures.length,1);
});
test('A22 recovery validates the whole batch before replacing any draft',async()=>{
  const {project,main}=await projectWith({'main.tex':'old'});
  assert.throws(()=>project.restoreDrafts([{path:'main.tex',saved:'old',draft:'one'},
    {path:'image.png',saved:'',draft:'lost'}]));
  assert.equal(main.draft,'old');
});
test('A23 invalid UTF-16 cannot silently save as different UTF-8 text',async()=>{
  const {project,disk,main}=await projectWith({'main.tex':'old'});
  project.edit(main.id,'x\ud83d');
  const result=await project.saveDrafts(new Map([[main.id,main.draft]]));
  assert.equal(result.failures.length,1);
  assert.equal(main.dirty,true);
  assert.equal(new TextDecoder().decode(disk.get('main.tex')),'old');
  await assert.rejects(buildProjectZip([['main.tex',main.draft]]),/Unicode/);
  project.edit(main.id,'x😀');
  await project.save(main.id);
  assert.equal(new TextDecoder().decode(disk.get('main.tex')),'x😀');
});

test('rename follows the declared graphics directories and rechecks shadowing',async()=>{
  const source='\\graphicspath{{img/}}\\includegraphics{plot.png}';
  const {project,main}=await projectWith({'main.tex':source,'img/plot.png':'','other.png':''});
  project.directories.push('img');
  await project.move('img/plot.png','img/other.png');
  project.rewriteMovedReferences();
  assert.equal(main.draft,source.replace('plot.png','img/other.png'));
});
test('rename preserves a subfile argument only when its provider is active',async()=>{
  for(const preamble of ['\\usepackage{graphicx,subfiles}','% \\usepackage{subfiles}']){
    const source=preamble+'\n\\subfile{part}';
    const {project,main}=await projectWith({'main.tex':source,'part.tex':'abc'});
    await project.move('part.tex','chapter.tex');
    project.rewriteMovedReferences();
    assert.equal(main.draft,preamble.startsWith('%')?source:source.replace('part','chapter'));
  }
});
