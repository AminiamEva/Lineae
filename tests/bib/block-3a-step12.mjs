#!/usr/bin/env node
/**
 * Block 3A step 12 acceptance: glossaries (P462/P463/P855/P856), glossaries-extra
 * (P464) and theglossary ownership (E636) with real XeLaTeX plus real
 * makeglossaries/makeindex/xindy runs in fresh temporary directories.
 *
 * Usage (from repository root):
 *   node tests/bib/block-3a-step12.mjs [--out=<report.json>]
 */

import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {
  existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync,
} from 'node:fs';
import {delimiter, join, resolve} from 'node:path';
import {createToolchain} from './compile/lib/tools.mjs';
import {
  deLigature, expectContains, expectNotContains, expectOrder, flatLines,
  flatten, makeWorkDirectory, readSafe, run,
} from './block-3a-step-common.mjs';
import {
  glossaryVersionCapability, referencePackageConfiguration,
} from '../../apps/web/latex/packages.mjs';
import {environmentOwner, loadEnvironmentDefinitions} from '../../apps/web/latex/environment-definitions.mjs';
import {parseDocument} from '../../apps/web/latex/document.mjs';
import {createGlossaryContext, finalizeGlossaryLists} from '../../apps/web/latex/glossaries.mjs';
import {importBlocks, serialize} from '../../apps/web/src/editor/latex-codec.js';
import {sourceProjection, richSourceChanges} from '../../apps/web/src/editor/source-sync.js';

const arg = name => process.argv.find(value => value.startsWith(`--${name}=`))?.slice(name.length + 3) ?? null;
const outArg = arg('out') ? resolve(arg('out')) : null;
const toolchain = createToolchain({engine: 'xelatex', driver: 'latexmk'});
process.on('exit', () => toolchain.cleanup());

const CORPUS = (process.env.LINEAE_CORPUS || 'lineae-corpus-535-20261119');
const corpus = (...parts) => join(CORPUS, ...parts);
const ARXIV = corpus('data', 'paper', 'arxiv', 'arxiv-2611.21297', 'source', 'main.tex');
const TEXSE = corpus('data', 'paper', 'tex-stackexchange', 'texse-18483', 'question.tex');
const WRITEMATH = corpus('data', 'paper', 'latex-examples',
  'latex-examples-documents--papers--write-math-paper', 'write-math-ba-paper.tex');
const WRITEMATH_GLOSSARY = corpus('data', 'paper', 'latex-examples',
  'latex-examples-documents--papers--write-math-paper', 'glossary.tex');
const PFLICHTENHEFT = corpus('data', 'paper', 'latex-examples',
  'latex-examples-documents--pflichtenheft', 'Pflichtenheft.tex');
const ACTIVATION_DIR = corpus('data', 'paper', 'latex-examples',
  'latex-examples-publications--activation-functions');
const ACTIVATION_MAIN = join(ACTIVATION_DIR, 'main.tex');
const ACTIVATION_GLOSSARY = join(ACTIVATION_DIR, 'glossary.tex');

const sha256 = value => createHash('sha256').update(value).digest('hex');
const visible = value => flatten(deLigature(value ?? ''));
const visibleUnwrapped = value => visible(value).replace(/-\s+/g, '');
const stepRecord = step => ({
  tool: step.tool, phase: step.phase, command: step.command,
  exit: step.exit, signal: step.signal, error: step.error,
  stdout: step.stdout, stderr: step.stderr,
});

function findTool(name) {
  const candidates = process.platform === 'win32' ? [`${name}.exe`, name] : [name];
  for (const directory of (toolchain.env.PATH ?? '').split(delimiter).filter(Boolean)) {
    for (const candidate of candidates) {
      const file = join(directory, candidate);
      if (existsSync(file)) return file;
    }
  }
  return null;
}

const TOOL_PATHS = {
  makeglossaries: findTool('makeglossaries'),
  makeindex: findTool('makeindex'),
  xindy: findTool('xindy'),
};

function loadModel(source, preamble = null) {
  const full = preamble
    ? `${preamble}\\begin{document}\n${source}\n\\end{document}`
    : source;
  const parsed = parseDocument(full);
  if (!parsed) throw new Error('parseDocument returned null');
  const pre = preamble ?? parsed.start;
  const definitions = loadEnvironmentDefinitions(pre);
  const documentClass = /\\(?:documentclass|LoadClass)(?:\[[^\]]*\])?\{([^{}]+)\}/.exec(pre)?.[1]?.trim().toLowerCase() ?? null;
  const glossary = createGlossaryContext(full, {preamble: pre, environmentDefinitions: definitions, documentClass});
  const doc = {
    type: 'doc',
    content: parsed.blocks.flatMap(block => importBlocks(block, {
      engine: 'xelatex', environmentDefinitions: definitions, documentClass, glossary,
    })),
  };
  finalizeGlossaryLists(glossary);
  return {parsed, definitions, glossary, documentClass, doc};
}

const glossaryAttrs = node => {
  const out = [];
  const walk = current => {
    if (current.type === 'glossary') out.push(current.attrs);
    for (const child of current.content ?? []) walk(child);
  };
  walk(node);
  return out;
};

const displays = doc => doc.content.flatMap(node => glossaryAttrs(node));
const glossaryList = doc => doc.content.find(node => node.type === 'glossaryList');

function snapshotFiles(directory, job) {
  const names = ['glo', 'gls', 'glg', 'ist', 'xdy', 'toc', 'aux', 'log'];
  return Object.fromEntries(names.map(extension => {
    const path = join(directory, `${job}.${extension}`);
    const content = readSafe(path);
    return [extension, {
      exists: existsSync(path), sha256: content === null ? null : sha256(content),
      content,
    }];
  }));
}

function compileGlossary(directory, tex, options = {}) {
  const {
    extraFiles = {}, maxPostRuns = 4, minPostRuns = 1, job = 'main',
    tool = 'makeglossaries', expectedToolFailure = false,
    expectedXelatexFailure = false, toolArgs = null, saveSource = true,
  } = options;
  writeFileSync(join(directory, `${job}.tex`), tex);
  for (const [name, content] of Object.entries(extraFiles)) {
    mkdirSync(join(directory, name, '..'), {recursive: true});
    writeFileSync(join(directory, name), content);
  }
  const steps = [];
  const errors = [];
  const initial = run(toolchain, directory, toolchain.commands.xelatex,
    ['-interaction=nonstopmode', '-halt-on-error', `${job}.tex`], 'xelatex-initial');
  steps.push(stepRecord(initial));
  if (expectedXelatexFailure) {
    if (initial.exit === 0) errors.push(`expected failure but ${job}.tex compiled`);
    const log = readSafe(join(directory, `${job}.log`));
    return {
      steps, errors, stable: false, xelatexRuns: 1,
      artifacts: {log, aux: readSafe(join(directory, `${job}.aux`)), ...(saveSource ? {source: tex} : {})},
      info: null, text: null, fonts: null, bbox: null, tool: null, freshness: null,
    };
  }
  if (initial.exit !== 0) {
    errors.push(`xelatex initial exit ${initial.exit}${initial.error ? ': ' + initial.error : ''}`);
    return {
      steps, errors, stable: false, xelatexRuns: 1,
      artifacts: {
        log: readSafe(join(directory, `${job}.log`)),
        aux: readSafe(join(directory, `${job}.aux`)),
        ...(saveSource ? {source: tex} : {}),
      },
      info: null, text: null, fonts: null, bbox: null, tool: null, freshness: null,
    };
  }
  const beforeTool = snapshotFiles(directory, job);
  const toolPath = TOOL_PATHS[tool];
  let toolStep = null;
  if (!toolPath) errors.push(`${tool} unavailable`);
  else if (!beforeTool.glo.exists) errors.push(`${job}.glo missing before ${tool}`);
  else {
    toolStep = run(toolchain, directory, toolPath, toolArgs ?? [job], `glossary-${tool}`);
    steps.push(stepRecord(toolStep));
    if (expectedToolFailure) {
      if (toolStep.exit === 0) errors.push(`expected ${tool} failure but it succeeded`);
    } else if (toolStep.exit !== 0) {
      errors.push(`${tool} exit ${toolStep.exit}${toolStep.error ? ': ' + toolStep.error : ''}`);
    }
  }
  const afterTool = snapshotFiles(directory, job);
  if (!expectedToolFailure && !errors.length && !afterTool.gls.exists) {
    errors.push(`${tool} did not generate ${job}.gls`);
  }
  let stable = false;
  let postXelatexRuns = 0;
  if (!expectedToolFailure && !errors.length) {
    let previousState = `${afterTool.aux.content ?? ''}\u0000${afterTool.toc.content ?? ''}`;
    for (let attempt = 1; attempt <= maxPostRuns; attempt += 1) {
      const step = run(toolchain, directory, toolchain.commands.xelatex,
        ['-interaction=nonstopmode', '-halt-on-error', `${job}.tex`], `xelatex-post-${attempt}`);
      steps.push(stepRecord(step));
      postXelatexRuns += 1;
      if (step.exit !== 0) {
        errors.push(`xelatex post ${attempt} exit ${step.exit}${step.error ? ': ' + step.error : ''}`);
        break;
      }
      const state = `${readSafe(join(directory, `${job}.aux`)) ?? ''}\u0000${readSafe(join(directory, `${job}.toc`)) ?? ''}`;
      if (attempt >= minPostRuns && state === previousState) {
        stable = true;
        break;
      }
      previousState = state;
    }
    if (!errors.length && !stable) errors.push(`aux/toc did not stabilise within ${maxPostRuns} post-tool runs`);
  }
  const final = snapshotFiles(directory, job);
  const artifacts = {
    log: final.log.content,
    aux: final.aux.content,
    glo: final.glo.content,
    gls: final.gls.content,
    glg: final.glg.content,
    ist: final.ist.content,
    xdy: final.xdy.content,
    toc: final.toc.content,
  };
  if (saveSource) artifacts.source = tex;
  const glsPath = join(directory, `${job}.gls`);
  const pdfPath = join(directory, `${job}.pdf`);
  const glsStat = existsSync(glsPath) ? statSync(glsPath) : null;
  const pdfStat = existsSync(pdfPath) ? statSync(pdfPath) : null;
  const logText = final.log.content ?? '';
  const freshness = {
    tool: toolStep ? {
      name: tool, path: toolPath, exit: toolStep.exit,
      invokesMakeindex: /makeindex/i.test(`${toolStep.stdout}\n${toolStep.stderr}`),
      invokesXindy: /xindy/i.test(`${toolStep.stdout}\n${toolStep.stderr}`),
    } : null,
    gloBeforeTool: beforeTool.glo.sha256,
    gloAfterTool: afterTool.glo.sha256,
    glsAfterTool: afterTool.gls.sha256,
    glsFinal: final.gls.sha256,
    gloFinal: final.glo.sha256,
    glsStableAfterPostRuns: afterTool.gls.sha256 === final.gls.sha256 && afterTool.gls.exists,
    gloStableAfterPostRuns: afterTool.glo.sha256 === final.glo.sha256 && afterTool.glo.exists,
    pdfNewerThanGls: glsStat && pdfStat ? pdfStat.mtimeMs >= glsStat.mtimeMs : null,
    logReadsGls: logText.includes(`${job}.gls`),
    logHasRerunWarning: /Rerun to get cross-references right/i.test(logText),
    logHasUndefinedReferences: /There were undefined references/i.test(logText),
    auxTocStable: stable,
    postXelatexRuns,
  };
  if (!expectedToolFailure && !errors.length) {
    if (!freshness.glsStableAfterPostRuns) errors.push('gls changed during post-tool xelatex runs');
    if (!freshness.gloStableAfterPostRuns) errors.push('glo changed during post-tool xelatex runs');
    if (freshness.pdfNewerThanGls === false) errors.push('pdf older than generated gls');
    if (!freshness.logReadsGls) errors.push('xelatex log does not show generated gls input');
    if (freshness.logHasRerunWarning) errors.push('xelatex log still requests rerun');
    if (freshness.logHasUndefinedReferences) errors.push('xelatex log reports undefined references');
  }
  let info = null, text = null, fonts = null, bbox = null;
  if (existsSync(pdfPath) && !expectedToolFailure && !errors.length) {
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
    steps, errors, stable, xelatexRuns: 1 + postXelatexRuns, artifacts,
    tool: toolStep, freshness, info, text, fonts, bbox,
  };
}

function artifactRecord(result, extras = {}) {
  return {
    stable: result.stable,
    xelatexRuns: result.xelatexRuns,
    steps: result.steps,
    artifacts: result.artifacts,
    freshness: result.freshness ?? null,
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

const glossaryLines = (result, heading = 'Glossary') => {
  const lines = String(result.text ?? '').replace(/\r/g, '').split('\n');
  const index = lines.findIndex(line => line.trim() === heading);
  return index < 0 ? [] : lines.slice(index + 1).map(line => line.trim()).filter(Boolean);
};

const packageInfo = name => {
  const locate = spawnSync('kpsewhich', [`${name}.sty`], {
    encoding: 'utf8', env: toolchain.env, timeout: 30000,
  });
  const path = (locate.stdout ?? '').trim();
  const source = path ? readSafe(path) : null;
  const lines = source?.split(/\r?\n/) ?? [];
  const provides = lines.find(line => /ProvidesPackage|ProvidesExplPackage/i.test(line)) ?? null;
  const versionLines = lines.filter(line => /2025\/03\/03|2025\/03\/04|4\.56|1\.57/.test(line)).slice(0, 8);
  return {name, path, exit: locate.status, header: provides, versionLines, sha256: source ? sha256(source) : null};
};

function browserReport() {
  const errors = [];
  const report = {status: 'FAIL', errors};

  const arxivSource = readSafe(ARXIV);
  const arxiv = loadModel(arxivSource);
  if (!arxiv.glossary.valid) errors.push(`arxiv context invalid: ${arxiv.glossary.diagnostics.join(',')}`);
  if (arxiv.glossary.provider !== 'glossaries-extra') errors.push(`arxiv provider ${arxiv.glossary.provider}`);
  if (arxiv.glossary.version !== '1.57') errors.push(`arxiv version ${arxiv.glossary.version}`);
  if (arxiv.glossary.entries.size !== 19) errors.push(`arxiv entries ${arxiv.glossary.entries.size}`);
  if (arxiv.glossary.sortUse !== true) errors.push('arxiv sort=use not modeled');
  if (arxiv.glossary.postPunctuation !== ';') errors.push('arxiv postpunc=; not modeled');
  const arxivList = glossaryList(arxiv.doc);
  const arxivRows = arxivList ? JSON.parse(arxivList.attrs.rows) : [];
  if (arxivRows.length !== 8) errors.push(`arxiv list rows ${arxivRows.length} (expected 8 indexed uses)`);
  if (arxivList?.attrs.title !== 'List of Notations') errors.push(`arxiv title ${arxivList?.attrs.title}`);
  if (arxivList?.attrs.postPunctuation !== ';') errors.push('arxiv list punctuation missing');
  if (!arxivList || serialize(arxivList) !== '\\printglossary[title= List of Notations]') {
    errors.push('arxiv print source not preserved');
  }

  const texseSource = readSafe(TEXSE);
  const texse = loadModel(texseSource);
  if (texse.glossary.valid !== false) errors.push('texse custom macro unexpectedly modeled');
  if (!texse.glossary.diagnostics.includes('unresolved-glossary-macro:acUSA')) {
    errors.push(`texse diagnostics ${texse.glossary.diagnostics}`);
  }
  if (!texse.doc.content.some(node => node.type === 'raw')) errors.push('texse custom macro not Raw');
  if (texseSource.includes('xindy')) errors.push('texse unexpectedly contains xindy');

  const writeMathSource = readSafe(WRITEMATH);
  const writeMath = loadModel(writeMathSource);
  if (writeMath.glossary.valid !== false) errors.push('write-math external glossary unexpectedly valid');
  if (!writeMath.glossary.diagnostics.includes('external-definitions-unresolved')) {
    errors.push(`write-math diagnostics ${writeMath.glossary.diagnostics}`);
  }
  const writeMathExternal = readSafe(WRITEMATH_GLOSSARY) ?? '';
  const writeMathCounts = {
    newacronym: (writeMathExternal.match(/\\newacronym\{/g) ?? []).length,
    newglossaryentry: (writeMathExternal.match(/\\newglossaryentry\{/g) ?? []).length,
  };

  const pflichtSource = readSafe(PFLICHTENHEFT);
  const pflicht = loadModel(pflichtSource);
  if (!pflicht.glossary.valid) errors.push('pflichtenheft context invalid');
  if (pflicht.glossary.provider !== 'glossaries' || pflicht.glossary.version !== '4.56') {
    errors.push('pflichtenheft provider/version mismatch');
  }
  if (pflicht.glossary.nonumberlist !== true) errors.push('pflichtenheft nonumberlist not modeled');
  if (pflicht.glossary.externalContent !== true) errors.push('pflichtenheft external input not detected');
  if (glossaryList(pflicht.doc)) errors.push('pflichtenheft external print list should stay Raw');

  const activationSource = readSafe(ACTIVATION_MAIN);
  const activation = loadModel(activationSource);
  if (activation.glossary.valid !== false) errors.push('activation external glossary unexpectedly valid');
  if (!activation.glossary.diagnostics.includes('external-definitions-unresolved')) {
    errors.push(`activation diagnostics ${activation.glossary.diagnostics}`);
  }
  const activationConfig = referencePackageConfiguration(
    activationSource.slice(0, activationSource.indexOf('\\begin{document}')), {engine: 'xelatex'});
  if (activationConfig.byName.glossaries?.optionsRaw !== 'xindy,toc,section=section') {
    errors.push(`activation glossaries options ${activationConfig.byName.glossaries?.optionsRaw}`);
  }

  const baseOptions = referencePackageConfiguration('\\documentclass{article}\n\\usepackage{glossaries}\n', {engine: 'xelatex'}).byName.glossaries;
  const extraOptions = referencePackageConfiguration('\\documentclass{article}\n\\usepackage[postpunc=;]{glossaries-extra}\n', {engine: 'xelatex'}).byName['glossaries-extra'];

  const ownerDefinitions = loadEnvironmentDefinitions('\\documentclass{article}\n\\usepackage{glossaries}\n');
  const ownerPackage = environmentOwner('theglossary', ownerDefinitions);
  const ownerNone = environmentOwner('theglossary', loadEnvironmentDefinitions('\\documentclass{memoir}\n'));
  const ownerLocal = environmentOwner('theglossary', loadEnvironmentDefinitions(
    '\\documentclass{article}\n\\renewenvironment{theglossary}{}{}\n\\usepackage{glossaries}\n'));
  if (ownerPackage.owner !== 'package' || ownerPackage.package !== 'glossaries') {
    errors.push('theglossary package owner mismatch');
  }
  if (ownerNone.owner !== 'unresolved') errors.push('memoir theglossary owner should be unresolved');
  if (ownerLocal.owner !== 'document') errors.push('local theglossary override should be document owner');

  const explicitSource = String.raw`\documentclass{article}
\usepackage{glossaries}
\makeglossaries
\begin{document}
\begin{theglossary}
\glossentry{api}{\glossaryentrynumbers{}}
\end{theglossary}
\end{document}`;
  const explicit = loadModel(explicitSource);
  if (!explicit.doc.content.some(node => node.type === 'raw' && serialize(node).includes('\\begin{theglossary}'))) {
    errors.push('explicit authored theglossary not Raw');
  }

  const chineseSource = String.raw`\documentclass{article}
\usepackage[UTF8]{ctex}
\usepackage{glossaries}
\makeglossaries
\newglossaryentry{mix}{name={混合 Mixed 术语},description={中英混排描述}}
\newglossaryentry{cn}{name={中文},description={中文描述}}
\newacronym{api}{API}{应用程序接口}
\newglossaryentry{apple}{name={Apple},description={苹果}}
\begin{document}
\gls{api} \gls{api} \gls{cn} \gls{mix} \gls{apple} \glspl{api}.

\printglossaries
\end{document}`;
  const chinese = loadModel(chineseSource);
  if (!chinese.glossary.valid) errors.push('Chinese glossary context invalid');
  const chineseDisplays = displays(chinese.doc).map(item => item.display);
  const chineseRows = JSON.parse(glossaryList(chinese.doc).attrs.rows);
  if (chineseDisplays[0] !== '应用程序接口 (API)' || chineseDisplays[1] !== 'API') {
    errors.push(`Chinese displays mismatch: ${JSON.stringify(chineseDisplays)}`);
  }
  if (chineseRows.length !== 4) errors.push(`Chinese rows ${chineseRows.length}`);

  report.packages = {
    glossaries: {
      config: baseOptions,
      capability: glossaryVersionCapability(baseOptions),
    },
    glossariesExtra: {
      config: extraOptions,
      capability: glossaryVersionCapability(extraOptions),
    },
  };
  report.arxiv = {
    valid: arxiv.glossary.valid, provider: arxiv.glossary.provider,
    version: arxiv.glossary.version, entries: arxiv.glossary.entries.size,
    indexed: arxiv.glossary.indexedOrder.size, sortUse: arxiv.glossary.sortUse,
    postPunctuation: arxiv.glossary.postPunctuation,
    rows: arxivRows.map(row => row.id), title: arxivList?.attrs.title,
    listSource: arxivList?.attrs.source, rawBlocks: arxiv.doc.content.filter(node => node.type === 'raw').length,
  };
  report.texse = {
    valid: texse.glossary.valid, diagnostics: texse.glossary.diagnostics,
    rawBlocks: texse.doc.content.filter(node => node.type === 'raw').length,
    planMismatch: 'texse-18483 has glossaries with a custom \\acUSA local macro and no xindy,toc,section=section; P856 config is activation-functions main.tex line 70.',
  };
  report.writeMath = {
    valid: writeMath.glossary.valid, diagnostics: writeMath.glossary.diagnostics,
    externalCounts: writeMathCounts,
    externalFile: WRITEMATH_GLOSSARY, externalExists: existsSync(WRITEMATH_GLOSSARY),
  };
  report.pflichtenheft = {
    valid: pflicht.glossary.valid, provider: pflicht.glossary.provider,
    version: pflicht.glossary.version, nonumberlist: pflicht.glossary.nonumberlist,
    externalContent: pflicht.glossary.externalContent,
    listModeled: Boolean(glossaryList(pflicht.doc)),
    rawBlocks: pflicht.doc.content.filter(node => node.type === 'raw').length,
  };
  report.activationFunctions = {
    valid: activation.glossary.valid, diagnostics: activation.glossary.diagnostics,
    optionsRaw: activationConfig.byName.glossaries?.optionsRaw,
    rawBlocks: activation.doc.content.filter(node => node.type === 'raw').length,
  };
  report.e636 = {
    ownerPackage, ownerNone, ownerLocal,
    explicitRaw: explicit.doc.content.filter(node => node.type === 'raw').length,
    generatedEnvironment: 'theglossary',
  };
  report.chinese = {
    valid: chinese.glossary.valid, displays: chineseDisplays,
    rows: chineseRows.map(row => ({id: row.id, name: row.name, description: row.description})),
  };
  report.status = errors.length ? 'FAIL' : 'PASS';
  console.log(`${report.status}: browser glossary/glossaries-extra model and corpus checks` +
    (errors.length ? ' - ' + errors.join('; ') : ''));
  return report;
}

function historyReport() {
  const errors = [];
  const source = String.raw`\documentclass{article}
\usepackage[sort=use]{glossaries}
\usepackage[postpunc=;]{glossaries-extra}
\makeglossaries
\newglossaryentry{beta}{name={beta},description={second letter}}
\newacronym{api}{API}{Application Programming Interface}
\begin{document}
Prose \gls{api} and $x^2 + \alpha$ text with \gls{beta} and \glsreset{api} then \gls{api}.

$$\frac{a}{b}$$

\printglossary[title= List of Notations]
\end{document}`;
  const model = loadModel(source);
  const projection = sourceProjection(source, model.doc);
  if (!projection) errors.push('glossary source projection missing');
  const paragraph = model.doc.content.find(node => node.type === 'paragraph');
  const text = paragraph?.content.find(node => node.type === 'text' && node.text.includes('text with'));
  if (!text) errors.push('glossary prose text not found');
  else {
    text.text = text.text.replace('text with', 'edited text with');
    const changes = richSourceChanges(projection, model.doc, {editProse: true});
    if (!changes?.length) errors.push('glossary prose edit produced no changes');
    else {
      const changed = changes.toReversed().reduce((value, change) =>
        value.slice(0, change.from) + change.insert + value.slice(change.to), source);
      const expected = source.replace('text with', 'edited text with');
      if (changed !== expected) errors.push('glossary prose edit changed unrelated source bytes');
      if (!changed.includes('\\gls{beta}') || !changed.includes('\\glsreset{api}')) {
        errors.push('glossary prose edit lost command bytes');
      }
      const reverted = richSourceChanges(sourceProjection(changed, model.doc), model.doc, {editProse: true});
      if (!Array.isArray(reverted)) errors.push('glossary undo projection failed');
    }
  }
  const serialized = serialize(paragraph).trimEnd();
  if (!serialized.includes('\\gls{api}') || !serialized.includes('\\gls{beta}') ||
      !serialized.includes('\\glsreset{api}')) {
    errors.push(`glossary paragraph roundtrip mismatch: ${serialized}`);
  }
  const resetAttr = glossaryAttrs(paragraph).find(attr => attr.command === '\\glsreset');
  if (!resetAttr || resetAttr.zeroWidth !== true) errors.push('glsreset zero-width node missing');

  const articleSource = String.raw`\documentclass{article}
\usepackage{glossaries}
\makeglossaries
\newglossaryentry{apple}{name={Apple},description={fruit}}
\begin{document}
Inline math $a^2+b^2=c^2$ beside \gls{apple}.

\[x=\frac{1}{2}\]

\printglossaries
\end{document}`;
  const article = loadModel(articleSource);
  if (article.doc.content[0]?.type !== 'paragraph') errors.push('article paragraph not preserved');
  if (!article.doc.content[0]?.content?.some(node => node.type === 'math')) {
    errors.push('article inline math node not preserved');
  }
  if (!article.doc.content.some(node => node.type === 'glossaryList')) {
    errors.push('article glossary list not preserved');
  }

  const report = {
    status: errors.length ? 'FAIL' : 'PASS',
    errors,
    projection: Boolean(projection),
    serializedParagraph: serialized,
    blockTypes: article.doc.content.map(node => node.type),
  };
  console.log(`${report.status}: glossary history/roundtrip and article math checks` +
    (errors.length ? ' - ' + errors.join('; ') : ''));
  return report;
}

async function main() {
  if (!toolchain.commands?.xelatex || !toolchain.commands.pdfinfo ||
      !toolchain.commands.pdftotext || !toolchain.commands.pdffonts ||
      !toolchain.commands.pdftoppm) {
    console.log('BLOCKED: unavailable tools for step 12 acceptance (xelatex/pdf*)');
    process.exitCode = 2;
    return;
  }
  if (!TOOL_PATHS.makeglossaries || !TOOL_PATHS.makeindex || !TOOL_PATHS.xindy) {
    console.log(`BLOCKED: glossary tools unavailable ${JSON.stringify(TOOL_PATHS)}`);
    process.exitCode = 2;
    return;
  }
  const work = makeWorkDirectory('lineae-3a-step12-');
  console.log(`Work directory: ${work}`);
  const report = {
    step: 12,
    date: '2026-12-16',
    tools: {
      ...Object.fromEntries(Object.entries(toolchain.commands).map(([name, command]) => [name, {command}])),
      makeglossaries: {command: TOOL_PATHS.makeglossaries},
      makeindex: {command: TOOL_PATHS.makeindex},
      xindy: {command: TOOL_PATHS.xindy},
    },
    versions: toolchain.versions().versions,
    packages: {
      glossaries: packageInfo('glossaries'),
      glossariesExtra: packageInfo('glossaries-extra'),
    },
    corpus: {
      root: CORPUS,
      arxiv: {path: ARXIV, exists: existsSync(ARXIV)},
      texse: {path: TEXSE, exists: existsSync(TEXSE)},
      writeMath: {path: WRITEMATH, exists: existsSync(WRITEMATH)},
      pflichtenheft: {path: PFLICHTENHEFT, exists: existsSync(PFLICHTENHEFT)},
      activationFunctions: {path: ACTIVATION_MAIN, exists: existsSync(ACTIVATION_MAIN)},
      activationGlossary: {path: ACTIVATION_GLOSSARY, exists: existsSync(ACTIVATION_GLOSSARY)},
    },
    cases: [],
    browser: null,
    history: null,
    unverified: [
      'xindy CJK collation is not modeled exactly; browser sorting is deterministic key order and real Chinese evidence uses the default makeindex route.',
      'Externally loaded glossary definitions (\\loadglsentries) and body \\input include files are not read into the browser model; related print commands remain byte-faithful Raw.',
      'Unsupported glossaries options/properties/routes, local macros in fields and conditional declarations remain Raw by design.',
      'The full activation-functions corpus source is pdfTeX-oriented and fails under XeLaTeX at \\pdfoutput; P856 real-tool evidence uses an adapted self-contained document with the same xindy,toc,section=section configuration plus the corpus glossary.tex.',
    ],
    failures: 0,
  };

  // 1. P462 default glossaries: first/subsequent/plural/helpers and default punctuation.
  {
    const tex = String.raw`\documentclass{article}
\usepackage{glossaries}
\makeglossaries
\newglossaryentry{apple}{name={Apple},description={fruit}}
\newacronym{api}{API}{Application Programming Interface}
\newacronym{cli}{CLI}{Command Line Interface}
\begin{document}
First: \gls{api} | again: \gls{api} | plural: \glspl{cli} | short: \acrshort{api} | long: \acrlong{api} | full: \acrfull{api} | desc: \glsdesc{api} | name: \glsname{api} | apple: \gls{apple} | add: \glsadd{apple}.

\printglossaries
\end{document}`;
    const directory = join(work, 'p462-default');
    mkdirSync(directory, {recursive: true});
    const errors = [];
    const result = compileGlossary(directory, tex);
    errors.push(...result.errors);
    const text = visibleUnwrapped(result.text);
    for (const needle of [
      'First: Application Programming Interface (API)', 'again: API',
      'plural: Command Line Interfaces (CLIs)', 'short: API',
      'long: Application Programming Interface', 'full: Application Programming Interface (API)',
      'desc: Application Programming Interface', 'name: API', 'apple: Apple',
    ]) expectContains(errors, text, needle, 'P462 visible output');
    const lines = glossaryLines(result);
    expectContains(errors, lines.join('\n'), 'API Application Programming Interface. 1', 'P462 default list line');
    expectContains(errors, lines.join('\n'), 'Apple fruit. 1', 'P462 default entry line');
    expectContains(errors, result.artifacts.gls ?? '', '\\begin{theglossary}', 'E636 generated theglossary');
    expectContains(errors, result.artifacts.gls ?? '', '\\glossentry{api}', 'P462 gls api entry');
    expectContains(errors, result.artifacts.glo ?? '', '\\glossaryentry{', 'P462 glo entries');
    expectContains(errors, result.freshness?.tool?.invokesMakeindex ? 'makeindex' : '',
      'makeindex', 'P462 makeglossaries invokes makeindex');
    const model = loadModel(tex);
    const attrs = displays(model.doc).map(item => item.display);
    const expectedDisplayPrefix = [
      'Application Programming Interface (API)', 'API', 'Command Line Interfaces (CLIs)',
      'API', 'Application Programming Interface', 'Application Programming Interface (API)',
    ];
    if (JSON.stringify(attrs.slice(0, expectedDisplayPrefix.length)) !== JSON.stringify(expectedDisplayPrefix)) {
      errors.push(`P462 browser displays mismatch: ${JSON.stringify(attrs)}`);
    }
    const list = glossaryList(model.doc);
    const rows = list ? JSON.parse(list.attrs.rows) : [];
    if (JSON.stringify(rows.map(row => row.id)) !== JSON.stringify(['api', 'apple', 'cli'])) {
      errors.push(`P462 browser rows mismatch: ${JSON.stringify(rows.map(row => row.id))}`);
    }
    const record = {
      id: 'P462-default-glossaries', selectors: ['P462', 'E636'],
      status: errors.length ? 'FAIL' : 'PASS', directory, errors,
      ...artifactRecord(result, {
        browserDisplays: attrs, browserRows: rows,
        browserPostPunctuation: list?.attrs.postPunctuation,
        browserEnvironment: list?.attrs.environment,
      }),
    };
    report.cases.push(record);
    if (errors.length) report.failures += 1;
    console.log(`${record.status}: ${record.id}` + (errors.length ? ' - ' + errors.join('; ') : ''));
  }

  // 2. P463 sort=use vs default order.
  {
    const template = options => String.raw`\documentclass{article}
\usepackage${options}{glossaries}
\makeglossaries
\newglossaryentry{zebra}{name={Zebra},description={striped}}
\newglossaryentry{apple}{name={Apple},description={fruit}}
\newacronym{api}{API}{Application Programming Interface}
\begin{document}
\gls{zebra} \gls{api} \gls{apple}.

\printglossaries
\end{document}`;
    const base = join(work, 'p463-sort');
    const defaultDir = join(base, 'default');
    const useDir = join(base, 'use');
    mkdirSync(defaultDir, {recursive: true});
    mkdirSync(useDir, {recursive: true});
    const errors = [];
    const defaultResult = compileGlossary(defaultDir, template(''));
    const useResult = compileGlossary(useDir, template('[sort=use]'));
    errors.push(...defaultResult.errors, ...useResult.errors);
    const defaultLines = glossaryLines(defaultResult).join('\n');
    const useLines = glossaryLines(useResult).join('\n');
    expectOrder(errors, defaultLines, 'Application Programming Interface', 'fruit', 'P463 default API before Apple');
    expectOrder(errors, defaultLines, 'fruit', 'striped', 'P463 default Apple before Zebra');
    expectOrder(errors, useLines, 'striped', 'Application Programming Interface', 'P463 sort=use Zebra before API');
    expectOrder(errors, useLines, 'Application Programming Interface', 'fruit', 'P463 sort=use API before Apple');
    const defaultModel = loadModel(template(''));
    const useModel = loadModel(template('[sort=use]'));
    const defaultRows = JSON.parse(glossaryList(defaultModel.doc).attrs.rows).map(row => row.id);
    const useRows = JSON.parse(glossaryList(useModel.doc).attrs.rows).map(row => row.id);
    if (JSON.stringify(defaultRows) !== JSON.stringify(['api', 'apple', 'zebra'])) {
      errors.push(`P463 browser default rows: ${JSON.stringify(defaultRows)}`);
    }
    if (JSON.stringify(useRows) !== JSON.stringify(['zebra', 'api', 'apple'])) {
      errors.push(`P463 browser use rows: ${JSON.stringify(useRows)}`);
    }
    const record = {
      id: 'P463-sort-use', selectors: ['P463'],
      status: errors.length ? 'FAIL' : 'PASS', directory: base, errors,
      default: artifactRecord(defaultResult, {glossaryLines: defaultLines, browserRows: defaultRows}),
      use: artifactRecord(useResult, {glossaryLines: useLines, browserRows: useRows}),
    };
    report.cases.push(record);
    if (errors.length) report.failures += 1;
    console.log(`${record.status}: ${record.id}` + (errors.length ? ' - ' + errors.join('; ') : ''));
  }

  // 3. P855 nonumberlist: locations disappear in PDF while .glo still records them.
  {
    const template = options => String.raw`\documentclass{article}
\usepackage${options}{glossaries}
\makeglossaries
\newglossaryentry{apple}{name={Apple},description={fruit}}
\newacronym{api}{API}{Application Programming Interface}
\begin{document}
\gls{api} \gls{apple}.

\printglossaries
\end{document}`;
    const base = join(work, 'p855-nonumberlist');
    const numberedDir = join(base, 'numbered');
    const unnumberedDir = join(base, 'unnumbered');
    mkdirSync(numberedDir, {recursive: true});
    mkdirSync(unnumberedDir, {recursive: true});
    const errors = [];
    const numbered = compileGlossary(numberedDir, template(''));
    const unnumbered = compileGlossary(unnumberedDir, template('[nonumberlist]'));
    errors.push(...numbered.errors, ...unnumbered.errors);
    const numberedLine = glossaryLines(numbered).find(line => line.includes('Application Programming Interface')) ?? '';
    const unnumberedLine = glossaryLines(unnumbered).find(line => line.includes('Application Programming Interface')) ?? '';
    if (!/Application Programming Interface\.\s+1/.test(numberedLine)) {
      errors.push(`P855 numbered line unexpected: ${numberedLine}`);
    }
    if (!/Application Programming Interface\.\s*$/.test(unnumberedLine)) {
      errors.push(`P855 nonumberlist line still has location: ${unnumberedLine}`);
    }
    if (/\b1\b/.test(unnumberedLine)) errors.push(`P855 nonumberlist line contains location: ${unnumberedLine}`);
    expectContains(errors, numbered.artifacts.glo ?? '', '\\glossaryentry{', 'P855 glo records locations');
    expectContains(errors, unnumbered.artifacts.gls ?? '', '\\glossentry{api}', 'P855 nonumberlist gls entry');
    const numberedModel = loadModel(template(''));
    const unnumberedModel = loadModel(template('[nonumberlist]'));
    const numberedList = glossaryList(numberedModel.doc);
    const unnumberedList = glossaryList(unnumberedModel.doc);
    if (numberedList?.attrs.numberList !== true) errors.push('P855 browser numberList missing');
    if (unnumberedList?.attrs.numberList !== false) errors.push('P855 browser nonumberlist not modeled');
    if (unnumberedList?.attrs.postPunctuation !== '.') errors.push('P855 nonumberlist changed punctuation');
    const record = {
      id: 'P855-nonumberlist', selectors: ['P855'],
      status: errors.length ? 'FAIL' : 'PASS', directory: base, errors,
      numbered: artifactRecord(numbered, {glossaryLine: numberedLine}),
      unnumbered: artifactRecord(unnumbered, {glossaryLine: unnumberedLine}),
      browser: {numberedNumberList: numberedList?.attrs.numberList, unnumberedNumberList: unnumberedList?.attrs.numberList},
    };
    report.cases.push(record);
    if (errors.length) report.failures += 1;
    console.log(`${record.status}: ${record.id}` + (errors.length ? ' - ' + errors.join('; ') : ''));
  }

  // 4. P464 glossaries-extra postpunc=; / none / default.
  {
    const template = options => String.raw`\documentclass{article}
\usepackage${options}{glossaries-extra}
\makeglossaries
\newglossaryentry{apple}{name={Apple},description={fruit}}
\newacronym{api}{API}{Application Programming Interface}
\begin{document}
\gls{api} \gls{apple}.

\printglossaries
\end{document}`;
    const base = join(work, 'p464-postpunc');
    const variants = [
      ['semicolon', '[postpunc=;]', /Apple fruit;\s+1/, ';'],
      ['none', '[postpunc=none]', /Apple fruit\s+1/, ''],
      ['default', '', /Apple fruit\s+1/, ''],
    ];
    const errors = [];
    const compiled = {};
    for (const [name, options, pattern, punctuation] of variants) {
      const directory = join(base, name);
      mkdirSync(directory, {recursive: true});
      const result = compileGlossary(directory, template(options));
      errors.push(...result.errors);
      const line = glossaryLines(result).find(item => item.startsWith('Apple')) ?? '';
      if (!pattern.test(line)) errors.push(`P464 ${name} line unexpected: ${line}`);
      if (punctuation === '' && (/fruit[.;]/.test(line) || !/Apple fruit\s+1/.test(line))) {
        errors.push(`P464 none line still has punctuation: ${line}`);
      }
      const model = loadModel(template(options));
      const list = glossaryList(model.doc);
      if (list?.attrs.provider !== 'glossaries-extra' || list?.attrs.version !== '1.57') {
        errors.push(`P464 ${name} provider/version mismatch`);
      }
      if (list?.attrs.postPunctuation !== punctuation) {
        errors.push(`P464 ${name} browser punctuation ${JSON.stringify(list?.attrs.postPunctuation)}`);
      }
      compiled[name] = {
        ...artifactRecord(result, {
          glossaryLine: line,
          browserProvider: list?.attrs.provider,
          browserVersion: list?.attrs.version,
          browserPostPunctuation: list?.attrs.postPunctuation,
        }),
      };
    }
    const record = {
      id: 'P464-glossaries-extra-postpunc', selectors: ['P464'],
      status: errors.length ? 'FAIL' : 'PASS', directory: base, errors,
      variants: compiled,
    };
    report.cases.push(record);
    if (errors.length) report.failures += 1;
    console.log(`${record.status}: ${record.id}` + (errors.length ? ' - ' + errors.join('; ') : ''));
  }

  // 5. P856 xindy,toc,section=section minimal report with inline definitions.
  {
    const tex = String.raw`\documentclass{report}
\usepackage[xindy,toc,section=section]{glossaries}
\makeglossaries
\newacronym{api}{API}{Application Programming Interface}
\newglossaryentry{apple}{name={Apple},description={fruit}}
\begin{document}
\gls{api} \gls{apple}.

\printglossaries%
\end{document}`;
    const directory = join(work, 'p856-xindy');
    mkdirSync(directory, {recursive: true});
    const errors = [];
    const result = compileGlossary(directory, tex);
    errors.push(...result.errors);
    expectContains(errors, visibleUnwrapped(result.text), 'Application Programming Interface (API)', 'P856 first use');
    expectContains(errors, result.artifacts.gls ?? '', '\\glossentry{api}', 'P856 gls entry');
    expectContains(errors, result.artifacts.aux ?? '', 'contentsline {section}{Glossary}', 'P856 toc entry');
    expectContains(errors, result.freshness?.tool?.invokesXindy ? 'xindy' : '', 'xindy', 'P856 makeglossaries invokes xindy');
    if (!result.artifacts.xdy) errors.push('P856 xindy style main.xdy missing');
    const lines = glossaryLines(result);
    expectContains(errors, lines.join('\n'), 'API Application Programming Interface. 1', 'P856 list line');
    expectContains(errors, result.artifacts.log ?? '', 'glossaries 2025/03/03 v4.56', 'P856 glossaries version');
    const model = loadModel(tex);
    const list = glossaryList(model.doc);
    if (list?.attrs.indexing !== 'xindy' || list?.attrs.toc !== true || list?.attrs.heading !== 'section') {
      errors.push(`P856 browser attributes mismatch: ${JSON.stringify(list?.attrs)}`);
    }
    if (list?.attrs.source !== '\\printglossaries%') errors.push(`P856 print source: ${list?.attrs.source}`);
    const record = {
      id: 'P856-xindy-toc-section', selectors: ['P856'],
      status: errors.length ? 'FAIL' : 'PASS', directory, errors,
      ...artifactRecord(result, {glossaryLines: lines, browser: list?.attrs}),
    };
    report.cases.push(record);
    if (errors.length) report.failures += 1;
    console.log(`${record.status}: ${record.id}` + (errors.length ? ' - ' + errors.join('; ') : ''));
  }

  // 6. P856 actual corpus configuration: external glossary file and corpus source check.
  {
    const base = join(work, 'p856-activation');
    const originalDir = join(base, 'corpus-original');
    const configDir = join(base, 'config-minimal');
    mkdirSync(originalDir, {recursive: true});
    mkdirSync(configDir, {recursive: true});
    const errors = [];
    const originalSource = readSafe(ACTIVATION_MAIN) ?? '';
    const original = compileGlossary(originalDir, originalSource, {
      expectedXelatexFailure: true,
      extraFiles: existsSync(join(ACTIVATION_DIR, 'IEEEtran.cls'))
        ? {'IEEEtran.cls': readFileSync(join(ACTIVATION_DIR, 'IEEEtran.cls'))}
        : {},
    });
    expectContains(errors, original.artifacts.log ?? '', 'Undefined control sequence', 'P856 corpus XeLaTeX failure');
    expectContains(errors, original.artifacts.log ?? '', '\\pdfoutput', 'P856 corpus pdfTeX directive failure');

    const configSource = String.raw`\documentclass{article}
\usepackage[xindy,toc,section=section]{glossaries}
\loadglsentries[main]{glossary}
\makeglossaries
\begin{document}
\gls{ANN} and \gls{CNN}.

\printglossaries%
\end{document}`;
    const glossarySource = readSafe(ACTIVATION_GLOSSARY) ?? '';
    const result = compileGlossary(configDir, configSource, {extraFiles: {'glossary.tex': glossarySource}});
    errors.push(...result.errors);
    const text = visibleUnwrapped(result.text);
    expectContains(errors, text, 'artificial neural network (ANN)', 'P856 config first acronym');
    expectContains(errors, text, 'Convolutional Neural Network (CNN)', 'P856 config second acronym');
    expectContains(errors, glossaryLines(result).join('\n'), 'ANN', 'P856 config glossary list');
    expectContains(errors, result.artifacts.aux ?? '', 'contentsline {section}{Glossary}', 'P856 config toc entry');
    expectContains(errors, result.freshness?.tool?.invokesXindy ? 'xindy' : '', 'xindy', 'P856 config invokes xindy');
    if (!result.artifacts.gls?.includes('\\glossentry{ANN}')) errors.push('P856 config gls missing ANN');
    const mainModel = loadModel(readSafe(ACTIVATION_MAIN) ?? '');
    const inlineModel = loadModel(String.raw`\documentclass{article}
\usepackage[xindy,toc,section=section]{glossaries}
\makeglossaries
\newacronym{ANN}{ANN}{artificial neural network}
\begin{document}
\gls{ANN}.

\printglossaries%
\end{document}`);
    if (mainModel.glossary.valid !== false) errors.push('P856 corpus main should stay Raw/unresolved');
    if (inlineModel.glossary.valid !== true || glossaryList(inlineModel.doc)?.attrs.indexing !== 'xindy') {
      errors.push('P856 inline config not modeled');
    }
    const record = {
      id: 'P856-activation-functions-config', selectors: ['P856'],
      status: errors.length ? 'FAIL' : 'PASS', directory: base, errors,
      corpus: {
        path: ACTIVATION_MAIN, sha256: sha256(originalSource),
        planMismatch: 'Plan cites texse-18483 for xindy,toc,section=section, but texse has a custom local macro and no xindy; activation-functions main.tex line 70 is the actual P856 config.',
        originalCompile: artifactRecord(original, {expectedFailure: true}),
      },
      configMinimal: artifactRecord(result, {
        glossaryLines: glossaryLines(result),
        browserMainDiagnostics: mainModel.glossary.diagnostics,
        browserInlineIndexing: glossaryList(inlineModel.doc)?.attrs.indexing,
      }),
    };
    report.cases.push(record);
    if (errors.length) report.failures += 1;
    console.log(`${record.status}: ${record.id}` + (errors.length ? ' - ' + errors.join('; ') : ''));
  }

  // 7. Chinese/English/mixed entries with real XeLaTeX + ctex.
  {
    const tex = String.raw`\documentclass{article}
\usepackage[UTF8]{ctex}
\usepackage{glossaries}
\makeglossaries
\newglossaryentry{mix}{name={混合 Mixed 术语},description={中英混排描述}}
\newglossaryentry{cn}{name={中文},description={中文描述}}
\newacronym{api}{API}{应用程序接口}
\newglossaryentry{apple}{name={Apple},description={苹果}}
\begin{document}
\gls{api} \gls{api} \gls{cn} \gls{mix} \gls{apple} \glspl{api}.

\printglossaries
\end{document}`;
    const directory = join(work, 'chinese-mixed');
    mkdirSync(directory, {recursive: true});
    const errors = [];
    const result = compileGlossary(directory, tex);
    errors.push(...result.errors);
    const text = visibleUnwrapped(result.text);
    for (const needle of [
      '应用程序接口 (API)', '中文', '混合 Mixed 术语', 'Apple', 'APIs',
      '中英混排描述', '中文描述', '苹果', 'Glossary',
    ]) expectContains(errors, text, needle, 'Chinese/mixed visible output');
    expectContains(errors, result.artifacts.log ?? '', 'glossaries 2025/03/03 v4.56', 'Chinese glossaries version');
    const fonts = result.fonts?.raw ?? '';
    if (!fonts.trim()) errors.push('Chinese PDF fonts missing');
    const model = loadModel(tex);
    const attrs = displays(model.doc).map(item => item.display);
    if (JSON.stringify(attrs) !== JSON.stringify([
      '应用程序接口 (API)', 'API', '中文', '混合 Mixed 术语', 'Apple', 'APIs',
    ])) errors.push(`Chinese browser displays mismatch: ${JSON.stringify(attrs)}`);
    const rows = JSON.parse(glossaryList(model.doc).attrs.rows);
    if (rows.length !== 4) errors.push(`Chinese rows ${rows.length}`);
    const record = {
      id: 'chinese-english-mixed-glossary', selectors: ['P462'],
      status: errors.length ? 'FAIL' : 'PASS', directory, errors,
      ...artifactRecord(result, {browserDisplays: attrs, browserRows: rows}),
    };
    report.cases.push(record);
    if (errors.length) report.failures += 1;
    console.log(`${record.status}: ${record.id}` + (errors.length ? ' - ' + errors.join('; ') : ''));
  }

  // 8. E636 real generated theglossary environment plus local override browser boundary.
  {
    const tex = String.raw`\documentclass{article}
\usepackage{glossaries}
\makeglossaries
\newacronym{api}{API}{Application Programming Interface}
\begin{document}
\gls{api}.

\printglossaries
\end{document}`;
    const directory = join(work, 'e636-theglossary');
    mkdirSync(directory, {recursive: true});
    const errors = [];
    const result = compileGlossary(directory, tex);
    errors.push(...result.errors);
    expectContains(errors, result.artifacts.gls ?? '', '\\begin{theglossary}', 'E636 generated gls environment');
    expectContains(errors, result.artifacts.gls ?? '', '\\end{theglossary}', 'E636 generated gls environment end');
    expectContains(errors, result.artifacts.log ?? '', 'glossaries 2025/03/03 v4.56', 'E636 glossaries version');
    const overrideSource = String.raw`\documentclass{article}
\renewenvironment{theglossary}{}{}
\usepackage{glossaries}
\makeglossaries
\begin{document}
\printglossaries
\end{document}`;
    const override = loadModel(overrideSource);
    if (override.glossary.valid !== false) errors.push('E636 local override context should be invalid');
    if (!override.glossary.diagnostics.includes('glossary-owner-unresolved')) {
      errors.push(`E636 local override diagnostics: ${override.glossary.diagnostics}`);
    }
    const record = {
      id: 'E636-theglossary-ownership', selectors: ['E636'],
      status: errors.length ? 'FAIL' : 'PASS', directory, errors,
      ...artifactRecord(result, {
        browserOverrideDiagnostics: override.glossary.diagnostics,
        ownerPackage: environmentOwner('theglossary',
          loadEnvironmentDefinitions('\\documentclass{article}\n\\usepackage{glossaries}\n')),
      }),
    };
    report.cases.push(record);
    if (errors.length) report.failures += 1;
    console.log(`${record.status}: ${record.id}` + (errors.length ? ' - ' + errors.join('; ') : ''));
  }

  // 9. Article text/math regression with glossary list.
  {
    const tex = String.raw`\documentclass{article}
\usepackage{glossaries}
\makeglossaries
\newglossaryentry{apple}{name={Apple},description={fruit}}
\begin{document}
Inline math $a^2+b^2=c^2$ beside \gls{apple}.

\[x=\frac{1}{2}\]

\printglossaries
\end{document}`;
    const directory = join(work, 'article-regression');
    mkdirSync(directory, {recursive: true});
    const errors = [];
    const result = compileGlossary(directory, tex);
    errors.push(...result.errors);
    const text = visible(result.text);
    expectContains(errors, text, 'Apple', 'article glossary first use');
    expectContains(errors, text, 'fruit. 1', 'article glossary list');
    if (!/a\s*2\s*\+\s*b\s*2\s*=\s*c\s*2/.test(text)) errors.push('article math visible text missing');
    const model = loadModel(tex);
    if (model.doc.content[0]?.type !== 'paragraph') errors.push('article model paragraph missing');
    if (!model.doc.content.some(node => node.type === 'glossaryList')) errors.push('article model list missing');
    const record = {
      id: 'article-body-math-glossary', selectors: ['body'],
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
