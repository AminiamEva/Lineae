import {test} from 'node:test';
import assert from 'node:assert/strict';
import {codeBraceEdit} from '../apps/web/src/editor/code-braces.js';

function apply(text,from,to,key,width){
  const edit=codeBraceEdit(text,from,to,key,width);
  return {text:edit.insert===undefined?text:text.slice(0,edit.from)+edit.insert+text.slice(edit.to),caret:edit.anchor};
}
test('opening brace inserts an inline pair with the caret between braces',()=>{
  assert.deepEqual(apply('    if (x) ',11,11,'{'),{text:'    if (x) {}',caret:12});
  assert.deepEqual(apply('',0,0,'{',2),{text:'{}',caret:1});
});
test('Enter continues indentation and expands inline pairs',()=>{
  assert.deepEqual(apply('{}',1,1,'Enter'),{text:'{\n    \n}',caret:6});
  assert.deepEqual(apply('    if (x) {}',12,12,'Enter'),{text:'    if (x) {\n        \n    }',caret:21});
  assert.deepEqual(apply('{}',1,1,'Enter',2),{text:'{\n  \n}',caret:4});
  assert.deepEqual(apply('    x',5,5,'Enter'),{text:'    x\n    ',caret:10});
});
test('closing braces dedent and empty generated pairs delete as one operation',()=>{
  assert.deepEqual(apply('{\n    ',6,6,'}'),{text:'{\n}',caret:3});
  assert.deepEqual(apply('{\n    \n}',6,6,'Backspace'),{text:'',caret:0});
  assert.deepEqual(apply('  {\n      \n  }',10,10,'}'),{text:'  {\n      \n  }',caret:14});
});
