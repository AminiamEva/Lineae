import test from 'node:test';
import assert from 'node:assert/strict';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {importBlocks} from '../apps/web/src/editor/latex-codec.js';
import {structuralProseDraft} from '../apps/web/src/editor/source-sync.js';
const doc=text=>({type:'doc',content:parseDocument(text).blocks.flatMap(importBlocks)});
for(const eol of ['\n','\r\n'])for(const length of [1,80,2048])for(const comment of ['', '% retained before paragraph\n']){
 const a='A'.repeat(length),b='Second text.';
 const original=('\\documentclass{article}\n\\newcommand{\\custom}[1]{#1}\n% preamble\n\\begin{document}\n'+comment+a+'\n\n'+b+'\n\nThird \\mbox{protected} \\custom{kept}.\n% tail\n\\begin{unknown}opaque % keep\n\\end{unknown}\n\\end{document}\n').replaceAll('\n',eol);
 const variants={join:original.replace(a+eol+eol+b,a+b),softbreak:original.replace(b,'\\\\'+eol+b),paste:original.replace(b,'New first'+eol+eol+'New second'+b),delete:original.replace(a+eol+eol+'Second',a.slice(0,Math.floor(length/2)))};
 for(const [operation,expected] of Object.entries(variants))test(`${operation}, EOL ${JSON.stringify(eol)}, length ${length}, comment ${!!comment}`,()=>{
  const after=doc(expected);
  // PM retains an authored leading space even though TeX import trims it.
  if(operation==='delete'&&length===1&&!comment)after.content[0].content[0].text=' '+after.content[0].content[0].text;
  const result=structuralProseDraft(original,doc(original),after);
  assert.ok(result,'verified structural patch');assert.equal(result.draft,expected);
  const patch=result.changes[0];assert.equal(result.draft.slice(0,patch.from),original.slice(0,patch.from));
  assert.equal(result.draft.slice(patch.from+patch.insert.length),original.slice(patch.to));
 });
}

for(const eol of ['\n','\r\n'])test('append a formula paragraph preserves author bytes '+JSON.stringify(eol),()=>{
 const original=('\\documentclass{article}\n% header\n\\begin{document}\nFirst $x$.\n% tail\n\\end{document}\n').replaceAll('\n',eol);
 const before=doc(original),after=structuredClone(before);after.content.push(...importBlocks('New $y$.'));
 const result=structuralProseDraft(original,before,after);assert.ok(result,'new paragraph has a verified source patch');
 const expected=original.replace('\\end{document}',eol+'New $y$.'+eol+eol+'\\end{document}');assert.equal(result.draft,expected);
 assert.equal(result.changes[0].from,result.changes[0].to,'insertion cannot replace existing bytes');
});

test('formula-only insertion stays in the existing math authoring path',()=>{
 const original='\\documentclass{article}\n\\begin{document}\nCommands\n\\end{document}\n';
 const before=doc(original),after=structuredClone(before);
 after.content[0].content.push({type:'math',attrs:{latex:'\\frac{\\placeholder{}}{\\placeholder{}}',delimiter:'$'}});
 assert.equal(structuralProseDraft(original,before,after),null);
});

for(const eol of ['\n','\r\n'])for(const command of ['\\noindent','\\indent'])for(const comment of ['','% keep \\noindent in a comment\n'])test('remove empty paragraph only '+JSON.stringify({eol,command,comment}),()=>{
 const original=('\\documentclass{article}\n\\begin{document}\n\\begin{enumerate}\\item 2\\begin{enumerate}\\item 3\\begin{enumerate}\\item 4\\end{enumerate}\\end{enumerate}\\end{enumerate}\n\n'+command+'\n\\end{document}\n').replace('\\item 4','\\item 4\n'+comment).replaceAll('\n',eol);
 const before=doc(original),after=structuredClone(before);assert.equal(after.content.at(-1).type,'paragraph');after.content.pop();
 const patch=structuralProseDraft(original,before,after);assert.ok(patch);assert.equal(patch.draft,original.replace(eol+eol+command+eol,eol+eol+eol));
});
