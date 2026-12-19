import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyCitationRenames,
  checkTexCitations,
  parseBib,
  scanTexCitations,
} from '../../apps/web/bib/index.mjs';

test('finds plain, optional-argument and plural citation commands', () => {
  const tex = [
    'A \\cite{alpha} and \\citep[p.~2]{beta,gamma}.',
    'A \\citet{delta} and \\citeauthor*{epsilon}.',
    '\\cites{one}{two} \\parencites[see][p.~3]{three,four}{five}',
    '\\textcite{six} \\autocite{seven} \\footcite[1]{eight}',
  ].join('\n');
  const scan = scanTexCitations(tex);
  const pairs = scan.citations.map(citation => [citation.command, citation.keys.map(key => key.key)]);
  assert.deepEqual(pairs, [
    ['cite', ['alpha']],
    ['citep', ['beta', 'gamma']],
    ['citet', ['delta']],
    ['citeauthor*', ['epsilon']],
    ['cites', ['one', 'two']],
    ['parencites', ['three', 'four', 'five']],
    ['textcite', ['six']],
    ['autocite', ['seven']],
    ['footcite', ['eight']],
  ]);
});

test('citation key offsets point at the exact token', () => {
  const tex = 'x \\cite[p.~1]{ alpha , beta } y';
  const scan = scanTexCitations(tex);
  const keys = scan.citations[0].keys;
  assert.deepEqual(keys.map(key => key.key), ['alpha', 'beta']);
  assert.equal(tex.slice(keys[0].start, keys[0].end), 'alpha');
  assert.equal(tex.slice(keys[1].start, keys[1].end), 'beta');
});

test('comments are ignored, escaped percent is not', () => {
  const tex = [
    '% \\cite{ghost}',
    'Real \\cite{real} % trailing \\cite{trailing}',
    'Escaped \\% \\cite{after-escaped-percent}',
    'Linebreak \\\\% \\cite{after-linebreak}',
  ].join('\n');
  const keys = scanTexCitations(tex).citations.flatMap(citation => citation.keys.map(key => key.key));
  assert.deepEqual(keys, ['real', 'after-escaped-percent']);
});

test('\\nocite{*} is reported separately', () => {
  const scan = scanTexCitations('All: \\nocite{*}.');
  assert.equal(scan.nociteAll, true);
  assert.deepEqual(scan.citations[0].keys.map(key => key.key), ['*']);
});

test('\\citestyle is not mistaken for a citation', () => {
  const scan = scanTexCitations('\\citestyle{numeric} \\cite{real}');
  assert.deepEqual(scan.citations.map(citation => citation.command), ['cite']);
});

test('finds bibliography resources and styles', () => {
  const tex = [
    '\\bibliographystyle{plain}',
    '\\bibliography{refs, more-refs}',
    '\\addbibresource[location=local]{refs.bib}',
    '\\addglobalbib{global.bib}',
    '\\printbibliography[heading=bibintoc]',
  ].join('\n');
  const scan = scanTexCitations(tex);
  assert.equal(scan.bibliographyStyle.style, 'plain');
  assert.deepEqual(scan.bibliography.map(item => item.path), ['refs', 'more-refs']);
  assert.deepEqual(scan.resources.map(item => [item.command, item.path]), [
    ['addbibresource', 'refs.bib'],
    ['addglobalbib', 'global.bib'],
  ]);
  assert.equal(scan.printBibliography.length, 1);
  assert.equal(scan.mode, 'mixed');
});

test('distinguishes BibTeX, biblatex/Biber, and unknown configurations', () => {
  assert.equal(scanTexCitations('\\bibliographystyle{plain}\\bibliography{refs}').mode, 'bibtex');
  assert.equal(scanTexCitations('\\addbibresource{refs.bib}\\printbibliography').mode, 'biblatex');
  assert.equal(scanTexCitations('\\usepackage{custombib}').mode, 'unknown');
});

test('resource offsets survive option values that contain braces', () => {
  const tex = '\\addbibresource[location={local}]{refs.bib}';
  const scan = scanTexCitations(tex);
  const resource = scan.resources[0];
  assert.equal(resource.path, 'refs.bib');
  assert.equal(tex.slice(resource.start, resource.end), 'refs.bib');
});

test('unclosed citation groups do not throw', () => {
  const scan = scanTexCitations('\\cite{unclosed');
  assert.equal(scan.citations.length >= 0, true);
  assert.doesNotThrow(() => scanTexCitations('\\cite['));
});

test('checkTexCitations finds missing and uncited keys', () => {
  const bib = parseBib('@misc{a}\n@misc{b}\n@misc{c}');
  const tex = '\\cite{a} \\citep{b,missing} \\nocite{*}';
  const check = checkTexCitations(tex, bib);
  assert.deepEqual(check.cited.sort(), ['a', 'b', 'missing']);
  assert.deepEqual(check.missing.map(item => item.key), ['missing']);
  assert.deepEqual(check.uncited, ['c']);
  assert.equal(check.nociteAll, true);
  assert.equal(check.citationCount, 4);
  assert.throws(() => checkTexCitations(tex, {}), error => error.code === 'BIB504');
});

test('applyCitationRenames replaces only key tokens', () => {
  const tex = 'A \\cite{old} and \\citep[p.~1]{keep,old}.% \\cite{old}\n\\nocite{old}';
  const result = applyCitationRenames(tex, { old: 'new' });
  assert.equal(result.count, 3);
  assert.equal(result.unresolved.length, 0);
  assert.ok(result.text.includes('\\cite{new}'));
  assert.ok(result.text.includes('{keep,new}'));
  assert.ok(result.text.includes('% \\cite{old}'), 'comments are untouched');
  assert.deepEqual(result.replaced.map(item => item.oldKey), ['old', 'old', 'old']);
  assert.equal(result.text.length, tex.length);
});

test('applyCitationRenames reports keys that never appear', () => {
  const result = applyCitationRenames('\\cite{present}', { present: 'p2', absent: 'a2' });
  assert.deepEqual(result.unresolved, ['absent']);
  assert.equal(result.text, '\\cite{p2}');
});

test('applyCitationRenames rejects invalid replacement keys', () => {
  assert.throws(() => applyCitationRenames('\\cite{a}', { a: '' }), error => error.code === 'BIB504');
  assert.throws(() => applyCitationRenames('\\cite{a}', { a: 42 }), error => error.code === 'BIB504');
});

test('renaming plan from the editor can be applied to .tex', () => {
  const result = applyCitationRenames('See \\cite{knuth1984}.', { knuth1984: 'knuth84' });
  assert.equal(result.text, 'See \\cite{knuth84}.');
  assert.equal(result.count, 1);
});

test('records citation stars and exact optional note arguments', () => {
  const tex = '\\citep*[see][p.~3]{one, two} and \\citeyear{three}';
  const [notes, year] = scanTexCitations(tex).citations;
  assert.equal(notes.command, 'citep*');
  assert.equal(notes.starred, true);
  assert.deepEqual(notes.options.map(option => option.value), ['see', 'p.~3']);
  for (const option of notes.options)
    assert.equal(tex.slice(option.start, option.end), option.value);
  assert.equal(notes.options[0].start, tex.indexOf('see'));
  assert.equal(year.starred, false);
  assert.deepEqual(year.options, []);
  assert.equal(year.keys[0].key, 'three');
});

test('step 4 parses exact resource and print options with ownership', () => {
  const tex = [
    '\\addbibresource[location=local,glob=false]{refs.bib}',
    '\\addglobalbib[location=remote]{global.bib}',
    '\\addsectionbib{section.bib}',
    '\\printbibliography[heading=subbibliography,segment=1]',
    '\\bibbysection[heading=subbibliography]',
  ].join('\n');
  const scan = scanTexCitations(tex);
  const [local, global, section] = scan.resources;
  assert.deepEqual([local.command, local.path, local.ownership, local.location], [
    'addbibresource', 'refs.bib', 'local', 'local',
  ]);
  assert.deepEqual([global.command, global.path, global.ownership, global.location], [
    'addglobalbib', 'global.bib', 'global', 'remote',
  ]);
  assert.equal(section.ownership, 'section');
  assert.deepEqual(local.options.map(option => [option.key, option.value]), [
    ['location', 'local'], ['glob', 'false'],
  ]);
  for (const option of local.options) {
    assert.equal(tex.slice(option.start, option.end), option.raw);
  }
  const [print, bySection] = scan.printBibliography;
  assert.equal(print.command, 'printbibliography');
  assert.deepEqual(print.options.map(option => [option.key, option.value]), [
    ['heading', 'subbibliography'], ['segment', '1'],
  ]);
  for (const option of print.options) {
    assert.equal(tex.slice(option.start, option.end), option.raw);
  }
  assert.equal(bySection.command, 'bibbysection');
  assert.equal(bySection.options[0].value, 'subbibliography');
});

test('step 4 records refsection/refsegment scopes, nesting and per-group plural options', () => {
  const tex = [
    '\\begin{refsection}[refs.bib]',
    'Outer \\parencites[see][p.~2]{one,two}[cf.][p.~4]{three}.',
    '\\begin{refsegment}',
    'Inner \\textcite{four}.',
    '\\printbibliography[segment=1]',
    '\\end{refsegment}',
    '\\end{refsection}',
  ].join('\n');
  const scan = scanTexCitations(tex);
  assert.equal(scan.scopes.length, 2);
  const [section, segment] = scan.scopes;
  assert.equal(section.kind, 'refsection');
  assert.equal(section.localBibliography, true);
  assert.deepEqual(section.resources, ['refs.bib']);
  assert.equal(segment.kind, 'refsegment');
  assert.equal(segment.localBibliography, false);
  assert.equal(segment.parentId, section.id);
  assert.equal(segment.depth, 1);
  assert.equal(tex.slice(section.start, section.end).startsWith('\\begin{refsection}'), true);
  assert.equal(tex.slice(segment.start, segment.end).endsWith('\\end{refsegment}'), true);
  const plural = scan.citations[0];
  assert.equal(plural.command, 'parencites');
  assert.equal(plural.groups.length, 2);
  assert.deepEqual(plural.groups.map(group => group.keys.map(key => key.key)), [['one', 'two'], ['three']]);
  assert.deepEqual(plural.groups.map(group => group.options.map(option => option.value)), [
    ['see', 'p.~2'], ['cf.', 'p.~4'],
  ]);
  assert.deepEqual(plural.options.map(option => option.value), ['see', 'p.~2', 'cf.', 'p.~4']);
  assert.equal(plural.scopeId, section.id);
  const inner = scan.citations[1];
  assert.equal(inner.command, 'textcite');
  assert.equal(inner.scopeId, segment.id);
  assert.equal(scan.printBibliography[0].scopeId, segment.id);
});

test('step 4 skips bracketed options containing balanced braces', () => {
  const tex = '\\parencite[see {]}][p.~3]{one}';
  const scan = scanTexCitations(tex);
  assert.deepEqual(scan.citations[0].options.map(option => option.value), ['see {]}', 'p.~3']);
  assert.equal(scan.citations[0].keys[0].key, 'one');
});

test('step 6 parses parenthesized group notes on plural citation commands', () => {
  const tex = '\\cites(see)()[30]{companion} and ' +
    '\\Cites(see)(p.~3)[30]{one, two}[cf.][p.~4]{three}';
  const scan = scanTexCitations(tex);
  const [debug, grouped] = scan.citations;
  assert.equal(debug.command, 'cites');
  assert.deepEqual(debug.parenOptions.map(option => option.value), ['see', '']);
  assert.deepEqual(debug.options.map(option => option.value), ['30']);
  assert.deepEqual(debug.keys.map(key => key.key), ['companion']);
  assert.deepEqual(debug.groups.map(group => group.keys.map(key => key.key)), [['companion']]);
  assert.equal(debug.groups[0].options[0].value, '30');
  assert.equal(tex.slice(debug.start, debug.end), '\\cites(see)()[30]{companion}');
  for (const option of debug.parenOptions) {
    assert.equal(tex.slice(option.start, option.end), option.value);
  }
  assert.equal(debug.parenOptions[0].start, tex.indexOf('see'));
  assert.equal(grouped.command, 'Cites');
  assert.deepEqual(grouped.parenOptions.map(option => option.value), ['see', 'p.~3']);
  assert.deepEqual(grouped.groups.map(group => group.keys.map(key => key.key)), [
    ['one', 'two'], ['three'],
  ]);
  assert.deepEqual(grouped.groups.map(group => group.options.map(option => option.value)), [
    ['30'], ['cf.', 'p.~4'],
  ]);
  assert.deepEqual(grouped.options.map(option => option.value), ['30', 'cf.', 'p.~4']);
  const renamed = applyCitationRenames(tex, {companion: 'other'});
  assert.equal(renamed.text,
    '\\cites(see)()[30]{other} and ' +
    '\\Cites(see)(p.~3)[30]{one, two}[cf.][p.~4]{three}');
  assert.equal(renamed.count, 1);
  assert.deepEqual(scanTexCitations('\\cite(plain){one}').citations[0].parenOptions, []);
});
