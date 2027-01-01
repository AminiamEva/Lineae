import test from 'node:test';
import assert from 'node:assert/strict';
import {bounds,caret,inside,Manuscript} from '../apps/web/folio/model.mjs';
import {clearStyle,withPackages} from '../apps/web/folio/prose.mjs';
import {parse,projectProfile} from '../apps/web/folio/parse.mjs';
import {split} from '../apps/web/folio/operations.mjs';
import {textStyleEdit,textStyleState,styledTextChange} from '../apps/web/folio/text-style-edit.mjs';
import {FONT_FAMILIES} from '../apps/web/src/editor/selection-typography.js';

const setup='\\usepackage{xcolor}\r\n\\usepackage{soul}\r\n';
const file=(body,packages=setup)=>'\\documentclass{article}\r\n'+packages+'\\begin{document}\r\n'+body+'\r\n\\end{document}\r\n';
function select(m,text,reverse=false){
  const a=m.source.lastIndexOf(text),b=a+text.length;
  assert.ok(a>=0,text);
  m.selection=reverse?{anchor:b,head:a}:{anchor:a,head:b};
  return m;
}
function state(m,pending=[]){
  const [a,b]=bounds(m.selection),{block,part}=inside(m.doc,a);
  return textStyleState(m,pending,block,part,a===b?null:part?.runs?.filter(r=>r.to>a&&r.from<b));
}
function change(m,op,expected){
  const before=m.source,old=m.selection;
  assert.ok(op?.edits&&m.apply(op.edits,op.next));
  assert.equal(m.source,expected);
  assert.deepEqual(m.doc,parse(expected,m));
  assert.ok(m.history());assert.equal(m.source,before);assert.deepEqual(m.selection,old);
  assert.ok(m.history(true));assert.equal(m.source,expected);assert.deepEqual(m.selection,op.next);
}
function apply(m,key,value,body){
  change(m,textStyleEdit(m,key,value),file(body));
}

test('backward selections replace palette and HTML colours and default strips only foreground',()=>{
  const m=select(new Manuscript(file('A \\textbf{Word} B')),'Word',true);
  apply(m,'color','red','A \\textbf{\\textcolor{red}{Word}} B');
  apply(m,'color','#Ab27f2','A \\textbf{\\textcolor[HTML]{AB27F2}{Word}} B');
  assert.equal(state(m).color,'#ab27f2');
  assert.deepEqual(textStyleEdit(m,'color','#ab27f2'),{next:m.selection});
  apply(m,'color','auto','A \\textbf{Word} B');
  assert.ok(m.selection.anchor>m.selection.head);assert.equal(m.source.slice(...bounds(m.selection)),'Word');
});
test('menu families follow JS family roles and clear back to the document',()=>{
  for(const value of FONT_FAMILIES){
    const m=select(new Manuscript(file('Left Word right')),'Word');
    const op=textStyleEdit(m,'fontFamily',value);
    if(value==='Latin Modern Roman'){assert.deepEqual(op,{next:m.selection});continue;}
    assert.ok(op?.edits,value);m.apply(op.edits,op.next);
    assert.equal(m.source.slice(...bounds(m.selection)),'Word');
    const expected=['Arial','Segoe UI','Microsoft YaHei','Helvetica Neue','Verdana','Calibri'].includes(value)?'Latin Modern Sans':
      ['Consolas','Courier New','monospace','Latin Modern Mono'].includes(value)?'Latin Modern Mono':'Latin Modern Roman';
    assert.equal(state(m).fontFamily,expected);
    apply(m,'fontFamily','Latin Modern Roman','Left Word right');
  }
  const m=select(new Manuscript(file('A \\texttt{abc} B')),'b');
  apply(m,'fontFamily','Arial','A \\texttt{a}\\textsf{b}\\texttt{c} B');
  apply(m,'fontFamily','Consolas','A \\texttt{a}\\texttt{b}\\texttt{c} B');
});
test('highlight keeps the colour outside soul in either order, survives reparse and repeated edits',()=>{
  for(const first of [true,false]){
    const m=select(new Manuscript(file('A Word B','')),'Word');
    const use=(k,v)=>{const op=textStyleEdit(m,k,v);assert.ok(op);m.apply(op.edits,op.next);};
    if(first)use('color','red');
    use('highlight','blue');
    if(!first)use('color','red');
    assert.equal(m.source,file('A \\textcolor{red}{{\\sethlcolor{blue}\\hl{Word}}} B'));
    assert.equal(state(m).backgroundColor,'#0000ff');
    apply(m,'highlight','#12dE34','A \\textcolor{red}{{\\definecolor{lineaehl}{HTML}{12DE34}\\sethlcolor{lineaehl}\\hl{Word}}} B');
    assert.equal(state(m).backgroundColor,'#12de34');
    apply(m,'color','green','A \\textcolor{green}{{\\definecolor{lineaehl}{HTML}{12DE34}\\sethlcolor{lineaehl}\\hl{Word}}} B');
    apply(m,'highlight',null,'A \\textcolor{green}{Word} B');
  }
});
test('bare soul and legacy boxes survive unrelated edits and remain replaceable',()=>{
  const m=select(new Manuscript(file('\\hl{Bare} \\colorbox{yellow}{Old}')),'Old');
  apply(m,'background','#acde00','\\hl{Bare} \\colorbox[HTML]{ACDE00}{Old}');
  apply(m,'highlight','cyan','\\hl{Bare} {\\sethlcolor{cyan}\\hl{Old}}');
  apply(m,'background',null,'\\hl{Bare} Old');
  select(m,'Bare');apply(m,'highlight',null,'Bare Old');
});
test('partial repaint splits only the target and preserves link bytes and CRLF',()=>{
  const m=select(new Manuscript(file('\\href{a%20b}{\\textcolor{red}{abc}} % note')),'b',true);
  apply(m,'color','blue','\\href{a%20b}{\\textcolor{red}{a}\\textcolor{blue}{b}\\textcolor{red}{c}} % note');
  assert.equal(m.source.slice(...bounds(m.selection)),'b');
});
test('mixed colours replace all selected siblings without changing surrounding text',()=>{
  const src='A \\textcolor{red}{abc} gap \\textcolor{blue}{xyz} B';
  const m=select(new Manuscript(file(src)),'bc} gap \\textcolor{blue}{xy');
  assert.equal(state(m).color,'');
  apply(m,'color','green','A \\textcolor{red}{a}\\textcolor{green}{bc gap xy}\\textcolor{blue}{z} B');
});
test('a pending style replaces its category, keeps bold, and inserts with one history entry',()=>{
  const m=new Manuscript(file('abcd',''));m.selection=caret(m.source.indexOf('abcd')+1);
  let pending=['bold'];
  for(const [k,v] of [['fontFamily','Arial'],['fontFamily','Consolas'],['color','blue'],['color','#cd00ef']])
    pending=textStyleEdit(m,k,v,pending).pending;
  assert.equal(state(m,pending).fontFamily,'Latin Modern Mono');assert.equal(state(m,pending).color,'#cd00ef');
  assert.deepEqual(pending,['bold','mono','color:#cd00ef']);
  assert.equal(textStyleEdit(m,'highlight','red',pending),undefined);
  assert.deepEqual(textStyleEdit(m,'color','auto',pending).pending,['bold','mono']);
  change(m,withPackages(m,styledTextChange(m,null,'X',pending),pending),
    file('a\\textbf{\\texttt{\\textcolor[HTML]{CD00EF}{X}}}bcd','\\usepackage{xcolor}\r\n'));
});
test('automatic colour and font at a caret leave only the new input unstyled',()=>{
  const m=new Manuscript(file('\\texttt{\\textcolor{red}{abc}}'));m.selection=caret(m.source.indexOf('abc')+1);
  const pending=textStyleEdit(m,'fontFamily',null,textStyleEdit(m,'color',null).pending).pending;
  assert.equal(state(m,pending).color,'');
  change(m,styledTextChange(m,null,'X',pending),file('\\texttt{\\textcolor{red}{a}}X\\texttt{\\textcolor{red}{bc}}'));
});
test('split and clear maintain both highlight braces',()=>{
  const m=select(new Manuscript(file('A {\\sethlcolor{red}\\hl{Word}} B')),'Word');
  change(m,clearStyle(m),file('A Word B'));
  m.history();m.selection=caret(m.source.indexOf('Word')+2);
  change(m,split(m),file('A {\\sethlcolor{red}\\hl{Wo}}\r\n\r\n{\\sethlcolor{red}\\hl{rd}} B'));
});
test('chapter preambles are inherited and never inserted into a chapter',()=>{
  for(const [p,missing] of [['','xcolor'],['\\usepackage{xcolor}','soul'],[setup,null]]){
    const m=select(new Manuscript('Chapter Word.',{inherited:projectProfile(file('',p))}),'Word');
    const op=textStyleEdit(m,'highlight','pink');
    if(missing){assert.deepEqual(op,{missing});assert.equal(m.undo.length,0);}
    else change(m,op,'Chapter {\\sethlcolor{pink}\\hl{Word}}.');
  }
});
test('reject unknown colours and fonts, redefined commands, math spans and Xe operations',()=>{
  for(const [k,v] of [['color','red}{'],['color','constructor'],['fontFamily','Bad'],['background','#112233x']])
    assert.equal(textStyleEdit(select(new Manuscript(file('Word')),'Word'),k,v),undefined);
  for(const m of [new Manuscript(file('Word'),{xe:true}),new Manuscript(file('Word','\\renewcommand{\\textcolor}[2]{#2#2}\r\n'))])
    assert.equal(textStyleEdit(select(m,'Word'),'color','red'),undefined);
  const m=select(new Manuscript(file('A $x$ B')),'A $x$ B');
  assert.equal(textStyleEdit(m,'color','red'),undefined);
});

test('underline variants switch atomically, preserve links and add ulem once',()=>{
  const body='\\href{a%20b}{Word}';
  const m=select(new Manuscript(file(body,'')),'Word',true);
  const ulem='\\usepackage[normalem]{ulem}\r\n';
  for(const [style,cmd] of [['single','underline'],['double','uuline'],['wavy','uwave'],['single','underline'],[null,null]]){
    change(m,textStyleEdit(m,'underlineStyle',style),file(cmd?body.replace('Word','\\'+cmd+'{Word}'):body,
      style==='single'&&!m.source.includes('ulem')?'':ulem));
    assert.equal(state(m).underlineStyle,style??'');
    assert.equal(m.source.slice(...bounds(m.selection)),'Word');
  }
});
test('partial and pending underline variants replace each other without nesting',()=>{
  const ulem='\\usepackage[normalem]{ulem}\r\n';
  const m=select(new Manuscript(file('\\uuline{ABC}',ulem)),'B');
  change(m,textStyleEdit(m,'underlineStyle','wavy'),file('\\uuline{A}\\uwave{B}\\uuline{C}',ulem));
  m.selection=caret(m.selection.head);
  const pending=textStyleEdit(m,'underlineStyle','double').pending;
  assert.equal(state(m,pending).underlineStyle,'double');
  change(m,withPackages(m,styledTextChange(m,null,'X',pending),pending),
    file('\\uuline{A}\\uwave{B}\\uuline{X}\\uuline{C}',ulem));
  const n=select(new Manuscript('Body',{inherited:projectProfile(file('',''))}),'Body');
  assert.deepEqual(textStyleEdit(n,'underlineStyle','double'),{missing:'ulem'});
});
test('adding paint inside a highlighted caret keeps the foreground outside soul',()=>{
  const m=new Manuscript(file('{\\sethlcolor{yellow}\\hl{AB}}'));m.selection=caret(m.source.indexOf('AB')+1);
  const pending=textStyleEdit(m,'color','red').pending;
  change(m,styledTextChange(m,null,'Z',pending),file('{\\sethlcolor{yellow}\\hl{A}}\\textcolor{red}{{\\sethlcolor{yellow}\\hl{Z}}}{\\sethlcolor{yellow}\\hl{B}}'));
});
test('clearing near a list label preserves the visible opening bracket',()=>{
  const m=select(new Manuscript(file('\\begin{itemize}\\item \\textcolor{blue}{[note]}\\end{itemize}')),'[note]');
  apply(m,'color',null,'\\begin{itemize}\\item \\lbrack{}note]\\end{itemize}');
});

test('internal delimiter removal does not fuse a logo and its neighbour',()=>{
  const m=select(new Manuscript(file('\\TeX\\textcolor{red}{Word} Tail')),'\\TeX\\textcolor{red}{Word} Tail');
  apply(m,'color',null,'\\TeX{}Word Tail');
  const n=select(new Manuscript(file('\\textcolor{red}{\\TeX}Word')),'\\TeX}Word');
  apply(n,'color','green','\\textcolor{green}{\\TeX{}Word}');
});
test('mixed highlight keeps every foreground outside the soul argument in one transaction',()=>{
  const m=select(new Manuscript(file('\\textcolor{red}{Part} Two')),'Part} Two',true);
  apply(m,'highlight','yellow','\\textcolor{red}{{\\sethlcolor{yellow}\\hl{Part}}}{\\sethlcolor{yellow}\\hl{ Two}}');
  assert.equal(state(m).backgroundColor,'#ffff00');
  assert.equal(m.selection.anchor>m.selection.head,true);
  apply(m,'highlight',null,'\\textcolor{red}{Part} Two');
});
test('a bare fragment cannot create package syntax that will lock its own text',()=>{
  const m=select(new Manuscript('Plain Word'),'Word');
  for(const [key,value] of [['color','#cccc00'],['highlight','red'],['underlineStyle','wavy']])
    assert.equal(textStyleEdit(m,key,value),undefined);
});
test('a replacement inside a family declaration retains a space after the selection',()=>{
  const m=select(new Manuscript(file('{\\sffamily First Second}')),'First');
  apply(m,'fontFamily','Consolas','\\texttt{First}{\\sffamily {} Second}');
  assert.equal(m.doc.blocks[0].runs.map(r=>r.text).join(''),'First Second');
});
