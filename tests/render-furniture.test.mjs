import test from 'node:test';
import assert from 'node:assert/strict';
import { readPageFurniture, writePageFurniture } from '../apps/web/latex/page-furniture.mjs';

for (const order of ['before', 'after']) {
  test('named page style inherits global rule widths declared ' + order + ' its definition', () => {
    const globals = '\\renewcommand{\\headrulewidth}{0pt}\\renewcommand{\\footrulewidth}{1pt}';
    const named = '\\fancypagestyle{stamped}{\\fancyhf{}\\fancyhead[C]{Stamped}\\renewcommand{\\footrulewidth}{2pt}}';
    const preamble = ['\\documentclass{article}', '\\usepackage{fancyhdr}', '\\pagestyle{fancy}',
      '\\fancyhead[L]{Running}', ...(order === 'before' ? [globals, named] : [named, globals]),
      '\\begin{document}', ''].join('\n');
    const read = source => readPageFurniture(source, '\\thispagestyle{stamped}', 'xelatex');
    const state = read(preamble);
    assert.equal(state.namedStyles.stamped.rules.headWidth, '0pt');
    assert.equal(state.namedStyles.stamped.rules.footWidth, '2pt');
    assert.equal(state.rules.footWidth, '1pt');
    state.rules.headWidth = '3pt';
    const saved = writePageFurniture(preamble, state, 'xelatex');
    assert.ok(saved.includes(named));
    const reopened = read(saved);
    assert.equal(reopened.namedStyles.stamped.rules.headWidth, '3pt');
    assert.equal(reopened.namedStyles.stamped.rules.footWidth, '2pt');
    assert.equal(reopened.rules.footWidth, '1pt');
  });
}
