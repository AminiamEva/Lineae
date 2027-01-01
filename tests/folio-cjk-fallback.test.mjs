import test from 'node:test';
import assert from 'node:assert/strict';
import {cjkFallback,missingHan} from '../apps/web/folio/cjk-fallback.mjs';
import {DEFAULT_DOCUMENT_SOURCE} from '../apps/web/src/editor/default-document.mjs';
import {xeProbe} from '../apps/web/folio/xe-source.mjs';

const sample='㐀𠮷龘喆堃镕珩';
const pattern=missingHan('字珩訁');
const begin='\\begin{document}';
const doc=text=>DEFAULT_DOCUMENT_SOURCE.replace(begin,begin+'\n'+text);

test('CJK fallback leaves regular text, custom fonts and imported providers untouched',()=>{
  for(const source of [doc('字珩訁'),doc('$x+1$'),doc('😀'),sample,
      doc(sample).replace(begin,'\\setCJKmainfont{Custom}\n'+begin),
      doc(sample).replace('[UTF8]','[UTF8,fontset=none]'),
      '\\documentclass{article}\n\\usepackage{xeCJK}\n'+begin+sample+'\\end{document}']){
    for(const xe of [true,false])assert.equal(cjkFallback(source,xe,pattern),undefined);
  }
});

test('Lua CTeX alternate ranges never replace the original character or the source span',()=>{
  const source='\uFEFF'+doc(sample+sample).replaceAll('\n','\r\n'),fallback=cjkFallback(source,false,pattern);
  const result=fallback.stage(source);
  assert.ok(result.endsWith(source.slice(source.indexOf(begin))));
  assert.ok(result.includes('\\IfFontExistsTF{SimSun}'));
  assert.ok(result.includes('CharRange={"3400,"9F98,"5586,"5803,"9555}'));
  assert.ok(result.includes('CharRange={"20BB7}'));
  assert.ok(!result.includes('"73E9'));
  const span=text=>({id:12,range:{start:Buffer.byteLength(text.split(sample)[0]),end:Buffer.byteLength(text.split(sample)[0]+sample)}});
  assert.deepEqual(fallback.restore([span(result)]),[span(source)]);
});

test('Xe probe and reference use identical fallback settings for a supplementary character',()=>{
  const source=doc(sample),fallback=cjkFallback(source,true,pattern);
  const clean=fallback.stage(source),probe=fallback.stage(xeProbe(source));
  assert.ok(clean.includes('\\setCJKfallbackfamilyfont{\\CJKrmdefault}{SimSun,SimSun-ExtB}'));
  assert.ok(probe.startsWith(clean.slice(0,clean.indexOf(begin))));
  assert.ok(probe.includes(sample));
});
