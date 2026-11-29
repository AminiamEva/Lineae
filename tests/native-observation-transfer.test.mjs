import test from 'node:test';
import assert from 'node:assert/strict';
import {projectMixedSnapshot} from '../apps/web/src/editor/native-text/projection.mjs';
import {packObservation,unpackObservation} from '../apps/web/src/editor/native-text/observation-transfer.mjs';
import {applySlotEdit,projectMath} from '../apps/web/src/editor/native-math/source.mjs';

test('worker projection preserves source ownership, empty cells, drawing corners and editable math',async()=>{
  const source=String.raw`\documentclass{article}
\begin{document}
\section{中文}

Before \ref{lemma}.

\input{child}

\begin{tikzpicture}\draw (0,0)--(1,1);\end{tikzpicture}
\end{document}`;
  const child=String.raw`Café é 𠮷 and $\frac{a}{}$.

\begin{tabular}{ll}
a & \\
c & d
\end{tabular}`;
  const expected=projectMixedSnapshot({mainFile:'main.tex',source,
    files:[{path:'child.tex',bytes:new TextEncoder().encode(child)}]},null,null,{measureDrawings:true});
  const {data,buffers}=packObservation(expected);
  assert.equal(data.sources.length,2);
  const copy=structuredClone(data,{transfer:buffers});
  const actual=await unpackObservation(copy);
  assert.deepEqual(actual.owners,expected.owners);
  assert.deepEqual(actual.paragraphs,expected.paragraphs);
  assert.deepEqual(actual.formulas,expected.formulas);
  assert.ok([...actual.owners.values()].some(entry=>entry.reference));
  const corners=[...actual.owners.values()].filter(entry=>entry.drawing);
  assert.equal(corners.length,2);
  assert.equal(corners[0].drawing,corners[1].drawing);
  assert.ok(actual.paragraphs.some(p=>p.tableCell&&p.text===''));
  for(const paragraph of actual.paragraphs)for(const glyph of paragraph.glyphs){
    assert.equal(actual.owners.get(glyph.tag).paragraph,paragraph);
    assert.equal(actual.owners.get(glyph.tag).glyph,glyph);
  }
  const math=actual.formulas[0].math,denominator=math.slots.find(slot=>slot.role==='denominator');
  assert.equal(applySlotEdit(math,{slotId:denominator.id,from16:0,to16:0,insert:'x'}).source,String.raw`\frac{a}{x}`);
  assert.equal(projectMath(math.source,{previous:math}).atoms[0].tag,math.atoms[0].tag);
  assert.equal(await unpackObservation(copy,()=>false),null);
});
