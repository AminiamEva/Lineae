import test from 'node:test';
import assert from 'node:assert/strict';
import {parseTable} from '../apps/web/latex/tables.mjs';
test('ST05-BUG-107 matrix separators belong to the math, not its table',()=>{
 const source=String.raw`\begin{tabular}{ll}
alpha$\begin{pmatrix}1&2\\3&4\end{pmatrix}$ & beta \\
gamma & delta \\
\end{tabular}`;
 const table=parseTable(source);
 assert.ok(table);
 assert.equal(table.rows.length,2);
 assert.equal(table.rows[0].cells[0],String.raw`alpha$\begin{pmatrix}1&2\\3&4\end{pmatrix}$`);
 assert.equal(table.rows[0].cells[1],'beta');
});

