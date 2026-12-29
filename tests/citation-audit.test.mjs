import test from 'node:test';
import assert from 'node:assert/strict';
import {createCitationLibrary} from '../apps/web/src/editor/citation-library.js';
import {applyCitationRenames} from '../apps/web/bib/index.mjs';
import {readBibliographyMetadata,writeBibliographyMetadata} from '../apps/web/src/editor/project-assets.js';
const file=(text,name='a.bib')=>new File([text],name,{type:'text/plain'});
const library=async source=>{
  const lib=createCitationLibrary({registerAssets:false});
  await lib.addFile(file(source));
  return lib;
};
test('E01 a type-only edit survives export and reopen',async()=>{
  const lib=await library('@misc{k,title={Title}}');
  assert.equal(lib.updateEntry('a.bib','k',{type:'book'}).ok,true);
  const next=createCitationLibrary({registerAssets:false});
  next.restoreState(lib.exportState());
  assert.equal(next.entries[0].type,'book');
});
test('E02 untouched imported bibliography bytes include the BOM after metadata restore',async()=>{
  const text='\uFEFF@book{k,title={中文}}\r\n';
  const lib=await library(text);
  const restored=createCitationLibrary({registerAssets:false});
  const tex=writeBibliographyMetadata('\\begin{document}\r\n\\end{document}',lib.exportState());
  restored.restoreState(readBibliographyMetadata(tex));
  assert.deepEqual(new Uint8Array(await restored.sources[0].blob.arrayBuffer()),new TextEncoder().encode(text));
});
test('E03 conflict preview shows the revised entry, not the first imported source',async()=>{
  const lib=await library('@misc{k,title={Old}}');
  lib.updateEntry('a.bib','k',{fields:{title:'New'}});
  await lib.addFile(file('@book{k,title={Other}}','b.bib'));
  assert.equal(lib.conflicts.get('k')[0].sourceText,'@misc{k,title={New}}');
});
test('E04 removing an earlier record retains the chosen duplicate by identity',async()=>{
  const lib=await library('@misc{old,title={First}}\n@book{k,title={Chosen}}');
  await lib.addFile(file('@book{k,title={Other}}','b.bib'));
  assert.equal(lib.choose('k','a.bib',1),true);
  assert.equal(lib.removeEntry('a.bib','old').ok,true);
  assert.equal(lib.entries.find(e=>e.key==='k')?.title,'Chosen');
});
test('E05 two distinct bibliography sources cannot be silently mapped to one path',async()=>{
  const lib=await library('@misc{k,title={A}}');
  await lib.addFile(file('@misc{q,title={B}}','b.bib'));
  assert.equal(lib.setSourcePath('b.bib','a.bib'),false);
  assert.deepEqual(lib.sources.map(s=>s.file),['a.bib','b.bib']);
});
test('E06 batch import keeps the meaning of resolved BibTeX string concatenation',async()=>{
  const lib=await library('@string{root="Part"}\n@book{p,title=root # " two"}');
  const target=await library('@misc{x,title={Start}}');
  assert.equal(target.importEntries('a.bib',lib.entriesForImport('a.bib')).ok,true);
  assert.equal(target.entries.find(e=>e.key==='p').title,'Part two');
});
test('E07 replacing a file cannot silently select a different record in a new conflict',async()=>{
  const lib=await library('@book{k,title={Old}}');
  await lib.addFile(file('@misc{k,title={Second}}','b.bib'));
  assert.ok(lib.choose('k','a.bib',0));
  await lib.addFile(file('@misc{k,title={Replacement}}'));
  assert.equal(lib.entries.length,0);
  assert.ok(lib.choose('k','a.bib',0));
  lib.removeFile('a.bib');
  await lib.addFile(file('@misc{k,title={Not chosen}}'));
  assert.equal(lib.entries.length,0);
});
test('E08 a stringified citation after comment trivia is not a rename target',()=>{
  const prefix='\\string% comment\r\n  \\cite{a} ';
  assert.equal(applyCitationRenames(prefix+'\\cite{a}',{a:'b'}).text,prefix+'\\cite{b}');
});
test('E09 endinput keeps active citations on the same physical line',()=>{
  const text='\\endinput \\cite{a}\r\\cite{a}';
  assert.equal(applyCitationRenames(text,{a:'b'}).text,text.replace('{a}','{b}'));
});
test('E10 a spaced document end protects the scratch copy from renames',()=>{
  const text='\\cite{a}\\end {document}\n\\cite{a}';
  assert.equal(applyCitationRenames(text,{a:'b'}).text,text.replace('{a}','{b}'));
});
test('E14 a rejected field or duplicate key cancels the complete rename',async()=>{
  const lib=await library('@book{k,title={Old}}\n@misc{x,crossref={k}}');
  const before=lib.exportState();
  const patch={type:'article',fields:{title:'New'}};
  assert.equal(lib.renameEntry('a.bib','k','x',{patch}).ok,false);
  assert.equal(lib.renameEntry('a.bib','k','new',{patch:{fields:{title:'{broken'}}}).ok,false);
  assert.deepEqual(lib.exportState(),before);
  assert.ok(lib.renameEntry('a.bib','k','new',{patch}).ok);
  assert.equal(lib.getSource('a.bib').sourceText,'@article{new,title={New}}\n@misc{x,crossref={new}}');
});
