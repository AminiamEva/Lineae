import {test} from 'node:test';
import assert from 'node:assert/strict';
import {codeEdit} from '../apps/web/src/editor/code-editing.js';
import {codeSuggestions,completionEdit,callHint} from '../apps/web/src/editor/code-completions.js';
import {bracketMatch,inLiteral} from '../apps/web/src/editor/code-highlighter.mjs';

function accept(text,lang,pos=text.length){
  const menu=codeSuggestions(text,pos,lang);
  assert.ok(menu,'suggest '+text);
  const edit=completionEdit(text,lang,menu,menu.options[0]);
  return {...edit,text:text.slice(0,edit.from)+edit.insert+text.slice(edit.to)};
}

test('pairs wrap text and skip, jump or remove closing characters',()=>{
  for(const [left,right] of [['(',')'],['[',']'],['{','}'],['"','"'],["'","'"]]){
    assert.equal(codeEdit('name',0,4,left,'py').insert,left+'name'+right);
    assert.equal(codeEdit('',0,0,left,'py').insert,left+right);
    assert.deepEqual(codeEdit(left+right,1,1,right,'py'),{anchor:2,head:2});
    assert.deepEqual(codeEdit(left+right,1,1,'Tab','py'),{anchor:2,head:2});
    assert.equal(codeEdit(left+right,1,1,'Backspace','py').insert,'');
  }
  assert.equal(codeEdit('fn([])',4,4,']','py').head,5);
  assert.equal(codeEdit('fn([])',5,5,')','py').head,6);
  assert.equal(codeEdit('word',0,0,'(','py'),null);
  assert.equal(codeEdit('x = "abc',8,8,'[','py'),null);
  assert.equal(codeEdit('# example',9,9,'(','py'),null);
  assert.equal(codeEdit('x = [\n    \n]',10,10,'Backspace','py').from,4);
});

test('language-aware suggestions, existing call parentheses and declarations',()=>{
  assert.equal(accept('pri','py').text,'print()');
  assert.equal(accept('pri(value)','py',3).text,'print(value)');
  assert.equal(accept('console.lo','JS').text,'console.log()');
  assert.equal(accept('System.out.pri','java').text,'System.out.println()');
  assert.equal(accept('#include <io','C++').text,'#include <iostream>');
  assert.equal(accept('std::co','C++').text,'std::cout');
  assert.equal(accept('std::vector<int> xs;\nxs.pu','cpp').text,'std::vector<int> xs;\nxs.push_back()');
  assert.equal(accept('x = []\nx.ap','py').text,'x = []\nx.append()');
  assert.equal(accept('const user = {firstName: 1};\nuser.fi','ts').text,'const user = {firstName: 1};\nuser.firstName');
  for(const [source,lang] of [['def measure(value):\n    pass\nmea','py'],['const measure = (value) => value;\nmea','js'],['int measure(int value) {\n}\nmea','cpp']])
    assert.ok(accept(source,lang).text.endsWith('\nmeasure()'));
  assert.ok(accept('sample_size = 30\nsam','py').text.endsWith('\nsample_size'));
  assert.equal(codeSuggestions('pri',3,'unknown'),null);
  assert.equal(codeSuggestions('pri',3,'JSON'),null);
  assert.equal(codeSuggestions('x = "pri',8,'py'),null);
  assert.equal(codeSuggestions('# pri',5,'py'),null);
  assert.equal(codeSuggestions('',0,'python'),null);
  assert.ok(codeSuggestions('',0,'python',true).options.length);
});

test('argument hints and snippets keep the containing indentation and line endings',()=>{
  assert.deepEqual(callHint('print("a,b", ',13,'py'),{name:'print',args:['*objects','sep','end'],active:1});
  assert.equal(callHint('data = []\ndata.append(',22,'py').args[0],'object');
  const edit=accept('if ready:\r\n    for','Python');
  assert.equal(edit.text,'if ready:\r\n    for item in items:\r\n        pass');
  assert.deepEqual(edit.fields.map(f=>edit.text.slice(f.anchor,f.head)),['item','items','pass']);
});

test('bracket matching skips strings and multiline comments using the installed grammar',()=>{
  const text='f(")", [1, 2])';
  assert.deepEqual(bracketMatch(text,2,'python'),[1,text.length-1]);
  assert.deepEqual(bracketMatch(text,8,'python'),[7,12]);
  assert.equal(bracketMatch('# [x]',3,'python'),null);
  assert.equal(inLiteral('/*\n  pri',8,'cpp'),true);
  assert.equal(inLiteral('"""foo\nbar',10,'python'),true);
  assert.equal(inLiteral('console.',8,'javascript'),false);
});
