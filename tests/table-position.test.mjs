import test from 'node:test';
import assert from 'node:assert/strict';
import {importBlocks,serialize} from '../apps/web/src/editor/latex-codec.js';
import {tableCellRanges} from '../apps/web/src/editor/native-text/table-cells.mjs';

const bare=String.raw`\begin{tabular}{|l|l|}
\hline
A & B \\
\hline
\end{tabular}`;
const [table]=importBlocks(bare);
const write=attrs=>serialize({...table,attrs:{...table.attrs,...attrs}}).trim();

test('ordinary table alignment is scoped and preserves the cell source ranges',()=>{
  assert.equal(write({}),bare);
  for(const attrs of [{align:'center'},{align:'right'},{tableOffset:32.25,tableGap:18,arrayStretch:1.75}]){
    const tex=write(attrs).replaceAll('\n','\r\n')+'\\par';
    assert.ok(!tex.includes('\\begin{table}'));
    const [parsed,...rest]=importBlocks(tex);
    assert.equal(parsed.type,'table');
    assert.equal(rest.length,0);
    for(const [key,value] of Object.entries(attrs))assert.equal(parsed.attrs[key],value);
    assert.deepEqual(tableCellRanges(tex).map(c=>tex.slice(c.offset,c.offset+c.text.length)),['A','B']);
  }
});

test('adding a caption to a centered resized table leaves an editable float',()=>{
  const tex=write({align:'center',centered:true,caption:'Sample',arrayStretch:1.8});
  assert.equal(tex.match(/\\centering/g)?.length,1);
  const [parsed]=importBlocks(tex);
  assert.equal(parsed.type,'table');
  assert.equal(parsed.attrs.caption,'Sample');
  assert.equal(parsed.attrs.arrayStretch,1.8);
});
