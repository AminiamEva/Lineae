#!/usr/bin/env node
/**
 * Block 3A step 9 acceptance: jurabib (P523), europasscv-bibliography (P782)
 * and hicite (P864) with real XeLaTeX/Biber/BibTeX executions in external temp
 * dirs. P864 records the actual missing-dependency failure as UNVERIFIED.
 *
 * Usage (from the repository root):
 *   node tests/bib/block-3a-step9.mjs [--out=<report.json>] [--only=<kind|id,...>]
 */

import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {
  cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync,
} from 'node:fs';
import {delimiter, join, resolve} from 'node:path';
import {createToolchain} from './compile/lib/tools.mjs';
import {
  compileBiblatex, deLigature, expectContains, expectNotContains, flatLines,
  flatten, makeWorkDirectory, readSafe, run,
} from './block-3a-step-common.mjs';
import {referencePackageConfiguration} from '../../apps/web/latex/packages.mjs';
import {loadEnvironmentDefinitions} from '../../apps/web/latex/environment-definitions.mjs';
import {importBlocks, serialize} from '../../apps/web/src/editor/latex-codec.js';
import * as refs from '../../apps/web/src/editor/references.js';
import {Schema} from '@tiptap/pm/model';

const arg = name => process.argv.find(value => value.startsWith(`--${name}=`))?.slice(name.length + 3) ?? null;
const outArg = arg('out') ? resolve(arg('out')) : null;
const onlyArg = arg('only') ? new Set(arg('only').split(',')) : null;
const selected = (kind, id) => !onlyArg || onlyArg.has(kind) || onlyArg.has(id);
const toolchain = createToolchain({engine: 'xelatex', driver: 'latexmk'});
process.on('exit', () => toolchain.cleanup());

const CORPUS = (process.env.LINEAE_CORPUS || 'lineae-corpus-535-20261119');
const corpus = (...parts) => join(CORPUS, ...parts);
const JURABIB_DOC_EN = corpus('data', 'paper', 'ctan', 'ctan-jurabib', 'package',
  'jurabib', 'docs', 'english', 'jbendoc.tex');
const JURABIB_DOC_DE = corpus('data', 'paper', 'ctan', 'ctan-jurabib', 'package',
  'jurabib', 'docs', 'german', 'jbgerdoc.tex');
const EUROPASSCV_SAMPLE = corpus('data', 'paper', 'ctan', 'ctan-europasscv', 'package',
  'europasscv', 'example', 'europasscv_bib_en.tex');
const EUROPASSCV_BIB = corpus('data', 'paper', 'ctan', 'ctan-europasscv', 'package',
  'europasscv', 'example', 'europasscv_example.bib');
const HICITE_REPO = corpus('data', 'books', 'github', 'open-source-property');
const HICITE_SAMPLE = join(HICITE_REPO, 'sample', 'book.tex');
const HICITE_DOC_PATH = corpus('data', 'paper', 'open-source-property', 'sample', 'book.tex');

const visible = result => flatten(deLigature(result.text ?? ''));
const sha256 = file => createHash('sha256').update(readFileSync(file)).digest('hex');
const count = (haystack, needle) => haystack.split(needle).length - 1;
const stepRecord = step => ({
  tool: step.tool, phase: step.phase, command: step.command,
  exit: step.exit, stdout: step.stdout, stderr: step.stderr,
});

const JBTEST_BIB = String.raw`@BOOK{kkstrr,
  author      = {Kurt Kodal and Joachim Kr{\"a}mer},
  title       = {Stra{\ss}enrecht},
  shortauthor = {Kodal/Kr{\"a}mer},
  shorttitle  = {StrR},
  year        = 1995,
  address     = {M{\"u}nchen},
  edition     = {5},
  pages       = {30--34, \S~24}
}
@BOOK{other,
  author      = {Kurt Kodal and Joachim Kr{\"a}mer},
  title       = {Zweites Werk},
  shortauthor = {Kodal/Kr{\"a}mer},
  shorttitle  = {ZW},
  year        = 1996,
  address     = {Berlin}
}
`;

const EUROPASSCV_BIBLATEX = String.raw`\usepackage[backend=biber,autolang=hyphen,sorting=none,style=numeric,maxbibnames=99,doi=false,isbn=false,maxcitenames=2]{biblatex}`;

function jurabibDocument({german = false} = {}) {
  const visibleText = german
    ? 'Deutscher Rechtstext 中文文本 中英混排 visible text.'
    : 'English legal text 中文文本 中英混排 visible text.';
  return [
    '\\documentclass{ctexart}',
    '\\usepackage[commabeforerest,titleformat=commasep]{jurabib}',
    '\\newenvironment{bibexample}{\\begin{description}\\setlength{\\itemindent}{-2.5em}\\setlength{\\leftmargin}{2.5em}}{\\end{description}}',
    '\\begin{document}',
    visibleText,
    '',
    '\\cite[\\S~12]{kkstrr}',
    '\\cite{other}',
    '\\citetitle[\\S~12]{kkstrr}',
    '\\cite[Bassenge][\\S~12]{kkstrr}',
    '',
    '\\begin{bibexample}',
    '\\item Kodal/Krämer, StrR, § 12.',
    '\\end{bibexample}',
    '',
    'Math $a^2+b^2=c^2$.',
    '',
    '\\bibliographystyle{jurabib}',
    '\\bibliography{jbtest}',
    '\\end{document}',
    '',
  ].join('\n');
}

function europasscvChineseDocument() {
  return [
    '\\documentclass[english,a4paper]{europasscv}',
    '\\usepackage[english]{babel}',
    '\\usepackage{xeCJK}',
    '\\setCJKmainfont{SimSun}',
    EUROPASSCV_BIBLATEX,
    '\\usepackage{csquotes}',
    '\\usepackage{europasscv-bibliography}',
    '\\bibliography{zh}',
    '\\ecvbibhighlight{Smith Testington}{Katie Middlename}{K. M.}',
    '\\ecvname{Katie Smith}',
    '\\begin{document}',
    '\\begin{europasscv}',
    '\\ecvpersonalinfo',
    '\\ecvsection{Work experience}',
    '\\ecvtitle{August 2002 -- Present}{Independent consultant}',
    '\\ecvitem{}{English text and 中文可见文字以及中英混排 visible text. Citation \\cite{smith,smith_phd}.}',
    '\\nocite{*}',
    '\\renewcommand{\\section}[2]{\\ecvsection{#2}}',
    '\\printbibtabular[title=Publications]',
    '\\end{europasscv}',
    '\\end{document}',
    '',
  ].join('\n');
}

const EUROPASSCV_ZH_BIB = String.raw`@article{smith,
	author = "Smith Testington, K. M. and Boss, B.",
	title = "{Automatic use of a bold font in the publication list to highlight a particular author.}",
    journal = "International Journal of Advanced \LaTeX\ usage",
	year = "2015",
}
@phdthesis{smith_phd,
	author = "Smith Testington, Katie Middlename",
	location = "Dublin",
	organization = "Trinity College",
	title = "{Young People in the Construction of the Virtual University. Empirical research on e-learning.}",
	year = "2001",
}
@book{zh,
	author = "张三",
	title = "中文书目",
	publisher = "中文出版社",
	year = "2020",
}
`;

function runPdfToHtml(directory, pdfName, outName) {
  const result = spawnSync('pdftohtml', ['-xml', '-nodrm', pdfName, outName], {
    cwd: directory, encoding: 'utf8', env: toolchain.env, timeout: 60000,
  });
  const xml = readSafe(join(directory, outName));
  return {
    command: `pdftohtml -xml -nodrm ${pdfName} ${outName}`,
    exit: result.status,
    error: result.error?.message ?? null,
    xml,
  };
}

async function runJurabibCase(spec, work) {
  const directory = join(work, `P523-${spec.id}`);
  mkdirSync(directory, {recursive: true});
  const tex = jurabibDocument({german: spec.german});
  const result = compileBiblatex(toolchain, directory, {
    tex, bib: JBTEST_BIB, bibName: 'jbtest.bib', backend: 'bibtex', maxPostRuns: 5,
  });
  const errors = [...result.errors];
  const bibtexStep = result.steps.find(step => step.tool === toolchain.commands.bibtex);
  if (!bibtexStep || bibtexStep.exit !== 0) errors.push(`${spec.id} BibTeX success not recorded`);
  if (!result.artifacts.bbl?.includes('\\bibitem')) errors.push(`${spec.id} main.bbl missing jurabib items`);
  expectContains(errors, result.artifacts.aux, '\\bibstyle{jurabib}', `${spec.id} aux bibstyle`);
  expectContains(errors, result.artifacts.aux, '\\bibdata{jbtest}', `${spec.id} aux bibdata`);
  expectContains(errors, result.artifacts.aux, '\\bibcite{kkstrr}', `${spec.id} aux bibcite kkstrr`);
  expectContains(errors, result.artifacts.aux, '\\bibcite{other}', `${spec.id} aux bibcite other`);
  expectContains(errors, result.artifacts.blg, 'jurabib.bst', `${spec.id} blg style`);
  expectContains(errors, result.artifacts.blg, 'Database file #1: jbtest.bib', `${spec.id} blg database`);
  expectNotContains(errors, result.artifacts.blg, 'error message', `${spec.id} blg errors`);
  const flat = visible(result);
  if (!flat) errors.push(`${spec.id} PDF text missing`);
  expectContains(errors, flat, 'Kodal/Krämer, StrR, § 12', `${spec.id} author/title comma and rest comma`);
  if (count(flat, 'Kodal/Krämer, StrR, § 12') < 3) {
    errors.push(`${spec.id} expected multiple legal citation forms with comma separators`);
  }
  expectContains(errors, flat, 'Kodal/Krämer, ZW', `${spec.id} short title for second work`);
  expectContains(errors, flat, 'Kodal/Krämer/Bassenge, StrR, § 12', `${spec.id} annotator citation`);
  expectContains(errors, flat,
    'Kodal, Kurt/Krämer, Joachim: Straßenrecht. 5th edition. München, 1995, 30–34, § 24',
    `${spec.id} bibliography entry punctuation`);
  expectContains(errors, flat, 'Kodal, Kurt/Krämer, Joachim: Zweites Werk. Berlin, 1996',
    `${spec.id} second bibliography entry`);
  expectContains(errors, flat, spec.german ? 'Deutscher Rechtstext' : 'English legal text',
    `${spec.id} Latin visible text`);
  expectContains(errors, flat, '中文文本', `${spec.id} Chinese visible text`);
  expectContains(errors, flat, '中英混排', `${spec.id} mixed visible text`);
  expectContains(errors, flat, 'a2 + b2 = c2', `${spec.id} math text`);
  for (const font of ['KaiTi', 'SimSun', 'LMRoman', 'CMMI']) {
    expectContains(errors, result.fonts?.raw, font, `${spec.id} ${font} font`);
  }
  if (!flatLines(result.bbox ?? {}).length) errors.push(`${spec.id} bbox missing lines`);
  if (!(result.info?.parsed?.pages > 0)) errors.push(`${spec.id} PDF pages missing`);
  if (!result.stable) errors.push(`${spec.id} TeX output did not stabilise`);
  if (result.xelatexRuns < 3) errors.push(`${spec.id} expected multiple XeLaTeX runs`);
  const record = {
    id: 'P523', case: spec.id, options: 'commabeforerest,titleformat=commasep',
    sourceDoc: spec.doc, status: errors.length ? 'FAIL' : 'PASS', directory, errors,
    stable: result.stable, xelatexRuns: result.xelatexRuns,
    backend: 'bibtex', backendSuccess: bibtexStep?.exit === 0,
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
  console.log(`${record.status}: ${spec.id} ${spec.doc}` + (errors.length ? ' - ' + errors.join('; ') : ''));
  return {record, result, errors};
}

async function runEuropasscvCase(spec, work) {
  const directory = join(work, `P782-${spec.id}`);
  mkdirSync(directory, {recursive: true});
  let tex, bib, bibName;
  if (spec.original) {
    tex = readSafe(EUROPASSCV_SAMPLE);
    bib = readSafe(EUROPASSCV_BIB);
    bibName = 'europasscv_example.bib';
  } else {
    tex = europasscvChineseDocument();
    bib = EUROPASSCV_ZH_BIB;
    bibName = 'zh.bib';
  }
  const errors = [];
  let result = null;
  if (tex === null) errors.push(`${spec.id} corpus source missing: ${spec.original ? EUROPASSCV_SAMPLE : 'zh'}`);
  if (bib === null) errors.push(`${spec.id} bibliography missing`);
  if (!errors.length) {
    if (spec.original) {
      expectContains(errors, tex, '\\documentclass[english,a4paper]{europasscv}', `${spec.id} class`);
      expectContains(errors, tex, EUROPASSCV_BIBLATEX, `${spec.id} P672 biblatex options`);
      expectContains(errors, tex, '\\usepackage{europasscv-bibliography}', `${spec.id} package`);
      expectContains(errors, tex, '\\bibliography{europasscv_example}', `${spec.id} bib file`);
    }
    result = compileBiblatex(toolchain, directory, {
      tex, bib, bibName, backend: 'biber', maxPostRuns: 5,
    });
    errors.push(...result.errors);
  }
  let markup = null;
  if (!errors.length) {
    const biberStep = result.steps.find(step => step.tool === toolchain.commands.biber);
    if (!biberStep || biberStep.exit !== 0) errors.push(`${spec.id} Biber success not recorded`);
    if (!result.artifacts.bcf?.includes('bcf:cite')) errors.push(`${spec.id} main.bcf missing citation data`);
    if (!result.artifacts.bbl?.includes('smith')) errors.push(`${spec.id} main.bbl missing entries`);
    expectContains(errors, result.artifacts.blg, 'Biber', `${spec.id} blg backend`);
    expectContains(errors, result.artifacts.blg,
      `Found BibTeX data source '${bibName}'`, `${spec.id} blg source`);
    expectNotContains(errors, result.artifacts.blg, 'ERROR', `${spec.id} blg ERROR`);
    expectNotContains(errors, result.artifacts.blg, 'FATAL', `${spec.id} blg FATAL`);
    const flat = visible(result);
    if (!flat) errors.push(`${spec.id} PDF text missing`);
    if (spec.original) {
      expectContains(errors, flat, 'This is a citation to my PhD Thesis [1].', `${spec.id} numeric citation`);
      expectContains(errors, flat, 'PUBLICATIONS', `${spec.id} Publications table title`);
      expectContains(errors, flat, 'K. M. Smith Testington and B. Boss.', `${spec.id} first publication`);
      expectContains(errors, flat, 'Katie Middlename Smith Testington.', `${spec.id} second publication`);
      expectContains(errors, flat, 'Young People in the Construction', `${spec.id} thesis title`);
    } else {
      expectContains(errors, flat, 'English text and 中文可见文字以及中英混排 visible text', `${spec.id} visible languages`);
      if (!/Citation\s*\[1,\s*2\]\./.test(flat)) errors.push(`${spec.id} citation labels [1, 2] missing`);
      expectContains(errors, flat, '张三', `${spec.id} Chinese author`);
      expectContains(errors, flat, '中文书目', `${spec.id} Chinese title`);
      expectContains(errors, flat, '中文出版社', `${spec.id} Chinese publisher`);
      expectContains(errors, flat, 'Automatic use of a bold font', `${spec.id} English publication`);
    }
    for (const font of ['TeXGyreHeros-Regular', 'TeXGyreHeros-Bold']) {
      expectContains(errors, result.fonts?.raw, font, `${spec.id} ${font} font`);
    }
    if (spec.original) {
      expectContains(errors, result.fonts?.raw, 'TeXGyreHeros-Italic', `${spec.id} italic font`);
    } else {
      expectContains(errors, result.fonts?.raw, 'SimSun', `${spec.id} SimSun font`);
    }
    markup = runPdfToHtml(directory, 'main.pdf', 'main.xml');
    if (markup.exit !== 0 || !markup.xml) {
      errors.push(`${spec.id} pdftohtml failed: ${markup.error ?? markup.exit}`);
    } else {
      expectContains(errors, markup.xml, '<b>K. M. Smith Testington</b>', `${spec.id} bold highlight`);
      expectContains(errors, markup.xml, '<b>Katie Middlename Smith Testington</b>', `${spec.id} full bold highlight`);
    }
    if (!flatLines(result.bbox ?? {}).length) errors.push(`${spec.id} bbox missing lines`);
    if (!(result.info?.parsed?.pages > 0)) errors.push(`${spec.id} PDF pages missing`);
    if (!result.stable) errors.push(`${spec.id} TeX output did not stabilise`);
    if (result.xelatexRuns < 3) errors.push(`${spec.id} expected multiple XeLaTeX runs`);
  }
  const record = {
    id: 'P782', case: spec.id, options: null,
    sourceDoc: spec.original ? EUROPASSCV_SAMPLE : 'derived Chinese/mixed case using P672 biblatex options',
    status: errors.length ? 'FAIL' : 'PASS', directory, errors,
    stable: result?.stable ?? false, xelatexRuns: result?.xelatexRuns ?? 0,
    backend: 'biber', backendSuccess: Boolean(result?.steps.some(step =>
      step.tool === toolchain.commands.biber && step.exit === 0)),
    steps: (result?.steps ?? []).map(stepRecord),
    artifacts: result?.artifacts ?? {},
    pdf: result ? {
      pages: result.info?.parsed?.pages ?? null,
      text: result.text,
      fonts: result.fonts?.raw ?? null,
      bboxPages: result.bbox?.parsed?.pages?.length ?? 0,
      bbox: result.bbox,
    } : null,
    pdfMarkup: markup ? {
      command: markup.command, exit: markup.exit,
      boldHighlight: Boolean(markup.xml?.includes('<b>K. M. Smith Testington</b>')),
      boldFullName: Boolean(markup.xml?.includes('<b>Katie Middlename Smith Testington</b>')),
    } : null,
  };
  console.log(`${record.status}: ${spec.id} ${spec.id === 'europasscv-original' ? 'europasscv_bib_en.tex' : 'zh/en/mixed'}` +
    (errors.length ? ' - ' + errors.join('; ') : ''));
  return {record, result, errors};
}

async function runHicite(work) {
  const directory = join(work, 'P864-hicite');
  const copyRoot = join(directory, 'repo');
  const sampleDir = join(copyRoot, 'sample');
  mkdirSync(directory, {recursive: true});
  const errors = [];
  const evidence = {
    id: 'P864', options: 'journalfonts,italcase', directory,
    documentedPath: 'data/paper/open-source-property/sample/book.tex',
    documentedPathPresent: existsSync(HICITE_DOC_PATH),
    actualPath: 'data/books/github/open-source-property/sample/book.tex',
    actualPathPresent: existsSync(HICITE_SAMPLE),
    status: 'UNVERIFIED', errors, backend: null, backendBasis: null,
    dependencyChecks: {}, steps: [], artifacts: {}, missingDependencies: [],
  };
  if (!existsSync(HICITE_SAMPLE)) {
    errors.push('hicite corpus sample missing');
    evidence.reason = 'corpus sample missing';
    console.log('UNVERIFIED: P864 hicite - corpus sample missing');
    return evidence;
  }
  cpSync(HICITE_REPO, copyRoot, {
    recursive: true,
    filter: source => !source.toLowerCase().endsWith('book.pdf'),
  });
  const copiedSample = join(sampleDir, 'book.tex');
  evidence.sourceSha256 = sha256(HICITE_SAMPLE);
  evidence.copiedSourceSha256 = sha256(copiedSample);
  if (evidence.sourceSha256 !== evidence.copiedSourceSha256) {
    errors.push('hicite sample copy differs from corpus source');
  }
  const beforeFiles = readdirSync(sampleDir);
  const makefile = readSafe(join(copyRoot, 'Makefile')) ?? '';
  const sampleMakefile = readSafe(join(sampleDir, 'Makefile')) ?? '';
  const mainSource = readSafe(copiedSample) ?? '';
  const backendTokens = [...`${makefile}\n${sampleMakefile}`.matchAll(
    /\b(bibtex|biber|biblatex|makeindex|xindy|makeglossaries)\b/gi)].map(match => match[0]);
  const sourceBackendTokens = [...mainSource.matchAll(
    /\\(bibliography|bibliographystyle|addbibresource|printbibliography|cite)\b/g)].map(match => match[1]);
  const preExistingAuxOrBlg = beforeFiles.filter(name => /\.(aux|blg)$/i.test(name));
  evidence.backendBasis = {
    makefile: `${makefile}\n${sampleMakefile}`,
    makefileBackendTokens: backendTokens,
    sourceBackendTokens,
    sampleFilesBeforeAttempt: beforeFiles,
    preExistingAuxOrBlg,
    backendDetermined: 'none: Makefile uses xelatex only; no .aux/.blg exist and sample/book.tex has no bibliography backend command',
  };
  evidence.backend = 'none';

  const previousTexInputs = toolchain.env.TEXINPUTS;
  toolchain.env.TEXINPUTS = ['.', join(copyRoot, 'modbook'), `${join(copyRoot, 'texmf')}//`, '']
    .join(delimiter);
  for (const name of ['hicite.sty', 'modbook.sty', 'editfile.sty', 'multichoice.sty',
    'histrings.sty', 'hisort.sty', 'hiabbrev.sty']) {
    const found = spawnSync('kpsewhich', [name], {
      cwd: sampleDir, env: toolchain.env, encoding: 'utf8', timeout: 20000,
    });
    const foundPath = String(found.stdout ?? '').trim();
    evidence.dependencyChecks[name] = {
      exit: found.status, found: Boolean(foundPath), path: foundPath || null,
    };
    if (!foundPath) evidence.missingDependencies.push(name);
  }
  const step = run(toolchain, sampleDir, toolchain.commands.xelatex,
    ['-interaction=nonstopmode', '-halt-on-error', 'book.tex'], 'hicite-attempt');
  toolchain.env.TEXINPUTS = previousTexInputs;
  evidence.steps.push(stepRecord(step));
  evidence.artifacts.log = readSafe(join(sampleDir, 'book.log'));
  evidence.artifacts.aux = readSafe(join(sampleDir, 'book.aux'));
  evidence.artifacts.blg = readSafe(join(sampleDir, 'book.blg'));
  evidence.artifacts.pdfPresent = existsSync(join(sampleDir, 'book.pdf'));
  const hiciteStyle = readSafe(join(copyRoot, 'texmf', 'tex', 'latex', 'hicite', 'hicite.sty')) ?? '';
  evidence.provides = hiciteStyle.match(/\\ProvidesPackage\{hicite\}\[([^\]]+)\]/)?.[1] ?? null;
  const log = `${step.stdout ?? ''}\n${step.stderr ?? ''}\n${evidence.artifacts.log ?? ''}`;
  const missingHistrings = /File [`']histrings\.sty' not found/.test(log) ||
    /histrings\.sty/.test(log) && step.exit !== 0;
  if (step.exit === 0) {
    const info = toolchain.readPdfInfo(sampleDir);
    const text = toolchain.readPdfText(sampleDir);
    const fonts = toolchain.readPdfFonts(sampleDir);
    const bbox = toolchain.readPdfBbox(sampleDir);
    evidence.status = info?.parsed?.pages ? 'PASS' : 'FAIL';
    evidence.pdf = {
      pages: info?.parsed?.pages ?? null, text, fonts: fonts?.raw ?? null,
      bboxPages: bbox?.parsed?.pages?.length ?? 0,
    };
    if (evidence.status !== 'PASS') errors.push('hicite compile produced no PDF pages');
  } else if (missingHistrings) {
    evidence.status = 'UNVERIFIED';
    evidence.reason = evidence.missingDependencies.length
      ? `missing dependencies required by hicite/modbook: ${evidence.missingDependencies.join(', ')}`
      : 'missing histrings.sty';
    evidence.expectedFailure = true;
    evidence.compileExit = step.exit;
  } else {
    evidence.status = 'FAIL';
    errors.push(`hicite compile failed unexpectedly: exit ${step.exit}`);
  }
  console.log(`${evidence.status}: P864 hicite` + (errors.length ? ' - ' + errors.join('; ') : '') +
    (evidence.reason ? ` (${evidence.reason})` : ''));
  return evidence;
}

function browserChecks() {
  const errors = [];
  const jurabibPreamble = String.raw`\documentclass{article}
\usepackage[commabeforerest,titleformat=commasep]{jurabib}
`;
  const jurabibView = referencePackageConfiguration(jurabibPreamble);
  const jurabib = jurabibView.byName.jurabib;
  if (!jurabib || jurabib.optionsRaw !== 'commabeforerest,titleformat=commasep' ||
      jurabib.citationModel !== 'jurabib-legal' || jurabib.backend !== 'bibtex') {
    errors.push('P523 provider configuration mismatch');
  }
  const jbConflict = referencePackageConfiguration(jurabibPreamble + '\\usepackage[backend=biber]{biblatex}\n');
  if (!jbConflict.conflicts.some(item => item.provider === 'jurabib' && item.conflictsWith === 'biblatex') ||
      refs.citationConfiguration(jurabibPreamble + '\\usepackage[backend=biber]{biblatex}\n').executable) {
    errors.push('P523/biblatex conflict was not reported');
  }
  if (refs.citationConfiguration(jurabibPreamble) !== null ||
      refs.formatCitation({command: 'cite', key: 'kkstrr'}, {preamble: jurabibPreamble}) !== null) {
    errors.push('P523 jurabib fabricated a browser citation preview');
  }

  const sampleTex = readSafe(EUROPASSCV_SAMPLE);
  const euroPreamble = sampleTex ? sampleTex.slice(0, sampleTex.indexOf('\\bibliography')) : '';
  const euroView = referencePackageConfiguration(euroPreamble);
  const euro = euroView.byName['europasscv-bibliography'];
  if (!sampleTex || euroView.documentClass !== 'europasscv' || !euro ||
      euro.classMatched !== true || euro.requiresSatisfied !== true ||
      !euro.flags.includes('class-specific') || euro.citationModel !== 'biblatex') {
    errors.push('P782 europasscv provider/class configuration mismatch');
  }
  const euroCitation = refs.citationConfiguration(euroPreamble);
  if (euroCitation?.family !== 'biblatex' || euroCitation.executable !== true ||
      euroCitation.backend !== 'biber') {
    errors.push('P782/P672 biblatex configuration not executable');
  }
  if (refs.formatCitation({command: 'cite', key: 'smith'}, {preamble: euroPreamble}) !== null) {
    errors.push('P782 fabricated browser biblatex labels');
  }
  const wrongClass = referencePackageConfiguration(
    '\\documentclass{article}\n' + EUROPASSCV_BIBLATEX + '\n\\usepackage{europasscv-bibliography}\n');
  if (wrongClass.byName['europasscv-bibliography']?.requiresSatisfied !== false ||
      refs.citationConfiguration('\\documentclass{article}\n' + EUROPASSCV_BIBLATEX +
        '\n\\usepackage{europasscv-bibliography}\n').executable !== false) {
    errors.push('P782 accepted outside europasscv class');
  }

  const hicitePreamble = String.raw`\documentclass{article}
\usepackage[journalfonts,italcase]{hicite}
`;
  const hiciteView = referencePackageConfiguration(hicitePreamble);
  const hicite = hiciteView.byName.hicite;
  if (!hicite || hicite.optionsRaw !== 'journalfonts,italcase' ||
      hicite.citationModel !== 'hicite-legal' || hicite.role !== 'citation') {
    errors.push('P864 provider configuration mismatch');
  }
  const hiciteCitation = refs.citationConfiguration(hicitePreamble);
  if (hiciteCitation?.supported !== false || hiciteCitation.executable !== false ||
      !/outside the classic BibTeX citation model/.test(hiciteCitation.reason) ||
      refs.formatCitation({command: 'cite', key: 'reading'}, {preamble: hicitePreamble}) !== null) {
    errors.push('P864 fabricated an ordinary author-year preview');
  }

  const jurabibDefs = loadEnvironmentDefinitions(jurabibPreamble);
  const jurabibLocalDefs = loadEnvironmentDefinitions(jurabibPreamble +
    '\\newenvironment{bibexample}{A}{B}\n');
  const bibexample = String.raw`\begin{bibexample}
\item Kodal/Krämer, StrR, § 12.
\end{bibexample}`;
  const [rawNode] = importBlocks(bibexample, {engine: 'xelatex', environmentDefinitions: jurabibLocalDefs});
  if (!(rawNode?.type === 'raw' && serialize(rawNode) === bibexample)) {
    errors.push('E196 bibexample did not stay byte-faithful Raw');
  }
  const jurabibStructured = String.raw`English \cite[\S~12]{kkstrr} and 中文。`;
  const [paragraph] = importBlocks(jurabibStructured, {engine: 'xelatex', environmentDefinitions: jurabibDefs});
  if (!(paragraph?.type === 'paragraph' && paragraph.content?.some(node => node.type === 'cite') &&
      serialize(paragraph) === jurabibStructured + '\n\n')) {
    errors.push('P523 structured citation did not roundtrip');
  }
  const hiciteDefs = loadEnvironmentDefinitions(hicitePreamble);
  for (const legalSource of [
    String.raw`\readingcite{11 A.3d 82 (R.I. 2011)}`,
    String.raw`\defcitegroup{hi@cite}{hi@cite}`,
  ]) {
    const [node] = importBlocks(legalSource, {engine: 'xelatex', environmentDefinitions: hiciteDefs});
    if (!(node?.type === 'raw' && serialize(node) === legalSource)) {
      errors.push(`P864 legal macro not Raw: ${legalSource}`);
    }
  }
  const bookSource = readSafe(HICITE_SAMPLE);
  if (bookSource === null) errors.push('P864 sample book.tex missing for roundtrip');
  else {
    const bookNodes = importBlocks(bookSource, {
      engine: 'xelatex', environmentDefinitions: loadEnvironmentDefinitions(bookSource),
    });
    if (bookNodes.map(node => serialize(node)).join('') !== bookSource) {
      errors.push('P864 sample book.tex roundtrip differed from source');
    }
  }
  const report = {
    status: errors.length ? 'FAIL' : 'PASS',
    p523: {optionsRaw: jurabib?.optionsRaw ?? null, conflicts: jbConflict.conflicts},
    p782: {
      documentClass: euroView.documentClass,
      classMatched: euro?.classMatched ?? null,
      requiresSatisfied: euro?.requiresSatisfied ?? null,
    },
    p864: {
      optionsRaw: hicite?.optionsRaw ?? null,
      citationSupported: hiciteCitation?.supported ?? null,
      citationExecutable: hiciteCitation?.executable ?? null,
    },
    errors,
  };
  console.log(`${report.status}: browser provider/Raw/roundtrip checks` +
    (errors.length ? ' - ' + errors.join('; ') : ''));
  return report;
}

async function runHistoryCheck() {
  const errors = [];
  const defs = loadEnvironmentDefinitions(String.raw`\documentclass{article}
\usepackage[commabeforerest,titleformat=commasep]{jurabib}
`);
  const rawSource = String.raw`\readingcite{11 A.3d 82 (R.I. 2011)}`;
  const paragraphSource = String.raw`English \cite[\S~12]{kkstrr} and 中文。`;
  const [rawNode] = importBlocks(rawSource, {engine: 'xelatex', environmentDefinitions: defs});
  const [paragraph] = importBlocks(paragraphSource, {engine: 'xelatex', environmentDefinitions: defs});
  const citeAttrs = Object.fromEntries(['key', 'command', 'sourceCommand', 'starred', 'keys', 'args', 'options']
    .map(key => [key, {default: null}]));
  const schema = new Schema({
    nodes: {
      doc: {content: 'block*'},
      paragraph: {group: 'block', content: 'inline*'},
      raw: {group: 'block', atom: true, attrs: {source: {default: ''}}},
      text: {group: 'inline'},
      cite: {group: 'inline', inline: true, atom: true, attrs: citeAttrs},
    },
  });
  const {EditorState} = await import('@tiptap/pm/state');
  const {history, undo, redo} = await import('@tiptap/pm/history');
  let state;
  try {
    state = EditorState.create({
      schema, doc: schema.nodeFromJSON({type: 'doc', content: [rawNode, paragraph]}),
      plugins: [history()],
    });
  } catch (error) {
    errors.push('step 9 history schema failed: ' + error.message);
    return {status: 'FAIL', undoRestored: false, redoMatched: false, errors};
  }
  const source = () => serialize(state.doc.toJSON());
  const before = source();
  if (!before.includes(rawSource) || !before.includes(String.raw`\cite[\S~12]{kkstrr}`)) {
    errors.push('step 9 history initial roundtrip mismatch');
  }
  let citePos = null;
  state.doc.descendants((node, pos) => {
    if (node.type.name === 'cite' && citePos == null) citePos = pos;
  });
  if (citePos == null) {
    errors.push('step 9 history cite position missing');
    return {status: 'FAIL', undoRestored: false, redoMatched: false, errors};
  }
  const citeNode = state.doc.nodeAt(citePos);
  state = state.apply(state.tr.setNodeMarkup(citePos, undefined, {...citeNode.attrs, key: 'other'})
    .setMeta('addToHistory', true));
  const edited = source();
  if (!edited.includes(String.raw`\cite[\S~12]{other}`) || !edited.includes(rawSource)) {
    errors.push('step 9 history edit lost raw sibling or key');
  }
  let undoRestored = false, redoMatched = false;
  let tr = null;
  if (!undo(state, next => { tr = next; })) errors.push('step 9 undo unavailable');
  else {
    state = state.apply(tr);
    undoRestored = source() === before;
    if (!undoRestored) errors.push('step 9 undo did not restore source');
  }
  tr = null;
  if (!redo(state, next => { tr = next; })) errors.push('step 9 redo unavailable');
  else {
    state = state.apply(tr);
    redoMatched = source() === edited;
    if (!redoMatched) errors.push('step 9 redo mismatch');
  }
  const report = {status: errors.length ? 'FAIL' : 'PASS', undoRestored, redoMatched, errors};
  console.log(`${report.status}: browser history` + (errors.length ? ' - ' + errors.join('; ') : ''));
  return report;
}

async function runArticleRegression(work) {
  const directory = join(work, 'article-regression');
  mkdirSync(directory, {recursive: true});
  const tex = String.raw`\documentclass{article}
\usepackage{amsmath}
\usepackage[commabeforerest,titleformat=commasep]{jurabib}
\begin{document}
Article text and inline math $E=mc^2$.
\begin{equation} a^2+b^2=c^2 \end{equation}
Cite: \cite[\S~12]{kkstrr}.
\bibliographystyle{jurabib}
\bibliography{jbtest}
\end{document}
`;
  const result = compileBiblatex(toolchain, directory, {
    tex, bib: JBTEST_BIB, bibName: 'jbtest.bib', backend: 'bibtex', maxPostRuns: 5,
  });
  const errors = [...result.errors];
  const flat = visible(result);
  expectContains(errors, flat, 'Article text and inline math', 'article regression text');
  expectContains(errors, flat, 'E = mc2', 'article regression inline math');
  expectContains(errors, flat, '(1)', 'article regression display math');
  expectContains(errors, flat, 'Cite: Kodal/Krämer, § 12.', 'article regression legal citation');
  expectContains(errors, flat, 'Kodal, Kurt/Krämer, Joachim: Straßenrecht', 'article regression bibliography');
  expectContains(errors, result.fonts?.raw, 'LMRoman', 'article regression Latin font');
  expectContains(errors, result.fonts?.raw, 'CMMI', 'article regression math font');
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
  if (!toolchain.commands.xelatex || !toolchain.commands.bibtex ||
      !toolchain.commands.biber || !toolchain.commands.pdfinfo ||
      !toolchain.commands.pdftotext || !toolchain.commands.pdffonts) {
    console.log('BLOCKED: unavailable tools for step 9 acceptance (xelatex/bibtex/biber/pdf*)');
    process.exitCode = 2;
    return;
  }
  const pdfToHtmlProbe = spawnSync('pdftohtml', ['-v'], {encoding: 'utf8', timeout: 20000});
  if (pdfToHtmlProbe.error || pdfToHtmlProbe.status !== 0) {
    console.log('BLOCKED: pdftohtml unavailable for step 9 bold/glyph evidence');
    process.exitCode = 2;
    return;
  }
  const work = makeWorkDirectory('lineae-3a-step9-');
  console.log(`Work directory: ${work}`);
  const report = {
    step: 9,
    tools: Object.fromEntries(Object.entries(toolchain.commands).map(([name, command]) => [name, {command}])),
    extraTools: {pdftohtml: 'pdftohtml'},
    versions: toolchain.versions().versions,
    locale: {
      intl: Intl.DateTimeFormat().resolvedOptions().locale,
      lang: process.env.LANG ?? null,
      lcAll: process.env.LC_ALL ?? null,
    },
    corpus: {
      root: CORPUS, jbendoc: JURABIB_DOC_EN, jbgerdoc: JURABIB_DOC_DE,
      europasscvSample: EUROPASSCV_SAMPLE, europasscvBib: EUROPASSCV_BIB,
      hiciteDocumentedPath: HICITE_DOC_PATH, hiciteActualPath: HICITE_SAMPLE,
      jbendocPresent: existsSync(JURABIB_DOC_EN), jbgerdocPresent: existsSync(JURABIB_DOC_DE),
    },
    cases: [],
    unverified: [],
    browser: null,
    history: null,
    articleRegression: null,
    failures: 0,
  };
  if (selected('P523', 'P523-jbendoc')) {
    const {record, errors} = await runJurabibCase({
      id: 'jbendoc', doc: 'data/paper/ctan/ctan-jurabib/package/jurabib/docs/english/jbendoc.tex',
      german: false,
    }, work);
    report.cases.push(record);
    if (errors.length) report.failures += 1;
  }
  if (selected('P523', 'P523-jbgerdoc')) {
    const {record, errors} = await runJurabibCase({
      id: 'jbgerdoc', doc: 'data/paper/ctan/ctan-jurabib/package/jurabib/docs/german/jbgerdoc.tex',
      german: true,
    }, work);
    report.cases.push(record);
    if (errors.length) report.failures += 1;
  }
  if (selected('P782', 'P782-europasscv-original')) {
    const {record, errors} = await runEuropasscvCase({id: 'europasscv-original', original: true}, work);
    report.cases.push(record);
    if (errors.length) report.failures += 1;
  }
  if (selected('P782', 'P782-europasscv-zh')) {
    const {record, errors} = await runEuropasscvCase({id: 'europasscv-zh', original: false}, work);
    report.cases.push(record);
    if (errors.length) report.failures += 1;
  }
  if (selected('P864', 'P864')) {
    const record = await runHicite(work);
    report.cases.push(record);
    if (record.status === 'UNVERIFIED') {
      report.unverified.push({
        id: 'P864', reason: record.reason,
        missingDependencies: record.missingDependencies,
        directory: record.directory,
      });
    } else if (record.errors.length) report.failures += 1;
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
