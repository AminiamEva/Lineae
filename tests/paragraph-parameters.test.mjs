import {getTypesettingProfile} from '../apps/web/src/typesetting/engine-profile.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {xeDisplayParameters,xeMathOptions,texDimension as texLength} from '../apps/web/src/typesetting/paragraph-parameters.mjs';

test('XeLaTeX AMS options apply in package declaration order',()=>{
  const preamble='\\documentclass[reqno]{article}\n% \\usepackage[nointlimits]{amsmath}\n';
  assert.deepEqual(xeMathOptions(preamble+'\\usepackage[leqno,intlimits]{amsmath}'),{numberOnLeft:false,intLimits:true});
  assert.deepEqual(xeMathOptions(preamble+'\\usepackage[reqno,leqno,intlimits,nointlimits]{amsmath}'),
    {numberOnLeft:false,intLimits:false});
  assert.deepEqual(xeMathOptions(preamble+'\\ifx\\x\\y\\usepackage[intlimits]{amsmath}\\fi'),{});
  const forwarded='\\documentclass{article}\n\\ifdefined\\directlua\\PassOptionsToPackage{fontset=fandol}{ctex}\\fi\n'+
    '\\PassOptionsToPackage{leqno}{amsmath}\n\\usepackage[intlimits]{mathtools}';
  assert.deepEqual(xeMathOptions(forwarded),{numberOnLeft:true,intLimits:true});
  assert.equal(xeMathOptions('\\usepackage[fleqn]{amsmath}').flushLeft,true);
  const custom='\\usepackage[fleqn]{amsmath}\n\\setlength{\\mathindent}{10pt}\n'+
    '\\ifdefined\\directlua\\setlength{\\parindent}{20pt}\\fi';
  assert.equal(xeMathOptions(custom).mathIndent,texLength('10pt'));
  assert.equal(xeMathOptions(custom.replace('10pt','\\anotherlength')).mathIndent,undefined);
  assert.equal(xeMathOptions(custom+'\n\\setlength{\\mathindent}{\\anotherlength}').mathIndent,undefined);
});

test('XeLaTeX display lengths retain only standard defaults and explicit local dimensions',()=>{
  for(const size of [10,11,12]){
    const params=xeDisplayParameters(size);
    assert.equal(params.abovedisplayskip,texLength(size+'pt'));
    assert.equal(params.belowdisplayskip,params.abovedisplayskip);
    assert.equal(params.abovedisplayshortskip,0);
    assert.equal(params.belowdisplayshortskip,texLength(size===10?'6pt':'6.5pt'));
  }
  const local=xeDisplayParameters(11,'\\setlength{\\linewidth}{23cm}\n\\abovedisplayskip=5pt\n\\belowdisplayskip=\\mylength');
  assert.equal(local.linewidth,texLength('23cm'));
  assert.equal(local.abovedisplayskip,texLength('5pt'));
  assert.equal(local.belowdisplayskip,null);
  assert.equal(xeDisplayParameters(11,'\\iftrue\\abovedisplayskip=5pt\\fi').abovedisplayskip,null);
});
import {texDimension} from '../apps/web/src/typesetting/paragraph-parameters.mjs';
import {canonicalLanguage,microtypeParameters,paragraphParameters as resolveParagraphParameters,resolveLanguageOptions} from '../apps/web/src/typesetting/paragraph-parameters.mjs';
import {readFileSync} from 'node:fs';
const {paragraphParameters} = getTypesettingProfile('xelatex');
const classification=JSON.parse(readFileSync(new URL('./fixtures/xelatex-1c/classification.json',import.meta.url),'utf8'));

test('XeLaTeX uses only direct paragraph registers outside definitions and conditionals',()=>{
 const source=String.raw`
\tolerance=450
\spaceskip=4pt plus 2pt minus 1pt
\ifdefined\XeTeXversion\tolerance=12\else\tolerance=13\fi
\def\demo#1{\tolerance=14}
\newif\ifdemo
\ifdemo\spaceskip=6pt\fi
\usepackage[option=\tolerance=15]{unknown}
\begingroup\tolerance=16\endgroup
`.trim();
 assert.equal(paragraphParameters(source).tolerance,450);
 assert.deepEqual(paragraphParameters(source).spaceSkip,{width:'4pt',stretch:'2pt',shrink:'1pt'});
});

test('stock two-column classes use the LaTeX paragraph defaults in declaration order',()=>{
 for(const engine of ['xelatex','lualatex']){
  const parameters=getTypesettingProfile(engine).paragraphParameters;
  const article='\\documentclass[twocolumn]{article}';
  const book='\\documentclass[11pt,twocolumn]{book}';
  const report='\\documentclass[12pt,twocolumn]{report}';
  for(const [source,stretch] of [[article,30],[book,32.85],[report,36]]){
   const layout=parameters(source);
   assert.deepEqual([layout.pretolerance,layout.tolerance],[100,9999]);
   assert.equal(Number.parseFloat(layout.emergency),stretch);
  }
  const layout=source=>{const p=parameters(source);return [p.tolerance,p.emergency];};
  assert.deepEqual(layout('\\documentclass{article}'),[200,undefined]);
  assert.deepEqual(layout(article+'\\n\\fussy'),[200,'0pt']);
  assert.deepEqual(layout(article+'\\n\\tolerance=550 \\setlength{\\emergencystretch}{5pt}'),[550,'5pt']);
  assert.deepEqual(layout(article+'\\n\\setlength{\\emergencystretch}{5pt}\\emergencystretch=4pt'),[9999,'4pt']);
  assert.deepEqual(layout(article+'\\n\\tolerance=550 \\emergencystretch=5pt \\sloppy'),[9999,'3em']);
  assert.equal(layout(article+'\\n\\newcommand{\\local}{\\fussy}\\iftrue\\fussy\\fi')[0],9999);
 }
});

test('TeX dimensions distinguish TeX pt from CSS bp and preserve glue orders',()=>{
 assert.equal(texDimension('1in'),96);assert.equal(texDimension('72.27pt'),96);assert.equal(texDimension('72bp'),96);assert.equal(texDimension('2em',14),28);
 const p=paragraphParameters('\\spaceskip=4pt plus 2pt minus 1pt\n\\tolerance=500\n% \\tolerance=1');
 assert.equal(p.tolerance,500);assert.deepEqual(p.spaceSkip,{width:'4pt',stretch:'2pt',shrink:'1pt'});
});
test('hyphenation exceptions and minima are explicit layout inputs',()=>{
 const p=paragraphParameters('\\hyphenation{op-ti-mi-za-tion type-set-ting} \\lefthyphenmin=3 \\exhyphenpenalty=75');
 assert.deepEqual(p.exceptions.get('optimization'),['op','ti','mi','za','tion']);assert.equal(p.leftHyphenMin,3);assert.equal(p.exHyphenPenalty,75);
});

// babel's main language is main=<lang> when present, else the last language
// option. Non-language options are reported, never guessed; a non-English main
// language turns hyphenation off instead of quietly applying English patterns.
const BABEL_MAIN={
 P012:['ngerman','none'],P026:['english','english'],P059:['english','english'],P143:[null,'english'],
 P189:['english','english'],P190:['russian','none'],P215:['english','english'],P216:['english','english'],
 P364:['english','english'],P365:['english','english'],P648:['spanish','none'],P649:['ngerman','none'],
 P650:['french','none'],P651:['french','none'],P652:['italian','none'],P653:['german','none'],
 P654:['english','english'],P655:['english','english'],P656:['english','english'],P657:['english','english'],
 P658:['english','english'],P659:['english','english'],P660:['polish','none'],P661:['english','english'],
 P662:['spanish','none'],P663:['english','english'],
};
test('every babel ID resolves its main language without guessing',()=>{
 const rows=classification.packages.filter(row=>row.step===5&&row.name==='babel');
 assert.equal(rows.length,26);
 for(const row of rows){
  const source=String.raw`\documentclass{article}
\usepackage`+(row.options?`[${row.options}]`:'')+String.raw`{babel}`;
  const result=resolveLanguageOptions(source);
  assert.deepEqual([result.language,result.hyphenation],BABEL_MAIN[row.id],row.id+' '+row.options);
 }
 // activeacute/es-tabla/nil are options, not languages; no options is no language.
 for(const [options,reason] of [['activeacute,spanish','activeacute'],['spanish,es-tabla','es-tabla'],['main=UKenglish,nil','nil']])
  assert.ok(resolveLanguageOptions(`\\usepackage[${options}]{babel}`).diagnostics.some(d=>d.value.includes(reason)),options);
 assert.ok(resolveLanguageOptions(String.raw`\usepackage{babel}`).diagnostics.some(d=>d.key==='babel'));
 assert.ok(resolveLanguageOptions(String.raw`\usepackage[ngerman]{babel}`).diagnostics.every(d=>typeof d.reason==='string'));
});
test('polyglossia main language comes from setmainlanguage or setdefaultlanguage',()=>{
 assert.equal(resolveLanguageOptions(String.raw`\usepackage{polyglossia}
\setmainlanguage{french}`).language,'french');
 assert.equal(resolveLanguageOptions(String.raw`\usepackage{polyglossia}
\setdefaultlanguage[variant=british]{english}`).language,'english');
 const unknown=resolveLanguageOptions(String.raw`\usepackage{polyglossia}
\setmainlanguage{klingon}`);
 assert.equal(unknown.language,null);assert.equal(unknown.hyphenation,'none');
 const P976=resolveLanguageOptions(String.raw`\usepackage{polyglossia}`);
 assert.equal(P976.language,null);assert.equal(P976.hyphenation,'english');
 assert.ok(P976.diagnostics.some(d=>d.key==='polyglossia'));
 // Unknown babel languages never fall back to English.
 const klingon=resolveLanguageOptions(String.raw`\usepackage[klingon]{babel}`);
 assert.equal(klingon.language,null);assert.equal(klingon.hyphenation,'none');
 // A second language package load is ignored like LaTeX does.
 assert.equal(resolveLanguageOptions(String.raw`\usepackage[ngerman]{babel}
\usepackage[english]{babel}`).language,'ngerman');
 assert.equal(resolveLanguageOptions(String.raw`% \usepackage[ngerman]{babel}`).language,null);
});
test('canonicalLanguage maps aliases and rejects non-language options',()=>{
 for(const [value,expected] of [['american','english'],['USenglish','english'],['UKenglish','english'],['british','english'],['francais','french'],['ngerman','ngerman'],['portuges','portuguese']])
  assert.equal(canonicalLanguage(value),expected,value);
 for(const value of ['activeacute','es-tabla','nil','','klingon'])assert.equal(canonicalLanguage(value),null,value);
});
test('paragraphParameters overlays a resolved base instead of rereading it',()=>{
 const base=resolveParagraphParameters(String.raw`\tolerance=500 \lefthyphenmin=4 \spaceskip=4pt plus 2pt minus 1pt \frenchspacing \hyphenation{op-ti-mi-za-tion}`);
 const overlay=resolveParagraphParameters(String.raw`\tolerance=300 \hyphenation{type-set-ting}`,base);
 assert.equal(overlay.tolerance,300);
 assert.equal(overlay.leftHyphenMin,4);
 assert.deepEqual(overlay.spaceSkip,{width:'4pt',stretch:'2pt',shrink:'1pt'});
 assert.equal(overlay.frenchSpacing,true);
 assert.ok(overlay.exceptions.has('optimization')&&overlay.exceptions.has('typesetting'));
 assert.equal(resolveParagraphParameters('',base).tolerance,500);
 assert.equal(resolveParagraphParameters(String.raw`\nonfrenchspacing`,base).frenchSpacing,false);
 assert.equal(base.tolerance,500,'the base object stays untouched');
});
test('every microtype ID preserves its options verbatim with an explicit diagnostic',()=>{
 const rows=classification.packages.filter(row=>row.step===5&&row.name==='microtype');
 assert.equal(rows.length,9);
 for(const row of rows){
  const source=String.raw`\usepackage`+(row.options?`[${row.options}]`:'')+String.raw`{microtype}`;
  const result=microtypeParameters(source);
  assert.equal(result.declared,true,row.id);
  assert.deepEqual(result.options,[row.options??''],row.id);
  assert.equal(result.effect,'none',row.id);
  assert.ok(result.diagnostics.some(d=>d.key==='microtype'&&d.reason.startsWith('protrusion')),row.id);
 }
 assert.deepEqual(microtypeParameters(String.raw`\documentclass{article}`),{declared:false,options:[],effect:'none',diagnostics:[]});
});
