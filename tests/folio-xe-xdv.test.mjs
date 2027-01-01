import assert from 'node:assert/strict';
import test from 'node:test';
import {xeXdv} from '../apps/web/folio/xe-xdv.mjs';
import {bindXePage,matchesPdf} from '../apps/web/folio/xe-geometry.mjs';
import {xeRows} from '../apps/web/folio/xe-rows.mjs';
import {parse} from '../apps/web/folio/parse.mjs';
import {SP_PER_BP} from '../apps/web/src/typesetting/rtex/page-pixels.mjs';

const size={width:595.276,height:841.89};
const join=(...args)=>Buffer.concat(args.map(v=>typeof v==='number'?Buffer.of(v):v));
function num(n,bytes=4){
  const buf=Buffer.alloc(bytes);
  if(n<0)buf.writeIntBE(n,0,bytes);
  else buf.writeUIntBE(n,0,bytes);
  return buf;
}
const special=value=>join(239,Buffer.byteLength(value),Buffer.from(value));
const paper=special('pdf:pagesize width 597.50787pt height 845.04684pt');
const point=name=>special('pdf:content /Lnx'+name+' BMC EMC');
const mark=id=>point(id+'H754251D323255F690708W30953698');
const page=(...ops)=>join(139,num(1),Buffer.alloc(36),num(-1),paper,...ops,140);
test('MiKTeX rounds A4 MediaBox to hundredths of a bp',()=>{
  assert.equal(xeXdv(page(),{...size,width:595.28}).width,595.28);
  assert.throws(()=>xeXdv(page(),{...size,width:595.29}));
});
function font(id,name,subfont=0,flags=0){
  return join(252,num(id),num(690708),num(flags,2),Buffer.byteLength(name),Buffer.from(name),num(subfont));
}
function text(value,advance,positions,gids){
  const utf16=Buffer.from(value,'utf16le').swap16();
  return join(254,num(value.length,2),utf16,num(advance),num(gids.length,2),
    ...positions.map(x=>join(num(x),num(0))),...gids.map(n=>num(n,2)));
}
const latin=font(46,'D:/fonts/lmroman10-regular.otf');
const han=font(55,'C:\\Windows\\Fonts\\simsun.ttc');
const useLatin=171+46,useHan=171+55;
const digit=text('1',345354,[0],[82]);

test('Xe XDV uses actual XeTeX advances, scoped movement and paper origin, preserving the footer',()=>{
  // Positions and font metrics from two consecutive default-paper shipouts.
  const first=join(160,num(48508495),141,160,num(-50780892),160,num(48814812),
    141,160,num(-46521052),141,145,num(747419,3));
  const body=join(useHan,text('中',690708,[0],[1117]),text('文',690708,[0],[7095]));
  const footer=join(142,142,159,num(1966080,3),141,141,146,num(14670175),useLatin,digit,142,142,142);
  const clean=xeXdv(page(latin,han,first,body,footer),size);
  const marked=page(latin,han,first,point('Start'),mark('0A'),body,mark('0B'),point('Stop'),footer);
  const observed=xeXdv(join(0,marked,0).subarray(1,-1),size);
  assert.ok(bindXePage(clean,observed));
  assert.deepEqual(observed.limits,[{name:'LnxStart',at:0,mark:0},{name:'LnxStop',at:2,mark:2}]);
  assert.deepEqual(observed.ink.map(g=>[g.text,g.filename,g.subfont,g.gid,g.sizeSp,g.xSp,g.ySp]),[
    ['中','simsun.ttc',0,1117,690708,5483706,4757650],
    ['文','simsun.ttc',0,7095,690708,6174414,4757650],
    ['1','lmroman10-regular.otf',0,82,690708,19406462,53244782],
  ]);
  const [a,b]=observed.marks;
  assert.deepEqual([a.at,b.at,a.x,a.y,a.width,a.em,a.up,a.down],
    [0,2,clean.ink[0].x,clean.ink[0].y,30953698/SP_PER_BP,690708/SP_PER_BP,754251/SP_PER_BP,323255/SP_PER_BP]);
  const source='\\begin{document}\n中文\n\\end{document}';
  const {lines,targets}=xeRows(source,parse(source),[{left:0,top:0,scale:.75}],[clean],[observed]);
  assert.deepEqual(targets,[]);
  assert.deepEqual(lines.map(l=>l.cells.map(c=>c.text).join('')),['中文']);
  assert.deepEqual(lines[0].stops.map(s=>s.pos-source.indexOf('中')),[0,1,2]);
});

test('Xe XDV decodes a zero-ink paragraph without giving its page number a source address',()=>{
  const clean=xeXdv(page(latin,useLatin,digit),size);
  const probe=xeXdv(page(latin,mark('0A'),mark('0B'),useLatin,digit),size);
  const source='\\begin{document}\n\n\\end{document}';
  const {lines}=xeRows(source,parse(source),[{left:0,top:0,scale:.75}],[clean],[probe]);
  assert.equal(lines.length,1);
  assert.deepEqual(lines[0].cells,[]);
  assert.deepEqual(lines[0].stops,[{pos:source.indexOf('\\end{document}'),x:72}]);
});

test('Xe XDV restores w/x/y/z registers across pop but keeps the selected font',()=>{
  const bytes=page(latin,font(273,'/fonts/Test.ttc',3),useLatin,
    148,25,153,12,162,21,167,19,141,
    151,num(-15),155,num(-5,3),163,num(-9,2),170,num(-31),236,num(273,2),
    142,147,152,161,166,143,255,157,254,mark('0A'),text('𠀀',65536,[0],[140]),mark('0B'));
  const result=xeXdv(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.length),size);
  const [g]=result.ink;
  assert.deepEqual([g.filename,g.subfont,g.text,g.gid],['Test.ttc',3,'𠀀',140]);
  assert.equal(g.x,72+73/SP_PER_BP);
  assert.equal(g.y,72+78/SP_PER_BP);
  assert.equal(g.width,65536/SP_PER_BP);
});

test('Xe XDV preserves one-glyph ligatures and defers ambiguous cluster boundaries to the font',()=>{
  const run=text('office',1534063,[0,345354,920714,1227388],[81,123,43,50]);
  const {ink}=xeXdv(page(latin,useLatin,run,text('ffi',575360,[0],[123])),size);
  assert.deepEqual(ink.map(g=>g.text),[null,null,null,null,'ffi']);
  assert.deepEqual(ink.slice(0,4).map(g=>g.cluster),[0,1,2,3].map(index=>({text:'office',index,count:4})));
  assert.deepEqual(ink.map(g=>g.gid),[81,123,43,50,123]);
  assert.deepEqual(ink.map(g=>Math.round(g.width*SP_PER_BP)),[345354,575360,306674,306675,575360]);
});

test('Xe XDV refuses broken frames, missing glyph data and unsupported positioning',()=>{
  const sample=page(latin,useLatin,digit);
  for(let end=0;end<sample.length;end++)assert.throws(()=>xeXdv(sample.subarray(0,end),size));
  for(const bad of [
    join(sample,140),page(Buffer.alloc(2*1024*1024,138)),
    page(141),page(142),page(132,num(32),num(64)),page(250,251),
    page(latin,latin),page(font(1,'Test.otf',0,0x100)),page(useHan,digit),page(latin,digit),
    page(latin,useLatin,253,digit.subarray(5)),page(latin,useLatin,text('A',10,[0],[0])),
    page(latin,useLatin,text('AB',500,[200,100],[3,4])),page(latin,useLatin,text('\ud800',100,[0],[5])),
    page(point('Start')),page(point('Stop')),page(point('bad')),page(special('pdf:literal 0 0 cm')),
  ])assert.throws(()=>xeXdv(bad,size));
  assert.throws(()=>xeXdv(sample,{...size,width:612}));
});

function calibration(){
  const clean=xeXdv(page(latin,useLatin,digit),size);
  const probe=xeXdv(page(latin,useLatin,mark('0A'),digit,mark('0B')),size);
  const native={clean,probe};
  assert.ok(matchesPdf(native,clean,probe.marks));
  return {native,pdf:structuredClone(clean),marks:structuredClone(probe.marks)};
}
test('Resident calibration rejects a different glyph at the same coordinates and size',()=>{
  const {native,pdf,marks}=calibration();
  pdf.ink[0].text='2';
  assert.equal(matchesPdf(native,pdf,marks),false);
});
test('Resident observations must refer to the same side of a glyph, even for overprinted ink',()=>{
  const {native,pdf,marks}=calibration();
  marks[0].at=1;
  assert.equal(matchesPdf(native,pdf,marks),false);
});
test('A different strut or font size invalidates calibrated selection geometry',()=>{
  for(const key of ['em','up','down']){
    const {native,pdf,marks}=calibration();
    marks[0][key]+=3;
    assert.equal(matchesPdf(native,pdf,marks),false);
  }
});
