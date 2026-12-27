import {Schema} from '@tiptap/pm/model';
import {documentNumbers} from '../apps/web/latex/document-numbering.mjs';
import {collectPrintEntry} from '../apps/web/latex/package-print.mjs';
import {createGlossaryContext,finalizeGlossaryLists} from '../apps/web/latex/glossaries.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {loadEnvironmentDefinitions,staticMacroCommands} from '../apps/web/latex/environment-definitions.mjs';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {importEditorBlocks,sourceProjection,richSourceChanges} from '../apps/web/src/editor/source-sync.js';
import {printExamples} from './fixtures/package-print.mjs';

function read(sample,engine){
  const source=['\\documentclass{'+(sample.documentClass||'article')+'}',sample.before,
    '\\usepackage'+(sample.options?'['+sample.options+']':'')+'{'+sample.name+'} % keep',
    sample.setup,'\\begin{document}',sample.body,'','Unrelated.','\\end{document}','']
    .filter(s=>s!==undefined).join('\n').replaceAll('\n','\r\n');
  const {start,blocks}=parseDocument(source);
  const env=loadEnvironmentDefinitions(start,{engine});
  const glossary=createGlossaryContext(source,{preamble:start,environmentDefinitions:env});
  const options={engine,glossary,environmentDefinitions:env,macroCommands:staticMacroCommands(start,env)};
  const doc={type:'doc',content:blocks.flatMap(b=>importEditorBlocks(b,options))};
  finalizeGlossaryLists(glossary);
  return {source,doc,options};
}

for(const sample of printExamples)for(const engine of ['xelatex','lualatex']){
  test(engine+' '+sample.name+(sample.combined?' combined':' plain')+' keeps the neighbouring prose editable',()=>{
    const {source,doc,options}=read(sample,engine);
    const nodes=doc.content;
    assert.equal(nodes[0].type,'paragraph');
    if(sample.output)assert.equal(nodes[1].attrs.source.trim(),sample.output.replaceAll('\n','\r\n'));
    for(const [i,word] of sample.combined?[[0,sample.lead],[2,'After']]:[[0,sample.lead]]){
      const next=structuredClone(doc);
      const text=next.content[i].content.find(n=>n.text?.includes(word));
      assert.ok(text,word);
      text.text=text.text.replace(word,word+' edited');
      const base=sourceProjection(source,doc,options);
      assert.ok(base);
      const changes=richSourceChanges(base,next,{editProse:true});
      assert.ok(changes?.length);
      assert.equal(changes.toReversed().reduce((s,c)=>s.slice(0,c.from)+c.insert+s.slice(c.to),source),
        source.replace(word,word+' edited'));
    }
  });
}


test('literal print commands do not escape their enclosing argument or inactive branch',()=>{
  for(const body of [
    'Before \\unknown[\\printindex]{X} end.',
    'Before \\unknown[\\inner[a]\\printindex]{X} end.',
    'Before \\emph{\\printindex} end.',
    'Before \\verb|\\printindex| end.',
    'Before %\\printindex\n after.',
    'Before \\iffalse X \\printindex\\fi after.',
    'Before \\unknown\\printindex after.',
  ]){
    const {doc}=read({name:'makeidx',setup:'\\makeindex',body},'xelatex');
    assert.equal(doc.content.length,2,body);
    assert.ok(!doc.content.some(n=>n.attrs?.packagePreview?.kind==='index'));
  }
});

test('ambiguous providers, custom definitions and malformed options never authorize a print preview',()=>{
  for(const sample of [
    {name:'imakeidx',before:'\\usepackage{makeidx}',body:'A\\printindex[people]B'},
    {name:'imakeidx',setup:'\\renewcommand{\\printindex}[1]{#1}',body:'A\\printindex{mine}B'},
    {name:'imakeidx',body:'A\\printindex[unfinished'},
    {name:'biblatex',body:'A\\printbiblist[heading=none]'},
    {name:'xcolor',body:'A\\printindex B'},
  ]){
    const {doc}=read(sample,'xelatex');
    assert.equal(doc.content.length,2,sample.body);
  }
});

test('only a matching no-index route builds a glossary from the terms actually used',()=>{
  const s={name:'glossaries',setup:'\\makenoidxglossaries\n'+
      '\\newglossaryentry{a}{name=Alpha,description=First}\n'+
      '\\newglossaryentry{b}{name=Beta,description=Second}',
    body:'Test \\gls{b}.\\printnoidxglossary[title={Local terms}]End.'};
  const {doc}=read(s,'xelatex');
  const list=doc.content[1];
  assert.equal(list.type,'glossaryList');
  assert.equal(list.attrs.indexing,'noidx');
  assert.equal(list.attrs.title,'Local terms');
  assert.equal(list.attrs.source,'\\printnoidxglossary[title={Local terms}]');
  assert.deepEqual(JSON.parse(list.attrs.rows).map(row=>row.id),['b']);
  for(const partial of [
    {body:'Test \\gls{b}.\\printglossaries'},
    {body:'Test \\gls{b}.\\printnoidxglossary[type=private]'},
    {setup:s.setup+'\\makeglossaries'},
    {setup:s.setup+'\\renewcommand{\\printnoidxglossary}{Custom}'},
  ]){
    const {doc}=read({...s,...partial},'xelatex');
    assert.ok(!doc.content.some(n=>n.type==='glossaryList'));
  }
});

test('nonliteral entries invalidate only their own index',()=>{
  const lists=new Map();
  const add=(key,name)=>collectPrintEntry(lists,{type:{name:'index'},attrs:{key,options:[name]}});
  add('one@First','terms');
  add('Ada','people');
  assert.deepEqual([...lists.get('index:terms').values()],['First']);
  add('Heading!Child','terms');
  add('Next','terms');
  assert.equal(lists.get('index:terms'),null);
  assert.deepEqual([...lists.get('index:people').values()],['Ada']);
});

test('static flags do not infer values from hooks, conflicting declarations or other files',()=>{
  const sample={name:'etoolbox',setup:'\\newtoggle{draft}\\toggletrue{draft}',body:'\\iftoggle{draft}{Draft}{Final}'};
  for(const setup of [sample.setup+'\\input{more}',sample.setup+'\\newtoggle{draft}',
    sample.setup+'\\AtBeginDocument{\\togglefalse{draft}}',
    '\\newtoggle{draft}\\ifdefined\\flag\\toggletrue{draft}\\fi','\\newbool{draft}']){
    const {doc}=read({...sample,setup},'xelatex');
    assert.equal(doc.content[0].attrs?.packagePreview,undefined,setup);
  }
  const {doc}=read(sample,'lualatex');
  const {packagePreview:view}=doc.content[0].attrs;
  assert.equal(view.text,'Draft');
  const schema=new Schema({nodes:{
    doc:{content:'block*'},text:{group:'inline'},raw:{group:'block',atom:true,
      attrs:{source:{default:''},packagePreview:{default:null}}},
  }});
  const test=schema.nodeFromJSON(doc.content[0]);
  const mutation=schema.node('raw',{source:'\\togglefalse{draft}'});
  assert.equal(documentNumbers(schema.node('doc',null,[test])).packageValues.get(0),'Draft');
  assert.equal(documentNumbers(schema.node('doc',null,[mutation,test])).packageValues.has(1),false);
});
