import {getTypesettingProfile} from '../apps/web/src/typesetting/engine-profile.mjs';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {importBlocks,serialize,setSerializationClass} from '../apps/web/src/editor/latex-codec.js';
import {headingOutline} from '../apps/web/latex/heading-numbering.mjs';
import {appendicesParagraphs,articleAppendicesBoxes} from '../apps/web/latex/opaque-layout.mjs';

test('optionless appendix package admits multiple literal lines without changing retained source',()=>{
 const raw='\\begin{appendices}\r\n\\vspace*{10pt}\r\nInside first.\r\n\r\nInside second.\r\n\\end{appendices}';
 const preamble='\\documentclass{article}\r\n\\usepackage{appendix}\r\n\\begin{document}\r\n';
 const body='Before.\r\n\r\n'+raw+'\r\n\r\nAfter.';
 assert.deepEqual(appendicesParagraphs(raw),{space:10,paragraphs:['Inside first.','Inside second.']});
 assert.deepEqual(articleAppendicesBoxes(preamble,body)[1],{raw,space:10,paragraphs:['Inside first.','Inside second.']});
 assert.equal(articleAppendicesBoxes(preamble.replace('{appendix}','[page]{appendix}'),body),null);
 assert.equal(articleAppendicesBoxes(preamble,body.replace('Inside first.','\\section{Inside}')),null);
 assert.equal(importBlocks(body)[1].attrs.source.trimEnd(),raw);
});
function document(source,preamble='\\documentclass{article}'){
 const nodes=importBlocks(source);return {nodes,attrs:{layoutPreamble:preamble},descendants(visit){let position=0;for(const value of nodes){const node={...value,type:{name:value.type},textContent:(value.content??[]).map(n=>n.text??'').join('')};visit(node,position);position+=1;}}};
}
test('appendix is a source-preserving structural switch, not visible paragraph text',()=>{
 const d=document('\\section{Main}\n\\appendix\n\\section{Proofs}\n\\subsection{Detail}\n\\section*{Notes}\n\\section{Data}');
 assert.deepEqual(d.nodes.map(n=>n.type),['heading','appendixStart','heading','heading','heading','heading']);
 assert.deepEqual(headingOutline(d).map(n=>n.number),['1','A','A.1','','B']);
 assert.match(d.nodes.map(serialize).join(''),/\\appendix\n\n\\section\{Proofs\}/);
});
test('report and book appendices reset chapters while sections retain the chapter prefix',()=>{
 for(const kind of ['book','report','extbook','ctexbook','ctexrep']){
  const d=document('\\chapter{Main}\n\\section{Body}\n\\appendix\n\\chapter{Proofs}\n\\section{Detail}\n\\subsection{Cases}\n\\chapter{Data}','\\documentclass{'+kind+'}');
  assert.deepEqual(headingOutline(d).map(n=>n.number),['1','1.1','A','A.1','A.1.1','B']);
  assert.match(d.nodes.map(serialize).join(''),/\\chapter\{Proofs\}/);
 }
});
test('appendix and matter switches keep their exact bytes in every class',()=>{
 for(const kind of ['article','extarticle','minimal','book','report','extbook','ctexbook','ctexrep']){
  setSerializationClass(kind);
  const d=document('\\appendix\n\n\\frontmatter\n\n\\mainmatter\n\n\\backmatter','\\documentclass{'+kind+'}');
  assert.deepEqual(d.nodes.map(n=>n.type),['appendixStart','matterStart','matterStart','matterStart'],kind);
  assert.equal(d.nodes.map(serialize).join(''),'\\appendix\n\n\\frontmatter\n\n\\mainmatter\n\n\\backmatter\n\n',kind);
 }
 setSerializationClass('article');
});
test('a second appendix command resets counters; stars do not consume letters',()=>{
 const d=document('\\appendix\n\\section*{Notes}\n\\section{A}\n\\section{B}\n\\appendix\n\\section{Restart}');
 assert.deepEqual(headingOutline(d).map(n=>n.number),['','A','B','A']);
});

test('appendix reference values agree with actual XeLaTeX compilation',()=>{
 const {engine}=getTypesettingProfile('xelatex');
 const reference=JSON.parse(readFileSync(new URL('./fixtures/appendix-'+engine+'.json',import.meta.url),'utf8'));
 assert.equal(reference.engine.split(',')[0].toLowerCase(),engine);
 for(const [kind,labels] of Object.entries(reference.labels)){
  const primary=kind==='article'?'section':'chapter';
  const source='\\'+primary+'{Main}\n\\appendix\n\\'+primary+'{Proofs}\n\\subsection{Detail}\n\\'+primary+'{Data}';
  const d=document(source,'\\documentclass{'+kind+'}');
  assert.deepEqual(headingOutline(d).map(item=>item.number),labels.map(pair=>pair[1]));
 }
});
test('commented and unexpanded appendix switches do not change numbering',()=>{
 for(const source of ['% \\appendix','\\newcommand{\\startappendix}{\\appendix}']){
  assert.ok(importBlocks(source).every(node=>node.type!=='appendixStart'));
 }
 assert.ok(importBlocks('\\% visible percent\n\\appendix').some(node=>node.type==='appendixStart'));
});
test('counter declarations inside math and verbatim remain in their original source container',()=>{
 for(const source of ['\\[\\setcounter{equation}{4}x\\]','\\verb|\\setcounter{section}{9}|']){
  assert.ok(importBlocks(source).every(node=>node.type!=='counterDirective'));
 }
});
