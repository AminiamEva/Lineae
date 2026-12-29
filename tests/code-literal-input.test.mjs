import assert from 'node:assert/strict';
import {parse} from 'yaml';
import {test} from 'node:test';
import {codeEdit} from '../apps/web/src/editor/code-editing.js';

function edit(example,key,language='python') {
  const at=example.indexOf('|');
  const text=example.replace('|','');
  const result=codeEdit(text,at,at,key,language);
  return result?.insert==null ? result : text.slice(0,result.from)+result.insert+text.slice(result.to);
}

test('delete pairs only outside comments and literal contents',()=>{
  assert.equal(edit('# note (|)','Backspace'),null);
  assert.equal(edit('s = "a[|]b"','Backspace'),null);
  assert.equal(edit('/* note\n(|)\n*/','Backspace','c'),null);
  assert.equal(edit('# [\n    |\n]','Backspace'),'# [\n\n]');
  assert.equal(edit('var = "|"','Backspace'),'var = ');
  assert.equal(edit('f(|)','Backspace'),'f');
  assert.equal(edit('x = [\n    |\n]','Backspace'),'x = ');
});

test('quotes and Tab skip a real string delimiter only',()=>{
  assert.equal(edit('# say |"now"','"'),null);
  assert.equal(edit('// say |"now"','Tab','c'),'// say     "now"');
  assert.equal(edit('x = "a|\'b"',"'"),null);
  assert.deepEqual(edit('s = "x|"','Tab'),{anchor:7,head:7});
});

test('only actual headers indent, including Enter over a selection',()=>{
  assert.equal(edit('s = """\n    if x:|\n"""','Enter'),'s = """\n    if x:\n    \n"""');
  assert.equal(edit('if x: # comment|','Enter'),'if x: # comment\n    ');
  assert.equal(codeEdit('    if ready: # test',13,20,'Enter','python').insert,'\n        ');
  assert.equal(codeEdit('    if ready: # test',13,20,'Enter','python',false),null);
});

test('YAML mapping keys indent, but text inside multiline scalars does not',()=>{
  const enter=text=>codeEdit(text,text.length,text.length,'Enter','yaml').insert;
  assert.equal(enter('name: demo\nitems:'),'\n  ');
  assert.equal(enter('items:\n  - "first key": # note'),'\n      ');
  assert.deepEqual(parse('- a:'+enter('- a:')+'b: x'),[{a:{b:'x'}}]);
  assert.equal(enter('desc: |'),'\n  ');
  for(const header of ['|','>-','"first line',"'first line"]){
    assert.equal(enter('desc: '+header+'\n  items:'),'\n  ');
  }
  assert.equal(enter('desc: |\n  items:\nnext:'),'\n  ');
});
