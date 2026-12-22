#!/usr/bin/env node
/**
 * Block 3A step 11 acceptance: acronym (P348/E554) and acro P630 with real
 * XeLaTeX runs in fresh temporary directories, PDF text/fonts/bbox extraction,
 * ActualText visible-vs-extracted comparison, and browser model/roundtrip checks.
 *
 * Usage (from the repository root):
 *   node tests/bib/block-3a-step11.mjs [--out=<report.json>]
 */

import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {
  existsSync, mkdirSync, readFileSync, rmSync, writeFileSync,
} from 'node:fs';
import {join, resolve} from 'node:path';
import {createToolchain} from './compile/lib/tools.mjs';
import {
  compareLayout, deLigature, expectContains, expectNotContains, flatLines,
  flatten, makeWorkDirectory, readSafe, run,
} from './block-3a-step-common.mjs';
import {
  acronymVersionCapability, referencePackageConfiguration,
} from '../../apps/web/latex/packages.mjs';
import {loadEnvironmentDefinitions} from '../../apps/web/latex/environment-definitions.mjs';
import {parseDocument} from '../../apps/web/latex/document.mjs';
import {createAcronymContext} from '../../apps/web/latex/acronyms.mjs';
import {importBlocks, serialize} from '../../apps/web/src/editor/latex-codec.js';
import {sourceProjection, richSourceChanges} from '../../apps/web/src/editor/source-sync.js';

const arg = name => process.argv.find(value => value.startsWith(`--${name}=`))?.slice(name.length + 3) ?? null;
const outArg = arg('out') ? resolve(arg('out')) : null;
const toolchain = createToolchain({engine: 'xelatex', driver: 'latexmk'});
process.on('exit', () => toolchain.cleanup());

const CORPUS = (process.env.LINEAE_CORPUS || 'lineae-corpus-535-20261119');
const corpus = (...parts) => join(CORPUS, ...parts);
const ACRONYM_EXAMPLE = corpus('data', 'paper', 'latex-examples',
  'latex-examples-documents--acronyms-example', 'acronyms-example.tex');
const PROGRAMMIER = corpus('data', 'paper', 'latex-examples',
  'latex-examples-documents--programmierparadigmen');
const EXSHEETS = corpus('data', 'paper', 'ctan', 'ctan-exsheets', 'package',
  'exsheets', 'exsheets_en.tex');

const sha256 = value => createHash('sha256').update(value).digest('hex');
const visible = value => flatten(deLigature(value ?? ''));
const visibleUnwrapped = value => visible(value).replace(/-\s+/g, '');
const stepRecord = step => ({
  tool: step.tool, phase: step.phase, command: step.command,
  exit: step.exit, signal: step.signal, error: step.error,
  stdout: step.stdout, stderr: step.stderr,
});

function loadModel(source, preamble = null) {
  const full = preamble
    ? `${preamble}\\begin{document}\n${source}\n\\end{document}`
    : source;
  const parsed = parseDocument(full);
  if (!parsed) throw new Error('parseDocument returned null');
  const pre = preamble ?? parsed.start;
  const definitions = loadEnvironmentDefinitions(pre);
  const acronym = createAcronymContext(full, {preamble: pre, environmentDefinitions: definitions});
  const documentClass = /\\(?:documentclass|LoadClass)(?:\[[^\]]*\])?\{([^{}]+)\}/.exec(pre)?.[1]?.trim().toLowerCase() ?? null;
  const doc = {
    type: 'doc',
    content: parsed.blocks.flatMap(block => importBlocks(block, {
      engine: 'xelatex', environmentDefinitions: definitions, documentClass, acronym,
    })),
  };
  return {parsed, definitions, acronym, documentClass, doc};
}

const acronymAttrs = node => {
  const out = [];
  const walk = current => {
    if (current.type === 'acronym') out.push(current.attrs);
    for (const child of current.content ?? []) walk(child);
  };
  walk(node);
  return out;
};

const displays = doc => doc.content.flatMap(node => acronymAttrs(node));

function compileTex(directory, tex, options = {}) {
  const {
    extraFiles = {}, maxRuns = 4, minRuns = 2, expectedFailure = false,
    job = 'main',
  } = options;
  writeFileSync(join(directory, `${job}.tex`), tex);
  for (const [name, content] of Object.entries(extraFiles)) {
    writeFileSync(join(directory, name), content);
  }
  const steps = [];
  const errors = [];
  let previousAux = null;
  let stable = false;
  let runs = 0;
  for (let attempt = 1; attempt <= maxRuns; attempt += 1) {
    const step = run(toolchain, directory, toolchain.commands.xelatex,
      ['-interaction=nonstopmode', '-halt-on-error', `${job}.tex`], `xelatex-${attempt}`);
    steps.push(stepRecord(step));
    runs = attempt;
    if (expectedFailure) {
      if (step.exit === 0) errors.push(`expected failure but ${job}.tex compiled`);
      break;
    }
    if (step.exit !== 0) {
      errors.push(`xelatex run ${attempt} exit ${step.exit}${step.error ? ': ' + step.error : ''}`);
      break;
    }
    const aux = readSafe(join(directory, `${job}.aux`));
    if (attempt >= minRuns && previousAux !== null && aux === previousAux) {
      stable = true;
      break;
    }
    previousAux = aux;
  }
  if (!expectedFailure && !errors.length && !stable) {
    errors.push(`aux did not stabilise within ${maxRuns} runs`);
  }
  const artifacts = {
    log: readSafe(join(directory, `${job}.log`)),
    aux: readSafe(join(directory, `${job}.aux`)),
  };
  if (options.saveSource) artifacts.source = tex;
  let info = null, text = null, textLayout = null, fonts = null, bbox = null;
  const hasPdf = existsSync(join(directory, `${job}.pdf`));
  if (hasPdf && !expectedFailure) {
    info = toolchain.readPdfInfo(directory);
    text = toolchain.readPdfText(directory);
    bbox = toolchain.readPdfBbox(directory);
    fonts = toolchain.readPdfFonts(directory);
    if (!info?.parsed?.pages) errors.push('pdfinfo failed');
    if (text === null) errors.push('pdftotext failed');
    if (!fonts?.raw?.trim()) errors.push('pdffonts failed');
    if (!bbox?.parsed?.pages?.length) errors.push('bbox extraction failed');
  }
  return {
    steps, errors, stable, xelatexRuns: runs, artifacts,
    info, text, fonts, bbox,
  };
}

function artifactRecord(result, extras = {}) {
  return {
    stable: result.stable,
    xelatexRuns: result.xelatexRuns,
    steps: result.steps,
    artifacts: result.artifacts,
    ...extras,
    pdf: {
      pages: result.info?.parsed?.pages ?? null,
      text: result.text,
      fonts: result.fonts?.raw ?? null,
      bboxLines: flatLines(result.bbox).map(line => ({
        page: line.page, text: line.text,
        xMin: line.xMin, yMin: line.yMin, xMax: line.xMax, yMax: line.yMax,
      })),
    },
  };
}

const renderHash = (directory, name) => {
  const step = run(toolchain, directory, toolchain.commands.pdftoppm,
    ['-r', '72', '-gray', '-singlefile', `${name}.pdf`, name], `render-${name}`);
  const file = join(directory, `${name}.pgm`);
  return {
    step: stepRecord(step),
    exists: existsSync(file),
    sha256: existsSync(file) ? sha256(readFileSync(file)) : null,
    bytes: existsSync(file) ? readFileSync(file).length : 0,
  };
};

const packageInfo = name => {
  const locate = spawnSync('kpsewhich', [`${name}.sty`], {
    encoding: 'utf8', env: toolchain.env, timeout: 30000,
  });
  const path = (locate.stdout ?? '').trim();
  const source = path ? readSafe(path) : null;
  const lines = source?.split(/\r?\n/) ?? [];
  const provides = lines.find(line => /ProvidesPackage|ProvidesExplPackage/i.test(line)) ?? null;
  const versionLines = lines.filter(line => /2022\/04\/01|2025\/01\/17|c_acro_version|c_acro_date/i.test(line)).slice(0, 8);
  return {name, path, exit: locate.status, header: provides, versionLines, sha256: source ? sha256(source) : null};
};

function browserReport() {
  const errors = [];
  const report = {status: 'FAIL', errors};

  const exampleSource = readSafe(ACRONYM_EXAMPLE).replace(/\\usepackage\[ngerman\]\{babel\}[^\r\n]*\r?\n/, '');
  const example = loadModel(exampleSource);
  if (!example.acronym.valid || example.acronym.provider !== 'acronym') {
    errors.push('acronyms-example context invalid');
  }
  const exampleList = example.doc.content.find(node => node.type === 'acronymList');
  const exampleRows = exampleList ? JSON.parse(exampleList.attrs.rows) : [];
  if (exampleRows.length !== 45) errors.push(`acronyms-example rows: ${exampleRows.length}`);
  if (exampleList?.attrs.widest !== 'SQL') errors.push(`acronyms-example widest: ${exampleList?.attrs.widest}`);
  const exampleDisplays = displays(example.doc).map(item => item.display);
  expectContains(errors, JSON.stringify(exampleDisplays.slice(0, 3)),
    'K Desktop Environment (KDE)', 'acronyms-example first use model');
  expectContains(errors, JSON.stringify(exampleDisplays.slice(0, 3)), '"KDE"', 'acronyms-example subsequent model');

  const germanPreamble = '\\documentclass{scrbook}\n\\usepackage{acronym}\n';
  const germanSource = readSafe(join(PROGRAMMIER, 'Abkuerzungen.tex'));
  const german = loadModel(germanSource, germanPreamble);
  if (!german.acronym.valid || german.acronym.provider !== 'acronym') {
    errors.push('programmierparadigmen acronym context invalid');
  }
  const germanList = german.doc.content.find(node => node.type === 'acronymList');
  const germanRows = germanList ? JSON.parse(germanList.attrs.rows) : [];
  if (germanRows.length !== 16) errors.push(`programmierparadigmen rows: ${germanRows.length}`);
  if (germanRows[0]?.id !== 'AST') errors.push('programmierparadigmen first row not AST');
  expectContains(errors, JSON.stringify(germanRows), 'Deterministischer Endlicher Automat', 'programmierparadigmen row');

  const exsheetsSource = readSafe(EXSHEETS);
  const exsheetsPreamble = exsheetsSource.slice(0, exsheetsSource.indexOf('\\begin{document}'));
  const exsheetsConfig = referencePackageConfiguration(exsheetsPreamble, {engine: 'xelatex'});
  const exsheetsAcro = exsheetsConfig.byName.acro;
  if (!exsheetsAcro) errors.push('exsheets acro provider missing');
  if (exsheetsAcro?.optionsRaw !== 'accsupp') errors.push('exsheets acro optionsRaw not accsupp');
  if (exsheetsAcro?.versionCapabilities?.loadOptionAccsupp !== false) {
    errors.push('installed acro capability unexpectedly accepts accsupp load option');
  }
  if (exsheetsAcro?.versionCapabilities?.accsuppRewrite !== false) {
    errors.push('acro capability unexpectedly rewrites accsupp');
  }
  const exsheetsMinimal = [
    '\\documentclass{article}',
    '\\usepackage[accsupp]{acro}',
    '\\DeclareAcronym{faq}{short=faq,long=Frequently Asked Questions,format=\\scshape,pdfstring=FAQ,accsupp=FAQ}',
    '\\begin{document}',
    '\\ac{faq}',
    '\\end{document}',
  ].join('\n');
  const exsheetsModel = loadModel(exsheetsMinimal);
  if (exsheetsModel.acronym.valid !== false) errors.push('exsheets P630 declaration unexpectedly valid');
  if (!exsheetsModel.doc.content.some(node => node.type === 'raw')) {
    errors.push('exsheets P630 declaration did not stay raw');
  }
  if (exsheetsMinimal.includes('short-acc')) errors.push('P630 source was rewritten to short-acc');

  report.acronymExample = {
    provider: example.acronym.provider, version: example.acronym.version,
    widest: exampleList?.attrs.widest, rows: exampleRows.length,
    firstDisplays: exampleDisplays.slice(0, 6),
    serializedListMatches: exampleList
      ? serialize(exampleList) === exampleList.attrs.source : false,
  };
  report.programmierparadigmen = {
    provider: german.acronym.provider, rows: germanRows.length,
    ids: germanRows.map(row => row.id),
  };
  report.p630 = {
    config: {
      optionsRaw: exsheetsAcro?.optionsRaw, semanticOptions: exsheetsAcro?.semanticOptions,
      versionCapabilities: exsheetsAcro?.versionCapabilities,
      capability: acronymVersionCapability(exsheetsAcro),
    },
    modelValid: exsheetsModel.acronym.valid,
    diagnostics: exsheetsModel.acronym.diagnostics,
    rawBlocks: exsheetsModel.doc.content.filter(node => node.type === 'raw').length,
  };
  report.status = errors.length ? 'FAIL' : 'PASS';
  console.log(`${report.status}: browser acronym/acro model and Raw checks` +
    (errors.length ? ' - ' + errors.join('; ') : ''));
  return report;
}

function historyReport() {
  const errors = [];
  const acronymSource = String.raw`\documentclass{article}
\usepackage{acronym}
\begin{document}
\ac{api} and prose.

\begin{acronym}
\acro{api}[API]{Application Programming Interface}
\end{acronym}
\end{document}`;
  const acronymModel = loadModel(acronymSource);
  const projection = sourceProjection(acronymSource, acronymModel.doc);
  if (!projection) errors.push('acronym source projection missing');
  const paragraph = acronymModel.doc.content.find(node => node.type === 'paragraph');
  const text = paragraph?.content.at(-1);
  if (!text || !text.text?.includes('and prose.')) errors.push('acronym prose text not found');
  else {
    text.text = text.text.replace('and prose.', 'and edited prose.');
    const changes = richSourceChanges(projection, acronymModel.doc, {editProse: true});
    if (!changes?.length) errors.push('acronym prose edit produced no changes');
    else {
      const changed = changes.toReversed().reduce((value, change) =>
        value.slice(0, change.from) + change.insert + value.slice(change.to), acronymSource);
      const expected = acronymSource.replace('and prose.', 'and edited prose.');
      if (changed !== expected) errors.push('acronym prose edit changed unrelated source bytes');
      const reverted = richSourceChanges(sourceProjection(changed, acronymModel.doc), acronymModel.doc, {editProse: true});
      if (!Array.isArray(reverted)) errors.push('acronym undo projection failed');
    }
  }
  const acroSource = String.raw`\documentclass{article}
\usepackage{acro}
\DeclareAcronym{api}{short=API,long=Application Programming Interface}
\acsetup{single=false}
\begin{document}
\ac{api} \acreset{api} \ac{api} prose.
\end{document}`;
  const acroModel = loadModel(acroSource);
  const acroParagraph = acroModel.doc.content.find(node => node.type === 'paragraph');
  const serialized = serialize(acroParagraph).trimEnd();
  if (serialized !== '\\ac{api} \\acreset{api} \\ac{api} prose.') {
    errors.push(`acro zero-width roundtrip changed source: ${serialized}`);
  }
  const acroAttrs = acronymAttrs(acroParagraph);
  if (acroAttrs.some(attr => attr.display === '') !== true) {
    errors.push('acro reset zero-width node missing');
  }
  const articleSource = String.raw`\documentclass{article}
\usepackage{acronym}
\begin{document}
Inline math $a^2+b^2=c^2$ beside \ac{api}.

\begin{acronym}
\acro{api}[API]{Application Programming Interface}
\end{acronym}
\end{document}`;
  const article = loadModel(articleSource);
  if (article.doc.content[0].type !== 'paragraph') errors.push('article paragraph not preserved');
  if (!article.doc.content[0].content?.some(node => node.type === 'math' || node.type === 'inlineMath' ||
    (node.type === 'text' && node.text.includes('$')))) {
    errors.push('article math node not preserved');
  }
  if (article.doc.content[1]?.type !== 'acronymList') errors.push('article acronym list not preserved');
  const report = {
    status: errors.length ? 'FAIL' : 'PASS',
    errors,
    acronym: {projection: Boolean(projection), paragraphSerialized: serialize(paragraph).trimEnd()},
    acro: {serialized, zeroWidthDisplay: acroAttrs.map(attr => attr.display)},
    article: {blockTypes: article.doc.content.map(node => node.type)},
  };
  console.log(`${report.status}: history/roundtrip and article text/math checks` +
    (errors.length ? ' - ' + errors.join('; ') : ''));
  return report;
}

async function main() {
  if (!toolchain.commands?.xelatex || !toolchain.commands.pdfinfo ||
      !toolchain.commands.pdftotext || !toolchain.commands.pdffonts ||
      !toolchain.commands.pdftoppm) {
    console.log('BLOCKED: unavailable tools for step 11 acceptance (xelatex/pdf*)');
    process.exitCode = 2;
    return;
  }
  const work = makeWorkDirectory('lineae-3a-step11-');
  console.log(`Work directory: ${work}`);
  const report = {
    step: 11,
    date: '2026-12-16',
    tools: Object.fromEntries(Object.entries(toolchain.commands).map(([name, command]) => [name, {command}])),
    versions: toolchain.versions().versions,
    packages: {
      acronym: packageInfo('acronym'),
      acro: packageInfo('acro'),
    },
    corpus: {
      root: CORPUS,
      acronymsExample: {path: ACRONYM_EXAMPLE, exists: existsSync(ACRONYM_EXAMPLE)},
      programmierAbkuerzungen: {path: join(PROGRAMMIER, 'Abkuerzungen.tex'), exists: existsSync(join(PROGRAMMIER, 'Abkuerzungen.tex'))},
      exsheets: {path: EXSHEETS, exists: existsSync(EXSHEETS)},
    },
    cases: [],
    unverified: [],
    browser: null,
    history: null,
    failures: 0,
  };

  // 1. Corpus acronyms-example.tex (remove the unavailable babel ngerman load
  // only; acronym source, duplicates and first-use-before-list stay intact).
  {
    const original = readSafe(ACRONYM_EXAMPLE);
    const adapted = original.replace(/\\usepackage\[ngerman\]\{babel\}[^\r\n]*\r?\n/, '');
    const directory = join(work, 'corpus-acronyms-example');
    mkdirSync(directory, {recursive: true});
    const errors = [];
    const result = compileTex(directory, adapted, {maxRuns: 4, minRuns: 2, saveSource: true});
    errors.push(...result.errors);
    const text = visible(result.text);
    const layout = visible(flatLines(result.bbox).map(line => line.text).join(' '));
    expectContains(errors, text, 'K Desktop Environment (KDE)', 'acronyms-example first visible use');
    expectContains(errors, text, 'KDE', 'acronyms-example subsequent visible use');
    expectContains(errors, text, 'Bourne-again shell', 'acronyms-example list entry');
    expectContains(errors, result.artifacts.aux ?? '', '\\acronymused{KDE}', 'acronyms-example aux used state');
    const newacroCount = (result.artifacts.aux ?? '').match(/\\newacro\{/g)?.length ?? 0;
    if (newacroCount !== 45) errors.push(`acronyms-example aux newacro count ${newacroCount}`);
    expectContains(errors, result.artifacts.log ?? '', 'acronym 2025/01/17 v1.50', 'acronyms-example package version');
    if (!layout.includes('K Desktop Environment (KDE)')) errors.push('acronyms-example pdftotext layout missing full form');
    const model = loadModel(adapted);
    const modelDisplays = displays(model.doc).map(item => item.display);
    if (modelDisplays[0] !== 'K Desktop Environment (KDE)' || modelDisplays[1] !== 'KDE') {
      errors.push('acronyms-example browser/model first/subsequent mismatch');
    }
    const record = {
      id: 'P348-corpus-acronyms-example', selectors: ['P348', 'E554'],
      status: errors.length ? 'FAIL' : 'PASS', directory, errors,
      source: {
        path: ACRONYM_EXAMPLE, originalSha256: sha256(original), adaptedSha256: sha256(adapted),
        adaptation: 'Removed unavailable babel ngerman language load; acronym declarations and uses unchanged.',
      },
      ...artifactRecord(result, {browserDisplays: modelDisplays.slice(0, 6), newacroCount}),
    };
    report.cases.push(record);
    if (errors.length) report.failures += 1;
    console.log(`${record.status}: ${record.id}` + (errors.length ? ' - ' + errors.join('; ') : ''));
  }

  // 2. programmierparadigmen Abkuerzungen.tex list document.
  {
    const source = readSafe(join(PROGRAMMIER, 'Abkuerzungen.tex'));
    const wrapper = [
      '\\documentclass{scrbook}',
      '\\usepackage[T1]{fontenc}',
      '\\usepackage[utf8]{inputenc}',
      '\\usepackage{acronym}',
      '\\begin{document}',
      '\\input{Abkuerzungen}',
      '\\end{document}',
      '',
    ].join('\n');
    const directory = join(work, 'corpus-programmierparadigmen');
    mkdirSync(directory, {recursive: true});
    const errors = [];
    const result = compileTex(directory, wrapper, {
      maxRuns: 4, minRuns: 2, extraFiles: {'Abkuerzungen.tex': source}, saveSource: true,
    });
    errors.push(...result.errors);
    const text = visible(result.text);
    expectContains(errors, text, 'Abstrakter Syntaxbaum (Abstract Syntax Tree)', 'programmier list AST');
    expectContains(errors, text, 'Deterministischer Endlicher Automat', 'programmier list DEA');
    expectContains(errors, text, 'beziehungsweise', 'programmier list umlaut row');
    expectContains(errors, result.artifacts.log ?? '', 'acronym 2025/01/17 v1.50', 'programmier acronym version');
    const newacroCount = (result.artifacts.aux ?? '').match(/\\newacro\{/g)?.length ?? 0;
    if (newacroCount !== 16) errors.push(`programmier aux newacro count ${newacroCount}`);
    const model = loadModel(source, '\\documentclass{scrbook}\n\\usepackage{acronym}\n');
    const rows = JSON.parse(model.doc.content.find(node => node.type === 'acronymList').attrs.rows);
    if (rows.length !== 16) errors.push('programmier browser row count mismatch');
    const record = {
      id: 'E554-corpus-programmierparadigmen', selectors: ['E554', 'P348'],
      status: errors.length ? 'FAIL' : 'PASS', directory, errors,
      source: {
        path: join(PROGRAMMIER, 'Abkuerzungen.tex'), sha256: sha256(source),
        wrapperSha256: sha256(wrapper),
        adaptation: 'Wrapped the real chapter file in a minimal scrbook/acronym preamble.',
      },
      ...artifactRecord(result, {browserRows: rows}),
    };
    report.cases.push(record);
    if (errors.length) report.failures += 1;
    console.log(`${record.status}: ${record.id}` + (errors.length ? ' - ' + errors.join('; ') : ''));
  }

  // 3. Comprehensive acronym commands incl. Chinese/mixed and widest labels.
  {
    const tex = String.raw`\documentclass{article}
\usepackage[UTF8]{ctex}
\usepackage{acronym}
\begin{document}
\begin{acronym}[WIDEST]
\acro{api}[API]{Application Programming Interface}
\acro{cn}[CN]{应用程序编程接口}
\acro{mix}[Mix]{混合 Mixed 术语}
\acroplural{api}[APIs]{Application Programming Interfaces}
\end{acronym}

First: \ac{api} | star: \ac*{api} | again: \ac{api} | short: \acs{api} | long: \acl{api} | full: \acf{api} | plural: \acp{api} | plural long: \aclp{api} | upper: \Ac{api} | Chinese: \ac{cn} | again: \ac{cn} | mixed: \ac{mix} | reset: \acresetall | after: \ac{api}.
\end{document}`;
    const directory = join(work, 'custom-acronym');
    mkdirSync(directory, {recursive: true});
    const errors = [];
    const result = compileTex(directory, tex, {maxRuns: 4, minRuns: 2, saveSource: true});
    errors.push(...result.errors);
    const text = visibleUnwrapped(result.text);
    for (const needle of [
      'First: Application Programming Interface (API)', 'star: API',
      'again: API', 'short: API', 'long: Application Programming Interface',
      'full: Application Programming Interface (API)', 'plural: APIs',
      'plural long: Application Programming Interfaces', 'Chinese: 应用程序编程接口 (CN)',
      'mixed: 混合 Mixed 术语 (Mix)', 'after: Application Programming Interface (API)',
    ]) expectContains(errors, text, needle, 'custom acronym visible output');
    expectContains(errors, text, 'Application Programming Interface', 'custom acronym list entry');
    const model = loadModel(tex);
    const attrs = displays(model.doc).map(item => item.display);
    const expected = [
      'Application Programming Interface (API)', 'API', 'API', 'API',
      'Application Programming Interface', 'Application Programming Interface (API)',
      'APIs', 'Application Programming Interfaces',
      'API', '应用程序编程接口 (CN)', 'CN', '混合 Mixed 术语 (Mix)',
      '', 'Application Programming Interface (API)',
    ];
    // acronym plural keeps the package's default short plural (APIs).
    if (JSON.stringify(attrs) !== JSON.stringify(expected)) {
      errors.push(`custom acronym model mismatch: ${JSON.stringify(attrs)}`);
    }
    const list = model.doc.content.find(node => node.type === 'acronymList');
    if (list?.attrs.widest !== 'WIDEST') errors.push('custom acronym model widest mismatch');
    const before = serialize(list).slice(0, 300);
    expectContains(errors, before, '\\begin{acronym}[WIDEST]', 'custom acronym serialized widest');
    const record = {
      id: 'P348-custom-acronym-commands', selectors: ['P348', 'E554'],
      status: errors.length ? 'FAIL' : 'PASS', directory, errors,
      ...artifactRecord(result, {browserDisplays: attrs, browserWidest: list?.attrs.widest}),
    };
    report.cases.push(record);
    if (errors.length) report.failures += 1;
    console.log(`${record.status}: ${record.id}` + (errors.length ? ' - ' + errors.join('; ') : ''));
  }

  // 4. Widest label alignment: same list, different optional widest label.
  {
    const make = widest => `\\documentclass{article}\n\\usepackage{acronym}\n\\begin{document}\n\\begin{acronym}[${widest}]\n\\acro{a}[A]{Alpha Definition}\n\\end{acronym}\n\\end{document}\n`;
    const directory = join(work, 'widest-alignment');
    mkdirSync(directory, {recursive: true});
    const errors = [];
    const narrowDir = join(directory, 'narrow');
    const wideDir = join(directory, 'wide');
    mkdirSync(narrowDir, {recursive: true});
    mkdirSync(wideDir, {recursive: true});
    const narrowResult = compileTex(narrowDir, make('X'), {maxRuns: 3, minRuns: 2});
    const wideResult = compileTex(wideDir, make('WIDESTLABEL'), {maxRuns: 3, minRuns: 2});
    errors.push(...narrowResult.errors, ...wideResult.errors);
    const firstLongLine = result => flatLines(result.bbox).find(line => /Alpha Definition/.test(deLigature(line.text)));
    const narrowLine = firstLongLine(narrowResult);
    const wideLine = firstLongLine(wideResult);
    expectContains(errors, visible(narrowResult.text), 'Alpha Definition', 'narrow list long');
    expectContains(errors, visible(wideResult.text), 'Alpha Definition', 'wide list long');
    if (narrowLine && wideLine && Math.abs(wideLine.xMin - narrowLine.xMin) < 1) {
      errors.push('widest label did not shift description bbox');
    }
    const record = {
      id: 'E554-custom-widest-alignment', selectors: ['E554', 'P348'],
      status: errors.length ? 'FAIL' : 'PASS', directory, errors,
      narrow: artifactRecord(narrowResult, {longLine: narrowLine}),
      wide: artifactRecord(wideResult, {longLine: wideLine}),
      alignmentDelta: narrowLine && wideLine ? wideLine.xMin - narrowLine.xMin : null,
    };
    report.cases.push(record);
    if (errors.length) report.failures += 1;
    console.log(`${record.status}: ${record.id}` + (errors.length ? ' - ' + errors.join('; ') : ''));
  }

  // 5. Comprehensive acro feature sample with Chinese/English/mixed entries.
  {
    const tex = String.raw`\documentclass{article}
\usepackage[UTF8]{ctex}
\usepackage{acro}
\DeclareAcronym{api}{short=API,long=Application Programming Interface}
\DeclareAcronym{cn}{short=CN,long=中文全称}
\DeclareAcronym{mix}{short=Mix,long=混合 Mixed 术语}
\DeclareAcronym{ui}{short=UI,long=User Interface,single=UI}
\acsetup{single=true,minimal-usage=1,first-style=long-short,subsequent-style=short,single-style=long}
\begin{document}
First: \ac{api} | star: \ac*{api} | again: \ac{api} | short: \acs{api} | long: \acl{api} | full: \acf{api} | plural: \acp{api} | Chinese: \ac{cn} | again: \ac{cn} | mixed: \ac{mix} | single: \ac{ui} | reset: \acreset{api} | after: \ac{api}.

\printacronyms
\end{document}`;
    const directory = join(work, 'custom-acro');
    mkdirSync(directory, {recursive: true});
    const errors = [];
    const result = compileTex(directory, tex, {maxRuns: 5, minRuns: 2, saveSource: true});
    errors.push(...result.errors);
    const text = visibleUnwrapped(result.text);
    for (const needle of [
      'First: Application Programming Interface (API)', 'star: API', 'again: API',
      'short: API', 'long: Application Programming Interface',
      'full: Application Programming Interface (API)', 'plural: APIs',
      'Chinese: 中文全称 (CN)', 'mixed: 混合 Mixed 术语', 'single: UI',
      'after: Application Programming Interface (API)', 'Acronyms',
    ]) expectContains(errors, text, needle, 'custom acro visible output');
    expectContains(errors, result.artifacts.log ?? '', 'acro', 'acro package log');
    const model = loadModel(tex);
    const attrs = displays(model.doc).map(item => item.display);
    const expected = [
      'Application Programming Interface (API)', 'API', 'API', 'API',
      'Application Programming Interface', 'Application Programming Interface (API)',
      'APIs', '中文全称 (CN)', 'CN', '混合 Mixed 术语',
      'UI', '', 'Application Programming Interface (API)',
    ];
    if (JSON.stringify(attrs) !== JSON.stringify(expected)) {
      errors.push(`custom acro model mismatch: ${JSON.stringify(attrs)}`);
    }
    const list = model.doc.content.find(node => node.type === 'acronymList');
    const rows = list ? JSON.parse(list.attrs.rows) : [];
    if (rows.length !== 2) errors.push(`custom acro list rows: ${rows.length}`);
    if (list?.attrs.heading !== 'section') errors.push(`custom acro heading: ${list?.attrs.heading}`);
    const serialized = serialize(model.doc.content.find(node => node.type === 'paragraph')).trimEnd();
    expectContains(errors, serialized, '\\acreset{api}', 'custom acro zero-width roundtrip');
    const record = {
      id: 'P630-custom-acro-features', selectors: ['P630', 'P348'],
      status: errors.length ? 'FAIL' : 'PASS', directory, errors,
      ...artifactRecord(result, {browserDisplays: attrs, browserRows: rows}),
    };
    report.cases.push(record);
    if (errors.length) report.failures += 1;
    console.log(`${record.status}: ${record.id}` + (errors.length ? ' - ' + errors.join('; ') : ''));
  }

  // 6. acro ActualText pair: visible rendering identical, extracted text differs.
  {
    const base = String.raw`\documentclass{article}
\usepackage{hyperref}
\usepackage{accsupp}
\usepackage{acro}
\DeclareAcronym{api}{short=API,long=Application Programming Interface}
\begin{document}
Use \ac{api} here.
\end{document}`;
    const acc = String.raw`\documentclass{article}
\usepackage{hyperref}
\usepackage{accsupp}
\usepackage{acro}
\DeclareAcronym{api}{short=API,long=Application Programming Interface,short-acc={SPOKEN},long-acc={LONG SPOKEN}}
\begin{document}
Use \ac{api} here.
\end{document}`;
    const directory = join(work, 'acro-actualtext');
    const baseDir = join(directory, 'base');
    const accDir = join(directory, 'acc');
    mkdirSync(baseDir, {recursive: true});
    mkdirSync(accDir, {recursive: true});
    const errors = [];
    const baseResult = compileTex(baseDir, base, {maxRuns: 4, minRuns: 2, saveSource: true});
    const accResult = compileTex(accDir, acc, {maxRuns: 4, minRuns: 2, saveSource: true});
    errors.push(...baseResult.errors, ...accResult.errors);
    const baseText = visibleUnwrapped(baseResult.text);
    const accText = visibleUnwrapped(accResult.text);
    expectContains(errors, baseText, 'Application Programming Interface', 'ActualText base extracted long');
    expectContains(errors, baseText, 'API', 'ActualText base extracted short');
    expectContains(errors, accText, 'LONG SPOKEN', 'ActualText extracted long');
    expectContains(errors, accText, 'SPOKEN', 'ActualText extracted short');
    expectNotContains(errors, accText, 'Application Programming Interface', 'ActualText extracted hidden visible');
    const baseRender = renderHash(baseDir, 'main');
    const accRender = renderHash(accDir, 'main');
    if (!baseRender.sha256 || !accRender.sha256) errors.push('ActualText render missing');
    else if (baseRender.sha256 !== accRender.sha256) {
      errors.push(`ActualText visible render differs: ${baseRender.sha256} vs ${accRender.sha256}`);
    }
    const accModel = loadModel(acc);
    if (!accModel.acronym.valid) errors.push('ActualText source with short-acc/long-acc should stay valid');
    const record = {
      id: 'P630-acro-actualtext', selectors: ['P630'],
      status: errors.length ? 'FAIL' : 'PASS', directory, errors,
      base: {...artifactRecord(baseResult), render: baseRender},
      acc: {...artifactRecord(accResult), render: accRender},
      extractedDiffers: baseText !== accText,
      renderedIdentical: baseRender.sha256 === accRender.sha256,
    };
    report.cases.push(record);
    if (errors.length) report.failures += 1;
    console.log(`${record.status}: ${record.id}` + (errors.length ? ' - ' + errors.join('; ') : ''));
  }

  // 7. P630 exsheets context: actual corpus file fails on missing dependency,
  // and the minimal extracted preamble reproduces acro's warning + fatal error.
  {
    const directory = join(work, 'p630-exsheets');
    const originalDir = join(directory, 'original');
    const minimalDir = join(directory, 'minimal');
    mkdirSync(originalDir, {recursive: true});
    mkdirSync(minimalDir, {recursive: true});
    const errors = [];
    const exsheetsSource = readSafe(EXSHEETS);
    const original = compileTex(originalDir, exsheetsSource, {expectedFailure: true, maxRuns: 1, saveSource: true});
    expectContains(errors, original.artifacts.log ?? '', 'libertinehologopatch', 'exsheets original missing dependency log');
    const minimal = String.raw`\documentclass{article}
\usepackage[accsupp]{acro}
\DeclareAcronym{faq}{
  short     = faq ,
  long      = Frequently Asked Questions ,
  format    = \scshape ,
  pdfstring = FAQ ,
  accsupp   = FAQ
}
\begin{document}
\ac{faq}
\end{document}`;
    const extracted = compileTex(minimalDir, minimal, {expectedFailure: true, maxRuns: 1, saveSource: true});
    const log = extracted.artifacts.log ?? '';
    const combined = `${log}\n${extracted.steps.map(step => `${step.stdout}\n${step.stderr}`).join('\n')}`;
    expectContains(errors, combined, "Unknown option `accsupp'", 'P630 acro unknown load option warning');
    expectContains(errors, combined, "property `accsupp'", 'P630 acro property fatal error');
    expectContains(errors, combined, 'does not exist', 'P630 acro property fatal detail');
    const record = {
      id: 'P630-corpus-exsheets', selectors: ['P630'],
      status: errors.length ? 'FAIL' : 'PASS', directory, errors,
      source: {
        path: EXSHEETS, sha256: sha256(exsheetsSource),
        pins: {
          acro: report.packages.acro,
          acronym: report.packages.acronym,
        },
      },
      original: artifactRecord(original, {expectedFailure: true}),
      minimalExtract: artifactRecord(extracted, {expectedFailure: true, source: minimal}),
    };
    report.cases.push(record);
    if (errors.length) report.failures += 1;
    console.log(`${record.status}: ${record.id}` + (errors.length ? ' - ' + errors.join('; ') : ''));
  }

  // 8. Article text/math regression with acronym list.
  {
    const tex = String.raw`\documentclass{article}
\usepackage{acronym}
\begin{document}
Inline math $a^2+b^2=c^2$ beside \ac{api}.

\begin{acronym}
\acro{api}[API]{Application Programming Interface}
\end{acronym}
\end{document}`;
    const directory = join(work, 'article-regression');
    mkdirSync(directory, {recursive: true});
    const errors = [];
    const result = compileTex(directory, tex, {maxRuns: 4, minRuns: 2, saveSource: true});
    errors.push(...result.errors);
    const text = visible(result.text);
    expectContains(errors, text, 'Application Programming Interface (API)', 'article acronym full');
    expectContains(errors, text, 'API', 'article list short');
    if (!/a\s*2\s*\+\s*b\s*2\s*=\s*c\s*2/.test(text)) errors.push('article math visible text missing');
    const model = loadModel(tex);
    if (model.doc.content[0]?.type !== 'paragraph') errors.push('article model paragraph missing');
    if (model.doc.content[1]?.type !== 'acronymList') errors.push('article model list missing');
    const record = {
      id: 'article-body-math-acronym', selectors: ['body'],
      status: errors.length ? 'FAIL' : 'PASS', directory, errors,
      ...artifactRecord(result),
    };
    report.cases.push(record);
    if (errors.length) report.failures += 1;
    console.log(`${record.status}: ${record.id}` + (errors.length ? ' - ' + errors.join('; ') : ''));
  }

  report.browser = browserReport();
  if (report.browser.status !== 'PASS') report.failures += 1;
  report.history = historyReport();
  if (report.history.status !== 'PASS') report.failures += 1;

  // acro version report P630.
  report.p630Version = {
    acro: report.packages.acro,
    acronym: report.packages.acronym,
    capability: acronymVersionCapability({name: 'acro', role: 'acronym', versionCapabilities: {
      pinnedVersion: '3.8', pinnedDate: '2022/04/01',
      loadOptionAccsupp: false, propertyAccsupp: false,
      actualTextProperties: ['short-acc', 'long-acc', 'alt-acc', 'foreign-acc', 'extra-acc'],
      accsuppRewrite: false,
    }}),
    conclusion: 'Installed acro 3.8 rejects load option accsupp (warning) and accsupp= property (fatal error); P630 stays Raw/version-sensitive. No silent rewrite to short-acc.',
  };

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
  process.exitCode = 2;
});
