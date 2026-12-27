import test from 'node:test';
import assert from 'node:assert/strict';
import {Manuscript,caret} from '../apps/web/folio/model.mjs';
import {Compositor} from '../apps/web/folio/layout.mjs';
import {findMatches,replaceMatches} from '../apps/web/folio/find.mjs';

const metrics={
  glyph:(text,size)=>({text,size,width:12,ascent:10,height:14}),pair:()=>0,
  math:()=>({width:25,ascent:15,height:20}),image:()=>null,raw:()=>20,
};
function setup(source){
  const m=new Manuscript(source);
  const layout=new Compositor(metrics).layout(source,m.doc);
  return {m,layout,find:q=>findMatches(layout,q)};
}
function replace(source,query,replacement,expected,index){
  const {m,layout,find}=setup(source);
  const matches=find(query);
  assert.ok(matches.length>0);
  const targets=index==null?matches:[matches[index]];
  const selection=m.selection=caret(targets[0].from);
  const change=replaceMatches(m,layout,targets,replacement);
  assert.ok(change);
  assert.equal(m.source,source);
  assert.equal(m.selection,selection);
  assert.ok(m.apply(change.edits,change.next));
  assert.equal(m.source,expected);
  assert.equal(m.undo.length,1);
  assert.ok(m.history());assert.equal(m.source,source);
  assert.deepEqual(m.selection,selection);
  assert.ok(m.history(true));assert.equal(m.source,expected);
}

test('find uses visible graphemes across wraps without splitting composed text or searching object bodies',()=>{
  const source='A'.repeat(130)+'B 中文 e\u0301 👩‍🔬 Ｄ Ｅ 𠮷\u{E0100} \\& A+B? [x] $中文$\\includegraphics{中文.png}\\custom{中文}';
  const {layout,find}=setup(source);
  assert.ok(layout.lines.length>1);
  assert.equal(find('A'.repeat(70)+'b').length,1);
  assert.equal(find('中文').length,1);
  assert.equal(find('É').length,1);
  for(const query of ['e','👩','👩‍','𠮷','custom','png','& 中文',''])assert.equal(find(query).length,0,query);
  for(const query of ['👩‍🔬','𠮷\u{E0100}','&','A+B?','[x]'])assert.equal(find(query).length,1,query);
});

test('matches cannot cross paragraphs, list items, cells, hard breaks or embedded objects',()=>{
  for(const source of ['a\r\n\r\nb','a\\\\b','a$x$b','a\\opaque{arg}b','a\\includegraphics{x.png}b',
    '\\begin{itemize}\\item a\\item b\\end{itemize}','\\begin{tabular}{ll}a&b\\\\\\end{tabular}']){
    const {find}=setup(source);
    assert.equal(find('ab').length,0,source);
    assert.equal(find('a').length,1,source);
    assert.equal(find('b').length,1,source);
  }
});

test('replace applies once to the chosen duplicate, leaving source wrappers and neighboring occurrences intact',()=>{
  const source='\\documentclass{article}\r\n\\begin{document}\r\nSame \\textit{Same} Same\r\n\\end{document}';
  replace(source,'same','A & B',source.replace('{Same}','{A \\& B}'),1);
  replace('\\href{https://example.com/Same}{Same} Same','Same','中文',
          '\\href{https://example.com/Same}{中文} 中文');
  replace('a\\space{}b a~b a b','a b','x','x x x');
  replace('e\u0301 É é','é','&','\\& \\& \\&');
});

test('replace all preserves hidden command and comment bytes across visible text',()=>{
  replace('A\\textbf{B}C A% keep\r\n BC','abc','X','X\\textbf{} X% keep\r\n ');
  replace('\\href{https://example.org/foo}{foo}','foo','','\\href{https://example.org/foo}{}');
  replace('汉\r\n  字，汉字','汉字','X','X%\r\n  ，X');
  replace('a\\&b a\\&b','a&b','X%#','X\\%\\# X\\%\\#');
});

test('all visible fields change together in one undo step while equations, paths and metadata are protected',()=>{
  const source=String.raw`\section{Foo}
\begin{itemize}\item foo\item \emph{Foo}\end{itemize}
\begin{tabular}{ll}FOO&$foo$\\\end{tabular}
\begin{figure}\includegraphics{foo.png}\caption{foo}\label{foo}\end{figure}
\[foo\]
\unknown{foo}`;
  assert.equal(setup(source).find('foo').length,5);
  replace(source,'foo','书',source.replaceAll('Foo','书').replace('item foo','item 书')
    .replace('FOO','书').replace('caption{foo}','caption{书}'));
  replace('aaa\r\n\r\naa','a','','\\strut{}\r\n\r\n\\strut{}');
});

test('matching replacement text is a no-op and stale hit ranges cannot be applied',()=>{
  const {m,layout,find}=setup('A\\space{}B a b');
  const hits=find('a b');
  const same=replaceMatches(m,layout,[hits[0]],'A B');
  assert.equal(same.edits,undefined);
  assert.equal(m.source,'A\\space{}B a b');
  m.apply([{from:0,insert:'preface '}]);
  assert.equal(replaceMatches(m,layout,hits,'wrong'),undefined);
  assert.equal(m.source,'preface A\\space{}B a b');
});
