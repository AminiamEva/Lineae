import test from 'node:test';
import assert from 'node:assert/strict';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {importBlocks} from '../apps/web/latex/blocks.mjs';
import {sourceProjection,richSourceChanges} from '../apps/web/src/editor/source-sync.js';

const document=body=>'\\documentclass{article}\n\\begin{document}\nLead.\n\n'+body+'\n\nTail.\n\\end{document}\n';
const model=source=>({type:'doc',content:parseDocument(source).blocks.flatMap(importBlocks)});
for(const [name,body,formula] of [
 ['inline neighbors','% Before inline\n\nBefore $x+y$ after. % After inline','$x+y$'],
 ['display trailing','\\[x+y\\] % Outside comment','\\[x+y\\]'],
])test('ST05-BUG-108 deleting '+name+' only removes the selected formula',()=>{
 const original=document(body),expected=original.replace(formula,'');
 const before=model(original),after=model(expected);
 const changes=richSourceChanges(sourceProjection(original,before),after);
 assert.ok(changes,'A formula deletion must have a source-preserving patch');
 const actual=changes.toReversed().reduce((s,c)=>s.slice(0,c.from)+c.insert+s.slice(c.to),original);
 assert.equal(actual,expected);
});

test('ST05-BUG-108 inline removal preserves the other formula and refuses a simultaneous text rewrite',()=>{
 const original=document('First $x+y$ then $z$ end. % retain $comment$');
 const expected=original.replace('$z$','');
 const before=model(original),after=model(expected);
 const projection=sourceProjection(original,before);
 const changes=richSourceChanges(projection,after);
 assert.ok(changes);
 assert.equal(changes.toReversed().reduce((s,c)=>s.slice(0,c.from)+c.insert+s.slice(c.to),original),expected);
 assert.equal(richSourceChanges(projection,model(expected.replace('First','Changed'))),null);
});
