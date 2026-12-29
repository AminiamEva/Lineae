import assert from 'node:assert/strict';
import {test} from 'node:test';
import {Compositor,locate,nativeHit} from '../apps/web/folio/layout.mjs';
import {nativeRows} from '../apps/web/folio/native-rows.mjs';
import {CSS_PER_SP} from '../apps/web/src/typesetting/rtex/page-pixels.mjs';
import {parse} from '../apps/web/folio/parse.mjs';

const draft=source=>new Compositor({
  glyph:(text,size)=>({text,size,width:10,ascent:8,height:11,inkAscent:7}),
  pair:()=>0
}).layout(source,parse(source));

test('first-line indent and hard-break terminal insertion stops follow each paragraph and cell',()=>{
  const source=String.raw`\documentclass[11pt]{article}
\begin{document}
\section*{Title}
First

Indented

\noindent Flush

\begin{tabular}{ll}
\shortstack{\strut{}One\\\strut{}} & Next \\
\end{tabular}
\end{document}`;
  const result=draft(source);
  const [title,first,indented,flush,one,empty]=result.lines;
  assert.equal(first.x,title.x);
  assert.ok(indented.x>first.x);
  assert.equal(flush.x,first.x);
  assert.equal(one.part,empty.part);
  assert.ok(empty.base>one.base);
  assert.equal(locate(result,empty.part.bodyTo).line,empty);
  assert.equal(locate(result,empty.part.bodyTo).x,one.x+one.width/2);
  const protectedArea={x:indented.x+indented.width+30,y:indented.y,width:50,height:indented.height};
  const page={...result,views:[{left:0,width:800}],lines:[{...indented,cells:indented.cells,stops:indented.stops,page:1}],targets:[protectedArea]};
  assert.equal(nativeHit(page,protectedArea.x+1,indented.base),null);
  assert.equal(nativeHit(page,protectedArea.x+55,indented.base).pos,indented.to);
  page.lines[0].boxRight=protectedArea.x+54;
  assert.equal(nativeHit(page,protectedArea.x+55,indented.base),null,'another chapter can occupy the adjacent column');
});

test('spaced, raised, framed and explicitly sized text have provisional editable dimensions',()=>{
  const [line]=draft(String.raw`\TeX{} \LaTeX{} \quad \raisebox{2pt}{x} \fbox{y} \resizebox{40bp}{!}{AB} \makebox[80bp]{z}`).lines;
  const cells=line.cells;
  assert.equal(cells[0].text,'TeX');assert.equal(cells[0].to,6);
  assert.equal(cells[2].text,'LaTeX');
  assert.ok(cells.find(c=>c.glue).width>10);
  assert.ok(cells.find(c=>c.text==='x').shift<0);
  assert.ok(cells.find(c=>c.text==='y').boxStart);
  const scaled=cells.filter(c=>c.sx);
  assert.equal(scaled.length,2);
  assert.ok(Math.abs(scaled[0].width+scaled[1].width-40*96/72)<.01);
  assert.ok(cells.at(-1).width>50);
});

test('TeX logos are single native editor units; resized glyph stops use the drawing matrix',()=>{
  const source=String.raw`\TeX{}\LaTeX{}\resizebox{4em}{!}{AB}`;
  const glyph=(char,x)=>['g',1,char.codePointAt(0),0,x,40000,5000];
  const items=[...Array.from('TEXLATEX',(c,i)=>glyph(c,20000+i*5000)),
    ['M','save',60000,40000],['M','set',60000,40000,'2 0 0 2'],
    glyph('A',60000),glyph('B',65000),['M','restore',60000,40000]];
  const row={x:20000,y:40000,h:7000,d:2000,w:180000,items};
  const dl={page_width:300000,page_height:400000,lines:[row]};
  const frame={source,spans:[{kind:'Body',id:1,range:{start:0,end:source.length}}],
    layout:{compile:{state:'Ok'},convergence:{state:'Converged'},pages_total:1,pages_changed:[{page:1,dl}],
      placements:[{par_id:1,fragments:[{page:1,first_line:1,last_line:1,xs:[row.x],baselines:[row.y]}]}]}};
  const [line]=nativeRows(frame);
  assert.deepEqual(line.cells.map(c=>source.slice(c.from,c.to)),['\\TeX{}','\\LaTeX{}','A','B']);
  assert.ok(Math.abs(line.cells.at(-1).x-70000*CSS_PER_SP)<1e-7);
  assert.equal(items.at(-2)[4],65000,'painting input stays in native coordinates');
  items[10][4]='0 1 -1 0';
  assert.deepEqual(nativeRows(frame),[]);
});
