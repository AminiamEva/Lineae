import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Manuscript,caret,inside} from '../apps/web/folio/model.mjs';
import {textChange,cellMove,tableAction} from '../apps/web/folio/operations.mjs';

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
test('a pasted rectangle preserves surrounding spacing, comments and control words',()=>{
  const body='\\toprule &a \\\\% note\r\n\\midrule &b \\\\ \\bottomrule';
  const m=setup(grid(body));
  const part=apply(m,textChange(m,null,'A\t2\r\nC\t4\r\n'));
  assert.equal(m.source,grid('\\toprule A &2 \\\\% note\r\n\\midrule C &4 \\\\ \\bottomrule'));
  assert.equal(m.selection.head,part.bodyTo);
});
test('adjacent empty cells can grow from a compact row with no final row terminator',()=>{
  const m=setup(grid('&'),0,1);
  const part=apply(m,textChange(m,null,'A\tB\nC\tD\nE\tF'));
  const {rows,columns}=m.doc.blocks[0];
  assert.equal(columns,'lrc');
  assert.deepEqual(rows.map(row=>row.map(c=>m.source.slice(c.bodyFrom,c.bodyTo))),[['','A','B'],['','C','D'],['','E','F']]);
  assert.equal(part,rows[2][2]);
  assert.equal(m.selection.head,part.bodyTo);
});
test('a narrower new row ends at the pasted cell, not the final empty column',()=>{
  const m=setup(grid('a&b&c\\\\','lcr'));
  const part=apply(m,textChange(m,null,'x\ty\nz\tw'));
  assert.equal(part,m.doc.blocks[0].rows[1][1]);
  assert.equal(m.selection.head,part.bodyTo);
});
test('quoted spreadsheet fields retain line breaks, quotes, escaped characters and blank columns',()=>{
  const m=setup(grid('a&b\\\\c&d'));
  apply(m,textChange(m,null,'"one\r\ntwo"\t"say ""yes"""\n# & %\t'));
  const [a,b]=m.doc.blocks[0].rows;
  assert.ok(a[0].stacked);
  assert.equal(a[1].runs.map(r=>r.text).join(''),'say "yes"');
  assert.equal(b[0].runs.map(r=>r.text).join(''),'# & %');
  assert.equal(b[1].runs.length,0);
});
test('an ambiguous paste never overwrites protected cells or applies a partial rectangle',()=>{
  for(const value of ['\\custom{raw}','$x$','left% note\nright']){
    const m=setup(grid('a&b\\\\c&'+value));
    assert.equal(textChange(m,null,'1\t2\n3\t4'),undefined);
    assert.equal(m.undo.length,0);
  }
  const m=setup(grid('a&b'));
  for(const value of ['a\tb\nc','a\t"b','1\t2\n3\t4\t5'])
    assert.equal(textChange(m,null,value),undefined);
});
test('table navigation and edits still target the pasted row',()=>{
  const m=setup(grid('a&b\\\\'));
  apply(m,textChange(m,null,'P\tQ\nR\tS'));
  m.selection=cellMove(m,-1).next;
  assert.equal(m.source.slice(m.selection.anchor,m.selection.head),'R');
  apply(m,tableAction(m,'removeRow'));
  assert.equal(m.doc.blocks[0].rows.length,1);
});

test('paste targets the writable end of an empty or stacked cell, including on new rows',()=>{
  for(const body of ['a&b',' a & b \\\\','&\\\\'])for(const j of [0,1]){
    for(const text of ['X\t','X\tY\nZ\t','X\t"Y\nZ"']){
      const m=setup(grid(body),0,j);
      const part=apply(m,textChange(m,null,text));
      assert.equal(m.selection.head,part.bodyTo);
      assert.equal(m.doc.blocks[0].rows.at(-1)[j+1],part);
    }
  }
});
test('row insertion records the same first writable stop that Tab will revisit',()=>{
  for(const action of ['row','rowAbove']){
    const m=setup(grid(' A & B \\\\'));
    const part=apply(m,tableAction(m,action));
    assert.equal(m.selection.head,part.bodyFrom);
    assert.equal(m.doc.blocks[0].rows[action==='row'?1:0][0],part);
  }
});
