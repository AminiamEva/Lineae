import assert from 'node:assert/strict';
import test from 'node:test';
import {highlightCode} from '../apps/web/src/editor/code-highlighter.mjs';
import {codeLanguage,codeFenceLanguages} from '../apps/web/src/editor/code-highlight.js';

function colorAt(text,language,part) {
  const from=text.indexOf(part);
  return highlightCode(text,language).find(token=>token.from<=from&&token.to>from)?.style;
}
test('VS Code Light+ and Dark+ distinguish keywords, functions, strings, numbers and comments',()=>{
  const text='def greet(name):\n    # comment\n    return "hello", 42';
  for(const [word,light,dark] of [['def','#0000FF','#569CD6'],['greet','#795E26','#DCDCAA'],
    ['# comment','#008000','#6A9955'],['return','#AF00DB','#C586C0'],['"hello"','#A31515','#CE9178'],['42','#098658','#B5CEA8']])
    assert.equal(colorAt(text,'python',word),`color:light-dark(${light},${dark})`);
});
test('multiline grammar state and UTF-16/CRLF positions remain exact',()=>{
  const text='/* 中文 😀\r\nreturn is still a comment */\r\nint main() { return 42; }';
  assert.equal(colorAt(text,'cpp','return is'),'color:light-dark(#008000,#6A9955)');
  assert.equal(colorAt(text,'cpp','int main'),'color:light-dark(#0000FF,#569CD6)');
  assert.equal(colorAt(text,'cpp','42'),'color:light-dark(#098658,#B5CEA8)');
  let end=0,reconstructed='';
  for(const token of highlightCode(text,'cpp')){
    assert.ok(token.from>=end&&token.to<=text.length);
    reconstructed+=text.slice(end,token.from)+text.slice(token.from,token.to);end=token.to;
  }
  assert.equal(reconstructed+text.slice(end),text);
});
test('language labels and aliases use explicit grammars; unknown/plain text stays plain',()=>{
  for(const [label,name] of [[' C++ ','cpp'],['C#','csharp'],['JS','javascript'],['Python','python'],['bash','shellscript'],['yml','yaml']])
    assert.equal(codeLanguage(label),name);
  for(const label of [null,'','plaintext','made-up'])assert.equal(codeLanguage(label),null);
  assert.deepEqual(highlightCode('return 42','unknown'),[]);
  for(const label of codeFenceLanguages){
    const language=codeLanguage(label);
    if(language)assert.ok(highlightCode('hello 42',language).length,`${label} has a bundled grammar`);
  }
});
test('embedded HTML JavaScript and Python multiline strings keep their language scopes',()=>{
  const html='<script>const count = 42;</script>';
  assert.equal(colorAt(html,'html','const'),'color:light-dark(#0000FF,#569CD6)');
  const python='text = """hello\nreturn 42\n"""\nreturn 1';
  assert.equal(colorAt(python,'python','return 42'),'color:light-dark(#A31515,#CE9178)');
});

test('Markdown emphasis retains the VS Code theme font styles',()=>{
  const text='**bold** and *italic* and ~~deleted~~';
  assert.match(colorAt(text,'markdown','bold'),/font-weight:bold/);
  assert.match(colorAt(text,'markdown','italic'),/font-style:italic/);
  assert.match(colorAt(text,'markdown','deleted'),/text-decoration:line-through/);
});
