import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {sourceProjection, richSourceChanges} from '../apps/web/src/editor/source-sync.js';
import {importBlocks, serialize} from '../apps/web/src/editor/latex-codec.js';
import {composeProject} from '../apps/web/src/project/include-document.mjs';
test('fragment parsing preserves exact bytes, including empty and trailing blank lines', () => {
  for(const text of ['', 'Text', 'Text\r\n', 'Text\n\n', '\\section{中文}\r\n\r\nParagraph.\r\n']) {
    assert.equal(parseDocument(text),null);
    const parsed=parseDocument(text,{fragment:true});
    assert.ok(parsed);
    assert.equal(parsed.start+parsed.blocks.join('')+parsed.end,text);
  }
});
test('fragment rich edits use child-file offsets without introducing a document wrapper', () => {
  const text='Child paragraph.\r\n';
  const doc={content:parseDocument(text,{fragment:true}).blocks.flatMap(importBlocks)};
  const projection=sourceProjection(text,doc,{fragment:true});
  doc.content[0].content[0].text='Changed paragraph.';
  const changes=richSourceChanges(projection,doc);
  assert.ok(changes);
  let result=text;
  for(const change of [...changes].reverse()) result=result.slice(0,change.from)+change.insert+result.slice(change.to);
  assert.equal(result,'Changed paragraph.\r\n');
});

function applyChanges(text,changes){assert.ok(changes);return changes.toReversed().reduce((value,change)=>value.slice(0,change.from)+change.insert+value.slice(change.to),text);}
test('append after the final heading and continue typing through empty paragraphs',()=>{
 let source='\\section{Heading}\n';
 const initial={content:parseDocument(source,{fragment:true}).blocks.flatMap(importBlocks)};
 const doc=structuredClone(initial);doc.content.push({type:'paragraph'});
 source=applyChanges(source,richSourceChanges(sourceProjection(source,initial,{fragment:true}),doc));
 const projection=sourceProjection(source,doc,{fragment:true});assert.ok(projection);
 doc.content[1].content=[{type:'text',text:'Typed after heading'}];
 source=applyChanges(source,richSourceChanges(projection,doc));assert.match(source,/Typed after heading/);
});
test('escaped characters stay editable across successive project patches',()=>{
 let source='',doc={content:[{type:'paragraph'}]},projection=sourceProjection(source,doc,{fragment:true});
 for(const text of ['#','#a','#a正文','#a正文!']){
  doc=structuredClone(doc);doc.content[0].content=[{type:'text',text}];source=applyChanges(source,richSourceChanges(projection,doc));projection=sourceProjection(source,doc,{fragment:true});assert.ok(projection);
 }
 assert.match(source,/\\#a正文!/);
});

test('heading and first paragraph retain their original separator during indentation',()=>{
 const text='\\documentclass{article}\n\\begin{document}\n\\section{Heading}\nFirst paragraph.\n\nSecond paragraph.\n\\end{document}\n';
 const parsed=parseDocument(text,{fragment:true});
 const content=parsed.blocks.flatMap(importBlocks);
 const doc={type:'doc',content};
 const projection=sourceProjection(text,doc,{fragment:true});
 const next=structuredClone(doc);
 const first=next.content.find(node=>node.type==='paragraph'&&node.content?.some(child=>child.text==='First paragraph.'));
 first.attrs={...first.attrs,indent:true,explicitIndent:true};
 const changes=richSourceChanges(projection,next);
 assert.ok(changes);
 const actual=changes.sort((a,b)=>b.from-a.from).reduce((value,change)=>value.slice(0,change.from)+change.insert+value.slice(change.to),text);
 assert.equal(actual,text.replace('First paragraph.','\\indent First paragraph.'));
});

test('raw regions carry attrs.source so serialize reproduces their exact bytes',()=>{
  function fixture(entries){
    const files=new Map(entries.map(([path,draft],i)=>[path,{id:String(i),path,draft,kind:'tex'}]));
    return {files,file:id=>[...files.values()].find(f=>f.id===id)};
  }
  // Child content that cannot parse structurally (unbalanced brace) degrades to a raw node.
  const child='\\textbf{broken\n';
  const root='\\input{a}\n';
  const c=composeProject(fixture([['main.tex',root],['a.tex',child]]),'0');
  assert.deepEqual(c.issues,[]);
  assert.deepEqual(c.regions.map(r=>r.path),['main.tex','a.tex','main.tex']);
  const region=c.regions[1];
  assert.equal(region.path,'a.tex');
  assert.equal(region.doc.content[0].type,'raw');
  assert.equal(region.doc.content[0].attrs.source,child);
  assert.equal(serialize(region.doc),child);
  // A patched draft must never serialize a region to undefined (L21 regression).
  assert.equal(serialize({type:'doc',content:[{type:'raw',attrs:{source:child}}]}),child);
});
