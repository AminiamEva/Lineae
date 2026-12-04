import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { readGlobalColumns, writeGlobalColumns } from '../apps/web/latex/columns.mjs';
import { typesetProfile } from '../apps/web/latex/typeset-layout.mjs';

const fixture = JSON.parse(readFileSync(new URL('./fixtures/page-layout/xelatex.json', import.meta.url), 'utf8'));
const IN = 72.27;
const BP = 72 / 72.27;
const near = (actual, expected, label, tolerance = 0.02) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${label}: model ${actual} engine ${expected}`);
const preambleOf = entry => entry.options
  ? `\\documentclass[${entry.options}]{${entry.class}}`
  : `\\documentclass{${entry.class}}`;

test('class page layout matches the real XeLaTeX registers', () => {
  for (const [key, entry] of Object.entries(fixture.cases)) {
    const profile = typesetProfile(preambleOf(entry));
    const page = profile.pageLayout;
    const p = entry.params;
    const label = name => `${key}.${name}`;
    near(page.paperWidth, p.paperwidth, label('paperwidth'));
    near(page.paperHeight, p.paperheight, label('paperheight'));
    near(page.textWidth, p.textwidth, label('textwidth'));
    near(page.textHeight, p.textheight, label('textheight'));
    near(page.columnWidth, p.columnwidth, label('columnwidth'));
    near(page.columnWidth, p.linewidth, label('linewidth'));
    near(page.columnSep, p.columnsep, label('columnsep'));
    near(page.leftMargin - IN, p.oddsidemargin, label('oddsidemargin'));
    near(page.rightMargin - IN, p.evensidemargin, label('evensidemargin'));
    near(page.topMargin - IN - p.headheight - p.headsep, p.topmargin, label('topmargin'));
    near(Number.parseFloat(profile.paragraphIndent) / BP, p.parindent, label('parindent'));
    assert.equal(page.twoside, Boolean(p.twoside), label('twoside'));
    assert.equal(page.twocolumn, Boolean(p.twocolumn), label('twocolumn'));
    assert.equal(page.authoritative, profile.classSizeAuthoritative, label('authoritative'));
  }
});

test('paragraph ink stays inside the class column and on the expected side', () => {
  for (const [key, entry] of Object.entries(fixture.paragraphs)) {
    const profile = typesetProfile(preambleOf(entry));
    const page = profile.pageLayout;
    const lineHeight = Number.parseFloat(profile.lineHeight);
    const fontSize = Number.parseFloat(profile.fontSize);
    const indent = Number.parseFloat(profile.paragraphIndent);
    for (const lang of ['en', 'zh', 'mixed']) {
      const sample = entry.pages[lang];
      // Even pages of twoside documents use the even margin; CJK punctuation
      // may hang up to one em into the right margin.
      const bodyLeft = (profile.twoside && lang === 'zh' ? page.rightMargin : page.leftMargin) * BP;
      const bound = bodyLeft + page.columnWidth * BP;
      near(sample.rows[0].left, bodyLeft + indent, `${key}.${lang}.firstLeft`, 0.3);
      for (const [index, row] of sample.rows.entries()) {
        assert.ok(row.left >= bodyLeft - 0.3, `${key}.${lang}.${index}.left ${row.left} < ${bodyLeft}`);
        assert.ok(row.right <= bound + fontSize, `${key}.${lang}.${index}.right ${row.right} > ${bound}`);
      }
      if (lang === 'en') {
        const fill = Math.max(...sample.rows.map(row => row.right));
        assert.ok(fill <= bound + 0.55, `${key}.${lang} line fill ${fill} > ${bound}`);
      }
      for (let index = 1; index < sample.rows.length; index++) {
        near(sample.rows[index].baseline - sample.rows[index - 1].baseline, lineHeight,
          `${key}.${lang}.${index}.baseline`);
      }
      assert.ok(sample.bottom - sample.top <= page.textHeight * BP + 0.5, `${key}.${lang} paragraph height`);
    }
  }
  const one = fixture.paragraphs['article-a4paper'].pages.en.rows.length;
  const two = fixture.paragraphs['article-a4paper+twocolumn'].pages.en.rows.length;
  assert.ok(two > one, 'the twocolumn sample wraps into more lines');
});

test('option order and whitespace keep the same parameters and source', () => {
  // D035/D039 and D065/D162: the same options in another order or with other
  // spacing yield the same local page layout.
  assert.deepEqual(typesetProfile('\\documentclass[11pt,a4paper]{article}').pageLayout,
    typesetProfile('\\documentclass[a4paper,11pt]{article}').pageLayout);
  assert.deepEqual(typesetProfile('\\documentclass[11pt, a4paper]{article}').pageLayout,
    typesetProfile('\\documentclass[ a4paper , 11pt ]{article}').pageLayout);
  // D189/D190/D193: book 12pt + a4 paper, three spellings, same parameters.
  const sources = [
    '\\documentclass[12pt,a4paper]{book}',
    '\\documentclass[ 12pt , a4paper ]{book}',
    '\\documentclass[a4paper,12pt]{book}',
  ];
  const profiles = sources.map(source => typesetProfile(source));
  assert.deepEqual(profiles[0].pageLayout, profiles[1].pageLayout);
  assert.deepEqual(profiles[0].pageLayout, profiles[2].pageLayout);
  sources.forEach((source, index) => {
    assert.equal(profiles[index].classOptionsRaw, /\[([^\]]*)\]/.exec(source)[1]);
    assert.equal(writeGlobalColumns(source, 1), source);
    assert.equal(readGlobalColumns(source), 1);
  });
  // Adding twocolumn only touches that option; the local registers follow it.
  assert.equal(writeGlobalColumns(sources[0], 2), '\\documentclass[12pt,a4paper, twocolumn]{book}');
  assert.equal(writeGlobalColumns(sources[1], 2), '\\documentclass[ 12pt , a4paper , twocolumn]{book}');
  assert.equal(typesetProfile(sources[0]).paragraphIndent, '17.9328pt');
  assert.equal(typesetProfile(writeGlobalColumns(sources[0], 2)).paragraphIndent, '11.9552pt');
  // D153/D192: the size option in either position selects the same registers.
  assert.deepEqual(typesetProfile('\\documentclass[10pt,a4paper]{article}').pageLayout,
    typesetProfile('\\documentclass[a4paper,10pt]{article}').pageLayout);
  assert.deepEqual(typesetProfile('\\documentclass[10pt,a4paper]{book}').pageLayout,
    typesetProfile('\\documentclass[a4paper,10pt]{book}').pageLayout);
  // D089/D174/D244: draft and fleqn do not change the local page registers.
  assert.deepEqual(typesetProfile('\\documentclass[12pt,a4paper,twoside,draft]{article}').pageLayout,
    typesetProfile('\\documentclass[12pt,a4paper,twoside]{article}').pageLayout);
  assert.deepEqual(typesetProfile('\\documentclass[12pt,a4paper,oneside,fleqn]{report}').pageLayout,
    typesetProfile('\\documentclass[12pt,a4paper,oneside]{report}').pageLayout);
});

test('unknown paper and size spellings stay source and keep default geometry', () => {
  for (const [source, option] of [
    ['\\documentclass[12pt,lettersize,twoside]{article}', 'lettersize'],
    ['\\documentclass[12pt,letter]{book}', 'letter'],
    ['\\documentclass[paper=a4]{article}', 'paper=a4'],
  ]) {
    const profile = typesetProfile(source);
    assert.deepEqual(profile.unsupportedClassOptions, [option]);
    assert.equal(profile.pageLayout.paper, 'letter', source);
    assert.equal(profile.pageLayout.paperWidth, 614.295, source);
    assert.equal(writeGlobalColumns(source, 1), source, 'a column write keeps opaque options');
  }
  // D161: article does not borrow the extsizes 9pt.
  const nine = typesetProfile('\\documentclass[9pt]{article}');
  assert.equal(nine.classSize, 10);
  assert.equal(nine.classSizeAuthoritative, false);
  assert.equal(nine.pageLayout.authoritative, false);
  assert.deepEqual(nine.unsupportedClassOptions, ['9pt']);
  assert.equal(nine.pageLayout.textWidth, 345);
});

test('landscape swaps the class paper dimensions instead of rotating CSS', () => {
  const portrait = typesetProfile('\\documentclass[a4paper]{article}').pageLayout;
  const landscape = typesetProfile('\\documentclass[a4paper,landscape]{article}').pageLayout;
  assert.equal(landscape.orientation, 'landscape');
  assert.equal(landscape.paper, 'a4');
  assert.equal(landscape.paperWidth, portrait.paperHeight);
  assert.equal(landscape.paperHeight, portrait.paperWidth);
  assert.equal(landscape.textWidth, portrait.textWidth);
  assert.ok(!('rotation' in landscape) && !('transform' in landscape));
});

test('twoside defaults follow the class and twoside is declared after oneside', () => {
  assert.equal(typesetProfile('\\documentclass{book}').twoside, true);
  assert.equal(typesetProfile('\\documentclass{extbook}').twoside, true);
  assert.equal(typesetProfile('\\documentclass[oneside]{extbook}').twoside, false);
  assert.equal(typesetProfile('\\documentclass[oneside,twoside]{article}').twoside, true);
  assert.equal(typesetProfile('\\documentclass[twoside,oneside]{article}').twoside, true);
  // D211: extbook a4paper + 8pt + twocolumn keeps its own size and column.
  const extbook = typesetProfile('\\documentclass[a4paper,8pt,twocolumn]{extbook}');
  assert.equal(extbook.classSize, 8);
  assert.equal(extbook.twoside, true);
  assert.equal(extbook.pageLayout.textWidth, 452);
  assert.equal(extbook.pageLayout.columnWidth, 221);
  assert.equal(extbook.pageLayout.columnSep, 10);
  assert.deepEqual(extbook, typesetProfile('\\documentclass[a4paper,8pt,twocolumn]{extbook}'));
});
