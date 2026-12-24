import assert from 'node:assert/strict';
import test from 'node:test';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {importBlocks} from '../apps/web/src/editor/latex-codec.js';
import {richSourceChanges, sourceProjection, standaloneInlineInsertionSource, standaloneParagraphDraft} from '../apps/web/src/editor/source-sync.js';

for (const eol of ['\n', '\r\n']) test('inserting a display preserves the source on both sides '+JSON.stringify(eol), () => {
  const source=['\\documentclass{article}','% preamble','\\begin{document}','Lead.','','Second text paragraph. % author','','Tail.','\\end{document}',''].join(eol);
  const original={type:'doc',content:parseDocument(source).blocks.flatMap(importBlocks)};
  const paragraph=original.content[1];
  const prose=text=>({...paragraph,content:[{...paragraph.content[0],text}]});
  const display={type:'mathBlock',attrs:{latex:'',display:true,id:'new'}};
  const doc={...original,content:[original.content[0],prose('Second '),display,prose('text paragraph. '),original.content[2]]};
  const apply=(s,changes)=>changes.reduceRight((s,c)=>s.slice(0,c.from)+c.insert+s.slice(c.to),s);
  const patch=richSourceChanges(sourceProjection(source,original),doc);
  assert.ok(patch);
  const split=apply(source,patch);
  assert.equal(split,source.replace('Second text','Second '+eol+'\\['+eol+eol+'\\]'+eol+eol+'text'));
  const edited=structuredClone(doc);
  edited.content[2].attrs.latex='x';
  const bodyPatch=richSourceChanges(sourceProjection(split,doc),edited);
  assert.ok(bodyPatch);
  assert.equal(apply(split,bodyPatch),split.replace('\\['+eol+eol+'\\]','\\['+eol+'x'+eol+'\\]'),'editing keeps the multiline display layout');
  const next=structuredClone(doc);
  next.content[3].content[0].text='正文 text paragraph. ';
  const written=standaloneParagraphDraft(split,sourceProjection(split,doc),JSON.stringify(doc),doc,next,3);
  assert.equal(written?.draft,split.replace('text paragraph.','正文 text paragraph.'));
});

for (const eol of ['\n', '\r\n']) test('toolbar display replaces an empty paragraph and keeps multiline layout '+JSON.stringify(eol), () => {
  const source=['\\documentclass{article}','\\begin{document}','Alpha.','','Beta.','\\end{document}',''].join(eol);
  const original={type:'doc',content:parseDocument(source).blocks.flatMap(importBlocks)};
  const before={...original,content:[original.content[0],{type:'paragraph',attrs:{}},original.content[1]]};
  const display={type:'mathBlock',attrs:{latex:'',display:true,id:'new'}};
  const doc={...before,content:[original.content[0],display,original.content[1]]};
  const apply=(s,changes)=>changes.reduceRight((text,c)=>text.slice(0,c.from)+c.insert+text.slice(c.to),s);
  const changes=richSourceChanges(sourceProjection(source,before),doc,{editProse:true});
  assert.ok(changes);
  const inserted=apply(source,changes);
  assert.equal(inserted,source.replace('Alpha.'+eol+eol+'Beta.','Alpha.'+eol+'\\['+eol+eol+'\\]'+eol+eol+'Beta.'));
  const edited=structuredClone(doc);
  edited.content[1].attrs.latex='x';
  const body=richSourceChanges(sourceProjection(inserted,doc),edited,{editProse:true});
  assert.ok(body);
  assert.equal(apply(inserted,body),inserted.replace('\\['+eol+eol+'\\]','\\['+eol+'x'+eol+'\\]'));
});

for (const eol of ['\n','\r\n']) test('one inline insertion preserves untouched source '+JSON.stringify(eol), () => {
  const source=['\\documentclass{article}','% author','\\begin{document}','Alpha beta gamma.','','Tail.','\\end{document}',''].join(eol);
  const before={type:'doc',content:parseDocument(source).blocks.flatMap(importBlocks)};
  const projection=sourceProjection(source,before);
  for (const [latex,printed] of [['\\displaystyle x+z','\\displaystyle x+z'],['\\frac{x}{\\placeholder{}}','\\frac{x}{}']]) {
    const after=structuredClone(before);
    after.content[0].content=[{type:'text',text:'Alpha '},{type:'math',attrs:{latex}},{type:'text',text:'beta gamma.'}];
    assert.equal(standaloneInlineInsertionSource(projection,before,after),source.replace('Alpha beta','Alpha $'+printed+'$beta'));
    after.content[1].content[0].text='Changed tail.';
    assert.equal(standaloneInlineInsertionSource(projection,before,after),null);
  }
});
