import test from 'node:test';
import assert from 'node:assert/strict';
import {alignTableColumn,changeTableColumns,insertedColumnToken,serializedColumnSpec} from '../apps/web/src/editor/table-columns.mjs';
import {importBlocks,serialize} from '../apps/web/src/editor/latex-codec.js';
test('ST05-BUG-106 columns follow insertion/deletion and retain right alignment',()=>{
 assert.equal(changeTableColumns('lr',1,1,'l'),'llr');
 assert.equal(changeTableColumns('lr',0,1),'r');
 assert.equal(changeTableColumns('|l|p{2cm}|r|',1,1,'l'),'|ll|p{2cm}|r|');
 assert.equal(changeTableColumns('*{2}{lr}',2,3),'lrr');
});
test('grid serialization keeps paragraph widths intact',()=>{
  assert.equal(serializedColumnSpec('|p{3cm}|p{3cm}|',{border:'grid'}),'|p{3cm}|p{3cm}|');
  const [table]=importBlocks('\\begin{tabular}{|p{3cm}|p{3cm}|}\n\\hline\nA & B \\\\\n\\hline\n\\end{tabular}');
  assert.match(serialize(table),/\\begin\{tabular\}\{\|p\{3cm\}\|p\{3cm\}\|\}/);
});
test('home alignment rewrites one tabular column',()=>{
  assert.equal(alignTableColumn('|llll|',0,'center'),'|clll|');
  assert.equal(alignTableColumn('p{73.75pt}p{73.75pt}',0,'center'),'>{\\centering\\arraybackslash}p{73.75pt}p{73.75pt}');
  assert.equal(insertedColumnToken('cccc',1),'c');
});
test('alignment prefixes keep paragraph tables ordinary',()=>{
  const source='\\begin{tabular}{>{\\centering\\arraybackslash}p{73.75pt}p{73.75pt}}\n\\toprule\nA & B \\\\\n\\midrule\nC & D \\\\\n\\bottomrule\n\\end{tabular}';
  const [table]=importBlocks(source);
  assert.equal(Boolean(table.attrs.tabularx),false);
  assert.equal(table.attrs.columns,'>{\\centering\\arraybackslash}p{73.75pt}p{73.75pt}');
  assert.equal(table.content[0].content[0].attrs.align,'center');
  assert.match(serialize(table),/\\begin\{tabular\}\{>\{\\centering\\arraybackslash\}p\{73\.75pt\}p\{73\.75pt\}\}/);
});
