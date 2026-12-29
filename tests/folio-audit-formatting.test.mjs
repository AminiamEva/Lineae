import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Manuscript,inside,caret,literalBracket} from '../apps/web/folio/model.mjs';
import {columnsEdit,columnBreak,theoremEdit,tableBorders,tableAppearance,captionField} from '../apps/web/folio/ribbon-edits.mjs';
import {pageEdit} from '../apps/web/folio/ribbon-page.mjs';
import {availableProseCommands,proseCommandEdit} from '../apps/web/folio/commands.mjs';
import {clearStyle,paragraphStyle,horizontalRule} from '../apps/web/folio/prose.mjs';
import {insertDraft} from '../apps/web/folio/insert-dialog.mjs';
import {pageSettings} from '../apps/web/folio/settings.mjs';
import {fieldDraft} from '../apps/web/folio/ribbon-fields.mjs';

const tex=String.raw;
function manuscript(body,key='Foo',length=0,preamble='',xe=true){
  const source=['\\documentclass{article}',preamble,'\\begin{document}',body,'\\end{document}'].join('\n');
  const m=new Manuscript(source,{xe});
  const a=source.indexOf(key,m.doc.from);
  assert.notEqual(a,-1);
  m.selection={anchor:a,head:a+length};
  return m;
}
function check(m,op){
  const {source,selection}=m;
  assert.ok(op?.edits.length);
  m.apply(op.edits,op.next);
  const result=m.source;
  m.history();
  assert.equal(m.source,source);
  assert.deepEqual(m.selection,selection);
  m.history(true);
  assert.equal(m.source,result);
  return result;
}
function layout(m){
  const {part}=inside(m.doc,m.selection.anchor);
  const cells=part.runs.map(r=>({from:r.from,to:r.to,text:r.text}));
  return {lines:[{part,cells}]};
}

test('Xe edits the existing section, including a selection across native paragraphs',()=>{
  const pre=tex`\usepackage{multicol}`;
  const body=tex`\begin{multicols}{2}Foo

Bar\end{multicols}`;
  const m=manuscript(body,'Foo',8,pre);
  const next=check(m,columnsEdit(m,{count:3,starred:true}));
  assert.ok(next.includes(body.replaceAll('multicols','multicols*').replace('{2}','{3}')));
  assert.equal(next.match(/\\begin\{multicols/g).length,1);
  m.selection=caret(next.indexOf('Foo')+1);
  assert.ok(check(m,columnBreak(m)).includes('F\n\n\\columnbreak\n\noo'));
  assert.doesNotMatch(check(m,columnsEdit(m,{count:1})),/multicols|columnbreak/);
});

test('removing a columns section retains paragraph boundaries at both edges',()=>{
  for(const xe of [false,true]){
    const m=manuscript(tex`Before\begin{multicols}{2}Foo\end{multicols}After`,'Foo',0,'',xe);
    assert.ok(check(m,columnsEdit(m,{count:1})).includes('Before\n\nFoo\n\nAfter'));
    assert.equal(m.source.slice(m.selection.head,m.selection.head+3),'Foo');
  }
});

test('new columns do not capture bracketed first lines as optional prefaces',()=>{
  const m=manuscript('[Foo] follows');
  assert.equal(columnsEdit(m,{count:2}),undefined);
});

test('a block wrapper cannot cross a surrounding environment boundary',()=>{
  const body=tex`\begin{proof}Foo\end{proof}

Bar`;
  const m=manuscript(body,'Foo',body.length-body.indexOf('Foo'),tex`\usepackage{amsthm}`);
  assert.equal(columnsEdit(m,{count:2}),undefined);
  assert.equal(theoremEdit(m,'lemma'),undefined);
});

test('block controls do not replace or split the argument of intertext in an alignment',()=>{
  const m=manuscript(tex`\begin{align}a&=b\\\intertext{Foo}c&=d\end{align}`,'Foo',0,tex`\usepackage{amsmath}`);
  for(const op of [paragraphStyle(m,'center'),horizontalRule(m),theoremEdit(m,'proof'),
    columnsEdit(m,{count:2}),proseCommandEdit(m,'newpage'),proseCommandEdit(m,'indent')]){
    assert.equal(op,undefined);
  }
});

test('changing alignment leaves anchors before and after the visible paragraph untouched',()=>{
  const body=tex`\begin{quote}\label{first}Foo\label{last}\end{quote}`;
  const m=manuscript(body);
  const next=check(m,paragraphStyle(m,'center'));
  assert.ok(next.includes(tex`\label{first}Foo\label{last}`));
  assert.equal(next.slice(m.selection.head,m.selection.head+3),'Foo');
});

test('clear formatting and unlink cannot turn bracketed text into a list marker',()=>{
  for(const [name,op] of [['textbf',clearStyle],['href{here}',m=>insertDraft('unlink',m,layout(m)).apply()]]){
    const m=manuscript('\\begin{itemize}\\item \\'+name+'{[Foo]}\\end{itemize}','[Foo]',5);
    assert.ok(check(m,op(m)).includes('\\item '+literalBracket+'Foo]'));
  }
});

test('replacing a table rule keeps bracketed cells out of row heights and booktabs widths',()=>{
  for(const mode of ['none','booktabs']){
    const m=manuscript(tex`\begin{tabular}{ll}a&b\\\hline [Foo]&B\end{tabular}`);
    assert.ok(check(m,tableBorders(m,mode)).includes(literalBracket+'Foo]&B'));
    assert.equal(m.source.slice(m.selection.head,m.selection.head+3),'Foo');
  }
});

test('booktabs line thickness does not become ordinary cell text',()=>{
  const m=manuscript(tex`\begin{tabular}{ll}\toprule[1pt] Foo&B\\\end{tabular}`,'Foo',0,tex`\usepackage{booktabs}`);
  assert.equal(tableBorders(m,'none'),undefined);
});

test('a merged cell with private borders cannot silently retain them in borderless mode',()=>{
  const m=manuscript(tex`\begin{tabular}{|ll|}Foo&B\\\multicolumn{2}{|l|}{Span}\\\end{tabular}`);
  assert.equal(tableBorders(m,'none'),undefined);
});

test('equation controls respect Xe numbering commands outside the editable formula',()=>{
  for(const arg of [tex`\nonumber Foo`,tex`Foo\label{old}\tag{A}`]){
    const m=manuscript('\\begin{equation}'+arg+'\\end{equation}','Foo',0,tex`\usepackage{amsmath}`);
    assert.equal(fieldDraft(m,'equationLabel'),undefined);
  }
});

test('new links and code blocks never replace an invisible source label',()=>{
  const body=tex`a\label{key}b`;
  const m=manuscript(body,body,body.length);
  const link=insertDraft('link',m,layout(m));
  assert.equal(link.readOnly,true);
  assert.equal(insertDraft('codeBlock',m,layout(m)),undefined);
  assert.ok(check(m,link.apply({url:'https://example.org',label:'other'})).includes(body));
});

test('an existing link with missing or incomplete glyphs permits only address changes',()=>{
  for(const partial of ['none','truncated','gap']){
    const m=manuscript(tex`\href{old}{Foo}`);
    const paper=layout(m);
    if(partial==='gap'){
      const {from,to}=paper.lines[0].cells[0];
      paper.lines[0].cells=[{from,to:from+1,text:'F'},{from:to-1,to,text:'o'}];
    }else if(partial==='truncated'){
      paper.lines[0].cells[0].to--;
      paper.lines[0].cells[0].text='Fo';
    }else paper.lines=[];
    const link=insertDraft('link',m,paper);
    assert.equal(link.readOnly,true);
    assert.ok(check(m,link.apply({url:'https://example.org',label:'other'})).includes('{https://example.org}{Foo}'));
  }
});

test('a uniform margin slider cannot claim to override a later per-side option',()=>{
  const m=manuscript('Foo','Foo',0,tex`\usepackage[margin=2cm,left=4cm]{geometry}`);
  assert.deepEqual(pageSettings(m).edits({margin:30}),[]);
});

test('column lengths must stay decimal when serialized as TeX dimensions',()=>{
  const m=manuscript('Foo');
  assert.equal(pageEdit(m,{field:'columnsep',value:'0.0000001'}),undefined);
});

test('a forced break at a paragraph start actually enters horizontal mode',()=>{
  const m=manuscript('Foo');
  const next=check(m,proseCommandEdit(m,'newline'));
  assert.ok(next.includes(tex`\hspace{0pt}\newline{}Foo`));
  assert.equal(next.slice(m.selection.head,m.selection.head+3),'Foo');
  m.selection=caret(next.indexOf('Foo')+1);
  assert.ok(check(m,proseCommandEdit(m,'newline')).includes(tex`F\newline{}oo`));
});

test('a fragile footnote is not sent to the table of contents via a section title',()=>{
  const add=m=>proseCommandEdit(m,'footnote',{text:'Note'});
  assert.equal(add(manuscript(tex`\section{Foo}`)),undefined);
  const m=manuscript(tex`\section[Short]{Foo}`);
  assert.ok(check(m,add(m)).includes(tex`\section[Short]{\footnote{Note}Foo}`));
});

test('footnotes cannot leave only a superscript marker in a cell or a nested note',()=>{
  for(const body of [tex`\begin{tabular}{l}Foo\end{tabular}`,tex`A\footnote{Foo}`]){
    assert.equal(proseCommandEdit(manuscript(body),'footnote',{text:'lost'}),undefined);
  }
});

test('captioning a bare table cannot introduce a forbidden or disappearing float',()=>{
  for(const [environment,argument] of [['minipage','3cm'],['multicols','2']]){
    const body='\\begin{'+environment+'}{'+argument+'}\\begin{tabular}{l}Foo\\end{tabular}\\end{'+environment+'}';
    const m=manuscript(body);
    const {block}=inside(m.doc,m.selection.head);
    assert.equal(captionField(m,block,'tableCaption'),undefined);
  }
});

test('the prose menu respects user commands that replace builtin signatures',()=>{
  const commands=availableProseCommands({shadowed:new Set(['LaTeX','footnote'])});
  assert.ok(!commands.includes('LaTeX')&&!commands.includes('footnote'));
  assert.ok(commands.includes('TeX'));
});

test('an occupied key cannot be assigned to a second object',()=>{
  const body=tex`A\label{taken} % \label{free}

Foo

\begin{equation}x\label{old}\end{equation}`;
  const m=manuscript(body);
  assert.equal(proseCommandEdit(m,'label',{key:'taken'}),undefined);
  assert.ok(proseCommandEdit(m,'label',{key:'free'}));
  m.selection=caret(m.source.indexOf('x\\label'));
  const form=fieldDraft(m,'equationLabel');
  assert.equal(form.apply('taken'),undefined);
  assert.ok(check(m,form.apply('free')).includes(tex`x\label{free}`));
});

test('unlink cannot fuse adjacent inline dollar formulas',()=>{
  for(const body of [tex`$x$\href{url}{$Foo$}`,tex`\href{url}{$Foo$}$y$`]){
    const m=manuscript(body);
    assert.equal(insertDraft('unlink',m,layout(m)),undefined);
  }
});

test('a new external link cannot be nested inside a local hyperlink',()=>{
  for(const n of [0,3]){
    const m=manuscript(tex`A \hyperlink{abc}{Foo} B`,'Foo',n,tex`\usepackage{hyperref}`);
    assert.equal(insertDraft('link',m,layout(m)),undefined);
  }
});

test('a missing title does not generate a failing maketitle in a standard article',()=>{
  assert.equal(proseCommandEdit(manuscript('Foo'),'maketitle'),undefined);
  const m=manuscript('Foo','Foo',0,tex`\title{Example}`);
  assert.ok(check(m,proseCommandEdit(m,'maketitle')).includes(tex`\maketitle`));
});

test('alignment remaps both ends of a reversed multi-paragraph selection',()=>{
  const m=manuscript('Foo\n\nBar');
  m.selection={anchor:m.selection.anchor+8,head:m.selection.head};
  const s=check(m,paragraphStyle(m,'center'));
  assert.deepEqual(m.selection,{anchor:s.indexOf('Bar')+3,head:s.indexOf('Foo')});
  const restored=check(m,paragraphStyle(m,'justify'));
  assert.equal(restored.slice(m.selection.head,m.selection.anchor).trim(),'Foo\n\nBar');
});

test('applying the Borders dialog unchanged does not convert booktabs to plain rules',()=>{
  const m=manuscript(tex`\begin{tabular}{ll}\toprule Foo&B\\\midrule C&D\\\bottomrule\end{tabular}`,
    'Foo',0,tex`\usepackage{booktabs}`);
  const {document,Option}=globalThis;
  const elements={};
  try{
    globalThis.Option=class {constructor(text,value){this.value=value;}};
    const createElement=tag=>elements[tag]={
      dataset:{},append(){},focus(){},close(){},setAttribute(){},showModal(){},
    };
    globalThis.document={createElement,body:createElement('body')};
    const initial=m.source;
    tableAppearance('borders',{m,t:s=>s,transact:op=>m.apply(op.edits,op.next)});
    elements.form.onsubmit({preventDefault(){}});
    assert.equal(m.source,initial);
    assert.equal(elements.select.value,'booktabs');
    assert.equal(m.undo.length,0);
  }finally{
    if(document)globalThis.document=document;else delete globalThis.document;
    if(Option)globalThis.Option=Option;else delete globalThis.Option;
  }
});
