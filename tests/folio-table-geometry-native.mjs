// Run with LINEAE_RTEX_PATH. Compare the blank caret against a printed
// witness in the same column, measured independently from the display list.
import assert from 'node:assert/strict';
import {startRtex} from '../scripts/folio-rtex-host.mjs';
import {Manuscript} from '../apps/web/folio/model.mjs';
import {nativeRows} from '../apps/web/folio/native-rows.mjs';
import {completePageDeltas} from '../apps/web/src/typesetting/rtex/page-deltas.mjs';
import {CSS_PER_SP} from '../apps/web/src/typesetting/rtex/page-pixels.mjs';

function document(spec,blankRow,kernel=false){
  const flex=spec.includes('X'),env=flex?'tabularx':'tabular';
  return '\\documentclass{article}\n'+(kernel?'':'\\usepackage{tabularx}\n')+'\\begin{document}\n'+
    '\\begin{'+env+'}'+(flex?'{.7\\linewidth}':'')+'{'+spec+'}AA&BB\\\\'+
    (blankRow?'':'A')+'&\\\\\\end{'+env+'}\n\\end{document}';
}

const host=await startRtex({source:document('ll')});
try{
  const extended=['lr','|lr|','l|r','@{}lr','lr@{}','>{\\bfseries}lr','lX','|X|r|','>{\\centering\\arraybackslash}Xr','|l|r|'];
  for(const kernel of [false,true])for(const spec of kernel?['|lr|','|l|r|','l|r']:extended){
    const blankRow=spec==='|l|r|';
    const source=document(spec,blankRow,kernel),doc=new Manuscript(source).doc;
    const output=await host.update(source);
    const deltas=completePageDeltas();
    let pages,layout;
    for(const event of output.events){
      if(event.event!=='LayoutUpdate')continue;
      const complete=deltas.apply(event,-1);
      if(complete){pages=complete;layout=event;}
    }
    assert.equal(layout.versions.source_revision,output.revision);
    assert.equal(layout.compile.state,'Ok');
    assert.equal(layout.convergence.state,'Converged');
    const table=doc.blocks[0],lines=nativeRows({...output,doc}).filter(l=>l.block===table);
    assert.deepEqual(lines.map(l=>table.rows.flat().indexOf(l.part)),[0,1,2,3],spec);
    const items=pages.get(1).dl.lines[0].items;
    const glyphs=items.filter(it=>it[0]==='g');
    const edge=spec.endsWith('X')?glyphs[2][4]:glyphs[3][4]+glyphs[3][6];
    const y=blankRow?glyphs[0][5]+items.find(it=>it[0]==='r')[4]:glyphs[4][5];
    const stop=lines[3].stops[0];
    assert.equal(stop.pos,table.rows[1][1].bodyFrom);
    assert.equal(Math.round(stop.x/CSS_PER_SP),edge,spec);
    assert.equal(Math.round(lines[3].base/CSS_PER_SP),y,spec);
    console.log('Verified native table stop and baseline',kernel?'kernel':'array',spec);
  }
}finally{await host.close();}
