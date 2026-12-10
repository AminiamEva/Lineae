import test from 'node:test';
import assert from 'node:assert/strict';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {importBlocks} from '../apps/web/src/editor/latex-codec.js';
import {sourceProjection,standaloneParagraphDraft} from '../apps/web/src/editor/source-sync.js';
const cases=[
 ['BUG-102 title','\\section{A \\LaTeX}','heading'],
 ['BUG-103 first paragraph','\\newpage','paragraph'],
 ['BUG-104 noindent','\\noindent\\begin{minipage}{\\linewidth}Text\\end{minipage}','paragraph'],
];
for(const eol of ['\n','\r\n'])for(const command of ['indent','noindent']){
 const body='\\'+command+' '+eol+'\t中文';
 cases.push([command+' control-word endline '+JSON.stringify(eol),body,'paragraph']);
 assert.equal(importBlocks(body)[0].content[0].text,'中文');
}
for(const [name,body,kind] of cases)test(name+' preserves original spelling after insertion and manual deletion',()=>{
 const original='\\documentclass{article}\n\\begin{document}\n'+body+'\n\\end{document}\n';
 const content=parseDocument(original).blocks.flatMap(importBlocks);
 if(content[0]?.type==='pageBreak')content.unshift({type:'paragraph'});
 const before={type:'doc',content},index=content.findIndex(n=>n.type===kind);assert.ok(index>=0);
 const after=structuredClone(before);(after.content[index].content??=[]).push({type:'text',text:'Q'});
 const forward=standaloneParagraphDraft(original,sourceProjection(original,before),JSON.stringify(before),before,after,index);assert.ok(forward);
 const back=standaloneParagraphDraft(forward.draft,forward.projection,JSON.stringify(after),after,before,index);assert.ok(back);assert.equal(back.draft,original);
 const spaced=structuredClone(before);(spaced.content[index].content??=[]).push({type:'text',text:'Q  R'});
 const intentional=standaloneParagraphDraft(original,sourceProjection(original,before),JSON.stringify(before),before,spaced,index);assert.ok(intentional?.draft.includes('Q  R'));
});
