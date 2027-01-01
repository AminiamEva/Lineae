import assert from 'node:assert/strict';
import {startRtex} from '../scripts/folio-rtex-host.mjs';
import {Manuscript} from '../apps/web/folio/model.mjs';
import {nativeRows} from '../apps/web/folio/native-rows.mjs';
import {nativeHit} from '../apps/web/folio/layout.mjs';
import {completePageDeltas} from '../apps/web/src/typesetting/rtex/page-deltas.mjs';
import {CSS_PER_SP} from '../apps/web/src/typesetting/rtex/page-pixels.mjs';

const stack=(a,b)=>'\\shortstack{\\strut{}'+a+'\\\\\\strut{}'+b+'}';
const manuscript=(body,spec='|l|l|')=>'\\documentclass{article}\n\\usepackage{multirow}\n\\begin{document}\n'+
  '\\begin{tabular}{'+spec+'}'+body+'\\end{tabular}\n\\end{document}';
const host=await startRtex({source:manuscript('AA&BB\\\\CC&DD')});
const sp=x=>Math.round(x/CSS_PER_SP);
async function resolve(body,spec){
  const source=manuscript(body,spec),doc=new Manuscript(source).doc;
  const output=await host.update(source),deltas=completePageDeltas();
  let pages,layout;
  for(const event of output.events)if(event.event==='LayoutUpdate'){
    const next=deltas.apply(event,-1);
    if(next){pages=next;layout=event;}
  }
  assert.equal(layout.versions.source_revision,output.revision);
  assert.equal(layout.compile.state,'Ok');
  assert.equal(layout.convergence.state,'Converged');
  const table=doc.blocks[0],lines=nativeRows({...output,doc}).filter(l=>l.block===table);
  const cells=table.rows.flat(),ids=lines.map(l=>cells.indexOf(l.part));
  const glyphs=pages.get(1).dl.lines[0].items.filter(it=>it[0]==='g');
  return {lines,cells,ids,glyphs};
}

try{
  for(const spec of ['ll','|l|l|']){
    const witness=await resolve(stack('Wide','I')+'&CC\\\\DD&EE\\\\',spec);
    assert.deepEqual(witness.ids,[0,0,1,2,3]);
    for(const body of [stack('Wide','I')+'&\\\\DD&EE\\\\',stack('Wide','I')+'&CC\\\\DD&\\\\',
      '\\multicolumn{1}{'+(spec==='ll'?'l':'|l|')+'}{'+stack('Wide','I')+'}&\\\\DD&EE\\\\']){
      const {lines,ids}=await resolve(body,spec);
      assert.deepEqual(ids,[0,0,1,2,3],body);
      for(const i of [2,4]){
        assert.equal(sp(lines[i].stops[0].x),sp(witness.lines[i].stops[0].x),body);
        assert.equal(sp(lines[i].base),sp(witness.lines[i].base),body);
      }
    }
    const {ids,lines,cells,glyphs}=await resolve(stack('Wide','')+'&CC\\\\DD&EE\\\\',spec);
    assert.deepEqual(ids,[0,0,1,2,3]);
    assert.equal(lines[1].from,cells[0].bodyTo);
    assert.equal(lines[1].to,cells[0].bodyTo);
    assert.equal(sp(lines[1].base),glyphs[4][5]);
    assert.equal(sp(lines[1].stops[0].x),Math.round((glyphs[0][4]+glyphs[3][4]+glyphs[3][6])/2));
    const first=await resolve(stack('','BB')+'&CC\\\\DD&EE\\\\',spec);
    assert.ok(first.lines.some(l=>l.part===first.cells[0]&&l.from===first.cells[0].bodyTo-2));
    assert.equal(first.ids.at(-1),3);
    const math=await resolve(stack('AA','$\\frac ab$')+'&CC\\\\DD&EE\\\\',spec);
    assert.deepEqual(math.ids,[0,0,1,2,3]);
    assert.equal(sp(math.lines[1].base),sp(math.lines[2].base));
  }
  const vertical=await resolve('\\multirow{2}{*}{'+stack('AA','BB')+'}&CC\\\\&EE\\\\');
  assert.deepEqual(vertical.ids,[0,0,1,3]);
  assert.equal(sp(vertical.lines[0].base),vertical.glyphs[0][5]);
  assert.equal(sp(vertical.lines[1].base),vertical.glyphs[2][5]);
  assert.ok(vertical.lines[0].y+vertical.lines[0].height<=vertical.lines[1].y);
  const start=stack('AA','BB')+'&CC\\\\DD&EE\\\\';
  const printed=await resolve(start+'D&E\\\\');
  const extended=await resolve(start+'&\\\\');
  assert.deepEqual(extended.ids,[0,0,1,2,3,4,5]);
  for(const l of [5,6]){
    assert.equal(sp(extended.lines[l].stops[0].x),sp(printed.lines[l].stops[0].x));
    assert.equal(sp(extended.lines[l].base),sp(printed.lines[l].base));
  }
  // Without an ordinary row of the same measured height, inferring the
  // strut of an entirely empty row from a two-line box would be a guess.
  const uncertain=await resolve(stack('AA','BB')+'&CC\\\\&\\\\');
  assert.ok(!uncertain.ids.includes(2)&&!uncertain.ids.includes(3));
  // Multiple glyph levels are not a baseline. A ruled row can confirm
  // a shared script base using the actual stride and a normal text row.
  const power=await resolve('$x^2$&$x^3$\\\\C&D\\\\');
  assert.deepEqual(power.ids,[0,1,2,3]);
  assert.equal(sp(power.lines[0].base),power.glyphs[0][5]);
  assert.equal(sp(power.lines[1].base),power.glyphs[2][5]);
  for(const spec of ['ll','|l|l|']){
    for(const atom of ['$\\frac{1}{2}$','$\\sqrt{ab}$']){
      const {ids,lines,glyphs}=await resolve('A&B\\\\'+atom+'&'+atom+'\\\\C&D\\\\',spec);
      assert.deepEqual(ids,[0,1,4,5]);
      assert.equal(sp(lines[2].base),glyphs.at(-2)[5]);
      assert.ok(lines[1].y+lines[1].height<lines[2].y);
      const paper={lines,areas:lines,views:[{left:0,top:0,width:1200,height:1600}]};
      const hit=g=>nativeHit(paper,(g[4]+g[6]/2)*CSS_PER_SP,g[5]*CSS_PER_SP);
      for(const glyph of glyphs.slice(2,-2))assert.equal(hit(glyph),null);
      assert.equal(hit(glyphs[0]).line.part,lines[0].part);
      assert.equal(hit(glyphs.at(-1)).line.part,lines.at(-1).part);
    }
  }
  const fraction='A&$\\frac{1}{2}$\\\\';
  const control=await resolve(fraction+'C&D\\\\C&D\\\\');
  const blank=await resolve(fraction+'&\\\\C&D\\\\');
  assert.deepEqual(blank.ids,[0,1,2,3,4,5]);
  for(const i of [2,3]){
    assert.equal(sp(blank.lines[i].base),sp(control.lines[i].base));
    assert.equal(sp(blank.lines[i].stops[0].x),sp(control.lines[i].stops[0].x));
  }
  console.log('Measured Lua table stacks, adjacent blank cells, blank last line, formula, split and vertical spans passed');
}finally{await host.close();}
