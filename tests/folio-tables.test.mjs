import {copyCells,pasteCells} from '../apps/web/folio/table-paste.mjs';
import {nativeRows} from '../apps/web/folio/native-rows.mjs';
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

test('column declarations stay attached to the original column through structural edits',()=>{
  const modifier='>{\\raggedright\\arraybackslash}p{2cm}';
  const source=grid('A&B\\\\C&D','@{}'+modifier+'r@{}');
  for(const [action,spec] of [['columnLeft','c'+modifier+'r'],['column',modifier+'cr'],['removeColumn','r']]){
    const m=setup(source);
    apply(m,tableAction(m,action));
    assert.equal(m.doc.blocks[0].columns,'@{}'+spec+'@{}');
  }
  const m=setup(source);
  assert.equal(tableAction(m,'centerCell'),undefined);
  apply(m,textChange(m,null,'X'));
  assert.equal(m.source,source.replace('A&B','XA&B'));
});
test('only known nonprinting table modifiers participate in the grid',()=>{
  for(const spec of ['>{\\inserted}lr','@{text}lr','>{\\raggedright}Xr','>{\\bfseries}l<{x}r','*{2}{l}'])
    assert.equal(new Manuscript(grid('A&B',spec)).doc.blocks[0].type,'raw');
  const m=setup(grid('A&B','>{\\bfseries}l>{\\centering\\arraybackslash}m{2cm}'));
  assert.deepEqual(m.doc.blocks[0].align,['l','c']);
});

// Synthetic exact coordinates make it possible to corrupt a single rule
// or placement while keeping the text identical.
function mapped(source,lines,approximate=false){
  const spans=[{id:9,kind:'Body',range:{start:0,end:Buffer.byteLength(source)}}];
  const fragment={page:1,first_line:1,last_line:lines.length,approximate,
    xs:lines.map(l=>l.x),baselines:lines.map(l=>l.y)};
  const layout={compile:{state:'Ok'},convergence:{state:'Converged'},pages_total:1,
    placements:[{par_id:9,fragments:[fragment]}],
    pages_changed:[{page:1,dl:{page_width:300000,page_height:400000,lines}}]};
  return nativeRows({source,spans,layout});
}
const glyph=(char,x,y)=>['g',1,char.codePointAt(0),0,x,y,5000];
const box=(items,y=30000)=>({x:20000,y,h:10000,d:10000,w:30000,items});
test('a caption cannot supply a missing table or override uncertain placement',()=>{
  const source='\\begin{table}'+grid('A&B')+'\\caption{AB}\\end{table}';
  const caption=box([glyph('A',22500,50000),glyph('B',32500,50000)],50000);
  const table=box([['m','on',20000],glyph('A',22500,30000),glyph('B',32500,30000),['m','off',40000]]);
  assert.equal(mapped(source,[table,caption]).length,2);
  assert.equal(mapped(source,[table,caption],true).length,0);
  assert.equal(mapped(source,[caption,table]).length,0);
  assert.equal(mapped(source,[caption]).length,0);
  assert.equal(mapped(source.replace('A&B','\\multicolumn{2}{c}{AB}'),[table,caption]).length,0);
});
test('an inconsistent vertical rule cannot lend a blank cell its hit box',()=>{
  const source=grid('A&B\\\\C&\\\\','|l|r|');
  const rule=(x,y)=>['r',x,y,200,10000];
  function project(x){
    return mapped(source,[box([['m','on',20000],rule(20000,20000),glyph('A',22700,27000),
      rule(30200,20000),glyph('B',32900,27000),rule(40400,20000),
      rule(20000,30000),glyph('C',22700,37000),rule(x,30000),rule(40400,30000),['m','off',40600]])]);
  }
  assert.equal(project(30200).length,4);
  assert.equal(project(30199).length,3);
});
test('booktabs requires consistent measured body spacing before extending into a blank row',()=>{
  const source=grid('\\toprule A&B\\\\\\midrule C&D\\\\E&F\\\\&\\\\\\bottomrule');
  const rule=y=>['r',20000,y,20000,200];
  function project(y){
    return mapped(source,[{...box([['m','on',20000],rule(20000),
      glyph('A',22500,30000),glyph('B',32500,30000),rule(34000),
      glyph('C',22500,44000),glyph('D',32500,44000),
      glyph('E',22500,y),glyph('F',32500,y),rule(66000),['m','off',40000]],43000),h:23000,d:23200}]);
  }
  const cells=project(53000);
  assert.equal(cells.length,8);
  assert.ok(Math.abs((cells[6].base-cells[4].base)-(cells[4].base-cells[2].base))<1e-9);
  assert.equal(project(53100).length,0);
});

test('a rectangular paste never splits an Xe merged cell or overwrites its sibling rows',()=>{
  const source=grid('\\multicolumn{2}{c}{A}\\\\B&C\\\\');
  const m=new Manuscript(source,{xe:true});
  const t=m.doc.blocks[0];
  assert.ok(t.fixedGrid);
  m.selection=caret(t.rows[1][0].bodyFrom);
  assert.equal(textChange(m,{},'a\tb\nc\td'),undefined);
  assert.equal(m.source,source);
  assert.equal(m.undo.length,0);
});

test('literal brackets remain writable after paste and when deleting a preceding column',()=>{
  const m=setup(grid('a&b\\\\c&d'),1);
  apply(m,textChange(m,null,'[a]\t[b]'));
  assert.equal(m.source,grid('a&b\\\\\\lbrack{}a]&[b]'));
  assert.equal(m.doc.blocks[0].rows[1][0].runs[0].text,'[');
  m.selection=caret(m.doc.blocks[0].rows[1][0].bodyFrom);
  const first=apply(m,tableAction(m,'removeColumn'));
  assert.equal(m.source,grid('b\\\\\\lbrack{}b]','r'));
  assert.equal(m.selection.head,first.bodyFrom);
  assert.equal(first.runs.map(r=>r.text).join(''),'[b]');
});

test('a clipboard rectangle can fill a partial-rule grid but cannot extend its columns',()=>{
  const m=setup(grid('a&b\\\\\\cline{1-2}c&d'));
  assert.equal(textChange(m,null,'a\tb\tc'),undefined);
  apply(m,textChange(m,null,'A\tB'));
  assert.equal(m.source,grid('A&B\\\\\\cline{1-2}c&d'));
});

test('pasting fields cannot erase an unprinted label between two visible glyphs',()=>{
  const m=new Manuscript(grid('A&B\\\\C&D\\label{keep}E'),{xe:true});
  m.selection=caret(m.doc.blocks[0].rows[0][0].bodyFrom);
  assert.equal(textChange(m,null,'x\ty\nz\tw'),undefined);
  assert.equal(m.undo.length,0);
});

test('complete cell ranges retain formatting, hard lines and inline math through a rectangular copy',()=>{
  const lines='\\shortstack{\\strut{}A\\\\\\strut{}B}';
  const first=lines+'&\\textbf{C}\\\\$x$&D';
  const m=setup(grid(first+'\\\\a&b\\\\c&d'));
  const rows=m.doc.blocks[0].rows;
  const layout={lines:rows.flat().map(part=>({part}))};
  m.selection={head:rows[0][0].bodyFrom,anchor:rows[1][1].bodyTo};
  const data=copyCells(m,layout);
  assert.equal(data.text,'"A\nB"\tC\n$x$\tD');
  assert.equal(copyCells(m,{lines:layout.lines.slice(1)}),undefined);
  m.selection={anchor:rows[0][1].bodyFrom,head:rows[1][0].bodyTo};
  assert.equal(copyCells(m,layout),undefined);
  assert.equal(textChange(m,layout,''),undefined);
  m.selection={anchor:rows[2][0].bodyFrom,head:rows[3][1].bodyTo};
  assert.equal(textChange(m,layout,'1\t2'),undefined);
  apply(m,pasteCells(m,layout,data.text,data.cells));
  assert.equal(m.source,grid(first+'\\\\'+first));
});

test('cutting a single-column range keeps the unterminated last row and its insertion point',()=>{
  const m=setup(grid('A\\\\B','l'));
  const rows=m.doc.blocks[0].rows;
  const layout={lines:rows.flat().map(part=>({part}))};
  m.selection={anchor:rows[0][0].bodyFrom,head:rows[1][0].bodyTo};
  const data=copyCells(m,layout);
  const first=apply(m,pasteCells(m,layout,''));
  assert.equal(m.doc.blocks[0].rows.length,2);
  assert.equal(first,m.doc.blocks[0].rows[0][0]);
  apply(m,pasteCells(m,null,data.text,data.cells));
  assert.equal(m.source,grid('A\\\\B','l'));
});
