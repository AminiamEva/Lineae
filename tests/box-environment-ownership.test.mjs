import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {
  environmentOwner, loadEnvironmentDefinitions, block3DEnvironmentInfo,
  block3DEnvironmentOwner, block3DEnvironmentFacts,
} from '../apps/web/latex/environment-definitions.mjs';
import {
  block3DPackageConfiguration, tcolorboxLibraryResolution,
  TCOLORBOX_LIBRARY_FILES, resolveMdframedMethod,
} from '../apps/web/latex/packages.mjs';
import {colorContext} from '../apps/web/latex/colors.mjs';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {importBlocks, serialize} from '../apps/web/src/editor/latex-codec.js';

const audit = readFileSync(new URL('../docs/xelatex-documentclass-audit/02-work-breakdown.md', import.meta.url), 'utf8');
const block3D = (() => {
  const start = audit.indexOf('### 块 3D：');
  const end = audit.indexOf('### 块 3E：', start);
  assert.ok(start >= 0 && end > start, 'block 3D section exists in the work breakdown');
  return audit.slice(start, end);
})();
const normalizeOptions = text => {
  const value = String(text ?? '').trim();
  return value === '—' || value === '-' || value === '' ? null : value.replace(/^`|`$/g, '');
};
const auditedPackages = (() => {
  const start = block3D.indexOf('#### 宏包（18 项）');
  const end = block3D.indexOf('#### 环境（53 项）');
  assert.ok(start >= 0 && end > start, 'package and environment tables exist');
  return [...block3D.slice(start, end).matchAll(/^\| (P\d+) \| `([^`]*)` \| ([^|]*?) \| \d+ \| \d+ \|$/gm)]
    .map(match => ({id: match[1], name: match[2], options: normalizeOptions(match[3])}));
})();
const auditedEnvironments = (() => {
  const start = block3D.indexOf('#### 环境（53 项）');
  return [...block3D.slice(start).matchAll(/^\| (E\d+) \| `([^`]*)` \| \d+ \| \d+ \|$/gm)]
    .map(match => ({id: match[1], name: match[2]}));
})();

function declaration(row, overrideOptions) {
  const options = overrideOptions === undefined ? row.options : overrideOptions;
  return `\\usepackage${options == null ? '' : '[' + options + ']'}{${row.name}}`;
}

test('block 3D table has exactly the 18 package IDs and 53 environment IDs once', () => {
  assert.equal(auditedPackages.length, 18);
  assert.equal(auditedEnvironments.length, 53);
  const ids = [...auditedPackages.map(row => row.id), ...auditedEnvironments.map(row => row.id)];
  assert.equal(new Set(ids).size, 71, 'no duplicate ID across both tables');
  assert.deepEqual(auditedPackages.map(row => row.id), [
    'P052', 'P093', 'P154', 'P243', 'P255', 'P256', 'P290', 'P313', 'P535',
    'P645', 'P926', 'P927', 'P1032', 'P1033', 'P1034', 'P1035', 'P1036', 'P1067',
  ]);
  assert.equal(auditedPackages.find(row => row.id === 'P243').options, 'framemethod=\\Loadedframemethod');
  assert.equal(auditedPackages.find(row => row.id === 'P535').options,
    'roundcorner=5pt, skipabove=10pt, skipbelow=10pt');
  assert.equal(auditedPackages.find(row => row.id === 'P1034').options, 'skins,raster,magazine');
  for (const row of auditedEnvironments) {
    assert.ok(block3DEnvironmentInfo(row.name), `${row.id} ${row.name} has a fact row`);
  }
});

test('each of the 18 declarations preserves exact option bytes and round-trips the preamble', () => {
  for (const row of auditedPackages) {
    const statement = declaration(row);
    const source = `\\documentclass{article}\n${statement}\n\\begin{document}\nBody.\n\n\\end{document}\n`;
    const configuration = block3DPackageConfiguration(source);
    const view = configuration.byName[row.name];
    assert.ok(view, `${row.id} ${row.name} has a semantic view`);
    assert.equal(view.optionsRaw, row.options, `${row.id} option bytes`);
    const declarationRecord = configuration.declarations.find(load => load.name === row.name);
    assert.ok(declarationRecord, `${row.id} declaration present`);
    assert.equal(declarationRecord.optionsRaw, row.options, `${row.id} declaration optionsRaw`);
    assert.equal(source.slice(declarationRecord.from, declarationRecord.to), statement,
      `${row.id} declaration range`);
    if (row.options !== null) {
      const expected = row.options.split(',').map(option => option.trim());
      assert.deepEqual(view.optionOrder, expected, `${row.id} option order`);
      assert.deepEqual(view.semanticOptions, expected, `${row.id} semantic options`);
    } else {
      assert.deepEqual(view.optionOrder, [], `${row.id} no options`);
    }
    // Preamble and body are kept as exact source slices; import/export does
    // not rewrite package declarations.
    const parsed = parseDocument(source);
    assert.equal(parsed.start + parsed.blocks.join('') + parsed.end, source, `${row.id} document fixed point`);
    const definitions = loadEnvironmentDefinitions(source);
    const exported = parsed.blocks.map(block => {
      const nodes = importBlocks(block, {engine: 'xelatex', environmentDefinitions: definitions});
      return nodes.map(serialize).join('');
    }).join('');
    assert.equal(exported, parsed.blocks.join(''), `${row.id} body import/export fixed point`);
    assert.equal(parsed.start + exported + parsed.end, source, `${row.id} full fixed point`);
    const again = parseDocument(source);
    assert.equal(again.start, parsed.start, `${row.id} reimport preamble`);
  }
});

test('option order, duplicates, comments, spaces and macro expressions are never normalized', () => {
  const preamble = [
    '\\documentclass{article}',
    '\\def\\Loadedframemethod{TikZ}',
    '\\usepackage[roundcorner=5pt, skipabove=10pt, skipbelow=10pt]{mdframed}',
    '\\usepackage[ most , % keep this comment',
    '  poster,most]{tcolorbox}',
    '\\usepackage[framemethod=\\Loadedframemethod,xcolor=true]{mdframed}',
    '\\usepackage[skins, raster ,magazine]{tcolorbox}',
    '',
  ].join('\n');
  const configuration = block3DPackageConfiguration(preamble);
  const declared = configuration.declarations.map(load => ({
    name: load.name, optionsRaw: load.optionsRaw, raw: preamble.slice(load.from, load.to),
  }));
  assert.equal(declared[0].raw,
    '\\usepackage[roundcorner=5pt, skipabove=10pt, skipbelow=10pt]{mdframed}');
  assert.equal(declared[1].optionsRaw, ' most , % keep this comment\n  poster,most');
  assert.equal(declared[2].optionsRaw, 'framemethod=\\Loadedframemethod,xcolor=true');
  assert.equal(declared[3].optionsRaw, 'skins, raster ,magazine');
  // The macro expression is preserved verbatim in its option record.
  const mdframedValues = configuration.byName.mdframed;
  assert.equal(mdframedValues.optionsRaw, 'roundcorner=5pt, skipabove=10pt, skipbelow=10pt');
  assert.equal(mdframedValues.loads[1].options[0].raw, 'framemethod=\\Loadedframemethod');
  assert.equal(mdframedValues.loads[1].options[1].raw, 'xcolor=true');
  // Duplicates stay in the parsed option list while semantic view reports
  // library closure; raw bytes remain untouched.
  const tcolorboxValues = configuration.byName.tcolorbox;
  assert.equal(tcolorboxValues.optionsRaw, ' most , % keep this comment\n  poster,most');
  assert.deepEqual(tcolorboxValues.options.map(option => option.raw),
    [' most ', ' % keep this comment\n  poster', 'most']);
  assert.deepEqual(tcolorboxValues.semanticOptions, ['most', 'poster', 'most']);
  assert.ok(tcolorboxValues.libraries.includes('raster'));
  assert.ok(tcolorboxValues.libraries.includes('poster'));
  const repeats = configuration.configuration.repeatedLoads.filter(item => item.name === 'tcolorbox');
  assert.ok(repeats.length >= 1, 'additional tcolorbox loads are reported, not merged away');
  assert.ok(repeats.every(item => item.clash), 'adding a new option is an option clash');
  assert.deepEqual(repeats[0].addedOptions.map(option => option.semantic),
    ['skins', 'raster', 'magazine']);
  assert.equal(tcolorboxValues.loads[0].optionsRaw, ' most , % keep this comment\n  poster,most',
    'the first effective load keeps its exact bytes');
  const parsed = parseDocument(`\n${preamble}\\begin{document}\nX\n\\end{document}\n`);
  assert.ok(parsed.start.includes('\\usepackage[ most , % keep this comment\n  poster,most]{tcolorbox}'));
  assert.ok(parsed.start.includes('\\usepackage[framemethod=\\Loadedframemethod,xcolor=true]{mdframed}'));
});

test('tcolorbox library options resolve exactly, most is not all, and engine differences are explicit', () => {
  const core = tcolorboxLibraryResolution([], {engine: 'xelatex'});
  assert.deepEqual(core.libraries, ['core']);
  const most = tcolorboxLibraryResolution(['most'], {engine: 'xelatex'});
  for (const name of ['core', 'raster', 'skins', 'breakable', 'hooks', 'theorems',
    'fitting', 'listings', 'listings@core', 'external', 'magazine', 'vignette', 'poster']) {
    assert.ok(most.libraries.includes(name), `most loads ${name}`);
  }
  for (const name of ['minted', 'documentation', 'xparse']) {
    assert.ok(!most.libraries.includes(name), `most does not load ${name}`);
  }
  assert.deepEqual(most.requested, ['most']);
  assert.ok(!most.libraries.includes('listingsutf8'), 'XeLaTeX falls back from listingsutf8 to listings');
  const pdf = tcolorboxLibraryResolution(['most'], {engine: 'pdflatex'});
  assert.ok(pdf.libraries.includes('listingsutf8'));
  const many = tcolorboxLibraryResolution(['many'], {engine: 'xelatex'});
  assert.deepEqual(new Set(many.libraries), new Set(['core', 'raster', 'skins', 'breakable',
    'hooks', 'theorems', 'fitting']));
  const all = tcolorboxLibraryResolution(['all'], {engine: 'xelatex'});
  for (const name of ['minted', 'documentation', 'xparse']) {
    assert.ok(all.libraries.includes(name), `all loads ${name}`);
  }
  const explicit = tcolorboxLibraryResolution(['skins', 'raster', 'magazine'], {engine: 'xelatex'});
  assert.deepEqual(explicit.requested, ['skins', 'raster', 'magazine']);
  for (const name of ['skins', 'raster', 'magazine']) assert.ok(explicit.libraries.includes(name));
  assert.ok(!explicit.libraries.includes('poster'));
  const opaque = tcolorboxLibraryResolution(['\\SomeLibrary'], {engine: 'xelatex', opaque: true});
  assert.equal(opaque.known, false);
});

test('mdframed framemethod aliases and static macro resolution never guess', () => {
  const options = value => [{key: 'framemethod', value, semantic: 'framemethod=' + value}];
  for (const [value, method] of [['default', 'default'], ['tex', 'default'], ['LATEX', 'default'],
    ['none', 'default'], ['0', 'default'], ['pgf', 'tikz'], ['TikZ', 'tikz'], ['1', 'tikz'],
    ['pstricks', 'pstricks'], ['ps', 'pstricks'], ['2', 'pstricks'], ['postscript', 'pstricks']]) {
    assert.equal(resolveMdframedMethod('', options(value)).resolved, method, value);
  }
  const macro = '\\def\\Loadedframemethod{tikz}\n';
  const resolved = resolveMdframedMethod(macro, options('\\Loadedframemethod'));
  assert.equal(resolved.resolved, 'tikz');
  assert.equal(resolved.source, 'macro');
  assert.equal(resolved.expression, '\\Loadedframemethod');
  assert.equal(resolveMdframedMethod('', options('\\Loadedframemethod')).resolved, null,
    'an undefined macro is not guessed');
  assert.equal(resolveMdframedMethod('\\def\\Loadedframemethod{default}\n\\def\\Loadedframemethod{tikz}\n',
    options('\\Loadedframemethod')).resolved, null, 'competing definitions are unresolved');
  assert.equal(resolveMdframedMethod('\\newcommand{\\Loadedframemethod}{TikZ}\n',
    options('\\Loadedframemethod')).resolved, 'tikz');
  assert.equal(resolveMdframedMethod('\\def\\A{tikz}\\let\\Loadedframemethod\\A\n',
    options('\\Loadedframemethod')).resolved, 'tikz');
  assert.equal(resolveMdframedMethod('\\def\\Loadedframemethod{\\dynamic}\n\\def\\dynamic{tikz}\n',
    options('\\Loadedframemethod')).resolved, 'tikz');
  assert.equal(resolveMdframedMethod('\\def\\Loadedframemethod{\\dynamic}\n\\def\\dynamic{\\other}\n',
    options('\\Loadedframemethod')).resolved, null);
  assert.equal(resolveMdframedMethod('', options('nonsense')).resolved, null);
  assert.equal(resolveMdframedMethod('', []).resolved, 'default');
});

test('package, library, class and local-style ownership gates the 53 audited environments', () => {
  const preamble = [
    '\\documentclass{article}',
    '\\usepackage{framed}',
    '\\usepackage[most]{tcolorbox}',
    '\\usepackage[framemethod=tikz,xcolor=true]{mdframed}',
    '\\usepackage{ascmac}',
    '\\usepackage{tcolorbox.doc.s_main,tcolorbox.doc.s_snippet}',
    '',
  ].join('\n');
  const loaded = loadEnvironmentDefinitions(preamble);
  const providerOf = name => environmentOwner(name, loaded);
  for (const name of ['shaded', 'shaded*', 'leftbar']) {
    assert.deepEqual({owner: providerOf(name).owner, package: providerOf(name).package},
      {owner: 'package', package: 'framed'}, name);
  }
  assert.equal(providerOf('mdframed').package, 'mdframed');
  assert.equal(providerOf('itembox').package, 'ascmac');
  for (const name of ['tcolorbox', 'tcbraster', 'tcbitemize', 'tcboxedraster',
    'tcboxeditemize', 'tcblisting', 'tcboutputlisting', 'tcbclipinterior', 'tcbclipframe',
    'tcbinvclipframe', 'tcbcliptitle', 'boxarraystore', 'tcbexternal', 'extcolorbox',
    'tcbposter', 'posterboxenv', 'tcbposter@coverage']) {
    assert.equal(providerOf(name).package, 'tcolorbox', name);
  }
  for (const name of ['boxTcbKey', 'pabox', 'mycbox', 'phbox']) {
    assert.equal(providerOf(name).owner, 'package', name);
    assert.equal(providerOf(name).localStyle, true, name);
  }
  // Local-only names are never granted just because a box package is loaded.
  for (const name of ['mybox', 'testbox', 'flipbox', 'mygreenbox', 'myblock', 'freebox',
    'rainbow', 'mybluebox', 'pabox2', 'fitting', 'myshadowbox', 'shadefigure', 'shadetable',
    'shadecode', 'remarkbox', 'textbox', 'textbox*', 'QuellcodeRahmen', 'shadequote',
    'BoxI', 'BoxII', 'boxtheorem L', 'boxtheorem M', 'boxtheorem S']) {
    assert.equal(providerOf(name).owner, 'unresolved', name);
  }
  assert.equal(environmentOwner('tcolorbox*', loaded).owner, 'unresolved');
  assert.equal(environmentOwner('boxedverbatim', loaded).owner, 'unresolved');
  assert.equal(environmentOwner('fboxverbatim', loaded).owner, 'unresolved');
  assert.equal(environmentOwner('qframe', loaded).owner, 'unresolved');

  // memoir owns its class environments and the framed-like names itself.
  const memoir = loadEnvironmentDefinitions('\\documentclass{memoir}\n');
  for (const name of ['boxedverbatim', 'fboxverbatim', 'qframe', 'shaded', 'leftbar']) {
    assert.deepEqual(environmentOwner(name, memoir), {name, owner: 'class', className: 'memoir'}, name);
  }
  assert.equal(environmentOwner('shaded*', memoir).owner, 'unresolved');
  // framed loaded after memoir re-registers shaded/shaded*, leftbar.
  const memoirFramed = loadEnvironmentDefinitions(
    '\\documentclass{memoir}\n\\usepackage{framed}\n');
  for (const name of ['shaded', 'shaded*', 'leftbar']) {
    assert.equal(environmentOwner(name, memoirFramed).package, 'framed', name);
  }
  assert.equal(environmentOwner('boxedverbatim', memoirFramed).owner, 'class');
});

test('library and package gates: not loaded, not loaded library, local redefinition', () => {
  const core = loadEnvironmentDefinitions('\\documentclass{article}\n\\usepackage{tcolorbox}\n');
  assert.equal(environmentOwner('tcolorbox', core).package, 'tcolorbox');
  for (const name of ['tcbraster', 'tcbitemize', 'tcboxedraster', 'tcboxeditemize',
    'tcblisting', 'tcboutputlisting', 'tcbclipinterior', 'tcbclipframe', 'tcbinvclipframe',
    'tcbcliptitle', 'boxarraystore', 'tcbexternal', 'extcolorbox', 'tcbposter',
    'posterboxenv', 'tcbposter@coverage']) {
    assert.equal(environmentOwner(name, core).owner, 'unresolved', `core does not own ${name}`);
  }
  const cases = [
    ['raster', ['tcbraster', 'tcbitemize', 'tcboxedraster', 'tcboxeditemize']],
    ['listings', ['tcblisting', 'tcboutputlisting']],
    ['listingsutf8', ['tcblisting', 'tcboutputlisting']],
    ['skins', ['tcbclipinterior', 'tcbclipframe', 'tcbinvclipframe', 'tcbcliptitle']],
    ['magazine', ['boxarraystore']],
    ['external', ['tcbexternal', 'extcolorbox']],
    ['poster', ['tcbposter', 'posterboxenv', 'tcbposter@coverage']],
  ];
  for (const [library, names] of cases) {
    const loaded = loadEnvironmentDefinitions(
      `\\documentclass{article}\n\\usepackage[${library}]{tcolorbox}\n`);
    // listingsutf8 is pdftex-only and XeLaTeX actually loads `listings`, so the
    // defining library is reported as the effective one while the raw option
    // spelling remains in the package view.
    const effective = library === 'listingsutf8' ? 'listings' : library;
    for (const name of names) {
      assert.equal(environmentOwner(name, loaded).owner, 'package', `${library}: ${name}`);
      assert.equal(environmentOwner(name, loaded).library, effective, `${library}: ${name}`);
    }
  }
  const minted = loadEnvironmentDefinitions(
    '\\documentclass{article}\n\\usepackage[minted]{tcolorbox}\n');
  assert.equal(environmentOwner('tcblisting', minted).owner, 'package',
    'minted loads listings@core, which defines tcblisting');
  const many = loadEnvironmentDefinitions('\\documentclass{article}\n\\usepackage[many]{tcolorbox}\n');
  assert.equal(environmentOwner('boxarraystore', many).owner, 'unresolved', 'many has no magazine');
  assert.equal(environmentOwner('tcbposter', many).owner, 'unresolved', 'many has no poster');
  assert.equal(environmentOwner('tcbexternal', many).owner, 'unresolved', 'many has no external');
  assert.equal(environmentOwner('tcblisting', many).owner, 'unresolved', 'many has no listings');
  const most = loadEnvironmentDefinitions('\\documentclass{article}\n\\usepackage[most]{tcolorbox}\n');
  for (const name of ['tcbraster', 'tcblisting', 'tcbexternal', 'boxarraystore', 'tcbposter']) {
    assert.equal(environmentOwner(name, most).owner, 'package', `most: ${name}`);
  }
  // Packages not loaded grant nothing.
  const none = loadEnvironmentDefinitions('\\documentclass{article}\n');
  for (const name of ['shaded', 'shaded*', 'leftbar', 'mdframed', 'itembox', 'tcolorbox',
    'tcbraster', 'boxedverbatim', 'fboxverbatim', 'qframe']) {
    assert.equal(environmentOwner(name, none).owner, 'unresolved', name);
  }
  // Local redefinitions take ownership from package/class/kernel.
  for (const [source, name] of [
    ['\\documentclass{article}\n\\usepackage{framed}\n\\renewenvironment{shaded}{A}{B}\n', 'shaded'],
    ['\\documentclass{article}\n\\usepackage{mdframed}\n\\newenvironment{mdframed}{A}{B}\n', 'mdframed'],
    ['\\documentclass{article}\n\\usepackage[most]{tcolorbox}\n\\renewenvironment{tcolorbox}{A}{B}\n', 'tcolorbox'],
    ['\\documentclass{memoir}\n\\newenvironment{qframe}{A}{B}\n', 'qframe'],
    ['\\documentclass{article}\n\\usepackage{ascmac}\n\\newenvironment{itembox}{A}{B}\n', 'itembox'],
  ]) {
    const loaded = loadEnvironmentDefinitions(source);
    const owner = environmentOwner(name, loaded);
    assert.equal(owner.owner, 'document', name);
    assert.equal(owner.definition.begin, 'A', name);
    assert.equal(owner.definition.end, 'B', name);
  }
});

test('same-name environments keep distinct providers and are never merged', () => {
  const itemboxAscmac = loadEnvironmentDefinitions('\\documentclass{article}\n\\usepackage{ascmac}\n');
  assert.equal(environmentOwner('itembox', itemboxAscmac).package, 'ascmac');
  const itemboxTcolorbox = loadEnvironmentDefinitions(
    '\\documentclass{article}\n\\usepackage{tcolorbox}\n\\newtcolorbox{itembox}{colback=white}\n');
  assert.equal(environmentOwner('itembox', itemboxTcolorbox).owner, 'document');
  assert.equal(environmentOwner('itembox', itemboxTcolorbox).definition.kind, 'tcolorbox');
  assert.equal(environmentOwner('itembox', loadEnvironmentDefinitions(
    '\\documentclass{article}\n\\usepackage{tcolorbox}\n')).owner, 'unresolved');
  // pabox: snippet style vs a project definition in another document.
  const paboxStyle = loadEnvironmentDefinitions(
    '\\documentclass{article}\n\\usepackage{tcolorbox.doc.s_snippet}\n');
  assert.equal(environmentOwner('pabox', paboxStyle).localStyle, true);
  const paboxLocal = loadEnvironmentDefinitions(
    '\\documentclass{article}\n\\usepackage{tcolorbox}\n\\newtcolorbox{pabox}[2][]{title=#2}\n');
  assert.equal(environmentOwner('pabox', paboxLocal).owner, 'document');
  assert.equal(environmentOwner('pabox', paboxLocal).definition.kind, 'tcolorbox');
  assert.equal(environmentOwner('pabox', loadEnvironmentDefinitions(
    '\\documentclass{article}\n\\usepackage{tcolorbox}\n')).owner, 'unresolved');
  // shaded: framed vs memoir vs local.
  const shadedFramed = loadEnvironmentDefinitions('\\documentclass{article}\n\\usepackage{framed}\n');
  assert.equal(environmentOwner('shaded', shadedFramed).package, 'framed');
  const shadedMemoir = loadEnvironmentDefinitions('\\documentclass{memoir}\n');
  assert.equal(environmentOwner('shaded', shadedMemoir).className, 'memoir');
  const shadedLocal = loadEnvironmentDefinitions(
    '\\documentclass{article}\n\\usepackage{framed}\n\\newenvironment{shaded}{LOCAL}{END}\n');
  assert.equal(environmentOwner('shaded', shadedLocal).owner, 'document');
  // Starred and spaced names keep their exact identity.
  assert.equal(environmentOwner('shaded', shadedFramed).owner, 'package');
  assert.equal(environmentOwner('shaded*', shadedFramed).owner, 'package');
  assert.equal(environmentOwner('boxtheorem L', loadEnvironmentDefinitions(
    '\\documentclass{article}\n\\newenvironment{boxtheorem L}{A}{B}\n')).owner, 'document');
  assert.equal(environmentOwner('boxtheorem L', loadEnvironmentDefinitions(
    '\\documentclass{article}\n')).owner, 'unresolved');
});

test('manual-local styles never leak box environments and unreadable style files stay Raw', () => {
  assert.equal(environmentOwner('boxTcbKey', loadEnvironmentDefinitions(
    '\\documentclass{article}\n')).owner, 'unresolved');
  assert.equal(environmentOwner('boxTcbKey', loadEnvironmentDefinitions(
    '\\documentclass{article}\n\\usepackage{tcolorbox.doc.s_snippet}\n')).owner, 'unresolved');
  assert.equal(environmentOwner('pabox', loadEnvironmentDefinitions(
    '\\documentclass{article}\n\\usepackage{tcolorbox.doc.s_main}\n')).owner, 'unresolved');
  const unreadable = loadEnvironmentDefinitions(
    '\\documentclass{article}\n\\usepackage{tcolorbox.doc.s_snippet}\n\\newtcolorbox{mybox}{colback=red}\n',
    {readFile: () => { throw new Error('unreadable local style'); }});
  assert.equal(environmentOwner('pabox', unreadable).localStyle, true);
  // Structural support is not claimed at step 1: every block 3D environment
  // still round-trips as source and stays Raw.
  const source = '\\begin{testbox}[title=x]\n\u4e2d\u6587 English \\(x^2\\)\n\\end{testbox}';
  const nodes = importBlocks(source, {engine: 'xelatex', environmentDefinitions: unreadable});
  assert.equal(nodes.length, 1);
  assert.equal(nodes[0].type, 'raw');
  assert.equal(serialize(nodes[0]), source);
  assert.equal(serialize(importBlocks(serialize(nodes[0]), {engine: 'xelatex',
    environmentDefinitions: unreadable})[0]), source);
});

test('the unsupported block 3D environments remain exact Raw source', () => {
  const definitions = loadEnvironmentDefinitions([
    '\\documentclass{article}',
    '\\usepackage{framed}',
    '\\usepackage[most]{tcolorbox}',
    '\\usepackage[framemethod=tikz]{mdframed}',
    '\\usepackage{ascmac}',
    '\\usepackage{tcolorbox.doc.s_main,tcolorbox.doc.s_snippet}',
    '',
  ].join('\n'));
  const structured = new Set(['shaded', 'shaded*', 'leftbar', 'mdframed', 'tcolorbox']);
  for (const row of auditedEnvironments) {
    if (structured.has(row.name)) continue;
    const source = `\\begin{${row.name}}\n\u4e2d\u6587 English $x$\n\\end{${row.name}}`;
    const nodes = importBlocks(source, {engine: 'xelatex', environmentDefinitions: definitions});
    assert.equal(nodes.length, 1, row.name);
    assert.equal(nodes[0].type, 'raw', `${row.id} ${row.name} stays Raw`);
    assert.equal(serialize(nodes[0]), source, `${row.id} ${row.name} bytes`);
    const facts = block3DEnvironmentFacts(row.name, definitions);
    assert.equal(facts.support, 'raw', row.name);
    const again = importBlocks(serialize(nodes[0]), {engine: 'xelatex', environmentDefinitions: definitions});
    assert.equal(serialize(again[0]), source, `${row.id} ${row.name} reimport`);
  }
});

test('color context follows actual mdframed/tcolorbox load relations', () => {
  const definitions = source => loadEnvironmentDefinitions(source);
  const plain = colorContext('\\documentclass{article}\n\\usepackage{mdframed}\n',
    definitions('\\documentclass{article}\n\\usepackage{mdframed}\n').packages);
  assert.ok(plain, 'mdframed always loads legacy color');
  assert.equal(plain.xcolor, false);
  const withXcolor = colorContext(
    '\\documentclass{article}\n\\usepackage[framemethod=tikz,xcolor=true]{mdframed}\n',
    definitions('\\documentclass{article}\n\\usepackage[framemethod=tikz,xcolor=true]{mdframed}\n').packages);
  assert.ok(withXcolor);
  assert.equal(withXcolor.xcolor, true);
  const tcb = colorContext('\\documentclass{article}\n\\usepackage{tcolorbox}\n',
    definitions('\\documentclass{article}\n\\usepackage{tcolorbox}\n').packages);
  assert.equal(tcb.xcolor, true, 'tcolorbox loads TikZ which loads xcolor');
  const none = colorContext('\\documentclass{article}\n\\usepackage{framed}\n',
    definitions('\\documentclass{article}\n\\usepackage{framed}\n').packages);
  assert.equal(none, null, 'framed alone loads no color package');
});

// ---------------------------------------------------------------------------
// Real XeLaTeX oracle for the fact layer. These tests run only the installed
// xelatex binary in a private temporary directory without shell escape; logs
// are test evidence only and never enter the product preview.
// ---------------------------------------------------------------------------
const has = (command, args) => {
  try { execFileSync(command, args, {stdio: 'ignore'}); return true; }
  catch (error) { return error.code !== 'ENOENT' && error.code !== 'EACCES'; }
};
const xelatexAvailable = has('xelatex', ['--version']);

function compileXe(name, source) {
  const dir = mkdtempSync(join(tmpdir(), 'lineae-3d-'));
  try {
    writeFileSync(join(dir, name + '.tex'), source, 'utf8');
    execFileSync('xelatex', ['-no-shell-escape', '-interaction=nonstopmode',
      '-halt-on-error', name + '.tex'], {
      cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
      maxBuffer: 16 * 1024 * 1024,
    });
    const log = readFileSync(join(dir, name + '.log'), 'utf8');
    const pdf = join(dir, name + '.pdf');
    assert.ok(existsSync(pdf), `${name}.pdf produced`);
    return log;
  } finally {
    rmSync(dir, {recursive: true, force: true});
  }
}

test('XeLaTeX log: most loads the resolved tcolorbox libraries and not the excluded ones', {
  skip: !xelatexAvailable && 'xelatex required',
}, () => {
  const log = compileXe('tcbmost',
    '\\documentclass{article}\n\\usepackage[most]{tcolorbox}\n\\begin{document}\n' +
    '\\begin{tcolorbox}ok\\end{tcolorbox}\n\\end{document}\n');
  const resolution = tcolorboxLibraryResolution(['most'], {engine: 'xelatex'});
  for (const file of resolution.libraryFiles) {
    assert.ok(log.includes(file), `log shows ${file} loaded`);
  }
  for (const file of ['tcbminted.code.tex', 'tcbdocumentation.code.tex', 'tcbxparse.code.tex']) {
    assert.ok(!log.includes(file), `most excludes ${file}`);
  }
  const core = compileXe('tcbcore',
    '\\documentclass{article}\n\\usepackage{tcolorbox}\n\\begin{document}\n' +
    '\\begin{tcolorbox}ok\\end{tcolorbox}\n\\end{document}\n');
  assert.ok(!core.includes('Library (tcolorbox)'), 'core loads no optional library');
  assert.equal((core.match(/Package: xcolor /g) ?? []).length, 1, 'TikZ loads xcolor once');
  assert.ok(!/Package: color /.test(core), 'tcolorbox does not load legacy color');
});

test('XeLaTeX log: mdframed method selection and first xcolor load are real', {
  skip: !xelatexAvailable && 'xelatex required',
}, () => {
  const doc = (preamble) => '\\documentclass{article}\n' + preamble +
    '\n\\begin{document}\n\\begin{mdframed}ok\\end{mdframed}\n\\end{document}\n';
  const plain = compileXe('mdplain', doc('\\usepackage{mdframed}'));
  assert.ok(plain.includes('md-frame-0.mdf'), 'default method uses md-frame-0');
  assert.ok(!plain.includes('md-frame-1.mdf'));
  assert.equal((plain.match(/Package: xcolor /g) ?? []).length, 0);
  assert.equal((plain.match(/Package: color /g) ?? []).length, 1);

  const tikz = compileXe('mdtikz', doc('\\usepackage[framemethod=tikz]{mdframed}'));
  assert.ok(tikz.includes('md-frame-1.mdf'), 'tikz method uses md-frame-1');
  assert.equal((tikz.match(/Package: xcolor /g) ?? []).length, 1, 'TikZ loads xcolor');

  const macro = compileXe('mdmacro', doc(
    '\\def\\Loadedframemethod{TikZ}\n\\usepackage[framemethod=\\Loadedframemethod]{mdframed}'));
  assert.ok(macro.includes('md-frame-1.mdf'), 'macro-resolved TikZ uses md-frame-1');

  const xcolor = compileXe('mdxcolor', doc(
    '\\usepackage[framemethod=tikz,xcolor=true]{mdframed}'));
  assert.equal((xcolor.match(/Package: xcolor /g) ?? []).length, 1, 'xcolor=true loads xcolor once');
  assert.ok(xcolor.indexOf('Package: xcolor ') > xcolor.indexOf('Package: color '),
    'mdframed loads legacy color before xcolor');

  const preloaded = compileXe('mdpreloaded', doc(
    '\\usepackage{xcolor}\n\\usepackage[framemethod=tikz,xcolor=true]{mdframed}'));
  assert.equal((preloaded.match(/Package: xcolor /g) ?? []).length, 1,
    'preloaded xcolor is not loaded twice');
  assert.ok(preloaded.indexOf('Package: xcolor ') < preloaded.indexOf('Package: mdframed '),
    'xcolor was loaded before mdframed');

  // A macro that cannot be resolved statically is not turned into a method by
  // the frontend; the fact view reports it unresolved.
  const configuration = block3DPackageConfiguration(
    '\\documentclass{article}\n\\usepackage[framemethod=\\UnknownMethod]{mdframed}\n');
  assert.equal(configuration.byName.mdframed.method.resolved, null);
  assert.equal(configuration.byName.mdframed.method.expression, '\\UnknownMethod');
  assert.equal(configuration.byName.mdframed.optionsRaw, 'framemethod=\\UnknownMethod');
});

test('XeLaTeX log: framed and memoir own the same names in different class contexts', {
  skip: !xelatexAvailable && 'xelatex required',
}, () => {
  const framed = compileXe('framedprobe',
    '\\documentclass{article}\n\\usepackage{xcolor,framed}\n\\definecolor{shadecolor}{gray}{0.9}\n' +
    '\\begin{document}\n\\begin{shaded}ok\\end{shaded}\n\\begin{leftbar}ok\\end{leftbar}\n' +
    '\\begin{shaded*}ok\\end{shaded*}\n\\end{document}\n');
  assert.ok(framed.includes('framed.sty'), 'framed package loaded');
  const memoir = compileXe('memoirprobe',
    '\\documentclass{memoir}\n\\usepackage{xcolor}\n\\definecolor{shadecolor}{gray}{0.9}\n' +
    '\\begin{document}\n\\begin{shaded}ok\\end{shaded}\n\\begin{leftbar}ok\\end{leftbar}\n' +
    '\\end{document}\n');
  assert.ok(memoir.includes('memoir.cls'));
  assert.ok(!memoir.includes('framed.sty'), 'memoir defines shaded/leftbar itself');
});
