import {xeProbe} from '../apps/web/folio/xe-source.mjs';
import {pasteCells} from '../apps/web/folio/table-paste.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Manuscript,caret,inside} from '../apps/web/folio/model.mjs';
import {textChange,tableAction} from '../apps/web/folio/operations.mjs';

import {tableBorders,captionField} from '../apps/web/folio/ribbon-edits.mjs';

const grid=(body,spec='lr')=>'\\begin{tabular}{'+spec+'}'+body+'\\end{tabular}';
function setup(source,i=0,j=0){
  const m=new Manuscript(source);
  m.selection=caret(m.doc.blocks[0].rows[i][j].bodyFrom);
  return m;
}
function apply(m,op){
  const source=m.source,before=m.selection;
  assert.ok(op);
  assert.ok(m.apply(op.edits,op.next));
  const changed=m.source;
  assert.equal(new Manuscript(changed).doc.blocks[0].type,'table');
  m.history();
  assert.equal(m.source,source);
  assert.deepEqual(m.selection,before);
  m.history(true);
  assert.equal(m.source,changed);
  assert.deepEqual(m.selection,op.next);
  return inside(m.doc,m.selection.head).part;
}

test('deleting a column leaves the empty final one-column row addressable',()=>{
  for(const j of [0,1]){
    const m=setup(grid('A&B\\\\'+(j?' &D':'C& ')),1,j);
    const part=apply(m,tableAction(m,'removeColumn'));
    assert.equal(m.doc.blocks[0].rows.length,2);
    assert.equal(part,m.doc.blocks[0].rows[1][0]);
    apply(m,textChange(m,null,'Z'));
    assert.equal(m.doc.blocks[0].rows[1][0].runs[0].text,'Z');
  }
});

test('a spaced grid keeps interior rules on left, right and clipboard expansion',()=>{
  for(const action of ['columnLeft','column','paste']){
    const m=setup(grid('A&B','| l | r |'));
    apply(m,action==='paste'?pasteCells(m,null,'A\tB\tC'):tableAction(m,action));
    assert.match(m.doc.blocks[0].columns.replace(/\s/g,''),/^\|(?:[lcr]\|){3}$/);
  }
});

test('alignment only changes the base of a decorated text column',()=>{
  const m=setup(grid('A&B','>{\\bfseries} lr'));
  apply(m,tableAction(m,'rightCell'));
  assert.equal(m.doc.blocks[0].columns,'>{\\bfseries} rr');
  assert.equal(tableAction(setup(grid('A&B','>{\\centering\\arraybackslash}lr')),'rightCell'),undefined);
});

test('extending the table keeps a trailing source comment on the authored row',()=>{
  for(const action of ['row','paste']){
    const m=setup(grid('A&B\\\\ % row one\r\n\\bottomrule'));
    const part=apply(m,action==='paste'?pasteCells(m,null,'A\tB\nC\tD'):tableAction(m,action));
    assert.ok(m.source.includes('A&B\\\\ % row one\r\n'));
    assert.equal(part,m.doc.blocks[0].rows[1][action==='paste'?1:0]);
  }
});

test('deleting the first column cannot create a booktabs thickness argument',()=>{
  const m=setup(grid('\\toprule A&[term]\\\\\\bottomrule'));
  apply(m,tableAction(m,'removeColumn'));
  assert.ok(m.source.includes('\\toprule \\lbrack{}term]'));
});

test('border presets do not turn bracketed content into row height or rule width',()=>{
  for(const mode of ['outer','none','booktabs']){
    const m=setup('\\documentclass{article}\n\\begin{document}\n'+grid('[title]&B\\\\\\hline [term]&D')+'\n\\end{document}');
    const part=apply(m,tableBorders(m,mode));
    assert.equal(m.selection.head,part.bodyFrom);
    assert.ok(m.source.includes('\\lbrack{}term]'));
    if(mode==='booktabs')assert.ok(m.source.includes('\\lbrack{}title]'));
    assert.equal(m.doc.blocks[0].rows[1][0].runs.map(r=>r.text).join(''),'[term]');
  }
});

test('an earlier paragraph edit moves the insertion point after the row comment',()=>{
  const m=new Manuscript('Before\n\n'+grid('A&B\\\\ % note\nC&D'));
  m.selection=caret(2);
  const edit=textChange(m,null,'new');
  m.apply(edit.edits,edit.next);
  m.selection=caret(m.doc.blocks[1].rows[0][0].bodyFrom);
  const op=tableAction(m,'row');
  m.apply(op.edits,op.next);
  assert.ok(m.source.includes('A&B\\\\ % note\n &  \\\\'));
});

const float=(caption,body='A&B')=>'\\begin{table}'+grid(body)+caption+'\\end{table}';
const field=(m,key='tableLabel')=>captionField(m,m.doc.blocks[0],key);

test('a commented label is not a live anchor on a caption',()=>{
  const comment='% \\label{ghost}\r\n';
  const m=setup(float('\\caption{Title}'+comment));
  assert.equal(field(m)?.value,'');
  apply(m,field(m,'tableCaption').apply(''));
  assert.equal(m.source,float(comment));
});

test('rename only the real label key across intervening trivia',()=>{
  const source=float('\\caption{Title}% note\r\n  \\label {tab:one}');
  const m=setup(source);
  assert.equal(field(m)?.value,'tab:one');
  apply(m,field(m).apply('tab:next'));
  assert.equal(m.source,source.replace('tab:one','tab:next'));
  assert.equal(m.source[m.selection.head],'A');
});

test('reject duplicate table label keys in the same document',()=>{
  const m=setup(float('\\caption{Title}')+'\n\n'+float('\\caption{Other}\\label{used}'));
  assert.equal(field(m).apply('used'),undefined);
  assert.ok(field(m).apply('fresh'));
  const tagged=setup(float('\\caption{Title}')+'\n\n\\[x\\tag{A}\\label{used}\\]');
  assert.equal(field(tagged).apply('used'),undefined);
});

test('editing a padded plain caption preserves its whitespace and adjacent label',()=>{
  const source=float('\\caption{  Example  }\\label{tab:one}');
  const m=setup(source);
  assert.equal(field(m,'tableCaption')?.value,'Example');
  apply(m,field(m,'tableCaption').apply('A & B'));
  assert.equal(m.source,source.replace('Example','A \\& B'));
  for(const text of ['\\textbf{X}','X% keep\n','X\\label{keep}'])
    assert.equal(field(setup(float('\\caption{'+text+'}')),'tableCaption'),undefined);
});

test('border presets cannot rewrite a merged grid behind the fixed-grid guard',()=>{
  const m=new Manuscript(grid('\\multicolumn{2}{c}{AB}\\\\C&D'),{xe:true});
  m.selection=caret(m.doc.blocks[0].rows[1][0].bodyFrom);
  assert.equal(tableBorders(m,'grid'),undefined);
});

test('pasting a copied empty last row into a single column lands in the blank cell',()=>{
  const m=setup(grid('A','l'));
  const part=apply(m,pasteCells(m,null,'B\n',[['B'],['']]));
  assert.equal(part,m.doc.blocks[0].rows[1][0]);
  apply(m,textChange(m,null,'C'));
  assert.equal(m.doc.blocks[0].rows[1][0].runs[0].text,'C');
});

test('booktabs rule widths belong to the divider, not editable table text',()=>{
  const source=grid('\\toprule[2pt]A&B\\\\\\midrule[.4pt]C&D\\\\\\bottomrule[1pt]');
  const m=setup(source);
  assert.deepEqual(m.doc.blocks[0].rules,['toprule','midrule','bottomrule']);
  assert.equal(tableBorders(m,'none'),undefined);
  apply(m,pasteCells(m,null,'X\tY\nZ\tW'));
  assert.equal(m.source,source.replace('A&B','X&Y').replace('C&D','Z&W'));
});

test('starred row breaks and their extra height never enter the next cell',()=>{
  for(const end of ['\\\\*','\\\\ *[2pt]','\\tabularnewline*[1pt]']){
    const m=setup(grid('A&B'+end+'C&D'),1);
    assert.equal(m.source[m.selection.head],'C');
    apply(m,pasteCells(m,null,'Z\tW'));
    assert.equal(m.source,grid('A&B'+end+'Z&W'));
  }
});

test('literal leading asterisks survive paste and removing their preceding column or rule',()=>{
  for(const [body,action] of [['A&B\\\\C&D','paste'],['A&B\\\\C&*D','removeColumn'],['A&B\\\\\\hline *D&X','none']]){
    const m=setup(grid(body),1);
    apply(m,action==='paste'?pasteCells(m,null,'*D\tX'):action==='none'?tableBorders(m,'none'):tableAction(m,action));
    assert.ok(m.source.includes('{*}D'));
    assert.equal(m.doc.blocks[0].rows[1][0].runs.map(r=>r.text).join(''),'*D');
  }
});

test('a star typed at the first cell or exposed by deletion remains literal',()=>{
  for(const prefix of ['A&B\\\\','A&B\\\\ % note\r\n ','A&B\\tabularnewline ']){
    for(const deleting of [false,true]){
      const m=setup(grid(prefix+(deleting?'X*':'')+'C&D'),1);
      const part=m.doc.blocks[0].rows[1][0],from=part.bodyFrom;
      const layout={lines:[{part,cells:[{from,to:from+1,text:'X'}]}]};
      if(deleting)m.selection={anchor:from,head:from+1};
      const edited=apply(m,textChange(m,layout,deleting?'':'*'));
      assert.equal(m.source,grid(prefix+'{*}C&D'));
      assert.equal(edited.runs.map(r=>r.text).join(''),'*C');
      assert.equal(m.selection.head,from+(deleting?0:3));
    }
  }
  const m=setup(grid('A&B\\\\C&D'),1,1);
  apply(m,textChange(m,null,'*'));
  assert.equal(m.source,grid('A&B\\\\C&*D'));
});

test('unwrapping a multiline cell preserves both retained and newly exposed stars',()=>{
  for(const retain of [true,false]){
    const m=setup(grid('A&B\\\\C&D'),1);
    const body=retain?'*First\nNext':'First\n*Next';
    apply(m,pasteCells(m,null,'"'+body+'"\tZ'));
    const part=m.doc.blocks[0].rows[1][0],br=part.runs.find(r=>r.text==='\n');
    m.selection={anchor:retain?br.from:part.bodyFrom,head:br.to};
    apply(m,textChange(m,{lines:[{part,cells:part.runs}]},''));
    assert.equal(m.source,grid('A&B\\\\{*}'+(retain?'First':'')+'Next&Z'));
  }
});

test('removing a compact rule before a literal star keeps that star visible',()=>{
  for(const action of ['hline','none']){
    const m=setup(grid('A\\\\\\hline*B','l'));
    apply(m,action==='none'?tableBorders(m,'none'):tableAction(m,'hline'));
    assert.equal(m.source,grid('A\\\\{*}B','l'));
    assert.equal(m.doc.blocks[0].rows[1][0].runs.map(r=>r.text).join(''),'*B');
  }
});

test('only one star belongs to a row ending even if the command scanner already consumed it',()=>{
  for(const end of ['\\\\**','\\\\* *','\\\\ * *','\\tabularnewline**']){
    const m=setup(grid('A'+end+'B','l'),1);
    assert.equal(m.doc.blocks[0].rows[1][0].runs.map(r=>r.text).join(''),'*B');
  }
});

test('Xe starts horizontal mode before observing paragraph columns, without touching natural columns',()=>{
  const body='\\begin{tabularx}{.7\\linewidth}{l>{\\raggedright\\arraybackslash}X}A&B\\\\C&D\\end{tabularx}';
  const source='\\documentclass{article}\n\\usepackage{tabularx}\n\\begin{document}'+body+'\\end{document}';
  for(const spec of ['X','p{3cm}']){
    const probe=xeProbe(source.replace('}X}', '}'+spec+'}'));
    assert.equal((probe.match(/\\leavevmode\\special\{pdf:content \/Lnx\d+A/g)??[]).length,2);
    assert.ok(probe.includes('&\\leavevmode\\special{pdf:content /Lnx1A'));
    assert.ok(probe.includes('&\\leavevmode\\special{pdf:content /Lnx3A'));
  }
});
