import test from 'node:test';
import assert from 'node:assert/strict';
import {typesetProfile} from '../apps/web/latex/typeset-layout.mjs';
import {resolveCjkOptions,paragraphParameters} from '../apps/web/src/typesetting/paragraph-parameters.mjs';
import {zijuFraction} from '../apps/web/src/typesetting/cjk-glue.mjs';

const profile=code=>typesetProfile('\\documentclass{article}\n'+code+'\n\\begin{document}\n',undefined,'xelatex');
const near=(a,b)=>assert.ok(Math.abs(a-b)<.01,a+' vs '+b);
const baseline=code=>parseFloat(profile(code).lineHeight)*72.27/72;
const indent=code=>parseFloat(profile(code).paragraphIndent)*72.27/72;
const gap=code=>profile(code).parskipPx*72.27/96;
const cjk=code=>resolveCjkOptions(code,{enabled:true});

test('P01 stop a direct length before the next command',()=>{
  near(gap('\\parskip=8pt \\parindent=27pt'),8);
  near(gap('\\parskip=11pt\\relax'),11);
  near(gap('\\parskip=4pt plus 2pt minus 1pt\\parindent=20pt'),4);
});
test('P02 baselinestretch takes effect at the definition in source order',()=>{
  near(baseline('\\renewcommand{\\baselinestretch}{1.3}'),15.6);
  near(baseline('\\linespread{1.2}\\renewcommand*{\\baselinestretch}{2}'),24);
  near(baseline('\\renewcommand \\baselinestretch {1.2}'),14.4);
  near(baseline('\\newcommand{\\unused}{\\renewcommand{\\baselinestretch}{2}}'),12);
});
test('P03 assigning parskip does not load the package',()=>{
  near(gap('\\setlength{\\parskip}{5pt}\\usepackage{parskip}'),6);
  const source='\\setlength{\\parskip}{10pt}\\usepackage[skip=3pt,indent=22pt]{parskip}';
  near(gap(source),3);near(indent(source),22);
  near(gap(source+'\\setlength{\\parskip}{11pt}'),11);
});
test('P04 inactive settings cannot change CJK punctuation, spacing or line breaks',()=>{
  const setting='\\xeCJKsetup{PunctStyle=plain,CJKspace=true,CheckSingle=true}';
  for(const text of ['\\newcommand{\\unused}{'+setting+'}','\\def\\foo{'+setting+'}',
    '\\iffalse'+setting+'\\fi','{'+setting+'}','\\begingroup'+setting+'\\endgroup']){
    const result=cjk(text);
    assert.equal(result.punctStyle,'quanjiao');
    assert.equal(result.cjkSpace,false);
    assert.equal(result.checkSingle,false);
  }
  assert.equal(cjk(setting).punctStyle,'plain');
});
test('P05 grouped false restores xeCJK space removal',()=>{
  const options=cjk('\\xeCJKsetup{CJKspace=true}\\xeCJKsetup{CJKspace={false},RubberPunctSkip={false}}');
  assert.equal(options.cjkSpace,false);
  assert.equal(options.rubberPunctSkip,false);
});
test('P06 only options forwarded before the first load apply',()=>{
  const pass='\\PassOptionsToPackage{skip=20pt}{parskip}';
  near(gap(pass+'\\usepackage{parskip}'),20);
  near(gap('\\usepackage{parskip}'+pass),6);
  near(gap(pass+'\\usepackage[skip=4pt]{parskip}'),4);
  near(baseline('\\PassOptionsToPackage{doublespacing}{setspace}\\usepackage{setspace}'),20.004);
});
test('P07 comments in dimensions join the next physical line',()=>{
  for(const eol of ['\n','\r\n','\r'])
    near(indent('\\setlength{\\parindent}{1% note'+eol+'8pt}'),18);
});
test('P08 setspace processes options in declaration order',()=>{
  near(baseline('\\usepackage[doublespacing,singlespacing]{setspace}'),20.004);
  near(baseline('\\usepackage[onehalfspacing,singlespacing]{setspace}'),15);
});
test('P09 repeated package load does not replay original spacing',()=>{
  const load='\\usepackage[onehalfspacing]{setspace}';
  near(baseline(load+'\\doublespacing'+load),20.004);
});
test('P10 parskip bare indent preserves the current register',()=>{
  near(indent('\\setlength{\\parindent}{3em}\\usepackage[indent]{parskip}'),30);
});
test('P11 ctex ziju takes positive or negative character width fractions',()=>{
  for(const amount of ['0.2','-0.1','.25','0'])
    assert.equal(zijuFraction(cjk('\\ziju{'+amount+'}').ziju,{em:10}),Number(amount));
});
test('P12 CJK spacing declarations tolerate whitespace between arguments',()=>{
  for(const command of ['\\renewcommand{\\CJKecglue} {}','\\renewcommand*{\\CJKecglue}{}','\\def\\CJKecglue{}'])
    assert.equal(cjk(command).cjkEcGlue.width,'0pt');
});
test('P13 final-line glue follows the package load and subsequent assignments',()=>{
  const fill=source=>paragraphParameters(source,null,true).parfillskip.width;
  const load='\\usepackage[parfill=50pt]{parskip}';
  assert.equal(fill('\\parfillskip=5pt plus 1fil\n'+load),'50pt');
  assert.equal(fill(load+'\\setlength{\\parfillskip}{11pt plus 1fil}'),'11pt');
  assert.equal(fill('\\PassOptionsToPackage{parfill=50pt}{parskip}\\usepackage{parskip}'),'50pt');
});
