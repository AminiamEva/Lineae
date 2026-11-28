// Step 1 TOC pagination at the planner level. No DOM and no fonts: feed
// planPagination the exact geometry of a page that already holds 600 of its
// 900 body units, then a TOC that is 400 units tall (fits a blank page, not
// the 300 units that remain). The two shapes document the defect and the
// solution path that step 8 must take:
//   - one virtual TOC block is relocated as a whole to the next page;
//   - the same TOC split at entry boundaries keeps the title and the entries
//     that fit, and moves only the entry that crosses the bottom margin.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planPagination } from '../apps/web/latex/typeset-layout.mjs';

const GEOMETRY = { pageHeight: 1000, pageGap: 0, marginTop: 50, marginBottom: 50 };
// body = 900; the filler ends 300 units above the bottom margin.

function block(top, height, extra = {}) {
  return { top, height, ...extra };
}

test('a single TOC block that outgrows the remaining page is moved whole', () => {
  const result = planPagination([
    block(50, 600),
    block(650, 400),
    block(1050, 40),
  ], GEOMETRY);
  assert.equal(result.pageCount, 2);
  assert.equal(result.translations[0], 0);
  assert.ok(result.translations[1] > 0, 'the whole TOC block was expected to move');
  assert.equal(result.breaks[0]?.index, 1);
  assert.equal(result.translations[2], result.translations[1]);
});

test('the same TOC split at entry boundaries keeps the fitting entries', () => {
  const title = block(650, 60);
  const entries = [block(710, 60), block(770, 60), block(830, 60), block(890, 60), block(950, 60)];
  const trailing = block(1010, 40);
  const result = planPagination([block(50, 600), title, ...entries, trailing], GEOMETRY);
  assert.equal(result.pageCount, 2);
  assert.equal(result.translations[1], 0, 'the TOC title must stay on the current page');
  for (let index = 1; index <= 4; index++) {
    assert.equal(result.translations[1 + index], 0, `entry ${index} fits above the bottom margin`);
  }
  assert.equal(result.translations[6], 100, 'only the entry that crosses the margin moves to the next page');
  assert.equal(result.breaks[0]?.index, 6);
  assert.equal(result.breaks[0]?.page, 2);
  assert.equal(result.translations[7], 100);
});

test('entry blocks never get placed inside a page gap', () => {
  const geometry = { pageHeight: 1000, pageGap: 24, marginTop: 50, marginBottom: 50 };
  const pitch = geometry.pageHeight + geometry.pageGap;
  const result = planPagination([
    block(50, 600),
    block(650, 60),
    block(710, 350),
    block(1060, 60),
    block(1120, 40),
  ], geometry);
  for (let index = 0; index < 5; index++) {
    const top = [50, 650, 710, 1060, 1120][index] + result.translations[index];
    const bottom = top + [600, 60, 350, 60, 40][index];
    const page = Math.floor(top / pitch);
    assert.ok(top >= page * pitch + geometry.marginTop - 3, `block ${index} starts in a page gap`);
    assert.ok(bottom <= page * pitch + geometry.pageHeight - geometry.marginBottom + 3 || bottom - top > 900, `block ${index} ends in a page gap`);
  }
});