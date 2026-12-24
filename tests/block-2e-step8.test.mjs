import test from 'node:test';
import assert from 'node:assert/strict';

import {kernelFloatParameters,planFloatColumn} from '../apps/web/latex/typeset-layout.mjs';
import {exportDocument} from '../apps/web/latex/packages.mjs';

const single={pageHeight:800,pageGap:20,marginTop:50,marginBottom:50,columns:1};
const double={...single,columns:2};
const pitch=single.pageHeight+single.pageGap;
const pageOf=(plan,index)=>Math.floor((plan.positions[index]+.01)/pitch);
const region=(plan,index)=>plan.pages.find(page=>page.index===index);
const text=(index,height=15,extra={})=>({index,height,text:true,...extra});
const float=(index,height,placement,extra={})=>({index,height,kind:'figure',placement,...extra});
const forced=value=>({index:-1,height:0,forceBreak:value});

test('P1013/P766/P787/P770/P324/P131 declarations are read from the preamble',()=>{
  const parameters=kernelFloatParameters(String.raw`\documentclass[twocolumn]{article}
\usepackage{stfloats}
\usepackage{dblfloatfix}
\usepackage[trace]{fewerfloatpages}
\usepackage[section,above]{placeins}
\usepackage{dpfloat}
\setcounter{dbltopnumber}{1}
\setcounter{dblbotnumber}{0}
\renewcommand{\floatpagekeepfraction}{.4}`,10);
  assert.equal(parameters.stfloats,true);
  assert.equal(parameters.dblfloatfix,true);
  assert.equal(parameters.spanBottom,true);
  assert.equal(parameters.floatPackageConflict,'stfloats+dblfloatfix');
  assert.equal(parameters.dbltopnumber,1);
  assert.equal(parameters.dblbotnumber,0);
  assert.equal(parameters.fewerfloatpages,true);
  assert.equal(parameters.floatPageTrace,true);
  assert.equal(parameters.floatPageKeepFraction,.4);
  assert.equal(parameters.placeins,true);
  assert.equal(parameters.placeinsSection,true);
  assert.equal(parameters.placeinsAbove,true);
  assert.equal(parameters.placeinsBelow,false);
  assert.equal(parameters.dpfloat,true);

  const none=kernelFloatParameters('\\documentclass{article}',10);
  assert.equal(none.spanBottom,false);
  assert.equal(none.dpfloat,false);
  assert.equal(none.placeins,false);
  assert.equal(none.fewerfloatpages,false);
});

test('the trace option stays in the preamble on export and is diagnostics only',()=>{
  const start='\\documentclass{article}\n\\usepackage[trace]{fewerfloatpages}\n\\begin{document}\n';
  const exported=exportDocument({start,end:'\\end{document}\n',eol:'\n'},'Text.\n',{});
  assert.match(exported,/\\usepackage\[trace\]\{fewerfloatpages\}/);
  assert.match(exported,/^Text\.$/m);
});

test('footnote insertions reduce capacity only in their own column',()=>{
  const sheet={pageHeight:120,pageGap:20,marginTop:10,marginBottom:10,columns:2};
  const content=[text(0,24,{footnoteHeight:20}),text(1,24),text(2,24),text(3,24),text(4,24)];
  const plan=planFloatColumn(content,sheet,{footnoteSep:8});
  assert.equal(plan.pageCount,1);
  assert.deepEqual(plan.columnAt,[0,0,0,1,1]);
  assert.deepEqual(plan.positions,[10,34,58,10,34]);
  assert.equal(plan.pages[0].columns[0].footnoteBottom,110);
  assert.ok(!Object.hasOwn(plan.pages[0].columns[1],'footnoteBottom'));
});

test('a heading follows its first line and the insertion needed by that line into the next column',()=>{
  const sheet={pageHeight:120,pageGap:20,marginTop:10,marginBottom:10,columns:2};
  const content=[
    text(0,60),
    text(1,20,{before:5,startInset:-2,keepWithNext:true}),
    text(2,15,{footnoteHeight:20}),
  ];
  const plan=planFloatColumn(content,sheet,{footnoteSep:8});
  assert.equal(plan.pageCount,1);
  assert.deepEqual(plan.columnAt,[0,1,1]);
  assert.deepEqual(plan.positions,[10,8,28]);
});

test('P1013 stfloats enables the page-wide bottom spanning queue only when loaded',()=>{
  const items=[
    text(0,15,{forceBreak:true}),text(1,15,{forceBreak:true}),
    float(2,100,'b',{span:true}),float(3,100,'b',{span:true}),float(4,100,'b',{span:true}),
    text(5),text(6,15,{forceBreak:true}),text(7),
  ];
  const withStfloats=planFloatColumn(items,double,{stfloats:true});
  assert.equal(region(withStfloats,1).floatPage,false);
  assert.deepEqual(region(withStfloats,1).wideBottom,[2,3]);
  assert.deepEqual(withStfloats.floatPages,[2]);
  assert.deepEqual(region(withStfloats,2).wideTop,[4]);
  assert.equal(pageOf(withStfloats,5),0);
  assert.equal(pageOf(withStfloats,7),1);

  const without=planFloatColumn(items,double,{});
  assert.ok(without.pages.every(page=>!page.wideBottom?.length));
  assert.equal(region(without,2).floatPage,true);
  assert.deepEqual(region(without,2).wideTop,[2,3,4]);
});

test('P766 dblfloatfix merges stfloats facilities instead of accumulating them',()=>{
  const items=[
    text(0,15,{forceBreak:true}),text(1,15,{forceBreak:true}),
    float(2,100,'b',{span:true}),text(3),text(4,15,{forceBreak:true}),text(5),
  ];
  const stfloats=planFloatColumn(items.map(item=>({...item})),double,{stfloats:true});
  const dblfloatfix=planFloatColumn(items.map(item=>({...item})),double,{dblfloatfix:true});
  const both=planFloatColumn(items.map(item=>({...item})),double,{stfloats:true,dblfloatfix:true});
  assert.deepEqual(dblfloatfix.positions,stfloats.positions);
  assert.deepEqual(both.positions,stfloats.positions);
  assert.deepEqual(region(dblfloatfix,1).wideBottom,[2]);
  assert.deepEqual(region(both,1).wideBottom,[2]);
});

test('double-column top spanning floats exhaust \\dbltopnumber and keep source order',()=>{
  const plan=planFloatColumn([
    float(0,100,'t',{span:true}),float(1,100,'t',{span:true}),float(2,100,'t',{span:true}),
    text(3,15,{forceBreak:true}),text(4,15,{forceBreak:true}),text(5),
  ],double,{stfloats:true});
  assert.deepEqual(region(plan,0).wideTop,[0,1]);
  assert.deepEqual(region(plan,1).wideTop,[2]);
  assert.equal(region(plan,0).floatPage,false);
  assert.equal(pageOf(plan,0),0);
  assert.equal(pageOf(plan,1),0);
  assert.equal(pageOf(plan,2),1);
});

test('double-column stars reject the top fraction, honour ! and never shrink into a column',()=>{
  const rejected=planFloatColumn([
    text(0),text(1,15,{forceBreak:true}),forced(true),float(2,600,'t',{span:true}),text(3),
  ],double,{stfloats:true,dbltopfraction:.7});
  assert.equal(pageOf(rejected,2),2);
  assert.equal(region(rejected,2).floatPage,true);
  assert.equal(rejected.columnAt[2],0);

  const bang=planFloatColumn([
    text(0),text(1,15,{forceBreak:true}),forced(true),float(2,600,'!t',{span:true}),text(3),
  ],double,{stfloats:true,dbltopfraction:.1});
  assert.equal(pageOf(bang,2),1);
  assert.deepEqual(region(bang,1).wideTop,[2]);
  assert.equal(region(bang,1).floatPage,false);
});

test('continuous large starred floats each take their own float page in order',()=>{
  const plan=planFloatColumn([
    text(0),float(1,690,'p',{span:true}),float(2,690,'p',{span:true}),text(3),
  ],double,{stfloats:true});
  assert.deepEqual(plan.floatPages,[1,2]);
  assert.equal(pageOf(plan,1),1);
  assert.equal(pageOf(plan,2),2);
  assert.ok(plan.positions[2]>plan.positions[1]);
  assert.equal(pageOf(plan,3),0);
});

test('\\clearpage flushes deferred spanning and column floats together',()=>{
  const plan=planFloatColumn([
    text(0),float(1,100,'p',{span:true}),float(2,100,'p'),forced('clear'),text(3),
  ],double,{floatpagefraction:.2,stfloats:true});
  assert.ok(plan.floatPages.length>=1);
  assert.ok(plan.floatPages.every(index=>region(plan,index).floatPage));
  assert.deepEqual(plan.floatPages,[1,2]);
  assert.equal(pageOf(plan,1),1);
  assert.equal(pageOf(plan,2),2);
  assert.equal(pageOf(plan,3),3);
});

test('P324 \\FloatBarrier flushes only when floats are held and P131 above/below stay distinct',()=>{
  const empty=planFloatColumn([text(0),forced('barrier'),text(1)],single,{placeins:true});
  assert.equal(empty.pageCount,1);
  assert.deepEqual(region(empty,0).body,[0,1]);

  const strict=planFloatColumn([text(0),float(1,100,'p'),forced('barrier'),text(2)],single,
    {placeins:true,floatpagefraction:.2});
  assert.deepEqual(strict.floatPages,[1]);
  assert.equal(pageOf(strict,1),1);
  assert.equal(pageOf(strict,2),2);

  const strictBottom=planFloatColumn([text(0),float(1,100,'b'),forced('barrier'),text(2)],single,
    {placeins:true,floatpagefraction:.2});
  assert.deepEqual(strictBottom.floatPages,[1]);
  assert.equal(pageOf(strictBottom,2),2);

  const relaxed=planFloatColumn([text(0),float(1,100,'b'),forced('barrier'),text(2)],single,
    {placeins:true,placeinsBelow:true,floatpagefraction:.2});
  assert.deepEqual(region(relaxed,0).bottom,[1]);
  assert.deepEqual(relaxed.floatPages,[]);
  assert.equal(pageOf(relaxed,2),0);

  const topItems=[text(0),forced('barrier'),float(1,100,'t'),text(2)];
  const suppressed=planFloatColumn(topItems,single,{placeins:true,topfraction:1});
  assert.deepEqual(region(suppressed,0).top,[]);
  assert.deepEqual(suppressed.floatPages,[1]);
  const above=planFloatColumn(topItems,single,{placeins:true,placeinsAbove:true,topfraction:1});
  assert.deepEqual(region(above,0).top,[1]);
});

test('P787 fewerfloatpages[trace] unravelling keeps the trace diagnostic and never hides a p-only float',()=>{
  const items=[text(0,600),float(1,400,'tbp'),text(2,200,{forceBreak:true}),text(3)];
  const fewer=planFloatColumn(items.map(item=>({...item})),single,
    {fewerfloatpages:true,floatPageTrace:true});
  assert.deepEqual(fewer.floatPages,[]);
  assert.equal(region(fewer,1).top[0],1);
  assert.ok(fewer.trace.some(line=>/fewerfloatpages: ----- current float page unraveled/.test(line)));

  const silent=planFloatColumn(items.map(item=>({...item})),single,{fewerfloatpages:true});
  assert.deepEqual(silent.trace,[]);

  const kernel=planFloatColumn(items.map(item=>({...item})),single,{});
  assert.deepEqual(kernel.floatPages,[1]);

  const pageOnly=planFloatColumn([text(0),float(1,400,'p'),text(2,500)],single,
    {fewerfloatpages:true,floatPageTrace:true});
  assert.deepEqual(pageOnly.floatPages,[1]);
});

test('P770 leftfullpage/fullpage form facing pairs on separate pages and start on an even page',()=>{
  const plan=planFloatColumn([
    float(0,700,'p',{fullPage:true,leftFullPage:true}),
    float(1,700,'p',{fullPage:true}),
  ],single,{dpfloat:true});
  assert.equal(region(plan,0).blank,true);
  assert.equal(pageOf(plan,0),1);
  assert.equal(pageOf(plan,1),2);
  assert.equal((pageOf(plan,0)+1)%2,0);
  assert.equal(pageOf(plan,0)+1,pageOf(plan,1));
  assert.deepEqual(plan.floatPages,[1,2]);

  const afterText=planFloatColumn([
    text(0),float(1,700,'p',{fullPage:true,leftFullPage:true}),
    float(2,700,'p',{fullPage:true}),
  ],single,{dpfloat:true});
  assert.equal(region(afterText,0).floatPage,false);
  assert.equal(pageOf(afterText,1),1);
  assert.equal(pageOf(afterText,2),2);
  assert.equal((pageOf(afterText,1)+1)%2,0);
});
