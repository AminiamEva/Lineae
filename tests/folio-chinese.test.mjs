import {test} from 'node:test';
import assert from 'node:assert/strict';
import {chineseSupport,offerChineseSupport} from '../apps/web/folio/chinese.mjs';
import {Manuscript,caret} from '../apps/web/folio/model.mjs';
import {patch} from '../apps/web/folio/operations.mjs';
import {empty} from '../apps/web/folio/sample.mjs';
import {analyzeCtexSource} from '../apps/web/latex/ctex-source.mjs';

test('Folio empty documents have a Lua-compatible CJK fontset',()=>{
  assert.ok(analyzeCtexSource(empty).enabled);
  assert.match(empty,/fontset=fandol/);
  assert.equal(chineseSupport(new Manuscript(empty)),undefined);
});

test('a CJK paper edit and its example font support are one reversible gesture',()=>{
  const source='\\documentclass{article}\r\n% keep this\r\n\\begin{document}Wave\\end{document}';
  const m=new Manuscript(source),at=source.indexOf('Wave');
  m.selection=caret(at);
  const op=chineseSupport(m,patch(at,at,'波形'));
  m.apply(op.edits,op.next);
  assert.equal(m.source.slice(m.selection.head,m.selection.head+4),'Wave');
  assert.ok(m.source.includes('% keep this\r\n'));
  assert.doesNotMatch(m.source,/(?<!\r)\n/);
  assert.ok(analyzeCtexSource(m.source).enabled);
  assert.ok(!offerChineseSupport(m));
  m.history();
  assert.equal(m.source,source);
  assert.deepEqual(m.selection,caret(at));
  m.history(true);
  assert.equal(m.source.slice(m.selection.head-2,m.selection.head),'波形');
});

test('an explicit offer requires an unserved CJK document with a preamble',()=>{
  const article=(pkg='',text='正文')=>'\\documentclass{article}\n'+pkg+'\n\\begin{document}'+text+'\\end{document}';
  for(const source of ['正文',article('','English'),article('\\usepackage{ctex}'),
      article('\\usepackage{luatexja}'),article('\\setmainfont{FandolSong}'),
      article('','% hidden 中文\nEnglish'),article().replace('{article}','{ctexart}')]){
    assert.equal(offerChineseSupport(new Manuscript(source)),false,source);
  }
  const m=new Manuscript(article());
  assert.equal(offerChineseSupport(m),true);
  assert.equal(m.source,article());
});
