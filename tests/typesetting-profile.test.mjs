import test from 'node:test';
import assert from 'node:assert/strict';
import {getTypesettingProfile} from '../apps/web/src/typesetting/engine-profile.mjs';
import {fandolPairs} from '../apps/web/src/typesetting/fandol-pairs.mjs';
import {fandolPunctuation} from '../apps/web/src/typesetting/fandol-punctuation.mjs';
test('Xe uses original measured objects and parser',()=>{
  const p=getTypesettingProfile('xelatex');
  assert.equal(p.cjk.pairs,fandolPairs);
  assert.equal(p.cjk.punctuation,fandolPunctuation);
  assert.equal(p.paragraphParameters('\\tolerance=456').tolerance,456);
  assert.equal(p.documentStyle('\\documentclass{ctexart}').fonts.cjk,'FandolSong');
});
test('Lua exposes measured JFM without accessing Xe punctuation tables',()=>{
  const p=getTypesettingProfile('lualatex');
  assert.equal(p.engine,'lualatex');assert.equal(p.capabilities.resolution,'supported');
  assert.equal(p.capabilities.cjk,'measured-fandol-jfm');assert.equal(p.cjk.punctuation,undefined);
  assert.equal(typeof p.paragraphParameters,'function');assert.equal(typeof p.documentStyle,'function');
});
test('conflict or auto cannot silently obtain a layout',()=>{
  assert.throws(()=>getTypesettingProfile(null),TypeError);
  assert.throws(()=>getTypesettingProfile('auto'),TypeError);
});

test('Xe cjk support now names the paragraph rules, not one style or family',()=>{
  const xe=getTypesettingProfile('xelatex');
  assert.equal(xe.capabilities.cjk,'xecjk-paragraph');
  // All six punct styles and parsed custom glues are consumed by the layout;
  // the family only selects the metric source, so neither gates support.
  assert.equal(xe.cjk.supports({punctStyle:'CCT',cjkGlueTouched:true},'SimSun'),true);
  assert.equal(xe.cjk.supports({},'Latin Modern Roman'),true);
});

test('Xe attaches the language, hyphenation and microtype snapshot; Lua stays untouched',()=>{
  const xe=getTypesettingProfile('xelatex');
  const options=xe.paragraphParameters('\\documentclass{article}\n\\usepackage[ngerman]{babel}\n\\usepackage[final,babel]{microtype}');
  assert.equal(options.language,'ngerman');
  assert.equal(options.hyphenation,'none');
  assert.ok(options.languageDiagnostics.some(d=>d.value==='ngerman'));
  assert.equal(options.microtype.effect,'none');
  assert.deepEqual(options.microtype.options,['final,babel']);
  const english=xe.paragraphParameters('\\documentclass{article}\n\\usepackage[USenglish]{babel}');
  assert.equal(english.language,'english');assert.equal(english.hyphenation,'english');
  const bare=xe.paragraphParameters('\\documentclass{article}');
  assert.equal(bare.language,null);assert.equal(bare.hyphenation,'english');
  assert.equal(getTypesettingProfile('lualatex').paragraphParameters('\\usepackage[ngerman]{babel}').language,undefined);
});

test('Xe ctex default inter-character stretch follows the column, including beside a float',()=>{
  const xe=getTypesettingProfile('xelatex');
  const em=14, baseline=21.84, width=458.28125;
  const ctex=xe.paragraphParameters('\\documentclass{ctexart}');
  const measuredPt=0.60931; // Glue stretch from the shipped Xe hbox.
  assert.ok(Math.abs(xe.cjk.intercharStretch(ctex,width,em,baseline)-measuredPt*96/72.27)<0.001);
  const packageOptions=xe.paragraphParameters('\\documentclass{article}\n\\usepackage{ctex}');
  assert.equal(xe.cjk.intercharStretch(packageOptions,28,em,baseline),0);
  const article=xe.paragraphParameters('\\documentclass{article}\n% \\usepackage{ctex}\n\\usepackage{xeCJK}');
  assert.equal(xe.cjk.intercharStretch(article,width,em,baseline),baseline*.08);
});
