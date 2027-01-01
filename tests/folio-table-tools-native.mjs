// Run with LINEAE_RTEX_PATH. Native positions come from the printed
// glyphs, including the vertical shift of multirow and a graphicx scale.
import assert from 'node:assert/strict';
import {startRtex} from '../scripts/folio-rtex-host.mjs';
import {Manuscript} from '../apps/web/folio/model.mjs';
import {tableAction} from '../apps/web/folio/operations.mjs';
import {tableCommand} from '../apps/web/folio/table-tools.mjs';
import {nativeRows} from '../apps/web/folio/native-rows.mjs';
import {completePageDeltas} from '../apps/web/src/typesetting/rtex/page-deltas.mjs';
import {CSS_PER_SP} from '../apps/web/src/typesetting/rtex/page-pixels.mjs';

const source=String.raw`\documentclass{article}
\begin{document}
\begin{tabular}{lr}A&B\\C&D\end{tabular}
\end{document}`;
const host=await startRtex({source});
async function measure(m,count){
  const out=await host.update(m.source),deltas=completePageDeltas();
  let pages;
  for(const event of out.events)
    if(event.event==='LayoutUpdate')pages=deltas.apply(event,-1)||pages;
  const lines=nativeRows({...out,doc:m.doc});
  assert.equal(lines.length,count,m.source);
  const items=pages.get(1).dl.lines[0].items;
  const glyphs=items.filter(i=>i[0]==='g');
  const matrix=items.find(i=>i[0]==='M'&&i[1]==='set');
  const scale=matrix?parseFloat(matrix[4]):1;
  let n=0;
  for(const row of lines){
    if(!row.cells.length)continue;
    const glyph=glyphs[n];
    assert.ok(!row.part.covered);
    for(const [actual,raw,origin] of [[row.base,glyph[5],matrix?.[3]??0],[row.stops[0].x,glyph[4],matrix?.[2]??0]]){
      const printed=origin+scale*(raw-origin);
      assert.ok(Math.abs(actual/CSS_PER_SP-printed)<.001,actual+' vs '+printed);
    }
    n+=row.cells.filter(c=>!/^\s+$/.test(c.text)).length;
  }
  assert.equal(n,4);
  return {lines};
}
try{
  for(const vertical of [false,true]){
    const m=new Manuscript(source);
    const rows=m.doc.blocks[0].rows;
    m.selection={anchor:rows[0][0].bodyFrom,head:(vertical?rows[1][0]:rows[0][1]).bodyTo};
    const op=tableCommand(m,{field:'merge'},await measure(m,4));
    m.apply(op.edits,op.next);
    const split=tableCommand(m,{field:'split'},await measure(m,3));
    m.apply(split.edits,split.next);
    assert.ok(!m.source.includes('\\multirow{')&&!m.source.includes('\\multicolumn{2}'));
    await measure(m,4);
    m.history();await measure(m,3);
    m.history();await measure(m,4);
  }
  const m=new Manuscript(source);
  for(const [field,value] of Object.entries({ruleWidth:'0.8pt',topRule:true,bottomRule:true,
    arrayStretch:'1.3',scale:'0.8',fontSize:'small',fitPage:true})){
    const op=tableCommand(m,{field,value},await measure(m,4));
    assert.ok(op,field);
    m.apply(op.edits,op.next);
  }
  await measure(m,4);
  const add=tableAction(m,'column');
  m.apply(add.edits,add.next);
  const wider=await measure(m,6);
  assert.ok(wider.lines.some(l=>l.stops[0].pos===m.selection.head));
  m.history();await measure(m,4);
  console.log('Verified native table merges, rule and size controls, scaling and fitted columns');
}finally{await host.close();}
