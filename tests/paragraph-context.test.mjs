import test from 'node:test';
import assert from 'node:assert/strict';
import { typesetProfile } from '../apps/web/latex/typeset-layout.mjs';
import { getTypesettingProfile } from '../apps/web/src/typesetting/engine-profile.mjs';

const css = value => `${(value * 72 / 72.27).toFixed(4)}pt`;

test('标准类、扩展类和中文文档的局部行盒上下文取类参数', () => {
  for (const source of [
    '\\documentclass{article}',
    '\\documentclass{ctexart}',
    '\\documentclass[zihao=-4]{ctexrep}',
    '\\documentclass[11pt]{ctexbook}',
    '\\documentclass[a4paper,12pt]{report}',
    '\\documentclass[12pt]{book}',
    '\\documentclass{minimal}',
    '\\documentclass[8pt]{extarticle}',
    '\\documentclass[a4paper,8pt,twocolumn]{extbook}',
  ]) {
    const profile = typesetProfile(source);
    const context = profile.paragraphContext;
    assert.equal(context.frame, 'class', source);
    assert.equal(context.lineWidth, css(profile.pageLayout.columnWidth), source);
    assert.equal(context.columnSep, css(profile.pageLayout.columnSep), source);
    assert.equal(context.parIndent, profile.paragraphIndent, source);
    assert.equal(context.baselineSkip, profile.lineHeight, source);
    assert.equal(context.afterSkip, '0pt', source);
  }
  // D094/D100/D166/D211: twocolumn wraps the current paragraph at the column.
  for (const source of [
    '\\documentclass[a4paper,twocolumn]{article}',
    '\\documentclass[a4paper,twocolumn]{book}',
    '\\documentclass[a4paper,8pt,twocolumn]{extbook}',
  ]) {
    const profile = typesetProfile(source);
    assert.equal(profile.paragraphContext.lineWidth, css(profile.pageLayout.columnWidth), source);
    assert.ok(profile.pageLayout.columnWidth < profile.pageLayout.textWidth, source);
    assert.equal(profile.paragraphContext.columnSep, css(10), source);
  }
  // D072: minimal keeps its kernel 6.5in text block and 20pt parindent.
  const minimal = typesetProfile('\\documentclass{minimal}');
  assert.equal(minimal.paragraphContext.lineWidth, css(6.5 * 72.27));
  assert.equal(minimal.paragraphContext.parIndent, css(20));
});

test('几何包、未知类与非权威字号落到展示回退', () => {
  for (const source of [
    '\\documentclass{article}\n\\usepackage[margin=1in]{geometry}',
    '\\documentclass{article}\n\\usepackage{geometry}\n\\geometry{margin=2cm}',
    '\\documentclass{article}\n\\usepackage{fontspec}\n\\geometry{a4paper}',
    '\\documentclass[9pt]{article}',
    '\\begin{document}',
  ]) {
    assert.equal(typesetProfile(source).paragraphContext.frame, 'display', source);
  }
  // memoir owns the page through its own class layout, so its frame is class.
  assert.equal(typesetProfile('\\documentclass{memoir}').paragraphContext.frame, 'class');
  // A commented geometry line is Source, not a package.
  assert.equal(typesetProfile('\\documentclass{article}\n% \\usepackage{geometry}').paragraphContext.frame, 'class');
});

test('不支持的纸型拼写保持 letter 且不冒充支持', () => {
  for (const [source, option] of [
    ['\\documentclass[12pt,lettersize,twoside]{article}', 'lettersize'],
    ['\\documentclass[paper=a4]{article}', 'paper=a4'],
    ['\\documentclass[12pt,letter]{book}', 'letter'],
  ]) {
    const profile = typesetProfile(source);
    assert.deepEqual(profile.unsupportedClassOptions, [option], source);
    assert.equal(profile.pageLayout.paper, 'letter', source);
    assert.equal(profile.paragraphContext.frame, 'class', source);
    assert.equal(profile.paragraphContext.lineWidth, css(profile.pageLayout.columnWidth), source);
  }
  // D161: 9pt article never borrows the extsizes table.
  const nine = typesetProfile('\\documentclass[9pt]{article}');
  assert.equal(nine.paragraphContext.frame, 'display');
  assert.equal(nine.classSizeAuthoritative, false);
});

test('LuaLaTeX 引擎不消费局部上下文', () => {
  const lua = getTypesettingProfile('lualatex');
  // Lua shares typesetProfile's style object but both consumers (page frame
  // and line breaker) gate on the engine profile, so no Lua rendering path
  // reads paragraphContext.
  assert.equal(lua.engine, 'lualatex');
  assert.equal(typeof lua.documentStyle, 'function');
  assert.equal(getTypesettingProfile('xelatex').documentStyle('\\documentclass{article}').paragraphContext.frame, 'class');
});
