import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Compositor} from '../apps/web/folio/layout.mjs';
import {Manuscript,caret} from '../apps/web/folio/model.mjs';
import {insertDraft,isVerbatim,linkAt} from '../apps/web/folio/insert-dialog.mjs';

const engine=new Compositor({
  glyph:text=>({text,width:8,ascent:12,height:16}),pair:()=>0,
  math:()=>({width:30,ascent:20,height:30}),raw:()=>40,image:()=>.5,
});
const draft=(m,key)=>insertDraft(key,m,engine.layout(m.source,m.doc));
function select(m,text){
  const start=m.source.lastIndexOf(text);
  assert.ok(start>=0);
  m.selection={head:start,anchor:start+text.length};
}
function check(m,op,expected){
  const saved=m.source,before=m.selection,n=m.undo.length;
  assert.ok(m.apply(op.edits,op.next));
  assert.equal(m.source,expected);
  assert.equal(m.undo.length,n+1);
  m.history();
  assert.equal(m.source,saved);
  assert.deepEqual(m.selection,before);
  m.history(true);
  assert.equal(m.source,expected);
}
const url='https://example.org/a%20b?q=a&b=c#part';
const target='https://example.org/a\\%20b?q=a\\&b=c\\#part';

test('link the selected occurrence and add the package once in the same operation',()=>{
  const header='\\documentclass{article}\r\n%\\usepackage{hyperref}\r\n';
  const body='\\begin{document}\r\ntitle \\textbf{title}!\r\n\\end{document}';
  const m=new Manuscript(header+body);
  select(m,'title');
  const link=draft(m,'link');
  assert.equal(link.label,'title');
  check(m,link.apply({url,label:link.label}),header+'\\usepackage{hyperref}\r\n'+
    body.replace('{title}','{\\href{'+target+'}{title}}'));
  assert.ok(linkAt(m));
  assert.equal(draft(m,'link').url,url);
  check(m,draft(m,'unlink').apply(),header+'\\usepackage{hyperref}\r\n'+body);
});

test('address changes leave formatted or mathematical labels and the other link untouched',()=>{
  const original='\\href{https://old.test/a%20a}{\\textbf{See} $x$}';
  const header='\\documentclass{article}\n\\RequirePackage[unicode]{hyperref}\n\\begin{document}\n';
  const m=new Manuscript(header+original+' '+original+'\n\\end{document}');
  select(m,'See');
  const link=draft(m,'link');
  assert.equal(link.url,'https://old.test/a%20a');
  assert.equal(link.readOnly,true);
  check(m,link.apply({url,label:'replace'}),header+original+' '+original.replace(link.url,target)+'\n\\end{document}');
  check(m,draft(m,'unlink').apply(),header+original+' \\textbf{See} $x$\n\\end{document}');
});

test('insert and rename literal text inside a list, preserving label escapes on unlink',()=>{
  const m=new Manuscript('\\begin{itemize}\n\\item First\n\\item Second\n\\end{itemize}');
  const original=m.source;
  m.selection=caret(original.indexOf('Second'));
  check(m,draft(m,'link').apply({url,label:'A & B'}),original.replace('Second','\\href{'+target+'}{A \\& B}Second'));
  const edit=draft(m,'link');
  assert.equal(edit.label,'A & B');
  check(m,edit.apply({url,label:'50%'}),original.replace('Second','\\href{'+target+'}{50\\%}Second'));
  check(m,draft(m,'unlink').apply(),original.replace('Second','50\\%Second'));
});

test('unsafe addresses, partial controls, cross-field and nested links do not consume the selection',()=>{
  const m=new Manuscript('A \\textbf{title} and \\href{here}{more}.\n\nNext');
  select(m,'title');
  const link=draft(m,'link');
  for(const address of ['','https://','javascript:alert(1)','a}{}\\input{foo}','^^5cinput','data:text/html,bad','a\nb'])
    assert.equal(link.apply({url:address,label:'title'}),undefined);
  for(const token of ['textbf','tle} and','and \\href{here}{more}.','more}.\n\nNext']){
    select(m,token);assert.equal(draft(m,'link'),undefined);
  }
  assert.equal(m.undo.length,0);
});

test('a verbatim block replaces only the selected text and rejects injected closing markers',()=>{
  const m=new Manuscript('first\r\n\r\nBefore sample after\r\n\r\nlast');
  select(m,'sample');
  const d=draft(m,'codeBlock');
  assert.equal(d.code,'sample');
  for(const code of ['abc\\end{verbatim}tail','x\n \\end{verbatim}\n\\input{file}','\\end {verbatim}'])
    assert.equal(d.apply({code}),undefined);
  check(m,d.apply({code:'a_b = 1;\n% raw { # $'}),m.source.replace('sample',
    '\r\n\r\n\\begin{verbatim}\r\na_b = 1;\r\n% raw { # $\r\n\\end{verbatim}\r\n\r\n'));
  assert.ok(isVerbatim(m,m.doc.blocks[2]));
  assert.equal(draft(m,'codeBlock').code,'a_b = 1;\n% raw { # $');
});

test('only edit one existing opaque block, retaining indentation and mixed line endings',()=>{
  const raw='\\begin{verbatim}\r\nfirst\nmiddle\r\nlast\n  \\end{verbatim}  ';
  const m=new Manuscript(raw+'\r\n\r\n'+raw);
  select(m,raw);
  const d=draft(m,'codeBlock');
  assert.equal(d.code,'first\nmiddle\nlast');
  assert.deepEqual(d.apply({code:d.code}).edits,[]);
  check(m,d.apply({code:'first\nchanged\nlast'}),raw+'\r\n\r\n'+raw.replace('middle','changed'));
});

test('empty documents and empty environments keep the closing tag on its own line',()=>{
  const m=new Manuscript('\\begin{document}\\end{document}');
  check(m,draft(m,'codeBlock').apply({code:'line'}),
    '\\begin{document}\\begin{verbatim}\nline\n\\end{verbatim}\n\\end{document}');
  assert.equal(m.doc.blocks.length,1);
  assert.ok(isVerbatim(m,m.doc.blocks[0]));
  const empty=new Manuscript('\\begin{verbatim}\n\\end{verbatim}');
  select(empty,empty.source);
  check(empty,draft(empty,'codeBlock').apply({code:'added'}),'\\begin{verbatim}\nadded\n\\end{verbatim}');
});

test('editing a link preserves a nested style and unlinking retains intervening TeX comments',()=>{
  const m=new Manuscript('A \\href% target\n{old}% label\n{\\emph{first}} B');
  select(m,'first');
  check(m,draft(m,'link').apply({url:'next',label:'second'}),
    'A \\href% target\n{next}% label\n{\\emph{second}} B');
  check(m,draft(m,'unlink').apply(),'A % target\n% label\n\\emph{second} B');
});

test('linking a word between physical CJK line breaks introduces no extra space',()=>{
  const m=new Manuscript('检查\r\n中文\r\n排版。');
  select(m,'中文');
  check(m,draft(m,'link').apply({url:'https://example.org',label:'中文'}),
    '检查%\r\n\\href{https://example.org}{中文}%\r\n排版。');
  assert.equal(m.doc.blocks[0].runs.map(r=>r.text).join(''),'检查中文排版。');
  assert.ok(linkAt(m));
});

test('registered literal providers keep their options and reject closing the current environment',()=>{
  for(const [pkg,name,head] of [['listings','lstlisting','[language=Python,numbers=left]'],
      ['minted','minted','[linenos]{Python}'],['fancyvrb','Verbatim','[numbers=left]']]){
    const raw='\\begin{'+name+'}'+head+'\r\nfirst\nlast\r\n\\end{'+name+'}';
    const source='\\documentclass{article}\r\n\\usepackage{'+pkg+'}\r\n\\begin{document}\r\n'+raw+'\r\n\\end{document}';
    const m=new Manuscript(source);
    select(m,raw);
    const d=draft(m,'codeBlock');
    assert.equal(d?.code,'first\nlast',name);
    assert.equal(d.apply({code:'x\n\\end{'+name+'}\ny'}),undefined);
    const op=d.apply({code:'first\nchanged',language:'Lua'});
    check(m,op,source.replace('Python','Lua').replace('last','changed'));
  }
});
