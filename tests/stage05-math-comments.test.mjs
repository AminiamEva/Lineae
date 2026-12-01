import test from 'node:test';
import assert from 'node:assert/strict';
import {containedMathEdit} from '../apps/web/src/editor/math-align.mjs';
test('ST05-BUG-108 comments cannot supply tokens to a visible-math edit',()=>{
 const source='x+ % y rationale\r\ny';
 assert.equal(containedMathEdit(source,'x+y','x+z').latex,'x+ % y rationale\r\nz');
 assert.equal(containedMathEdit(source,'x+y','x+').latex,'x+ % y rationale\r\n');
 assert.equal(containedMathEdit(source,'x+y','').latex,'% y rationale\r\n');
});

