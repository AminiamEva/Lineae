import assert from 'node:assert/strict';
import test from 'node:test';
import {Manuscript,bounds,caret} from '../apps/web/folio/model.mjs';
import {parse,projectProfile} from '../apps/web/folio/parse.mjs';
import {captureFormat,formatDelimiters,paintFormat} from '../apps/web/folio/format-painter.mjs';

const packages='\\usepackage{xcolor,soul}\r\n\\usepackage[normalem]{ulem}\r\n';
const file=(body,pre=packages)=>'\\documentclass{article}\r\n'+pre+'\\begin{document}\r\n'+body+'\r\n\\end{document}\r\n';
function select(m,word,reverse=false){
  const a=m.source.indexOf(word,m.doc.from),b=a+word.length;
  assert.ok(a>=0,word);
  m.selection=reverse?{anchor:b,head:a}:{anchor:a,head:b};
  return m;
}
function capture(body,word='Sample',pre=packages){
  const m=select(new Manuscript(file(body,pre)),word);
  const captured=captureFormat(m);
  assert.ok(captured,body);
  assert.equal(m.undo.length,0);
  return captured;
}
function verify(m,format,expected,selected){
  const before=m.source,original=m.selection;
  const op=paintFormat(m,format);
  assert.ok(op?.edits&&m.apply(op.edits,op.next));
  assert.equal(m.source,expected);
  if(selected)assert.equal(m.source.slice(...bounds(m.selection)),selected);
  assert.equal(m.undo.length,1);
  assert.deepEqual(m.doc,parse(expected,m));
  assert.ok(m.history());assert.equal(m.source,before);assert.deepEqual(m.selection,original);
  assert.ok(m.history(true));assert.equal(m.source,expected);assert.deepEqual(m.selection,op.next);
  assert.deepEqual(new Manuscript(m.source,m).doc,m.doc);
}
test('a caret samples the source word and a backward target retains direction',()=>{
  const src=file('\\textbf{Test} to Mouse then Cat','');
  const m=new Manuscript(src);m.selection=caret(src.indexOf('Test')+1);
  const fmt=captureFormat(m);
  verify(select(m,'Mouse',true),fmt,src.replace('Mouse','\\textbf{Mouse}'),'Mouse');
  assert.ok(m.selection.anchor>m.selection.head);
  const op=paintFormat(select(m,'Cat'),fmt);
  assert.ok(m.apply(op.edits,op.next));assert.ok(m.source.endsWith('\\textbf{Cat}\r\n\\end{document}\r\n'));
});
test('nested marks, size, colour, underline and soul copy with no source text or link target',()=>{
  const src='\\href{private}{\\textsf{{\\fontsize{14pt}{17pt}\\selectfont \\textbf{\\uwave{\\textcolor{red}{{\\sethlcolor{yellow}\\hl{Sample}}}}}}}}';
  const fmt=capture(src);
  assert.doesNotMatch(JSON.stringify(fmt),/private|Sample|href/);
  const m=select(new Manuscript(file('A \\textit{Target} B','')),'Target');
  const op=paintFormat(m,fmt);assert.ok(op?.edits&&m.apply(op.edits,op.next));
  const run=m.doc.blocks[0].runs.find(r=>r.text==='Target');
  assert.deepEqual(run.marks.slice().sort(),['background:yellow','bold','color:red','sans','size:14','underline']);
  assert.ok(m.source.includes('\\uwave{'));
  assert.ok(m.source.includes('\\textcolor{red}{{\\sethlcolor{yellow}\\hl{Target}}}'));
  assert.ok(m.source.indexOf('{xcolor}')<m.source.indexOf('{soul}'));
  assert.ok(m.source.includes('\\usepackage[normalem]{ulem}'));
  assert.equal(m.source.slice(...bounds(m.selection)),'Target');
  assert.ok(m.history());assert.equal(m.source,file('A \\textit{Target} B',''));
});
test('a mixed source copies common marks and clears the target stack, preserving a literal URL',()=>{
  const fmt=capture('\\textit{A\\textbf{B}C}','A\\textbf{B}C');
  const src=file('\\href{a%20b}{\\textsf{\\textbf{Target}}} % keep');
  verify(select(new Manuscript(src),'Target'),fmt,src.replace('\\textsf{\\textbf{Target}}','\\textit{Target}'),'Target');
});
test('plain source clears a nested selection and keeps both neighbouring styles',()=>{
  const src=file('\\textbf{\\textit{ABC}}');
  verify(select(new Manuscript(src),'B'),capture('Sample'),file('\\textbf{\\textit{A}}B\\textbf{\\textit{C}}'),'B');
});
test('one paint may cover multiple paragraphs, but not their intervening TeX syntax',()=>{
  const body='A first.\r\n\r\nSecond end.';
  const m=select(new Manuscript(file(body)),'first.\r\n\r\nSecond',true);
  verify(m,capture('\\emph{Sample}'),file('A \\textit{first.}\r\n\r\n\\textit{Second} end.'));
  assert.ok(m.selection.anchor>m.selection.head);
});
test('capture respects cell, heading, list and math boundaries',()=>{
  const fmt=capture('\\textcolor[HTML]{A0BCDE}{Sample}');
  for(const body of ['\\section[Short]{Head Target}','\\begin{itemize}\\item Target\\end{itemize}',
    '\\begin{tabular}{ll}Other & Target\\\\\\end{tabular}']){
    verify(select(new Manuscript(file(body)),'Target'),fmt,file(body.replace('Target','\\textcolor[HTML]{A0BCDE}{Target}')),'Target');
  }
  const m=select(new Manuscript(file('Left $x$ Right')),'Left $x$ Right');
  verify(m,capture('\\textbf{Sample}'),file('\\textbf{Left }$x$\\textbf{ Right}'));
});
test('explicit paragraph alignment and indentation are transferred with the text when supported',()=>{
  verify(select(new Manuscript(file('First Target end')),'Target'),capture('\\begin{center}Sample\\end{center}'),
    file('\\begin{center}\r\nFirst Target end\r\n\\end{center}'),'Target');
  verify(select(new Manuscript(file('First Target end')),'Target'),capture('\\noindent Sample'),
    file('\\noindent First Target end'),'Target');
});
test('project dependency, unknown commands, comments, forged marks and split graphemes are safe',()=>{
  const m=select(new Manuscript('Target',{inherited:projectProfile(file('',''))}),'Target');
  assert.deepEqual(paintFormat(m,capture('\\uwave{Sample}')),{missing:'ulem'});
  assert.equal(paintFormat(m,{marks:['color:red}{bad']}),undefined);
  const fmt=capture('\\textbf{Sample}');
  for(const [body,key] of [['\\unknown{Target}','Target'],['\\textbf% keep\r\n{Target}','Target'],
    ['a\u0301','a'],['$Target$','Target'],['A \\unknown{x} B','A \\unknown{x} B']]){
    const n=select(new Manuscript(file(body)),key);
    assert.equal(paintFormat(n,fmt),undefined,body);
  }
  assert.equal(paintFormat(new Manuscript(file('Plain')),fmt),undefined);
  assert.equal(captureFormat(select(new Manuscript(file('Other'),{xe:true}),'Other')),undefined);
  const redefined=file('Target','\\renewcommand{\\textbf}[1]{#1#1}\r\n');
  assert.equal(paintFormat(select(new Manuscript(redefined),'Target'),fmt),undefined);
});

test('the clipboard gets semantic wrappers only, with two closings for a custom soul colour',()=>{
  const {marks}=capture('\\textcolor{red}{{\\definecolor{private}{HTML}{ABCDEF}\\sethlcolor{private}\\hl{Sample}}}');
  const m=new Manuscript(file('Text'));
  assert.deepEqual(formatDelimiters(m,marks),{
    open:'\\textcolor{red}{{\\definecolor{lineaehl}{HTML}{ABCDEF}\\sethlcolor{lineaehl}\\hl{',close:'}}}'});
  for(const value of ['color:constructor','background:red}{bad','highlight:blue}{bad','size:101','width:20pt'])
    assert.equal(formatDelimiters(m,[value]),undefined);
});
test('equivalent styles keep the original command spelling and no undo record',()=>{
  const m=select(new Manuscript(file('\\emph{Target}')),'arg');
  const op=paintFormat(m,capture('\\textit{Sample}'));
  assert.deepEqual(op.edits,[]);
  assert.equal(m.undo.length,0);
});
test('mixed link labels, comments and repeated text keep their own bytes and destinations',()=>{
  const body='Cat \\href{https://a%20b}{Cat} % keep\r\nCat';
  const m=select(new Manuscript(file(body)),body);
  verify(m,capture('\\textsf{Sample}'),file('\\textsf{Cat }\\href{https://a%20b}{\\textsf{Cat}}\\textsf{ % keep\r\nCat}'));
});
