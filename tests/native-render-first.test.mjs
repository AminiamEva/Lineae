import test from 'node:test';
import assert from 'node:assert/strict';
import {literalEdges} from '../apps/web/src/typesetting/rtex/paragraph-geometry.mjs';

import {importBlocks,serialize} from '../apps/web/src/editor/latex-codec.js';

test('a cropped graphic retains one trim wrapper on reimport and resize',()=>{
  const source='\\adjustbox{trim=0cm 0cm 1.01cm 0cm,clip}{\\includegraphics[width=0.5\\textwidth]{plot.png}}';
  const [image]=importBlocks(source);
  assert.equal(image.type,'documentImage');
  assert.equal(serialize(image),source);
  image.attrs.width='0.6\\textwidth';
  assert.equal(serialize(image),source.replace('0.5','0.6'));
});

function match(parts,lines){
  const node={forEach(f){
    let index=0;
    for(const part of parts){
      f(part===null?{type:{name:'rawInline'}}:{type:{name:'text'},isText:true,text:part},index);
      index+=part?.length??1;
    }
  }};
  const rows=lines.map((text,i)=>({baseline:i+1,glyphs:[...text].map((char,j)=>({char,left:j,right:j+1}))}));
  return {rows,map:literalEdges(rows,node)};
}

test('protected output never owns a literal edge, including a repeated glyph and a page break',()=>{
  const {rows,map}=match(['A',null,'A'],['AA','AA']);
  assert.equal(map.hits.size,2);
  assert.equal(map.hits.get(rows[0].glyphs[0]).offset,0);
  assert.equal(map.hits.get(rows[1].glyphs[1]).offset,2);
  assert.equal(map.stops.get(3).row,rows[1]);
  assert.equal(map.hits.has(rows[0].glyphs[1]),false);
  assert.equal(map.hits.has(rows[1].glyphs[0]),false);
});

test('incompatible output, ambiguous interior runs and overlapping edges never authorize writes',()=>{
  assert.equal(match(['a',null,'b'],['aXC']).map,null);
  assert.equal(match(['a',null,'a'],['a']).map,null);
  const {rows,map}=match(['a',null,'x',null,'b'],['axxxb']);
  assert.equal(map.hits.size,2);
  assert.equal(map.hits.has(rows[0].glyphs[2]),false);
});

test('edge offsets count UTF-16, cannot split graphemes and preserve whitespace',()=>{
  const {rows,map}=match(['𠮷 ',null,' e\u0301'],['𠮷Xé']);
  assert.equal(map.hits.get(rows[0].glyphs[0]).end,2);
  assert.equal(map.hits.get(rows[0].glyphs[2]).offset,5);
  assert.equal(map.hits.get(rows[0].glyphs[2]).end,7);
  assert.ok(!map.stops.has(1)&&!map.stops.has(6));
});
