#!/usr/bin/env node
/**
 * Block 3A step 10 acceptance: makeidx (P085), index (P520), imakeidx (P518),
 * biblatex indexing examples (P677/P678/P679), and the memoir custom boundary
 * (E637/PP368) with real XeLaTeX, Biber, makeindex/texindy and converged
 * subsequent XeLaTeX runs. All external runs use fresh temporary directories.
 *
 * Usage (from the repository root):
 *   node tests/bib/block-3a-step10.mjs [--out=<report.json>] [--only=<kind|id,...>]
 */

import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {
  existsSync, mkdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync,
} from 'node:fs';
import {delimiter, join, resolve} from 'node:path';
import {createToolchain} from './compile/lib/tools.mjs';
import {
  deLigature, expectContains, expectNotContains, expectOrder, flatLines,
  flatten, makeWorkDirectory, readSafe, run,
} from './block-3a-step-common.mjs';
import {referencePackageConfiguration} from '../../apps/web/latex/packages.mjs';
import {
  environmentOwner, loadEnvironmentDefinitions,
} from '../../apps/web/latex/environment-definitions.mjs';
import {importBlocks, serialize} from '../../apps/web/src/editor/latex-codec.js';
import * as refs from '../../apps/web/src/editor/references.js';
import {Schema} from '@tiptap/pm/model';

const arg = name => process.argv.find(value => value.startsWith(`--${name}=`))?.slice(name.length + 3) ?? null;
const outArg = arg('out') ? resolve(arg('out')) : null;
const onlyArg = arg('only') ? new Set(arg('only').split(',')) : null;
const wants = (selectors, id) => !onlyArg || selectors.some(value => onlyArg.has(value)) || onlyArg.has(id);
const toolchain = createToolchain({engine: 'xelatex', driver: 'latexmk'});
process.on('exit', () => toolchain.cleanup());

const CORPUS = (process.env.LINEAE_CORPUS || 'lineae-corpus-535-20261119');
const corpus = (...parts) => join(CORPUS, ...parts);
const EXAMPLES = corpus('data', 'paper', 'ctan', 'ctan-biblatex', 'package', 'biblatex', 'doc', 'examples');
const EXAMPLE_BIB = readSafe(join(EXAMPLES, 'biblatex-examples.bib'));
const EXAMPLE_FILES = {
  P677: join(EXAMPLES, '20-indexing-single.tex'),
  P678: join(EXAMPLES, '21-indexing-multiple.tex'),
  P679: join(EXAMPLES, '22-indexing-subentry.tex'),
};

const visible = result => flatten(deLigature(result.text ?? ''));
const sha256 = file => createHash('sha256').update(readFileSync(file)).digest('hex');
const stepRecord = step => ({
  tool: step.tool, phase: step.phase, command: step.command,
  exit: step.exit, stdout: step.stdout, stderr: step.stderr,
});
const escapeRegExp = value => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function findBinary(name, env = process.env) {
  const candidates = process.platform === 'win32'
    ? [`${name}.exe`, `${name}.cmd`, `${name}.bat`, name] : [name];
  for (const dir of String(env.PATH ?? '').split(delimiter).filter(Boolean)) {
    for (const candidate of candidates) {
      const command = join(dir, candidate);
      if (existsSync(command)) {
        try {
          if (!statSync(command).isDirectory()) return command;
        } catch {}
      }
    }
  }
  return null;
}

function probeIndexTools() {
  const env = toolchain.env;
  const makeindex = findBinary('makeindex', env);
  const xindy = findBinary('xindy', env);
  const texindy = findBinary('texindy', env);
  const version = (command, args) => {
    if (!command) return null;
    const result = spawnSync(command, args, {
      encoding: 'utf8', env, timeout: 30000,
    });
    const output = `${result.stdout ?? ''}\n${result.stderr ?? ''}`.trim();
    return {
      exit: result.status ?? null,
      error: result.error?.message ?? null,
      output: output.slice(0, 1200),
    };
  };
  return {
    makeindex: {available: Boolean(makeindex), command: makeindex, probe: version(makeindex, [])},
    xindy: {available: Boolean(xindy), command: xindy, probe: version(xindy, ['--version'])},
    texindy: {available: Boolean(texindy), command: texindy, probe: version(texindy, ['--version'])},
  };
}

function compileIndexed(toolchain, directory, options) {
  const {
    tex, bib = null, bibName = 'refs.bib', backend = 'biber', automatic = false,
    indexes = [], extraArtifacts = [], staleFiles = {}, maxAfterRuns = 6,
    tools = {},
  } = options;
  writeFileSync(join(directory, 'main.tex'), tex);
  if (bib !== null) writeFileSync(join(directory, bibName), bib);
  for (const [file, content] of Object.entries(staleFiles)) {
    const path = join(directory, file);
    writeFileSync(path, content);
    const old = new Date(0);
    utimesSync(path, old, old);
  }
  const startedAt = Date.now();
  const steps = [];
  const errors = [];
  const xelatexArgs = [
    '-interaction=nonstopmode', '-halt-on-error',
    ...(automatic ? ['-shell-escape'] : []), 'main.tex',
  ];
  const runXe = phase => {
    const step = run(toolchain, directory, toolchain.commands.xelatex, xelatexArgs, phase);
    steps.push(step);
    if (step.exit !== 0) {
      errors.push(`xelatex ${phase} exit ${step.exit}${step.error ? ': ' + step.error : ''}`);
    }
    return step;
  };
  runXe('initial');
  if (!errors.length && backend === 'biber') {
    if (!toolchain.commands.biber) errors.push('biber unavailable');
    else {
      const step = run(toolchain, directory, toolchain.commands.biber, ['main'], 'biber');
      steps.push(step);
      if (step.exit !== 0) errors.push(`biber exit ${step.exit}`);
    }
  }
  if (!errors.length && backend === 'bibtex') {
    if (!toolchain.commands.bibtex) errors.push('bibtex unavailable');
    else {
      const step = run(toolchain, directory, toolchain.commands.bibtex, ['main'], 'bibtex');
      steps.push(step);
      if (step.exit !== 0) errors.push(`bibtex exit ${step.exit}`);
    }
  }
  if (!errors.length) runXe('post-backend');
  if (!errors.length && !automatic) {
    for (const index of indexes) {
      const input = join(directory, index.inputFile);
      if (!existsSync(input)) {
        errors.push(`missing index input before ${index.tool}: ${index.inputFile}`);
        continue;
      }
      const command = tools[index.tool];
      if (!command) {
        errors.push(`${index.tool} unavailable for ${index.inputFile}`);
        continue;
      }
      const args = index.tool === 'makeindex'
        ? ['-o', index.outputFile, '-t', index.logFile, index.inputFile]
        : ['-L', index.locale ?? 'english', '-C', 'utf8',
          '-o', index.outputFile, '-t', index.logFile, index.inputFile];
      const step = run(toolchain, directory, command, args,
        `${index.tool}:${index.inputFile}`);
      steps.push(step);
      if (step.exit !== 0) {
        errors.push(`${index.tool} ${index.inputFile} exit ${step.exit}${step.error ? ': ' + step.error : ''}`);
      }
    }
  }
  let stable = false;
  let previousAux = null;
  let previousOutputs = null;
  let xelatexRuns = steps.filter(step => step.tool === toolchain.commands.xelatex).length;
  if (!errors.length) {
    for (let attempt = 1; attempt <= maxAfterRuns; attempt += 1) {
      const before = steps.length;
      runXe(`after-index-${attempt}`);
      xelatexRuns = steps.filter(step => step.tool === toolchain.commands.xelatex).length;
      if (steps.length > before) {
        // count all runs including the initial/backend runs
      }
      if (errors.length) break;
      const aux = readSafe(join(directory, 'main.aux'));
      const outputs = JSON.stringify(indexes.map(index =>
        readSafe(join(directory, index.outputFile))));
      if (previousAux !== null && aux === previousAux && outputs === previousOutputs) {
        stable = true;
        break;
      }
      previousAux = aux;
      previousOutputs = outputs;
    }
    if (!stable) errors.push(`index/aux did not stabilise within ${maxAfterRuns} runs after indexing`);
  }
  const artifactNames = new Map();
  for (const index of indexes) {
    artifactNames.set(index.inputFile, index.inputFile);
    artifactNames.set(index.outputFile, index.outputFile);
    artifactNames.set(index.logFile, index.logFile);
  }
  artifactNames.set('main.log', 'log');
  artifactNames.set('main.aux', 'aux');
  for (const extra of extraArtifacts) artifactNames.set(extra, extra);
  const artifacts = {};
  const artifactStats = {};
  const stale = {};
  for (const [file, key] of artifactNames) {
    const path = join(directory, file);
    const content = readSafe(path);
    artifacts[key] = content;
    if (content === null) {
      artifactStats[file] = {exists: false};
      if (file !== 'main.aux') errors.push(`missing artifact: ${file}`);
      continue;
    }
    const stat = statSync(path);
    artifactStats[file] = {
      exists: true, size: stat.size, mtimeMs: stat.mtimeMs,
      fresh: stat.mtimeMs >= startedAt - 5,
      sha256: createHash('sha256').update(content).digest('hex'),
    };
  }
  for (const file of Object.keys(staleFiles)) {
    const path = join(directory, file);
    const content = readSafe(path);
    const stat = existsSync(path) ? statSync(path) : null;
    stale[file] = {
      overwritten: content !== staleFiles[file] && !String(content ?? '').includes('STALE INDEX SENTINEL'),
      mtimeFresh: stat ? stat.mtimeMs >= startedAt - 5 : false,
      mtimeMs: stat?.mtimeMs ?? null,
      content: content?.slice(0, 240) ?? null,
    };
    if (!stale[file].overwritten) errors.push(`stale artifact was not overwritten: ${file}`);
    if (!stale[file].mtimeFresh) errors.push(`stale artifact timestamp was not refreshed: ${file}`);
  }
  for (const index of indexes) {
    for (const file of [index.inputFile, index.outputFile, index.logFile]) {
      const stats = artifactStats[file];
      if (stats?.exists && !stats.fresh) errors.push(`index artifact not fresh: ${file}`);
    }
  }
  if (artifactStats['main.log']?.exists && !artifactStats['main.log'].fresh) {
    errors.push('main.log was not refreshed');
  }
  const log = artifacts.log ?? '';
  const runsystem = log.match(/runsystem\([^\r\n]*\)\.\.\.executed\./g) ?? [];
  const runsystemErrors = log.match(/runsystem\([^\r\n]*\)\.\.\.(?:failed|disabled)\./g) ?? [];
  if (automatic) {
    for (const index of indexes) {
      const pattern = new RegExp(
        `runsystem\\([^\\r\\n]*${escapeRegExp(index.inputFile)}[^\\r\\n]*\\)\\.\\.\\.executed\\.`);
      if (!pattern.test(log)) {
        errors.push(`automatic indexing log missing runsystem executed for ${index.inputFile}`);
      }
    }
    if (!runsystem.length) errors.push('automatic indexing log has no runsystem executed entries');
  }
  let info = null, text = null, fonts = null, bbox = null;
  if (!errors.length || existsSync(join(directory, 'main.pdf'))) {
    info = toolchain.readPdfInfo(directory);
    text = toolchain.readPdfText(directory);
    fonts = toolchain.readPdfFonts(directory);
    bbox = toolchain.readPdfBbox(directory);
    if (!info?.parsed?.pages) errors.push('pdfinfo failed');
    if (text === null) errors.push('pdftotext failed');
    if (!fonts?.raw?.trim()) errors.push('pdffonts failed');
    if (!bbox?.parsed?.pages?.length) errors.push('bbox extraction failed');
  }
  return {
    steps: steps.map(stepRecord), errors, stable, xelatexRuns,
    artifacts, artifactStats, stale, runsystem, runsystemErrors,
    info, text, fonts, bbox,
  };
}

function bboxHasLine(bbox, needle) {
  return flatLines(bbox).some(line => {
    const text = deLigature(line.text ?? '');
    return text.includes(needle) &&
      Number.isFinite(Number(line.xMin)) && Number.isFinite(Number(line.xMax)) &&
      Number.isFinite(Number(line.yMin)) && Number.isFinite(Number(line.yMax));
  });
}

function indexSegment(flat, title) {
  const position = flat.lastIndexOf(title);
  return position < 0 ? '' : flat.slice(position);
}

function visualIndexPositions(bbox, title, labels, errors, label) {
  const pages = bbox?.parsed?.pages ?? [];
  const lines = pages.flatMap((page, pageIndex) =>
    page.lines.map(line => ({
      page: pageIndex + 1, width: Number(page.width) || 0,
      ...line, text: deLigature(line.text ?? ''),
    })));
  let titleLine = lines.find(line => line.text.trim() === title);
  if (!titleLine) titleLine = lines.find(line => line.text.includes(title));
  if (!titleLine) {
    errors.push(`${label}: bbox missing index title ${title}`);
    return null;
  }
  const afterTitle = lines
    .filter(line => line.page > titleLine.page ||
      (line.page === titleLine.page && line.yMin > titleLine.yMin + 0.5))
    .sort((left, right) =>
      left.page - right.page ||
      ((left.xMin > left.width / 2 ? 1 : 0) - (right.xMin > right.width / 2 ? 1 : 0)) ||
      left.yMin - right.yMin || left.xMin - right.xMin);
  const positions = new Map();
  for (const entry of labels) {
    const position = afterTitle.findIndex(line => line.text.includes(entry));
    if (position < 0) {
      errors.push(`${label}: bbox missing PDF index entry ${entry}`);
      continue;
    }
    positions.set(entry, position);
  }
  return positions;
}

function checkIndexLabels(errors, {flat, ind, title, labels, expectedOrder, label, mustHaveSubitem = false, bbox}) {
  const segment = indexSegment(flat, title);
  if (!segment) errors.push(`${label}: PDF missing index title ${title}`);
  const indSearch = String(ind ?? '').replace(/\\&/g, '&');
  if (mustHaveSubitem) expectContains(errors, ind, '\\subitem', `${label} ind subitem`);
  for (const entry of labels) {
    expectContains(errors, indSearch, entry, `${label} ind entry ${entry}`);
    if (segment) expectContains(errors, segment, entry, `${label} PDF index entry ${entry}`);
  }
  let ordered = labels;
  if (expectedOrder) {
    ordered = expectedOrder;
    for (let i = 0; i < expectedOrder.length - 1; i += 1) {
      const first = indSearch.indexOf(expectedOrder[i]);
      const second = indSearch.indexOf(expectedOrder[i + 1]);
      if (first < 0 || second < 0 || first >= second) {
        errors.push(`${label}: ind order mismatch ${expectedOrder[i]} before ${expectedOrder[i + 1]}`);
      }
    }
  } else {
    ordered = [...labels].sort((a, b) => indSearch.indexOf(a) - indSearch.indexOf(b));
    for (const entry of ordered) {
      if (indSearch.indexOf(entry) < 0) errors.push(`${label}: ind missing ${entry} for order check`);
    }
  }
  if (bbox) {
    const positions = visualIndexPositions(bbox, title, ordered, errors, label);
    if (positions) {
      let previous = -1, previousEntry = null;
      for (const entry of ordered) {
        const position = positions.get(entry);
        if (position === undefined) continue;
        if (position < previous) {
          errors.push(`${label}: PDF visual order differs from ind at ${entry} after ${previousEntry}`);
        }
        previous = position;
        previousEntry = entry;
      }
    }
  } else if (segment) {
    let previous = -1;
    for (const entry of ordered) {
      const position = segment.indexOf(entry);
      if (position < 0) {
        errors.push(`${label}: PDF index segment missing ${entry}`);
        continue;
      }
      if (position < previous) {
        errors.push(`${label}: PDF index order differs from ind at ${entry}`);
      }
      previous = position;
    }
  }
}

function checkIndexPdfBasics(errors, result, {flat, titles, entries, fontNeedle, label}) {
  expectNotContains(errors, result.text, '\uFFFD', `${label} PDF glyph replacement`);
  for (const title of titles) {
    expectContains(errors, flat, title, `${label} PDF title ${title}`);
    if (!bboxHasLine(result.bbox, title)) errors.push(`${label}: bbox missing title ${title}`);
  }
  for (const entry of entries) {
    expectContains(errors, flat, entry, `${label} PDF entry ${entry}`);
    if (!bboxHasLine(result.bbox, entry)) errors.push(`${label}: bbox missing entry ${entry}`);
  }
  if (fontNeedle) expectContains(errors, result.fonts?.raw, fontNeedle, `${label} font ${fontNeedle}`);
  const embedded = String(result.fonts?.raw ?? '').split(/\r?\n/)
    .slice(2).filter(line => line.trim() && /\byes\b/.test(line));
  if (!embedded.length) errors.push(`${label}: no embedded PDF font rows`);
}

function checkIlg(errors, result, index, label) {
  const ilg = result.artifacts[index.logFile];
  if (!ilg) {
    errors.push(`${label}: missing log ${index.logFile}`);
    return;
  }
  if (index.tool === 'makeindex') {
    expectContains(errors, ilg, index.inputFile, `${label} ${index.logFile} input name`);
    expectContains(errors, ilg.toLowerCase(), 'makeindex', `${label} ${index.logFile} makeindex banner`);
    expectContains(errors, ilg, 'Output written', `${label} ${index.logFile} output written`);
  } else {
    expectContains(errors, ilg.toLowerCase(), 'xindy', `${label} ${index.logFile} xindy banner`);
    expectContains(errors, ilg, index.outputFile, `${label} ${index.logFile} output name`);
    expectContains(errors, ilg, 'Building indexentry-tree', `${label} ${index.logFile} xindy build`);
  }
}

function artifactRecord(result, extraKeys = []) {
  const keys = new Set([
    ...Object.keys(result.artifacts),
    ...extraKeys,
  ]);
  const artifacts = {};
  for (const key of keys) {
    if (result.artifacts[key] !== undefined) artifacts[key] = result.artifacts[key];
  }
  return {
    stable: result.stable,
    xelatexRuns: result.xelatexRuns,
    steps: result.steps,
    artifacts,
    artifactStats: result.artifactStats,
    stale: result.stale,
    runsystem: result.runsystem,
    runsystemErrors: result.runsystemErrors,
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

function corpusCase(id, kind, selectors, file) {
  const source = readSafe(EXAMPLE_FILES[kind]);
  return {id, kind, selectors, file, source};
}

function adaptExample21(source) {
  const patch = [
    '\\usepackage[american]{babel}',
    '\\makeatletter',
    '\\@namedef{l@german}{\\l@english}',
    '\\@namedef{l@french}{\\l@english}',
    '\\@namedef{l@spanish}{\\l@english}',
    '\\makeatother',
  ].join('\n');
  return source.replace('\\usepackage[american]{babel}', patch);
}

async function runCorpusIndexCase(item, work, tools) {
  const directory = join(work, item.id);
  mkdirSync(directory, {recursive: true});
  const errors = [];
  if (!item.source) {
    errors.push('corpus source missing: ' + item.file);
    return {record: {id: item.id, status: 'FAIL', errors}, errors};
  }
  if (!EXAMPLE_BIB) {
    errors.push('biblatex-examples.bib missing');
    return {record: {id: item.id, status: 'FAIL', errors}, errors};
  }
  const tex = item.kind === 'P678' ? adaptExample21(item.source) : item.source;
  const flow = item.kind === 'P677'
    ? {
      automatic: false,
      indexes: [{
        name: 'default', inputFile: 'main.idx', outputFile: 'main.ind',
        logFile: 'main.ilg', tool: 'makeindex',
      }],
    }
    : item.kind === 'P678'
      ? {
        automatic: false,
        indexes: [
          {name: 'default', inputFile: 'main.idx', outputFile: 'main.ind', logFile: 'main.ilg', tool: 'makeindex'},
          {name: 'names', inputFile: 'main.ndx', outputFile: 'main.nnd', logFile: 'main-names.ilg', tool: 'makeindex'},
          {name: 'titles', inputFile: 'main.tdx', outputFile: 'main.tnd', logFile: 'main-titles.ilg', tool: 'makeindex'},
        ],
      }
      : {
        automatic: true,
        indexes: [
          {name: 'name-title', inputFile: 'name-title.idx', outputFile: 'name-title.ind', logFile: 'name-title.ilg', tool: 'makeindex'},
          {name: 'year-title', inputFile: 'year-title.idx', outputFile: 'year-title.ind', logFile: 'year-title.ilg', tool: 'makeindex'},
        ],
      };
  for (const index of flow.indexes) {
    if (!tools[index.tool]?.available) {
      const reason = `${index.tool} unavailable`;
      errors.push(reason);
      return {record: {id: item.id, status: 'UNVERIFIED', reason, errors: [], directory}, errors: [], unverified: true};
    }
  }
  const result = compileIndexed(toolchain, directory, {
    tex, bib: EXAMPLE_BIB, bibName: 'biblatex-examples.bib', backend: 'biber',
    automatic: flow.automatic, indexes: flow.indexes,
    extraArtifacts: ['main.bbl', 'main.blg', 'main.bcf'],
    tools: {
      makeindex: tools.makeindex.command,
      texindy: tools.texindy.command,
    },
  });
  errors.push(...result.errors);
  const flat = visible(result);
  if (!errors.some(error => error.startsWith('corpus'))) {
    if (item.kind === 'P677') {
      checkIlg(errors, result, flow.indexes[0], item.id);
      expectContains(errors, result.artifacts['main.idx'], '\\indexentry{Piccato, Pablo}{1}', 'P677 idx Piccato');
      expectContains(errors, result.artifacts['main.idx'], '\\indexentry{Example entry}{1}', 'P677 idx example');
      checkIndexLabels(errors, {
        flat, ind: result.artifacts['main.ind'], title: 'Index',
        labels: ['Almendro', 'Example entry', 'Piccato'],
        label: 'P677 index', bbox: result.bbox,
      });
      expectContains(errors, flat, 'Indexing with the makeidx package', 'P677 heading');
      for (const line of ['Example entry, 1', 'Almendro, José L., 2', 'Piccato, Pablo, 1, 5']) {
        expectContains(errors, flat, line, `P677 PDF index page number ${line}`);
      }
      checkIndexPdfBasics(errors, result, {
        flat, titles: ['Index'],
        entries: ['Almendro', 'Example entry', 'Piccato'],
        fontNeedle: 'LMRoman', label: 'P677',
      });
    } else if (item.kind === 'P678') {
      for (const index of flow.indexes) checkIlg(errors, result, index, item.id);
      expectContains(errors, result.artifacts['main.idx'], 'Example entry', 'P678 idx subject');
      expectContains(errors, result.artifacts['main.ndx'], 'Piccato', 'P678 ndx names');
      expectContains(errors, result.artifacts['main.tdx'], 'City of Suspects', 'P678 tdx titles');
      expectContains(errors, result.artifacts['main.ndx'], '}{2}', 'P678 ndx page');
      expectContains(errors, result.artifacts['main.tdx'], '}{2}', 'P678 tdx page');
      checkIndexLabels(errors, {
        flat, ind: result.artifacts['main.ind'], title: 'Subject Index',
        labels: ['Example entry'], label: 'P678 subject index', bbox: result.bbox,
      });
      checkIndexLabels(errors, {
        flat, ind: result.artifacts['main.nnd'], title: 'Name Index',
        labels: ['Piccato'], label: 'P678 name index', bbox: result.bbox,
      });
      checkIndexLabels(errors, {
        flat, ind: result.artifacts['main.tnd'], title: 'Title Index',
        labels: ['City of Suspects'], label: 'P678 title index', bbox: result.bbox,
      });
      expectContains(errors, flat, 'Indexing with the index package', 'P678 heading');
      for (const line of ['Example entry, 1', 'Piccato, Pablo, 1, 5', 'City of Suspects, 1, 5']) {
        expectContains(errors, flat, line, `P678 PDF index page number ${line}`);
      }
      checkIndexPdfBasics(errors, result, {
        flat, titles: ['Subject Index', 'Name Index', 'Title Index'],
        entries: ['Example entry', 'Piccato', 'City of Suspects'],
        fontNeedle: 'LMRoman', label: 'P678',
      });
    } else {
      for (const index of flow.indexes) checkIlg(errors, result, index, item.id);
      expectContains(errors, result.artifacts['name-title.idx'], 'Knuth, Donald E.!Computers & Typesetting',
        'P679 name-title subentry');
      expectContains(errors, result.artifacts['name-title.idx'], 'Aristotle!De Anima', 'P679 Aristotle subentry');
      expectContains(errors, result.artifacts['year-title.idx'], '1984!Computers & Typesetting',
        'P679 year-title subentry');
      expectContains(errors, result.artifacts['name-title.ind'], '\\subitem', 'P679 name-title ind hierarchy');
      expectContains(errors, result.artifacts['year-title.ind'], '\\subitem', 'P679 year-title ind hierarchy');
      checkIndexLabels(errors, {
        flat, ind: result.artifacts['name-title.ind'], title: 'Name and Title Index',
        labels: ['Knuth', 'Aristotle', 'Computers & Typesetting', 'De Anima'],
        label: 'P679 name-title index', mustHaveSubitem: true, bbox: result.bbox,
      });
      checkIndexLabels(errors, {
        flat, ind: result.artifacts['year-title.ind'], title: 'Year and Title Index',
        labels: ['1984', 'Computers & Typesetting'],
        label: 'P679 year-title index', mustHaveSubitem: true, bbox: result.bbox,
      });
      expectContains(errors, flat, 'Indexing with the imakeidx package', 'P679 heading');
      for (const line of ['Computers & Typesetting, 1', 'De Anima, 1']) {
        expectContains(errors, flat, line, `P679 PDF index page number ${line}`);
      }
      const bboxText = line => deLigature(line.text ?? '');
      const bboxLines = flatLines(result.bbox);
      const knuthLine = bboxLines.find(line => bboxText(line).trim() === 'Knuth, Donald E.');
      const computersLine = bboxLines.find(line => bboxText(line).trim() === 'Computers & Typesetting, 1');
      const aristotleLine = bboxLines.find(line => bboxText(line).trim() === 'Aristotle');
      const animaLine = bboxLines.find(line => bboxText(line).trim() === 'De Anima, 1');
      if (!knuthLine || !computersLine || !(computersLine.xMin > knuthLine.xMin + 5)) {
        errors.push('P679 bbox did not preserve Knuth subentry indentation');
      }
      if (!aristotleLine || !animaLine || !(animaLine.xMin > aristotleLine.xMin + 5)) {
        errors.push('P679 bbox did not preserve Aristotle subentry indentation');
      }
      checkIndexPdfBasics(errors, result, {
        flat, titles: ['Name and Title Index', 'Year and Title Index'],
        entries: ['Knuth', 'Aristotle', 'Computers & Typesetting', 'De Anima', '1984'],
        fontNeedle: 'LMRoman', label: 'P679',
      });
    }
  }
  const record = {
    id: item.id,
    selectors: item.selectors,
    kind: item.kind,
    corpusFile: item.file,
    adapted: item.kind === 'P678',
    ...(item.kind === 'P678' ? {
      adaptation: 'Added XeLaTeX/Babel l@german/l@french/l@spanish hyphenation aliases for biblatex autolang=hyphen bibliography entries.',
    } : {}),
    status: errors.length ? 'FAIL' : 'PASS',
    directory,
    errors,
    ...artifactRecord(result),
  };
  console.log(`${record.status}: ${item.id}` + (errors.length ? ' - ' + errors.join('; ') : ''));
  return {record, errors};
}

function indexDocument({documentClass, preamble, body}) {
  return [
    `\\documentclass{${documentClass}}`,
    preamble,
    '\\begin{document}',
    body,
    '\\end{document}',
    '',
  ].join('\n');
}

async function runCustomCase(caseDef, work, tools) {
  const directory = join(work, caseDef.id);
  mkdirSync(directory, {recursive: true});
  const errors = [];
  for (const index of caseDef.indexes ?? []) {
    if (!tools[index.tool]?.available) {
      const reason = `${index.tool} unavailable`;
      return {record: {id: caseDef.id, status: 'UNVERIFIED', reason, errors: [], directory}, errors: [], unverified: true};
    }
  }
  const result = compileIndexed(toolchain, directory, {
    tex: caseDef.tex,
    bib: caseDef.bib ?? null,
    bibName: caseDef.bibName ?? 'refs.bib',
    backend: caseDef.backend ?? null,
    automatic: caseDef.automatic ?? false,
    indexes: caseDef.indexes ?? [],
    extraArtifacts: caseDef.extraArtifacts ?? [],
    staleFiles: caseDef.staleFiles ?? {},
    tools: {makeindex: tools.makeindex.command, texindy: tools.texindy.command},
  });
  errors.push(...result.errors);
  const flat = visible(result);
  if (!result.errors.length) {
    for (const index of caseDef.indexes ?? []) checkIlg(errors, result, index, caseDef.id);
    caseDef.check?.({errors, result, flat, artifacts: result.artifacts});
  }
  const record = {
    id: caseDef.id,
    kind: caseDef.kind,
    status: errors.length ? 'FAIL' : 'PASS',
    directory,
    errors,
    ...artifactRecord(result),
  };
  console.log(`${record.status}: ${caseDef.id}` + (errors.length ? ' - ' + errors.join('; ') : ''));
  return {record, errors};
}

const customCases = [
  {
    id: 'P085-english-makeindex',
    kind: 'P085',
    indexes: [{
      name: 'default', inputFile: 'main.idx', outputFile: 'main.ind',
      logFile: 'main.ilg', tool: 'makeindex',
    }],
    staleFiles: {'main.ind': '\\begin{theindex}\nSTALE INDEX SENTINEL\n\\end{theindex}\n'},
    tex: String.raw`\documentclass{article}
\usepackage{makeidx}
\makeindex
\renewcommand{\indexname}{A to Z Index}
\begin{document}
\section*{Index Source}
Zebra entry. \index{Zebra}
Lowercase entry. \index{apple}
Formatted entry. \index{Beta@\textbf{Beta}!Subentry}
Range begins. \index{Ranged|(}
\newpage
Range ends. \index{Ranged|)}
Second page apple. \index{apple}
\clearpage
\raggedright
\printindex
\end{document}
`,
    check({errors, result, flat, artifacts}) {
      const ind = artifacts['main.ind'];
      const idx = artifacts['main.idx'];
      expectContains(errors, idx, '\\indexentry{Zebra}{1}', 'P085 idx Zebra');
      expectContains(errors, idx, '\\indexentry{apple}{1}', 'P085 idx apple page 1');
      expectContains(errors, idx, '\\indexentry{apple}{2}', 'P085 idx apple page 2');
      expectContains(errors, idx, '\\indexentry{Ranged|(}{1}', 'P085 idx range open');
      expectContains(errors, idx, '\\indexentry{Ranged|)}{2}', 'P085 idx range close');
      expectNotContains(errors, flat, 'STALE INDEX SENTINEL', 'P085 stale sentinel in PDF');
      expectNotContains(errors, ind, 'STALE INDEX SENTINEL', 'P085 stale sentinel in ind');
      expectContains(errors, ind, '\\subitem Subentry', 'P085 ind subentry');
      expectContains(errors, ind, 'Ranged, 1--2', 'P085 ind range');
      checkIndexLabels(errors, {
        flat, ind, title: 'A to Z Index',
        labels: ['apple', 'Beta', 'Ranged', 'Zebra'],
        expectedOrder: ['apple', 'Beta', 'Ranged', 'Zebra'],
        label: 'P085 makeindex sorting',
        mustHaveSubitem: true, bbox: result.bbox,
      });
      expectOrder(errors, ind, 'Subentry', 'Ranged', 'P085 ind subentry nesting/order');
      for (const line of ['apple, 1, 2', 'Ranged, 1–2']) {
        expectContains(errors, flat, line, `P085 PDF index page number ${line}`);
      }
      checkIndexPdfBasics(errors, result, {
        flat, titles: ['A to Z Index'],
        entries: ['apple', 'Beta', 'Subentry', 'Ranged', '1–2', 'Zebra'],
        fontNeedle: 'LMRoman', label: 'P085',
      });
      if ((result.info?.parsed?.pages ?? 0) < 2) errors.push('P085 expected at least two pages');
    },
  },
  {
    id: 'P518-chinese-xindy',
    kind: 'P518',
    automatic: false,
    indexes: [{
      name: 'zh', inputFile: 'zh.idx', outputFile: 'zh.ind',
      logFile: 'zh.ilg', tool: 'texindy',
    }],
    tex: String.raw`\documentclass{ctexart}
\usepackage[xindy,noautomatic]{imakeidx}
\makeindex[name=zh,title={中文索引}]
\begin{document}
中文条目内容。\index[zh]{中文条目}
汉字条目内容。\index[zh]{汉字条目}
混排条目。\index[zh]{Mixed 中英}
\clearpage
\raggedright
\printindex[zh]
\end{document}
`,
    check({errors, result, flat, artifacts}) {
      const ind = artifacts['zh.ind'];
      const idx = artifacts['zh.idx'];
      expectContains(errors, idx, '中文条目', 'P518 idx Chinese entry');
      expectContains(errors, idx, '汉字条目', 'P518 idx Han entry');
      expectContains(errors, idx, 'Mixed 中英', 'P518 idx mixed entry');
      checkIndexLabels(errors, {
        flat, ind, title: '中文索引',
        labels: ['中文条目', '汉字条目', 'Mixed 中英'],
        label: 'P518 xindy Chinese/mixed', bbox: result.bbox,
      });
      for (const line of ['中文条目, 1', '汉字条目, 1', 'Mixed 中英, 1']) {
        expectContains(errors, flat, line, `P518 PDF index page number ${line}`);
      }
      checkIndexPdfBasics(errors, result, {
        flat, titles: ['中文索引'],
        entries: ['中文条目', '汉字条目', 'Mixed 中英'],
        fontNeedle: 'SimSun', label: 'P518',
      });
    },
  },
  {
    id: 'P520-mixed-index',
    kind: 'P520',
    automatic: false,
    indexes: [
      {
        name: 'default', inputFile: 'main.idx', outputFile: 'main.ind',
        logFile: 'main.ilg', tool: 'texindy',
      },
      {
        name: 'names', inputFile: 'main.ndx', outputFile: 'main.nnd',
        logFile: 'main-names.ilg', tool: 'texindy',
      },
    ],
    tex: String.raw`\documentclass{ctexart}
\usepackage{index}
\newindex{default}{idx}{ind}{Mixed Subject Index}
\newindex{names}{ndx}{nnd}{Names Index}
\begin{document}
Alpha entry. \index{Alpha}
中文条目内容。\index{中文条目}
Mixed entry. \index{Mixed 中英}
Name entry. \index[names]{张三}
\clearpage
\raggedright
\printindex
\printindex[names]
\end{document}
`,
    check({errors, result, flat, artifacts}) {
      const ind = artifacts['main.ind'];
      const idx = artifacts['main.idx'];
      const ndx = artifacts['main.ndx'];
      const nnd = artifacts['main.nnd'];
      expectContains(errors, idx, 'Alpha', 'P520 idx default Alpha');
      expectContains(errors, idx, '中文条目', 'P520 idx default Chinese');
      expectContains(errors, idx, 'Mixed 中英', 'P520 idx default mixed');
      expectContains(errors, ndx, '张三', 'P520 ndx named index');
      checkIndexLabels(errors, {
        flat, ind, title: 'Mixed Subject Index',
        labels: ['Alpha', '中文条目', 'Mixed 中英'],
        label: 'P520 default mixed index', bbox: result.bbox,
      });
      checkIndexLabels(errors, {
        flat, ind: nnd, title: 'Names Index', labels: ['张三'],
        label: 'P520 named index', bbox: result.bbox,
      });
      for (const line of ['Alpha, 1', '中文条目, 1', 'Mixed 中英, 1', '张三, 1']) {
        expectContains(errors, flat, line, `P520 PDF index page number ${line}`);
      }
      checkIndexPdfBasics(errors, result, {
        flat, titles: ['Mixed Subject Index', 'Names Index'],
        entries: ['Alpha', '中文条目', 'Mixed 中英', '张三'],
        fontNeedle: 'SimSun', label: 'P520',
      });
    },
  },
  {
    id: 'E637-memoir-boundary',
    kind: 'E637',
    indexes: [{
      name: 'default', inputFile: 'main.idx', outputFile: 'main.ind',
      logFile: 'main.ilg', tool: 'makeindex',
    }],
    tex: String.raw`\documentclass{memoir}
\usepackage{makeidx}
\makeindex
\begin{document}
Memoir entry. \index{Memoir Alpha}
Second entry. \index{Memoir Beta}
\clearpage
\raggedright
\printindex
\end{document}
`,
    check({errors, result, flat, artifacts}) {
      const ind = artifacts['main.ind'];
      const idx = artifacts['main.idx'];
      expectContains(errors, idx, 'Memoir Alpha', 'E637 idx Alpha');
      expectContains(errors, idx, 'Memoir Beta', 'E637 idx Beta');
      checkIndexLabels(errors, {
        flat, ind, title: 'Index',
        labels: ['Memoir Alpha', 'Memoir Beta'],
        expectedOrder: ['Memoir Alpha', 'Memoir Beta'],
        label: 'E637 memoir index', bbox: result.bbox,
      });
      for (const line of ['Memoir Alpha, 1', 'Memoir Beta, 1']) {
        expectContains(errors, flat, line, `E637 PDF index page number ${line}`);
      }
      checkIndexPdfBasics(errors, result, {
        flat, titles: ['Index'], entries: ['Memoir Alpha', 'Memoir Beta'],
        fontNeedle: 'LMRoman', label: 'E637',
      });
    },
  },
];

function browserChecks() {
  const errors = [];
  const makeidxPreamble = String.raw`\documentclass{article}
\usepackage{makeidx}
\makeindex
`;
  const indexPreamble = String.raw`\documentclass{article}
\usepackage{index}
\newindex{default}{idx}{ind}{Subject Index}
\newindex{names}{ndx}{nnd}{Name Index}
`;
  const imakeidxPreamble = String.raw`\documentclass{article}
\usepackage[xindy,noautomatic]{imakeidx}
\makeindex[name=zh,title={中文索引}]
`;
  const imakeidxAutoPreamble = String.raw`\documentclass{article}
\usepackage{imakeidx}
\makeindex[name=name-title,title={Name and Title Index}]
`;
  const memoirPreamble = String.raw`\documentclass{memoir}
\usepackage{makeidx}
\makeindex
`;
  const makeidxConfig = refs.indexConfiguration(makeidxPreamble);
  if (makeidxConfig?.provider !== 'makeidx' || makeidxConfig.supported !== true ||
      makeidxConfig.externalTool?.program !== 'makeindex' ||
      makeidxConfig.externalTool?.executed !== false ||
      makeidxConfig.externalTool?.sorted !== false ||
      makeidxConfig.externalTool?.paginated !== false ||
      makeidxConfig.indexes?.[0]?.title !== 'Index' ||
      makeidxConfig.indexes?.[0]?.inputExtension !== 'idx') {
    errors.push('P085 makeidx indexConfiguration mismatch');
  }
  const indexConfig = refs.indexConfiguration(indexPreamble);
  if (indexConfig?.indexes?.length !== 2 ||
      indexConfig.indexes[0].title !== 'Subject Index' ||
      indexConfig.indexes[1].title !== 'Name Index' ||
      indexConfig.indexes[1].inputExtension !== 'ndx' ||
      indexConfig.indexes[1].outputExtension !== 'nnd' ||
      indexConfig.externalTool?.program !== 'makeindex' ||
      indexConfig.externalTool?.executed !== false) {
    errors.push('P520 index indexConfiguration mismatch');
  }
  const imakeidxConfig = refs.indexConfiguration(imakeidxPreamble);
  if (imakeidxConfig?.indexes?.length !== 1 ||
      imakeidxConfig.indexes[0].name !== 'zh' ||
      imakeidxConfig.indexes[0].title !== '中文索引' ||
      imakeidxConfig.externalTool?.program !== 'xindy' ||
      imakeidxConfig.externalTool?.executed !== false ||
      imakeidxConfig.externalTool?.sorted !== false ||
      imakeidxConfig.externalTool?.paginated !== false ||
      imakeidxConfig.automatic !== false) {
    errors.push('P518 imakeidx indexConfiguration mismatch');
  }
  const imakeidxAutoConfig = refs.indexConfiguration(imakeidxAutoPreamble);
  if (imakeidxAutoConfig?.automatic !== true ||
      imakeidxAutoConfig.externalTool?.executed !== false ||
      imakeidxAutoConfig.externalTool?.paginated !== false) {
    errors.push('P518/P679 automatic imakeidx static analysis claimed execution');
  }
  const memoirConfig = refs.indexConfiguration(memoirPreamble);
  if (memoirConfig?.externalTool?.executed !== false ||
      memoirConfig?.externalTool?.sorted !== false ||
      memoirConfig?.externalTool?.paginated !== false) {
    errors.push('E637 memoir indexConfiguration fabricated execution state');
  }
  const invalidConfig = refs.indexConfiguration(
    '\\documentclass{article}\n\\usepackage[unknown-option]{imakeidx}\n');
  if (invalidConfig?.supported !== false) {
    errors.push('unknown imakeidx option was treated as supported');
  }

  const inlineSource = String.raw`Text \index[names]{Alpha@\textbf{Alpha}!Beta} and 中文 \index{Mixed 中英}.`;
  const inlineDoc = {type: 'doc', content: importBlocks(inlineSource)};
  const entries = refs.indexEntries(inlineDoc);
  if (entries.writes?.length !== 2 || entries.writes[0].index !== 'names' ||
      entries.writes[0].entry !== String.raw`Alpha@\textbf{Alpha}!Beta` ||
      entries.writes[1].index !== 'default' || entries.writes[1].entry !== 'Mixed 中英' ||
      entries.sorted !== false || entries.paginated !== false || entries.externalExecuted !== false) {
    errors.push('P085/P520 indexEntries static extraction mismatch');
  }
  if (refs.Index?.name !== 'index') errors.push('Index node is not exported by references.js');

  const definitions = loadEnvironmentDefinitions(String.raw`\documentclass{article}
\usepackage{imakeidx}
\makeindex[name=name-title,title={Name and Title Index}]
`);
  for (const [label, preamble] of [
    ['makeidx', makeidxPreamble], ['index', indexPreamble], ['imakeidx', imakeidxAutoPreamble],
  ]) {
    const defs = loadEnvironmentDefinitions(preamble);
    const owner = environmentOwner('theindex', defs);
    if (owner.owner === 'unresolved') errors.push(`P085/P518/P520 ${label} theindex unexpectedly unresolved`);
  }
  const memoirDefs = loadEnvironmentDefinitions(memoirPreamble);
  if (environmentOwner('theindex', memoirDefs).owner !== 'unresolved') {
    errors.push('E637 memoir theindex did not stay unresolved');
  }
  const placeholderDefs = loadEnvironmentDefinitions(
    '\\documentclass{article}\n\\usepackage{index}\n\\usepackage{imakeidx}\n');
  if (environmentOwner('theindex', placeholderDefs).owner !== 'unresolved') {
    errors.push('multiple index packages did not stay unresolved');
  }
  const localOverridePreamble = makeidxPreamble +
    '\\renewenvironment{theindex}{\\begin{theindex}}{\\end{theindex}}\n';
  const localDefs = loadEnvironmentDefinitions(localOverridePreamble);
  if (environmentOwner('theindex', localDefs).owner !== 'document') {
    errors.push('local theindex override did not resolve to document owner');
  }

  const theindexSource = String.raw`\begin{theindex}
\item Alpha, 1
\item Beta, 2
\end{theindex}`;
  const [theindexNode] = importBlocks(theindexSource, {
    engine: 'xelatex', environmentDefinitions: definitions,
  });
  if (theindexNode?.type !== 'orderedList' ||
      theindexNode.attrs?.listVariant?.kind !== 'theindex' ||
      serialize(theindexNode) !== theindexSource + '\n\n') {
    errors.push('provable theindex structured import/roundtrip failed');
  }
  const blockEntries = refs.indexEntries({type: 'doc', content: importBlocks(
    theindexSource, {engine: 'xelatex', environmentDefinitions: definitions})});
  if (!blockEntries.blocks?.length || blockEntries.blocks[0].entries?.length !== 2 ||
      blockEntries.blocks[0].sorted !== false || blockEntries.blocks[0].paginated !== false ||
      blockEntries.paginated !== false || blockEntries.sorted !== false) {
    errors.push('provable theindex static metadata mismatch');
  }
  for (const [label, source, preamble] of [
    ['custom memoir env', theindexSource, memoirPreamble],
    ['local override env', theindexSource, localOverridePreamble],
    ['malformed env', String.raw`\begin{theindex}
text before entry
\item Alpha, 1
\end{theindex}`, makeidxPreamble],
    ['starred env item', String.raw`\begin{theindex}
\item[Label] Alpha, 1
\end{theindex}`, makeidxPreamble],
  ]) {
    const [node] = importBlocks(source, {
      engine: 'xelatex', environmentDefinitions: loadEnvironmentDefinitions(preamble),
    });
    if (node?.type !== 'raw' || serialize(node) !== source) {
      errors.push(`${label} did not remain Raw`);
    }
  }
  for (const source of [
    String.raw`\index*{Starred}`, String.raw`\index{}`, String.raw`\index{unclosed`,
    String.raw`\myindex{Foo}`, '\\index[', '\\index[bad]{Foo',
  ]) {
    const [node] = importBlocks(source, {
      engine: 'xelatex', environmentDefinitions: loadEnvironmentDefinitions(makeidxPreamble),
    });
    const nodes = importBlocks(source);
    const raw = (node?.type === 'raw' && serialize(node) === source) ||
      nodes.every(item => item.type === 'raw' && serialize(item) === source);
    if (!raw) errors.push(`malformed/unknown index macro not Raw: ${source}`);
  }
  const pkgView = referencePackageConfiguration(indexPreamble);
  if ((pkgView.byName.index?.optionsRaw ?? '') !== '' || pkgView.byName.index?.role !== 'index' ||
      !pkgView.families?.index?.includes('index')) {
    errors.push('P520 index package provider configuration mismatch');
  }
  const pkgViewImake = referencePackageConfiguration(imakeidxPreamble);
  if (pkgViewImake.byName.imakeidx?.optionsRaw !== 'xindy,noautomatic' ||
      !pkgViewImake.byName.imakeidx || !pkgViewImake.families?.index?.includes('imakeidx')) {
    errors.push('P518 imakeidx provider configuration mismatch');
  }
  const report = {
    status: errors.length ? 'FAIL' : 'PASS',
    makeidxConfig,
    indexConfig,
    imakeidxConfig,
    imakeidxAutoConfig,
    memoirConfig,
    entries,
    errors,
  };
  console.log(`${report.status}: browser index configuration/Raw/static checks` +
    (errors.length ? ' - ' + errors.join('; ') : ''));
  return report;
}

async function runHistoryCheck() {
  const errors = [];
  const preamble = String.raw`\documentclass{article}
\usepackage[xindy,noautomatic]{imakeidx}
\makeindex[name=names,title={Names Index}]
`;
  const defs = loadEnvironmentDefinitions(preamble);
  const source = String.raw`Before \index[names]{Alpha@\textbf{Alpha}!Beta} and math $E=mc^2$.

\begin{theindex}
\item Alpha, 1
\item Beta, 2
\end{theindex}

After.`;
  const nodes = importBlocks(source, {engine: 'xelatex', environmentDefinitions: defs});
  const indexAttrs = ['key', 'command', 'sourceCommand', 'starred', 'keys', 'args', 'options', 'parenOptions']
    .map(key => [key, {default: null}]);
  const schema = new Schema({
    nodes: {
      doc: {content: 'block*'},
      paragraph: {group: 'block', content: 'inline*'},
      orderedList: {
        group: 'block', content: 'listItem+',
        attrs: Object.fromEntries(['start', 'type', 'listVariant', 'customListSource'].map(key => [key, {default: null}])),
      },
      listItem: {content: 'paragraph block*'},
      raw: {group: 'block', atom: true, attrs: {source: {default: ''}}},
      text: {group: 'inline'},
      index: {group: 'inline', inline: true, atom: true, attrs: Object.fromEntries(indexAttrs)},
      math: {
        group: 'inline', inline: true, atom: true,
        attrs: {latex: {default: ''}, display: {default: false}, delimiter: {default: '$'}},
      },
    },
  });
  const {EditorState} = await import('@tiptap/pm/state');
  const {closeHistory, history, undo, redo} = await import('@tiptap/pm/history');
  let state;
  try {
    state = EditorState.create({
      schema, doc: schema.nodeFromJSON({type: 'doc', content: nodes}),
      plugins: [history()],
    });
  } catch (error) {
    errors.push('step 10 history schema failed: ' + error.message);
    return {status: 'FAIL', errors};
  }
  const currentSource = () => serialize(state.doc.toJSON());
  const before = currentSource();
  if (!before.includes(String.raw`\index[names]{Alpha@\textbf{Alpha}!Beta}`) ||
      !before.includes('$E=mc^2$') || !before.includes('\\begin{theindex}') ||
      !before.includes('After.')) {
    errors.push('step 10 history initial roundtrip mismatch');
  }
  let indexPos = null;
  state.doc.descendants((node, pos) => {
    if (node.type.name === 'index' && indexPos == null) indexPos = pos;
  });
  let entryEnd = null;
  state.doc.descendants((node, pos) => {
    if (node.type.name === 'text' && node.text === 'Alpha, 1') entryEnd = pos + node.text.length;
  });
  if (indexPos == null || entryEnd == null) {
    errors.push('step 10 history target positions missing');
    return {status: 'FAIL', errors};
  }
  const indexNode = state.doc.nodeAt(indexPos);
  state = state.apply(
    closeHistory(state.tr.setNodeMarkup(indexPos, undefined,
      {...indexNode.attrs, key: String.raw`Gamma@\emph{Gamma}!Delta`}))
      .setMeta('addToHistory', true));
  state = state.apply(
    closeHistory(state.tr.insertText(' edited', entryEnd))
      .setMeta('addToHistory', true));
  const edited = currentSource();
  if (!edited.includes(String.raw`\index[names]{Gamma@\emph{Gamma}!Delta}`) ||
      !edited.includes('$E=mc^2$') || !edited.includes('\\item Alpha, 1 edited') ||
      !edited.includes('\\item Beta, 2') || !edited.includes('After.')) {
    errors.push('step 10 history edit lost body/math/theindex structure');
  }
  let undoRestored = false, redoMatched = false;
  let tr = null;
  if (!undo(state, next => { tr = next; })) errors.push('step 10 first undo unavailable');
  else {
    state = state.apply(tr);
    if (!currentSource().includes(String.raw`\index[names]{Gamma@\emph{Gamma}!Delta}`) ||
        !currentSource().includes('\\item Alpha, 1') ||
        currentSource().includes('\\item Alpha, 1 edited')) {
      errors.push('step 10 first undo restored wrong state');
    }
  }
  tr = null;
  if (!undo(state, next => { tr = next; })) errors.push('step 10 second undo unavailable');
  else {
    state = state.apply(tr);
    undoRestored = currentSource() === before;
    if (!undoRestored) errors.push('step 10 undo did not restore exact source');
  }
  tr = null;
  if (!redo(state, next => { tr = next; })) errors.push('step 10 first redo unavailable');
  else {
    state = state.apply(tr);
    if (!currentSource().includes(String.raw`\index[names]{Gamma@\emph{Gamma}!Delta}`) ||
        !currentSource().includes('\\item Alpha, 1')) {
      errors.push('step 10 first redo restored wrong state');
    }
  }
  tr = null;
  if (!redo(state, next => { tr = next; })) errors.push('step 10 second redo unavailable');
  else {
    state = state.apply(tr);
    redoMatched = currentSource() === edited;
    if (!redoMatched) errors.push('step 10 redo mismatch');
  }
  const report = {status: errors.length ? 'FAIL' : 'PASS', undoRestored, redoMatched, errors};
  console.log(`${report.status}: browser history/roundtrip body/math/index` +
    (errors.length ? ' - ' + errors.join('; ') : ''));
  return report;
}

async function runBodyMathRegression(work) {
  const directory = join(work, 'body-math-regression');
  mkdirSync(directory, {recursive: true});
  const tex = String.raw`\documentclass{article}
\usepackage{amsmath}
\usepackage{makeidx}
\makeindex
\begin{document}
Article body text and inline math $E=mc^2$.
\begin{equation} a^2+b^2=c^2 \end{equation}
Indexed Chinese and English entry \index{Mixed 中英}. 中文正文。
\cuperpage
\raggedright
\printindex
\end{document}
`.replace('\\cuperpage', '\\clearpage');
  const result = compileIndexed(toolchain, directory, {
    tex, backend: null, automatic: false,
    indexes: [{
      name: 'default', inputFile: 'main.idx', outputFile: 'main.ind',
      logFile: 'main.ilg', tool: 'makeindex',
    }],
    tools: {makeindex: findBinary('makeindex', toolchain.env)},
  });
  const errors = [...result.errors];
  const flat = visible(result);
  expectContains(errors, flat, 'Article body text and inline math', 'body regression text');
  expectContains(errors, flat, 'E = mc2', 'body regression inline math');
  expectContains(errors, flat, '(1)', 'body regression display math');
  expectContains(errors, result.fonts?.raw, 'LMRoman', 'body regression Latin font');
  expectContains(errors, result.fonts?.raw, 'CMMI', 'body regression math font');
  if (!existsSync(join(directory, 'main.ind'))) errors.push('body regression index was not generated');
  const record = {
    status: errors.length ? 'FAIL' : 'PASS', directory, errors,
    ...artifactRecord(result),
  };
  console.log(`${record.status}: body/math regression` +
    (errors.length ? ' - ' + errors.join('; ') : ''));
  return record;
}

async function main() {
  if (!toolchain.commands.xelatex || !toolchain.commands.biber ||
      !toolchain.commands.pdfinfo || !toolchain.commands.pdftotext ||
      !toolchain.commands.pdffonts) {
    console.log('BLOCKED: unavailable tools for step 10 acceptance (xelatex/biber/pdf*)');
    process.exitCode = 2;
    return;
  }
  const indexTools = probeIndexTools();
  const tools = {
    makeindex: indexTools.makeindex,
    xindy: indexTools.xindy,
    texindy: indexTools.texindy,
  };
  const work = makeWorkDirectory('lineae-3a-step10-');
  console.log(`Work directory: ${work}`);
  const report = {
    step: 10,
    tools: {
      ...Object.fromEntries(Object.entries(toolchain.commands).map(([name, command]) => [name, {command}])),
      indexTools,
    },
    versions: toolchain.versions().versions,
    corpus: {
      root: CORPUS,
      examples: EXAMPLE_FILES,
      present: Object.fromEntries(Object.entries(EXAMPLE_FILES).map(([key, file]) => [key, existsSync(file)])),
      biblatexExamplesBib: existsSync(join(EXAMPLES, 'biblatex-examples.bib')),
    },
    cases: [],
    unverified: [],
    browser: null,
    history: null,
    bodyMathRegression: null,
    failures: 0,
  };
  const corpusCases = [
    corpusCase('P677-20-indexing-single', 'P677', ['P677', 'P085', 'P677-20-indexing-single'],
      'data/paper/ctan/ctan-biblatex/package/biblatex/doc/examples/20-indexing-single.tex'),
    corpusCase('P678-21-indexing-multiple', 'P678', ['P678', 'P520', 'P678-21-indexing-multiple'],
      'data/paper/ctan/ctan-biblatex/package/biblatex/doc/examples/21-indexing-multiple.tex'),
    corpusCase('P679-22-indexing-subentry', 'P679', ['P679', 'P518', 'P679-22-indexing-subentry'],
      'data/paper/ctan/ctan-biblatex/package/biblatex/doc/examples/22-indexing-subentry.tex'),
  ];
  for (const item of corpusCases) {
    if (!wants(item.selectors, item.id)) continue;
    const {record, errors, unverified} = await runCorpusIndexCase(item, work, tools);
    report.cases.push(record);
    if (unverified) report.unverified.push({id: record.id, reason: record.reason});
    else if (errors.length) report.failures += 1;
  }
  for (const caseDef of customCases) {
    if (!wants([caseDef.kind, caseDef.id], caseDef.id)) continue;
    const {record, errors, unverified} = await runCustomCase(caseDef, work, tools);
    report.cases.push(record);
    if (unverified) report.unverified.push({id: record.id, reason: record.reason});
    else if (errors.length) report.failures += 1;
  }
  if (wants(['browser'], null)) {
    report.browser = browserChecks();
    if (report.browser.status !== 'PASS') report.failures += 1;
    report.history = await runHistoryCheck();
    if (report.history.status !== 'PASS') report.failures += 1;
  }
  if (wants(['body'], null)) {
    report.bodyMathRegression = await runBodyMathRegression(work);
    if (report.bodyMathRegression.status !== 'PASS') report.failures += 1;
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
