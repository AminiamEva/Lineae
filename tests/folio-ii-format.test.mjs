import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Manuscript,inside,bounds,caret} from '../apps/web/folio/model.mjs';
import {fontSizeEdit,fontSizeState} from '../apps/web/folio/font-size-edit.mjs';
import {columnsEdit,theoremEdit} from '../apps/web/folio/ribbon-edits.mjs';
import {clearStyle,paragraphStyle,horizontalRule} from '../apps/web/folio/prose.mjs';
import {fieldDraft} from '../apps/web/folio/ribbon-fields.mjs';
import {furnitureDraft} from '../apps/web/folio/furniture.mjs';
import {pageControls,pageEdit} from '../apps/web/folio/ribbon-page.mjs';
import {pageSettings} from '../apps/web/folio/settings.mjs';
import {insertDraft} from '../apps/web/folio/insert-dialog.mjs';
import {proseCommandEdit} from '../apps/web/folio/commands.mjs';

const tex=String.raw;
function manuscript(body,pre='',cls='article',xe=true){
  const m=new Manuscript(['\\documentclass{'+cls+'}',pre,'\\begin{document}',body,'\\end{document}'].join('\n'),{xe});
  select(m,'Foo');
  return m;
}
function select(m,word){
  const i=m.source.indexOf(word,m.doc.from);
  assert.notEqual(i,-1,word);
  m.selection={anchor:i,head:i+word.length};
}
function state(m){
  const [a,b]=bounds(m.selection),{block,part}=inside(m.doc,a);
  return fontSizeState(m,[],block,part,part.runs?.filter(r=>r.from<b&&r.to>a));
}
function check(m,op){
  const {source,selection}=m;
  assert.ok(op?.edits.length);
  m.apply(op.edits,op.next);
  const result=m.source;
  m.history();
  assert.equal(m.source,source);
  assert.deepEqual(m.selection,selection);
  m.history(true);
  assert.equal(m.source,result);
  return result;
}

function paper(m){
  const {part}=inside(m.doc,m.selection.anchor);
  return {lines:[{part,cells:part.runs?.map(r=>({from:r.from,to:r.to,text:r.text}))??[]}]};
}
function header(m,value){
  const field=furnitureDraft(m);
  assert.ok(field);
  return field.apply({...field.values,headerEnabled:true,'header-left':value});
}

test('Heading sizes follow the title declarations of the document class',()=>{
  for(const [command,cls,pt] of [['part','article',20.74],['part','report',24.88],['chapter','book',24.88],['subparagraph','article',10]]){
    const m=manuscript('\\'+command+'{Foo}','',cls);
    assert.equal(state(m).fontSize,pt+'pt');
    const old=m.source;
    check(m,fontSizeEdit(m,'16pt'));
    assert.equal(check(m,fontSizeEdit(m,state(m).defaultFontSize)),old);
  }
});

test('Restoring the footnote size uses the note font rather than body text',()=>{
  const m=manuscript(tex`Body\footnote[2]{Foo} end.`);
  const old=m.source;
  assert.equal(state(m).defaultFontSize,'8pt');
  check(m,fontSizeEdit(m,'10pt'));
  assert.equal(check(m,fontSizeEdit(m,'8pt')),old);
});

test('Text scripts report the effective script size and allow a body-sized override',()=>{
  for(const name of ['textsuperscript','textsubscript']){
    const m=manuscript('A\\'+name+'{Foo}B');
    assert.equal(state(m).fontSize,'7pt');
    const old=m.source;
    check(m,fontSizeEdit(m,'10pt'));
    assert.equal(state(m).fontSize,'10pt');
    assert.equal(check(m,fontSizeEdit(m,'7pt')),old);
  }
});

test('Reopening a declaration after a partial style edit keeps the following word separator',()=>{
  for(const [decl,edit] of [['large',m=>fontSizeEdit(m,'14pt')],['bfseries',clearStyle]]){
    for(const sep of [' ','\r\n']){
      const m=manuscript('{\\'+decl+' Foo'+sep+'bar}');
      const next=check(m,edit(m));
      assert.equal(m.doc.blocks[0].runs.map(r=>r.text).join(''),'Foo bar');
      if(sep==='\r\n')assert.ok(next.includes(sep));
      assert.equal(next.slice(...bounds(m.selection)),'Foo');
    }
  }
});

test('Partial style clearing never duplicates the width of a fixed or scaled box',()=>{
  for(const box of [tex`\makebox[3em]`,tex`\resizebox{3em}{!}`]){
    const m=manuscript('A'+box+'{leftFooRight}B',tex`\usepackage{graphicx}`);
    assert.equal(clearStyle(m),undefined);
    select(m,'leftFooRight');
    assert.ok(check(m,clearStyle(m)).includes('AleftFooRightB'));
  }
});

test('One size can cover complete differently styled words without dropping their formatting',()=>{
  const m=manuscript(tex`\textbf{{\small Foo}} and \emph{{\large Bar}}`);
  m.selection={head:m.source.indexOf('Foo'),anchor:m.source.indexOf('Bar')+3};
  assert.equal(state(m).canSetFontSize,true);
  const next=check(m,fontSizeEdit(m,'16pt'));
  assert.ok(next.includes(tex`\textbf{Foo} and \emph{Bar}`));
  assert.ok(m.selection.anchor>m.selection.head);
  assert.equal(state(m).fontSize,'16pt');
  assert.equal((next.match(/\\fontsize/g)??[]).length,1);
});

test('An equation key edit preserves intervening comments and line endings',()=>{
  const m=manuscript('\\begin{equation}Foo\\label % provenance\r\n {eq:old}\\end{equation}');
  const expected=m.source.replace('eq:old','eq:new');
  assert.equal(check(m,fieldDraft(m,'equationLabel').apply('eq:new')),expected);
});

test('Commented numbering commands do not block an equation label',()=>{
  const m=manuscript('\\begin{equation}Foo % \\tag{ignored}\n\\end{equation}');
  const field=fieldDraft(m,'equationLabel');
  assert.ok(field);
  const s=check(m,field.apply('eq:active'));
  assert.ok(s.includes(tex`\label{eq:active}Foo % \tag{ignored}`));
});

test('Subparagraph short titles round trip through the ribbon',()=>{
  const m=manuscript(tex`\subparagraph{Foo}`);
  const field=fieldDraft(m,'short');
  assert.ok(field);
  assert.ok(check(m,field.apply('Brief')).includes(tex`\subparagraph[Brief]{Foo}`));
  assert.equal(fieldDraft(m,'short').initial,'Brief');
});

test('Preloading fancyhdr leaves an undecorated article available to the header editor',()=>{
  const m=manuscript('Foo',tex`\usepackage{fancyhdr}`);
  const next=check(m,header(m,'Letter'));
  assert.equal(next.match(/\\usepackage\{fancyhdr\}/g).length,1);
  assert.equal(furnitureDraft(m).values['header-left'],'Letter');
});

test('Examples in comments or dormant macro definitions do not own page furniture',()=>{
  for(const pre of [tex`% \fancyhead[L]{\textbf{Sample}}`,tex`\newcommand{\example}{\fancyhead[R]{\itshape Sample}}`]){
    const m=manuscript('Foo',pre);
    assert.ok(check(m,header(m,'Active')).includes(pre));
  }
});

test('Changing header text cannot replace hand-built rule definitions',()=>{
  for(const custom of [tex`\renewcommand{\headrule}{\hrule height 2pt}`,tex`\renewcommand{\headrulewidth}{\mywidth}`]){
    const m=manuscript('Foo',tex`\usepackage{fancyhdr}\pagestyle{fancy}\fancyhf{}\lhead{X}`+custom);
    assert.equal(furnitureDraft(m),undefined);
  }
});

test('An active body pagestyle cannot silently override a global header edit',()=>{
  assert.equal(furnitureDraft(manuscript(tex`\pagestyle{empty}Foo`)),undefined);
  assert.ok(furnitureDraft(manuscript(tex`\thispagestyle{empty}Foo`)));
});

test('An optional href target is edited in place without nesting another hyperlink',()=>{
  const m=manuscript(tex`A \href[page=2]{file%20name.pdf}{Foo} B`,tex`\usepackage{hyperref}`);
  const old=m.source;
  const draft=insertDraft('link',m,paper(m));
  assert.equal(draft.url,'file%20name.pdf');
  const next=check(m,draft.apply({url:'another.pdf',label:'Foo'}));
  assert.equal(next,old.replace('file%20name.pdf','another.pdf'));
});

test('Unlinking next to a non-ASCII letter preserves a complete control word',()=>{
  const m=manuscript(tex`\href{url}{\TeX}é Foo`,tex`\usepackage{hyperref}`);
  select(m,tex`\TeX`);
  const draft=insertDraft('unlink',m,paper(m));
  assert.ok(check(m,draft.apply()).includes(tex`\TeX{}é Foo`));
});

test('Incremental code and header changes never send an isolated surrogate',()=>{
  const m=manuscript('\\begin{verbatim}\nFoo 😀\n\\end{verbatim}');
  const op=insertDraft('codeBlock',m,paper(m)).apply({code:'Foo 😃'});
  assert.ok(op.edits[0].insert.isWellFormed());
  assert.ok(check(m,op).includes('Foo 😃'));
  const h=manuscript('Foo');
  check(h,header(h,'Page 😀'));
  const replace=header(h,'Page 😃');
  assert.ok(replace.edits[0].insert.isWellFormed());
  assert.ok(check(h,replace).includes('Page 😃'));
});

test('The margin slider does not rewrite an unrelated geometry macro',()=>{
  const m=manuscript('Foo',tex`\newcommand{\geometry}[1]{}\geometry{margin=25mm}`);
  assert.deepEqual(pageSettings(m).edits({margin:31}),[]);
});

test('The pass option on geometry cannot report unapplied changes as committed',()=>{
  for(const pre of [tex`\usepackage[pass,margin=28mm]{geometry}`,tex`\usepackage{geometry}\geometry{pass,margin=28mm}`]){
    const m=manuscript('Foo',pre);
    assert.deepEqual(pageSettings(m).edits({margin:31}),[]);
    assert.equal(pageEdit(m,{field:'left',value:'31mm'}),undefined);
  }
  const active=manuscript('Foo',tex`\usepackage[pass=false,margin=28mm]{geometry}`);
  assert.ok(pageEdit(active,{field:'left',value:'31mm'}));
});

test('The first margin edit preserves the three untouched class margins',()=>{
  for(const xe of [false,true]){
    const m=manuscript('Foo','','article',xe);
    const before=pageControls(m);
    check(m,pageEdit(m,{field:'left',value:'25mm'}));
    const after=pageControls(m);
    assert.equal(after.left,'25mm');
    for(const k of ['top','right','bottom'])assert.equal(after[k],before[k]);
  }
});

test('A standard paper change is validated against its new physical width',()=>{
  const m=manuscript('Foo',tex`\usepackage[paperwidth=360mm,paperheight=260mm,left=80mm,right=80mm,top=12mm,bottom=12mm]{geometry}`);
  assert.equal(pageEdit(m,{field:'paper',value:'a5'}),undefined);
  assert.ok(pageEdit(m,{field:'paper',value:'a4'}));
});

test('Two columns must retain positive text widths after changing the gutter',()=>{
  const geometry=tex`\usepackage[paperwidth=30mm,paperheight=70mm,margin=10mm]{geometry}`;
  const m=manuscript('Foo',geometry);
  check(m,pageEdit(m,{field:'columns',value:'2'}));
  assert.equal(pageEdit(m,{field:'columnsep',value:'45'}),undefined);
  assert.ok(pageEdit(m,{field:'columnsep',value:'12'}));
  const wide=manuscript('Foo',geometry+tex`\setlength{\columnsep}{45pt}`);
  assert.equal(pageEdit(wide,{field:'columns',value:'2'}),undefined);
});

test('Paragraph controls cannot escape from a nested footnote to the parent paragraph',()=>{
  const m=manuscript(tex`Outer\footnote{Foo} text.`);
  assert.equal(paragraphStyle(m,'center'),undefined);
  assert.equal(proseCommandEdit(m,'indent'),undefined);
  assert.equal(columnsEdit(m,{count:2}),undefined);
  assert.equal(theoremEdit(m,'proof'),undefined);
  m.selection=caret(m.selection.head);
  assert.equal(horizontalRule(m),undefined);
});

test('Unlinking after a compact item command leaves only the literal word',()=>{
  const m=manuscript(tex`\begin{itemize}\item\href{url}{Foo}\end{itemize}`,tex`\usepackage{hyperref}`);
  const s=check(m,insertDraft('unlink',m,paper(m)).apply());
  assert.ok(s.includes(tex`\item Foo`));
  assert.deepEqual(m.doc.blocks[0].items[0].runs.map(r=>r.text),['Foo']);
});

test('Repeated title insertion cannot invalidate the existing metadata editor',()=>{
  const m=manuscript(tex`\maketitle Foo`,tex`\title{First}`);
  assert.equal(fieldDraft(m,'title').initial,'First');
  m.selection=caret(m.selection.head);
  assert.equal(proseCommandEdit(m,'maketitle'),undefined);
  const comment=manuscript('Foo',tex`\title{First} % \maketitle`);
  comment.selection=caret(comment.selection.head);
  assert.ok(proseCommandEdit(comment,'maketitle'));
});

test('Deferred spacing changes cannot overwrite a slider edit at begin document',()=>{
  for(const hook of [tex`\AtBeginDocument{\linespread{1.6}\selectfont}`,
    tex`\AddToHook{begindocument}{\setstretch{1.6}}`]){
    const m=manuscript('Foo',tex`\usepackage{setspace}`+hook);
    assert.deepEqual(pageSettings(m).edits({spacing:1.3}),[]);
  }
  const m=manuscript('Foo',tex`\AtBeginDocument{\normalfont}`);
  assert.equal(pageSettings(m).edits({spacing:1.3}).length,1);
});

test('An entire alignment environment uses one wrapper across all selected paragraphs',()=>{
  const m=manuscript('Before\n\n\\begin{center}Foo\n\nBar\\end{center}\n\nAfter');
  select(m,'Foo\n\nBar');
  const next=check(m,paragraphStyle(m,'flushright'));
  assert.doesNotMatch(next,/\\begin\{center\}/);
  assert.equal(next.match(/\\begin\{flushright\}/g).length,1);
  assert.equal(next.slice(...bounds(m.selection)),'Foo\n\nBar');
  assert.equal(check(m,paragraphStyle(m,'justify')).includes('Before\n\nFoo\n\nBar\n\nAfter'),true);
});
