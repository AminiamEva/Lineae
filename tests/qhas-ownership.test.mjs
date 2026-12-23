import assert from 'node:assert/strict';
import test from 'node:test';
import {Schema} from '@tiptap/pm/model';
import {importBlocks} from '../apps/web/latex/blocks.mjs';
import {serialize} from '../apps/web/src/editor/latex-codec.js';
import {loadEnvironmentDefinitions} from '../apps/web/latex/environment-definitions.mjs';
import {documentNumbers} from '../apps/web/latex/document-numbering.mjs';
import {exerciseEnvironmentOutcome} from '../apps/web/latex/custom-environments.mjs';

// A small test double with the same declaration markers parsed from the
// project reader; the licensed upstream qhas.sty is not copied into Lineae.
const qhas = String.raw`\newcounter{GlobalQCounter}
\newcounter{QCounter}
\numberwithin{GlobalQCounter}{subsection}
\NewEnviron{question}[1][]{
  \refstepcounter{GlobalQCounter}\refstepcounter{QCounter}
  \label{q:\theGlobalQCounter} Q[\theQCounter] \BODY}{}
\NewEnviron{Mquestion}[1][]{
  \refstepcounter{GlobalQCounter}\refstepcounter{QCounter}
  \label{q:\theGlobalQCounter}
  \begin{tcolorbox}[left=1.5ex]\flushleft Q[\theQCounter] \BODY\end{tcolorbox}}{}
\newenvironment{hint}{\addtostream{thehints}{H-\theQCounter:}\writeverbatim{thehints}}{\endwriteverbatim}
\newenvironment{answer}{\addtostream{theanswers}{A-\theQCounter:}\writeverbatim{theanswers}}{\endwriteverbatim}
\newenvironment{solution}{\addtostream{thesolutions}{S-\theQCounter:}\writeverbatim{thesolutions}}{\endwriteverbatim}
`;
const loaded = () => loadEnvironmentDefinitions('\\usepackage{qhas}\n', {
  readFile: name => name === 'qhas.sty' ? qhas : null,
});

test('qhas local definitions are attributed to qhas and keep optional star arguments', () => {
  const definitions = loaded();
  assert.equal(exerciseEnvironmentOutcome('question', definitions).localProvider, 'qhas');
  for (const [name, source] of [
    ['question', '\\begin{question}[*]\nQuestion body.\n\\end{question}'],
    ['Mquestion', '\\begin{Mquestion}\nBoxed body.\n\\end{Mquestion}'],
  ]) {
    const node = importBlocks(name === 'question'
      ? '\\begin{question}[*]\nQuestion body.\n\\end{question}'
      : '\\begin{Mquestion}\nBoxed body.\n\\end{Mquestion}', {
      engine: 'xelatex', documentClass: 'article', environmentDefinitions: definitions,
    })[0];
    assert.equal(node.type, 'blockquote', name);
    assert.equal(node.attrs.environmentSource.name, name);
    assert.equal(node.attrs.environmentSource.exerciseProvider, 'qhas');
    assert.equal(serialize(node).trimEnd(), source);
    const edited = structuredClone(node);
    edited.content[0].content[0].text = 'Edited';
    assert.match(serialize(edited), /\\begin\{(?:question|Mquestion)\}(?:\[\*\])?\nEdited/);
  }
});

test('qhas verbatim stream environments stay Raw bytes', () => {
  for (const name of ['hint', 'answer', 'solution']) {
    const source = '\\begin{' + name + '}\nStream body.\n\\end{' + name + '}';
    const node = importBlocks(source, {
      engine: 'xelatex', documentClass: 'article', environmentDefinitions: loaded(),
    })[0];
    assert.equal(node.type, 'raw', name);
    assert.equal(serialize(node), source);
  }
});

const blockquote = {group: 'block', content: 'block*', attrs: {
  latexEnvironment: {default: null}, environmentSource: {default: null}}};
const schema = new Schema({nodes: {
  doc: {content: 'block*', attrs: {layoutPreamble: {default: ''}}},
  text: {group: 'inline'},
  paragraph: {group: 'block', content: 'inline*'},
  heading: {group: 'block', content: 'inline*', attrs: {
    level: {default: 1}, command: {default: null}, numbered: {default: true}, label: {default: null}}},
  label: {group: 'inline', inline: true, atom: true, attrs: {key: {default: ''}}},
  blockquote,
}});

test('qhas question/Mquestion step both counters and create automatic q labels', () => {
  const definitions = loaded();
  const source = String.raw`\begin{question}
First.
\end{question}
\begin{Mquestion}
Second.
\end{Mquestion}`;
  const blocks = importBlocks(source, {
    engine: 'xelatex', documentClass: 'article', environmentDefinitions: definitions,
  });
  const content = [
    {type: 'heading', attrs: {command: 'section', numbered: true},
      content: [{type: 'text', text: 'One'}]},
    {type: 'heading', attrs: {command: 'subsection', numbered: true},
      content: [{type: 'text', text: 'A'}]},
    ...blocks,
    {type: 'heading', attrs: {command: 'subsection', numbered: true},
      content: [{type: 'text', text: 'B'}]},
    blocks[0],
  ];
  const doc = schema.nodeFromJSON({type: 'doc', attrs: {
    layoutPreamble: '\\documentclass{article}\n\\usepackage{qhas}',
  }, content});
  const numbering = documentNumbers(doc);
  const byKey = Object.fromEntries(numbering.labels.map(item => [item.key, item]));
  assert.equal(byKey['q:1.1.1'].number, '1');
  assert.equal(byKey['q:1.1.2'].number, '2');
  assert.equal(byKey['q:1.2.1'].number, '1');
  assert.deepEqual(numbering.labels.map(item => item.key).slice(0, 3),
    ['q:1.1.1', 'q:1.1.2', 'q:1.2.1']);
});
