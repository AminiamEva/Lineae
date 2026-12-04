import test from 'node:test';
import assert from 'node:assert/strict';
import {Schema} from '@tiptap/pm/model';
import {importBlocks,serialize} from '../apps/web/src/editor/latex-codec.js';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {documentNumbers} from '../apps/web/latex/document-numbering.mjs';

const schema=new Schema({nodes:{
  doc:{content:'block*',attrs:{layoutPreamble:{default:'\\documentclass{article}'}}},
  text:{group:'inline'},
  heading:{group:'block',content:'inline*',attrs:{level:{default:1},command:{default:null},numbered:{default:true},label:{default:null}}},
  paragraph:{group:'block',content:'inline*'},
  raw:{group:'block',attrs:{source:{default:''}}},
  label:{group:'inline',inline:true,atom:true,attrs:{key:{default:''},command:{default:null},sourceCommand:{default:null},starred:{default:false}}},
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
