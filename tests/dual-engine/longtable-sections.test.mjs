import test from 'node:test';
import assert from 'node:assert/strict';
import {importBlock} from '../../apps/web/latex/blocks.mjs';
import {serialize} from '../../apps/web/src/editor/latex-codec.js';
import {planTableRows} from '../../apps/web/latex/typeset-layout.mjs';

test('longtable sections accept trailing booktabs rules before the marker', () => {
  const source = String.raw`\begin{longtable}{ll}
\toprule
Name & Value \\
\midrule
\endfirsthead
\toprule
Name & Value \\
\midrule
\endhead
\bottomrule
\endlastfoot
Row & Original \\
\end{longtable}`;
  const table = importBlock(source);
  assert.equal(table.type, 'table');
  assert.deepEqual(table.attrs.longtable.sections, {firsthead:[0,1], head:[1,2], lastfoot:[2,2]});
  assert.equal(serialize(table), source);
});

test('longtable can repeat the head on a final page containing only the last foot', () => {
  const rows=[{top:0,height:18},{top:18,height:18}];
  const options={
    top:38, pageHeight:100, pageGap:10, marginTop:10, marginBottom:10,
    separateLastFooter:true,
    sections:{head:{kind:'head',height:5},foot:{kind:'foot',height:10},lastfoot:{kind:'lastfoot',height:20}},
  };
  const plan=planTableRows(rows,options);
  assert.deepEqual(plan.breaks,[{row:0,padding:5}]);
  assert.deepEqual(plan.copies,[
    {section:'head',top:38},{section:'foot',top:79},
    {section:'head',top:120},{section:'lastfoot',top:125},
  ]);
  assert.equal(plan.endReserve,66);
  assert.equal(plan.lastFootOnNewPage,true);
  assert.equal(plan.pageCount,2);
  const {head,foot,lastfoot}=options.sections;
  const dashed=planTableRows(rows,{...options,sections:{
    head:{...head,dashBox:{height:5,depth:{left:5,right:5}}},foot,
    lastfoot:{...lastfoot,dashBox:{height:19,depth:{left:19,right:19}}},
  }});
  assert.deepEqual(dashed.copies,plan.copies);
  assert.equal(dashed.endReserve,66+2*(5+19));
});

test('xtabular distinguishes an empty first head from an omitted first head', () => {
  const rows=[{top:0,height:16}];
  const options={top:15,pageHeight:150,pageGap:10,marginTop:10,marginBottom:10,
    sections:{head:{kind:'head',height:16,rowHeights:[16]}}};
  const plan=hasFirstHead=>planTableRows(rows,{...options,xtab:{baseline:16,hasFirstHead}});
  assert.deepEqual(plan(true).copies,[]);
  assert.deepEqual(plan(false).copies,[{section:'head',top:15}]);
});

test('longtable keeps section boundaries and patches only the edited body cell', () => {
  const source = String.raw`\begin{longtable}{ll}
First & First value \\
\endfirsthead
Next & Next value \\
\endhead
Foot & Continued \\
\endfoot
Last & Finished \\
\endlastfoot
Row & Original \\
\end{longtable}`.replace(/\n/g, '\r\n');
  const table = importBlock(source);
  assert.equal(table.type, 'table');
  assert.deepEqual(table.attrs.longtable.sections, {firsthead:[0,1], head:[1,2], foot:[2,3], lastfoot:[3,4]});
  table.content.at(-1).content[1].content[0].content[0].text = 'Changed';
  assert.equal(serialize(table), source.replace('Original', 'Changed'));
});
