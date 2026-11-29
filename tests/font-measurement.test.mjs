import test from 'node:test';
import assert from 'node:assert/strict';
import {fontspecDeclarations, createFontMeasurement, xeMathWidth12} from '../apps/web/src/typesetting/font-measurement.mjs';

const xe={engine:'xelatex',version:1}, lua={engine:'lualatex',version:1};
const style={font:'13px "Latin Modern Roman"', fontFamily:'"Latin Modern Roman"', letterSpacing:'normal'};
const office='office AV';
test('explicit OpenType features measure each new fragment in one browser layout per paragraph',()=>{
  let writes=0,flushes=0,dirty=false,reads=0;
  const element=()=>({
    style:{},setAttribute(){},append(){writes++;dirty=true;},replaceChildren(){dirty=true;},remove(){},
    getBoundingClientRect(){if(dirty)flushes++;dirty=false;reads++;return {width:this.textContent.length*1.5};},
  });
  const dom={createElement:element,createDocumentFragment:()=>({append(){}}),body:element()};
  const metrics=createFontMeasurement({},[],dom);
  metrics.select(lua,'');
  const variant={...style,fontVariantLigatures:'common-ligatures'};
  const words=['office','AV','office','ffi','a'];
  const measureWords=measure=>words.map(word=>measure(word,variant));
  assert.deepEqual(metrics.batch(measureWords),[9,3,9,4.5,1.5]);
  assert.equal(flushes,1);
  assert.equal(reads,4);
  const originalWrites=writes;
  metrics.batch(measureWords);
  assert.equal(writes,originalWrites);
  assert.equal(reads,4);
});
const tex=[
  '\\setmainfont[Ligatures=Common]{lmroman10-regular.otf}',
  '% \\setmainfont{unused}',
  '\\setmainjfont{FandolSong-Regular.otf}[JFM=quanjiao]',
  '\\newcommand{\\showexample}{\\setmainfont{Unused Font}}',
].join('\n');
function fixture() {
  const calls=[];
  const face={family:'Latin Modern Roman',style:'normal',weight:'400',status:'loaded'};
  const faces=new Set([face]);
  const metrics=createFontMeasurement({
    font:'',measureText(text){calls.push(text); return {width:text.length*1.125};},
  },faces);
  return {metrics,face,faces,count:()=>calls.filter(text=>text===office).length};
}
test('XeLaTeX simple math boxes use the default Computer Modern TFM advances',()=>{
  const em=12*96/72.27;
  for(const [latex,points] of [
    ['R_1=456.2\\,\\Omega',66.74854],
    ['C_2=0.8\\,\\mu\\mathrm{F}',60.71295],
    ['C',9.26823],
    ['C=0.5\\,\\mu\\mathrm{F}',56.8247],
    ['g',6.05688],
    ['f_2',10.54169],
    ['f_2<f_1',36.88873],
    ['f_2>f_1',36.88873],
    ['\\gamma_2\\ll\\gamma_1',40.35605],
    ['f_2\\approx4762',50.04137],
    ['\\omega',7.74713],
    ['\\omega_2',12.06664],
    ['\\mathcal{PT}',18.9191],
    ['\\gamma_1/g',22.77655],
    ['R_{1\\text{实际}}=R_{1\\text{电阻箱}}+56.2\\,\\Omega',129.03922],
  ])assert.ok(Math.abs(xeMathWidth12(latex,em)-points*96/72.27)<.0002,latex);
  assert.equal(xeMathWidth12('\\frac{a}{b}',em),null);
  assert.equal(xeMathWidth12('x^2',em),null);
  assert.equal(xeMathWidth12('C',10*96/72.27),null);
});
test('reads literal font names and OpenType options on either side of the name',()=>{
  assert.deepEqual(fontspecDeclarations(tex),[
    {command:'setmainfont',name:'lmroman10-regular.otf',options:'Ligatures=Common'},
    {command:'setmainjfont',name:'FandolSong-Regular.otf',options:'JFM=quanjiao'},
  ]);
});
test('switching engine in either direction or changing profile version requires a fresh measurement',()=>{
  const {metrics,count}=fixture();
  for(const [i,profile] of [xe,lua,xe,{...xe,version:2}].entries()){
    metrics.select(profile,tex);
    metrics.measure(office,style);
    assert.equal(count(),i+1);
    metrics.select(profile,tex);
    metrics.measure(office,style);
    assert.equal(count(),i+1);
  }
});
test('font identity follows the selected engine branch and skips unresolved conditionals',()=>{
  const source='\\ifXeTeX\\setCJKmainfont{Xe}\\else\\setmainjfont{Lua}\\fi\n'
    +'\\ifdraft\\setmainfont{Draft}\\else\\setmainfont{Release}\\fi';
  assert.deepEqual(fontspecDeclarations(source,'xelatex').map(d=>d.name),['Xe']);
  assert.deepEqual(fontspecDeclarations(source,'lualatex').map(d=>d.name),['Lua']);
});
test('font file, fontspec features, browser face identity and run features isolate widths',()=>{
  const {metrics,face,faces,count}=fixture();
  for(const source of [tex,tex.replace('lmroman10','lmroman12'),tex.replace('Common','NoCommon')]){
    metrics.select(xe,source);
    metrics.measure(office,style); metrics.measure(office,style);
  }
  assert.equal(count(),3);
  faces.delete(face);faces.add({...face});
  metrics.select(xe,tex.replace('Common','NoCommon'));metrics.measure(office,style);
  assert.equal(count(),4);
  const off={...style,fontFeatureSettings:'"liga" 0'};
  metrics.measure(office,off);metrics.measure(office,off);
  assert.equal(count(),5);
  metrics.clear();metrics.measure(office,off);
  assert.equal(count(),6);
});
