// 2A-8: thmtools restatable keeps one editable body and replays its number.
import test from 'node:test';
import assert from 'node:assert/strict';
import {Schema} from '@tiptap/pm/model';
import {importBlocks,serialize} from '../apps/web/src/editor/latex-codec.js';
import {documentNumbers} from '../apps/web/latex/document-numbering.mjs';
import {setTheoremSource,setRestatableSource} from '../apps/web/latex/theorem.mjs';
import {parseDocument} from '../apps/web/latex/document.mjs';

const schema=new Schema({nodes:{doc:{content:'block*',attrs:{layoutPreamble:{default:''}}},text:{group:'inline'},
  paragraph:{group:'block',content:'inline*'},
  heading:{group:'block',content:'inline*',attrs:{level:{default:1},command:{default:null},numbered:{default:true},label:{default:null}}},
  theoremBlock:{group:'block',content:'block*',attrs:{kind:{default:'theorem'},title:{default:null},begin:{default:null},end:{default:null},
    restatable:{default:null},restatableStar:{default:false}}},
  theoremReplay:{group:'block',atom:true,attrs:{macro:{default:null},star:{default:false},kind:{default:null}}},
  mathBlock:{group:'block',atom:true,attrs:{latex:{default:'x'},delimiter:{default:'equation'},label:{default:null}}},
  label:{group:'inline',inline:true,atom:true,attrs:{key:{default:''}}}}});
const doc=(content,preamble='\\documentclass{article}')=>schema.nodeFromJSON({type:'doc',attrs:{layoutPreamble:preamble},content});
const heading=(text,command='section')=>({type:'heading',attrs:{command},content:[{type:'text',text}]});
const theorem=(kind,key,extra={})=>({type:'theoremBlock',attrs:{kind,...extra},
  content:[{type:'paragraph',content:key?[{type:'label',attrs:{key}}]:[]}]});
const replay=(macro,star=true)=>({type:'theoremReplay',attrs:{macro,star,kind:'theorem'}});
// The editor imports blank-line blocks one by one, as the document parser does.
const importDocument=source=>parseDocument(source,{fragment:true}).blocks.flatMap(part=>importBlocks(part));

const basePreamble='\\documentclass{article}\n\\usepackage{thmtools}\n\\newtheorem{theorem}{Theorem}';
const documentSource=String.raw`\begin{restatable}[Euclid]{theorem}{firsteuclid}
\label{thm:euclid}
For every prime p there is a prime q > p.
\begin{equation}\label{eq:1}
2,3,5,7,\dots
\end{equation}
\end{restatable}

\firsteuclid*

\firsteuclid*`;

test('restatable imports as the existing theorem block with wrapper bytes kept',()=>{
  setTheoremSource(basePreamble);
  setRestatableSource(documentSource);
  const source=String.raw`\begin{restatable}[Euclid]{theorem}{firsteuclid}
Body.
\end{restatable}`;
  const [node]=importBlocks(source);
  assert.equal(node.type,'theoremBlock');
  assert.equal(node.attrs.kind,'theorem');
  assert.equal(node.attrs.title,'Euclid');
  assert.equal(node.attrs.restatable,'firsteuclid');
  assert.equal(node.attrs.restatableStar,false);
  assert.equal(node.attrs.begin,'\\begin{restatable}[Euclid]{theorem}{firsteuclid}');
  assert.equal(node.attrs.end,'\\end{restatable}');
  assert.equal(serialize(node).trimEnd(),source);
});

test('two starred replays reuse the definition number and its equations',()=>{
  setTheoremSource(basePreamble);
  setRestatableSource(documentSource);
  const content=importDocument(documentSource);
  assert.deepEqual(content.map(node=>node.type),['theoremBlock','theoremReplay','theoremReplay']);
  const numbering=documentNumbers(doc([...content,theorem('theorem','thm:after')],basePreamble));
  assert.deepEqual(numbering.labels.map(item=>[item.key,item.number]),
    [['thm:euclid','1'],['eq:1','1'],['thm:after','2']]);
  const heads=[...numbering.objects.values()].filter(item=>item.kind==='theorem').map(item=>item.heading);
  assert.deepEqual(heads,['Theorem 1 (Euclid).','Theorem 1 (Euclid).','Theorem 1 (Euclid).','Theorem 2.']);
});

test('a replay in a later section keeps the original section number',()=>{
  const preamble='\\documentclass{article}\n\\newtheorem{theorem}{Theorem}[section]';
  const content=[heading('One'),theorem('theorem','t1',{title:'Euclid',restatable:'euclid'}),heading('Two'),replay('euclid'),
    theorem('theorem','t2')];
  const numbering=documentNumbers(doc(content,preamble));
  assert.deepEqual(numbering.labels.map(item=>[item.key,item.number]),[['t1','1.1'],['t2','2.1']]);
  const heads=[...numbering.objects.values()].map(item=>item.heading);
  assert.deepEqual(heads,['Theorem 1.1 (Euclid).','Theorem 1.1 (Euclid).','Theorem 2.1.']);
});

test('an unstarred replay runs the environment again, a later star keeps that number',()=>{
  const content=[theorem('theorem','t1',{restatable:'euclid'}),replay('euclid',false),replay('euclid',true),
    theorem('theorem','t2')];
  const numbering=documentNumbers(doc(content,basePreamble));
  assert.deepEqual(numbering.labels.map(item=>[item.key,item.number]),[['t1','1'],['t2','3']]);
  const heads=[...numbering.objects.values()].map(item=>item.heading);
  assert.deepEqual(heads,['Theorem 1.','Theorem 2.','Theorem 2.','Theorem 3.']);
});

test('restatable* shows no number and disables labels inside the wrapper',()=>{
  const content=[{...theorem('theorem','thm:star',{restatable:'euclid',restatableStar:true})},
    replay('euclid',false)];
  const numbering=documentNumbers(doc(content,basePreamble));
  assert.deepEqual(numbering.labels.map(item=>[item.key,item.number]),[]);
  const heads=[...numbering.objects.values()].map(item=>item.heading);
  assert.deepEqual(heads,['Theorem.','Theorem 1.']);
});

test('unknown inner environment or an unindexed replay stays Raw',()=>{
  setTheoremSource(basePreamble);
  setRestatableSource(documentSource);
  const [unknown]=importBlocks(String.raw`\begin{restatable}{mystery}{m}
Body.
\end{restatable}`);
  assert.equal(unknown.type,'raw');
  const [orphan]=importBlocks('\\othermacro*');
  assert.notEqual(orphan.type,'theoremReplay');
});

test('an untouched restatable document regenerates byte-identically',()=>{
  const source=String.raw`\begin{restatable}[Euclid]{theorem}{firsteuclid}
Body.
\end{restatable}

\firsteuclid*

\firsteuclid*`;
  setTheoremSource(basePreamble);
  setRestatableSource(source);
  assert.equal(importDocument(source).map(serialize).join('').trimEnd(),source);
});
