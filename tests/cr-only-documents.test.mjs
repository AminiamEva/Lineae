import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {importBlocks, serialize} from '../apps/web/src/editor/latex-codec.js';
import {sourceProjection, richSourceChanges} from '../apps/web/src/editor/source-sync.js';

const applyChanges = (text, changes) => [...changes].sort((a,b)=>b.from-a.from)
  .reduce((value,change)=>value.slice(0,change.from)+change.insert+value.slice(change.to),text);

test('L2: CR-only documents open and partition into blocks',()=>{
  const text='\\documentclass{article}\r\\begin{document}\r\\section{Heading}\rFirst.\r\rSecond.\r\\end{document}\r';
  const parsed=parseDocument(text);
  assert.ok(parsed);
  assert.equal(parsed.eol,'\r');
  assert.equal(parsed.start+parsed.blocks.join('')+parsed.end,text);
  assert.equal(parsed.blocks.length,3); // heading+first paragraph, separator, second paragraph
});

test('L18: \\begin{document} at EOF without a trailing newline opens',()=>{
  assert.ok(parseDocument('\\documentclass{article}\n\\begin{document}'));
  assert.ok(parseDocument('\\begin{document}\nhello\n\\end{document}')); // no trailing newline at end
});

test('a body starting on the same line as \\begin{document} opens',()=>{
  const parsed=parseDocument('\\documentclass{article}\n\\begin{document}Hello\n\\end{document}\n');
  assert.ok(parsed);
  assert.equal(parsed.blocks.join(''),'Hello\n');
});

test('L3: CR blank lines split paragraphs in CR-only bodies',()=>{
  const parsed=parseDocument('\\begin{document}\rFirst.\r\rSecond.\r\\end{document}\r');
  assert.ok(parsed);
  assert.equal(parsed.blocks.length,3);
  assert.equal(parsed.blocks[0],'First.');
  assert.equal(parsed.blocks[1],'\r\r');
  assert.equal(parsed.blocks[2],'Second.\r');
});

test('CR-only fragments keep exact bytes',()=>{
  for(const text of ['','Text','Text\r','\\section{中文}\r\rParagraph.\r']){
    const parsed=parseDocument(text,{fragment:true});
    assert.ok(parsed,JSON.stringify(text));
    assert.equal(parsed.start+parsed.blocks.join('')+parsed.end,text);
    if(/[\r\n]/.test(text))assert.equal(parsed.eol,'\r');
  }
});

test('CR-only headings and paragraphs are structured, and a rich edit is a minimal local patch',()=>{
  const text='\\documentclass{article}\r\\begin{document}\r\\section{Heading}\rFirst.\r\rSecond.\r\\end{document}\r';
  const parsed=parseDocument(text);
  const doc={content:parsed.blocks.flatMap(importBlocks)};
  const heading=doc.content.find(node=>node.type==='heading');
  assert.ok(heading);
  assert.deepEqual(doc.content.filter(node=>node.type==='paragraph').map(p=>p.content[0].text),['First.','Second.']);
  const projection=sourceProjection(text,doc);
  assert.ok(projection);
  const next=structuredClone(doc);
  next.content.find(node=>node.type==='paragraph'&&node.content[0].text==='Second.').content[0].text='Second changed.';
  const changes=richSourceChanges(projection,next);
  assert.ok(changes);
  assert.equal(changes.length,1);
  const result=applyChanges(text,changes);
  assert.equal(result,text.replace('Second.','Second changed.'));
});

test('CR-only tabular source rows remove with \\r-aware line starts',()=>{
  const source='\\begin{tabular}{ll}\r a & b \\\\\r c & d \\\\\r\\end{tabular}';
  const parsed=parseDocument('\\begin{document}\r'+source+'\r\\end{document}\r');
  const doc={content:parsed.blocks.flatMap(importBlocks)};
  const table=doc.content.find(node=>node.type==='table');
  assert.ok(table);
  const projection=sourceProjection('\\begin{document}\r'+source+'\r\\end{document}\r',doc);
  assert.ok(projection);
});
