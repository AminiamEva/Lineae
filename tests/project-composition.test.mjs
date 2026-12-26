import test from 'node:test';
import assert from 'node:assert/strict';
import {composeProject,projectDocumentEdits,splicePreamble} from '../apps/web/src/project/include-document.mjs';
import {ProjectDocumentSession} from '../apps/web/src/project/document-session.mjs';
import {loadEnvironmentDefinitions} from '../apps/web/latex/environment-definitions.mjs';
import {importEditorBlocks} from '../apps/web/src/editor/source-sync.js';
import {Schema} from '@tiptap/pm/model';
function fixture(entries){
  const files=new Map(entries.map(([path,draft],i)=>[path,{id:String(i),path,draft,kind:'tex'}]));
  return {files,file:id=>[...files.values()].find(f=>f.id===id)};
}
test('a supplied bibliography stays in its parent without disabling editable includes',()=>{
  const root='\\documentclass{article}\n\\begin{document}\n\\input{part}\n\\input{refs.bbl}% keep\n\\end{document}\n';
  for(const engine of ['xelatex','lualatex']){
    const project=fixture([['main.tex',root],['part.tex','Child.\n'],['refs.bbl',null]]);
    project.file('2').kind='other';
    const composition=composeProject(project,'0',{engine});
    assert.deepEqual(composition.issues,[]);
    assert.deepEqual(composition.regions.map(r=>r.path),['main.tex','part.tex','main.tex']);
    const doc=structuredClone({content:composition.content});
    doc.content[1].content[0].content[0].text='Edited.';
    const edits=projectDocumentEdits(composition,doc);
    assert.equal(edits.get('0'),root);
    assert.equal(edits.get('1'),'Edited.\n');
    assert.ok(!edits.has('2'));
    const session=new ProjectDocumentSession();
    assert.ok(session.current(project,composition));
    project.files.set('refs.bbl.tex',{path:'refs.bbl.tex',kind:'tex',draft:'Shadow.',id:'3'});
    assert.equal(session.current(project,composition),false);
    assert.ok(composeProject(project,'0',{engine}).sources.has('3'));
    project.files.delete('refs.bbl.tex');
    project.file('2').missing=true;
    assert.deepEqual(composeProject(project,'0',{engine}).issues,['Unresolved include: refs.bbl']);
  }
});

test('continuous includes keep source intervals and edits in their own files',()=>{
  const root='\\documentclass{article}\n\\begin{document}\nFirst.\n\n\\input{a}\n\nLast.\n\\end{document}\n';
  const p=fixture([['main.tex',root],['a.tex','Child.\n']]);
  const c=composeProject(p,'0');
  assert.deepEqual(c.issues,[]);
  assert.equal(c.regions.length,3);
  assert.deepEqual(c.regions.map(r=>r.path),['main.tex','a.tex','main.tex']);
  const doc=structuredClone({content:c.content});
  doc.content[1].content[0].content[0].text='Edited.';
  const changes=projectDocumentEdits(c,doc);
  assert.ok(changes);
  assert.equal(changes.get('0'),root);
  assert.equal(changes.get('1'),'Edited.\n');
  assert.equal(projectDocumentEdits(c,{content:doc.content.slice(1)}),null);
});

test('paragraph text after an adjacent heading and footnote writes only to the included file',()=>{
  const main='\\documentclass[twocolumn]{article}\n\\begin{document}\nOpening.\\par\n\\input{child}\n\\end{document}\n';
  const child='\\clearpage\r\n\\noindent Early source.\\par\r\n\\section{Short}\r\n'+
    '\\noindent Tail\\footnote{Saved spelling.}.\r\n';
  for(const engine of ['xelatex','lualatex']){
    const composition=composeProject(fixture([['main.tex',main],['child.tex',child]]),'0',{engine});
    const index=composition.regions.findIndex(region=>region.path==='child.tex');
    const doc=structuredClone({content:composition.content});
    const paragraph=doc.content[index].content.at(-1);
    assert.equal(paragraph.content[1].type,'footnote');
    paragraph.content.at(-1).text+=' Revised.';
    const edited=projectDocumentEdits(composition,doc);
    assert.equal(edited?.get('0'),main,engine);
    assert.equal(edited?.get('1'),child.replace('}.\r\n','}. Revised.\r\n'),engine);
  }
});

test('body title commands stay with the root when an included file uses the same spelling',()=>{
  const root='\\documentclass{article}\n\\begin{document}\n\\title{Root title}\n\\maketitle\n\n\\input{child}\n\\end{document}\n';
  const child='\\title{Root title}\n';
  for(const engine of ['xelatex','lualatex']){
    const project=fixture([['main.tex',root],['child.tex',child]]);
    const composition=composeProject(project,'0',{engine});
    assert.deepEqual(composition.issues,[]);
    const [owned,included]=composition.regions;
    assert.deepEqual(owned.doc.content.map(node=>[node.type,node.attrs?.command]),[
      ['layoutCommand','\\title{Root title}'],['layoutCommand','\\maketitle']
    ]);
    assert.equal(included.doc.content[0].type,'raw');
    assert.equal(owned.projection.text,root.slice(owned.from,owned.to));
    assert.equal(included.projection.text,child);
  }
});

test('project regions inherit the root definition of a literal verbatim environment',()=>{
  const preamble='\\documentclass{article}\n\\usepackage{fancyvrb}\n\\DefineVerbatimEnvironment{samplecode}{Verbatim}{fontsize=\\small}\n';
  const root=preamble+'\\begin{document}\n\\input{child}\n\\end{document}\n';
  const child='\\begin{samplecode}\n\\input{literal-text}\n\\end{samplecode}\n';
  for(const engine of ['xelatex','lualatex']){
    const environmentDefinitions=loadEnvironmentDefinitions(preamble,{engine});
    assert.equal(importEditorBlocks(child,{environmentDefinitions,engine})[0].type,'codeBlock');
    const project=fixture([['main.tex',root],['child.tex',child]]);
    const session=new ProjectDocumentSession();
    const composition=session.compose(project,'0',{engine});
    session.hydrate(composition,{content:composition.content});
    assert.deepEqual(composition.issues,[],engine);
    const index=composition.regions.findIndex(region=>region.path==='child.tex');
    const region=composition.regions[index];
    assert.equal(region.doc.content[0].type,'codeBlock',engine);
    const doc=structuredClone({content:composition.content});
    doc.content[index].content[0].content[0].text='Edited code.';
    const changes=projectDocumentEdits(composition,doc);
    assert.equal(changes?.get('0'),root);
    const edited=child.replace('\\input{literal-text}','Edited code.');
    assert.equal(changes?.get('1'),edited);
    project.file('1').draft=edited;
    assert.ok(session.rebase(session.compose(project,'0',{engine,boundariesOnly:true}),doc));
    assert.equal(session.changes({content:composition.content})?.get('1'),child);
  }
});

test('composition opened from a fragment keeps the live master package context',()=>{
  const definition='\\DefineVerbatimEnvironment{samplecode}{Verbatim}{fontsize=\\small}\n';
  const master='\\documentclass{article}\n\\usepackage{fancyvrb}\n'+definition+
    '\\begin{document}\n\\input{child}\n\\end{document}\n';
  const child='\\input{leaf}\n';
  const leaf='\\begin{samplecode}\nSample.\n\\end{samplecode}\n';
  for(const engine of ['xelatex','lualatex']){
    const project=fixture([['main.tex',master],['child.tex',child],['leaf.tex',leaf]]);
    project.mainFileId='0';
    project.activeFileId='1';
    const session=new ProjectDocumentSession();
    const start=session.compose(project,'1',{engine});
    session.hydrate(start,{content:start.content});
    const listing=composition=>composition.regions.find(region=>region.id==='2').doc.content[0];
    assert.equal(listing(start).type,'codeBlock',engine);
    assert.ok(session.current(project));
    project.file('0').draft=master.replace(definition,'');
    assert.equal(session.current(project),false);
    assert.equal(listing(session.compose(project,'1',{engine})).type,'raw',engine);
    assert.equal(project.file('1').draft,child);
    assert.equal(project.file('2').draft,leaf);
  }
});

test('XeLaTeX composes only literal, separate subfile bodies and patches their owner',()=>{
  const root='\\documentclass{article}\r\n\\usepackage{subfiles}\r\n\\begin{document}\r\nFirst.\r\n\r\n\\subfile{chapters/a}\r\n\r\nLast.\r\n\\end{document}\r\n';
  const child='\\documentclass[../main]{subfiles}\r\n% Child preamble\r\n\\begin{document}\r\nChild 中文 $a$.\r\n\\end{document}\r\n';
  const project=fixture([['main.tex',root],['chapters/a.tex',child]]);
  const composition=composeProject(project,'0',{engine:'xelatex'});
  assert.deepEqual(composition.issues,[]);
  assert.deepEqual(composition.regions.map(region=>region.path),['main.tex','chapters/a.tex','main.tex']);
  assert.equal(composition.regions[1].from,child.indexOf('Child 中文'));
  const doc=structuredClone({content:composition.content});
  doc.content[1].content[0].content[0].text='Edited 中文 ';
  const changes=projectDocumentEdits(composition,doc);
  assert.equal(changes.get('0'),root);
  assert.equal(changes.get('1'),child.replace('Child 中文','Edited 中文'));
  assert.equal(composeProject(project,'0',{engine:'lualatex'}).regions.length,1);
  project.file('0').draft=root.replace('\\subfile{chapters/a}','\\ifdefined\\unknown\\subfile{chapters/a}\\fi');
  assert.equal(composeProject(project,'0',{engine:'xelatex'}).regions.length,1);
});

test('XeLaTeX imports use the loader directory, including nested imports and plain inputs',()=>{
  const wrap=body=>'\\documentclass{article}\n\\usepackage{import}\n\\begin{document}\n'+body+'\n\\end{document}\n';
  const root=wrap('Before.\n\n\\import*{parts}{nested/chapter}\n\nAfter.');
  const project=fixture([['main.tex',root],
    ['parts/nested/chapter.tex','Chapter.\n\n\\subinputfrom{sections/}{details}\n\n\\ifdefined\\missing\\input{unreachable}\\fi\n\n\\input{ending}\n'],
    ['parts/sections/details.tex','Details 中文 $x$.\r\n'],['parts/ending.tex','Correct directory.\n'],
    ['parts/nested/ending.tex','Wrong directory.\n']]);
  const options={engine:'xelatex'};
  const composition=composeProject(project,'0',options);
  assert.deepEqual(composition.issues,[]);
  assert.ok(composition.regions.some(region=>region.path==='parts/sections/details.tex'));
  assert.ok(composition.regions.some(region=>region.path==='parts/ending.tex'));
  assert.ok(!composition.regions.some(region=>region.path==='parts/nested/ending.tex'));
  const doc=structuredClone({content:composition.content});
  doc.content[composition.regions.findIndex(region=>region.path==='parts/sections/details.tex')].content[0].content[0].text='Edited 中文 ';
  assert.equal(projectDocumentEdits(composition,doc).get('2'),'Edited 中文 $x$.\r\n');
  project.file('0').draft=wrap('\\import{../parts/}{ending}');
  assert.match(composeProject(project,'0',options).issues[0],/Unresolved include/);
  project.file('0').draft=wrap('\\import{/parts/}{ending}');
  assert.match(composeProject(project,'0',options).issues[0],/Unresolved include/);
  project.file('0').draft=wrap('\\includefrom{parts/}{ending}');
  assert.equal(composeProject(project,'0',options).regions.length,1);
});
test('cyclic and repeated includes are diagnosed before exposing an editable projection',()=>{
  const p=fixture([['main.tex','\\input{a}\n\\input{a}'],['a.tex','\\input{main}']]);
  const c=composeProject(p,'0');
  assert.ok(c.issues.some(s=>s.startsWith('Cycle:')));
  assert.ok(c.issues.some(s=>s.startsWith('Repeated include:')));
});
test('native repeated inputs have one editable source and two visible occurrences',()=>{
  const root='Before.\n\n\\input{a}\n\nBetween.\n\n\\input{a}\n\nAfter.\n';
  const project=fixture([['main.tex',root],['a.tex','Child.\n']]);
  const editable=composeProject(project,'0',{repeated:'first'});
  const visible=composeProject(project,'0',{boundariesOnly:true,repeated:'all'});
  assert.deepEqual(editable.issues,[]);
  assert.deepEqual(visible.issues,[]);
  assert.deepEqual(visible.regions.filter(region=>region.path==='a.tex').map(region=>region.occurrence),[0,1]);
  assert.equal(editable.regions.filter(region=>region.path==='a.tex').length,1);
  const doc=structuredClone({content:editable.content});
  doc.content[1].content[0].content[0].text='Edited once.';
  assert.deepEqual(projectDocumentEdits(editable,doc),new Map([['0',root],['1','Edited once.\n']]));
});
test('missing includes are retained in authoritative source and diagnosed',()=>{
  const p=fixture([['main.tex','before\n\\input{missing}\nafter']]);
  const c=composeProject(p,'0');
  assert.ok(c.issues.length);
  assert.equal(c.sources.get('0'),p.file('0').draft);
});
test('repeated includes compose twice and unique-file edits write back',()=>{
  const root='Before.\n\n\\input{a}\n\nBetween.\n\n\\input{a}\n\nAfter.\n';
  const project=fixture([['main.tex',root],['a.tex','Child.\n']]);
  const c=composeProject(project,'0',{repeated:'all'});
  assert.deepEqual(c.issues,[]);
  assert.equal(c.hasRepeated,true);
  assert.deepEqual(c.regions.filter(r=>r.path==='a.tex').map(r=>r.occurrence),[0,1]);
  const doc=structuredClone({content:c.content});
  doc.content[2].content[0].content[0].text='Between edited.';
  const changes=projectDocumentEdits(c,doc);
  assert.ok(changes);
  assert.equal(changes.get('0'),root.replace('Between.','Between edited.'));
  assert.equal(changes.get('1'),'Child.\n');
});
test('editing an occurrence of a repeated file is refused, not silently dropped',()=>{
  const root='\\input{a}\n\n\\input{a}\n';
  const project=fixture([['main.tex',root],['a.tex','Child.\n']]);
  const c=composeProject(project,'0',{repeated:'all'});
  const doc=structuredClone({content:c.content});
  doc.content[1].content[0].content[0].text='Edited once.';
  assert.equal(projectDocumentEdits(c,doc),null);
  const untouched=structuredClone({content:c.content});
  assert.deepEqual(projectDocumentEdits(c,untouched),new Map([['0',root],['1','Child.\n']]));
});
test('preamble surgery splices only drafts that still start with the old preamble',()=>{
  const updated='\\documentclass{article}\n\\begin{document}\nBody.\n\\end{document}\n';
  const oldPreamble='\\documentclass{article}\n';
  const written='\\documentclass[a4paper]{article}\n';
  assert.equal(splicePreamble(updated,oldPreamble,written),written+updated.slice(oldPreamble.length));
  assert.equal(splicePreamble(updated,oldPreamble,oldPreamble),updated,'Identical preambles leave the draft alone');
  const drifted='external edit\n\\begin{document}\nBody.\n\\end{document}\n';
  assert.equal(splicePreamble(drifted,oldPreamble,written),drifted,'Drifted drafts are never corrupted by the splice');
  assert.equal(splicePreamble(undefined,oldPreamble,written),undefined);
});

test('continuation after a final input belongs to the parent with a real paragraph break',()=>{
  for(const eol of ['\n','\r\n']){
    const root=['\\documentclass{article}','\\begin{document}','Root.','','\\input{child}','\\end{document}',''].join(eol);
    const p=fixture([['main.tex',root],['child.tex','Child.'+eol]]),c=composeProject(p,'0');
    assert.equal(c.regions.at(-1).continuation,true);
    const doc=structuredClone({content:c.content});doc.content.at(-1).content=[{type:'paragraph',content:[{type:'text',text:'Parent continuation.'}]}];
    const changes=projectDocumentEdits(c,doc);assert.ok(changes);
    assert.equal(changes.get('1'),'Child.'+eol);
    assert.equal(changes.get('0'),root.replace('\\input{child}'+eol,'\\input{child}'+eol+eol+'Parent continuation.'+eol));
    assert.equal(projectDocumentEdits(c,{content:c.content}).get('0'),root,'Choosing a boundary without typing leaves source unchanged');
  }
});

test('editing an empty parent slot before or between inputs creates source paragraph boundaries',()=>{
  const root='\\documentclass{article}\n\\begin{document}\n\\input{a}\n\\input{b}\n\\end{document}\n';
  const p=fixture([['main.tex',root],['a.tex','A.\n'],['b.tex','B.\n']]),c=composeProject(p,'0');
  const doc=structuredClone({content:c.content});
  doc.content[0].content=[{type:'paragraph',content:[{type:'text',text:'Before.'}]}];
  doc.content[2].content=[{type:'paragraph',content:[{type:'text',text:'Between.'}]}];
  const changes=projectDocumentEdits(c,doc);assert.ok(changes);
  assert.equal(changes.get('0'),'\\documentclass{article}\n\\begin{document}\nBefore.\n\n\\input{a}\n\nBetween.\n\n\\input{b}\n\\end{document}\n');
  assert.equal(changes.get('1'),'A.\n');assert.equal(changes.get('2'),'B.\n');
});

test('rapid parent continuation preserves typed spaces separately from existing source whitespace',()=>{
  const root='\\begin{document}\r\n\\input{child}\r\n\r\nParen  \r\n\\end{document}\r\n';
  const project=fixture([['main.tex',root],['child.tex','Child.\r\n']]);
  const session=new ProjectDocumentSession(),initial=session.compose(project,'0');
  const document=structuredClone({content:initial.content});
  session.hydrate(initial,document);
  const text=document.content.at(-1).content[0].content[0];
  text.text='Parent ';
  const draft=root.replace('Paren  ','Parent   ');
  assert.equal(session.changes(document)?.get('0'),draft);
  project.file('0').draft=draft;
  assert.ok(session.rebase(session.compose(project,'0',{boundariesOnly:true}),document));
  text.text='Parent continuation.';
  assert.equal(session.changes(document)?.get('0'),root.replace('Paren','Parent continuation.'));
});

test('rebasing project regions keeps an earlier formula edit during a later native paragraph split',()=>{
  const root='\\begin{document}\n\\input{child}\n\\end{document}\n';
  const child='AlphaBeta\n\n\\[\\frac{z}{}\\]\n';
  const project=fixture([['main.tex',root],['child.tex',child]]);
  const session=new ProjectDocumentSession();
  const initial=session.compose(project,'0');
  const document=structuredClone({content:initial.content});
  session.hydrate(initial,document);
  document.content[1].content[1].attrs.latex='\\frac{z}{q}';
  const withFormula=child.replace('}{','}{q');
  project.file('1').draft=withFormula;
  assert.ok(session.rebase(session.compose(project,'0',{boundariesOnly:true}),document));
  const split=structuredClone(document);
  split.content[1].content.splice(0,1,...['Alpha','Beta'].map(text=>
    ({type:'paragraph',content:[{type:'text',text}]})));
  assert.equal(session.changes(split)?.get('1'),withFormula.replace('AlphaBeta','Alpha\n\nBeta'));
  assert.equal(session.changes(split)?.get('0'),root);
  assert.equal(session.changes(document)?.get('1'),withFormula);
  project.file('1').draft=session.changes(split).get('1');
  assert.ok(session.rebase(session.compose(project,'0',{boundariesOnly:true}),split));
  assert.equal(session.changes(document)?.get('1'),withFormula);
  assert.equal(session.changes(document)?.get('0'),root);
});

test('a proven native project revision deletes a formula and restores exact drafts with history',()=>{
  const root='\\begin{document}\n\\input{child}\n\nAfter.\n\\end{document}\n';
  const child='Original.\r\n\r\n\\[x\\]\r\n';
  const project=fixture([['main.tex',root],['child.tex',child]]);
  const session=new ProjectDocumentSession();
  const original=session.compose(project,'0');
  const schema=new Schema({nodes:{
    doc:{content:'projectRegion+'},
    projectRegion:{content:'block+',attrs:{regionKey:{default:''},path:{default:''},trail:{default:[]}}},
    paragraph:{group:'block',content:'text*'},
    mathBlock:{group:'block',attrs:{latex:{}}},
    text:{},
  }});
  const read=content=>schema.nodeFromJSON({type:'doc',content});
  const before=read(original.content);
  session.hydrate(original,before.toJSON());
  const changed=structuredClone(original.content);
  changed[1].content.splice(1,1);
  changed[1].content[0].content[0].text='Replacement.';
  changed[2].content[0].content[0].text='ter.';
  const after=read(changed);
  const beforeDrafts=new Map([['0',root],['1',child]]);
  const afterDrafts=new Map([['0',root.replace('After.','ter.')],['1','Replacement.\r\n\r\n\r\n']]);
  const verified=session.verify(project,after,afterDrafts);
  assert.ok(verified);
  assert.equal(session.verify(project,after,new Map(afterDrafts).set('1','Wrong.')),null);
  assert.equal(session.verify(project,after,new Map(afterDrafts).set('0',root.replace('\\input{child}',''))),null);
  session.record(project,{before:{doc:before,drafts:beforeDrafts},after:{doc:after,drafts:afterDrafts}});
  for(const [id,draft] of afterDrafts)project.file(id).draft=draft;
  session.hydrate(verified,after.toJSON());
  assert.deepEqual(session.restore(project,{before:after,doc:before}).drafts,beforeDrafts);
  project.file('1').draft+=' external edit';
  assert.equal(session.restore(project,{before:after,doc:before}),null);
});

test('project undo and redo distinguish commands with the same rich document',()=>{
  const root='\\begin{document}\n\\input{child}\n\\end{document}\n';
  const child='\\newpage\r\n',cleared='\\clearpage\r\n';
  const project=fixture([['main.tex',root],['child.tex',child]]);
  const session=new ProjectDocumentSession(),composition=session.compose(project,'0');
  const schema=new Schema({nodes:{
    doc:{content:'projectRegion+'},
    projectRegion:{content:'block+',attrs:{regionKey:{default:''},path:{default:''},trail:{default:[]}}},
    paragraph:{group:'block'},pageBreak:{group:'block'},text:{},
  }});
  const doc=schema.nodeFromJSON({type:'doc',content:composition.content});
  session.hydrate(composition,doc.toJSON());
  const before=new Map([['1',child]]),after=new Map([['1',cleared]]);
  const verified=session.verify(project,doc,after);
  assert.ok(verified);
  session.record(project,{before:{doc,drafts:before},after:{doc,drafts:after}});
  project.file('1').draft=cleared;
  session.hydrate(verified,doc.toJSON());
  const undo=session.restore(project,{before:doc,doc});
  assert.deepEqual(undo.drafts,before);
  project.file('1').draft=child;
  session.hydrate(undo.composition,doc.toJSON());
  assert.deepEqual(session.restore(project,{before:doc,doc}).drafts,after);
});

test('project revisions recheck nested include ownership and reject obsolete drafts',()=>{
  const project=fixture([['main.tex','\\input{part/a}'],['part/a.tex','\\input{b}'],
    ['b.tex','Root.\n'],['part/b.tex','Nested.\r\n']]);
  const session=new ProjectDocumentSession();
  const schema=new Schema({nodes:{
    doc:{content:'projectRegion+'},
    projectRegion:{content:'block+',attrs:{regionKey:{default:''},path:{default:''},trail:{default:[]}}},
    paragraph:{group:'block',content:'text*'},text:{},
  }});
  function edit(){
    const composition=session.compose(project,'0');
    const before=schema.nodeFromJSON({type:'doc',content:composition.content});
    session.hydrate(composition,before.toJSON());
    const after=before.toJSON();
    after.content[2].content[0].content[0].text='Changed.';
    return {before,doc:schema.nodeFromJSON(after)};
  }
  const change=edit(),drafts=new Map([['3','Changed.\r\n']]);
  assert.ok(session.verify(project,change.doc,drafts));
  assert.deepEqual(session.prepare(project,change).drafts,drafts);
  project.file('3').draft+='External.';
  assert.equal(session.prepare(project,change),null);
  assert.equal(session.verify(project,change.doc,drafts),null);
  const nested=project.file('3');
  project.files.delete(nested.path);
  const fallback=edit(),cached=session.composition;
  project.files.set('notes.tex',{id:'4',path:'notes.tex',kind:'tex',draft:'Unrelated.'});
  assert.ok(session.current(project,cached));
  assert.deepEqual(session.prepare(project,fallback).drafts,new Map([['2','Changed.\n']]));
  project.files.set(nested.path,nested);
  assert.equal(session.prepare(project,fallback),null);
  session.clear();
  assert.equal(session.current(project,cached),false);
});

test('dotted input names compose the TeX file before a sibling resource and keep authored bytes',()=>{
  const root='\\documentclass{article}\r\n\\begin{document}\r\n\\input{intro.v1}\r\n\\include{method.rev2}\r\n\\end{document}\r\n';
  const project=fixture([
    ['main.tex',root],['intro.v1','Resource bytes.'],['intro.v1.tex','Introduction.\r\n'],
    ['method.rev2.tex','Method.\r\n'],['method.rev2.tex.tex','Different file.\r\n'],
  ]);
  project.files.get('intro.v1').kind='resource';
  for(const engine of ['xelatex','lualatex']){
    const composition=composeProject(project,'0',{engine});
    assert.deepEqual(composition.issues,[]);
    assert.deepEqual(composition.regions.map(region=>region.path),
      ['main.tex','intro.v1.tex','main.tex','method.rev2.tex','main.tex']);
    const doc=structuredClone({content:composition.content});
    doc.content[1].content[0].content[0].text='Revised introduction.';
    const restored=projectDocumentEdits(composition,{content:composition.content});
    assert.equal(restored.get('0'),root);
    assert.equal(restored.get('2'),'Introduction.\r\n');
    const changes=projectDocumentEdits(composition,doc);
    assert.equal(changes.get('0'),root);
    assert.equal(changes.get('2'),'Revised introduction.\r\n');
    assert.equal(changes.get('3'),'Method.\r\n');
    assert.equal(changes.has('1'),false);
  }
});
