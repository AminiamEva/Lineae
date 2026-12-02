import {getTypesettingProfile} from '../apps/web/src/typesetting/engine-profile.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {xeDisplayParameters,xeMathOptions,texDimension as texLength} from '../apps/web/src/typesetting/paragraph-parameters.mjs';

test('XeLaTeX math hints use literal package options and discard conflicts',()=>{
  const preamble='\\documentclass[reqno]{article}\n% \\usepackage[nointlimits]{amsmath}\n';
  assert.deepEqual(xeMathOptions(preamble+'\\usepackage[leqno,intlimits]{amsmath}'),{numberOnLeft:true,intLimits:true});
  assert.deepEqual(xeMathOptions(preamble+'\\usepackage[reqno,leqno,intlimits,nointlimits]{amsmath}'),
    {numberOnLeft:undefined,intLimits:undefined});
  assert.deepEqual(xeMathOptions(preamble+'\\ifx\\x\\y\\usepackage[intlimits]{amsmath}\\fi'),{});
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

test('TeX dimensions distinguish TeX pt from CSS bp and preserve glue orders',()=>{
 assert.equal(texDimension('1in'),96);assert.equal(texDimension('72.27pt'),96);assert.equal(texDimension('72bp'),96);assert.equal(texDimension('2em',14),28);
 const p=paragraphParameters('\\spaceskip=4pt plus 2pt minus 1pt\n\\tolerance=500\n% \\tolerance=1');
 assert.equal(p.tolerance,500);assert.deepEqual(p.spaceSkip,{width:'4pt',stretch:'2pt',shrink:'1pt'});
});
test('hyphenation exceptions and minima are explicit layout inputs',()=>{
 const p=paragraphParameters('\\hyphenation{op-ti-mi-za-tion type-set-ting} \\lefthyphenmin=3');
 assert.deepEqual(p.exceptions.get('optimization'),['op','ti','mi','za','tion']);assert.equal(p.leftHyphenMin,3);
});
