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
const {paragraphParameters} = getTypesettingProfile('xelatex');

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

test('TeX dimensions distinguish TeX pt from CSS bp and preserve glue orders',()=>{
 assert.equal(texDimension('1in'),96);assert.equal(texDimension('72.27pt'),96);assert.equal(texDimension('72bp'),96);assert.equal(texDimension('2em',14),28);
 const p=paragraphParameters('\\spaceskip=4pt plus 2pt minus 1pt\n\\tolerance=500\n% \\tolerance=1');
 assert.equal(p.tolerance,500);assert.deepEqual(p.spaceSkip,{width:'4pt',stretch:'2pt',shrink:'1pt'});
});
test('hyphenation exceptions and minima are explicit layout inputs',()=>{
 const p=paragraphParameters('\\hyphenation{op-ti-mi-za-tion type-set-ting} \\lefthyphenmin=3');
 assert.deepEqual(p.exceptions.get('optimization'),['op','ti','mi','za','tion']);assert.equal(p.leftHyphenMin,3);
});
