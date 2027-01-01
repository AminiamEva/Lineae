import test from 'node:test';
import assert from 'node:assert/strict';
import {parse} from '../apps/web/folio/parse.mjs';
import {Manuscript,caret} from '../apps/web/folio/model.mjs';
import {remove} from '../apps/web/folio/operations.mjs';
import {nativeHit} from '../apps/web/folio/layout.mjs';
import {xeBlank,xeProbe,xeRanges} from '../apps/web/folio/xe-source.mjs';
import {bindXePage} from '../apps/web/folio/xe-geometry.mjs';
import {xeInput,xeRows} from '../apps/web/folio/xe-rows.mjs';

const prefix='\\documentclass{article}\r\n\\begin{document}\r\n';
const start=prefix.length;
const tex=body=>prefix+body+'\r\n\\end{document}';
// At 75% a PDF bp is one CSS px. Keep a nonzero origin to test translation.
const view={left:17,top:11,scale:.75,width:612,height:792};
const glyph=(text,x,width=5,y=60)=>({text,x,y,width,up:8,down:2,font:'LMRoman10-Regular',em:10,invalid:false});
const page=(ink,marks=[])=>({width:612,height:792,ink,marks});
const span=(id,from,to,x,end,y=60)=>[
  {key:id+'A',at:from,x,y,up:8,down:2},
  {key:id+'B',at:to,x:end,y,up:8,down:2},
];
function mapped(body,ink,marks,probeInk=ink){
  const source=tex(body),views=[view];
  const result=xeRows(source,parse(source),views,[page(ink)],[page(probeInk,marks)]);
  return {...result,views,areas:[]};
}
const hit=(layout,x,y=60)=>nativeHit(layout,x+view.left,y+view.top);

test('Xe hits use clean advances and preserve ligatures, CJK and UTF-16 grapheme boundaries',()=>{
  const ink=[glyph('o',10),glyph('ﬃ',15,9),glyph('c',24),glyph('e',29),glyph('中',40,10),
    glyph('𠀀',50,10),glyph('é',60)];
  const probe=ink.map(g=>({...g,x:g.x+.005}));
  const layout=mapped('office   中𠀀e\u0301',ink,span(0,0,7,10,65),probe);
  const [line]=layout.lines;
  assert.equal(line.base,view.top+60);
  assert.deepEqual(line.cells.map(c=>[c.text,c.from-start,c.to-start,c.x-view.left,c.width]),[
    ['o',0,1,10,5],['ffi',1,4,15,9],['c',4,5,24,5],['e',5,6,29,5],[' ',6,9,34,6],
    ['中',9,10,40,10],['𠀀',10,12,50,10],['e\u0301',12,14,60,5],
  ]);
  assert.deepEqual([16,23,35,39,41,49,51,59,64,140].map(x=>hit(layout,x).pos-start),
    [1,4,6,9,9,10,10,12,14,14]);
  assert.equal(hit(layout,45,120),null);
});

test('Xe correction removes one grapheme at a ligature edge and one undo restores the exact source',()=>{
  for(const [back,pos,expected] of [[true,4,'offce'],[false,1,'ofice']]){
    const m=new Manuscript(tex('office'));
    const ink=[glyph('o',10),glyph('ﬃ',15,9),glyph('c',24),glyph('e',29)];
    const layout=xeRows(m.source,m.doc,[view],[page(ink)],[page(ink,span(0,0,4,10,34))]);
    m.selection=caret(start+pos);
    const op=remove(m,layout,back);
    m.apply(op.edits,op.next);
    assert.equal(m.source,tex(expected));
    m.history(false);
    assert.equal(m.source,tex('office'));
    assert.deepEqual(m.selection,caret(start+pos));
  }
});

test('Xe output boxes separate continuing text from generated running heads and footers',()=>{
  const s=tex('A B'),views=[view,{...view,top:900}];
  const [a,b]=span(0,0,1,10,15);
  const clean=[page([glyph('A',10),glyph('1',30,5,700)]),page([glyph('H',10,5,8),glyph('B',10)])];
  const probe=[{...clean[0],marks:[a],limits:[{at:0,mark:0},{at:1,mark:1}]},
    {...clean[1],marks:[{...b,at:2}],limits:[{at:1,mark:0},{at:2,mark:1}]}];
  const {lines}=xeRows(s,parse(s),views,clean,probe);
  assert.deepEqual(lines.map(l=>l.cells.map(c=>c.text).join('')),['A ','B']);
  delete probe[1].limits;
  assert.equal(xeRows(s,parse(s),views,clean,probe).lines.length,0);
});

test('Xe line wraps follow shipout baselines and never invent a width for a dropped space',()=>{
  const layout=mapped('A B',[glyph('A',45),glyph('B',10,5,80)],span(0,0,2,45,15));
  assert.deepEqual(layout.lines.map(l=>[l.base-view.top,l.from-start,l.to-start]),[[60,0,2],[80,2,3]]);
  assert.equal(layout.lines[0].cells.at(-1).width,0);
  assert.equal(hit(layout,11,80).pos,start+2);
});

test('Xe projects each page with its own origin and scale across a paragraph break in the PDF',()=>{
  const source=tex('A B');
  const views=[view,{left:3,top:900,scale:1.5,width:1224,height:1584}];
  const clean=[page([glyph('A',20)]),page([glyph('B',10)])];
  const [a,b]=span(0,0,1,20,15);
  const probe=[page(clean[0].ink,[a]),page(clean[1].ink,[b])];
  const {lines}=xeRows(source,parse(source),views,clean,probe);
  assert.deepEqual(lines.map(l=>[l.page,l.base,l.x,l.width]),[[1,71,37,5],[2,1020,23,10]]);
  assert.equal(nativeHit({lines,views,areas:[]},32,1020).pos,start+3);
});

test('Xe input pending a new shipout keeps semantic boundaries without estimating any new ink',()=>{
  const at=hit(mapped('A',[glyph('A',10)],span(0,0,1,10,15)),14);
  const doc=parse(tex('A𠀀e\u0301$x$'));
  const {lines:[line],objects}=xeInput({doc,selection:{head:start+5}},at);
  assert.deepEqual(line.stops.map(s=>s.pos-start),[0,1,3,5,8]);
  assert.equal(line.base,at.line.base);
  assert.ok(line.cells.every(c=>c.x===at.x&&c.width===0));
  assert.equal(objects.length,1);
  assert.equal(objects[0].atom.type,'math');
  assert.equal(xeInput({doc,selection:{head:start+1}},at).objects.length,0);
});

test('Xe cannot trust repeated header markers even if only one of the two pages still binds',()=>{
  const source=tex('X'),views=[view,{...view,top:900}];
  const clean=page([glyph('X',10)]),probe=page(clean.ink,span(0,0,1,10,15));
  const stale=page([glyph('Y',10)],probe.marks);
  for(const pages of [[probe,probe],[stale,probe],[probe,stale]]){
    assert.deepEqual(xeRows(source,parse(source),views,[clean,clean],pages),{lines:[],targets:[]});
  }
  const unique=xeRows(source,parse(source),views,[clean,clean],[probe,page(stale.ink)]);
  assert.deepEqual(unique.lines.map(l=>l.page),[1]);
});

test('Xe rejects changed page geometry, stale glyphs and invalid positioning before publishing hits',()=>{
  const clean=page([glyph('A',10)]);
  const probe=page([glyph('A',10)],span(0,0,1,10,15));
  assert.ok(bindXePage(clean,probe));
  for(const change of [{x:10.1},{y:59.9},{width:6},{em:11},{font:'Other'},{text:'B'},{invalid:true}]){
    const ink=[{...probe.ink[0],...change}];
    assert.equal(bindXePage(clean,{...probe,ink}),false,JSON.stringify(change));
    assert.equal(hit(mapped('A',clean.ink,probe.marks,ink),12),null);
  }
  const source=tex('A');
  for(const [pages,observed] of [
    [[clean],[]],[[clean,clean],[probe]],[[clean],[probe,probe]],[[clean],[undefined]],
    [[clean],[{...probe,width:595}]],[[clean],[{...probe,height:842}]],[[clean],[{...probe,ink:[]}]],
  ]){
    assert.deepEqual(xeRows(source,parse(source),[view],pages,observed),{lines:[],targets:[]});
  }
});

test('Xe rejects repeated, missing, reversed or shared markers without losing a unique adjacent paragraph',()=>{
  const ink=[glyph('X',10),glyph('X',10,5,90)];
  const first=span(0,0,1,10,15),second=span(1,1,2,10,15,90);
  for(const bad of [[...first,first[0]],[first[0]],span(0,1,0,10,15)]){
    const layout=mapped('X\n\nX',ink,[...bad,...second]);
    assert.equal(hit(layout,12),null);
    assert.equal(hit(layout,12,90).pos,start+3);
  }
  const shared=mapped('X\n\nX',[ink[0]],[...first,...span(1,0,1,10,15)]);
  assert.equal(shared.lines.length,0);
  assert.equal(hit(shared,12),null);
});

test('Xe does not manufacture caret stops for a mismatched source or reordered glyphs',()=>{
  for(const ink of [[glyph('A',10),glyph('C',15)],[glyph('A',15),glyph('B',10)]]){
    const layout=mapped('AB',ink,span(0,0,2,10,20));
    assert.equal(hit(layout,13),null);
    assert.equal(layout.lines.length,0);
  }
});

test('Xe discretionary line hyphens preserve the original word without adding a source character',()=>{
  const out=mapped('abc',[glyph('a',10),glyph('b',15),glyph('-',20),glyph('c',10,5,82)],span(0,0,4,10,15));
  assert.deepEqual(out.lines.map(l=>l.cells.map(c=>c.text).join('')),['ab','c']);
  assert.equal(hit(out,23).pos,start+2);
  assert.equal(hit(out,11,82).pos,start+2);
  assert.equal(mapped('abc',[glyph('a',10),glyph('-',15),glyph('b',20),glyph('c',25)],span(0,0,4,10,30)).lines.length,0);
});

test('Xe raised logo letters and an opaque command retain distinct original ranges',()=>{
  const logo='\\TeX{}',cmd='\\unknown{x}',body=logo+cmd+'Z';
  const ink=[glyph('T',10),glyph('E',14,5,61),glyph('X',18),glyph('x',23),glyph('Z',28)];
  const out=mapped(body,ink,[...span(0,0,5,10,33),...span(1,3,4,23,28)]);
  assert.equal(hit(out,18).pos,start+logo.length);
  assert.equal(hit(out,25).cell.atom.type,'raw');
  assert.equal(hit(out,29).pos,start+logo.length+cmd.length);
  assert.deepEqual(out.lines[0].stops.map(s=>s.pos-start),[0,logo.length,logo.length+cmd.length,body.length]);
});

test('Xe blank document and empty table cell have only the native insertion point',()=>{
  const source=tex(''),anchor=source.indexOf('\\end{document}');
  assert.equal(xeBlank(source),source.slice(0,anchor)+'\\leavevmode\\hbox{}\n'+source.slice(anchor));
  assert.match(xeProbe(source),/\\hbox\{\}\\special\{pdf:content \/Lnx0B/);
  assert.equal(xeBlank(tex('X')),tex('X'));
  assert.equal(xeProbe('X'),null);
  assert.equal(xeProbe(tex('X % /Lnx0A')),null);
  const blank=mapped('',[],span(0,0,0,40,40));
  assert.deepEqual(blank.lines[0].stops,[{pos:anchor,x:view.left+40}]);
  assert.equal(hit(blank,40).pos,anchor);
  const table='\\begin{tabular}{ll}A & \\\\ \\end{tabular}';
  const layout=mapped(table,[glyph('A',10)],[...span(0,0,1,10,15),...span(1,1,1,35,35)]);
  assert.equal(hit(layout,35).pos,start+table.indexOf('&')+1);
  assert.equal(hit(layout,90),null);
});

test('Xe nested formula markers bind fractions as indivisible source ranges including delimiters',()=>{
  const math='$\\frac{x}{y}$',source=tex(math);
  assert.deepEqual(xeRanges(source,parse(source)).map(r=>source.slice(r.start,r.end)),[math,math]);
  assert.deepEqual([...xeProbe(source).matchAll(/\/Lnx(\d+[AB])H/g)].map(m=>m[1]),['0A','1A','1B','0B']);
  const ink=[glyph('x',14,6,54),glyph('y',14,6,66)];
  const outer=span(0,0,2,10,24);
  const marks=[outer[0],...span(1,0,2,10,24),outer[1]];
  const layout=mapped(math,ink,marks);
  assert.equal(layout.lines[0].cells.length,1);
  const {cell,pos}=hit(layout,11,53);
  assert.equal(cell.kind,'math');
  assert.deepEqual([cell.y-view.top,cell.height,pos,hit(layout,23,67).pos],[46,22,start,start+math.length]);
  assert.equal(mapped(math,ink,outer).lines.length,0);
  const display='\\[\\frac{x}{y}\\]';
  const block=mapped(display,ink,outer);
  assert.deepEqual(block.lines[0].stops.map(s=>s.pos),[start,start+display.length]);
});

test('Xe image hit uses one clean native image transform, never an inferred placeholder',()=>{
  const body='\\includegraphics[width=3cm]{photo.png}';
  const image={image:true,x:10,y:60,width:45,up:32,down:0};
  const marks=span(0,0,1,8,57);
  const layout=mapped(body,[image],marks);
  const {cell}=hit(layout,15,31);
  assert.equal(cell.kind,'image');
  assert.deepEqual([cell.x-view.left,cell.y-view.top,cell.width,cell.height],[10,28,45,32]);
  assert.equal(mapped(body,[image],marks,[{...image,up:30}]).lines.length,0);
  assert.equal(mapped(body,[image,image],span(0,0,2,8,57)).lines.length,0);
});

test('Rotated pictures reject the empty corners of the native bounding box',()=>{
  const image={image:true,x:10,y:60,width:40,up:40,down:0,orientation:'20,20,20,-20',axes:[.5,.5,.5,-.5,0,.5]};
  const source='\\includegraphics[angle=45]{a.png}',marks=span(0,0,1,10,50);
  const layout=mapped(source,[image],marks);
  assert.equal(hit(layout,30,40)?.cell.kind,'image');
  assert.equal(hit(layout,11,21),null);
  assert.equal(hit(layout,49,59),null);
  assert.equal(mapped(source,[image],marks,[{...image,orientation:'30,10,10,-30'}]).lines.length,0);
});

test('Xe TeX ligatures preserve apostrophes, quote source, em and en dashes',()=>{
  const body="a'b--c---d " + String.fromCharCode(96,96) + "e''";
  const ink=[...'a’b–c—d“e”'].map((c,i)=>glyph(c,10+6*i));
  const layout=mapped(body,ink,span(0,0,ink.length,10,69));
  const [row]=layout.lines;
  assert.equal(row.cells.map(c=>c.text).join(''),body);
  assert.equal(row.cells.find(c=>c.text==='---').components.length,3);
});

test('unchanged Xe pages shift every source edge after an earlier insertion, including ligature components',()=>{
  const old=tex('A\n\noffice'),source=tex('BA\n\noffice');
  const original=parse(old),doc=parse(source);
  const shared={...view,top:900};
  const ink=[glyph('o',10),glyph('ﬃ',15,8),glyph('c',23),glyph('e',28)];
  const second=page(ink,span(1,0,4,10,33));
  const head=page([glyph('A',10)],span(0,0,1,10,15));
  const first=page([glyph('B',10),glyph('A',15)],span(0,0,2,10,20));
  const prev=xeRows(old,original,[view,shared],[head,second],[head,second]);
  const previous={source:old,doc:original,views:[view,shared],rows:new Map([[original.blocks[1],[prev.lines[1]]]])};
  const next=xeRows(source,doc,[{...view},shared],[first,second],[first,second],previous);
  const l=next.lines[1];
  assert.equal(l.part,doc.blocks[1]);
  assert.equal(l.cells[1].components[0].from,source.indexOf('office')+1);
  assert.deepEqual(l.stops.map(p=>p.pos),prev.lines[1].stops.map(p=>p.pos+1));
  assert.equal(l.base,prev.lines[1].base);
});

test('Xe records inline math after xeCJK has resolved its boundary glue',()=>{
  for(const math of ['$r$','\\(r\\)']){
    const source=tex('半径为 '+math+' 的圆。');
    const inner=math.replace('r','<1A>r<1B>');
    const marked=xeProbe(source).replace(/\\special\{pdf:content \/Lnx(\d+[AB])[^}]+\}/g,'<$1>');
    assert.ok(marked.includes('半径为 '+inner+' 的圆。\\unskip<0B>'));
    const range=xeRanges(source,parse(source,{xe:true}))[1];
    assert.equal(source.slice(range.start,range.end),math);
  }
});

test('Xe checks quantized PDF positioning only at a TJ run split by a marker',()=>{
  // xdvipdfmx emitted [(...)) -277 (=)] at 10.5 bp in the clean pass.
  const glyphs=[glyph(')',267.553),{...glyph('=',274.5355),em:10.5,adjusted:true}];
  const clean=page(glyphs);
  const check=(attrs,marks=[{at:1}])=>bindXePage(clean,page([glyphs[0],
    {...glyphs[1],adjusted:false,first:true,x:274.553,...attrs}],marks));
  assert.ok(check({}));
  assert.ok(!check({},[{at:0}]));
  assert.ok(!check({first:false}));
  assert.ok(!check({y:60.0175}));
  assert.ok(!check({x:274.56}));
  assert.ok(!check({text:'+'}));
  glyphs[1].adjusted=false;
  assert.ok(!check({}));
});

test('Xe hard breaks take empty row stops from verified endpoints and interior marks',()=>{
  const body='\\strut{}\\\\\\\\';
  const marks=[span(0,0,0,12,6,60)[0],...span(1,0,0,8,8,76),span(0,0,0,12,6,94)[1]];
  const layout=mapped(body,[],marks);
  assert.deepEqual(layout.lines.map(l=>[l.x-view.left,l.base-view.top,l.stops.map(s=>s.pos-start)]),
    [[12,60,[0]],[8,76,[10]],[6,94,[12]]]);
  for(const [y,pos] of [[60,0],[76,10],[94,12]])assert.equal(hit(layout,75,y).pos,start+pos);
  // No extrapolation when the middle observation is absent, duplicated or out of order.
  for(const bad of [[marks[0],marks[3]],[...marks,marks[1]],marks.map(p=>p.key[0]==='1'?{...p,y:56}:p)])
    assert.equal(mapped(body,[],bad).lines.length,0);
});

test('A deep fraction followed by a high one retains both native extents',()=>{
  const marks=span(0,0,2,10,30);
  const layout=mapped('$a$ $b$',[glyph('a',12,5,70),glyph('b',22,5,50)],
    [marks[0],...span(1,0,1,10,19),...span(2,1,2,21,30),marks[1]]);
  const [row]=layout.lines;
  assert.deepEqual([row.y-view.top,row.y+row.height-view.top],[42,72]);
  assert.equal(hit(layout,13,71).cell.atom.bodyFrom,start+1);
});

test('A local size change lets the user click the ascenders of oversized letters',()=>{
  const marks=span(0,0,2,10,30);
  marks[0].em=10;
  const layout=mapped('AB',[glyph('A',10),{...glyph('B',16,14),em:26,up:22,down:6}],marks);
  assert.equal(hit(layout,18,40)?.pos,start+1);
  assert.equal(layout.lines[0].cells[1].height,28);
});

test('Canonically decomposed PDF glyphs form a single source grapheme',()=>{
  const accent={...glyph('\u0301',11,0,59),up:10};
  const layout=mapped('éa',[glyph('e',10),accent,glyph('a',15)],span(0,0,3,10,20));
  assert.deepEqual(layout.lines[0]?.stops.map(s=>s.pos-start),[0,1,2]);
  assert.equal(layout.lines[0].cells[0].width,5);
  assert.equal(mapped('éa',[glyph('e',10),{...accent,y:90},glyph('a',15)],span(0,0,3,10,20)).lines.length,0);
});

test('Compatibility lookalikes do not authorize editing a substituted glyph',()=>{
  for(const [source,text] of [['中１','1'],['中1','①'],['中kg','㎏']])
    assert.equal(mapped(source,[glyph('中',10),glyph(text,15)],span(0,0,2,10,20)).lines.length,0);
});

test('A leading explicit TeX space spans the gap from the actual observation to the first glyph',()=>{
  const layout=mapped('\\ A',[glyph('A',19)],span(0,0,1,10,24));
  assert.deepEqual(layout.lines[0].stops.map(s=>s.x-view.left),[10,19,24]);
  assert.equal(hit(layout,12).pos,start);
});

test('Protected output immediately after a paragraph takes precedence over the end-of-line margin',()=>{
  const layout=mapped('A\n\nB',[glyph('A',10),glyph('C',18)],[...span(0,0,1,10,15),...span(1,1,2,18,23)]);
  assert.equal(hit(layout,19),null);
  assert.equal(hit(layout,14).pos,start+1);
});

test('A verified column measure bounds trailing whitespace in a multicols paragraph',()=>{
  const body='\\begin{multicols}{2}A\\end{multicols}',source=tex(body);
  const ink=[glyph('A',10)],marks=span(0,0,1,10,15).map(m=>({...m,width:140}));
  const layout={...xeRows(source,parse(source,{xe:true}),[view],[page(ink)],[page(ink,marks)]),views:[view],areas:[]};
  assert.equal(hit(layout,90)?.pos,source.indexOf('A')+1);
  assert.equal(hit(layout,180),null);
});

test('A line next to the page edge cannot receive a click in the inter-page gap',()=>{
  const layout=mapped('A',[glyph('A',10,5,8)],span(0,0,1,10,15,8));
  assert.equal(hit(layout,11,-1),null);
});

test('No source stops for a nonfinite observation or a glyph with a negative advance',()=>{
  const marks=span(0,0,1,10,15);
  marks[0].x=Number.NaN;
  assert.equal(mapped('A',[glyph('A',10)],marks).lines.length,0);
  assert.equal(mapped('A',[glyph('A',10,-1)],span(0,0,1,10,15)).lines.length,0);
});

test('A shared PDF baseline never lends a discretionary hyphen to an explicit U+2010',()=>{
  const layout=mapped('a‐b',[glyph('a',10),glyph('‐',15),glyph('b',11,5,80)],span(0,0,3,10,16));
  assert.deepEqual(layout.lines.map(l=>l.cells.map(c=>c.text)),[['a','‐'],['b']]);
});

test('Adjacent control spaces use the actual internal Xe position, even for unequal widths',()=>{
  const body='A\\ \\ B',source=tex(body),outer=span(0,0,2,10,32);
  assert.equal(xeRanges(source,parse(source)).length,2);
  const layout=mapped(body,[glyph('A',10),glyph('B',27)],[outer[0],...span(1,1,1,19,19),outer[1]]);
  assert.deepEqual(layout.lines[0].cells.map(c=>c.width),[5,4,8,5]);
  assert.equal(hit(layout,20).pos,start+3);
});

test('Space observations preserve resident paragraph slots and repeated paragraphs',()=>{
  const body='中\\ \\ 文\n\nA\\space{}\\space{}B';
  const probe=xeProbe(tex(body));
  assert.deepEqual([...probe.matchAll(/\/Lnx(\d+[AB])H/g)].map(m=>m[1]),
    ['0A','2A','2B','0B','1A','3A','3B','1B']);
});
