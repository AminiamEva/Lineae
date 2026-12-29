import assert from 'node:assert/strict';
import {textChange} from '../apps/web/folio/operations.mjs';
import {captionField,tableBorders,columnsEdit,columnBreak,theoremEdit} from '../apps/web/folio/ribbon-edits.mjs';
import {test} from 'node:test';
import {folioControl} from '../apps/web/src/ui/folio-ribbon.mjs';
import {proseCommandEdit} from '../apps/web/folio/commands.mjs';
import {Manuscript,caret} from '../apps/web/folio/model.mjs';

const control=(group,sourceAction,state)=>folioControl(group,{dataset:{sourceAction}},{},state);

test('page commands use the paper selection and a single reversible TeX edit',()=>{
  for(const key of ['newpage','appendix']){
    const state={kind:'paragraph',hasSelection:false};
    for(const blocked of [{hasSelection:true},{kind:'table'},{math:true}])
      assert.ok(control('insert',key,{...state,...blocked}).disabled);
    const command=control('insert',key,state);
    assert.equal(command.disabled,false);
    const source='Before\r\n\r\nAfter';
    const m=new Manuscript(source);
    m.selection=caret(6);
    const op=proseCommandEdit(m,command.key);
    m.apply(op.edits,op.next);
    assert.ok(m.source.includes('\\'+key+'\r\n'));
    assert.equal(m.source.slice(m.selection.head,m.selection.head+8),'\\strut{}');
    const edited=m.source;
    m.history();
    assert.equal(m.source,source);
    assert.deepEqual(m.selection,caret(6));
    m.history(true);
    assert.equal(m.source,edited);
  }
});

test('Beta table rules preserve the selected cell, comments, modifiers and line endings',()=>{
  const source='\\documentclass{article}\r\n\\begin{document}\r\n'+
    '\\begin{tabular}{lr}\r\n% note\r\nA & B \\\\\r\nC & D\\end{tabular}\r\n\\end{document}';
  const m=new Manuscript(source);
  m.selection={anchor:source.indexOf('D\\')+1,head:source.indexOf('D\\')};
  const before=m.selection;
  for(const [mode,columns,count] of [['grid','|l|r|',3],['outer','|lr|',2],['horizontal','lr',3],['none','lr',0]]){
    const op=tableBorders(m,mode);
    m.apply(op.edits,op.next);
    assert.equal(m.doc.blocks[0].columns,columns);
    assert.equal(m.doc.blocks[0].rules.filter(Boolean).length,count);
    assert.ok(m.source.includes('% note\r\nA & B '));
    assert.equal(m.source.slice(m.selection.head,m.selection.anchor),'D');
    assert.doesNotMatch(m.source,/(?<!\r)\n/);
  }
  const book=tableBorders(m,'booktabs');
  m.apply(book.edits,book.next);
  assert.deepEqual(m.doc.blocks[0].rules,['toprule','midrule','bottomrule']);
  assert.equal(m.source.match(/\\usepackage\{booktabs\}/g).length,1);
  const final=m.source;
  for(let i=0;i<5;i++)m.history();
  assert.equal(m.source,source);
  assert.deepEqual(m.selection,before);
  for(let i=0;i<5;i++)m.history(true);
  assert.equal(m.source,final);
  const modified=new Manuscript(source.replace('{lr}','{>{\\bfseries}lr}'));
  modified.selection=caret(modified.source.indexOf('A &'));
  const op=tableBorders(modified,'grid');
  modified.apply(op.edits,op.next);
  assert.equal(modified.doc.blocks[0].columns,'|>{\\bfseries}l|r|');
});

test('partial rules and nontrivial intercolumn material cannot be silently erased',()=>{
  for(const [spec,before] of [['lr','\\cline{1-2}'],['l||r',''],['l@{}r',''],['lr','\\hline\\hline']]){
    const m=new Manuscript('\\begin{tabular}{'+spec+'}'+before+' A&B\\\\\\end{tabular}');
    m.selection=caret(m.source.indexOf('A&B'));
    assert.equal(tableBorders(m,'grid'),undefined);
  }
});

test('caption and label preserve cell position, escaped text and the enclosing document',()=>{
  const src='Before\n\n\\begin{tabular}{ll}A&B\\\\\\end{tabular}\n\nAfter';
  const m=new Manuscript(src);
  m.selection=caret(src.indexOf('A&B'));
  const field=key=>captionField(m,m.doc.blocks[1],key);
  assert.equal(field('tableLabel'),undefined);
  for(const [key,value] of [['tableCaption','A & B'],['tableLabel','tab:abc'],['tableCaption','Revised']]){
    const op=field(key).apply(value);
    m.apply(op.edits,op.next);
    assert.equal(field(key).value,value);
    assert.equal(m.source[m.selection.head],'A');
  }
  assert.ok(m.source.includes('\\caption{Revised}\\label{tab:abc}'));
  assert.equal(field('tableCaption').apply(''),undefined);
  assert.equal(field('tableLabel').apply('bad key'),undefined);
  for(let i=0;i<3;i++)m.history();
  assert.equal(m.source,src);
});

test('balanced and unbalanced sections keep the selection and unwrap without dropping comments',()=>{
  const src='\\documentclass{article}\r\n\\begin{document}\r\nAlpha $x$.\r\n\r\n% note\r\nBeta.\r\n\\end{document}';
  const m=new Manuscript(src);
  const start=src.indexOf('Alpha'),end=src.indexOf('Beta.')+4;
  m.selection={anchor:end,head:start};
  const apply=op=>{assert.ok(op);m.apply(op.edits,op.next);};
  apply(columnsEdit(m,{count:2}));
  assert.ok(m.source.includes('\\usepackage{multicol}\r\n'));
  assert.equal(m.source.slice(m.selection.head,m.selection.anchor),src.slice(start,end));
  apply(columnsEdit(m,{count:3,starred:true}));
  assert.ok(m.source.includes('\\begin{multicols*}{3}'));
  assert.equal(m.source.slice(m.selection.head,m.selection.anchor),src.slice(start,end));
  assert.equal(columnBreak(m),undefined);
  m.selection=caret(m.source.indexOf('Beta')+2);
  apply(columnBreak(m));
  assert.ok(m.source.includes('Be\r\n\r\n\\columnbreak\r\n\r\nta'));
  assert.equal(m.source.slice(m.selection.head,m.selection.head+2),'ta');
  apply(columnsEdit(m,{count:1}));
  assert.doesNotMatch(m.source,/multicols|columnbreak/);
  assert.ok(m.source.includes('% note\r\nBe'));
  assert.ok(m.source.includes('Alpha $x$.'));
  for(let i=0;i<4;i++)m.history();
  assert.equal(m.source,src);
});

test('column breaks retain writable stops at both ends and reject a protected range',()=>{
  for(const offset of [0,5]){
    const m=new Manuscript('\\begin{multicols}{2}\nAlpha\n\\end{multicols}');
    m.selection=caret(m.source.indexOf('Alpha')+offset);
    const op=columnBreak(m);
    m.apply(op.edits,op.next);
    const type=textChange(m,null,'Z');
    m.apply(type.edits,type.next);
    assert.ok(m.source.includes('\\columnbreak\n\nZ'+(offset?'':'Alpha')));
  }
  for(const source of ['Alpha','\\begin{multicols}{2}[Title]\nAlpha\n\\end{multicols}']){
    const m=new Manuscript(source);
    m.selection=caret(source.indexOf('Alpha'));
    assert.equal(columnsEdit(m,{count:1}),undefined);
  }
});

test('layout controls send only primitive options and guard a pending section',()=>{
  const option=value=>({dataset:{},value});
  const refs={layoutLocalColumns:option('3'),balanceColumns:{dataset:{},checked:false},
    insertColumnsButton:option(''),breakColumn:option('')};
  const state={kind:'paragraph',columnsReady:true};
  const get=(control,extra)=>folioControl('layout',control,refs,{...state,...extra});
  assert.deepEqual(get(refs.insertColumnsButton),{key:'columns',disabled:false,value:{count:3,starred:true}});
  assert.equal(get(refs.layoutLocalColumns).key,'localOption');
  assert.ok(get(refs.breakColumn).disabled);
  assert.equal(get(refs.breakColumn,{inColumns:true}).disabled,false);
  assert.ok(get(refs.insertColumnsButton,{columnsReady:false}).disabled);
});

test('theorem commands preserve the original paragraph and declaration owner',()=>{
  const source='\\documentclass{article}\r\n\\begin{document}\r\nClaim $x$.\r\n\\end{document}';
  for(const kind of ['theorem','proof','definition','lemma']){
    const m=new Manuscript(source);
    const selection=m.selection=caret(source.indexOf('Claim')+1);
    const op=theoremEdit(m,kind);
    m.apply(op.edits,op.next);
    assert.ok(m.source.includes('\\begin{'+kind+'}\r\nClaim $x$.\r\n\\end{'+kind+'}'));
    assert.equal(m.source[m.selection.head],'l');
    assert.ok(m.source.includes(kind==='proof'?'\\usepackage{amsthm}':'\\newtheorem{'+kind+'}'));
    m.history();
    assert.equal(m.source,source);
    assert.deepEqual(m.selection,selection);
  }
  for(const def of ['\\newenvironment{theorem}{}{}','\\newcommand{\\theorem}{Title}']){
    const m=new Manuscript(source.replace('\\begin{document}',def+'\r\n\\begin{document}'));
    m.selection=caret(m.source.indexOf('Claim'));
    assert.equal(theoremEdit(m,'theorem'),undefined);
  }
  const m=new Manuscript(source.replace('\\begin{document}','\\newtheorem{theorem}{Claim}\r\n\\begin{document}'));
  m.selection=caret(m.source.indexOf('Claim $'));
  const op=theoremEdit(m,'theorem');
  m.apply(op.edits,op.next);
  assert.equal(m.source.match(/\\newtheorem/g).length,1);
});
