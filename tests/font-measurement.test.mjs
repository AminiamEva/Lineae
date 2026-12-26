import test from 'node:test';
import assert from 'node:assert/strict';
import {fontspecDeclarations, createFontMeasurement, fontResolution, mathArrayRegisters, mathFontDeclaration, mathFontContract, xeMathLayout12, xeMathWidth12} from '../apps/web/src/typesetting/font-measurement.mjs';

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
test('default Latin Modern glue preserves fractional advances with explicit Lua features',()=>{
  const element=()=>({
    style:{},setAttribute(){},append(){},replaceChildren(){},remove(){},
    getBoundingClientRect(){
      const em=parseFloat(this.style.fontSize||this.style.font);
      return {width:Math.ceil(.333*em*64)/64};
    },
  });
  const metrics=createFontMeasurement({},[],{createElement:element,createDocumentFragment:element,body:element()});
  metrics.select(lua,'');
  const font={...style,fontSize:'13px',fontFeatureSettings:'"liga" 1',fontVariationSettings:'normal'};
  assert.ok(Math.abs(metrics.measure(' ',font)-.333*13)<1/4096);
  // A variable face must be measured at its authored optical size.
  assert.equal(metrics.measure(' ',{...font,fontVariationSettings:'"opsz" 13'}),Math.ceil(.333*13*64)/64);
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
test('math font declarations record packages, raw options and literal math faces',()=>{
  const source=[
    String.raw`\usepackage[slash-delimiter=ascii,nabla=literal]{unicode-math}`,
    String.raw`\setmathfont{Latin Modern Math}`,
    String.raw`\setmathfont[range={\mathcal,\mathbfscr},Scale=1.1]{XITS Math}`,
    String.raw`\usepackage{amsmath,stix2}\usepackage{mathtools}`,
    String.raw`\setmathsfont(Digits,Latin)[Numbers={Lining,Proportional}]{Minion Pro}[Scale=0.9]`,
    String.raw`\usepackage{mathspec}`,
    String.raw`\begin{document}\usepackage{unicode-math}\end{document}`,
  ].join('\n');
  assert.deepEqual(mathFontDeclaration(source,'xelatex'),[
    {kind:'package',name:'unicode-math',options:'slash-delimiter=ascii,nabla=literal'},
    {kind:'face',command:'setmathfont',name:'Latin Modern Math',options:''},
    {kind:'face',command:'setmathfont',name:'XITS Math',options:'range={\\mathcal,\\mathbfscr},Scale=1.1'},
    {kind:'package',name:'stix2',options:''},
    {kind:'face',command:'setmathsfont',name:'Minion Pro',options:'Numbers={Lining,Proportional},Scale=0.9'},
    {kind:'package',name:'mathspec',options:''},
  ]);
  // Engine branches gate the record; a macro body or the document body does not.
  assert.deepEqual(mathFontDeclaration(
    '\\ifXeTeX\\usepackage{unicode-math}\\else\\usepackage{mathspec}\\fi','lualatex'),
    [{kind:'package',name:'mathspec',options:''}]);
  assert.deepEqual(mathFontDeclaration('\\newcommand{\\mathsetup}{\\usepackage{unicode-math}}'),[]);
  assert.deepEqual(mathFontDeclaration('\\usepackage{unicode-math}'),[{kind:'package',name:'unicode-math',options:''}]);
});
test('math font contract resolves registered faces and keeps mathspec separate',()=>{
  assert.equal(mathFontContract('', 'xelatex', []),null);
  assert.equal(mathFontContract('\\usepackage{amsmath}', 'xelatex', []),null);
  const lm={family:'Latin Modern Math',status:'loaded'};
  const plain=mathFontContract('\\usepackage{unicode-math}', 'xelatex', [lm]);
  assert.deepEqual({package:plain.package,options:plain.options,face:plain.face,status:plain.status},
    {package:'unicode-math',options:'',face:'Latin Modern Math',status:'loaded'});
  assert.ok(plain.diagnostics.some(d=>d.key==='math:package'&&d.value==='unicode-math'&&/MATH table/.test(d.reason)));
  assert.ok(plain.diagnostics.some(d=>d.key==='math:face'&&d.value==='Latin Modern Math'&&/measured editor formula/.test(d.reason)));
  // P1062 keeps the raw option text; slash and nabla are not redefined.
  const p1062=mathFontContract('\\usepackage[slash-delimiter=ascii,nabla=literal]{unicode-math}','xelatex',[lm]);
  assert.equal(p1062.options,'slash-delimiter=ascii,nabla=literal');
  assert.ok(p1062.diagnostics.some(d=>d.key==='math:options'&&d.value==='slash-delimiter=ascii,nabla=literal'&&/not redefined/.test(d.reason)));
  // A literal \setmathfont wins over the implied face; range= declarations do not.
  const declared=mathFontContract('\\usepackage{unicode-math}\n\\setmathfont[range={\\mathcal}]{Range Face}\n\\setmathfont{Declared Math}','xelatex',[]);
  assert.equal(declared.face,'Declared Math');
  assert.equal(declared.status,'missing');
  assert.ok(declared.diagnostics.some(d=>d.key==='math:face'&&d.value==='Declared Math'&&/not registered/.test(d.reason)));
  // stix2 implies its own face; mathspec stays unresolved without a literal face.
  const stix=mathFontContract('\\usepackage{stix2}','xelatex',[]);
  assert.equal(stix.face,'STIX Two Math');
  assert.equal(stix.status,'missing');
  const spec=mathFontContract('\\usepackage{mathspec}','xelatex',[]);
  assert.equal(spec.face,null);
  assert.equal(spec.status,'unresolved');
  assert.ok(spec.diagnostics.some(d=>d.key==='math:face'&&d.value==='mathspec'&&/text font/.test(d.reason)));
  // A registered face that is still loading stays provisional.
  const loading=mathFontContract('\\usepackage{unicode-math}','xelatex',[{family:'Latin Modern Math',status:'loading'}]);
  assert.equal(loading.status,'unloaded');
  // Only the first loaded package selects the contract; the rest stay in source.
  const both=mathFontContract('\\usepackage{mathspec}\\usepackage{unicode-math}','xelatex',[lm]);
  assert.equal(both.package,'mathspec');
  assert.ok(both.diagnostics.some(d=>d.key==='math:package-extra'&&d.value==='unicode-math'));
});
test('declared math packages suppress the fixed Computer Modern tables',()=>{
  const em=12*96/72.27;
  const contract=mathFontContract('\\usepackage{unicode-math}','xelatex',[]);
  assert.ok(Math.abs(xeMathWidth12('C',em)-9.26823*96/72.27)<.0002);
  assert.ok(xeMathLayout12('C',em)?.width>0);
  assert.equal(xeMathWidth12('C',em,contract),null);
  assert.equal(xeMathLayout12('C',em,contract),null);
});
test('reads literal font names and OpenType options on either side of the name',()=>{
  assert.deepEqual(fontspecDeclarations(tex),[
    {command:'setmainfont',name:'lmroman10-regular.otf',options:'Ligatures=Common'},
    {command:'setmainjfont',name:'FandolSong-Regular.otf',options:'JFM=quanjiao'},
  ]);
});
test('reads CJK sans/mono families, family-defining commands and top-level fontspec',()=>{
  const source=[
    String.raw`\setCJKsansfont[BoldFont=FandolHei-Bold.otf]{FandolHei-Regular.otf}`,
    String.raw`\setCJKmonofont{FandolSong-Regular.woff2}`,
    String.raw`\setCJKfamilyfont{zhsong}[BoldFont=FandolSong-Bold.woff2]{FandolSong-Regular.woff2}[ItalicFont=Italic]`,
    String.raw`\newCJKfontfamily[bold]\songti[BoldFont=B]{S}[FallBack=FB]`,
    String.raw`\newfontfamily\myfam[Scale=1.2]{lmroman12-regular.otf}[Ligatures=NoCommon]`,
    String.raw`\newfontfamily{\braced}{lmroman10-regular.otf}`,
    String.raw`\fontspec[Kerning=Off]{lmroman10-regular.otf}`,
  ].join('\n');
  assert.deepEqual(fontspecDeclarations(source,'xelatex'),[
    {command:'setCJKsansfont',name:'FandolHei-Regular.otf',options:'BoldFont=FandolHei-Bold.otf'},
    {command:'setCJKmonofont',name:'FandolSong-Regular.woff2',options:''},
    {command:'setCJKfamilyfont',family:'zhsong',name:'FandolSong-Regular.woff2',options:'BoldFont=FandolSong-Bold.woff2,ItalicFont=Italic'},
    {command:'newCJKfontfamily',family:'songti',name:'S',options:'bold,BoldFont=B'},
    {command:'newfontfamily',family:'myfam',name:'lmroman12-regular.otf',options:'Scale=1.2,Ligatures=NoCommon'},
    {command:'newfontfamily',family:'braced',name:'lmroman10-regular.otf',options:''},
    {command:'fontspec',name:'lmroman10-regular.otf',options:'Kerning=Off'},
  ]);
  // The engine branch and \begin{document} also gate the new commands.
  assert.deepEqual(fontspecDeclarations(
    '\\ifXeTeX\\newfontfamily\\xe{FandolSong-Regular.woff2}\\fi\\newfontfamily\\all{S}','lualatex'),
    [{command:'newfontfamily',family:'all',name:'S',options:''}]);
  assert.deepEqual(fontspecDeclarations('\\fontspec{A}\n\\begin{document}\n\\fontspec{B}'),
    [{command:'fontspec',name:'A',options:''}]);
  // A non-command family argument or an unbalanced group stays unrecorded.
  assert.deepEqual(fontspecDeclarations('\\newfontfamily{notacmd}{S}'),[]);
  assert.deepEqual(fontspecDeclarations('\\setCJKfamilyfont{zhsong}{unclosed'),[]);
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

test('resolves declared families and four shapes against registered faces only',()=>{
  const faces=[
    {family:'Latin Modern Roman 12',style:'normal',weight:'400',status:'loaded'},
    {family:'Latin Modern Roman 12',style:'normal',weight:'700',status:'loaded'},
    {family:'Latin Modern Roman 12',style:'italic',weight:'400',status:'loaded'},
    {family:'FandolSong',style:'normal',weight:'400',status:'loaded'},
    {family:'FandolSong',style:'normal',weight:'700',status:'loaded'},
    {family:'KaiTi',style:'normal',weight:'400',status:'loaded'},
    {family:'Loading Serif',style:'normal',weight:'400',status:'loading'},
  ];
  const contract={
    serif:'Latin Modern Roman 12', sans:'Latin Modern Sans', mono:null, cjk:'FandolSong',
    shapes:{serif:{bold:null,italic:null,boldItalic:null},sans:{bold:null,italic:null,boldItalic:null},
      mono:{bold:null,italic:null,boldItalic:null},cjk:{bold:'FandolSong',italic:'KaiTi',boldItalic:null}},
    cjkFeatures:{}, scale:{serif:1,sans:null,mono:null,cjk:1},
    source:{serif:'setmainfont',sans:'setsansfont',mono:null,cjk:'setCJKmainfont'},
  };
  const {roles,diagnostics}=fontResolution(contract,faces);
  assert.equal(roles.serif.shapes.regular.status,'loaded');
  assert.equal(roles.serif.shapes.bold.status,'loaded');
  assert.equal(roles.serif.shapes.italic.status,'loaded');
  assert.equal(roles.serif.shapes.boldItalic.status,'missing');
  // The family's own bold face wins over the explicitly declared one.
  assert.equal(roles.cjk.shapes.bold.status,'loaded');
  // Only a missing shape falls back to its explicitly declared same-role face.
  assert.equal(roles.cjk.shapes.italic.status,'declared');
  assert.equal(roles.cjk.shapes.boldItalic.status,'missing');
  // A platform font with the same name is never the declared font.
  assert.equal(roles.sans.shapes.regular.status,'missing');
  assert.ok(diagnostics.some(d=>d.key==='font:sans'&&d.value==='Latin Modern Sans'));
  assert.ok(diagnostics.some(d=>d.key==='shape:serif:boldItalic'&&d.value==='Latin Modern Roman 12'));
  assert.ok(diagnostics.some(d=>d.key==='shape:cjk:boldItalic'));
  assert.ok(!diagnostics.some(d=>d.key==='font:serif'));
  // A declared face that is still loading reports provisional widths.
  const loading=fontResolution({...contract,serif:'Loading Serif'},faces);
  assert.equal(loading.roles.serif.shapes.regular.status,'unloaded');
  assert.ok(loading.diagnostics.some(d=>d.key==='shape:serif:regular'&&/loadingdone/.test(d.reason)));
  // Recorded but unapplied Scale and unexpanded fallback chains stay visible.
  const scaled=fontResolution({...contract,scale:{serif:1.2,sans:null,mono:null,cjk:null},
    cjkFeatures:{FallBack:'FandolSong-Bold.otf'}},faces);
  assert.ok(scaled.diagnostics.some(d=>d.key==='scale:serif'&&d.value==='1.2'));
  assert.ok(scaled.diagnostics.some(d=>d.key==='cjk-fallback'&&d.value==='FandolSong-Bold.otf'));
  assert.equal(fontResolution(undefined,faces),null);
});

test('local font declarations keep their source and report diagnostics',()=>{
  const declared=[
    {command:'newfontfamily',family:'myfam',name:'lmroman12-regular.otf',options:''},
    {command:'setCJKfamilyfont',family:'zhsong',name:'FandolSong-Regular.woff2',options:''},
    {command:'setmainfont',name:'lmroman10-regular.otf',options:''},
  ];
  const {diagnostics}=fontResolution({cjkFeatures:{}}, [], declared);
  assert.ok(diagnostics.some(d=>d.key==='newfontfamily'&&d.value==='myfam'));
  assert.ok(diagnostics.some(d=>d.key==='setCJKfamilyfont'&&d.value==='zhsong'));
  assert.ok(!diagnostics.some(d=>d.key==='setmainfont'));
});

test('select resolves the profile contract and face status invalidates cached widths',()=>{
  const face={family:'FandolSong',style:'normal',weight:'400',status:'loading'};
  const faces=new Set([face]);
  const calls=[];
  const metrics=createFontMeasurement({font:'',measureText(text){calls.push(text);return {width:text.length};}},faces);
  const profile={engine:'xelatex',version:2,fonts:{
    cjk:'FandolSong',
    shapes:{serif:{bold:null,italic:null,boldItalic:null},sans:{bold:null,italic:null,boldItalic:null},
      mono:{bold:null,italic:null,boldItalic:null},cjk:{bold:null,italic:null,boldItalic:null}},
    cjkFeatures:{},scale:{serif:null,sans:null,mono:null,cjk:null},source:{cjk:'setCJKmainfont'},
  }};
  const cjkStyle={...style,font:'13px "FandolSong"',fontFamily:'"FandolSong"'};
  const first=metrics.select(profile,'');
  assert.equal(first.roles.cjk.shapes.regular.status,'unloaded');
  metrics.measure(office,cjkStyle);
  face.status='loaded';
  assert.equal(metrics.select(profile,'').roles.cjk.shapes.regular.status,'loaded');
  metrics.measure(office,cjkStyle);
  metrics.measure(office,cjkStyle);
  assert.equal(calls.filter(text=>text===office).length,2);
  // The size is part of the width cache key.
  metrics.measure(office,{...cjkStyle,font:'26px "FandolSong"'});
  assert.equal(calls.filter(text=>text===office).length,3);
  // A profile without the font contract keeps the plain measurement API.
  assert.equal(metrics.select(xe,tex),null);
});
test('math array lengths follow literal preamble assignments in the active engine branch', () => {
  const source = [
    '\\setlength{\\arraycolsep}{4pt}',
    '\\ifXeTeX',
    '\\setlength{\\arraycolsep}{2.5pt}',
    '\\else',
    '\\setlength{\\jot}{0pt}',
    '\\fi',
    '\\newcommand{\\change}{\\setlength{\\arraycolsep}{6pt}}',
    '\\setlength{\\arraycolsep}{\\baselineskip}',
    '\\begin{document}',
    '\\setlength{\\arraycolsep}{7pt}',
  ].join('\n');
  assert.deepEqual(mathArrayRegisters(source.replace('\\setlength{\\arraycolsep}{\\baselineskip}', ''), 'xelatex'),
    {arraycolsep: {dimension: 2.5, unit: 'pt'}});
  assert.deepEqual(mathArrayRegisters(source, 'xelatex'), {});
  assert.deepEqual(mathArrayRegisters(source, 'lualatex'), {jot: {dimension: 0, unit: 'pt'}});
});
