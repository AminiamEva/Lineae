import test from 'node:test';
import assert from 'node:assert/strict';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {importBlocks} from '../apps/web/latex/blocks.mjs';
import {sourceProjection,richSourceChanges} from '../apps/web/src/editor/source-sync.js';
test('ST05-BUG-108 deletion preserves internal and trailing comments at their source boundary',()=>{
 const formula='\\[x+ % Inside\ny\\]';
 const source='\\documentclass{article}\n\\begin{document}\nLead.\n\n'+formula+' % Outside\n\nTail.\n\\end{document}\n';
 const before={type:'doc',content:parseDocument(source).blocks.flatMap(importBlocks)};
 const after=structuredClone(before);
 const index=after.content.findIndex(n=>n.type==='mathBlock');
 after.content.splice(index,2,{type:'paragraph',content:[]});
 const changes=richSourceChanges(sourceProjection(source,before),after);
 assert.ok(changes);
 const draft=changes.toReversed().reduce((s,c)=>s.slice(0,c.from)+c.insert+s.slice(c.to),source);
 assert.equal(draft,source.replace(formula,'% Inside\n'));
 assert.ok(sourceProjection(draft,after));
});

