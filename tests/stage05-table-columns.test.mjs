import test from 'node:test';
import assert from 'node:assert/strict';
import {changeTableColumns} from '../apps/web/src/editor/table-columns.mjs';
test('ST05-BUG-106 columns follow insertion/deletion and retain right alignment',()=>{
 assert.equal(changeTableColumns('lr',1,1,'l'),'llr');
 assert.equal(changeTableColumns('lr',0,1),'r');
 assert.equal(changeTableColumns('|l|p{2cm}|r|',1,1,'l'),'|ll|p{2cm}|r|');
 assert.equal(changeTableColumns('*{2}{lr}',2,3),'lrr');
});

