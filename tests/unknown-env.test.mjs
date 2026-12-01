import test from 'node:test';
import assert from 'node:assert/strict';
import fixtures from './unknown-env-fixtures.cjs';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {importBlocks} from '../apps/web/src/editor/latex-codec.js';
import {structuralProseDraft} from '../apps/web/src/editor/source-sync.js';
const doc=s=>({type:'doc',content:parseDocument(s).blocks.flatMap(importBlocks)});
for(const f of fixtures.variants)for(const action of ['backspace','delete-join','cross-delete'])test(f.name+' '+action,()=>{
 const expected=fixtures.expected(f.source,action),patch=structuralProseDraft(f.source,doc(f.source),doc(expected));
 if(f.invalid){assert.equal(patch,null,'ambiguous source must fail closed');return;}
 assert.ok(patch);assert.deepEqual(Buffer.from(patch.draft),Buffer.from(expected));
});
