import test from 'node:test';
import assert from 'node:assert/strict';
import {projectDiagnostics} from '../apps/web/src/editor/project-diagnostics.mjs';

function check(source,extras=[],path='main.tex'){
  const files=new Map([path,...extras.map(x=>x.path)].map((p,i)=>[p,{
    id:'file'+i,kind:p.split('.').at(-1),path:p,draft:i?'':source,...extras[i-1],
  }]));
  return projectDiagnostics(source,{path,files}).map(d=>[d.code,source.slice(d.from,d.to)]);
}

test('H01 missing images cannot be resolved by changing case to a .tex document',()=>{
  assert.deepEqual(check('\\includegraphics{Logo}',[{path:'logo.tex'}]),[['missing-resource','Logo']]);
});
for(const [s,name,key,owner] of [
  ['\\input{./part}','Part.tex','./part'],
  ['\\bibliography{refs}','Refs.bib','refs'],
  ['\\input{foo.v1}','Foo.v1.tex','foo.v1'],
  ['\\includegraphics{logo}','Logo.png','logo'],
  ['\\input{part}','dir/Part.tex','part','dir/main.tex'],
]){
  test('H02 case diagnostic follows literal binding for '+name,()=>{
    assert.deepEqual(check(s,[{path:name}],owner),[['resource-case',key]]);
  });
}
test('H03 a file removed on disk is a missing resource, not a case typo',()=>{
  assert.deepEqual(check('\\input{part}',[{path:'part.tex',missing:true}]),[['missing-resource','part']]);
});
test('H04 only active labels and references can affect diagnostics',()=>{
  assert.deepEqual(check('\\iffalse\\label{a}\\ref{b}\\fi\\ref{a}'),[['undefined-reference','a']]);
});
test('H05 control sequences following string and noexpand are not executed',()=>{
  assert.deepEqual(check('\\string\\ref{hidden}\\noexpand\\ref{hidden}\\ref{shown}'),[['undefined-reference','shown']]);
});
test('H06 endinput ends after the current physical line',()=>{
  assert.deepEqual(check('\\endinput \\ref{shown}\r\\ref{hidden}'),[['undefined-reference','shown']]);
});
test('H07 token-trivia between end and document does not enable diagnostics on scratch text',()=>{
  assert.deepEqual(check('\\end {document}\n\\ref{hidden}'),[]);
});
test('H08 comments joining parts of a key retain offsets but do not add to its value',()=>{
  assert.deepEqual(check('\\label{ab}\\ref{a% skip this\nb}\\ref{other}'),[['undefined-reference','other']]);
});
test('H09 true include cycles and citations after comments retain source offsets',()=>{
  assert.deepEqual(check('\\input{part}',[{path:'part.tex',draft:'\\input{main}'}]),[['circular-include','part']]);
  assert.deepEqual(check('\\nocite{a,% comment\n b}'),[['undefined-citation','a'],['undefined-citation','b']]);
});
