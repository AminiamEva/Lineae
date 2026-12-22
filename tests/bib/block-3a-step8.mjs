#!/usr/bin/env node
/**
 * Block 3A step 8 acceptance: amsrefs direct \bib data, .ltb via \bibselect,
 * and real BibTeX interoperability for P357/P358/P359/P636/P637/P638 and
 * E396/E397, with XeLaTeX PDF text/font/glyph/bbox evidence in external temp
 * dirs. Browser code is only checked for import/serialize/raw/history bounds.
 *
 * Usage (from the repository root):
 *   node tests/bib/block-3a-step8.mjs [--out=<report.json>] [--only=<kind|id,...>] [--probe]
 */

import {createToolchain} from './compile/lib/tools.mjs';
import {createHash} from 'node:crypto';
import {mkdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {
  compareLayout, deLigature, expectContains, expectNotContains, flatLines,
  flatten, fontsSignature, makeWorkDirectory, readSafe, run,
} from './block-3a-step-common.mjs';
import {loadEnvironmentDefinitions} from '../../apps/web/latex/environment-definitions.mjs';
import {importBlocks, serialize} from '../../apps/web/src/editor/latex-codec.js';
import {Schema} from '@tiptap/pm/model';

const arg = name => process.argv.find(value => value.startsWith(`--${name}=`))?.slice(name.length + 3) ?? null;
const outArg = arg('out') ? resolve(arg('out')) : null;
const onlyArg = arg('only') ? new Set(arg('only').split(',')) : null;
const selected = (kind, id) => !onlyArg || onlyArg.has(kind) || onlyArg.has(id);
const probe = process.argv.includes('--probe');
const toolchain = createToolchain({engine: 'xelatex', driver: 'latexmk'});
process.on('exit', () => toolchain.cleanup());

const CORPUS = (process.env.LINEAE_CORPUS || 'lineae-corpus-535-20261119');
const corpus = (...parts) => join(CORPUS, ...parts);
const P358_FILE = corpus('data', 'paper', 'arxiv_1', 'arxiv-2611.22992', 'source',
  'Generators_of_derived_category_and_toric_Frobenius_morphism.tex');
const P359_FILE = corpus('data', 'paper', 'arxiv_1', 'arxiv-2611.24675', 'source', 'DualGTSums.tex');
const P358_DUP = corpus('data', 'paper', 'arxiv', 'arxiv-2611.22992', 'source',
  'Generators_of_derived_category_and_toric_Frobenius_morphism.tex');
const P359_DUP = corpus('data', 'paper', 'arxiv', 'arxiv-2611.24675', 'source', 'DualGTSums.tex');

const visible = result => flatten(deLigature(result.text ?? ''));
const sha256 = file => createHash('sha256').update(readFileSync(file)).digest('hex');
const count = (haystack, needle) => haystack.split(needle).length - 1;

const SHARED_ENTRIES = String.raw`\bib{knuth}{article}{
  author={Knuth, Donald E.},
  author={Graham, Ronald L.},
  title={Concrete mathematics $x^2$},
  journal={Journal of Number Theory},
  volume={10},
  number={2},
  pages={1--10},
  date={1994},
}
\bib{li}{book}{
  author={Li, Ming},
  title={集合论},
  publisher={科学出版社},
  address={北京},
  date={2001},
}
\bib{mix}{book}{
  author={Zhang, Xuecheng},
  title={中英混排题名},
  publisher={混合出版社},
  address={上海},
  date={2021},
}`;

const SHARED_BIB = String.raw`@article{knuth,
  author={Knuth, Donald E. and Graham, Ronald L.},
  title={Concrete mathematics $x^2$},
  journal={Journal of Number Theory},
  volume={10},
  number={2},
  pages={1--10},
  year={1994},
}
@book{li,
  author={Li, Ming},
  title={集合论},
  publisher={科学出版社},
  address={北京},
  year={2001},
}
@book{mix,
  author={Zhang, Xuecheng},
  title={中英混排题名},
  publisher={混合出版社},
  address={上海},
  year={2021},
}
`;

const sharedPreamble = (options, hyperref = false) => [
  '\\documentclass{ctexart}',
  '\\usepackage{amsmath}',
  ...(hyperref ? ['\\usepackage[colorlinks]{hyperref}'] : []),
  options === null ? '\\usepackage{amsrefs}' : `\\usepackage[${options}]{amsrefs}`,
].join('\n');

const sharedBody = bibliography => [
  '\\section{First}',
  'Cites: \\cite{knuth}, \\cite{li}, \\cite{mix}. Math $a^2+b^2=c^2$.',
  '\\newpage',
  '\\section{Second}',
  'Again \\cite{knuth} and \\cite{li}.',
  bibliography,
].join('\n');

function sharedDocument({options, workflow, hyperref = false}) {
  const bibliography = workflow === 'direct'
    ? `\\begin{bibdiv}\n\\begin{biblist}\n${SHARED_ENTRIES}\n\\end{biblist}\n\\end{bibdiv}`
    : workflow === 'ltb'
      ? '\\begin{bibdiv}\n\\begin{biblist}\n\\bibselect{refs}\n\\end{biblist}\n\\end{bibdiv}'
      : '\\bibliographystyle{amsxport}\n\\bibliography{refs}';
  const tex = [sharedPreamble(options, hyperref), '\\begin{document}',
    sharedBody(bibliography), '\\end{document}', ''].join('\n');
  return {
    tex,
    files: workflow === 'ltb'
      ? {name: 'refs.ltb', content: `${SHARED_ENTRIES}\n\\endinput\n`}
      : workflow === 'bibtex' ? {name: 'refs.bib', content: SHARED_BIB} : null,
  };
}

function p358Document() {
  const entries = String.raw`\bib{knuth}{article}{
  author={Knuth, Donald E.},
  author={Graham, Ronald L.},
  title={Concrete mathematics $x^2$},
  journal={jnt},
  volume={10},
  number={2},
  pages={1--10},
  date={1994},
}
\bib{li}{book}{
  author={Li, Ming},
  title={集合论},
  publisher={科学出版社},
  address={北京},
  date={2001},
}
\bib{mix}{book}{
  author={Zhang, Xuecheng},
  title={中英混排题名},
  publisher={混合出版社},
  address={上海},
  date={2021},
}`;
  return [
    '\\documentclass{ctexart}',
    '\\usepackage{amsmath}',
    '\\usepackage[alphabetic,abbrev,lite]{amsrefs}',
    '\\DefineJournal{jnt}{0022-314X}{J. Number Theory}{Journal of Number Theory}',
    '\\begin{document}',
    sharedBody(`\\begin{bibdiv}\n\\begin{biblist}\n${entries}\n\\end{biblist}\n\\end{bibdiv}`),
    '\\end{document}', '',
  ].join('\n');
}

function p359Document(options) {
  const entries = String.raw`\bib{knuthA}{article}{
  author={Knuth, Donald E.},
  author={Graham, Ronald L.},
  title={Concrete mathematics $x^2$},
  journal={Journal of Number Theory},
  volume={10},
  number={2},
  pages={1--10},
  date={1994},
}
\bib{knuthB}{book}{
  author={Knuth, Donald E.},
  author={Graham, Ronald L.},
  title={Second same author book},
  publisher={Addison-Wesley},
  address={Reading},
  date={1990},
}
\bib{li}{book}{
  author={Li, Ming},
  title={集合论},
  publisher={科学出版社},
  address={北京},
  date={2001},
}
\bib{mix}{book}{
  author={Zhang, Xuecheng},
  title={中英混排题名},
  publisher={混合出版社},
  address={上海},
  date={2021},
}`;
  return [
    '\\documentclass{ctexart}',
    '\\usepackage{amsmath}',
    options === null ? '\\usepackage{amsrefs}' : `\\usepackage[${options}]{amsrefs}`,
    '\\begin{document}',
    '\\section{First}',
    'Cites: \\cite{knuthA}, \\cite{knuthB}, \\cite{li}, \\cite{mix}. Math $a^2+b^2=c^2$.',
    '\\newpage',
    '\\section{Second}',
    'Again \\cite{knuthA} and \\cite{li}.',
    `\\begin{bibdiv}\n\\begin{biblist}\n${entries}\n\\end{biblist}\n\\end{bibdiv}`,
    '\\end{document}', '',
  ].join('\n');
}

function compileCases() {
  const shared = (id, options, hyperref = false) => {
    const direct = {id, workflow: 'direct', options, hyperref};
    const ltb = {id, workflow: 'ltb', options, hyperref};
    const bibtex = {id, workflow: 'bibtex', options, hyperref};
    return [direct, ltb, bibtex];
  };
  return [
    ...shared('P357', 'alphabetic'),
    {id: 'P358', workflow: 'direct', options: 'alphabetic,abbrev,lite', tex: p358Document()},
    {id: 'P359', workflow: 'direct', options: 'nobysame', tex: p359Document('nobysame')},
    {id: 'P359-control', workflow: 'direct', options: null, tex: p359Document(null), control: true},
    ...shared('P636', null),
    ...shared('P637', 'abbrev,alphabetic'),
    ...shared('P638', 'alphabetic,backrefs,lite', true),
  ];
}

function runXe(directory, phase, steps, errors) {
  const step = run(toolchain, directory, toolchain.commands.xelatex,
    ['-interaction=nonstopmode', '-halt-on-error', 'main.tex'], phase);
  steps.push(step);
  if (step.exit !== 0) errors.push(`xelatex ${phase} exit ${step.exit}${step.error ? ': ' + step.error : ''}`);
  return step;
}

function compileDocument(directory, spec, {maxPostRuns = 8} = {}) {
  const {tex, files = {}, backend = null} = spec;
  writeFileSync(join(directory, 'main.tex'), tex);
  if (files?.name) writeFileSync(join(directory, files.name), files.content);
  const steps = [], errors = [];
  runXe(directory, 'initial', steps, errors);
  let backendStep = null;
  if (!errors.length && backend === 'bibtex') {
    if (!toolchain.commands.bibtex) errors.push('bibtex unavailable');
    else {
      backendStep = run(toolchain, directory, toolchain.commands.bibtex, ['main'], 'bibtex');
      steps.push(backendStep);
      if (backendStep.exit !== 0) errors.push(`bibtex exit ${backendStep.exit}`);
      if (!readSafe(join(directory, 'main.bbl'))) errors.push('bibtex did not produce main.bbl');
    }
  }
  let stable = false;
  let xelatexRuns = 1;
  let previousAux = null;
  if (!errors.length) {
    for (let index = 1; index <= maxPostRuns; index += 1) {
      runXe(directory, backend ? `post-bibtex-${index}` : `direct-${index}`, steps, errors);
      xelatexRuns += 1;
      if (errors.length) break;
      const aux = readSafe(join(directory, 'main.aux'));
      if (previousAux !== null && aux === previousAux && xelatexRuns >= 3) {
        stable = true;
        break;
      }
      previousAux = aux;
    }
    if (!stable) errors.push(`aux did not stabilise within ${maxPostRuns} post runs`);
  }
  const artifacts = Object.fromEntries(
    ['aux', 'bbl', 'blg', 'brf'].map(name => [name, readSafe(join(directory, `main.${name}`))]));
  let info = null, text = null, fonts = null, bbox = null;
  if (!errors.length) {
    info = toolchain.readPdfInfo(directory);
    text = toolchain.readPdfText(directory);
    fonts = toolchain.readPdfFonts(directory);
    bbox = toolchain.readPdfBbox(directory);
    if (!info?.parsed?.pages) errors.push('pdfinfo failed');
    if (text === null) errors.push('pdftotext failed');
    if (!fonts?.raw?.trim()) errors.push('pdffonts failed');
    if (!bbox?.parsed?.pages?.length) errors.push('bbox extraction failed');
  }
  return {steps, errors, stable, xelatexRuns, backendStep, artifacts, info, text, fonts, bbox};
}

function commonChecks(errors, result, label, {chinese = true} = {}) {
  const flat = visible(result);
  if (!flat) errors.push(`${label} PDF text missing`);
  expectContains(errors, result.fonts?.raw, 'LMRoman', `${label} Latin font`);
  expectContains(errors, result.fonts?.raw, 'CMMI', `${label} math font`);
  if (chinese) {
    expectContains(errors, flat, '集合论', `${label} Chinese title`);
    expectContains(errors, flat, '中英混排题名', `${label} mixed title`);
    expectContains(errors, result.fonts?.raw, 'KaiTi', `${label} KaiTi font`);
    expectContains(errors, result.fonts?.raw, 'SimSun', `${label} SimSun font`);
  }
  if (!flatLines(result.bbox ?? {}).length) errors.push(`${label} bbox missing lines`);
  if (!(result.info?.parsed?.pages > 0)) errors.push(`${label} PDF pages missing`);
  if (!result.stable) errors.push(`${label} TeX output did not stabilise`);
  if (result.xelatexRuns < 3) errors.push(`${label} expected multiple XeLaTeX runs, got ${result.xelatexRuns}`);
}

function checkCase(record, result, errors) {
  const {id, workflow, options} = record;
  if (workflow === 'direct' || workflow === 'ltb') {
    if (result.steps.some(step => /bibtex/i.test(step.tool))) {
      errors.push(`${id} ${workflow} unexpectedly invoked BibTeX`);
    }
  } else if (workflow === 'bibtex') {
    if (!result.backendStep || result.backendStep.exit !== 0) errors.push(`${id} BibTeX success not recorded`);
    if (!result.artifacts.bbl?.includes('\\bib{')) errors.push(`${id} BibTeX main.bbl missing entries`);
  }
  if (workflow === 'ltb' && !result.artifacts.bbl?.includes('\\bib{')) {
    errors.push(`${id} ltb main.bbl missing entries`);
  }
  if (workflow === 'direct' && !result.artifacts.aux?.includes('\\bibcite{')) {
    errors.push(`${id} direct .aux missing bibcite`);
  }
  const expectedStyle = options?.includes('alphabetic') ? 'amsra' : 'amsrn';
  if (workflow !== 'direct') {
    if (!result.artifacts.aux?.includes(`\\bibstyle{${expectedStyle}}`)) {
      errors.push(`${id} ${workflow} expected \\bibstyle{${expectedStyle}}`);
    }
  }
  const flat = visible(result);
  if (id === 'P358') {
    expectContains(errors, flat, '[KG94]', 'P358 alphabetic label');
    expectContains(errors, flat, '[Li01]', 'P358 alphabetic label Li');
    expectContains(errors, flat, '[Zha21]', 'P358 alphabetic label Zhang');
    expectContains(errors, flat, 'D. E. Knuth and R. L. Graham', 'P358 abbrev initials');
    expectContains(errors, flat, 'M. Li', 'P358 abbrev Chinese author initials');
    expectContains(errors, flat, 'X. Zhang', 'P358 abbrev mixed author initials');
    expectContains(errors, flat, 'J. Number Theory', 'P358 short journal');
    expectNotContains(errors, flat, 'Journal of Number Theory', 'P358 abbrev must shorten xref journal');
    expectNotContains(errors, flat, '↑', 'P358 without backrefs');
  } else if (id === 'P359') {
    expectContains(errors, flat, 'Cites: [1], [2], [3], [4].', 'P359 numeric citation labels');
    if (count(flat, 'Donald E. Knuth and Ronald L. Graham') !== 2) {
      errors.push('P359 nobysame did not repeat the same authors');
    }
    expectContains(errors, flat, 'Donald E. Knuth and Ronald L. Graham, Second same author book',
      'P359 repeated author entry');
    expectContains(errors, flat, 'Ming Li', 'P359 Chinese author');
    expectContains(errors, flat, 'Xuecheng Zhang', 'P359 mixed author');
  } else if (id === 'P359-control') {
    expectContains(errors, flat, 'Cites: [1], [2], [3], [4].', 'P359 control numeric labels');
    if (count(flat, 'Donald E. Knuth and Ronald L. Graham') !== 1) {
      errors.push('P359 default control did not suppress repeated authors');
    }
    expectNotContains(errors, flat, 'Donald E. Knuth and Ronald L. Graham, Second same author book',
      'P359 default control');
  } else if (id === 'P357') {
    expectContains(errors, flat, 'Cites: [KG94], [Li01], [Zha21].', 'P357 alphabetic citations');
    expectContains(errors, flat, 'Donald E. Knuth and Ronald L. Graham', 'P357 full author names');
    expectContains(errors, flat, 'Ming Li', 'P357 Chinese author full name');
    expectContains(errors, flat, 'Xuecheng Zhang', 'P357 mixed author full name');
    expectNotContains(errors, flat, 'M. Li', 'P357 must not abbreviate authors');
    expectNotContains(errors, flat, '↑', 'P357 without backrefs');
  } else if (id === 'P636') {
    expectContains(errors, flat, 'Cites: [1], [2], [3].', 'P636 default numeric citations');
    expectContains(errors, flat, '[3] Xuecheng Zhang', 'P636 default numeric entry');
    expectContains(errors, flat, 'Donald E. Knuth and Ronald L. Graham', 'P636 default full authors');
    expectNotContains(errors, flat, '↑', 'P636 without backrefs');
  } else if (id === 'P637') {
    expectContains(errors, flat, 'Cites: [KG94], [Li01], [Zha21].', 'P637 abbrev alphabetic citations');
    expectContains(errors, flat, 'D. E. Knuth and R. L. Graham', 'P637 abbrev initials');
    expectContains(errors, flat, 'M. Li', 'P637 abbrev Chinese initials');
    expectContains(errors, flat, 'X. Zhang', 'P637 abbrev mixed initials');
    expectNotContains(errors, flat, '↑', 'P637 without backrefs');
  } else if (id === 'P638') {
    expectContains(errors, flat, 'Cites: [KG94], [Li01], [Zha21].', 'P638 alphabetic citations');
    expectContains(errors, flat, '↑1, 2', 'P638 backrefs pages for multi-page citation');
    expectContains(errors, flat, '↑1', 'P638 backrefs page for single citation');
    expectContains(errors, flat, 'Donald E. Knuth and Ronald L. Graham', 'P638 full authors');
    expectContains(errors, result.artifacts.aux, '\\backcite{knuth}', 'P638 aux backcite');
    expectContains(errors, result.artifacts.brf, '\\backcite {knuth}', 'P638 brf backcite');
  }
  commonChecks(errors, result, `${id} ${workflow}`, {chinese: true});
}

const stepRecord = step => ({
  tool: step.tool, phase: step.phase, command: step.command,
  exit: step.exit, stdout: step.stdout, stderr: step.stderr,
});

async function runCase(item, root) {
  const directory = join(root, `${item.workflow}-${item.id}`);
  mkdirSync(directory, {recursive: true});
  const errors = [];
  const specBase = item.tex ? {tex: item.tex} : sharedDocument({
    options: item.options, workflow: item.workflow, hyperref: item.hyperref,
  });
  const spec = {...specBase, backend: item.workflow === 'bibtex' ? 'bibtex' : null};
  const result = compileDocument(directory, spec);
  errors.push(...result.errors);
  const record = {
    id: item.id, workflow: item.workflow, options: item.options,
    ...(item.control ? {control: true} : {}),
    status: 'PASS', directory, errors,
    stable: result.stable, xelatexRuns: result.xelatexRuns,
    backend: item.workflow === 'bibtex' ? 'bibtex' : null,
    backendSuccess: Boolean(result.backendStep?.exit === 0),
    steps: result.steps.map(stepRecord),
    artifacts: result.artifacts,
    pdf: {
      pages: result.info?.parsed?.pages ?? null,
      text: result.text,
      fonts: result.fonts?.raw ?? null,
      bboxPages: result.bbox?.parsed?.pages?.length ?? 0,
      bbox: result.bbox,
    },
  };
  if (!errors.length) checkCase(record, result, errors);
  record.status = errors.length ? 'FAIL' : 'PASS';
  if (errors.length) console.log(`FAIL: ${item.id} ${item.workflow}` + (errors.length ? ' - ' + errors.join('; ') : ''));
  else console.log(`PASS: ${item.id} ${item.workflow}`);
  return {record, result, errors};
}

function compileCorpus(sourcePath, directory, spec) {
  mkdirSync(directory, {recursive: true});
  const source = readSafe(sourcePath);
  if (source === null) return {errors: [`corpus source missing: ${sourcePath}`], directory};
  const result = compileDocument(directory, {tex: source, maxPostRuns: 8});
  return {source, result, errors: [...result.errors], directory};
}

async function runCorpus(root) {
  const records = [];
  const sources = [
    {
      id: 'P358', file: P358_FILE, duplicate: P358_DUP,
      check(errors, result) {
        const flat = visible(result);
        expectContains(errors, flat, 'References', 'P358 corpus references heading');
        expectContains(errors, flat, '[AKMW02]', 'P358 corpus alphabetic label');
        expectContains(errors, flat, '[Ach15]', 'P358 corpus abbrev alphabetic label');
        expectContains(errors, flat, '[And25]', 'P358 corpus label');
        expectContains(errors, flat, 'D. Abramovich', 'P358 corpus abbrev author initials');
        expectContains(errors, flat, 'Int. Math. Res. Not.', 'P358 corpus abbrev journal');
        expectContains(errors, flat, 'Journal of the American Mathematical Society', 'P358 corpus full journal');
        expectContains(errors, flat, '↑25, 26', 'P358 corpus hyperref backrefs');
        expectContains(errors, result.artifacts.aux, '\\bibstyle{amsra}', 'P358 corpus bibstyle');
        expectContains(errors, result.fonts?.raw, 'LMRoman', 'P358 corpus Latin font');
        expectContains(errors, result.fonts?.raw, 'CMMI', 'P358 corpus math font');
      },
    },
    {
      id: 'P359', file: P359_FILE, duplicate: P359_DUP,
      check(errors, result) {
        const flat = visible(result);
        expectContains(errors, flat, 'References', 'P359 corpus references heading');
        expectContains(errors, flat, '[1] G. W. Anderson, Log-algebraicity', 'P359 corpus numeric entry');
        expectContains(errors, flat, '[2] G. W. Anderson, W. D. Brownawell', 'P359 corpus nobysame repeated author');
        if (count(flat, 'G. W. Anderson') < 3) errors.push('P359 corpus repeated author missing');
        expectContains(errors, result.artifacts.aux, '\\bibstyle{amsrn}', 'P359 corpus bibstyle');
        expectContains(errors, result.fonts?.raw, 'LMRoman', 'P359 corpus Latin font');
        expectContains(errors, result.fonts?.raw, 'LMMathItalic', 'P359 corpus math font');
      },
    },
  ];
  for (const item of sources) {
    const directory = join(root, `corpus-${item.id}`);
    const compiled = compileCorpus(item.file, directory, {});
    const errors = compiled.errors ? [...compiled.errors] : [];
    let result = compiled.result;
    if (result && !errors.length) {
      checkCommonCorpus(errors, result, item.id);
      item.check(errors, result, compiled.source);
    }
    let duplicateEqual = null;
    if (readSafe(item.file) !== null && readSafe(item.duplicate) !== null) {
      duplicateEqual = sha256(item.file) === sha256(item.duplicate);
      if (!duplicateEqual) errors.push(`${item.id} duplicate corpus path content differs`);
    } else {
      errors.push(`${item.id} duplicate corpus path missing`);
    }
    const record = {
      id: item.id, file: item.file, duplicateFile: item.duplicate,
      duplicateSameContent: duplicateEqual,
      status: errors.length ? 'FAIL' : 'PASS', directory, errors,
      stable: result?.stable ?? false, xelatexRuns: result?.xelatexRuns ?? 0,
      steps: (result?.steps ?? []).map(stepRecord),
      artifacts: result?.artifacts ?? {},
      pdf: result ? {
        pages: result.info?.parsed?.pages ?? null,
        text: result.text,
        fonts: result.fonts?.raw ?? null,
        bboxPages: result.bbox?.parsed?.pages?.length ?? 0,
        bbox: result.bbox,
      } : null,
    };
    records.push(record);
    console.log(`${record.status}: corpus ${item.id}` +
      (errors.length ? ' - ' + errors.join('; ') : ''));
  }
  return records;
}

function checkCommonCorpus(errors, result, label) {
  const flat = visible(result);
  if (!flat) errors.push(`${label} corpus PDF text missing`);
  if (!(result.info?.parsed?.pages > 0)) errors.push(`${label} corpus PDF pages missing`);
  if (!flatLines(result.bbox ?? {}).length) errors.push(`${label} corpus bbox missing lines`);
  if (!result.stable) errors.push(`${label} corpus TeX output did not stabilise`);
  if (result.xelatexRuns < 3) errors.push(`${label} corpus expected multiple XeLaTeX runs`);
}

function stripBbox(result) {
  return {bbox: result.bbox, text: result.text, fonts: result.fonts};
}

function compareWorkflows(caseRecords, resultsById) {
  const comparisons = [];
  for (const id of ['P357', 'P636', 'P637', 'P638']) {
    const direct = resultsById[`${id}:direct`];
    const ltb = resultsById[`${id}:ltb`];
    const bibtex = resultsById[`${id}:bibtex`];
    const errors = [];
    if (!direct || !ltb || !bibtex) {
      errors.push(`${id} workflows missing`);
    } else {
      errors.push(...compareLayout(direct.bbox, ltb.bbox).map(msg => `${id} direct/ltb ${msg}`));
      errors.push(...compareLayout(direct.bbox, bibtex.bbox).map(msg => `${id} direct/bibtex ${msg}`));
      if (visible(direct) !== visible(ltb)) errors.push(`${id} direct/ltb text differs`);
      if (visible(direct) !== visible(bibtex)) errors.push(`${id} direct/bibtex text differs`);
      if (fontsSignature(direct.fonts?.raw) !== fontsSignature(ltb.fonts?.raw)) {
        errors.push(`${id} direct/ltb fonts differ`);
      }
      if (fontsSignature(direct.fonts?.raw) !== fontsSignature(bibtex.fonts?.raw)) {
        errors.push(`${id} direct/bibtex fonts differ`);
      }
    }
    const record = {
      id, status: errors.length ? 'FAIL' : 'PASS', errors,
      directVsLtbLayoutEqual: Boolean(!errors.length),
      directVsBibtexLayoutEqual: Boolean(!errors.length),
      textEqual: Boolean(!errors.length),
      fontsEqual: Boolean(!errors.length),
    };
    comparisons.push(record);
    console.log(`${record.status}: compare ${id} direct/ltb/bibtex` +
      (errors.length ? ' - ' + errors.join('; ') : ''));
  }
  return comparisons;
}

function browserChecks() {
  const errors = [];
  const definitions = loadEnvironmentDefinitions(String.raw`\documentclass{article}
\usepackage[alphabetic,backrefs,lite]{amsrefs}
`);
  const source = String.raw`\begin{bibdiv}
\noindent Section text $z^2$. % keep

\begin{biblist}[refs]
% entries follow
\bib{knuth}{article}{
  % leading comment
  author={Donald E. Knuth},
  title={The TeXbook $x^2$ 中文},
  year={1984}
}
\bib{explicit}{book}{
  author={Li, Ming},
  title={集合论},
  label={[K]},
  year={2001},
}
\end{biblist}
\end{bibdiv}`;
  const nodes = importBlocks(source, {engine: 'xelatex', environmentDefinitions: definitions});
  const roundtrip = nodes.map(block => serialize(block)).join('');
  const structured = nodes.length === 1 && nodes[0].type === 'blockquote' &&
    nodes[0].content.some(child => child.type === 'orderedList') &&
    roundtrip === source;
  if (!structured) errors.push('step 8 browser structured import/roundtrip failed');

  let fieldEditPreserved = false;
  if (structured) {
    const json = JSON.parse(JSON.stringify(nodes));
    const list = json[0].content.find(child => child.type === 'orderedList');
    const item = list.content[0];
    const titleParagraph = item.content.find(paragraph =>
      paragraph.content?.some(child => child.text?.includes('TeXbook')));
    if (!titleParagraph) errors.push('step 8 title paragraph missing');
    else {
      titleParagraph.content[0].text = 'Edited title ';
      const output = json.map(block => serialize(block)).join('').trim();
      const parsed = importBlocks(output, {engine: 'xelatex', environmentDefinitions: definitions});
      fieldEditPreserved = output.includes('author={Donald E. Knuth}') &&
        output.includes('title={Edited title $x^2$ 中文}') &&
        output.includes('year={1984}') && output.includes('label={[K]}') &&
        output.includes('% leading comment') &&
        output.includes('\\noindent Section text $z^2$. % keep') &&
        parsed.length === 1 && parsed[0].type === 'blockquote';
      if (!fieldEditPreserved) errors.push('step 8 field edit lost sibling fields/math/comments');
    }
  }

  const rawCases = [
    String.raw`\begin{biblist}
\bib{a}{article}{author={A}, unknown={B}}
\end{biblist}`,
    String.raw`\begin{biblist}
\bib{a}{article}{author={A}, title={\MR{123}}}
\end{biblist}`,
  ];
  const rawPreserved = rawCases.every(rawSource => {
    const [node] = importBlocks(rawSource, {engine: 'xelatex', environmentDefinitions: definitions});
    return node && node.type === 'raw' && serialize(node) === rawSource;
  });
  if (!rawPreserved) errors.push('step 8 bad fields or unknown macros were not kept Raw');
  const placeholder = loadEnvironmentDefinitions('\\documentclass{article}\n\\usepackage[...]{amsrefs}\n');
  const placeholderSource = String.raw`\begin{biblist}
\bib{knuth}{article}{
  author={Donald E. Knuth},
  title={The TeXbook $x^2$ 中文},
  year={1984},
}
\end{biblist}`;
  const [placeholderNode] = importBlocks(placeholderSource, {engine: 'xelatex', environmentDefinitions: placeholder});
  if (!(placeholderNode?.type === 'raw' && serialize(placeholderNode) === placeholderSource)) {
    errors.push('step 8 placeholder amsrefs options were not kept Raw');
  }
  const report = {
    status: errors.length ? 'FAIL' : 'PASS',
    structuredRoundtrip: structured,
    fieldEditPreserved,
    rawPreserved,
    placeholderRaw: placeholderNode?.type === 'raw',
    errors,
  };
  console.log(`${report.status}: browser import/serialize/raw checks` +
    (errors.length ? ' - ' + errors.join('; ') : ''));
  return report;
}

async function runHistoryCheck() {
  const errors = [];
  const definitions = loadEnvironmentDefinitions(String.raw`\documentclass{article}
\usepackage[alphabetic,backrefs,lite]{amsrefs}
`);
  const {EditorState} = await import('@tiptap/pm/state');
  const {history, undo, redo} = await import('@tiptap/pm/history');
  const schema = new Schema({
    marks: {bold: {}, italic: {}},
    nodes: {
      doc: {content: 'block*'},
      text: {group: 'inline'},
      paragraph: {group: 'block', content: 'inline*'},
      math: {group: 'inline', inline: true, atom: true,
        attrs: {latex: {default: ''}, display: {default: false}, delimiter: {default: '$'}}},
      raw: {group: 'block', attrs: {source: {default: ''}}},
      blockquote: {group: 'block', content: 'block*', attrs: {
        latexEnvironment: {default: null}, environmentParameters: {default: null},
        environmentSource: {default: null}}},
      orderedList: {group: 'block', content: 'listItem+', attrs: {
        latexEnvironment: {default: null}, environmentParameters: {default: null},
        listVariant: {default: null}, customListSource: {default: null}}},
      listItem: {content: 'paragraph+', attrs: {itemLabel: {default: null}}},
    },
  });
  const source = String.raw`\begin{biblist}
\bib{knuth}{article}{
  author={Donald E. Knuth},
  title={The TeXbook $x^2$ 中文},
  year={1984},
}
\end{biblist}`;
  const nodes = importBlocks(source, {engine: 'xelatex', environmentDefinitions: definitions});
  let state;
  try {
    state = EditorState.create({schema, doc: schema.nodeFromJSON({type: 'doc', content: nodes}), plugins: [history()]});
  } catch (error) {
    errors.push('step 8 history schema failed: ' + error.message);
    return {status: 'FAIL', undoRestored: false, redoMatched: false, errors};
  }
  const text = () => serialize(state.doc.toJSON()).trim();
  const before = text();
  if (before !== source) errors.push('step 8 history initial roundtrip mismatch');
  let end = 0;
  state.doc.descendants((node, pos) => {
    if (!end && node.type.name === 'paragraph' && JSON.stringify(node.content).includes('TeXbook')) {
      end = pos + node.nodeSize - 1;
    }
  });
  if (!end) errors.push('step 8 history title position missing');
  let edited = before, undoRestored = false, redoMatched = false;
  if (end) {
    state = state.apply(state.tr.insertText(' Edited', end).setMeta('addToHistory', true));
    edited = text();
    if (!/The TeXbook \$x\^2\$ 中文 Edited/.test(edited)) errors.push('step 8 field edit missing');
    if (!/author=\{Donald E\. Knuth\}/.test(edited) || !/year=\{1984\}/.test(edited)) {
      errors.push('step 8 edit lost adjacent fields');
    }
    let tr = null;
    if (!undo(state, next => { tr = next; })) errors.push('step 8 undo unavailable');
    else {
      state = state.apply(tr);
      undoRestored = text() === before;
      if (!undoRestored) errors.push('step 8 undo did not restore source');
    }
    tr = null;
    if (!redo(state, next => { tr = next; })) errors.push('step 8 redo unavailable');
    else {
      state = state.apply(tr);
      redoMatched = text() === edited;
      if (!redoMatched) errors.push('step 8 redo mismatch');
    }
  }
  const report = {status: errors.length ? 'FAIL' : 'PASS', undoRestored, redoMatched, errors};
  console.log(`${report.status}: browser history` + (errors.length ? ' - ' + errors.join('; ') : ''));
  return report;
}

async function runArticleRegression(root) {
  const directory = join(root, 'article-regression');
  mkdirSync(directory, {recursive: true});
  const tex = String.raw`\documentclass{article}
\usepackage{amsmath}
\usepackage{amsrefs}
\begin{document}
Article text and inline math $E=mc^2$.
\begin{equation} a^2+b^2=c^2 \end{equation}
Cite: \cite{knuth}.
\begin{bibdiv}
\begin{biblist}
\bib{knuth}{article}{
  author={Knuth, Donald E.},
  title={The Art of Computer Programming},
  journal={Addison-Wesley},
  volume={1},
  date={1984},
}
\end{biblist}
\end{bibdiv}
\end{document}
`;
  const result = compileDocument(directory, {tex});
  const errors = [...result.errors];
  const flat = visible(result);
  expectContains(errors, flat, 'Article text and inline math', 'P636 article regression text');
  expectContains(errors, flat, 'E = mc2', 'P636 article regression inline math');
  expectContains(errors, flat, '(1)', 'P636 article regression display math');
  expectContains(errors, flat, 'Cite: [1].', 'P636 article regression citation');
  expectContains(errors, flat, 'References', 'P636 article regression bibliography heading');
  expectContains(errors, result.fonts?.raw, 'LMRoman', 'P636 article regression Latin font');
  expectContains(errors, result.fonts?.raw, 'CMMI', 'P636 article regression math font');
  const record = {
    status: errors.length ? 'FAIL' : 'PASS', directory, errors,
    stable: result.stable, xelatexRuns: result.xelatexRuns,
    steps: result.steps.map(stepRecord),
    artifacts: result.artifacts,
    pdf: {
      pages: result.info?.parsed?.pages ?? null,
      text: result.text,
      fonts: result.fonts?.raw ?? null,
      bboxPages: result.bbox?.parsed?.pages?.length ?? 0,
    },
  };
  console.log(`${record.status}: article text/math regression` +
    (errors.length ? ' - ' + errors.join('; ') : ''));
  return record;
}

async function main() {
  if (!toolchain.commands.xelatex || !toolchain.commands.pdfinfo ||
      !toolchain.commands.pdftotext || !toolchain.commands.pdffonts || !toolchain.commands.bibtex) {
    console.log('BLOCKED: unavailable tools for step 8 acceptance (xelatex/pdf*/bibtex)');
    process.exitCode = 2;
    return;
  }
  const work = makeWorkDirectory('lineae-3a-step8-');
  console.log(`Work directory: ${work}`);
  const report = {
    step: 8,
    tools: Object.fromEntries(Object.entries(toolchain.commands).map(([name, command]) => [name, {command}])),
    versions: toolchain.versions().versions,
    locale: {
      intl: Intl.DateTimeFormat().resolvedOptions().locale,
      lang: process.env.LANG ?? null,
      lcAll: process.env.LC_ALL ?? null,
    },
    cases: [],
    corpusExamples: [],
    comparisons: [],
    browser: null,
    history: null,
    articleRegression: null,
    failures: 0,
  };
  const resultsById = {};
  if (!probe) {
    for (const item of compileCases().filter(item => selected(item.workflow, item.id))) {
      const {record, result, errors} = await runCase(item, work);
      report.cases.push(record);
      resultsById[`${item.id}:${item.workflow}`] = result;
      if (errors.length) report.failures += 1;
    }
    if (selected('corpus', 'P358') || selected('corpus', 'P359')) {
      for (const record of await runCorpus(work)) {
        if (!onlyArg || onlyArg.has('corpus') || onlyArg.has(record.id)) {
          report.corpusExamples.push(record);
          if (record.errors.length) report.failures += 1;
        }
      }
    }
    if (selected('compare', null) && !onlyArg) {
      report.comparisons = compareWorkflows(report.cases, resultsById);
      report.failures += report.comparisons.filter(record => record.status !== 'PASS').length;
    } else if (!onlyArg) {
      report.comparisons = compareWorkflows(report.cases, resultsById);
      report.failures += report.comparisons.filter(record => record.status !== 'PASS').length;
    }
    if (selected('browser', null)) {
      report.browser = browserChecks();
      if (report.browser.status !== 'PASS') report.failures += 1;
      report.history = await runHistoryCheck();
      if (report.history.status !== 'PASS') report.failures += 1;
    }
    if (selected('article', null)) {
      report.articleRegression = await runArticleRegression(work);
      if (report.articleRegression.status !== 'PASS') report.failures += 1;
    }
  } else {
    for (const item of compileCases()) await runCase(item, work);
  }
  if (outArg) {
    mkdirSync(resolve(outArg, '..'), {recursive: true});
    writeFileSync(outArg, JSON.stringify(report, null, 2));
    console.log(`Report written to ${outArg}`);
  }
  rmSync(work, {recursive: true, force: true});
  process.exitCode = report.failures ? 1 : 0;
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
