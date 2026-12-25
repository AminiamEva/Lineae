import assert from 'node:assert/strict';
import {test} from 'node:test';
import {EditorState} from '@codemirror/state';
import {CompletionContext} from '@codemirror/autocomplete';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {importBlocks} from '../apps/web/src/editor/latex-codec.js';
import {sourceProjection,richSourceChanges} from '../apps/web/src/editor/source-sync.js';
import {latexAssist,latexCompletion,scanLatex,commentAt,insertLatexSnippet} from '../apps/web/src/editor/latex-assist.js';
import {toolbarSnippets} from '../apps/web/src/editor/latex-snippets.js';
import {history,undo,redo} from '@codemirror/commands';
import {sourceEolExtensions,sourceWithEndings} from '../apps/web/src/editor/source-eol-state.js';

test('toolbar wrapping preserves literal selections and one-step history',()=>{
  for(const selected of ['text','\\ref{sec:one}','${literal} \\custom{x}','a\nb']) {
    const view={state:EditorState.create({doc:selected,selection:{anchor:0,head:selected.length},extensions:[history(),latexAssist()]}),
      dispatch(tr){view.state=tr.state??view.state.update(tr).state;},focus(){}};
    insertLatexSnippet(view,{text:toolbarSnippets.B});
    assert.equal(view.state.doc.toString(),'\\textbf{'+selected+'}');
    assert.equal(view.state.sliceDoc(view.state.selection.main.from,view.state.selection.main.to),selected);
    undo(view);assert.equal(view.state.doc.toString(),selected);
    redo(view);assert.equal(view.state.doc.toString(),'\\textbf{'+selected+'}');
  }
});

test('toolbar wrapping retains mixed separators through undo and redo',()=>{
  const original='a\r\nb\nc\r\n', normalized=original.replace(/\r\n/g,'\n');
  const view={state:EditorState.create({doc:normalized,selection:{anchor:0,head:normalized.length},extensions:[history(),...sourceEolExtensions(original)]}),
    dispatch(tr){view.state=tr.state??view.state.update(tr).state;},focus(){}};
  insertLatexSnippet(view,{text:toolbarSnippets.B});
  assert.equal(sourceWithEndings(view.state),'\\textbf{'+original+'}');
  undo(view);assert.equal(sourceWithEndings(view.state),original);
  redo(view);assert.equal(sourceWithEndings(view.state),'\\textbf{'+original+'}');
});

const source = '\\documentclass{article}\r\n\\newcommand{\\foo}{X}\n\\begin{document}\nHello.\n\n% keep comment\r\n\\unknown{x}\n\nSecond.\r\n\\end{document}\r\n';
const document = text => ({type:'doc',content:parseDocument(text).blocks.flatMap(importBlocks)});
const apply = (text,changes) => changes.toReversed().reduce((s,c)=>s.slice(0,c.from)+c.insert+s.slice(c.to),text);

test('rich patch preserves every unknown macro, comment and untouched EOL byte',()=>{
  const doc=document(source), projection=sourceProjection(source,doc);
  doc.content[0].content[0].text='Hello changed.';
  assert.equal(apply(source,richSourceChanges(projection,doc)),source.replace('Hello.','Hello changed.'));
});
test('protected raw replacement, removal and cross-block replacement are refused',()=>{
  const doc=document(source), projection=sourceProjection(source,doc);
  const changed=structuredClone(doc);changed.content[1]={type:'paragraph',content:[{type:'text',text:'lost'}]};
  assert.equal(richSourceChanges(projection,changed),null);
  doc.content.splice(1,1);assert.equal(richSourceChanges(projection,doc),null);
});
test('noncanonical supported syntax stays protected instead of being normalized',()=>{
  const text=source.replace('Hello.','Hello\nwrapped.');
  const doc=document(text), projection=sourceProjection(text,doc);
  doc.content[0].content[0].text+=' change';
  assert.equal(richSourceChanges(projection,doc),null);
});
test('splitting one safe paragraph preserves surrounding protected blocks',()=>{
  const doc=document(source), projection=sourceProjection(source,doc);
  doc.content.splice(0,1,{type:'paragraph',content:[{type:'text',text:'First.'}]},{type:'paragraph',content:[{type:'text',text:'Next.'}]});
  assert.equal(apply(source,richSourceChanges(projection,doc)),source.replace('Hello.','First.\n\nNext.'));
});
test('an empty rich projection can begin a document',()=>{
  const text='\\begin{document}\n\n\\end{document}\n',doc={type:'doc',content:[{type:'paragraph'}]};
  const projection=sourceProjection(text,doc);doc.content[0].content=[{type:'text',text:'Hello'}];
  assert.equal(apply(text,richSourceChanges(projection,doc)),'\\begin{document}\nHello\n\\end{document}\n');
});
test('nested environments fold and mismatches are diagnosed; literal bodies are ignored',()=>{
  const result=scanLatex('\\begin{document}\n\\begin{itemize}\n\\item {x}\n\\end{itemize}\n\\end{document}');
  assert.equal(result.folds.length,2);assert.deepEqual(result.errors,[]);
  assert.ok(scanLatex('\\begin{align}\nx').errors.length);
  const mismatch=scanLatex('\\begin{equation}\nx = \\frac{1}{2}\n\\end{align}\n').errors;
  assert.equal(mismatch.length,1);
  assert.equal(mismatch[0].code,'environment-mismatch');
  assert.equal(mismatch[0].related[0].from,0);
  assert.deepEqual(scanLatex('\\begin{itemize}\n\\item a\n\\end{enumerate}\n\\end{itemize}\n').errors.map(entry=>entry.code),['environment-mismatch']);
  assert.deepEqual(scanLatex('\\begin{verbatim}\n{ % \\begin{x}\n\\end{verbatim}').errors,[]);
  assert.deepEqual(scanLatex('\\newenvironment{example}\n  {\\begin{quote}}\n  {\\end{quote}}\n').errors,[]);
  assert.deepEqual(scanLatex('\\verb|{unbalanced $ text|\n').errors,[]);
  assert.equal(scanLatex('\\label sec:one\n').errors[0].code,'missing-argument');
  assert.equal(scanLatex('\\section[Introduction\n').errors[0].code,'unclosed-optional');
  assert.equal(scanLatex('\\begin{document}\n\\item x\n\\end{document}\n').errors[0].code,'misplaced-item');
  assert.equal(scanLatex('\\begin{document}\nA & B\n\\end{document}\n').errors[0].code,'misplaced-alignment');
  assert.deepEqual(scanLatex('\\begin{document}\n\\begin{itemize}\\item x\\end{itemize}\n\\begin{tabular}{c}A & B\\end{tabular}\n\\end{document}\n').errors,[]);
  assert.equal(scanLatex('\\begin{equation}\n$x$\n\\end{equation}\n').errors[0].code,'math-nesting');
  assert.equal(scanLatex('\\begin{document}\n\\begin{document}\n\\end{document}\n').errors[0].code,'duplicate-document');
  assert.equal(scanLatex('{\\bf bold}').diagnostics[0].code,'deprecated-command');
  assert.equal(commentAt('\\% text % comment'),8);
});
test('syntax diagnostics point to live tokens and leave literal examples alone',()=>{
  const text=[
    '\\begin{document}',
    '% } $ \\label{x}',
    '\\verb|\\label{x} { $| \\{ \\$ $a$$b$',
    '\\href{https://example.org/%20$x}{link}',
    '\\newcommand{\\openmath}{$} \\newcommand{\\closemath}{$}',
    '\\begin{verbatim}', '% \\end{verbatim} }', '\\end{verbatim}',
    '\\label{x} \\label{x} \\] {',
    '\\end{document} % ignored comment',
    'unused }',
  ].join('\n');
  const entries=scanLatex(text).diagnostics.sort((a,b)=>a.from-b.from);
  assert.deepEqual(entries.map(e=>[e.severity,text.slice(e.from,e.to)]),[
    ['warning','\\label{x}'],['error','\\]'],['error','{'],['info','unused'],
  ]);
  assert.equal(entries[0].from,text.lastIndexOf('\\label{x}'));
  assert.deepEqual(scanLatex('\\begin{document} $$a$$ \\(x\\) \\end{document}\n% note\n').diagnostics,[]);
  assert.deepEqual(scanLatex('$x').errors.map(e=>e.from),[0]);
});
test('incremental scan matches a full rescan after local edits',()=>{
  const original='\\begin{document}\nHello world.\n\\begin{itemize}\n\\item A\n\\end{itemize}\n\\end{document}\n';
  const first=scanLatex(original);
  const edited=original.replace('Hello world.','Hello brave world.');
  const incremental=scanLatex(edited, first);
  const full=scanLatex(edited);
  assert.deepEqual(incremental.diagnostics, full.diagnostics);
  assert.deepEqual(incremental.folds, full.folds);
  const broken=edited.replace('\\end{itemize}','\\end{enumerate}');
  assert.deepEqual(scanLatex(broken, incremental).diagnostics, scanLatex(broken).diagnostics);
  const braced=broken.replace('Hello brave world.','Hello {brave world.');
  assert.deepEqual(scanLatex(braced, scanLatex(broken)).diagnostics, scanLatex(braced).diagnostics);
  let typed=scanLatex('');
  for(const char of '\\begin{ite') typed=scanLatex((typed.text??'')+char, typed);
  const completed='\\begin{itemize}\n    \n\\end{itemize}';
  assert.deepEqual(scanLatex(completed, typed).folds, scanLatex(completed).folds);
  assert.deepEqual(scanLatex(completed, typed).diagnostics, scanLatex(completed).diagnostics);
  const replacements=['\\begin{align}','\\begin{align}\n    \n\\end{align}','\\begin{enum}','\\begin{enum}\n\\end{enum}',
    '\\begin{enumerate}\n    \n\\end{enumerate}','\\begin{itemize}\n    \\item x','\\begin{itemize}\n    \\item x\n\\end{itemize}'];
  let previous=scanLatex('');
  for(const text of replacements){
    const incremental=scanLatex(text, previous), full=scanLatex(text);
    assert.deepEqual(incremental.folds, full.folds, text);
    assert.deepEqual(incremental.diagnostics, full.diagnostics, text);
    previous=incremental;
  }
});
function complete(text) {
  const state=EditorState.create({doc:text,extensions:latexAssist()});
  return latexCompletion(new CompletionContext(state,text.length,false));
}
test('commands, environments and references complete contextually',()=>{
  assert.ok(complete('\\sec').options.some(o=>o.label==='\\section'));
  assert.deepEqual(complete('\\begin{ite').options.map(o=>o.label),['itemize']);
  assert.deepEqual(complete('\\label{sec:one}\n\\ref{sec').options.map(o=>o.label),['sec:one']);
});
test('completion is suppressed in comments and verbatim',()=>{
  assert.equal(complete('% \\sec'),null);
  assert.equal(complete('\\begin{verbatim}\n\\sec'),null);
});
