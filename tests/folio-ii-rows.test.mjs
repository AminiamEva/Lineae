import test from 'node:test';
import assert from 'node:assert/strict';
import {parse} from '../apps/web/folio/parse.mjs';
import {xeRows} from '../apps/web/folio/xe-rows.mjs';

const glyph=(text,x,y=60)=>({text,x,y,width:5,up:8,down:2,font:'body',em:10});
const page=(ink,marks=[])=>({width:600,height:800,ink,marks});
const span=(n,i,j,x=10,end=20)=>[
  {key:n+'A',at:i,x,y:60,up:8,down:2,em:10},
  {key:n+'B',at:j,x:end,y:60,up:8,down:2,em:10}
];
function lines(body,...pages){
  const source='\\documentclass{article}\\begin{document}'+body+'\\end{document}';
  const views=pages.map((_,i)=>({left:0,top:i*800,scale:.75,width:600,height:800}));
  return xeRows(source,parse(source),views,pages,pages).lines;
}

test('A full width space with its own PDF advance consumes exactly one glyph',()=>{
  const ink=[glyph('甲',10),glyph('　',15),glyph('乙',20)];
  const rows=lines('甲　乙',page(ink,span(0,0,3,10,25)));
  assert.deepEqual(rows[0]?.cells.map(c=>[c.text,c.x,c.width]),[['甲',10,5],['　',15,5],['乙',20,5]]);
});

test('A displaced capital extends a logo below the paragraph strut',()=>{
  const ink=[glyph('T',10),glyph('E',14,63),glyph('X',18)];
  const [row]=lines('\\TeX{}',page(ink,span(0,0,3,10,23)));
  assert.equal(row.y+row.height,65);
  assert.equal(row.stops.length,2);
});

test('Reversed marks around an empty cell are rejected even at the same glyph index',()=>{
  const table='\\begin{tabular}{cc}A& \\\\ \\end{tabular}';
  const marks=[...span(0,0,1),...span(1,1,1,32,32).reverse()];
  assert.equal(lines(table,page([glyph('A',10)],marks)).length,1);
});

test('A glyphless inline formula outside the paragraph page cannot borrow its last offset',()=>{
  const rows=lines('A$ $',page([glyph('A',10)],span(0,0,1)),page([],span(1,0,0)));
  assert.equal(rows.length,0);
});
