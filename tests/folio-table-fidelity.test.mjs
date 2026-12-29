import {pasteCells} from '../apps/web/folio/table-paste.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Manuscript,caret,inside} from '../apps/web/folio/model.mjs';
import {textChange,tableAction} from '../apps/web/folio/operations.mjs';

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
import {tableBorders,captionField} from '../apps/web/folio/ribbon-edits.mjs';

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
