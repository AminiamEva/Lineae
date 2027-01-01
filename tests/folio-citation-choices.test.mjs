import test from 'node:test';
import assert from 'node:assert/strict';
import {Manuscript} from '../apps/web/folio/model.mjs';
import {citationChoices} from '../apps/web/folio/citation-choices.mjs';
import {writeBibliographyMetadata} from '../apps/web/src/editor/project-assets.js';

const source=[
  '\\documentclass{article}',
  '\\begin{filecontents*}{inline.bib}',
  '@book{book, title = "A book", author={Alex}, year=2020}',
  '@article{paper, title={A paper}, note={Leave me}}',
  '@article{custom, title={A {TeX} paper}}',
  '@misc{concat, title={One} # {Two}}',
  '\\end{filecontents*}',
  '\\begin{document}',
  'Body text.',
  '\\begin{thebibliography}{99}',
  '% \\bibitem{fake} Hidden',
  '\\bibitem[S]{smith} Smith. % keep?',
  '\\bibitem[2]{jones} Other words.',
  '% Keep here',
  '\\end{thebibliography}',
  '\\end{document}',
].join('\r\n');

test('Citations read declarations, inline files and attached references without aliasing edits',async()=>{
  const text=writeBibliographyMetadata(source,{sources:[{path:'extra.bib',sourceText:'@book{extra,title={Extra}}'}]});
  const m=new Manuscript(text);
  const assets=new Map([['chapters/new.bib',new Blob(['@book{new,title={New}}'])]]);
  const entries=await citationChoices(m,{assets});
  assert.deepEqual(entries.map(e=>e.key).sort(),['book','concat','custom','extra','jones','new','paper','smith']);
  assert.equal(entries[0].author,'Alex');
  assert.equal(entries[0].year,'2020');
  assert.deepEqual(entries.filter(e=>e.edit).map(e=>e.key),['book','paper','jones']);
  assert.equal(m.source,text);
});
test('Citation edits keep literal delimiters, comments, line endings and reversed selection through history',async()=>{
  for(const [key,before] of [['book','A book'],['paper','A paper'],['jones','Other words.']]){
    const m=new Manuscript(source),at=source.indexOf('Body text.');
    const selection=m.selection={anchor:at+4,head:at};
    const entry=(await citationChoices(m)).find(e=>e.key===key);
    assert.equal(entry.edit('  '),undefined);
    const {edits,next}=entry.edit('One & two');
    m.apply(edits,next);
    const edited=source.replace(before,'One \\& two');
    assert.equal(m.source,edited);
    const pos=edited.indexOf('Body text.');
    assert.deepEqual(m.selection,{anchor:pos+4,head:pos});
    assert.equal(entry.edit('Stale'),undefined);
    assert.equal((await citationChoices(m)).find(e=>e.key===key).title,'One & two');
    m.history();assert.equal(m.source,source);assert.deepEqual(m.selection,selection);
    m.history(true);assert.equal(m.source,edited);
  }
});
test('Ambiguous, stale or external citations cannot write another file or the wrong occurrence',async()=>{
  const m=new Manuscript('A chapter.');
  const project={entry:{source},assets:new Map([['extra.bib',new Blob(['@article{book, title={Another}}'])]])};
  const options=await citationChoices(m,project);
  assert.ok(options.some(e=>e.key==='paper'));
  assert.ok(options.every(e=>e.key!=='book'&&!e.edit));
  assert.equal(m.source,'A chapter.');
  const active=new Manuscript(source);
  const {edit}=(await citationChoices(active))[0];
  assert.equal(edit('A "book"'),undefined);
  active.selection={anchor:0,head:0};
  assert.equal(edit('New title'),undefined);
});

test('Project citations follow reachable TeX files once and edit only the live chapter',async()=>{
  const items=(key,title)=>'\\begin{thebibliography}{9}\r\n\\bibitem{'+key+'} '+title+'\r\n\\end{thebibliography}';
  const chapter='Body.\r\n'+items('live','Current title.');
  const root=source.replace('Body text.',[
    '\\input{chapters/live}','\\include{chapters/list}','% \\input{orphan}',
    '\\iffalse\\input{orphan}\\fi','\\newcommand{\\unused}{\\input{orphan}}',
  ].join('\r\n'));
  const files=new Map([
    ['main.tex',new Blob([items('oldroot','Old main.')])],
    ['chapters/live.tex',new Blob([items('old','Old title.')])],
    ['chapters/list.tex',new Blob(['\\subfile{inner}\n\\input{../main}'])],
    ['chapters/inner.tex',new Blob([items('sibling','Sibling.')+'\n'+items('jones','Other words.')])],
    ['orphan.tex',new Blob([items('orphan','Never included.')])],
  ]);
  const m=new Manuscript(chapter);
  const project={path:'chapters/live.tex',entry:{mainFile:'main.tex',source:root},assets:files};
  const choices=await citationChoices(m,project);
  assert.deepEqual(choices.map(e=>e.key).sort(),['book','concat','custom','live','paper','sibling','smith']);
  assert.deepEqual(choices.filter(e=>e.edit).map(e=>e.key),['live']);
  const edit=choices.find(e=>e.key==='live').edit('Revised.');
  m.apply(edit.edits,edit.next);
  assert.equal(m.source,chapter.replace('Current title.','Revised.'));
  m.history();assert.equal(m.source,chapter);
  m.history(true);assert.equal((await citationChoices(m,project)).find(e=>e.key==='live').title,'Revised.');
  const main=await citationChoices(new Manuscript(root),{path:'main.tex',assets:files});
  assert.ok(main.some(e=>e.key==='sibling'&&!e.edit));
  assert.ok(!main.some(e=>e.key==='oldroot'||e.key==='jones'));
});

test('A filecontents database and an attached file at the same path supply only the effective records',async()=>{
  const existing='@book{book,title={Existing}} \n@misc{other,title={Existing only}}';
  const assets=new Map([['inline.bib',new Blob([existing])]]);
  for(const overwrite of [false,true]){
    const text=source.replace('{inline.bib}',(overwrite?'[overwrite]':'')+'{./inline.bib}');
    for(const project of [
      {assets},
      {assets,entry:{source:text}},
      {path:'book/main.tex',assets:new Map([['book/inline.bib',new Blob([existing])]])},
    ]){
      const m=new Manuscript(project.entry?'A chapter.':text);
      const entries=await citationChoices(m,project);
      const book=entries.find(e=>e.key==='book');
      assert.equal(book?.title,overwrite?'A book':'Existing');
      assert.equal(!!book.edit,overwrite&&!project.entry);
      assert.equal(entries.some(e=>e.key==='other'),!overwrite);
      assert.equal(entries.some(e=>e.key==='paper'),overwrite);
    }
  }
  assets.set('second.bib',new Blob([existing]));
  assert.ok(!(await citationChoices(new Manuscript(source),{assets})).some(e=>e.key==='book'||e.key==='other'));
});

test('Literal examples inside inactive branches and after endinput cannot supply or shadow citations',async()=>{
  const inactive='\\begin{thebibliography}{9}\n\\bibitem{paper} Inactive.\n\\end{thebibliography}';
  const root=source.replace('\\begin{document}',
    '\\iffalse\n\\begin{filecontents*}[overwrite]{other.bib}\n@book{fake,title={Wrong}}\n\\end{filecontents*}\n\\fi\n\\begin{document}')
    .replace('Body text.','Body text.\n\\iffalse\n'+inactive+'\n\\fi\n\\input{ch}');
  const assets=new Map([['ch.tex',new Blob(['\\endinput\n'+inactive])]]);
  const records=await citationChoices(new Manuscript(root),{assets});
  assert.ok(records.some(e=>e.key==='paper'&&e.edit));
  assert.ok(!records.some(e=>e.key==='fake'));
});
