import test from 'node:test';
import assert from 'node:assert/strict';
import {Manuscript,bounds,inside,caret} from '../apps/web/folio/model.mjs';
import {projectProfile} from '../apps/web/folio/parse.mjs';
import {characterEdit,characterState} from '../apps/web/folio/character-tools.mjs';
import {clearStyle,withPackages} from '../apps/web/folio/prose.mjs';
import {textChange,insertObject,split} from '../apps/web/folio/operations.mjs';

const raw=String.raw;
function doc(body,pre='',xe=true){
  const m=new Manuscript('\\documentclass{article}\r\n'+pre+'\r\n\\begin{document}\r\n'+body+'\r\n\\end{document}',{xe});
  return select(m,'Word');
}
function select(m,word){
  const head=m.source.indexOf(word,m.doc.from);
  assert.notEqual(head,-1);
  m.selection={head,anchor:head+word.length};
  return m;
}
function change(m,op){
  assert.ok(op?.edits);
  const before=m.source,range=m.selection;
  assert.ok(m.apply(op.edits,op.next));
  const after=m.source;
  assert.ok(m.history());
  assert.equal(m.source,before);
  assert.deepEqual(m.selection,range);
  assert.ok(m.history(true));
  assert.equal(m.source,after);
  assert.deepEqual(m.selection,op.next);
}
function state(m,pending=[]){
  const [a,b]=bounds(m.selection),{part}=inside(m.doc,a);
  return characterState(m,pending,part,part.runs.filter(r=>r.from<b&&r.to>a));
}
const apply=(m,key,value)=>change(m,characterEdit(m,key,value));
const selected=m=>m.source.slice(...bounds(m.selection));

for(const xe of [true,false])test((xe?'Xe':'Lua')+' keeps foreground outside soul and preserves reverse selection through replacement and clear',()=>{
  const m=doc('Before Word after','',xe);
  apply(m,'highlight','yellow');
  assert.ok(m.source.includes('\\usepackage{xcolor}\r\n\\usepackage{soul}\r\n'));
  apply(m,'textColor','red');
  assert.ok(m.source.includes(raw`\textcolor{red}{{\sethlcolor{yellow}\hl{Word}}}`));
  assert.equal(state(m).highlight,'yellow');
  apply(m,'highlight','#123a8d');
  apply(m,'textColor','#acF');
  assert.ok(m.source.includes(raw`\textcolor[HTML]{AACCFF}{{\definecolor{lineaehl}{HTML}{123A8D}\sethlcolor{lineaehl}\hl{Word}}}`));
  assert.equal(state(m).textColor.toUpperCase(),'#AACCFF');
  assert.equal(state(m).highlight.toUpperCase(),'#123A8D');
  apply(m,'textColor','auto');
  assert.equal(selected(m),'Word');
  assert.equal(m.source.includes('textcolor'),false);
  apply(m,'highlight',null);
  assert.ok(m.source.includes('Before Word after'));
  assert.ok(m.selection.head<m.selection.anchor);
});

test('changing the middle of a highlighted word reopens nested styles in source order',()=>{
  const m=doc(raw`\textcolor{blue}{{\sethlcolor{yellow}\hl{Word}}}`,raw`\usepackage{xcolor,soul}`);
  m.selection={head:m.selection.head+1,anchor:m.selection.anchor-1};
  apply(m,'textColor','red');
  assert.ok(m.source.includes(raw`\textcolor{blue}{{\sethlcolor{yellow}\hl{W}}}\textcolor{red}{{\sethlcolor{yellow}\hl{or}}}\textcolor{blue}{{\sethlcolor{yellow}\hl{d}}}`));
  assert.equal(selected(m),'or');
  apply(m,'highlight','auto');
  assert.ok(m.source.includes(raw`\textcolor{red}{or}`));
});

test('family follows the JS writer and changing underline style replaces the command',()=>{
  const m=doc('Word');
  apply(m,'fontFamily','Arial');
  assert.equal(state(m).fontFamily,'Latin Modern Sans');
  apply(m,'fontFamily','Consolas');
  assert.ok(m.source.includes(raw`\texttt{Word}`));
  assert.ok(!m.source.includes('textsf'));
  apply(m,'underlineStyle','double');
  assert.ok(m.source.includes(raw`\usepackage[normalem]{ulem}`));
  assert.ok(m.source.includes(raw`\uuline{Word}`));
  apply(m,'underlineStyle','wavy');
  assert.ok(m.source.includes(raw`\uwave{Word}`));
  assert.ok(!m.source.includes('uuline'));
  apply(m,'underlineStyle','single');
  assert.ok(m.source.includes(raw`\underline{Word}`));
  change(m,clearStyle(m));
  assert.equal(selected(m),'Word');
});

test('typing stores one mark per property and disallows caret-only highlighting',()=>{
  const m=doc('Word');
  m.selection=caret(m.selection.head);
  assert.equal(state(m).canHighlight,false);
  assert.equal(characterEdit(m,'highlight','yellow'),undefined);
  let pending=['bold'];
  for(const [key,value] of [['textColor','blue'],['fontFamily','Calibri'],['textColor','#123456'],['underlineStyle','wavy']])
    pending=characterEdit(m,key,value,pending).pending;
  assert.equal(state(m,pending).textColor,'#123456');
  change(m,withPackages(m,textChange(m,null,'X',pending),pending));
  assert.ok(m.source.includes(raw`\textbf{\textsf{\textcolor[HTML]{123456}{\uwave{X}}}}Word`));
});

test('chapter actions require explicit prerequisites and never write a preamble',()=>{
  const chapter=pre=>select(new Manuscript('Word',{xe:true,inherited:projectProfile('\\documentclass{article}\n'+pre+'\n\\begin{document}',true)}),'Word');
  const m=chapter(raw`\usepackage{xcolor}`);
  assert.equal(characterEdit(m,'highlight','red').missing,'soul');
  assert.equal(characterEdit(m,'underlineStyle','double').missing,'ulem');
  assert.equal(m.source,'Word');
  const n=chapter(raw`\usepackage{xcolor,soul}`);
  apply(n,'highlight','red');
  assert.equal(n.source,raw`{\sethlcolor{red}\hl{Word}}`);
});

test('splitting highlighted prose and inserting an object keep both closers',()=>{
  for(const [make,text] of [[m=>split(m),'\r\n\r\n'],[m=>insertObject(m,'\\[x\\]'),'\r\n\r\n\\[x\\]\r\n\r\n']]){
    const m=doc('Word');
    apply(m,'highlight','red');
    m.selection=caret(m.selection.head+2);
    change(m,make(m));
    assert.ok(m.source.includes(raw`{\sethlcolor{red}\hl{Wo}}`+text+raw`{\sethlcolor{red}\hl{rd}}`));
  }
});

test('existing soul load, a bare authored highlight and unrelated colour boxes are preserved',()=>{
  const m=doc(raw`\hl{Stay} Word \colorbox{red}{Box}`,raw`\usepackage{soul}`);
  apply(m,'highlight','blue');
  assert.ok(m.source.includes('\\usepackage{xcolor}\r\n\\usepackage{soul}'));
  assert.ok(m.source.includes(raw`\hl{Stay} {\sethlcolor{blue}\hl{Word}} \colorbox{red}{Box}`));
});

test('unknown values, shadowed commands and mixed object selections stay protected',()=>{
  const m=doc('Word $x$ tail',raw`\renewcommand{\textcolor}[2]{#2#2}`);
  for(const [key,value] of [['textColor','red'],['highlight','red}'],['fontFamily','Arial}'],['underlineStyle','wavy}']])
    assert.equal(characterEdit(m,key,value),undefined);
  select(m,'Word $x$ tail');
  assert.equal(state(m).canSetCharacter,false);
  assert.equal(characterEdit(m,'fontFamily','Georgia'),undefined);
});

test('underline choices leave destinations intact and family changes retain compound declarations',()=>{
  const m=doc(raw`\href{https://example.org}{Word}`,raw`\usepackage{hyperref}`);
  apply(m,'underlineStyle','double');
  assert.ok(m.source.includes(raw`\href{https://example.org}{\uuline{Word}}`));
  const n=doc(raw`{\bfseries\itshape Word}`);
  apply(n,'fontFamily','Consolas');
  assert.ok(n.source.includes(raw`{\bfseries\itshape \texttt{Word}}`));
  const p=doc(raw`{\sffamily Word tail}`);
  apply(p,'fontFamily','Consolas');
  assert.equal(p.doc.blocks[0].runs.map(r=>r.text).join(''),'Word tail');
});
