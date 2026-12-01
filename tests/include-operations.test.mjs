import test from 'node:test';
import assert from 'node:assert/strict';
import {includeEdges,addReference,removeReference,setReferenceKind,moveReference,wouldCycle} from '../apps/web/src/project/include-operations.mjs';
test('include actions preserve authored text and trailing document boundary',()=>{
 const text='\\documentclass{article}\r\n\\begin{document}\r\n% keep\r\n\\input{a}\r\nMiddle.\r\n\\include{b}\r\n\\end{document}\r\n';
 const added=addReference(text,'c.tex','input');
 assert.ok(added.indexOf('\\input{c}')<added.indexOf('\\end{document}'));
 assert.equal(added.replace(/\r\n/g,'').includes('\n'),false);
 assert.deepEqual(includeEdges(moveReference(text,1,0)).map(e=>e.path),['b','a']);
 assert.match(moveReference(text,1,0),/% keep\r\n\\include\{b\}\r\nMiddle\./);
 assert.deepEqual(includeEdges(removeReference(text,0)).map(e=>e.path),['b']);
 assert.match(setReferenceKind(text,0,'include'),/\\include\{a\}/);
 assert.throws(()=>addReference(text,'bad%path.tex'));
});
test('P14: removing a directive alone on its line removes exactly that line',()=>{
  const text='\\begin{document}\r\nA\r\n\r\n\\input{one}\r\nB\r\n\\end{document}\r\n';
  assert.equal(removeReference(text,0),'\\begin{document}\r\nA\r\n\r\nB\r\n\\end{document}\r\n');
  const inline='X \\input{one} Y\r\n';
  assert.equal(removeReference(inline,0),'X  Y\r\n');
});
test('P14: inserting next to an existing line ending adds no blank line',()=>{
  const text='\\begin{document}\r\n\\input{a}\r\n\\end{document}\r\n';
  assert.equal(addReference(text,'b.tex','input',0),'\\begin{document}\r\n\\input{b}\r\n\\input{a}\r\n\\end{document}\r\n');
  const tail='\\begin{document}\r\nA\r\n\\end{document}\r\n';
  assert.equal(addReference(tail,'c.tex','input'),'\\begin{document}\r\nA\r\n\\input{c}\r\n\\end{document}\r\n');
});
test('include cycle detection follows literal references and ignores comments',()=>{
 const files=new Map([['main',{id:'main',path:'main.tex',kind:'tex',draft:'\\input{a}'}],['a',{id:'a',path:'a.tex',kind:'tex',draft:'% \\input{main}\nHello'}]]);
 const project={files,file:id=>files.get(id)};
 assert.equal(wouldCycle(project,'main','a'),false);
 files.get('a').draft='\\input{main}';assert.equal(wouldCycle(project,'main','a'),true);
});
