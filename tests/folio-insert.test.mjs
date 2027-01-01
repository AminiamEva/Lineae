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

test('Lua listings retain comments, options and body line ends across typing and language changes',()=>{
  const body='\\begin{lstlisting}[numbers=left,language=Python]\r\nfirst\nmiddle\r\nlast\n\\end{lstlisting}';
  const source='\\documentclass{article}\r\n\\usepackage{listings}\r\n\\begin{document}\r\n'+body+'\r\n\\end{document}';
  const m=new Manuscript(source);
  m.selection=caret(source.indexOf('middle'));
  const d=draft(m,'codeBlock');
  assert.equal(d.language,'Python');
  assert.equal(d.code,'first\nmiddle\nlast');
  assert.equal(d.apply({code:'\\end{lstlisting}\n\\input{file}'}),undefined);
  assert.equal(d.apply({code:d.code,language:'C++],other'}),undefined);
  check(m,d.apply({code:'first\nNew\nlast',language:'C++'}),source.replace('Python','C++').replace('middle','New'));
  for(const pre of ['', '\\usepackage{listings}\\renewenvironment{lstlisting}{}{}']){
    const unsafe=new Manuscript(source.replace('\\usepackage{listings}',pre));
    unsafe.selection=caret(unsafe.source.indexOf('middle'));
    assert.equal(draft(unsafe,'codeBlock'),undefined);
  }
});
test('new named code adds a single listings declaration and undoes it with the insertion',()=>{
  const m=new Manuscript('\\documentclass{article}\n\\begin{document}\nSample\n\\end{document}');
  select(m,'Sample');
  const op=draft(m,'codeBlock').apply({code:'foo(1)',language:'Python'});
  check(m,op,'\\documentclass{article}\n\\usepackage{listings}\n\\begin{document}\n\\begin{lstlisting}[language=Python]\nfoo(1)\n\\end{lstlisting}\n\\end{document}');
});

function literalDocument(preamble,source){
  const m=new Manuscript('\\documentclass{article}\r\n'+preamble+'\r\n\\begin{document}\r\nBefore\r\n\r\n'+source+'\r\n\r\nAfter\r\n\\end{document}');
  m.selection=caret(m.source.indexOf(source));
  return m;
}

test('minted keeps the literal body, lexer, CRLF, fake terminators and following text',()=>{
  const body='\\begin{minted}[linenos,tabsize=4]{python} % keep\r\n\tword\ns = "\\end{minted}"\r\n\\end{minted}';
  for(const provider of ['minted','minted2']){
    const m=literalDocument('\\usepackage{'+provider+'}',body);
    const d=draft(m,'codeBlock');
    assert.equal(d?.language,'python');
    assert.equal(d.apply({code:'text\n\\end{minted}\nnext'}),undefined);
    const code=d.code.replace('word','changed');
    check(m,d.apply({code,language:'ruby'}),m.source.replace('python','ruby').replace('word','changed'));
    assert.equal(draft(m,'codeBlock').code,code);
  }
  for(const pre of ['','\\usepackage{minted,minted2}','\\usepackage{minted}\\renewenvironment{minted}{}{}'])
    assert.equal(draft(literalDocument(pre,body),'codeBlock'),undefined);
  assert.equal(draft(literalDocument('\\usepackage{minted}',body.replace('python','\\lexer')),'codeBlock'),undefined);
});

test('custom fancyvrb bodies keep fake document delimiters out of the parse tree',()=>{
  const pre='\\usepackage{fancyvrb}\r\n\\DefineVerbatimEnvironment{Demo}{Verbatim}{numbers=left}';
  const body='\\begin{Demo}\r\n\\end{document}\n\\input{literal}\r\n\\end{Demo}';
  const m=literalDocument(pre,body),d=draft(m,'codeBlock');
  assert.equal(d?.code,'\\end{document}\n\\input{literal}');
  assert.equal(m.doc.to,m.source.lastIndexOf('\\end{document}'));
  check(m,d.apply({code:d.code.replace('literal','saved')}),m.source.replace('literal','saved'));
  assert.equal(draft(literalDocument(pre.replace('{Verbatim}', '{VerbatimOut}'),body),'codeBlock'),undefined);
});

test('listings edit caption, label and language together without rewriting code lines or unknown peers',()=>{
  const body='\\begin{lstlisting}[numbers=left,language=Python,caption={Test},label={lst:q}]\r\nfirst\nlast\r\n\\end{lstlisting}';
  const m=literalDocument('\\usepackage{listings}',body),d=draft(m,'codeBlock');
  assert.equal(d.caption,'Test');
  assert.equal(d.label,'lst:q');
  assert.equal(d.apply({code:d.code,caption:'bad}\\input{evil'}),undefined);
  assert.equal(d.apply({code:d.code,label:'bad key'}),undefined);
  check(m,d.apply({code:d.code,language:'C',caption:'New',label:'lst:c'}),m.source.replace('Python','C').replace('Test','New').replace('lst:q','lst:c'));
  const changed=draft(m,'codeBlock');
  check(m,changed.apply({code:changed.code,caption:'',label:''}),m.source.replace(',caption={New},label={lst:c}',''));
});

test('inline code changes just the selected literal and refuses an early delimiter',()=>{
  for(const [pkg,call,unsafe] of [
    ['listings','\\lstinline[language=Python]|A|','a|b'],
    ['minted','\\mintinline{python}{A}','a}b'],
    ['minted2','\\mint{python}+A+','a+b'],
    ['','\\verb*;A;','a;b'],
  ]){
    const m=literalDocument(pkg?'\\usepackage{'+pkg+'}':'',call+' and '+call);
    select(m,call);
    const d=draft(m,'codeBlock');
    assert.equal(d?.code,'A',call);
    assert.equal(d.apply({code:unsafe}),undefined);
    assert.equal(d.apply({code:'a\nb'}),undefined);
    const at=m.source.lastIndexOf('A',m.selection.anchor);
    check(m,d.apply({code:'x_%#'}),m.source.slice(0,at)+'x_%#'+m.source.slice(at+1));
    if(pkg){
      const other=literalDocument('',call);
      select(other,call);
      assert.equal(draft(other,'codeBlock'),undefined);
    }
  }
});

test('code captions and ordinary labels share one namespace without scanning code lines',()=>{
  const listing='\\begin{lstlisting}[caption={Test},label=lst:first]\r\n\\label{literal}\r\n\\end{lstlisting}';
  const m=literalDocument('\\usepackage{listings}',listing+'\r\n\\label{taken}\r\n'+listing.replace('first','second'));
  const d=draft(m,'codeBlock');
  assert.equal(d.apply({code:d.code,label:'taken'}),undefined);
  assert.equal(d.apply({code:d.code,label:'lst:second'}),undefined);
  check(m,d.apply({code:d.code,label:'literal'}),m.source.replace('lst:first','{literal}'));
});