import test from 'node:test';
import assert from 'node:assert/strict';
import {tableStyleParts,writeTableStyle,distributeGridColumns} from '../apps/web/latex/table-styles.mjs';

const grid='\\begin{tabular}{c}X\\end{tabular}';
const centered='{\\centering\n'+grid+'\\par}';
const scale=body=>'\\scalebox{0.8}{'+body+'}';
const attrs=source=>tableStyleParts(source)?.attrs;

test('A style operation cannot span two independent tables',()=>assert.equal(writeTableStyle(grid+'\n'+grid,'align','center'),null));
test('Scaling a centered grid keeps paragraph commands outside the box',()=>assert.equal(writeTableStyle(centered,'tableScale',0.8),centered.replace(grid,scale(grid))));
test('A trailing paragraph does not disable resizing a scaled table',()=>assert.equal(attrs(scale(grid)+'\\par')?.tableScale,0.8));
test('Applying a new style leaves surrounding line breaks outside the table',()=>assert.equal(writeTableStyle('\r\n'+grid+'  ','tableScale',0.8),'\r\n'+scale(grid)+'  '));
test('Changing alignment preserves indentation and private line endings',()=>{
  const raw='{  \\centering  \r\n  '+grid+'\r\n\\par  }';
  assert.equal(writeTableStyle(raw,'align','right'),raw.replace('centering','raggedleft'));
});
test('A brace in a cell comment cannot terminate a style group',()=>assert.equal(attrs(centered.replace('X','X% }\n'))?.align,'center'));
test('An alignment control word may end directly at the next command',()=>assert.equal(attrs(centered.replace('\n',''))?.align,'center'));
test('Leading decimal points in a scale factor remain editable',()=>assert.equal(attrs('\\scalebox{.8}{'+grid+'}')?.tableScale,0.8));
test('Changing table font size retains a custom line spacing',()=>{
  const raw='{\\fontsize{9pt}{16pt}\\selectfont '+grid+'}';
  assert.equal(writeTableStyle(raw,'fontSize','10pt'),raw.replace('9pt','10pt'));
});
test('Distributing narrow columns keeps the combined text width',()=>assert.equal(distributeGridColumns('|p{7.00pt}|p{9.00pt}|'),'|p{8.00pt}|p{8.00pt}|'));
