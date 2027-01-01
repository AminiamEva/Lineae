import test from 'node:test';
import assert from 'node:assert/strict';
import {Manuscript,caret} from '../apps/web/folio/model.mjs';
import {commandOptions,includeEdit} from '../apps/web/folio/command-options.mjs';
import {indexEdit,availableProseCommands,proseCommandEdit,runProseCommand} from '../apps/web/folio/commands.mjs';
import {homeListEdit,listMarker} from '../apps/web/folio/lists.mjs';
import {tableSettings,tableSettingEdit} from '../apps/web/folio/table-settings.mjs';
import {tableContinuation,tableContinuationEdit} from '../apps/web/folio/table-continuation.mjs';
import {projectProfile} from '../apps/web/folio/parse.mjs';
import {fieldDraft} from '../apps/web/folio/ribbon-fields.mjs';
import {insertDraft} from '../apps/web/folio/insert-dialog.mjs';

const document=(body,pre='',cls='article')=>{
  const s='\\documentclass{'+cls+'}\r\n'+pre+'\\begin{document}\r\n'+body+'\r\n\\end{document}';
  const m=new Manuscript(s,{xe:true});
  m.selection=caret(m.doc.blocks[0].bodyFrom??m.doc.blocks[0].from);
  return m;
};
function apply(m,op){
  const {source,selection}=m;
  assert.ok(op?.edits.length);
  assert.ok(m.apply(op.edits,op.next));
  const after=m.source;
  assert.ok(m.history());
  assert.equal(m.source,source);
  assert.deepEqual(m.selection,selection);
  assert.ok(m.history(true));
  assert.equal(m.source,after);
}

test('Document completion routes menu entries to existing editor actions',()=>{
  const m=document('Hello');
  const available=availableProseCommands({m});
  const expected={title:['ribbonField','title'],description:['ribbonField','desc'],outline:['ribbonField','outline'],
    theorem:['theorem'],proof:['proof'],multicols:['columns',{count:2,starred:false}]};
  for(const [name,args] of Object.entries(expected)){
    assert.ok(available.includes(name));
    assert.deepEqual(runProseCommand(name,{m,action:(...a)=>a}),args);
  }
  assert.ok(!available.includes('frontmatter'));
  const book=availableProseCommands({m:document('Hello','','book'),shadowed:new Set(['theorem','tableofcontents'])});
  assert.ok(book.includes('frontmatter')&&!book.includes('theorem')&&!book.includes('toc'));
});

test('Heading labels attach after the title and preserve existing key trivia inside or outside the heading',()=>{
  for(const body of ['\\section[Short]{Hello}','\\section{Hello\\label{one}}',
    '\\section{Hello} % keep\r\n\\label % keep\r\n {one}']){
    const m=document(body+'\r\nBody');
    m.selection=caret(m.source.indexOf('Hello')+2);
    assert.deepEqual(runProseCommand('label',{m,action:(...args)=>args}),['ribbonField','headingLabel']);
    const draft=fieldDraft(m,'headingLabel');
    assert.equal(draft?.initial,body.includes('one')?'one':'');
    const before=m.source;
    apply(m,draft.apply('sec:2'));
    assert.equal(m.source,body.includes('one')?before.replace('{one}','{sec:2}'):before.replace(body,body+'\\label{sec:2}'));
    assert.equal(m.selection.head,m.source.indexOf('Hello')+2);
  }
});

test('Heading label edits reject ambiguous and duplicate targets',()=>{
  const m=document('\\section{Title}\\label{sec:x}\r\nText\\label{sec:y}');
  assert.equal(fieldDraft(m,'headingLabel').apply('sec:y'),undefined);
  assert.equal(fieldDraft(document('\\section{Title\\label{a}}\\label{b}'),'headingLabel'),undefined);
  assert.equal(fieldDraft(document('\\section{Title\\textbf{\\label{z}Bold}}'),'headingLabel'),undefined);
});

test('A TOC toggle affects only the marker at the current location',()=>{
  const m=document('Text');
  apply(m,proseCommandEdit(m,'toc'));
  assert.ok(m.source.includes('\\tableofcontents'));
  apply(m,proseCommandEdit(m,'toc'));
  assert.ok(!m.source.includes('\\tableofcontents'));
  const n=document('Text\r\n\r\n\\tableofcontents\r\n\r\nOther');
  apply(n,proseCommandEdit(n,'toc'));
  assert.equal(n.source.match(/\\tableofcontents/g).length,2);
});

test('Code edits use the listing provider and preserve options, literal punctuation and mixed line endings',()=>{
  const body='\\begin{lstlisting}[language=Python,caption={Demo}]\r\n# Test\nprint(1)\r\n\\end{lstlisting}';
  const m=document(body,'\\usepackage{listings}\r\n');
  const draft=insertDraft('codeBlock',m,{});
  assert.equal(draft?.code,'# Test\nprint(1)');
  assert.equal(draft.apply({code:'\\end{lstlisting}'}),undefined);
  apply(m,draft.apply({code:'# Test\nprint(2)'}));
  assert.ok(m.source.includes(body.replace('print(1)','print(2)')));
  const orphan=insertDraft('codeBlock',document(body),{});
  assert.ok(!orphan?.editing);
  assert.equal(insertDraft('lstlisting',document('Text'),{}),undefined);
  const text=document('Text','\\usepackage{listings}\r\n');
  apply(text,insertDraft('lstlisting',text,{}).apply({code:'a = 1'}));
  assert.ok(text.source.includes('\\begin{lstlisting}\r\na = 1\r\n\\end{lstlisting}'));
});

test('Library suggestions resolve literal references without leaking sibling documents',async()=>{
  const m=document('\\input{part}\r\n\\bibliography{library}\r\n\\begin{thebibliography}{1}\r\n\\bibitem{here} Local title\r\n\\end{thebibliography}',
    '\\begin{filecontents*}{generated.bib}\r\n@book{local,title={Sample}}\r\n\\end{filecontents*}\r\n');
  const project={path:'demo/main.tex',assets:new Map([
    ['demo/part.tex',new Blob(['\\section{Part}\\label{chapter:1}\r\n% \\label{comment}'])],
    ['demo/other.tex',new Blob(['\\label{unrelated}'])],
    ['demo/library.bib',new Blob(['@article{external,title={Journal}}'])],
    ['demo/unrelated.bib',new Blob(['@article{other,title={Other}}'])],
  ])};
  assert.deepEqual([...(await commandOptions(m,project,'ref')).keys()],['chapter:1']);
  assert.deepEqual([...(await commandOptions(m,project,'cite')).entries()],
    [['local','Sample'],['here','Local title'],['external','Journal']]);
});

test('Input/include use project files and exclude loops, unrelated manuscripts and unsafe spellings',async()=>{
  const m=document('Body');
  const project={path:'main.tex',assets:new Map([
    ['x.tex',new Blob(['\\input{y}'])],['y.tex',new Blob(['\\input{x}'])],
    ['a.tex',new Blob(['\\input{main}'])],['b.tex',new Blob(['\\input{a}'])],
    ['copy.tex',new Blob([m.source])],['../escape.tex',new Blob(['escape'])],
    ['x%y.tex',new Blob(['bad'])],['assets/part.tex',new Blob(['Good'])],
  ])};
  for(const name of ['input','include']){
    assert.ok(availableProseCommands({m,project}).includes(name));
    const choices=await commandOptions(m,project,name);
    const value=name==='input'?'assets/part.tex':'assets/part';
    assert.deepEqual([...choices.keys()],[value]);
    assert.equal(includeEdit(m,name,'b.tex',choices),undefined);
    apply(m,includeEdit(m,name,value,choices));
    assert.ok(m.source.includes('\\'+name+'{'+value+'}\r\n\r\n\\strut{}'));
    assert.ok(m.history());
  }
});

test('Index editing is local to one active static call with literal arguments',()=>{
  const m=document('Before \\index{Topic!Item} after','\\usepackage{makeidx}\r\n\\makeindex\r\n');
  assert.ok(availableProseCommands({m,loaded:new Set(['makeidx'])}).includes('index'));
  const run=m.doc.blocks[0].runs.find(r=>r.type==='raw');
  m.selection={anchor:run.from,head:run.to};
  assert.equal(indexEdit(m,run),'Topic!Item');
  assert.equal(indexEdit(m,run,'Bad\\input'),undefined);
  const before=m.source;
  apply(m,indexEdit(m,run,'Topic!New'));
  assert.equal(m.source,before.replace('Topic!Item','Topic!New'));
  assert.equal(indexEdit(m,run,'Stale'),undefined);
});

test('Home applies all bullet and numeral styles across paragraphs without collapsing a reverse selection',()=>{
  const m=document('One\r\n\r\nTwo','','ctexart');
  m.selection={anchor:m.source.indexOf('Two')+3,head:m.source.indexOf('One')};
  const numbers={decimal:['1.','2.'],'lower-alpha':['a.','b.'],'upper-alpha':['A.','B.'],
    'lower-roman':['i.','ii.'],'upper-roman':['I.','II.'],'cjk-heavenly-stem-bare':['甲','乙'],
    'cjk-ideographic-comma':['一、','二、'],'circled-decimal-bare':['①','②']};
  for(const key of ['bulletStyle','numberStyle','bulletStyle']){
    for(const value of key==='bulletStyle'?['•','◦','▪','–','*']:Object.keys(numbers)){
      apply(m,homeListEdit(m,key,value));
      assert.equal(m.doc.blocks.length,1);
      assert.equal(m.doc.blocks[0].type,'list',m.source);
      assert.deepEqual(m.doc.blocks[0].items.map(listMarker),numbers[value]??[value,value]);
      assert.equal(m.selection.head,m.source.indexOf('One'));
      assert.equal(m.selection.anchor,m.source.indexOf('Two')+3);
      assert.equal(m.source.match(/\\renewcommand/g).length,1);
    }
  }
});
test('Marker changes guard authored labels and load Chinese numerals once for xeCJK',()=>{
  for(const body of [
    '\\begin{enumerate}[label=A]\\item Body\\end{enumerate}',
    '\\begin{enumerate}\\item[Example] Body\\end{enumerate}',
    '\\begin{enumerate}\\item Body\\label{item}\\end{enumerate}',
    '\\begin{enumerate}\\item Body\\begin{itemize}\\item Nested\\end{itemize}\\end{enumerate}',
  ]){
    const m=document(body);
    m.selection=caret(m.source.indexOf('Body'));
    assert.equal(homeListEdit(m,'bulletStyle','•'),undefined);
  }
  const m=document('Body','\\usepackage{xeCJK}\r\n');
  apply(m,homeListEdit(m,'numberStyle','cjk-ideographic-comma'));
  assert.match(m.source,/\\usepackage\{zhnumber\}/);
  assert.doesNotMatch(m.source,/\{ctex\}/);
  assert.equal(m.selection.head,m.source.indexOf('Body'));
});

test('Grid settings are scoped to a single tabular, retain caption and cell selection, and can be reset',()=>{
  const body='\\begin{tabular}{|l|r|}\\hline Alpha & B \\\\ \\hline C & D \\\\ \\hline\\end{tabular}';
  for(const grid of [body,'\\begin{table}\\centering '+body+'\\caption{Cap}\\label{tab:t}\\end{table}']){
    const m=document(grid);
    m.selection={anchor:m.source.indexOf('Alpha')+4,head:m.source.indexOf('Alpha')};
    const expected={borderWidth:'0.4pt',arrayStretch:1,fontSize:'',tableScale:1};
    for(const [name,want] of Object.entries(expected))assert.equal(tableSettings(m)[name],want,m.source);
    for(const [key,value] of [['tableScale',0.7],['arrayStretch',1.4],['fontSize','9pt'],['borderWidth','1pt'],
        ['fontSize','small'],['tableScale',1],['fontSize',''],['arrayStretch',1],['borderWidth','0.4pt']]){
      apply(m,tableSettingEdit(m,key,value));
      expected[key]=value;
      for(const [name,want] of Object.entries(expected))assert.equal(tableSettings(m)[name],want,m.source);
      assert.equal(m.doc.blocks[0].type,'table');
      assert.equal(m.doc.blocks[0].rows.length,2);
      assert.equal(m.source.slice(m.selection.head,m.selection.anchor),'Alph');
      assert.ok(m.source.includes(body));
      assert.equal(m.source.match(/\\usepackage\{graphicx\}/g).length,1);
      assert.equal(m.doc.blocks[0].caption?.runs[0].text,grid===body?undefined:'Cap');
    }
  }
});

test('Table settings reject unrelated groups, incompatible selections and invalid sizes',()=>{
  const grid='\\begin{tabular}{ll}A&B\\end{tabular}';
  for(const source of ['{\\myStyle '+grid+'}','{\\small '+grid+' text}',grid.replaceAll('tabular','tabularx')]){
    const m=document(source);
    m.selection=caret(m.source.indexOf('A&'));
    assert.equal(tableSettings(m),null);
    assert.equal(tableSettingEdit(m,'tableScale',0.4),undefined);
  }
  const m=document(grid);
  m.selection=caret(m.source.indexOf('A&'));
  for(const [key,value] of [['align','left'],['borderWidth','\\foo'],['fontSize','0pt'],['arrayStretch',4],['tableScale',0]]){
    assert.equal(tableSettingEdit(m,key,value),undefined);
  }
  m.selection.head+=2;
  assert.equal(tableSettings(m),null);
});

test('Project chapters inherit CTeX without writing preamble commands in the chapter',async()=>{
  const main=document('\\input{chapter}','','ctexbook');
  const m=new Manuscript('Text',{xe:true,inherited:projectProfile(main.source,true)});
  m.selection=caret(1);
  const project={path:'chapter.tex',entry:{mainFile:'main.tex',source:main.source},
    assets:new Map([['body.tex',new Blob(['Body'])]])};
  const commands=availableProseCommands({m,project});
  assert.ok(commands.includes('input'));
  assert.ok(!commands.includes('include'));
  assert.deepEqual([...(await commandOptions(m,project,'input')).keys()],['body.tex']);
  apply(m,homeListEdit(m,'numberStyle','cjk-ideographic-comma'));
  assert.doesNotMatch(m.source,/\\usepackage/);
  assert.equal(listMarker(m.doc.blocks[0].items[0]),'一、');
});

test('Table setting edits preserve authored baselines and never target a shadowed wrapper',()=>{
  const grid='\\begin{tabular}{ll}A&B\\end{tabular}';
  const m=document('{\\fontsize{9pt}{13pt}\\selectfont '+grid+'}','\\newcommand{\\scalebox}[2]{#1}\r\n');
  m.selection=caret(m.source.indexOf('A&'));
  assert.equal(tableSettingEdit(m,'tableScale',0.7),undefined);
  apply(m,tableSettingEdit(m,'fontSize','10pt'));
  assert.ok(m.source.includes('{\\fontsize{10pt}{13pt}\\selectfont '+grid+'}'));
});

test('Individual grid edges preserve every other slot, first-row styles and source selections',()=>{
  const m=document('\\begin{tabular}{lcr}Alpha & B & C \\\\ X&Y&Z\\\\ E&F&G\\end{tabular}');
  m.selection={anchor:m.source.indexOf('Alpha')+4,head:m.source.indexOf('Alpha')};
  for(const [key,value] of [['topRule',true],['bottomRule',true],['midRuleMode','first'],
      ['leftRule',true],['middleVerticalRule',true],['rightRule',true],['verticalFirstRow',false],
      ['midRuleMode','all'],['middleVerticalRule',false],['verticalFirstRow',true],
      ['topRule',false],['midRuleMode','none'],['rightRule',false],['leftRule',false]]){
    apply(m,tableSettingEdit(m,key,value));
    assert.equal(tableSettings(m)?.[key],value,m.source);
    assert.equal(m.source.slice(m.selection.head,m.selection.anchor),'Alph',m.source);
    assert.equal(m.doc.blocks[0].rows.length,3);
  }
  assert.ok(m.source.includes('\\begin{tabular}{lcr}'));
  assert.doesNotMatch(m.source,/\\multicolumn/);
  assert.equal(m.source.match(/\\hline/g).length,1);
});

test('A booktabs table keeps custom thickness and masks merged or partial rules',()=>{
  const m=document('\\begin{tabular}{lr}\\toprule[1pt]A & B \\\\ \\midrule X&Y\\\\ F&G \\\\ \\bottomrule\\end{tabular}',
    '\\usepackage{booktabs}\r\n');
  m.selection=caret(m.source.indexOf('X&Y'));
  assert.equal(tableSettings(m).topRule,null);
  assert.equal(tableSettingEdit(m,'topRule',false),undefined);
  apply(m,tableSettingEdit(m,'midRuleMode','all'));
  assert.equal(m.source.match(/\\midrule/g).length,2);
  assert.ok(m.source.includes('\\toprule[1pt]'));
  assert.doesNotMatch(m.source,/\\hline/);
  for(const first of ['\\multicolumn{2}{l}{Alpha}','\\multicolumn{1}{r}{Alpha}&B','Alpha&B\\\\\\cline{1-2}X&Y','Alpha&B\\\\\\hhline{--}X&Y']){
    const locked=document('\\begin{tabular}{|l|r|}'+first+'\\\\ C&D\\end{tabular}');
    locked.selection=caret(locked.source.indexOf('C&D'));
    assert.equal(tableSettings(locked).verticalFirstRow,null);
    assert.equal(tableSettingEdit(locked,'rightRule',false),undefined);
  }
});

test('Caption checkbox, empty text and removal are independent, and labels keep their owner',()=>{
  const grid='\\begin{tabular}{lr}A&B\\end{tabular}';
  const m=document('{\\small '+grid+'}');
  m.selection=caret(m.source.indexOf('A&'));
  for(const [key,value] of [['captionEnabled',true],['caption','Header & table'],['caption',''],['captionEnabled',false]]){
    apply(m,tableSettingEdit(m,key,value));
    assert.equal(tableSettings(m)?.[key],value,m.source);
    assert.ok(m.source.includes('{\\small '+grid+'}'));
    assert.equal(m.selection.head,m.source.indexOf('A&'));
  }
  const label=document('\\begin{table}\\caption{Original}\\label{tab:a}'+grid+'\\end{table}');
  label.selection=caret(label.source.indexOf('A&'));
  assert.equal(tableSettings(label).captionEnabled,null);
  assert.equal(tableSettingEdit(label,'captionEnabled',false),undefined);
  apply(label,tableSettingEdit(label,'caption','Changed'));
  assert.ok(label.source.includes('\\caption{Changed}\\label{tab:a}'));
});

test('First row overrides cannot follow a hidden label, and empty header positions survive removal',()=>{
  const grid=content=>'\\begin{tabular}{|l|r|}'+content+'&B\\\\ C&D\\end{tabular}';
  const locked=document(grid('\\label{a}Alpha'));
  locked.selection=caret(locked.source.indexOf('C&'));
  assert.equal(tableSettingEdit(locked,'verticalFirstRow',false),undefined);
  const m=document(grid(''));
  m.selection=caret(m.source.indexOf('&B'));
  const original=m.source;
  apply(m,tableSettingEdit(m,'verticalFirstRow',false));
  assert.equal(m.selection.head,m.doc.blocks[0].rows[0][0].bodyFrom);
  apply(m,tableSettingEdit(m,'verticalFirstRow',true));
  assert.equal(m.source,original);
  assert.equal(m.selection.head,m.source.indexOf('&B'));
});

test('Continue uses one physical header and leaves cell ranges writable across a reversible environment change',()=>{
  const grid='\\begin{tabular}{lr}\\toprule Title&Amount\\\\ % preserve\r\n\\midrule ABC&123\\\\ X&2 \\\\ \\bottomrule\\end{tabular}';
  const m=document(grid,'\\usepackage{booktabs}\r\n');
  m.selection={anchor:m.source.indexOf('ABC')+2,head:m.source.indexOf('ABC')};
  assert.equal(tableContinuation(m),false);
  const before=m.source;
  apply(m,tableContinuationEdit(m,true));
  assert.equal(tableContinuation(m),true);
  assert.equal(m.source.match(/\\endhead/g).length,1);
  assert.equal(m.source.match(/Title/g).length,1);
  assert.equal(m.doc.blocks[0].rows.length,3);
  assert.equal(m.source.slice(m.selection.head,m.selection.anchor),'AB');
  assert.ok(m.doc.blocks[0].fixedGrid);
  assert.equal(tableSettings(m),null);
  apply(m,tableContinuationEdit(m,false));
  assert.equal(m.source,before.replace('\\begin{document}','\\usepackage{longtable}\r\n\\begin{document}'));
  const loaded=m.source;
  m.selection=caret(m.source.indexOf('Title'));
  apply(m,tableContinuationEdit(m));
  assert.equal(m.selection.head,m.source.indexOf('ABC'));
  apply(m,tableContinuationEdit(m));
  assert.equal(m.source,loaded);
});

test('A hand-written one-row endhead is compatible, but other section plans stay protected',()=>{
  const grid='\\begin{tabular}{lr}H&A\\\\ B&C\\end{tabular}';
  const authored=grid.replaceAll('tabular','longtable').replace(' B&C','\\endhead B&C');
  const m=document(authored,'\\usepackage{longtable}\r\n');
  m.selection=caret(m.source.indexOf('B&C'));
  assert.equal(tableContinuation(m),true);
  apply(m,tableContinuationEdit(m,false));
  assert.ok(m.source.includes(grid));
  for(const source of [grid.replace('\\\\ B&C',''),grid.replace('B&C','\\multicolumn{2}{c}{B&C}'),
    'inline '+grid,'\\begin{table}'+grid+'\\end{table}',grid.replace('H&A','H&A\\label{h}'),
    authored.replace('\\endhead','\\endfirsthead A&B\\\\\\endhead'),authored.replace('\\endhead','\\endhead C&D\\\\\\endfoot')]){
    const locked=document(source,'\\usepackage{longtable}\r\n');
    locked.selection=caret(locked.source.indexOf('H&'));
    assert.equal(tableContinuation(locked),null,source);
    assert.equal(tableContinuationEdit(locked),undefined);
  }
  const two=new Manuscript(document(grid).source.replace('{article}','[twocolumn]{article}'),{xe:true});
  two.selection=caret(two.source.indexOf('H&A'));
  assert.equal(tableContinuation(two),null);
});
