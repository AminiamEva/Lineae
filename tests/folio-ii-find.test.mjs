import test from 'node:test';
import assert from 'node:assert/strict';
import {Manuscript} from '../apps/web/folio/model.mjs';
import {Compositor} from '../apps/web/folio/layout.mjs';
import {findMatches,replaceMatches} from '../apps/web/folio/find.mjs';
const metrics={glyph:(text,size)=>({text,size,width:12,ascent:10,height:14}),pair:()=>0,math:()=>({width:25,ascent:15,height:20}),image:()=>null,raw:()=>20};
const R=String.raw;

function search(source,query){
  const m=new Manuscript(source,{xe:true});
  const layout=new Compositor(metrics).layout(source,m.doc);
  return {m,layout,hits:findMatches(layout,query)};
}
function replace(source,query,replacement){
  const {m,layout,hits}=search(source,query);
  const op=replaceMatches(m,layout,hits,replacement);
  assert.ok(op?.edits);
  m.apply(op.edits,op.next);
  const out=m.source;
  m.history();
  assert.equal(m.source,source);
  m.history(true);
  assert.equal(m.source,out);
  return m;
}

test('A rejected partial logo match cannot hide the next complete word',() => {
  assert.equal(replace(R`\TeX{}eXeX`,'eXe','!').source,R`\TeX{}!X`);
});

test('Table search treats a pasted tab as literal whitespace, never a second cell',() => {
  const source=R`\begin{tabular}{ll}X&keep\\Y&Z\end{tabular}`;
  assert.equal(replace(source,'X','a\tb').source,source.replace('X','a b'));
});

test('A styled replacement preserves the CJK join before the first match',() => {
  const m=replace('汉\r\n字\\textbf{好}','字好','X');
  assert.equal(m.source,'汉%\r\nX\\textbf{}');
  assert.equal(m.selection.head,m.source.indexOf('X')+1);
});

test('Deleting all words separated by discardable spaces keeps a writable paragraph',() => {
  const m=replace('Left\n\nX X\n\nRight','X','');
  assert.equal(m.doc.blocks.length,3);
  assert.equal(m.selection.head,m.doc.blocks[1].bodyFrom);
  assert.equal(m.source,'Left\n\n\\strut{} \n\nRight');
});

test('Disjoint deletions cannot turn a literal list prefix into an item option',() => {
  const m=replace(R`\begin{enumerate}\item X X[body]\end{enumerate}`,'X','');
  assert.match(m.source,/\\lbrack\{\}body\]/);
  assert.equal(m.doc.blocks[0].items[0].runs.map(r=>r.text).join(''),'[body]');
});

test('A pending input strip cannot masquerade as complete visible search results',() => {
  const {m,layout,hits}=search('one\n\none','one');
  const pending={...layout,inputOnly:true,lines:layout.lines.slice(0,1)};
  assert.deepEqual(findMatches(pending,'one'),[]);
  assert.equal(replaceMatches(m,pending,hits,'two'),undefined);
});

test('Out of order native fields still search in manuscript order',() => {
  const {layout}=search('a\n\na','a');
  const found=findMatches({...layout,lines:layout.lines.slice().reverse()},'a');
  assert.deepEqual(found.map(h=>h.from),[0,3]);
});
