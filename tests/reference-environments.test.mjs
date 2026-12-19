import test from 'node:test';
import assert from 'node:assert/strict';
import {Schema} from '@tiptap/pm/model';
import {importBlocks,serialize} from '../apps/web/src/editor/latex-codec.js';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {documentNumbers} from '../apps/web/latex/document-numbering.mjs';
import {loadEnvironmentDefinitions,environmentOwner} from '../apps/web/latex/environment-definitions.mjs';
import * as refs from '../apps/web/src/editor/references.js';

const schema=new Schema({nodes:{
  doc:{content:'block*',attrs:{layoutPreamble:{default:'\\documentclass{article}'}}},
  text:{group:'inline'},
  heading:{group:'block',content:'inline*',attrs:{level:{default:1},command:{default:null},numbered:{default:true},label:{default:null}}},
  paragraph:{group:'block',content:'inline*'},
  raw:{group:'block',attrs:{source:{default:''}}},
  label:{group:'inline',inline:true,atom:true,attrs:{key:{default:''},command:{default:null},sourceCommand:{default:null},starred:{default:false}}},
}});
const refsSchema=new Schema({nodes:{
  doc:{content:'block*',attrs:{layoutPreamble:{default:'\documentclass{article}'}}},
  orderedList:{group:'block',content:'listItem+',attrs:{latexEnvironment:{default:null},environmentParameters:{default:null},listVariant:{default:null},customListSource:{default:null},customList:{default:null}}},
  listItem:{content:'paragraph block*',attrs:{itemLabel:{default:null}}},
  text:{group:'inline'},
  paragraph:{group:'block',content:'inline*'},
  raw:{group:'block',attrs:{source:{default:''}}},
}});
const docOf=source=>{
  const parsed=parseDocument(source,{fragment:true});
  return schema.nodeFromJSON({type:'doc',attrs:{layoutPreamble:'\\documentclass{article}'},content:parsed.blocks.flatMap(importBlocks)});
};

test('step 13 E074 reference body is opaque Raw; inner labels do not resolve and numbering continues',()=>{
  const source='\\section{One}\\label{a}\n\n'+
    '\\begin{reference}\n\\label{inside}Not typeset.\n\\end{reference}\n\n'+
    '\\section{Two}\\label{b}';
  const nodes=parseDocument(source,{fragment:true}).blocks.flatMap(importBlocks);
  assert.deepEqual(nodes.map(node=>node.type),['heading','raw','heading']);
  assert.equal(nodes[1].attrs.source.trim(),'\\begin{reference}\n\\label{inside}Not typeset.\n\\end{reference}');
  const numbering=documentNumbers(docOf(source));
  assert.deepEqual(numbering.labels.map(item=>[item.key,item.number]),[['a','1'],['b','2']]);
  assert.equal(numbering.labels.some(item=>item.key==='inside'),false);
});

test('step 13 E324 refcontext stays a lossless Raw scope instead of inventing biblatex state',()=>{
  const source='\\begin{refcontext}[labelprefix=Q]\n\\ref{key}\n\\end{refcontext}';
  const nodes=importBlocks(source);
  assert.equal(nodes.length,1);
  assert.equal(nodes[0].type,'raw');
  assert.equal(serialize(nodes[0]),source);
  const withSorting='\\begin{refcontext}[sorting=nty]\n\\cite{x}\n\\end{refcontext}';
  assert.equal(serialize(importBlocks(withSorting)[0]),withSorting);
});

test('step 13 E619 references environment is preserved byte-for-byte as Raw',()=>{
  const source='\\begin{references}\n\\setcounter{footnote}{0}\n\\renewcommand{\\thefootnote}{\\alph{footnote}}\n\\phantomsection\n\\addcontentsline{toc}{section}{References}\n\\section*{\\bibname}\n\\end{references}';
  const nodes=importBlocks(source);
  assert.equal(nodes.length,1);
  assert.equal(nodes[0].type,'raw');
  assert.equal(serialize(nodes[0]),source);
});

test('step 13 a Raw environment between prose keeps the neighbouring paragraphs editable',()=>{
  const source='Before.\n\n\\begin{refcontext}[labelprefix=Q]\n\\ref{x}\n\\end{refcontext}\n\nAfter.';
  const nodes=parseDocument(source,{fragment:true}).blocks.flatMap(importBlocks);
  assert.deepEqual(nodes.map(node=>node.type),['paragraph','raw','paragraph']);
  assert.equal(serialize(nodes[0]),'Before.\n\n');
  assert.equal(serialize(nodes[2]),'After.\n\n');
});

const bibliographySource = String.raw`\begin{thebibliography}{99}
\bibitem{alpha} Alpha entry.
\bibitem[Explicit]{beta} Beta entry.
\bibitem[中文标签]{gamma} Gamma entry.
\end{thebibliography}`;

test('step 2 imports standard thebibliography entries with widest label and exact bytes', () => {
  const [node]=importBlocks(bibliographySource,{engine:'xelatex'});
  assert.equal(node.type,'orderedList');
  assert.equal(node.attrs.latexEnvironment,'thebibliography');
  assert.deepEqual(node.attrs.environmentParameters,['99']);
  assert.equal(node.attrs.listVariant.widestLabel,'99');
  assert.equal(node.attrs.listVariant.labelTemplate,'[\\arabic*]');
  assert.deepEqual(node.attrs.customListSource.items.map(part=>[part.key,part.label]),[
    ['alpha',null],['beta','Explicit'],['gamma','中文标签']]);
  assert.equal(node.content.length,3);
  assert.equal(node.content[1].attrs.itemLabel,'Explicit');
  assert.equal(serialize(node),bibliographySource+'\n\n');
  assert.equal(serialize(importBlocks(serialize(node),{engine:'xelatex'})[0]),serialize(node));
});

test('step 2 edits one bibliography body while untouched entries and headers keep bytes', () => {
  const source=String.raw`\begin{thebibliography}{9}
  \bibitem[Anton]{anton}
  Howard Anton,
  \emph{Elementary Linear Algebra}.
  \bibitem{next} Next entry.
\end{thebibliography}`;
  const [node]=importBlocks(source,{engine:'xelatex'});
  assert.equal(node.type,'orderedList');
  node.content[0].content[0].content[0].text='Howard Anton, Extra. ';
  const edited=serialize(node).trim();
  assert.match(edited,/Extra\./);
  assert.match(edited,/\\bibitem\{next\} Next entry\./);
  assert.match(edited,/\\bibitem\[Anton\]\{anton\}/);
  assert.match(edited,/\\begin\{thebibliography\}\{9\}/);
});

test('step 2 keeps malformed, nested-unclosed and locally redefined thebibliography Raw', () => {
  const malformed=[
    String.raw`\begin{thebibliography}\bibitem{a} A\end{thebibliography}`,
    String.raw`\begin{thebibliography}{}\bibitem{a} A\end{thebibliography}`,
    String.raw`\begin{thebibliography}{9}\bibitem A\end{thebibliography}`,
    String.raw`\begin{thebibliography}{9}\bibitem{a} A\begin{itemize}\end{thebibliography}`,
    String.raw`\begin{thebibliography}{9}\bibitem{a} A`,
  ];
  for(const source of malformed){
    const [node]=importBlocks(source,{engine:'xelatex'});
    assert.equal(node.type,'raw',source);
    assert.equal(serialize(node),source);
  }
  const local=loadEnvironmentDefinitions('\\documentclass{article}\n\\newenvironment{thebibliography}[1]{B}{E}\n');
  assert.equal(environmentOwner('thebibliography',local).owner,'document');
  const source=String.raw`\begin{thebibliography}{9}
\bibitem{a} A
\end{thebibliography}`;
  const [node]=importBlocks(source,{engine:'xelatex',environmentDefinitions:local});
  assert.equal(node.type,'raw');
  assert.equal(serialize(node),source);
  const bib=String.raw`\bibliography{refs}`;
  assert.equal(importBlocks(bib,{engine:'xelatex'})[0].type,'raw');
  assert.equal(serialize(importBlocks(bib,{engine:'xelatex'})[0]),bib);
});

test('step 2 bibliography labels use positional defaults and explicit labels for citations', () => {
  const source=bibliographySource;
  const nodes=importBlocks(source,{engine:'xelatex'});
  const entries=refs.bibliographyEntries(refsSchema.nodeFromJSON({type:'doc',attrs:{layoutPreamble:'\documentclass{article}'},content:nodes}));
  assert.deepEqual(entries.map(entry=>[entry.key,entry.label,entry.ordinal,entry.widestLabel]),[
    ['alpha','1',1,'99'],['beta','Explicit',2,'99'],['gamma','中文标签',3,'99']]);
  const doc=refsSchema.nodeFromJSON({type:'doc',attrs:{layoutPreamble:'\documentclass{article}'},content:nodes});
  const labels=refs.collectReferenceLabels(doc);
  assert.deepEqual(labels.filter(label=>label.kind==='bibitem').map(label=>[label.key,label.number]),
    [['alpha','1'],['beta','Explicit'],['gamma','中文标签']]);
  const targets=refs.citationTargets('alpha, beta, missing',null,doc);
  assert.deepEqual(targets.map(target=>[target.key,target.status,target.label]),[
    ['alpha','resolved','1'],['beta','resolved','Explicit'],['missing','missing',null]]);
  const duplicate=importBlocks(String.raw`\begin{thebibliography}{9}
\bibitem{same} One.
\bibitem{same} Two.
\end{thebibliography}`,{engine:'xelatex'});
  const duplicateDoc=refsSchema.nodeFromJSON({type:'doc',content:duplicate});
  assert.deepEqual(refs.citationTargets('same',null,duplicateDoc).map(target=>target.status),['ambiguous']);
  assert.equal(refs.bibliographyEntries(duplicateDoc)[0].ambiguous,true);
});

const scopeSchema=new Schema({nodes:{
  doc:{content:'block*',attrs:{layoutPreamble:{default:'\\documentclass{article}'}}},
  text:{group:'inline'},
  paragraph:{group:'block',content:'inline*'},
  raw:{group:'block',attrs:{source:{default:''}}},
  blockquote:{group:'block',content:'block*',attrs:{latexEnvironment:{default:null},
    environmentParameters:{default:null},environmentSource:{default:null}}},
  cite:{group:'inline',inline:true,atom:true,attrs:{key:{default:''},command:{default:null},
    sourceCommand:{default:null},starred:{default:false},keys:{default:null},args:{default:null},
    options:{default:null}}},
}});
const biblatexDefinitions=loadEnvironmentDefinitions(
  '\\documentclass{article}\n\\usepackage[backend=biber,style=alphabetic]{biblatex}\n');

test('step 4 imports E170 refsection as a source-backed local bibliography scope', () => {
  const source=String.raw`\begin{refsection}[refs.bib, more.bib]
First \parencite{alpha}.

Second \textcite{beta}.
\end{refsection}`;
  const [node]=importBlocks(source,{engine:'xelatex',environmentDefinitions:biblatexDefinitions});
  assert.equal(node.type,'blockquote');
  assert.equal(node.attrs.latexEnvironment,'refsection');
  const scope=node.attrs.environmentSource.scope;
  assert.equal(scope.kind,'refsection');
  assert.equal(scope.localBibliography,true);
  assert.equal(scope.citationLabels,'local');
  assert.equal(scope.optionRaw,'refs.bib, more.bib');
  assert.deepEqual(scope.resources,['refs.bib','more.bib']);
  assert.equal(serialize(node).trim(),source);
  const before=serialize(node);
  node.content[0].content[0].text='Edited ';
  const edited=serialize(node);
  assert.notEqual(edited,before);
  assert.match(edited,/Edited \\parencite\{alpha\}\./);
  assert.match(edited,/Second \\textcite\{beta\}\./);
  assert.ok(edited.endsWith('\\end{refsection}'));
  assert.equal(serialize(importBlocks(edited,{engine:'xelatex',environmentDefinitions:biblatexDefinitions})[0]).trim(),edited.trim());
  const doc=scopeSchema.nodeFromJSON({type:'doc',attrs:{layoutPreamble:biblatexDefinitions.preamble},
    content:[node]});
  assert.equal(serialize(doc.toJSON()).trim(),edited.trim());
});

test('step 4 keeps E170 and E437 distinct and nested scopes source-faithful', () => {
  const segment=String.raw`\begin{refsegment}
Segment \parencite{alpha}.
\end{refsegment}`;
  const [inner]=importBlocks(segment,{engine:'xelatex',environmentDefinitions:biblatexDefinitions});
  assert.equal(inner.attrs.latexEnvironment,'refsegment');
  assert.equal(inner.attrs.environmentSource.scope.kind,'refsegment');
  assert.equal(inner.attrs.environmentSource.scope.localBibliography,false);
  assert.equal(inner.attrs.environmentSource.scope.citationLabels,'global');
  assert.equal(serialize(inner).trim(),segment);

  const nested=String.raw`\begin{refsection}[refs.bib]
Outer \parencite{alpha}.
\begin{refsegment}
Inner \parencite{beta}.
\end{refsegment}
\end{refsection}`;
  const [outer]=importBlocks(nested,{engine:'xelatex',environmentDefinitions:biblatexDefinitions});
  assert.equal(outer.attrs.environmentSource.scope.kind,'refsection');
  const child=outer.content.find(item=>item.type==='blockquote');
  assert.ok(child,'nested refsegment is structured');
  assert.equal(child.attrs.environmentSource.scope.kind,'refsegment');
  assert.equal(child.attrs.environmentSource.scope.depth,1);
  assert.equal(serialize(outer).trim(),nested);
  child.content[0].content[0].text='Changed ';
  const edited=serialize(outer);
  assert.match(edited,/Outer \\parencite\{alpha\}\./);
  assert.match(edited,/Changed \\parencite\{beta\}\./);
});

test('step 4 rejects placeholder, local, malformed and unloaded biblatex scopes to Raw', () => {
  const source=String.raw`\begin{refsection}
Text \parencite{alpha}.
\end{refsection}`;
  for(const options of [
    {engine:'xelatex'},
    {engine:'xelatex',environmentDefinitions:loadEnvironmentDefinitions('\\documentclass{article}\n\\usepackage[...]{biblatex}\n')},
    {engine:'xelatex',environmentDefinitions:loadEnvironmentDefinitions(
      '\\documentclass{article}\n\\usepackage[backend=biber]{biblatex}\n\\newenvironment{refsection}{A}{B}\n')},
  ]){
    const [node]=importBlocks(source,options);
    assert.equal(node.type,'raw');
    assert.equal(serialize(node),source);
  }
  for(const malformed of [
    String.raw`\begin{refsection}[unclosed
Text.
\end{refsection}`,
    String.raw`\begin{refsegment}
Text.`,
    String.raw`\begin{refsection}
\begin{refsegment}
Text.
\end{refsection}`,
  ]){
    const [node]=importBlocks(malformed,{engine:'xelatex',environmentDefinitions:biblatexDefinitions});
    assert.equal(node.type,'raw',malformed);
    assert.equal(serialize(node),malformed);
  }
  const context=String.raw`\begin{refcontext}[labelprefix=Q]
\parencite{alpha}
\end{refcontext}`;
  const [raw]=importBlocks(context,{engine:'xelatex',environmentDefinitions:biblatexDefinitions});
  assert.equal(raw.type,'raw');
  assert.equal(serialize(raw),context);
});


const amsrefsDefinitions = loadEnvironmentDefinitions(String.raw`\documentclass{article}
\usepackage[alphabetic,abbrev,lite]{amsrefs}
`);
const amsrefsSchema = new Schema({nodes:{
  doc:{content:'block*',attrs:{layoutPreamble:{default:'\documentclass{article}'}}},
  text:{group:'inline'},
  paragraph:{group:'block',content:'inline*'},
  math:{group:'inline',inline:true,atom:true,attrs:{latex:{default:''},display:{default:false},delimiter:{default:'$'}}},
  raw:{group:'block',attrs:{source:{default:''}}},
  blockquote:{group:'block',content:'block*',attrs:{latexEnvironment:{default:null},
    environmentParameters:{default:null},environmentSource:{default:null}}},
  orderedList:{group:'block',content:'listItem+',attrs:{latexEnvironment:{default:null},
    environmentParameters:{default:null},listVariant:{default:null},customListSource:{default:null}}},
  listItem:{content:'paragraph+',attrs:{itemLabel:{default:null}}},
}});

test('step 8 imports direct amsrefs bibdiv and biblist entries losslessly', () => {
  const source = String.raw`\begin{bibdiv}
\noindent Section text. % comment

\begin{biblist}[refs]
% entries follow
\bib{knuth}{article}{
  % leading comment
  author={Donald E. Knuth},
  title={The TeXbook $x^2$ 中文},
  year={1984}
}
\bib{explicit}{book}{
  author={Li, Ming},
  title={集合论},
  label={[K]},
  year={2001},
}
\end{biblist}
\end{bibdiv}`;
  const [node] = importBlocks(source, {engine:'xelatex', environmentDefinitions:amsrefsDefinitions});
  assert.equal(node.type,'blockquote');
  assert.equal(node.attrs.latexEnvironment,'bibdiv');
  assert.equal(node.attrs.environmentSource.scope.kind,'bibdiv');
  assert.equal(node.attrs.environmentSource.scope.depth,0);
  assert.deepEqual(node.content.map(child=>child.type),['paragraph','orderedList']);
  const list = node.content[1];
  assert.equal(list.attrs.latexEnvironment,'biblist');
  assert.equal(list.attrs.listVariant.kind,'amsrefs');
  assert.equal(list.attrs.listVariant.optionRaw,'refs');
  assert.deepEqual(list.attrs.customListSource.items.map(entry=>[entry.key,entry.type,entry.label]),[
    ['knuth','article',null],['explicit','book','[K]']]);
  assert.equal(list.content.length,2);
  assert.equal(list.content[0].content.length,3);
  assert.equal(list.content[1].content.length,4);
  assert.equal(serialize(node),source);
  assert.equal(serialize(importBlocks(serialize(node).trim(),{engine:'xelatex',environmentDefinitions:amsrefsDefinitions})[0]),source);
  const json = JSON.parse(JSON.stringify(node));
  const item = json.content[1].content[0];
  item.content[1].content[0].text = 'Edited title ';
  item.content[1].content[1].attrs.latex = 'y^2';
  const output = serialize(json).trim();
  assert.match(output,/author=\{Donald E\. Knuth\}/);
  assert.match(output,/title=\{Edited title \$y\^2\$ 中文\}/);
  assert.match(output,/year=\{1984\}/);
  assert.match(output,/label=\{\[K\]\}/);
  assert.match(output,/% leading comment/);
  assert.match(output,/\\begin\{bibdiv\}/);
});

test('step 8 keeps bad amsrefs fields, unknown macros, placeholders and local definitions Raw', () => {
  const cases = [
    String.raw`\begin{biblist}
\bib{a}{article}{author={A}, unknown={B}}
\end{biblist}`,
    String.raw`\begin{biblist}
\bib{a}{article}{author={A}, title={\MR{123}}}
\end{biblist}`,
    String.raw`\begin{biblist}
\bib{a}{article}{author={A}, title={Unclosed}
\end{biblist}`,
    String.raw`\begin{biblist}
\bib{a}{article}{author=A}
\end{biblist}`,
    String.raw`\begin{biblist}
\bib*{a}{article}{author={A}}
\end{biblist}`,
    String.raw`\begin{biblist}
\bib{a}{unknown}{author={A}}
\end{biblist}`,
  ];
  for (const source of cases) {
    const [node] = importBlocks(source,{engine:'xelatex',environmentDefinitions:amsrefsDefinitions});
    assert.equal(node.type,'raw',source);
    assert.equal(serialize(node),source);
  }
  const placeholder = loadEnvironmentDefinitions(String.raw`\documentclass{article}
\usepackage[...]{amsrefs}
`);
  const unknown = loadEnvironmentDefinitions(String.raw`\documentclass{article}
\usepackage[unknown]{amsrefs}
`);
  const local = loadEnvironmentDefinitions(String.raw`\documentclass{article}
\usepackage{amsrefs}
\newenvironment{biblist}{B}{E}
`);
  const source = String.raw`\begin{biblist}
\bib{a}{article}{author={A}}
\end{biblist}`;
  for (const definitions of [placeholder, unknown, local, null]) {
    const [node] = importBlocks(source,{engine:'xelatex',environmentDefinitions:definitions});
    assert.equal(node.type,'raw');
    assert.equal(serialize(node),source);
  }
  const div = String.raw`\begin{bibdiv}
\begin{biblist}
\bib{a}{article}{author={A}}
\end{biblist}
\end{bibdiv}`;
  const [rawDiv] = importBlocks(div,{engine:'xelatex',environmentDefinitions:placeholder});
  assert.equal(rawDiv.type,'raw');
  assert.equal(serialize(rawDiv),div);
});

test('step 8 amsrefs owns direct entries inside thebibliography when executable', () => {
  const source = String.raw`\begin{thebibliography}{xxxxxxxx}
\bib{BBF12}{article}{
  author={Barker, Nathan W.},
  title={Beauville groups},
  year={2012},
}
\end{thebibliography}`;
  const [node] = importBlocks(source,{engine:'xelatex',environmentDefinitions:amsrefsDefinitions});
  assert.equal(node.type,'orderedList');
  assert.equal(node.attrs.latexEnvironment,'thebibliography');
  assert.equal(node.attrs.listVariant.kind,'amsrefs');
  assert.equal(node.attrs.listVariant.widestLabel,'xxxxxxxx');
  assert.deepEqual(node.attrs.customListSource.items.map(entry=>entry.key),['BBF12']);
  assert.equal(serialize(node),source+'\n\n');
  const [standard] = importBlocks(String.raw`\begin{thebibliography}{9}
\bibitem{alpha} Alpha.
\end{thebibliography}`,{engine:'xelatex'});
  assert.equal(standard.attrs.listVariant.kind,'thebibliography');
  assert.equal(standard.content[0].content[0].content[0].text,'Alpha.');
});

test('step 8 amsrefs field edits roundtrip through ProseMirror history', async () => {
  const {EditorState} = await import('@tiptap/pm/state');
  const {history,undo,redo} = await import('@tiptap/pm/history');
  const source = String.raw`\begin{biblist}
\bib{knuth}{article}{
  author={Donald E. Knuth},
  title={The TeXbook $x^2$ 中文},
  year={1984},
}
\end{biblist}`;
  const nodes = importBlocks(source,{engine:'xelatex',environmentDefinitions:amsrefsDefinitions});
  const doc = amsrefsSchema.nodeFromJSON({type:'doc',content:nodes});
  let state = EditorState.create({schema:amsrefsSchema,doc,plugins:[history()]});
  const text = () => serialize(state.doc.toJSON()).trim();
  assert.equal(text(),source);
  let end = 0;
  state.doc.descendants((node,pos)=>{
    if(!end && node.type.name==='paragraph' && JSON.stringify(node.content).includes('TeXbook')) end=pos+node.nodeSize-1;
  });
  state = state.apply(state.tr.insertText(' Edited',end).setMeta('addToHistory',true));
  assert.match(text(),/The TeXbook \$x\^2\$ 中文 Edited/);
  let tr=null;
  assert.ok(undo(state,next=>{tr=next;}));
  state = state.apply(tr);
  assert.equal(text(),source);
  tr=null;
  assert.ok(redo(state,next=>{tr=next;}));
  state = state.apply(tr);
  assert.match(text(),/The TeXbook \$x\^2\$ 中文 Edited/);
});

const makeidxDefinitions=loadEnvironmentDefinitions('\\documentclass{article}\n\\usepackage{makeidx}\n\\makeindex\n');
const indexPackageDefinitions=loadEnvironmentDefinitions('\\documentclass{article}\n\\usepackage{index}\n\\newindex{default}{idx}{ind}{Subject Index}\n');
const imakeidxDefinitions=loadEnvironmentDefinitions('\\documentclass{article}\n\\usepackage{imakeidx}\n\\makeindex[name=names,title={Name Index}]\n');

test('step 10 imports provable theindex entries with source fidelity and static metadata', () => {
  const source=String.raw`\begin{theindex}
\item Alpha, 1
\item Beta@\textbf{Beta}, 2
\end{theindex}`;
  for (const definitions of [makeidxDefinitions,indexPackageDefinitions,imakeidxDefinitions]) {
    const [node]=importBlocks(source,{engine:'xelatex',environmentDefinitions:definitions});
    assert.equal(node.type,'orderedList');
    assert.equal(node.attrs.latexEnvironment,'theindex');
    assert.equal(node.attrs.listVariant.kind,'theindex');
    assert.equal(node.content.length,2);
    assert.equal(node.content[0].content[0].content[0].text,'Alpha, 1');
    assert.equal(node.attrs.customListSource.items[0].entry,'Alpha, 1');
    assert.equal(node.attrs.customListSource.items[1].entry,'Beta@\\textbf{Beta}, 2');
    assert.equal(serialize(node),source+'\n\n');
    const again=importBlocks(serialize(node).trim(),{engine:'xelatex',environmentDefinitions:definitions});
    assert.equal(serialize(again[0]),source+'\n\n');
  }
});

test('step 10 theindex edits splice only the entry and roundtrip through history', async () => {
  const {EditorState}=await import('@tiptap/pm/state');
  const {history,undo,redo}=await import('@tiptap/pm/history');
  const source=String.raw`Before.

\begin{theindex}
\item Alpha, 1
\item Beta, 2
\end{theindex}

After.`;
  const schema=new Schema({nodes:{
    doc:{content:'block*'},text:{group:'inline'},
    paragraph:{group:'block',content:'inline*'},
    orderedList:{group:'block',content:'listItem+',attrs:{latexEnvironment:{default:null},
      environmentParameters:{default:null},listVariant:{default:null},customListSource:{default:null}}},
    listItem:{content:'paragraph+',attrs:{itemLabel:{default:null}}},
    raw:{group:'block',attrs:{source:{default:''}}},
  }});
  const nodes=parseDocument(source,{fragment:true}).blocks.flatMap(block=>importBlocks(block,
    {engine:'xelatex',environmentDefinitions:makeidxDefinitions}));
  const doc=schema.nodeFromJSON({type:'doc',content:nodes});
  let state=EditorState.create({schema,doc,plugins:[history()]});
  const text=()=>serialize(state.doc.toJSON()).trim();
  assert.equal(text(),source);
  let position=null;
  state.doc.descendants((node,pos)=>{
    if(position===null&&node.type.name==='paragraph'&&JSON.stringify(node.content).includes('Alpha'))position=pos+node.nodeSize-1;
  });
  state=state.apply(state.tr.insertText(' edited',position).setMeta('addToHistory',true));
  assert.match(text(),/\\item Alpha, 1 edited/);
  assert.match(text(),/\\item Beta, 2/);
  let tr=null;
  assert.ok(undo(state,next=>{tr=next;}));
  state=state.apply(tr);
  assert.equal(text(),source);
  tr=null;
  assert.ok(redo(state,next=>{tr=next;}));
  state=state.apply(tr);
  assert.match(text(),/\\item Alpha, 1 edited/);
});

test('step 10 theindex keeps custom, memoir, placeholder and non-provable entries Raw', () => {
  const source=String.raw`\begin{theindex}
\item Alpha, 1
\end{theindex}`;
  const nonProvable=String.raw`\begin{theindex}
\item \unknownmacro{Alpha}, 1
\end{theindex}`;
  const definitions=[
    null,
    loadEnvironmentDefinitions('\\documentclass{memoir}\n\\usepackage{makeidx}\n\\makeindex\n'),
    loadEnvironmentDefinitions('\\documentclass{article}\n\\usepackage{makeidx}\n\\renewenvironment{theindex}{A}{B}\n'),
    loadEnvironmentDefinitions('\\documentclass{article}\n\\usepackage[...]{index}\n'),
    loadEnvironmentDefinitions('\\documentclass{article}\n\\usepackage[unknown]{imakeidx}\n'),
  ];
  for (const definition of definitions) {
    for (const rawSource of [source,nonProvable]) {
      const [node]=importBlocks(rawSource,{engine:'xelatex',environmentDefinitions:definition});
      assert.equal(node.type,'raw',rawSource);
      assert.equal(serialize(node),rawSource);
    }
  }
  for (const malformed of [
    String.raw`\begin{theindex}
\item Alpha, 1`,
    String.raw`\begin{theindex}
text before entry
\item Alpha, 1
\end{theindex}`,
  ]) {
    const [node]=importBlocks(malformed,{engine:'xelatex',environmentDefinitions:makeidxDefinitions});
    assert.equal(node.type,'raw',malformed);
    assert.equal(serialize(node),malformed);
  }
});
