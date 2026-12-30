import {displayLifetime} from '../apps/web/folio/native-residency.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Manuscript,caret} from '../apps/web/folio/model.mjs';
import {Compositor,locate,nativeHit} from '../apps/web/folio/layout.mjs';
import {CSS_PER_SP} from '../apps/web/src/typesetting/rtex/page-pixels.mjs';
import {composeVeil,restoreBacking,structuralVeil} from '../apps/web/folio/veil-layout.mjs';
import {graphicPreview} from '../apps/web/folio/graphic-edit.mjs';

const metrics={
  glyph:(text,size)=>({text,size,width:10,ascent:15,height:20}),
  pair:()=>0,math:()=>({width:20,height:18,ascent:14}),image:()=>.5,raw:()=>42,
};
function fixture(source){
  const model=new Manuscript(source),engine=new Compositor(metrics);
  const page=engine.layout(source,model.doc);
  const view={left:0,top:0,width:800,height:1100,scale:1,dl:{lines:[]}};
  const base={...page,views:[view],source,doc:model.doc,revision:0};
  for(const row of page.lines)row.page=1;
  function insert(from,insert,prior=base){
    model.selection=caret(from);
    model.apply([{from,insert}],caret(from+insert.length));
    model.change.paperText=true;
    return composeVeil(base,prior,model,engine);
  }
  return {base,model,engine,insert};
}

test('upstream paste uses pre-edit offsets even if the resulting caret passes the old block',()=>{
  const {base,model,engine,insert}=fixture('first\n\nsecond\n\nthird');
  const lower=insert(9,'字');
  assert.equal(lower.veil.kind,'paragraph');
  assert.equal(lower.lines.some(l=>l.part===base.doc.blocks[2]),false);
  const pasted=insert(2,'large upstream paste',lower);
  assert.equal(pasted.veil.kind,'paragraph');
  assert.equal(pasted.veil.from,0);
  assert.equal(locate(pasted,model.selection.head).pos,model.selection.head);
  assert.equal(pasted.veil.base.views,lower.views);
  assert.equal(pasted.veil.base.veil,undefined);
  assert.ok(pasted.lines.every(l=>l.local));
  assert.equal(composeVeil(base,pasted,model,engine),pasted);
});

test('undo reuses backing only on exact source match, including the preamble',()=>{
  const {base,model,engine,insert}=fixture('first\n\nsecond');
  const changed=insert(9,'Z');
  model.history(false);
  model.change.replay=true;
  const restored=composeVeil(base,changed,model,engine);
  assert.ok(restored.restored);
  assert.equal(restored.views,base.views);
  assert.ok(restored.lines.every(l=>model.doc.blocks.includes(l.block)));
  assert.equal(restoreBacking({...base,source:'%'+base.source},model),undefined);
});

test('image option previews use the clean rectangle and reject unverified transforms',()=>{
  const make=options=>{
    const source='\\includegraphics['+options+']{pic.png}';
    return {source,node:{optionsFrom:source.indexOf('[')+1,optionsTo:source.indexOf(']'),centered:true}};
  };
  const before=make('width=0.5\\textwidth');
  const preview=options=>{
    const next=make(options);
    return graphicPreview(before.source,before.node,next.source,next.node,
      {x:200,y:150,width:300,height:150},{natural:{width:500,height:250},available:600});
  };
  assert.deepEqual(preview('width=0.25\\textwidth'),{x:275,y:150,width:150,height:75});
  assert.equal(preview('width=0.25\\textwidth,angle=30'),undefined);
});

test('structural insertion masks the following rows in place and exposes only the new targets',()=>{
  const {base,model,engine}=fixture('first\n\nsecond\n\nthird');
  const below=base.lines.at(-1),before=below.y;
  base.views[0].dl.lines=base.lines.map(row=>({
    x:row.x/CSS_PER_SP,y:row.base/CSS_PER_SP,w:420/CSS_PER_SP
  }));
  const insert='\\[x+1\\]\n\n';
  model.apply([{from:7,insert}],caret(9));
  const projected=structuralVeil(base,model,engine);
  assert.equal(projected.veil.kind,'structure');
  assert.ok(projected.objects.some(c=>c.atom.type==='math'&&c.local));
  assert.equal(below.y,before);
  assert.ok(projected.veil.mask.get(1).some(b=>b.y===before&&!b.erase));
  assert.ok(projected.lines.every(l=>l.block!==model.doc.blocks.at(-1)));
  assert.equal(projected.views,base.views);
});

test('retired raster stays drawable until the pinned surface is replaced',()=>{
  let disposed=0;
  const resource=displayLifetime(()=>disposed++);
  resource.mount();
  resource.retire();
  assert.equal(disposed,0);
  resource.unmount();
  resource.retire();
  assert.equal(disposed,1);
  const skipped=displayLifetime(()=>disposed++);
  skipped.retire();
  assert.equal(disposed,2);
});

test('grid overflow moves complete rows with their text, masks, rules and hits',()=>{
  const source='\\begin{tabular}{ll}\nA & B \\\\\nC & D \\\\\n\\end{tabular}';
  const {base,model,insert}=fixture(source);
  const first=base.lines[0],at=source.indexOf('D');
  first.grid={x:100,y:1040,width:100,height:50};
  const next=insert(at,'新');
  assert.equal(next.veil.kind,'table');
  assert.equal(next.pages,2);
  assert.equal(base.views.length,1);
  assert.equal(next.veil.covers.size,2);
  assert.equal(next.rules[0].y,1040);
  const pos=locate(next,model.selection.head);
  assert.equal(pos.line.page,2);
  const area=next.areas.find(a=>a.part===pos.line.part);
  assert.equal(area.y,next.rules[1].y);
  assert.equal(nativeHit(next,pos.x-.1,pos.line.base).pos,model.selection.head);
});
