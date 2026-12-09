import assert from 'node:assert/strict';
import test from 'node:test';
import {printedGlyphOffset} from '../apps/web/src/typesetting/rtex/paragraph-geometry.mjs';

const line=text=>({glyphs:[...text].map(char=>({char}))});
const offset=(rows,glyph,source,prefix=false)=>
  printedGlyphOffset(rows,glyph,[...source],s=>s.normalize('NFKC'),prefix);

test('a TeX line-end hyphen does not invalidate a formula earlier in the same paragraph',()=>{
  const rows=[line('文x+2Al-'),line('pha')];
  assert.equal(offset(rows,rows[0].glyphs[1],'文x+2Alpha'),1);
  assert.equal(offset(rows,rows[0].glyphs.at(-1),'文x+2Alpha'),null);
  assert.equal(offset(rows,rows[1].glyphs[0],'文x+2Alpha'),6);
  assert.equal(offset(rows,rows[0].glyphs.at(-1),'文x+2Al-pha'),6);
  assert.equal(offset(rows,rows[0].glyphs[1],'文x+2Beta'),null);
});

test('old ink after a proved display split cannot address text outside the live prefix',()=>{
  const rows=[line('中文完整段落')];
  assert.equal(offset(rows,rows[0].glyphs[1],'中文',true),1);
  assert.equal(offset(rows,rows[0].glyphs[2],'中文',true),null);
  assert.equal(offset(rows,rows[0].glyphs[1],'中文'),null);
  assert.equal(offset(rows,rows[0].glyphs[1],'中文已经修改',true),1);
  assert.equal(offset(rows,rows[0].glyphs[2],'中文已经修改',true),null);
});
