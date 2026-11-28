import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {sourceStructure} from '../apps/web/latex/source-structure.mjs';
import {parseInline} from '../apps/web/latex/inline.mjs';
import {importBlocks} from '../apps/web/latex/blocks.mjs';
import {serialize} from '../apps/web/src/editor/latex-codec.js';

const blocks = source => parseDocument(source,{fragment:true})?.blocks.flatMap(raw=>importBlocks(raw))??[];

test('L5: a fragment with a literal begin document line keeps all content inside the body',()=>{
  const source='Intro.\n\n\\begin{document}\nText.';
  const nodes=blocks(source);
  assert.equal(nodes.length,2);
  assert.equal(nodes[0].type,'paragraph');
  assert.equal(nodes[0].content[0].text,'Intro.');
  assert.equal(nodes[1].type,'raw');
  assert.equal(nodes[1].attrs.source,'\\begin{document}\nText.');
});
test('L6: a CR-ending fragment round-trips without a stray carriage return',()=>{
  const source='First.\r';
  const nodes=blocks(source);
  assert.equal(nodes.length,1);
  assert.equal(nodes[0].type,'paragraph');
  assert.equal(nodes[0].content[0].text,'First.');
  assert.equal(serialize(nodes[0]).trim(),'First.');
});
test('empty fragment parses to no blocks',()=>{
  assert.deepEqual(blocks(''),[]);
});
test('L7: \\verb* accepts * as its delimiter',()=>{
  const tokens=[...sourceStructure('\\verb**$x$*')];
  assert.equal(tokens.some(token=>token.kind==='inlineMath'),false,'$ inside verb content is not math');
  assert.equal(tokens.at(-1)?.kind==='invalid',false);
  const nodes=blocks('\\verb**$x$* and text.');
  assert.equal(nodes.length,1);
  assert.equal(nodes[0].type,'raw');
  assert.equal(serialize(nodes[0]).trim(),'\\verb**$x$* and text.');
});
test('L8: \\verb content must not swallow a closing delimiter on the next line',()=>{
  const tokens=[...sourceStructure('\\verb|xy\rMore|')];
  assert.equal(tokens.at(-1)?.kind,'invalid','a verb spanning a line break degrades conservatively');
});
test('L9: astral-plane verb delimiters tokenize as one code point',()=>{
  const tokens=[...sourceStructure('\\verb😀a😃$x$😀 after')];
  assert.equal(tokens.some(token=>token.kind==='inlineMath'),false,'$ inside verb content is not math');
  assert.equal(tokens.at(-1)?.kind==='invalid',false);
});
test('L10: inline math may contain escaped dollars',()=>{
  const nodes=parseInline('$a\\$b$ text');
  assert.ok(nodes,'escaped dollar inside $...$ parses');
  assert.equal(nodes[0].math,'a\\$b');
  assert.equal(parseInline('$x\\$'),null,'an escaped dollar with no bare closer stays conservative');
  assert.equal(parseInline('\\(x\\)y\\) text'),null,'a stray \\) after \\(...\\) stays conservative');
});
test('L15: footnotes accept nested braces',()=>{
  const nodes=parseInline('Text \\footnote{outer {inner} done} more');
  assert.ok(nodes,'nested braces inside \\footnote parse');
  assert.equal(nodes.find(part=>part.footnote)?.footnote,'outer {inner} done');
});
test('L14: \\item inside non-list environments does not split the block into items',()=>{
  const source='\\begin{quote}\nQuoted.\n\n\\item not a list\n\nMore.\n\\end{quote}';
  const nodes=blocks(source);
  assert.equal(nodes.length,1);
  assert.notEqual(nodes[0].type,'bulletList');
  assert.ok(['blockquote','raw'].includes(nodes[0].type),'quote with \\item stays a quote or degrades safely');
});
test('L17: a stray closing brace degrades only its own block',()=>{
  const source='First paragraph.\n\nSecond } stray.\n\nThird paragraph.\n';
  const nodes=blocks(source);
  assert.equal(nodes.length,3);
  assert.equal(nodes[0].type,'paragraph');
  assert.equal(nodes[2].type,'paragraph');
  assert.equal(nodes[2].content[0].text,'Third paragraph.');
});
test('L12: an equation label keeps the space before \\label on re-serialization',()=>{
  const source='\\begin{equation}\nx \\label{eq:one}\n\\end{equation}';
  const nodes=blocks(source);
  assert.equal(nodes.length,1);
  assert.equal(nodes[0].type,'mathBlock');
  assert.equal(nodes[0].attrs.label,'eq:one');
  assert.equal(nodes[0].attrs.latex,'\nx');
  assert.equal(nodes[0].attrs.labelSource,' \\label{eq:one}\n');
  assert.equal(serialize(nodes[0]).trim(),source);
});
test('L12b: an equation label before the body keeps its position on re-serialization',()=>{
  const source='\\begin{equation}\n\\label{eq:two} x\n\\end{equation}';
  const nodes=blocks(source);
  assert.equal(nodes.length,1);
  assert.equal(nodes[0].type,'mathBlock');
  assert.equal(nodes[0].attrs.label,'eq:two');
  assert.equal(nodes[0].attrs.labelBefore,true);
  assert.equal(serialize(nodes[0]).trim(),source);
});
test('L19: a literal environment without a clean end keeps the remainder opaque but valid',()=>{
  const tokens=[...sourceStructure('\\begin{verbatim}\nnever closed\n\\end{verbatim} trailing junk\n')];
  assert.equal(tokens.at(-1)?.kind,'invalid','unclosed literal environment is an invalid remainder');
});
test('L23: unknown commands inside headings degrade safely to raw',()=>{
  const source='\\section{Title \\weirdcommand}';
  const nodes=blocks(source);
  assert.equal(nodes.length,1);
  assert.equal(nodes[0].type,'raw');
  assert.equal(nodes[0].attrs.source,source);
});
