import test from 'node:test';
import assert from 'node:assert/strict';
import {importBlocks, serialize} from '../apps/web/src/editor/latex-codec.js';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {richSourceChanges, sourceProjection} from '../apps/web/src/editor/source-sync.js';

const wrap = body => '\\begin{document}\r\nBefore.\n\n' + body + '\r\n\nAfter.\n\\end{document}\r\n';
const doc = source => ({type: 'doc', content: parseDocument(source).blocks.flatMap(block => importBlocks(block))});
const firstList = source => importBlocks(source)[0];

test('four nested kernel lists keep their own labels and heights', () => {
  const source = String.raw`\begin{enumerate}
\item L1
  \begin{itemize}
  \item L2
    \begin{enumerate}
    \item L3
      \begin{itemize}
      \item L4
      \end{itemize}
    \end{enumerate}
  \end{itemize}
\end{enumerate}`;
  const list = firstList(source);
  assert.equal(list.type, 'orderedList');
  let depth = 0;
  const walk = node => {
    if (!['orderedList', 'bulletList', 'descriptionList'].includes(node?.type)) return;
    depth++;
    for (const item of node.content ?? []) for (const child of item.content ?? []) walk(child);
  };
  walk(list);
  assert.equal(depth, 4);
  const canonical = serialize(list);
  assert.equal(serialize(importBlocks(canonical)[0]), canonical);
});

test('sibling counters are isolated and explicit start values survive', () => {
  const source = String.raw`\begin{enumerate}[start=3]
\item Three
\end{enumerate}
\begin{enumerate}
\item One
\end{enumerate}`;
  const nodes = importBlocks(source);
  assert.deepEqual(nodes.map(node => node.attrs?.start), [3, undefined]);
  const output = nodes.map(serialize).join('');
  assert.match(output, /\[start=3\]/);
  assert.equal(importBlocks(output)[0].attrs.start, 3);
});

test('description and enumerate labels keep nested brackets, wide text and empty labels', () => {
  const source = String.raw`\begin{description}
\item[{[a]}] Bracketed.
\item[\textbf{Wide label that overflows the label box}] Wide.
\item[] Empty.
\end{description}
\begin{enumerate}
\item[甲、] 中文标签。
\item Second.
\end{enumerate}`;
  const [description, enumerate] = importBlocks(source);
  assert.deepEqual(description.content.map(item => item.attrs.term),
    ['{[a]}', '\\textbf{Wide label that overflows the label box}', '']);
  assert.equal(enumerate.content[0].attrs.itemLabel, '甲、');
  const outputDescription = serialize(description);
  assert.ok(outputDescription.startsWith('\\begin{description}\n'));
  assert.ok(outputDescription.endsWith('\\end{description}\n\n'));
  assert.ok(outputDescription.includes('\\item[{[a]}] Bracketed.'));
  assert.ok(outputDescription.includes('\\item[] Empty.'));
  const outputEnumerate = serialize(enumerate);
  assert.ok(outputEnumerate.startsWith('\\begin{enumerate}\n'));
  assert.ok(outputEnumerate.includes('\\item[甲、] 中文标签。'));
  assert.ok(outputEnumerate.endsWith('\\end{enumerate}\n\n'));
});

test('multiple paragraphs, display math and empty items stay inside their item', () => {
  const source = String.raw`\begin{itemize}
\item First paragraph.

Second paragraph.
\item

\item $$\int_0^1 x\,dx$$ tail.
\end{itemize}`;
  const list = firstList(source);
  assert.notEqual(list.type, 'raw');
  assert.equal(list.content.length, 3);
  assert.equal(list.content[0].content.length, 2);
  assert.ok(list.content[1].content.length);
  assert.ok(list.content[2].content.some(part => part.type === 'mathBlock'));
  assert.ok(!list.content.some(item => item.content.some(part => part.type === 'raw')));
  const canonical = serialize(list);
  assert.equal(serialize(importBlocks(canonical)[0]), canonical);
});

test('unknown enumitem options are preserved instead of silently dropped', () => {
  const source = String.raw`\begin{enumerate}[leftmargin=*,label=(\alph*),start=3,itemsep=2pt]
\item A
\end{enumerate}`;
  const list = firstList(source);
  assert.equal(list.attrs.start, 3);
  const output = serialize(list);
  for (const option of ['leftmargin=*', 'label=(\\alph*)', 'start=3', 'itemsep=2pt']) {
    assert.ok(output.includes(option), option);
  }
  assert.deepEqual(importBlocks(output)[0].attrs.extraOptions, ['label=(\\alph*)', 'leftmargin=*', 'itemsep=2pt']);
});

test('kernel list-length declarations keep items editable and preserve their exact source', () => {
  const cases = [
    ['orderedList', String.raw`\begin{enumerate}
\setlength{\itemsep}{0.9em}
\item First item: $f(x)=x^2$.
\item Second item: $\lim_{x\to 0}f(x)=0$.
\end{enumerate}`],
    ['bulletList', String.raw`\begin{itemize}
\setlength{\itemsep}{0.9em}
\item First item.
\end{itemize}`],
    ['descriptionList', String.raw`\begin{description}
\setlength{\parsep}{2pt}
\item[Term] Definition.
\end{description}`],
  ];
  for (const [type, source] of cases) {
    const list = firstList(source);
    assert.equal(list.type, type);
    assert.ok(!list.content.some(item => item.content.some(part => part.type === 'raw')));
    assert.equal(serialize(list), source + '\n\n');
    assert.equal(serialize(firstList(serialize(list))), source + '\n\n');
  }
  const enumerate = firstList(cases[0][1]);
  assert.equal(enumerate.content.length, 2);
  assert.equal(enumerate.content[0].content[0].content[1].type, 'math');
  assert.equal(enumerate.attrs.enumitem.lengths.itemsep.value, '0.9em');
});

test('multiple list-length declarations apply to nested lists without weakening Raw fallback', () => {
  const source = String.raw`\begin{enumerate}
\item Outer.
\begin{itemize}
% Keep this list compact.
\setlength { \itemsep } {0.5em}
\setlength{\parsep}{0pt plus 1pt}
\item Inner $x$.
\end{itemize}
\end{enumerate}`;
  const outer = firstList(source);
  const nested = outer.content[0].content.find(part => part.type === 'bulletList');
  assert.equal(nested.type, 'bulletList');
  assert.equal(nested.attrs.enumitem.lengths.itemsep.value, '0.5em');
  assert.equal(nested.attrs.enumitem.lengths.parsep.value, '0pt plus 1pt');
  const canonical = serialize(outer);
  assert.equal(serialize(firstList(canonical)), canonical);
  for (const unsafe of [
    String.raw`\begin{enumerate}\setlength{\textwidth}{1em}\item A\end{enumerate}`,
    String.raw`\begin{enumerate}\foo{bar}\item A\end{enumerate}`,
  ]) assert.equal(firstList(unsafe).type, 'raw');
});

test('editing an item beside a list-length declaration changes only that item', () => {
  const source = wrap(String.raw`\begin{enumerate}
\setlength{\itemsep}{0.9em}
\item First item: $f(x)=x^2$.
\item Second item.
\end{enumerate}`);
  const before = doc(source), projection = sourceProjection(source, before);
  before.content[1].content[0].content[0].content[0].text = 'Edited item: ';
  const edits = richSourceChanges(projection, before);
  assert.ok(edits);
  const applied = edits.toReversed().reduce((text, edit) =>
    text.slice(0, edit.from) + edit.insert + text.slice(edit.to), source);
  assert.equal(applied, source.replace('First item: ', 'Edited item: '));
  assert.ok(applied.includes('\\setlength{\\itemsep}{0.9em}'));
});

test('\\list and \\trivlist stay source-backed containers, not guessed ul elements', () => {
  const list = String.raw`\begin{list}{\labelitemi}{\leftmargin=1em}\item A\par B\end{list}`;
  const trivial = String.raw`\begin{trivlist}\item A\par B\end{trivlist}`;
  for (const [source, name] of [[list, 'list'], [trivial, 'trivlist']]) {
    const node = firstList(source);
    assert.equal(node.type, 'blockquote');
    assert.equal(node.attrs.latexEnvironment, name);
    assert.equal(serialize(node), source);
    assert.equal(serialize(JSON.parse(JSON.stringify(node))), source);
  }
});

test('editing one list item changes only that item and leaves identical neighbors alone', () => {
  const source = wrap(String.raw`\begin{enumerate}[start=3]
\item Same text.
\item Same text.
\end{enumerate}`);
  const before = doc(source), projection = sourceProjection(source, before);
  before.content[1].content[0].content[0].content[0].text = 'Edited';
  const edits = richSourceChanges(projection, before);
  assert.ok(edits);
  const applied = edits.toReversed().reduce((text, edit) =>
    text.slice(0, edit.from) + edit.insert + text.slice(edit.to), source);
  assert.equal(applied, source.replace('Same text.', 'Edited'));
  assert.equal(applied.split('Same text.').length - 1, 1);
});

test('a \\list body is a protected sub-block, so unsafe edits fall back to Source bytes', () => {
  const source = String.raw`\begin{list}{\labelitemi}{\leftmargin=1em}
\item First item.
\end{list}`;
  const node = firstList(source);
  assert.equal(node.attrs.environmentSource.parts[0].protected, true);
  node.content[0].attrs.source = '\\item Changed item.\n';
  assert.equal(serialize(node), source);
  assert.equal(serialize(JSON.parse(JSON.stringify(node))), source);
});

test('comments and fake list markers cannot split an item', () => {
  const source = String.raw`\begin{itemize}
\item % \item fake
[Label] Body.
\end{itemize}`;
  const list = firstList(source);
  assert.equal(list.type, 'bulletList');
  assert.equal(list.content.length, 1);
  assert.equal(list.content[0].attrs.itemLabel, 'Label');
});

test('explicit spaces at a list item end survive TeX serialization and import',()=>{
  const paragraph={type:'paragraph',content:[{type:'text',text:'A \u00a0B '}]};
  const list={type:'orderedList',attrs:{start:1},content:[{type:'listItem',content:[paragraph]}]};
  const source=serialize(list);
  assert.match(source,/A ~B\\space\{\}/);
  const item=firstList(source).content[0].content[0];
  assert.equal(item.content.map(node=>node.text).join(''),'A \u00a0B ');
});

test('explicit breakable spaces and ties stay distinct after reopening',()=>{
  const source='坏了'+'\\space{}'.repeat(3)+'~';
  const paragraph=importBlocks(source)[0];
  assert.equal(paragraph.content.map(node=>node.text).join(''),'坏了   \u00a0');
  assert.equal(serialize(paragraph).trimEnd(),source);
  const spaces='\\space{}'.repeat(40);
  assert.equal(serialize(importBlocks(spaces)[0]).trimEnd(),spaces);
});

test('typed word separators stay literal while edges, runs and authored commands remain explicit',()=>{
  const word=text=>({type:'text',text});
  const typed=text=>({...word(text),marks:[{type:'typedSpace'}]});
  const command={...word(' '),marks:[{type:'textCommand',attrs:{name:'space'}}]};
  const source=(...content)=>serialize({type:'paragraph',content}).trimEnd();
  assert.equal(source(word('First'),typed(' '),word('paragraph'),typed(' '),word('正文')),'First paragraph 正文');
  assert.equal(source(typed(' '),word('a'),typed('  '),word('b'),typed(' ')),'\\space{}a\\space{}\\space{}b\\space{}');
  assert.equal(source(word('a'),command,word('b')),'a\\space{}b');
});
