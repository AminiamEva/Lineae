import {test} from 'node:test';
import assert from 'node:assert/strict';
import {codeEdit,codeKey} from '../apps/web/src/editor/code-editing.js';

function apply(text,key,language,from=text.length,to=from) {
  const edit=codeEdit(text,from,to,key,language);
  assert.ok(edit,key+' in '+language);
  return {text:text.slice(0,edit.from)+edit.insert+text.slice(edit.to),from:edit.anchor,to:edit.head};
}

test('Tab respects language aliases and keeps the old unlabelled YAML fallback',()=>{
  for(const [language,unit] of [[' YML ','  '],['ts','  '],['JSON','  '],['py','    '],['C++','    '],
    ['Go','\t'],['Makefile','\t'],['unknown','    '],[null,'    ']]){
    assert.equal(apply('','Tab',language).text,unit);
  }
  assert.equal(apply('a: 1\nb: 2','Tab',null).text,'a: 1\nb: 2  ');
});

test('Enter recognizes block headers, separating comments, data and ordinary prose',()=>{
  for(const [language,line,indent] of [
    ['py','async def f(x):  # start','    '],['Python','    else:','        '],
    ['python','    # if value:','    '],['python','name:',''],['python','print("a:")',''],
    ['yml','  列表: # comment','    '],['yaml','- name:','    '],['yaml','url: https://a:',''],
    ['yaml','# key:',''],['text','if x:',''],['unknown','items:',''],
  ])assert.equal(apply(line,'Enter',language).text,line+'\n'+indent);
  assert.deepEqual(apply('[]','Enter','JSON',1),{text:'[\n  \n]',from:4,to:4});
  assert.equal(apply('f( )','Enter','py',2).text,'f(\n    \n)');
  assert.equal(apply('{}','Enter','go',1).text,'{\n\t\n}');
  assert.equal(apply('a\r\n{}','Enter','JS',4).text,'a\r\n{\r\n  \r\n}');
  assert.equal(codeEdit('done\n\n',6,6,'Enter','python'),null);
});

test('line operations preserve CRLF, partial selections, blank lines and a final excluded line',()=>{
  const text='a😀\r\n\r\n  β\r\nnext';
  const end=text.indexOf('next');
  const shifted=apply(text,'Tab','js',1,end);
  assert.deepEqual(shifted,{text:'  a😀\r\n\r\n    β\r\nnext',from:3,to:end+4});
  assert.deepEqual(apply(shifted.text,'Shift-Tab','js',shifted.from,shifted.to),{text,from:1,to:end});
  assert.deepEqual(apply('    x','Shift-Tab','py',2),{text:'x',from:0,to:0});
  assert.deepEqual(apply('a\nb','Tab','go',0,3),{text:'\ta\n\tb',from:0,to:5});
  assert.equal(codeEdit('a\nb',0,3,'Shift-Tab','go'),null);
});

test('toggle comments by syntax, including mixed selections and the caret on a single line',()=>{
  for(const [language,prefix] of [['C++','//'],['JS','//'],['py','#'],['bash','#'],['TeX','%'],['sql','--'],['lua','--'],['ini',';']]){
    const text='  x\n\n    '+prefix+' old';
    const result=apply(text,'Comment',language,0,text.length);
    assert.equal(result.text,'  '+prefix+' x\n\n    '+prefix+' '+prefix+' old');
    assert.deepEqual(apply(result.text,'Comment',language,result.from,result.to),{text,from:0,to:text.length});
  }
  assert.deepEqual(apply('let x','Comment','ts',2),{text:'// let x',from:5,to:5});
  assert.equal(apply('#x','Comment','py',0).text,'x');
  for(const label of ['json','html','css','text',null,'unknown'])assert.equal(codeEdit('x',0,1,'Comment',label),null);
});

test('Backspace stops at the previous indentation level and ignores ordinary spaces',()=>{
  assert.equal(apply('      x','Backspace','py',6).text,'    x');
  assert.equal(apply('    x','Backspace','py',4).text,'x');
  assert.equal(apply('\t  x','Backspace','yaml',3).text,'\tx');
  assert.equal(codeEdit('a    ',5,5,'Backspace','py'),null);
  assert.equal(codeEdit('    ',0,4,'Backspace','py'),null);
});

test('composition, system keys and unrelated shortcuts stay outside code commands',()=>{
  for(const props of [{isComposing:true},{keyCode:229},{altKey:true},{defaultPrevented:true},{metaKey:true}])
    assert.equal(codeKey({key:'Tab',...props}),null);
  assert.equal(codeKey({key:'/',metaKey:true,shiftKey:true}),null);
  assert.equal(codeKey({key:'/',ctrlKey:true}), 'Comment');
  assert.equal(codeKey({key:'/',metaKey:true}), 'Comment');
});
